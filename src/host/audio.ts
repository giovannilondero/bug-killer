import { makeMusic, whiteNoise } from "./music.ts"
import type { Music, Track } from "./music.ts"
import {
  browserStorage,
  DEFAULT_EFFECTS_VOLUME,
  DEFAULT_MUSIC_VOLUME,
  EFFECTS_VOLUME_KEY,
  clampLevel,
  levelGain,
  makeGovernor,
  makePacer,
  mergeDuck,
  softClipCurve,
  MUSIC_VOLUME_KEY,
  NO_DUCK,
  Priority,
  readLevel,
  writeLevel
} from "./audio-mix.ts"
import type { Duck, Governor, Pace, Pacer } from "./audio-mix.ts"
import type { WeaponKind } from "../sim/weapons.ts"

/** The whole mix at 100%: the level every sound below was balanced against. */
const REFERENCE = 0.35
/** At most this many sounds ring at once; the least important give way. */
const VOICES = 24
/** How long a sound cut short by a more important one takes to fade. */
const STEAL_FADE = 0.025
/** How fast a volume or mute change settles, to avoid clicks. */
const SETTLE = 0.03

type Bus = "weapons" | "events"

interface ToneOptions {
  readonly type?: OscillatorType
  readonly volume?: number
  /** Where the pitch ends, as a factor of where it starts. */
  readonly slide?: number
  readonly delay?: number
}

interface NoiseOptions {
  readonly volume: number
  readonly delay?: number
  /** Brown noise: most of its weight is low, for blasts and rumbles. */
  readonly brown?: boolean
  readonly filter?: BiquadFilterType
  readonly from: number
  readonly to: number
  readonly q?: number
}

/** What a sound needs to be heard: which bus, how much it matters, how long it rings. */
interface Shape {
  readonly bus: Bus
  readonly priority: number
  /** Seconds from start to the end of its last layer. */
  readonly length: number
  /** A burst limit for this sound, keyed by `key`. */
  readonly pace?: Pace
  readonly key?: string
  /** -1 left to 1 right. */
  readonly pan?: number
  /** Overall factor applied to every layer. */
  readonly gain?: number
}

/** What a sound plays its layers into. */
interface Layers {
  tone: (freq: number, duration: number, options?: ToneOptions) => void
  noise: (duration: number, options: NoiseOptions) => void
}

// Burst limits: the gap below which repeats are dropped, then how quickly repeats get quieter.
const SHOT: Pace = { gap: 0.045, window: 0.5, falloff: 0.06, floor: 0.55 }
const FLAME: Pace = { gap: 0.07, window: 0.6, falloff: 0.08, floor: 0.5 }
const ROCKET: Pace = { gap: 0.08, window: 1, falloff: 0.2, floor: 0.6 }
const HIT: Pace = { gap: 0.03, window: 0.3, falloff: 0.25, floor: 0.3 }
const KILL: Pace = { gap: 0.04, window: 0.4, falloff: 0.2, floor: 0.45 }
const BLAST: Pace = { gap: 0.06, window: 0.8, falloff: 0.35, floor: 0.35 }
const HURT: Pace = { gap: 0.12, window: 1, falloff: 0.2, floor: 0.6 }
const ONCE: Pace = { gap: 0.25, window: 0.5, falloff: 0, floor: 1 }
const STING: Pace = { gap: 1.5, window: 2, falloff: 0, floor: 1 }

/**
 * Tiny WebAudio synth: every sound is a few oscillators and filtered noise,
 * no assets. Music and effects run on separate buses with their own
 * volumes, through a limiter; important moments duck the music and the
 * weapons, and bursts are thinned so a crowded fight stays readable.
 */
export const makeAudio = () => {
  const storage = browserStorage()
  let context: AudioContext | null = null
  let master: GainNode | null = null
  let musicBus: GainNode | null = null
  let musicDuck: GainNode | null = null
  let effectsBus: GainNode | null = null
  let weaponsBus: GainNode | null = null
  let eventsBus: GainNode | null = null
  let white: AudioBuffer | null = null
  let brown: AudioBuffer | null = null
  let music: Music | null = null
  const governor: Governor = makeGovernor(VOICES)
  const pacer: Pacer = makePacer()
  let musicDucked: Duck = NO_DUCK
  let weaponsDucked: Duck = NO_DUCK
  // The track the screen asks for: browsers only allow sound after a tap or key, so it may wait.
  let wanted: Track | null = null
  let muted = (() => {
    try {
      return storage?.getItem("bugkiller:muted") === "1"
    } catch {
      return false
    }
  })()
  let musicLevel = readLevel(storage, MUSIC_VOLUME_KEY, DEFAULT_MUSIC_VOLUME)
  let effectsLevel = readLevel(storage, EFFECTS_VOLUME_KEY, DEFAULT_EFFECTS_VOLUME)

  const settle = (param: AudioParam, value: number) => {
    if (!context) return
    param.cancelScheduledValues(context.currentTime)
    param.setTargetAtTime(value, context.currentTime, SETTLE / 3)
  }

  const ensure = (): AudioContext | null => {
    if (!context) {
      if (typeof AudioContext === "undefined") return null
      const ctx = new AudioContext()
      context = ctx
      // music → duck → music volume ┐
      // weapons (duckable) ┐        ├→ mix → limiter → soft clip → mute → speakers
      // events ────────────┴→ effects volume ┘
      master = ctx.createGain()
      master.gain.value = muted ? 0 : 1
      master.connect(ctx.destination)
      const clipper = ctx.createWaveShaper()
      clipper.curve = softClipCurve()
      clipper.oversample = "2x"
      clipper.connect(master)
      // A brick-wall limiter: stacked blasts get squeezed instead of clipping.
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -6
      limiter.knee.value = 4
      limiter.ratio.value = 20
      limiter.attack.value = 0.002
      limiter.release.value = 0.2
      limiter.connect(clipper)
      const mix = ctx.createGain()
      mix.gain.value = REFERENCE
      mix.connect(limiter)
      musicBus = ctx.createGain()
      musicBus.gain.value = levelGain(musicLevel)
      musicBus.connect(mix)
      musicDuck = ctx.createGain()
      musicDuck.connect(musicBus)
      effectsBus = ctx.createGain()
      effectsBus.gain.value = levelGain(effectsLevel)
      effectsBus.connect(mix)
      weaponsBus = ctx.createGain()
      weaponsBus.connect(effectsBus)
      eventsBus = ctx.createGain()
      eventsBus.connect(effectsBus)
      // Made once: every noise layer plays a slice of these from a random point.
      white = whiteNoise(ctx, 2)
      brown = brownNoise(ctx, 2)
      music = makeMusic(ctx, musicDuck, white)
    }
    if (context.state === "suspended") void context.resume()
    return context
  }

  /** Dips `param` to `depth`, holds it, then lets it back up; deeper requests win over shallower. */
  const duckParam = (param: AudioParam, state: Duck, depth: number, hold: number, release: number): Duck => {
    if (!context) return state
    const now = context.currentTime
    const next = mergeDuck(state, now, depth, hold)
    param.cancelScheduledValues(now)
    param.setValueAtTime(param.value, now)
    param.linearRampToValueAtTime(next.depth, now + 0.02)
    param.setValueAtTime(next.depth, next.until)
    param.linearRampToValueAtTime(1, next.until + release)
    return next
  }

  /** Makes room for something that matters: the music, and optionally the weapons, step back. */
  const duck = (musicDepth: number, hold: number, release: number, weaponsDepth = 1) => {
    if (musicDuck) musicDucked = duckParam(musicDuck.gain, musicDucked, musicDepth, hold, release)
    if (weaponsBus && weaponsDepth < 1) weaponsDucked = duckParam(weaponsBus.gain, weaponsDucked, weaponsDepth, hold, release)
  }

  /** Plays one sound built from `build`'s layers, if the mix has room for it. */
  const sound = (shape: Shape, build: (layers: Layers) => void): boolean => {
    const ctx = ensure()
    if (!ctx || muted || effectsLevel === 0 || !white || !brown) return false
    const bus = shape.bus === "weapons" ? weaponsBus : eventsBus
    if (!bus) return false
    const now = ctx.currentTime
    const paced = shape.pace ? pacer(shape.key ?? "", now, shape.pace) : 1
    if (paced === 0) return false
    const out = ctx.createGain()
    out.gain.value = paced * (shape.gain ?? 1)
    const start = now + 0.005
    const admitted = governor.admit(now, start + shape.length, shape.priority, () => {
      const at = ctx.currentTime
      out.gain.cancelScheduledValues(at)
      out.gain.setValueAtTime(out.gain.value, at)
      out.gain.linearRampToValueAtTime(0, at + STEAL_FADE)
    })
    if (!admitted) return false
    if (shape.pan) {
      const panner = ctx.createStereoPanner()
      panner.pan.value = shape.pan
      out.connect(panner).connect(bus)
    } else {
      out.connect(bus)
    }
    const noiseBuffers = { white, brown }
    build({
      tone: (freq, duration, options = {}) => {
        const at = start + (options.delay ?? 0)
        const volume = options.volume ?? 0.2
        const osc = ctx.createOscillator()
        osc.type = options.type ?? "square"
        osc.frequency.setValueAtTime(freq, at)
        if (options.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * options.slide), at + duration)
        const gain = ctx.createGain()
        // A 3 ms attack: an instant jump from silence clicks.
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.linearRampToValueAtTime(volume, at + 0.003)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration)
        osc.connect(gain).connect(out)
        osc.start(at)
        osc.stop(at + duration + 0.02)
      },
      noise: (duration, options) => {
        const at = start + (options.delay ?? 0)
        const buffer = options.brown ? noiseBuffers.brown : noiseBuffers.white
        const source = ctx.createBufferSource()
        source.buffer = buffer
        const filter = ctx.createBiquadFilter()
        filter.type = options.filter ?? "lowpass"
        filter.Q.value = options.q ?? 0.7
        filter.frequency.setValueAtTime(options.from, at)
        filter.frequency.exponentialRampToValueAtTime(options.to, at + duration)
        const gain = ctx.createGain()
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.linearRampToValueAtTime(options.volume, at + 0.003)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration)
        source.connect(filter).connect(gain).connect(out)
        const offset = Math.random() * Math.max(0, buffer.duration - duration - 0.05)
        source.start(at, offset, duration + 0.02)
      }
    })
    return true
  }

  /** A little pitch spread, so a stream of the same shot does not drone. */
  const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount
  let pairSide = 1

  return {
    /** Call from a tap or key press: starts sound, and any music waiting for it. */
    unlock: () => {
      ensure()
      if (wanted) music?.play(wanted)
    },
    toggleMute: () => {
      muted = !muted
      try {
        storage?.setItem("bugkiller:muted", muted ? "1" : "0")
      } catch {
        // Storage blocked: the choice lasts until the page closes.
      }
      if (master) settle(master.gain, muted ? 0 : 1)
      return muted
    },
    isMuted: () => muted,
    /** The music's volume, 0 to 1; 1 is the reference mix. Remembered on this browser. */
    setMusicVolume: (value: number) => {
      musicLevel = clampLevel(value, musicLevel)
      writeLevel(storage, MUSIC_VOLUME_KEY, musicLevel)
      if (musicBus) settle(musicBus.gain, levelGain(musicLevel))
    },
    /** The effects' volume, 0 to 1; 1 is the reference mix. Remembered on this browser. */
    setEffectsVolume: (value: number) => {
      effectsLevel = clampLevel(value, effectsLevel)
      writeLevel(storage, EFFECTS_VOLUME_KEY, effectsLevel)
      if (effectsBus) settle(effectsBus.gain, levelGain(effectsLevel))
    },
    musicVolume: () => musicLevel,
    effectsVolume: () => effectsLevel,
    /** The background loop for what is on screen; `null` stops it, keeping its place. */
    music: (track: Track | null) => {
      wanted = track
      if (!track) music?.stop()
      else if (context) music?.play(track)
    },
    /** A fresh run starts the music from the top. */
    rewindMusic: () => music?.rewind(),
    shoot: (weapon: WeaponKind = "gun") => {
      if (weapon === "flameWar") {
        // A gas burner roaring: a band of hiss over a low brown rumble; the puffs overlap into one roar.
        sound({ bus: "weapons", priority: Priority.weapon, length: 0.2, pace: FLAME, key: "flame" }, ({ tone, noise }) => {
          noise(0.18, { volume: 0.07, filter: "bandpass", from: 1400 * jitter(0.1), to: 600, q: 0.9 })
          noise(0.2, { volume: 0.16, brown: true, from: 700, to: 200 })
          tone(85 * jitter(0.05), 0.16, { type: "sawtooth", volume: 0.022, slide: 0.8 })
        })
      } else if (weapon === "pairProgramming") {
        // Two keyboards at once: the same blip a fifth apart, the pair trading sides.
        pairSide = -pairSide
        const pitch = jitter(0.02)
        sound({ bus: "weapons", priority: Priority.weapon, length: 0.08, pace: SHOT, key: "pair", pan: 0.3 * pairSide }, ({ tone, noise }) => {
          noise(0.02, { volume: 0.05, filter: "highpass", from: 3500, to: 2500 })
          tone(740 * pitch, 0.055, { type: "square", volume: 0.034, slide: 0.5 })
          tone(1110 * pitch, 0.055, { type: "square", volume: 0.028, slide: 0.5, delay: 0.015 })
          tone(170, 0.06, { type: "triangle", volume: 0.07, slide: 0.45 })
        })
      } else if (weapon === "pushForce") {
        // A rocket leaving: a deep kick, a rising whoosh, the motor catching.
        sound({ bus: "weapons", priority: Priority.feedback, length: 0.4, pace: ROCKET, key: "rocket" }, ({ tone, noise }) => {
          tone(150, 0.22, { type: "sine", volume: 0.26, slide: 0.3 })
          noise(0.35, { volume: 0.16, filter: "bandpass", from: 500, to: 2800, q: 1.2 })
          noise(0.12, { volume: 0.12, brown: true, from: 900, to: 200 })
          tone(120, 0.22, { type: "sawtooth", volume: 0.06, slide: 2.2, delay: 0.03 })
        })
      } else {
        // The basic gun: a crack, a chiptune blip, a small thump for weight.
        const pitch = jitter(0.025)
        sound({ bus: "weapons", priority: Priority.weapon, length: 0.07, pace: SHOT, key: "gun" }, ({ tone, noise }) => {
          noise(0.018, { volume: 0.05, filter: "highpass", from: 3000, to: 2000 })
          tone(880 * pitch, 0.05, { type: "square", volume: 0.04, slide: 0.5 })
          tone(160 * pitch, 0.06, { type: "triangle", volume: 0.08, slide: 0.4 })
        })
      }
    },
    counter: (returned: boolean) =>
      sound({ bus: "events", priority: Priority.feedback, length: 0.28, pace: ONCE, key: "catch" }, ({ tone, noise }) => {
        noise(0.055, { volume: 0.09, filter: "bandpass", from: 3400, to: 480 })
        tone(294, 0.09, { type: "triangle", slide: 2, volume: 0.15 })
        tone(880, 0.14, { type: "sine", volume: 0.085, delay: 0.035 })
        if (returned) tone(1175, 0.2, { type: "sine", volume: 0.065, delay: 0.075 })
      }),
    deflect: () =>
      sound({ bus: "weapons", priority: Priority.weapon, length: 0.12, pace: ONCE, key: "deflect" }, ({ tone }) => {
        tone(740, 0.11, { type: "sine", volume: 0.065 })
        tone(1730, 0.065, { type: "sine", volume: 0.035 })
      }),
    hit: () =>
      sound({ bus: "weapons", priority: Priority.weapon, length: 0.05, pace: HIT, key: "hit" }, ({ tone, noise }) => {
        noise(0.025, { volume: 0.06, filter: "bandpass", from: 2600, to: 1500, q: 1.5 })
        tone(220 * jitter(0.04), 0.045, { type: "triangle", volume: 0.09, slide: 0.65 })
      }),
    kill: (combo: number) => {
      const base = 330 * Math.pow(2, Math.min(combo, 24) / 12)
      sound({ bus: "events", priority: Priority.feedback, length: 0.18, pace: KILL, key: "kill" }, ({ tone, noise }) => {
        noise(0.06, { volume: 0.08, filter: "bandpass", from: 1800, to: 500, q: 1 })
        tone(base, 0.09, { type: "square", volume: 0.085 })
        tone(base * 1.5, 0.12, { type: "triangle", volume: 0.08, delay: 0.05 })
      })
    },
    hurt: () => {
      const played = sound({ bus: "events", priority: Priority.critical, length: 0.34, pace: HURT, key: "hurt" }, ({ tone, noise }) => {
        // A body blow: a sub thud, a dull crunch, a falling buzz.
        tone(90, 0.2, { type: "sine", volume: 0.3, slide: 0.45 })
        noise(0.25, { volume: 0.32, brown: true, from: 1400, to: 120 })
        noise(0.06, { volume: 0.12, filter: "bandpass", from: 1800, to: 900 })
        tone(140, 0.3, { type: "sawtooth", volume: 0.13, slide: 0.4 })
      })
      if (played) duck(0.4, 0.2, 0.45, 0.45)
    },
    pickup: () =>
      sound({ bus: "events", priority: Priority.cue, length: 0.3, pace: ONCE, key: "pickup" }, ({ tone }) => {
        ;[523, 659, 784, 1046].forEach((f, i) => tone(f, 0.1, { type: "triangle", volume: 0.1, delay: i * 0.05 }))
        tone(2093, 0.12, { type: "sine", volume: 0.03, delay: 0.15 })
      }),
    /** The turret booting up: a rising modem chirp. */
    turret: () =>
      sound({ bus: "events", priority: Priority.cue, length: 0.3, pace: ONCE, key: "turret" }, ({ tone }) => {
        ;[440, 880, 660, 1320].forEach((f, i) => tone(f, 0.08, { type: "square", volume: 0.06, delay: i * 0.06 }))
      }),
    /** A confident wrong answer: a wobbly descending blip. */
    hallucination: () =>
      sound({ bus: "events", priority: Priority.feedback, length: 0.26, pace: ONCE, key: "hallucination" }, ({ tone }) => {
        tone(900, 0.25, { type: "sine", volume: 0.08, slide: 0.4 })
        tone(905, 0.25, { type: "sine", volume: 0.05, slide: 0.42 })
      }),
    bomb: () => {
      const played = sound({ bus: "events", priority: Priority.major, length: 1, pace: ONCE, key: "bomb" }, ({ tone, noise }) => {
        // git reset --hard: a crack, a long low roll, a sinking saw.
        noise(0.08, { volume: 0.3, filter: "highpass", from: 2500, to: 800 })
        tone(70, 0.45, { type: "sine", volume: 0.35, slide: 0.4 })
        noise(0.95, { volume: 0.5, brown: true, from: 2200, to: 60 })
        noise(0.6, { volume: 0.2, from: 3000, to: 200 })
        tone(90, 0.8, { type: "sawtooth", volume: 0.18, slide: 0.3 })
      })
      if (played) duck(0.5, 0.45, 0.8, 0.6)
    },
    /** A rocket going off: shorter and drier than git reset --hard. */
    explosion: () =>
      sound({ bus: "events", priority: Priority.cue, length: 0.6, pace: BLAST, key: "blast" }, ({ tone, noise }) => {
        tone(65, 0.3, { type: "sine", volume: 0.28, slide: 0.45 })
        noise(0.55, { volume: 0.4, brown: true, from: 2000, to: 70 })
        noise(0.15, { volume: 0.16, from: 4000, to: 600 })
        tone(70, 0.4, { type: "sawtooth", volume: 0.1, slide: 0.35 })
      }),
    dash: () =>
      sound({ bus: "events", priority: Priority.feedback, length: 0.13, pace: ONCE, key: "dash" }, ({ noise }) => {
        noise(0.12, { volume: 0.12, filter: "bandpass", from: 1200, to: 4500, q: 0.8 })
      }),
    /** A Breakpoint set down: the editor's click in the gutter. */
    breakpointSet: () =>
      sound({ bus: "events", priority: Priority.feedback, length: 0.05, pace: ONCE, key: "breakpointSet" }, ({ tone }) => {
        tone(1320, 0.04, { type: "square", volume: 0.06, slide: 0.8 })
      }),
    /** A Breakpoint hit: everything in reach stops, with a cold glassy chime. */
    breakpoint: () =>
      sound({ bus: "events", priority: Priority.cue, length: 0.3, pace: ONCE, key: "breakpoint" }, ({ tone, noise }) => {
        noise(0.3, { volume: 0.2, filter: "highpass", from: 6000, to: 2500 })
        ;[1568, 1175, 784].forEach((f, i) => tone(f, 0.16, { type: "sine", volume: 0.1, delay: i * 0.05 }))
      }),
    /** A Deploying bug's fuse: beeps that speed up over its second. */
    fuse: () =>
      sound({ bus: "events", priority: Priority.cue, length: 0.98, pace: ONCE, key: "fuse" }, ({ tone }) => {
        ;[0, 0.3, 0.52, 0.68, 0.8, 0.9].forEach((delay, i) => tone(880 + i * 90, 0.06, { type: "square", volume: 0.07, delay }))
      }),
    /** It went to production: a short, dry blast, smaller than git reset --hard. */
    deploy: () => {
      const played = sound({ bus: "events", priority: Priority.major, length: 0.5, pace: BLAST, key: "deploy" }, ({ tone, noise }) => {
        tone(80, 0.25, { type: "sine", volume: 0.3, slide: 0.45 })
        noise(0.45, { volume: 0.42, brown: true, from: 2200, to: 80 })
        tone(120, 0.35, { type: "sawtooth", volume: 0.14, slide: 0.35 })
      })
      if (played) duck(0.65, 0.2, 0.4)
    },
    reopen: () =>
      sound({ bus: "events", priority: Priority.cue, length: 0.3, pace: ONCE, key: "reopen" }, ({ tone }) => {
        ;[400, 300, 200].forEach((f, i) => tone(f, 0.12, { type: "sawtooth", volume: 0.08, delay: i * 0.08 }))
      }),
    chat: (angry: boolean) =>
      sound({ bus: "events", priority: Priority.cue, length: 0.4, pace: ONCE, key: "chat" }, ({ tone }) => {
        const notes = angry ? [988, 988, 988] : [784, 1175]
        notes.forEach((f, i) => tone(f, 0.12, { type: angry ? "square" : "sine", volume: angry ? 0.1 : 0.15, delay: i * (angry ? 0.09 : 0.12) }))
      }),
    success: () => {
      const played = sound({ bus: "events", priority: Priority.major, length: 0.6, pace: ONCE, key: "outcome" }, ({ tone }) => {
        ;[523, 659, 784].forEach((f, i) => tone(f, 0.18, { type: "sine", volume: 0.15, delay: i * 0.08 }))
        tone(1046, 0.3, { type: "triangle", volume: 0.08, delay: 0.24 })
      })
      if (played) duck(0.6, 0.4, 0.5)
    },
    failure: () => {
      const played = sound({ bus: "events", priority: Priority.major, length: 0.6, pace: ONCE, key: "outcome" }, ({ tone }) => {
        ;[392, 330, 262].forEach((f, i) => tone(f, 0.2, { type: "sawtooth", volume: 0.08, delay: i * 0.12 }))
      })
      if (played) duck(0.6, 0.4, 0.5)
    },
    boss: () => {
      // The boss phase may announce itself twice in a row; one sting is enough.
      const played = sound({ bus: "events", priority: Priority.critical, length: 1.6, pace: STING, key: "boss" }, ({ tone, noise }) => {
        tone(55, 1.4, { type: "sawtooth", volume: 0.22, slide: 1.5 })
        tone(82, 1.4, { type: "square", volume: 0.09, slide: 1.5, delay: 0.2 })
        tone(45, 0.5, { type: "sine", volume: 0.3, slide: 0.6 })
        noise(1.2, { volume: 0.16, brown: true, from: 300, to: 1200 })
      })
      if (played) duck(0.35, 1.1, 1.2, 0.7)
    },
    bossDown: () => {
      const played = sound({ bus: "events", priority: Priority.climax, length: 1.7, pace: STING, key: "bossDown" }, ({ tone, noise }) => {
        tone(60, 0.6, { type: "sine", volume: 0.35, slide: 0.4 })
        noise(1.6, { volume: 0.45, brown: true, from: 3000, to: 50 })
        noise(0.4, { volume: 0.18, from: 5000, to: 500 })
        ;[262, 330, 392, 523, 659, 784].forEach((f, i) => tone(f, 0.25, { type: "triangle", volume: 0.12, delay: 0.3 + i * 0.09 }))
      })
      if (played) duck(0.25, 1.3, 1.5, 0.5)
    },
    /** "Ah ah ah": three falling squawks, louder for Ugo. */
    laugh: (loud: boolean) =>
      sound({ bus: "events", priority: Priority.cue, length: 0.55, pace: ONCE, key: "laugh" }, ({ tone }) => {
        ;[520, 470, 420, 380].forEach((f, i) => tone(f, 0.11, { type: "sawtooth", volume: loud ? 0.14 : 0.08, slide: 0.8, delay: i * 0.13 }))
      }),
    /** A chat ping from a colleague: softer than a client's. */
    nudge: () =>
      sound({ bus: "events", priority: Priority.cue, length: 0.27, pace: ONCE, key: "nudge" }, ({ tone }) => {
        ;[660, 990].forEach((f, i) => tone(f, 0.15, { type: "sine", volume: 0.12, delay: i * 0.1 }))
      }),
    teleport: () =>
      sound({ bus: "events", priority: Priority.feedback, length: 0.16, pace: ONCE, key: "teleport" }, ({ tone }) => {
        tone(1200, 0.15, { type: "sine", volume: 0.08, slide: 0.2 })
      }),
    /** A call coming in: the Meet ringtone, or Slack's knock-knock. */
    ring: (kind: "meet" | "slack") =>
      sound({ bus: "events", priority: Priority.cue, length: kind === "meet" ? 0.85 : 0.22, pace: ONCE, key: "ring" }, ({ tone }) => {
        if (kind === "meet") [0, 0.5].forEach((at) => [659, 880].forEach((f, i) => tone(f, 0.16, { type: "sine", volume: 0.14, delay: at + i * 0.17 })))
        else [0, 0.13].forEach((at) => tone(520, 0.07, { type: "triangle", volume: 0.16, slide: 0.7, delay: at }))
      }),
    /** A Slack message read. */
    ping: () =>
      sound({ bus: "events", priority: Priority.feedback, length: 0.09, pace: ONCE, key: "ping" }, ({ tone }) => {
        tone(1320, 0.08, { type: "sine", volume: 0.1, slide: 1.2 })
      })
  }
}

/** Brown noise (integrated white noise): a rumble with its weight in the lows, normalized to ±1. */
const brownNoise = (ctx: BaseAudioContext, seconds: number): AudioBuffer => {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  let peak = 0
  for (let i = 0; i < data.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
    data[i] = last
    peak = Math.max(peak, Math.abs(last))
  }
  if (peak > 0) for (let i = 0; i < data.length; i++) data[i] = data[i]! / peak
  return buffer
}

export type Audio = ReturnType<typeof makeAudio>
