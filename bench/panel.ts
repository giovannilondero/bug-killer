// The results panel a bench run by hand opens at the end, in the game's Glacier style.
// Shows only what this page measured: nothing is sent, stored or collected. Rerunning reloads the page
// with new query parameters, so every run starts from the same clean state as an automated one.
import "@fontsource/oxanium/latin-600.css"
import "@fontsource/barlow/latin-500.css"
import "@fontsource/barlow/latin-700.css"
import "./panel.css"

type Stats = { median: number; p95: number; p99: number; max: number; mean: number } | null
type Size = { width: number; height: number } | null

/** The part of `window.__bench` the panel reads. */
export type BenchResult = {
  workload: string
  boss: string | null
  bossModel: string | null | undefined
  idleMs: number
  warmupIntervals: Stats
  calls: Stats
  world: Stats
  hud: Stats
  requested: string
  renderer: string | undefined
  gpu: { vendor: string; renderer: string }
  bugs: number
  frames: number
  warmup: number
  viewport: { width: number; height: number; dpr: number }
  canvas: { world: Size; hud: Size }
  valid: boolean
  invalid: Array<string>
  setupMs: number
  firstDrawMs: number
  draw: Stats
  gpu_ms: Stats
  interval: Stats
  fps: number
  over25: { frames: number; draws: number }
  timerQuery: boolean
  samples: { interval: Array<number> }
}

const reasons: Record<string, string> = {
  resized: "The window was resized or rotated while measuring.",
  hidden: "The page was hidden or backgrounded while measuring."
}

/** Frame-interval buckets, in milliseconds: upper bounds, the last one open. */
const buckets = [
  { label: "≤ 17", max: 17, tone: "good" },
  { label: "17–25", max: 25, tone: "ok" },
  { label: "25–34", max: 34, tone: "warn" },
  { label: "34–50", max: 50, tone: "bad" },
  { label: "> 50", max: Infinity, tone: "bad" }
] as const

const ms = (x: number | undefined | null) => (x === undefined || x === null ? "–" : `${x.toFixed(1)} ms`)
const dims = (s: Size) => (s ? `${s.width}×${s.height}` : "–")

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Array<Node | string>) => {
  const { ariaLabel, role, ...rest } = props
  const node: HTMLElementTagNameMap[K] = Object.assign(document.createElement(tag), rest)
  // Attributes, not ARIA reflection properties, which older engines lack.
  if (typeof ariaLabel === "string") node.setAttribute("aria-label", ariaLabel)
  if (typeof role === "string") node.setAttribute("role", role)
  node.append(...children)
  return node
}

const rendererLabel = (r: BenchResult) => {
  const actual = r.renderer ?? "unknown"
  if (r.bossModel) return `Three.js · ${r.boss} (${r.bossModel})`
  if (actual === r.requested) return actual === "three" ? "Three.js (WebGL 2)" : "Canvas 2D"
  return `Canvas 2D fallback (asked for ${r.requested})`
}

/** A plain-text summary to paste into an issue or a chat. */
export const summarize = (r: BenchResult) =>
  [
    `Bug Killer bench · ${r.workload} · ${r.bugs} bugs · ${r.frames} frames (+${r.warmup} warm-up)${r.valid ? "" : ` · INVALID: ${r.invalid.join(", ")}`}`,
    `Renderer: ${rendererLabel(r)}`,
    `GPU: ${r.gpu.vendor} · ${r.gpu.renderer}`,
    `Viewport: ${r.viewport.width}×${r.viewport.height} @${r.viewport.dpr}x · canvas world ${dims(r.canvas.world)}, HUD ${dims(r.canvas.hud)}`,
    `FPS: ${r.fps} · frame median ${ms(r.interval?.median)} · p95 ${ms(r.interval?.p95)} · p99 ${ms(r.interval?.p99)} · max ${ms(r.interval?.max)}`,
    `Frames > 25 ms: ${r.over25.frames}/${r.frames} · draws > 25 ms: ${r.over25.draws}`,
    `Idle frame ${ms(r.idleMs)} · warm-up max ${ms(r.warmupIntervals?.max)} · calls ${r.calls?.median ?? "–"}`,
    `Mean CPU draw ${ms(r.draw?.mean)} · world ${ms(r.world?.mean)} · HUD + rest ${ms(r.hud?.mean)}`,
    `CPU draw median ${ms(r.draw?.median)} · p95 ${ms(r.draw?.p95)}${r.gpu_ms ? ` · GPU p95 ${ms(r.gpu_ms.p95)}` : " · GPU timer n/a"}`,
    `Setup ${ms(r.setupMs)} · first draw ${ms(r.firstDrawMs)}`,
    `UA: ${navigator.userAgent}`
  ].join("\n")

const copy = async (text: string, area: HTMLTextAreaElement) => {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older Safari, or no clipboard permission: select the text and fall back to the legacy command.
    area.hidden = false
    area.focus()
    area.select()
    try {
      return document.execCommand("copy")
    } catch {
      return false
    }
  }
}

export function showResults(r: BenchResult, { choices }: { choices: Array<number> }) {
  const intervals = r.samples.interval
  const counts = buckets.map(() => 0)
  for (const x of intervals) counts[buckets.findIndex((b) => x <= b.max)]!++

  const distribution = el(
    "ol",
    { className: "dist", ariaLabel: "Frame interval distribution" },
    ...buckets.map((b, i) => {
      const n = counts[i]!
      const pct = intervals.length ? (n / intervals.length) * 100 : 0
      const bar = el("span", { className: `result-bar ${b.tone}` })
      bar.style.width = `${pct}%`
      return el("li", {}, el("span", { className: "bucket" }, `${b.label} ms`), el("span", { className: "result-track" }, bar), el("span", { className: "pct" }, `${pct.toFixed(pct > 0 && pct < 1 ? 1 : 0)}%`))
    })
  )

  const stat = (label: string, value: string, tone = "") => el("div", { className: `stat ${tone}` }, el("dt", {}, label), el("dd", {}, value))
  const p95 = r.interval?.p95 ?? 0
  const over = r.frames ? r.over25.frames / r.frames : 0
  const headline = el(
    "dl",
    { className: "headline" },
    stat("FPS", String(r.fps)),
    stat("p95 frame", ms(r.interval?.p95), p95 > 25 ? "bad" : p95 > 17.5 ? "warn" : "good"),
    stat("> 25 ms", `${r.over25.frames} · ${(over * 100).toFixed(1)}%`, over > 0.05 ? "bad" : over > 0 ? "warn" : "good")
  )

  const details = el(
    "dl",
    { className: "details" },
    stat("Renderer", rendererLabel(r), r.renderer === r.requested ? "" : "warn"),
    stat("GPU", r.gpu.renderer),
    stat("Viewport", `${r.viewport.width}×${r.viewport.height} @${r.viewport.dpr}x`),
    stat("Canvas", `world ${dims(r.canvas.world)} · HUD ${dims(r.canvas.hud)}`),
    stat("Frame median / p99", `${ms(r.interval?.median)} / ${ms(r.interval?.p99)}`),
    stat("CPU draw mean / p95", `${ms(r.draw?.mean)} / ${ms(r.draw?.p95)}`),
    stat("Idle / warm-up max", `${ms(r.idleMs)} / ${ms(r.warmupIntervals?.max)}`),
    stat("Draw calls", String(r.calls?.median ?? "–")),
    stat("GPU p95", r.gpu_ms ? ms(r.gpu_ms.p95) : "no timer"),
    stat("Setup / first draw", `${ms(r.setupMs)} / ${ms(r.firstDrawMs)}`)
  )

  const warning = r.valid
    ? null
    : el("p", { className: "invalid", role: "alert" }, el("strong", {}, "Invalid run. "), r.invalid.map((k) => reasons[k] ?? k).join(" "), " Keep the page visible and still, then rerun.")

  const text = summarize(r)
  const area = el("textarea", { className: "copytext", readOnly: true, value: text, hidden: true, rows: 6, ariaLabel: "Summary" })
  const status = el("span", { className: "status", role: "status" })
  const copyButton = el("button", { type: "button", className: "primary" }, "Copy summary")
  copyButton.addEventListener("click", async () => {
    status.textContent = (await copy(text, area)) ? "Copied" : "Select the text below to copy"
  })

  const current = new URLSearchParams(location.search)
  const select = el(
    "select",
    { ariaLabel: "Bug count" },
    ...[...new Set([...choices, r.bugs])].sort((a, b) => a - b).map((n) => el("option", { value: String(n), selected: n === r.bugs }, `${n} bugs`))
  )
  const workload = el("select", { ariaLabel: "Workload" },
    el("option", { value: "crowd", selected: r.workload === "crowd" }, "Crowd"),
    el("option", { value: "combat", selected: r.workload === "combat" }, "Combat"))
  const rerun = el("button", { type: "button" }, "Rerun")
  rerun.addEventListener("click", () => {
    const next = new URLSearchParams(current)
    next.set("bugs", select.value)
    next.set("workload", workload.value)
    next.delete("scene")
    location.search = next.toString()
  })
  const close = el("button", { type: "button", className: "close", ariaLabel: "Hide results" }, "×")

  const panel = el(
    "section",
    { className: "bench-panel", ariaLabel: "Bench results" },
    el("header", {}, el("h1", {}, `${r.bugs} bugs · ${r.frames} frames`), close),
    warning ?? "",
    headline,
    distribution,
    details,
    el("div", { className: "result-actions" }, workload, select, rerun, copyButton, status),
    area
  )
  close.addEventListener("click", () => {
    const collapsed = panel.classList.toggle("collapsed")
    close.textContent = collapsed ? "+" : "×"
    close.setAttribute("aria-label", collapsed ? "Show results" : "Hide results")
  })
  document.body.append(panel)
  if (!matchMedia("(pointer: coarse)").matches) copyButton.focus({ preventScroll: true })
}
