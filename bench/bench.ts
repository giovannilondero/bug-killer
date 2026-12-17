// Renderer benchmark (dev only: `pnpm dev`, then /bench/?bugs=300, or /bench/?renderer=canvas&bugs=300).
// Three.js is the default renderer; `?renderer=canvas` picks the Canvas 2D fallback.
// Draws a crowded arena from a real simulation's view, with the bugs orbiting the player, and records
// per frame: the whole draw on the CPU, the Three world part of it (from `window.__glacierStats`, which the
// renderer fills in dev builds; the rest is the HUD and overlays), draw calls, triangles, the GPU time when the
// browser exposes a timer query, and the time between frames. Results land in `window.__bench`.
// `?scene=<fixture>` instead draws one saved view still and sets `window.__ready`, for screenshots.
import { endlessLevel } from "../src/content/levels.ts"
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

/** Stats the Three renderer leaves after each draw in dev builds. */
type GlacierStats = { worldMs: number; calls: number; triangles: number }
const glacierStats = () => Reflect.get(window, "__glacierStats") as GlacierStats | undefined

/** The GPU the page draws with, as WebGL reports it (unmasked when allowed). */
const gpuName = (gl: WebGLRenderingContext | WebGL2RenderingContext | null) => {
  const probe = gl ?? document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl")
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
if (scene) {
  const fixtures = (await (await fetch(new URL("./fixtures.json", import.meta.url))).json()) as Record<string, View>
  const still = fixtures[scene]
  if (!still) throw new Error(`no scene ${scene}: ${Object.keys(fixtures).join(", ")}`)
  const made = createRenderer(mount)
  await made.ready
  const r = made.renderer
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

const count = Number(params.get("bugs") ?? 300)
const frames = Number(params.get("frames") ?? 600)
const warmup = Number(params.get("warmup") ?? 120)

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
const view: View = { ...base, player, players: [player], bugs, shots, bosses: [], hostile: [] }

// The real setup: the same factory the game uses, timed, then the first (shader-compiling) draw.
const setupStart = performance.now()
const created = createRenderer(mount)
await created.ready
const setupMs = performance.now() - setupStart
const renderer = created.renderer
const requested = params.get("renderer") === "canvas" ? "canvas" : "three"

// Our own handle on the renderer's context: getContext with the same kind returns the existing one.
const gl = document.querySelector<HTMLCanvasElement>("canvas[data-world]")?.getContext("webgl2") ?? null
const gpu = gpuName(gl)

// GPU time per draw, where the browser exposes EXT_disjoint_timer_query_webgl2 (often only with a real GPU).
const timer = gl instanceof WebGL2RenderingContext ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null
const pendingQueries: Array<{ frame: number; query: WebGLQuery }> = []
const gpuMs: Array<number> = []
const gpuFrames: Array<number> = []
const collectQueries = () => {
  if (!gl || !(gl instanceof WebGL2RenderingContext) || !timer) return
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
  if (frame % 6 === 0) {
    const bug = bugs[frame % bugs.length]!
    renderer.fx({ type: "kill", x: bug.position.x, y: bug.position.y, color: "#ffd84a", boss: false, key: bug.key, summary: frame % 12 === 0 ? bug.summary : "", points: 3 })
  }
  collectQueries()
  const query = gl instanceof WebGL2RenderingContext && timer && pendingQueries.length < 8 ? gl.createQuery() : null
  if (query && gl instanceof WebGL2RenderingContext && timer) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
  const start = performance.now()
  renderer.draw(view, { x: innerWidth * 0.6, y: innerHeight * 0.4 }, dt)
  const draw = performance.now() - start
  if (query && gl instanceof WebGL2RenderingContext && timer) {
    gl.endQuery(timer.TIME_ELAPSED_EXT)
    pendingQueries.push({ frame, query })
  }
  const stats = glacierStats()
  if (frame === 0) firstDrawMs = draw
  samples.push({ interval, draw, world: stats ? stats.worldMs : null, calls: stats ? stats.calls : null, triangles: stats ? stats.triangles : null })
  frame++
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
    renderer: created.canvas.dataset.renderer,
    gpu,
    bugs: count,
    frames: measured.length,
    warmup,
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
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
}

// Two settled frames before the clock starts.
await nextFrame()
last = await nextFrame()
requestAnimationFrame(tick)
