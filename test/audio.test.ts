import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "node:test"

/**
 * A stand-in for WebAudio, just enough for the synth: it records what gets
 * made and how params move, so the mix can be checked without a browser.
 */
class FakeParam {
  value: number
  readonly ramps: Array<{ kind: string; value: number; at: number }> = []
  constructor(value = 0) {
    this.value = value
  }
  setValueAtTime(value: number, at: number) {
    this.ramps.push({ kind: "set", value, at })
    return this
  }
  linearRampToValueAtTime(value: number, at: number) {
    this.ramps.push({ kind: "linear", value, at })
    return this
  }
  exponentialRampToValueAtTime(value: number, at: number) {
    assert.ok(value > 0, "an exponential ramp to 0 throws in browsers")
    this.ramps.push({ kind: "exp", value, at })
    return this
  }
  setTargetAtTime(value: number, at: number) {
    this.ramps.push({ kind: "target", value, at })
    return this
  }
  cancelScheduledValues() {
    return this
  }
}

class FakeNode {
  readonly kind: string
  readonly outputs: FakeNode[] = []
  constructor(kind: string) {
    this.kind = kind
  }
  connect<T extends FakeNode>(node: T): T {
    this.outputs.push(node)
    return node
  }
  disconnect() {}
}

class FakeBuffer {
  readonly duration: number
  private readonly data: Float32Array
  constructor(length: number, sampleRate: number) {
    this.duration = length / sampleRate
    this.data = new Float32Array(length)
  }
  getChannelData() {
    return this.data
  }
}

let contexts: FakeContext[] = []

class FakeContext {
  currentTime = 0
  state = "running"
  readonly sampleRate = 8000
  readonly destination = new FakeNode("destination")
  readonly made = new Map<string, number>()
  readonly gains: Array<FakeNode & { gain: FakeParam }> = []
  constructor() {
    contexts.push(this)
  }
  private count(kind: string) {
    this.made.set(kind, (this.made.get(kind) ?? 0) + 1)
  }
  resume() {
    return Promise.resolve()
  }
  createGain() {
    this.count("gain")
    const node = Object.assign(new FakeNode("gain"), { gain: new FakeParam(1) })
    this.gains.push(node)
    return node
  }
  createOscillator() {
    this.count("oscillator")
    return Object.assign(new FakeNode("oscillator"), {
      type: "sine",
      frequency: new FakeParam(440),
      detune: new FakeParam(0),
      setPeriodicWave() {},
      start() {},
      stop() {}
    })
  }
  createBiquadFilter() {
    this.count("filter")
    return Object.assign(new FakeNode("filter"), { type: "lowpass", frequency: new FakeParam(350), Q: new FakeParam(1) })
  }
  createBufferSource() {
    this.count("source")
    return Object.assign(new FakeNode("source"), { buffer: null, start() {} })
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    this.count("buffer")
    return new FakeBuffer(length, sampleRate)
  }
  createDynamicsCompressor() {
    this.count("compressor")
    const param = () => new FakeParam()
    return Object.assign(new FakeNode("compressor"), { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() })
  }
  createWaveShaper() {
    this.count("shaper")
    return Object.assign(new FakeNode("shaper"), { curve: null, oversample: "none" })
  }
  createStereoPanner() {
    this.count("panner")
    return Object.assign(new FakeNode("panner"), { pan: new FakeParam(0) })
  }
  createPeriodicWave() {
    return {}
  }
}

const storage = new Map<string, string>()
const globals = globalThis as unknown as Record<string, unknown>

beforeEach(() => {
  contexts = []
  storage.clear()
  globals.AudioContext = FakeContext
  globals.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value)
  }
  globals.window = globalThis
})

afterEach(() => {
  for (const key of ["AudioContext", "localStorage", "window"]) delete globals[key]
})

const { makeAudio } = await import("../src/host/audio.ts")

const started = () => {
  const audio = makeAudio()
  audio.unlock()
  const ctx = contexts[contexts.length - 1]!
  return { audio, ctx }
}

/** The gain node feeding the limiter's mix from a bus: found by walking from the node a sound plays into. */
const busGains = (ctx: FakeContext) => {
  // In creation order: master, mix, music bus, music duck, effects bus, weapons bus, events bus.
  const [master, mix, music, duck, effects, weapons, events] = ctx.gains
  return { master: master!, mix: mix!, music: music!, duck: duck!, effects: effects!, weapons: weapons!, events: events! }
}

test("volumes default sensibly, stay in [0, 1] and are remembered on this browser", () => {
  const audio = makeAudio()
  assert.equal(audio.musicVolume(), 0.8)
  assert.equal(audio.effectsVolume(), 1)
  audio.setMusicVolume(0.25)
  audio.setEffectsVolume(1.6)
  assert.equal(audio.musicVolume(), 0.25)
  assert.equal(audio.effectsVolume(), 1)
  audio.setEffectsVolume(Number.NaN)
  assert.equal(audio.effectsVolume(), 1, "junk keeps the current level")
  audio.setEffectsVolume(-1)
  assert.equal(audio.effectsVolume(), 0)
  const again = makeAudio()
  assert.equal(again.musicVolume(), 0.25)
  assert.equal(again.effectsVolume(), 0)
  assert.equal(contexts.length, 0, "setting volumes before a tap starts no audio")
})

test("a level chosen before the first tap applies to its bus, and later changes glide to it", () => {
  storage.set("bugkiller:musicVolume", "0.5")
  const { audio, ctx } = started()
  const { music, effects, duck } = busGains(ctx)
  assert.equal(music.gain.value, 0.25)
  assert.equal(effects.gain.value, 1)
  assert.equal(duck.gain.value, 1)
  audio.setEffectsVolume(0.5)
  assert.deepEqual(effects.gain.ramps.at(-1), { kind: "target", value: 0.25, at: 0 })
})

test("noise is made once per context, never per sound", () => {
  const { audio, ctx } = started()
  const buffers = ctx.made.get("buffer")
  assert.equal(buffers, 2, "one white and one brown buffer, shared with the music")
  for (let i = 0; i < 200; i++) {
    ctx.currentTime += 0.1
    audio.shoot("flameWar")
    audio.shoot("pushForce")
    audio.hurt()
    audio.explosion()
    if (i % 20 === 0) audio.bomb()
  }
  audio.music("boss")
  assert.equal(ctx.made.get("buffer"), buffers)
  assert.ok((ctx.made.get("source") ?? 0) > 200, "the noise layers did play")
  audio.music(null)
})

test("a frame full of hits plays as one, and a sustained flurry stays bounded and quieter", () => {
  const { audio, ctx } = started()
  const before = ctx.made.get("oscillator") ?? 0
  for (let i = 0; i < 50; i++) audio.hit()
  assert.equal((ctx.made.get("oscillator") ?? 0) - before, 1, "fifty hits on one frame: one sound")
  const voices = ctx.gains.length
  for (let i = 0; i < 300; i++) {
    ctx.currentTime += 0.005
    audio.hit()
  }
  // One hit every 5 ms for 1.5 s: at most one per 30 ms gets through.
  const played = ctx.gains.slice(voices).filter((node) => node.outputs[0] === busGains(ctx).weapons)
  assert.ok(played.length <= 51, `${played.length} hits played`)
  assert.ok(played.length >= 40)
  assert.ok(played.at(-1)!.gain.value < 0.5, "a long flurry is quieter than a single hit")
})

test("deflections ring once per burst without silencing a damaging hit", () => {
  const { audio, ctx } = started()
  const before = ctx.made.get("oscillator") ?? 0
  for (let i = 0; i < 10; i++) {
    audio.deflect()
    ctx.currentTime += 0.02
  }
  assert.equal(ctx.made.get("oscillator"), before + 2)
  audio.hit()
  assert.equal(ctx.made.get("oscillator"), before + 3)
})

test("weapons are not throttled by each other: a turret's shot never swallows a rocket", () => {
  const { audio, ctx } = started()
  const weapons = busGains(ctx).weapons
  const sounds = () => ctx.gains.filter((node) => node.outputs[0] === weapons || node.outputs[0]?.kind === "panner").length
  audio.shoot("gun")
  audio.shoot("pushForce")
  audio.shoot("flameWar")
  audio.shoot("pairProgramming")
  assert.equal(sounds(), 4)
  audio.shoot("gun")
  assert.equal(sounds(), 4, "the same gun twice on one frame plays once")
})

test("getting hurt ducks the music and the weapons, then lets them back up", () => {
  const { audio, ctx } = started()
  const { duck, weapons } = busGains(ctx)
  ctx.currentTime = 2
  audio.hurt()
  const dip = duck.gain.ramps.find((ramp) => ramp.kind === "linear" && ramp.value < 1)
  assert.ok(dip && dip.value <= 0.5, "music dips")
  assert.equal(duck.gain.ramps.at(-1)!.value, 1, "and recovers")
  assert.ok(duck.gain.ramps.at(-1)!.at < 3, "within a second")
  assert.ok(weapons.gain.ramps.some((ramp) => ramp.kind === "linear" && ramp.value < 0.6), "weapons dip")
  // A bomb right after holds the duck at the deeper of the two.
  audio.bomb()
  const holds = duck.gain.ramps.filter((ramp) => ramp.kind === "set" && ramp.at > 2)
  assert.ok(holds.at(-1)!.value <= dip!.value)
})

test("a boss announced twice in a row stings once", () => {
  const { audio, ctx } = started()
  const before = ctx.made.get("oscillator") ?? 0
  audio.boss()
  const one = (ctx.made.get("oscillator") ?? 0) - before
  audio.boss()
  ctx.currentTime += 0.5
  audio.boss()
  assert.equal((ctx.made.get("oscillator") ?? 0) - before, one)
  ctx.currentTime += 2
  audio.boss()
  assert.equal((ctx.made.get("oscillator") ?? 0) - before, one * 2)
})

test("muted or at zero effects, sounds make no nodes, and mute is remembered", () => {
  const { audio, ctx } = started()
  assert.equal(audio.toggleMute(), true)
  assert.equal(storage.get("bugkiller:muted"), "1")
  assert.deepEqual(busGains(ctx).master.gain.ramps.at(-1), { kind: "target", value: 0, at: 0 })
  const before = ctx.gains.length
  audio.shoot("pushForce")
  audio.bomb()
  assert.equal(ctx.gains.length, before)
  assert.equal(makeAudio().isMuted(), true)
  assert.equal(audio.toggleMute(), false)
  audio.setEffectsVolume(0)
  audio.hurt()
  assert.equal(ctx.gains.length, before)
  audio.setEffectsVolume(0.7)
  audio.hurt()
  assert.ok(ctx.gains.length > before)
})

test("music waits for the first tap, then plays through its own bus", () => {
  const audio = makeAudio()
  audio.music("menu")
  assert.equal(contexts.length, 0, "no sound before a tap or key")
  audio.unlock()
  const ctx = contexts[0]!
  assert.ok((ctx.made.get("oscillator") ?? 0) > 0, "the menu loop started")
  audio.music(null)
})
