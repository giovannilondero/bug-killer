// Runs the renderer bench in Chromium and prints one row per renderer, bug count and CPU throttle.
// `pnpm dev` first, then `node bench/run.ts [flags]`:
//   --renderers=three,canvas  (default three)       --bugs=60,300,1000,3000 (default)
//   --cpu=1,4  CPU throttle rates (default 1,4; 4x stands in for a mid-range phone)
//   --boss=stackOverflow --bosses=classic (combat only, defaults to dispenser and baku)
//   --workload=crowd (default) or combat (boss, hits and recoil)
//   --frames=600 --warmup=120 --repeat=3  measured frames, discarded frames, runs pooled per row
//   --width=1280 --height=720 --dpr=2     --uncapped  (no vsync cap: frame times show throughput)
//   --headless  (SwiftShader WebGL: checks the bench runs, its timings say nothing about a real GPU)
//   --json=out.json  also writes every row with its pooled samples summary
// Env: CHROMIUM_PATH picks the browser, BENCH_URL the bench page (default http://localhost:5199/bench/).
import { writeFileSync } from "node:fs"

import { chromium } from "playwright-core"

const flags = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, "").split("=") as [string, string | undefined]
    return [key, value ?? "true"] as const
  })
)
const list = (key: string, fallback: string) => (flags.get(key) ?? fallback).split(",").filter(Boolean)
const num = (key: string, fallback: number) => Number(flags.get(key) ?? fallback)

const renderers = list("renderers", "three")
const counts = list("bugs", "60,300,1000,3000").map(Number)
const throttles = list("cpu", "1,4").map(Number)
const frames = num("frames", 600)
const warmup = num("warmup", 120)
const repeat = num("repeat", 3)
const workload = flags.get("workload") ?? "crowd"
if (workload !== "crowd" && workload !== "combat") throw new Error("Expected --workload=crowd or --workload=combat")
const viewport = { width: num("width", 1280), height: num("height", 720) }
const dpr = num("dpr", 2)
const headless = flags.has("headless")
const uncapped = flags.has("uncapped")
const base = process.env.BENCH_URL ?? "http://localhost:5199/bench/"

const args = [
  ...(headless ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : []),
  "--ignore-gpu-blocklist",
  // No background throttling of the page under test.
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  ...(uncapped ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : [])
]
const browser = await chromium.launch({ headless, executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(), args })

type Stats = { median: number; p95: number; p99: number; max: number; mean: number } | null
type Bench = {
  workload: string
  boss: string | null
  bossModel?: string | null
  valid: boolean
  invalid: string[]
  requested: string
  renderer: string
  gpu: { vendor: string; renderer: string }
  setupMs: number
  firstDrawMs: number
  calls: Stats
  triangles: Stats
  timerQuery: boolean
  glacierStats: boolean
  samples: { interval: Array<number>; draw: Array<number>; world: Array<number>; hud: Array<number>; gpu: Array<number> }
}

const stats = (xs: Array<number>): Stats => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))]!
  return { median: +at(0.5).toFixed(2), p95: +at(0.95).toFixed(2), p99: +at(0.99).toFixed(2), max: +at(1).toFixed(2), mean: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) }
}
const median = (xs: Array<number>) => stats(xs)?.median ?? null
const cell = (s: Stats) => (s ? `${s.median} / ${s.p95}` : "–")

const gpus = new Set<string>()
const rows: Array<Record<string, unknown>> = []
const full: Array<Record<string, unknown>> = []
for (const throttle of throttles) {
  for (const count of counts) {
    for (const renderer of renderers) {
      const runs: Array<Bench> = []
      for (let run = 0; run < repeat; run++) {
        // Each run gets a fresh page. The GPU process can reuse shaders.
        const context = await browser.newContext({ viewport, deviceScaleFactor: dpr })
        const page = await context.newPage()
        const cdp = await context.newCDPSession(page)
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle })
        page.on("pageerror", (e) => console.error(`${renderer} ${count}: ${e.message}`))
        page.on("console", (m) => {
          if (m.type() === "error" || m.type() === "warning") console.error(`${renderer} ${count} console: ${m.text()}`)
        })
        const url = new URL(base)
        if (renderer !== "three") url.searchParams.set("renderer", renderer)
        url.searchParams.set("workload", workload)
        for (const key of ["boss", "bosses"]) if (flags.has(key)) url.searchParams.set(key, flags.get(key)!)
        url.searchParams.set("bugs", String(count))
        url.searchParams.set("frames", String(frames))
        url.searchParams.set("warmup", String(warmup))
        await page.goto(url.href)
        const handle = await page.waitForFunction(() => Reflect.get(window, "__bench"), null, { timeout: 300_000 })
        const r = (await handle.jsonValue()) as Bench
        await context.close()
        if (!r.valid) throw new Error(`Invalid benchmark run: ${r.invalid.join(", ")}`)
        if (r.workload !== workload || r.samples.interval.length !== frames) throw new Error("Benchmark configuration mismatch")
        if (r.renderer !== renderer) throw new Error(`asked for ${renderer}, the page drew with ${r.renderer} (WebGL unavailable?)`)
        if (workload === "combat" && renderer === "three" &&
            (r.boss !== (url.searchParams.get("boss") ?? "dispenser") || r.bossModel !== (url.searchParams.get("bosses") ?? "baku"))) {
          throw new Error(`Unexpected boss model: ${r.boss} (${r.bossModel})`)
        }
        gpus.add(`${r.gpu.vendor} · ${r.gpu.renderer}`)
        runs.push(r)
      }
      // Pool every run's frames: the percentiles then cover repeat × frames samples.
      const pool = (key: keyof Bench["samples"]) => runs.flatMap((r) => r.samples[key])
      const interval = stats(pool("interval"))
      const draw = stats(pool("draw"))
      const frameCount = pool("interval").length
      const over = pool("interval").filter((x) => x > 25).length
      const first = runs[0]!
      rows.push({
        cpu: `${throttle}x`,
        bugs: count,
        renderer,
        ...(first.boss ? { boss: first.boss, model: first.bossModel ?? renderer } : {}),
        "frame ms med/p95": cell(interval),
        ">25ms frames": `${over} (${((over / frameCount) * 100).toFixed(1)}%)`,
        "draw CPU med/p95": cell(draw),
        "world (GL) med/p95": cell(stats(pool("world"))),
        "HUD+rest med/p95": cell(stats(pool("hud"))),
        "GPU ms med/p95": cell(stats(pool("gpu"))),
        calls: first.calls?.median ?? "–",
        triangles: first.triangles?.median ?? "–",
        "setup ms": median(runs.map((r) => r.setupMs)),
        "1st draw ms": median(runs.map((r) => r.firstDrawMs)),
        fps: interval ? +(1000 / interval.mean).toFixed(1) : "–"
      })
      full.push({
        cpu: throttle,
        bugs: count,
        renderer,
        boss: first.boss,
        bossModel: first.bossModel,
        runs: runs.length,
        frames: frameCount,
        gpu: `${first.gpu.vendor} · ${first.gpu.renderer}`,
        interval,
        over25: over,
        draw,
        world: stats(pool("world")),
        hud: stats(pool("hud")),
        gpuMs: stats(pool("gpu")),
        calls: first.calls,
        triangles: first.triangles,
        setupMs: runs.map((r) => r.setupMs),
        firstDrawMs: runs.map((r) => r.firstDrawMs),
        timerQuery: first.timerQuery,
        glacierStats: first.glacierStats
      })
    }
  }
}
await browser.close()

console.log(`GPU: ${[...gpus].join(" | ")}${headless ? "  (headless SwiftShader: not representative)" : ""}`)
console.log(`${workload}, viewport ${viewport.width}x${viewport.height} @${dpr}x, ${repeat} run(s) × ${frames} frames after ${warmup} warm-up, ${uncapped ? "uncapped" : "vsync-capped"}`)
if (full.some((r) => !r.glacierStats && r.renderer === "three")) console.log("note: no window.__glacierStats, so no world/HUD split")
if (full.some((r) => !r.timerQuery && r.renderer !== "canvas")) console.log("note: no EXT_disjoint_timer_query_webgl2, so no GPU time")
console.table(rows)
const out = flags.get("json")
if (out && out !== "true") {
  writeFileSync(out, JSON.stringify({ base, workload, viewport, dpr, headless, uncapped, frames, warmup, repeat, gpus: [...gpus], rows: full }, null, 2))
  console.log(`wrote ${out}`)
}
