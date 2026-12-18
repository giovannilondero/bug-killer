import assert from "node:assert/strict"
import { test } from "node:test"

import { arenaOf } from "../src/content/arenas.ts"
import { bonusLevels, endlessLevel, levels } from "../src/content/levels.ts"
import { rng, seedOf } from "../src/host/arena/arena-floor.ts"
import { paintMotif } from "../src/host/arena/arena-motifs.ts"
import type { Quiet } from "../src/host/arena/arena-motifs.ts"
import { themeOf } from "../src/host/arena/arena-theme.ts"

/** Above this opacity a mark counts as a drawn detail, not smooth material. */
const CALM = 0.06

const alphaOf = (style: unknown): number => {
  if (typeof style !== "string") return 0 // gradients: soft light, not a mark
  const m = /rgba\([^)]*,\s*([\d.]+)\)/.exec(style)
  return m ? Number(m[1]) : 1
}

/**
 * A 2D context that records what is drawn: every call in order, and every
 * opaque-enough mark that lands inside the quiet disc.
 */
const recorder = (q: Quiet) => {
  const calls: Array<string> = []
  const intrusions: Array<string> = []
  let path: Array<[number, number]> = []
  let pathCalls: Array<string> = []
  const state = { fillStyle: "#000" as unknown, strokeStyle: "#000" as unknown, globalAlpha: 1, clip: false }
  const stack: Array<typeof state> = []
  const inside = (pts: ReadonlyArray<[number, number]>) => pts.some(([x, y]) => Math.hypot(x - q.x, y - q.y) < q.r * 0.9)
  const check = (what: string, style: unknown, pts: ReadonlyArray<[number, number]>) => {
    if (state.clip) return
    if (alphaOf(style) * state.globalAlpha > CALM && inside(pts)) intrusions.push(`${what} ${String(style)} ${pathCalls.slice(0, 3).join(" ")}`)
  }
  const arcPoints = (x: number, y: number, r: number, a0: number, a1: number) => {
    const span = Math.min(Math.abs(a1 - a0), Math.PI * 2)
    for (let i = 0; i <= 24; i++) {
      const a = a0 + (span * i) / 24 * Math.sign(a1 - a0 || 1)
      path.push([x + Math.cos(a) * r, y + Math.sin(a) * r])
    }
  }
  const gradient = () => ({ addColorStop: () => {} })
  const g = {
    get fillStyle() { return state.fillStyle },
    set fillStyle(v: unknown) { state.fillStyle = v },
    get strokeStyle() { return state.strokeStyle },
    set strokeStyle(v: unknown) { state.strokeStyle = v },
    get globalAlpha() { return state.globalAlpha },
    set globalAlpha(v: number) { state.globalAlpha = v },
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    save: () => { stack.push({ ...state }) },
    restore: () => { Object.assign(state, stack.pop() ?? state) },
    beginPath: () => { path = []; pathCalls = [] },
    closePath: () => {},
    moveTo: (x: number, y: number) => { path.push([x, y]); pathCalls.push(`M${Math.round(x)},${Math.round(y)}`) },
    lineTo: (x: number, y: number) => { path.push([x, y]); pathCalls.push(`L${Math.round(x)},${Math.round(y)}`) },
    quadraticCurveTo: (cx: number, cy: number, x: number, y: number) => { path.push([cx, cy], [x, y]) },
    arcTo: (x1: number, y1: number, x2: number, y2: number) => { path.push([x1, y1], [x2, y2]) },
    arc: (x: number, y: number, r: number, a0: number, a1: number) => { arcPoints(x, y, r, a0, a1); pathCalls.push(`A${Math.round(x)},${Math.round(y)},${Math.round(r)}`) },
    ellipse: (x: number, y: number, rx: number, ry: number) => { path.push([x - rx, y], [x + rx, y], [x, y - ry], [x, y + ry]) },
    rect: (x: number, y: number, w: number, h: number) => { path.push([x, y], [x + w, y + h]) },
    fill: () => { calls.push("fill"); check("fill", state.fillStyle, path) },
    stroke: () => { calls.push("stroke"); check("stroke", state.strokeStyle, path) },
    clip: () => { state.clip = true },
    fillRect: (x: number, y: number, w: number, h: number) => {
      calls.push(`fillRect ${Math.round(x)} ${Math.round(y)} ${Math.round(w)} ${Math.round(h)}`)
      // A rectangle intrudes if any part of it overlaps the disc.
      const nx = Math.max(x, Math.min(q.x, x + w))
      const ny = Math.max(y, Math.min(q.y, y + h))
      check("fillRect", state.fillStyle, [[nx, ny]])
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      calls.push("strokeRect")
      const pts: Array<[number, number]> = []
      for (let i = 0; i <= 20; i++) pts.push([x + (w * i) / 20, y], [x + (w * i) / 20, y + h], [x, y + (h * i) / 20], [x + w, y + (h * i) / 20])
      check("strokeRect", state.strokeStyle, pts)
    },
    setLineDash: () => {},
    translate: () => {},
    transform: () => {},
    createRadialGradient: gradient,
    createLinearGradient: gradient,
    fillText: () => { calls.push("fillText") },
    strokeText: () => { calls.push("strokeText") }
  }
  return { g: g as unknown as CanvasRenderingContext2D, calls, intrusions }
}

const all = [...levels, endlessLevel, ...bonusLevels]

const paint = (level: (typeof all)[number]) => {
  const arena = arenaOf(level)
  const q = { x: arena.width / 2, y: arena.height / 2, r: Math.min(arena.width, arena.height) * 0.24 }
  const theme = themeOf(level)
  const rec = recorder(q)
  paintMotif(rec.g, arena, theme, theme.motif, rng(seedOf(level.id)), q)
  return rec
}

test("every sprint has a floor of its own", () => {
  const motifs = levels.map((level) => themeOf(level).motif)
  assert.equal(new Set(motifs).size, motifs.length, `sprints share a motif: ${motifs.join(", ")}`)
  assert.equal(themeOf(levels.find((l) => l.id === "glacier")!).motif, "ice")
  assert.equal(themeOf(levels.find((l) => l.id === "foundry")!).motif, "furnace")
  assert.equal(themeOf(levels.find((l) => l.id === "legacy")!).motif, "terminal")
})

for (const level of all) {
  test(`${level.id}: the floor bakes the same every time, with no text`, () => {
    const a = paint(level)
    const b = paint(level)
    assert.ok(a.calls.length > 20, "a real picture, not a blank floor")
    assert.deepEqual(a.calls, b.calls)
    assert.ok(!a.calls.some((c) => c.endsWith("Text")), "no decorative text")
  })

  test(`${level.id}: the middle of the floor stays calm`, () => {
    const { intrusions } = paint(level)
    assert.deepEqual(intrusions.slice(0, 5), [], `${intrusions.length} marks inside the quiet disc`)
  })
}
