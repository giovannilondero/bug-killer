/**
 * The mixing rules of the audio engine, kept free of WebAudio so they can be
 * tested: volume levels and their storage, how many sounds may ring at once
 * and which one gives way, how a burst of the same sound is thinned out, and
 * how ducks of the music and the weapons combine.
 */

/** Where a level is remembered: `localStorage`, or a stand-in in tests. */
export interface LevelStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const MUSIC_VOLUME_KEY = "bugkiller:musicVolume"
export const EFFECTS_VOLUME_KEY = "bugkiller:effectsVolume"
/** 100% is the mix as designed; music starts a little under it so effects read first. */
export const DEFAULT_MUSIC_VOLUME = 0.8
export const DEFAULT_EFFECTS_VOLUME = 1

/** A volume slider's value, kept in [0, 1]; anything not a number counts as `fallback`. */
export const clampLevel = (value: number, fallback = 1): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback)

/**
 * The gain for a slider value: squared, so the slider feels even to the ear
 * (half way is about -12 dB, not -6 dB) and 1 is exactly the reference level.
 */
export const levelGain = (level: number): number => {
  const clamped = clampLevel(level, 0)
  return clamped * clamped
}

/** The stored level, or `fallback` when there is none, it is unreadable, or storage is blocked. */
export const readLevel = (storage: LevelStorage | null, key: string, fallback: number): number => {
  try {
    const raw = storage?.getItem(key)
    if (raw === null || raw === undefined || raw.trim() === "") return fallback
    return clampLevel(Number(raw), fallback)
  } catch {
    return fallback
  }
}

/** Remembers `level`, quietly doing without when storage is blocked or full. */
export const writeLevel = (storage: LevelStorage | null, key: string, level: number): void => {
  try {
    storage?.setItem(key, String(Math.round(clampLevel(level) * 1000) / 1000))
  } catch {
    // A private window or full storage: the level still applies until the page closes.
  }
}

/** The browser's storage, or `null` where touching it throws. */
export const browserStorage = (): LevelStorage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}

/** How much a sound matters when the mix is crowded: a higher one may cut a lower one short. */
export const Priority = {
  /** Shots and hits: many, short, and the first to go. */
  weapon: 1,
  /** Kills, dashes, small cues. */
  feedback: 2,
  /** Pickups, chat, blasts. */
  cue: 3,
  /** Bombs, outcomes. */
  major: 4,
  /** Getting hurt, a boss arriving. */
  critical: 5,
  /** A boss going down. */
  climax: 6
} as const

interface Voice {
  readonly end: number
  readonly priority: number
  readonly release: () => void
}

/**
 * Caps how many sounds ring at once. When full, a new sound takes the place
 * of the least important one still ringing (the oldest among equals), as
 * long as that one matters no more than it; otherwise the new sound is
 * dropped. The victim's `release` fades it out quickly.
 */
export const makeGovernor = (limit: number) => {
  const voices: Voice[] = []
  const prune = (now: number) => {
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i]!.end <= now) voices.splice(i, 1)
  }
  return {
    admit: (now: number, end: number, priority: number, release: () => void): boolean => {
      prune(now)
      if (voices.length >= limit) {
        let victim = 0
        for (let i = 1; i < voices.length; i++) {
          const a = voices[i]!
          const b = voices[victim]!
          if (a.priority < b.priority || (a.priority === b.priority && a.end < b.end)) victim = i
        }
        if (voices[victim]!.priority > priority) return false
        voices[victim]!.release()
        voices.splice(victim, 1)
      }
      voices.push({ end, priority, release })
      return true
    },
    /** The sounds still ringing at `now`. */
    count: (now: number): number => {
      prune(now)
      return voices.length
    }
  }
}

export type Governor = ReturnType<typeof makeGovernor>

/** How a burst of one sound is thinned: a minimum gap, then each recent repeat quieter. */
export interface Pace {
  /** Seconds that must pass between two plays; closer ones are dropped. */
  readonly gap: number
  /** Seconds of history that count as a burst. */
  readonly window: number
  /** How much quieter each recent repeat makes the next one. */
  readonly falloff: number
  /** The quietest a repeat gets, as a factor of its full volume. */
  readonly floor: number
}

/**
 * Thins out bursts per sound key: returns the factor to play a sound at, or
 * 0 to drop it. Ten hits in a frame should sound like a flurry, not ten
 * times as loud.
 */
export const makePacer = () => {
  const history = new Map<string, number[]>()
  return (key: string, now: number, pace: Pace): number => {
    let times = history.get(key)
    if (!times) {
      times = []
      history.set(key, times)
    }
    while (times.length > 0 && now - times[0]! > pace.window) times.shift()
    const last = times[times.length - 1]
    if (last !== undefined && now - last < pace.gap) return 0
    const scale = Math.max(pace.floor, 1 / (1 + pace.falloff * times.length))
    times.push(now)
    return scale
  }
}

export type Pacer = ReturnType<typeof makePacer>

/** A duck in progress on one bus: how low it holds, and until when. */
export interface Duck {
  readonly depth: number
  readonly until: number
}

export const NO_DUCK: Duck = { depth: 1, until: 0 }

/**
 * Combines a new duck with the one in progress: a deeper duck takes over,
 * a shallower one only keeps the current depth held longer. So a hit taken
 * during a bomb never lifts the music back up early.
 */
export const mergeDuck = (current: Duck, now: number, depth: number, hold: number): Duck => {
  const until = now + hold
  if (current.until <= now) return { depth, until }
  return { depth: Math.min(current.depth, depth), until: Math.max(current.until, until) }
}

/**
 * A soft clipper's curve over [-1, 1]: straight up to `knee`, then bending
 * smoothly so the output never passes ±1. It catches the few milliseconds a
 * limiter needs to react; below the knee it changes nothing.
 */
export const softClipCurve = (points = 2048, knee = 0.8): Float32Array<ArrayBuffer> => {
  const curve = new Float32Array(points)
  const room = 1 - knee
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * 2 - 1
    const size = Math.abs(x)
    curve[i] = size <= knee ? x : Math.sign(x) * (knee + room * Math.tanh((size - knee) / room))
  }
  return curve
}
