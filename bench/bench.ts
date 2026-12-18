// Renderer benchmark (`pnpm dev`, then /bench/?bugs=300, or /bench/?renderer=canvas&bugs=300).
// Three.js is the default renderer; `?renderer=canvas` picks the Canvas 2D fallback.
// Draws a crowded arena from a real simulation's view, with the bugs orbiting the player, and records
// per frame: the whole draw on the CPU, the Three world part of it (from `window.__glacierStats`, which the
// renderer fills for this benchmark; the rest is the HUD and overlays), draw calls, triangles, the GPU time when the
// browser exposes a timer query, and the time between frames. Results land in `window.__bench`.
// `?scene=<fixture>` instead draws one saved view still and sets `window.__ready`, for screenshots (dev only:
// the fixtures never ship). Run by hand, a results panel opens once the numbers are in, after the measured frames.
// `vite build --mode bench` also builds this page, for real devices; the game's own build never includes it.
import { endlessLevel, levels } from "../src/content/levels.ts"
import { STACK } from "../src/sim/constants.ts"
import { createRenderer } from "../src/host/renderer.ts"
import { createSimulation, idleInput } from "../src/sim/simulation.ts"
import type { View } from "../src/sim/simulation.ts"
import "../src/style.css"
import "../src/glacier.css"

const params = new URLSearchParams(location.search)

// Seeded randomness, so every run (and every renderer) draws the same frames.
let seed = 42
Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))

/** Stats the Three renderer leaves after each draw. */
type GlacierStats = { bossModel?: string; worldMs: number; calls: number; triangles: number }
const glacierStats = () => Reflect.get(window, "__glacierStats") as GlacierStats | undefined

/** The GPU the page draws with, as WebGL reports it (unmasked when allowed). */
const gpuName = (gl: WebGLRenderingContext | WebGL2RenderingContext | null) => {
  let probe: WebGLRenderingContext | WebGL2RenderingContext | null = gl
  try {
    probe ??= document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl")
  } catch {
    probe = null
  }
  if (!probe) return { vendor: "none", renderer: "no WebGL" }
  const info = probe.getExtension("WEBGL_debug_renderer_info")
  return {
    vendor: String(probe.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : probe.VENDOR)),
    renderer: String(probe.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : probe.RENDERER))
  }
}

const mount = document.querySelector<HTMLCanvasElement>("#game")!

// `?scene=boss-GLC-37`: draw one saved view still for a few frames, for screenshots.
const scene = params.get("scene")
if (scene && !import.meta.env.DEV) throw new Error("?scene= needs the dev server: the fixtures are not part of a build")
if (scene) {
  // Not a literal `new URL("…", import.meta.url)`, which a build would copy into the output as an asset.
  const fixturesPath = "./fixtures.json"
  const fixtures = (await (await fetch(new URL(fixturesPath, import.meta.url))).json()) as Record<string, View>
  const still = fixtures[scene]
  if (!still) throw new Error(`no scene ${scene}: ${Object.keys(fixtures).join(", ")}`)
  const made = createRenderer(mount, true)
  await made.ready
  const r = made.renderer
  await r.prepare(still.level)
  // Presented frames, not a tight loop, so a WebGL canvas has really shown the last one.
  for (let i = 0; i < 40; i++) {
    await nextFrame()
    // The last frame aims at a bug, to show its tooltip.
    const aimed = i === 39 && still.bugs[0] ? r.toScreen(still.bugs[0].position) : null
    r.draw(still, aimed ? { x: aimed.x + 6, y: aimed.y } : { x: innerWidth / 2, y: innerHeight / 2 }, 1 / 60)
  }
  await nextFrame()
  await nextFrame()
  Object.assign(window, { __ready: true, __renderer: made.canvas.dataset.renderer ?? "unknown" })
  await new Promise(() => {})
}

/** A whole number from the query within [min, max], or the fallback when missing or not a number. */
const intParam = (key: string, fallback: number, min: number, max: number) => {
  const raw = params.get(key)
  const n = raw === null || raw.trim() === "" ? NaN : Number(raw)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
}
const count = intParam("bugs", 300, 1, 5000)
const frames = intParam("frames", 600, 30, navigator.webdriver ? 100000 : 6000)
const warmup = intParam("warmup", 120, params.get("workload") === "combat" ? 1 : 0, 1200)

// A run by hand (not a driven browser) gets the results panel; `?panel=0` turns it off.
const manual = params.get("panel") === "1" || (!navigator.webdriver && params.get("panel") !== "0")
const combat = params.get("workload") === "combat"

// Anything that makes the frame times say less about the device: flagged, never silently mixed in.
const invalid = new Set<string>()
let measuring = false
const startSize = { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }
const onResize = () => {
  if (measuring && (innerWidth !== startSize.width || innerHeight !== startSize.height || devicePixelRatio !== startSize.dpr)) invalid.add("resized")
}
const onVisibility = () => {
  if (measuring && document.visibilityState === "hidden") invalid.add("hidden")
}
addEventListener("resize", onResize)
document.addEventListener("visibilitychange", onVisibility)
if (document.visibilityState === "hidden") invalid.add("hidden")

// A real simulation's view after twelve seconds of endless play, as the template for the crowd.
let current: View | null = null
const made = createSimulation({
  level: endlessLevel,
  seed: 11,
  locale: "en",
  input: {
    snapshot: () => {
      const me = current?.player?.position
      return me ? { ...idleInput, move: { x: Math.sin(me.y / 90), y: Math.cos(me.x / 90) } } : idleInput
    }
  },
  presentation: { fx: () => {}, chat: () => {} }
})
if (!made.ok) throw new Error(JSON.stringify(made.error))
const sim = made.value
for (let i = 0; i < 60 * 12; i++) {
  current = sim.view()
  const r = sim.step()
  if (!r.ok) throw new Error(JSON.stringify(r.error))
}
const base = sim.view()
if (!base.player || base.bugs.length === 0) throw new Error("the warm-up left no player or no bugs")
const player = { ...base.player, position: { x: 900, y: 600 }, hp: base.player.maxHp }
const center = player.position
const templates = base.bugs
const bugs = Array.from({ length: count }, (_, i) => {
  const t = templates[i % templates.length]!
  return { ...t, id: i + 1, key: `${t.key.split("-")[0]}-${100 + i}`, age: 1 + i * 0.13, hp: i % 3 === 0 ? t.maxHp / 2 : t.maxHp, resurrectedBy: i % 17 === 0 ? ("ugo" as const) : null }
})
const shots = Array.from({ length: 40 }, (_, i) => ({ id: count + i + 1, position: { ...center }, velocity: { x: Math.cos(i) * 900, y: Math.sin(i) * 900 }, homing: i % 5 === 0, owner: 0 }))
// Keep the default crowd comparable with earlier runs. The optional
// combat scene also exercises the animated boss, recoil and impact sparks.
const pattern = params.get("boss") ?? levels[0]!.boss.pattern
const level = levels.find(l => l.boss.pattern === pattern)
if (!level) throw new Error(`Unknown boss: ${pattern}`)
const spec = level.boss
const boss: View["bosses"][number] = {
  ...spec, id: count + 41, position: { x: center.x + 185, y: center.y }, maxHp: spec.hp,
  phase: 1, shield: 0, age: 0, hitFlash: 0, statuses: [], timer: 0, volley: 0,
  side: null, thread: null, revive: 0, course: 0, frames: spec.pattern === "stackOverflow" ? STACK.frames : 0
}
const view: View = { ...base, player, players: [player], bugs, shots, bosses: combat ? [boss] : [], hostile: [] }
if (combat) {
  player.aim = boss.position
  view.run = { ...view.run, loop: levels.indexOf(level) }
  // Race Condition forks on the first tick of the encounter.
  if (spec.pattern === "raceCondition") {
    boss.thread = "main"
    boss.color = "#3ee6c4"
    view.bosses = [boss, { ...boss, id: boss.id + 1, position: { x: center.x - 185, y: center.y }, thread: "worker", color: "#ff9bd2" }]
  }
}

// The real setup: the same factory the game uses, timed, then the first (shader-compiling) draw.
const setupStart = performance.now()
const created = createRenderer(mount, true)
await created.ready
await created.renderer.prepare(combat ? level : base.level)
const setupMs = performance.now() - setupStart
const renderer = created.renderer
const requested = params.get("renderer") === "canvas" ? "canvas" : "three"

// Our own handle on the renderer's context: getContext with the same kind returns the existing one.
const gl = document.querySelector<HTMLCanvasElement>("canvas[data-world]")?.getContext("webgl2") ?? null
const gpu = gpuName(gl)

// GPU time per draw, where the browser exposes EXT_disjoint_timer_query_webgl2 (often only with a real GPU).
const timer = gl ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null
const pendingQueries: Array<{ frame: number; query: WebGLQuery }> = []
const gpuMs: Array<number> = []
const gpuFrames: Array<number> = []
const collectQueries = () => {
  if (!gl || !timer) return
  const disjoint = gl.getParameter(timer.GPU_DISJOINT_EXT) as boolean
  while (pendingQueries.length > 0) {
    const head = pendingQueries[0]!
    if (!gl.getQueryParameter(head.query, gl.QUERY_RESULT_AVAILABLE)) break
    pendingQueries.shift()
    if (!disjoint) {
      gpuMs.push((gl.getQueryParameter(head.query, gl.QUERY_RESULT) as number) / 1e6)
      gpuFrames.push(head.frame)
    }
    gl.deleteQuery(head.query)
  }
}

type Sample = { interval: number; draw: number; world: number | null; calls: number | null; triangles: number | null }
const samples: Array<Sample> = []
let firstDrawMs = 0
let frame = 0
let last = 0
let time = 0

const tick = (now: number) => {
  const dt = 1 / 60
  time += dt
  const interval = now - last
  last = now
  for (const [i, bug] of bugs.entries()) {
    const ring = 120 + (i % 12) * 45
    const a = time * (0.4 + (i % 5) * 0.1) + i
    bug.position = { x: center.x + Math.cos(a) * ring, y: center.y + Math.sin(a) * ring * 0.8 }
    bug.age += dt
  }
  for (const [i, shot] of shots.entries()) {
    const d = (time * 900 + i * 40) % 500
    shot.position = { x: center.x + Math.cos(i) * d, y: center.y + Math.sin(i) * d }
  }
  if (combat) {
    boss.age = time
    const cycle = time % 4.8
    boss.volley = Math.floor(time / 4.8) * 2 + Number(cycle >= 3.2)
    boss.timer = cycle < 3.2 ? 3.2 - cycle : 4.8 - cycle
    boss.course = time * .24
    boss.hitFlash = Math.max(0, 0.1 - (frame % 9) * dt)
    player.fireCooldown = (9 - frame % 9) * dt
    if (frame % 9 === 0) renderer.fx({ type: "hit", ...boss.position, color: boss.color })
    if (frame % 3 === 0) {
      const shot = shots[frame % shots.length]!
      renderer.fx({ type: "hit", x: shot.position.x + shot.velocity.x * dt, y: shot.position.y + shot.velocity.y * dt, color: "#7fdcff" })
    }
  }
  if (frame % 6 === 0) {
    const bug = bugs[frame % bugs.length]!
    renderer.fx({ type: "kill", x: bug.position.x, y: bug.position.y, color: "#ffd84a", boss: false, key: bug.key, summary: frame % 12 === 0 ? bug.summary : "", points: 3 })
  }
  collectQueries()
  const query = gl && timer && pendingQueries.length < 8 ? gl.createQuery() : null
  if (query && gl && timer) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
  const start = performance.now()
  renderer.draw(view, { x: innerWidth * 0.6, y: innerHeight * 0.4 }, dt)
  const draw = performance.now() - start
  if (query && gl && timer) {
    gl.endQuery(timer.TIME_ELAPSED_EXT)
    pendingQueries.push({ frame, query })
  }
  const stats = glacierStats()
  if (frame === 0) firstDrawMs = draw
  samples.push({ interval, draw, world: stats ? stats.worldMs : null, calls: stats ? stats.calls : null, triangles: stats ? stats.triangles : null })
  frame++
  if (frame === warmup) measuring = true
  if (frame < warmup + frames) requestAnimationFrame(tick)
  else void done()
}

const stats = (xs: Array<number>) => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))]!
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  return { median: +at(0.5).toFixed(3), p95: +at(0.95).toFixed(3), p99: +at(0.99).toFixed(3), max: +at(1).toFixed(3), mean: +mean.toFixed(3) }
}

const done = async () => {
  onResize()
  measuring = false
  removeEventListener("resize", onResize)
  document.removeEventListener("visibilitychange", onVisibility)
  // Let the last timer queries resolve.
  for (let i = 0; i < 10 && pendingQueries.length > 0; i++) {
    await nextFrame()
    collectQueries()
  }
  // The first frame's interval is measured from the start, not from a previous frame: warm-up drops it.
  const measured = samples.slice(warmup)
  const pick = <K extends keyof Sample>(key: K) => measured.map((s) => s[key]).filter((x): x is Exclude<Sample[K], null> => x !== null) as Array<number>
  const intervals = pick("interval")
  const draws = pick("draw")
  const worlds = pick("world")
  const huds = measured.filter((s) => s.world !== null).map((s) => s.draw - s.world!)
  const gpuMeasured = gpuMs.filter((_, i) => gpuFrames[i]! >= warmup)
  const total = intervals.reduce((a, b) => a + b, 0)
  const result = {
    requested,
    boss: combat ? pattern : null,
    bossModel: combat ? glacierStats()?.bossModel : null,
    workload: combat ? "combat" : "crowd",
    idleMs,
    warmupIntervals: stats(samples.slice(1, warmup).map(s => s.interval)),
    renderer: created.canvas.dataset.renderer,
    gpu,
    bugs: count,
    frames: measured.length,
    warmup,
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    // The backing stores the browser actually drew into, after any resolution cap.
    canvas: canvasSizes(),
    valid: invalid.size === 0,
    invalid: [...invalid],
    setupMs: +setupMs.toFixed(2),
    firstDrawMs: +firstDrawMs.toFixed(2),
    draw: stats(draws),
    world: stats(worlds),
    hud: stats(huds),
    gpu_ms: stats(gpuMeasured),
    calls: stats(pick("calls")),
    triangles: stats(pick("triangles")),
    interval: stats(intervals),
    fps: +(1000 / (total / intervals.length)).toFixed(1),
    over25: { frames: intervals.filter((x) => x > 25).length, draws: draws.filter((x) => x > 25).length },
    timerQuery: timer !== null,
    glacierStats: worlds.length > 0,
    samples: { interval: intervals, draw: draws, world: worlds, hud: huds, gpu: gpuMeasured }
  }
  Object.assign(window, { __bench: result })
  const { samples: _, ...summary } = result
  console.log(JSON.stringify(summary))
  if (manual) {
    // Loaded only now, so the panel costs the measured frames nothing.
    const { showResults } = await import("./panel.ts")
    showResults(result, { choices: [60, 300, 1000, 3000] })
  }
}

const canvasSizes = () => {
  const world = document.querySelector<HTMLCanvasElement>("canvas[data-world]")
  const size = (c: HTMLCanvasElement | null) => (c ? { width: c.width, height: c.height } : null)
  return { world: size(world), hud: size(mount) }
}

// Measure the display cadence without rendering a crowd. The browser
// may cap rAF well below the panel's native refresh rate.
const idle: number[] = []
last = await nextFrame()
for (let i = 0; i < 12; i++) {
  const now = await nextFrame()
  idle.push(now - last)
  last = now
}
const idleMs = stats(idle)!.median
if (warmup === 0) measuring = true
requestAnimationFrame(tick)
