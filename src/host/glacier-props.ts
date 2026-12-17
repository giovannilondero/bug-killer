// Glacier-style props drawn over the Rive floor (bench/rive/instanced/floor.webp, stretched to the
// arena's width × height, origin on the arena's top-left corner).
//
// `drawGlacierScenery` paints in world coordinates, one unit per arena unit: walls land exactly on
// `arena.walls` (x, y, width, height), the same rects the simulation collides against. Everything
// else is translucent dressing kept near the arena's edges, so the middle of the floor stays clear.
// Static geometry is built once per arena / level into Path2D objects and small sprites; a frame
// fills a handful of paths and a few culled LED segments, and creates no canvas.
//
// `drawGlacierPickup` paints a power-up centred on the origin from a cached sprite (per kind,
// language and pixel density): a faceted ice hexagon, a vector icon and the localized name.
import { arenaOf } from "../content/arenas.ts"
import type { Arena, Wall } from "../content/arenas.ts"
import type { Level } from "../content/levels.ts"
import type { PickupKind } from "../sim/schema.ts"
import type { View } from "../sim/simulation.ts"
import { isWeapon } from "../sim/weapons.ts"
import { palettes } from "./palette.ts"
import { locale } from "./language.ts"
import { MONO, pickupInfo, roundRect, shade } from "./paint.ts"

const ICE = "#7fdcff"
const ICE_HI = "#d8f6ff"

/** `#rrggbb` at an alpha, as `rgba()`. */
const rgba = (hex: string, alpha: number): string => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/** A small deterministic generator, so a level always gets the same dressing. */
const seeded = (text: string) => {
  let seed = 7
  for (const ch of text) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647
  seed = seed || 1
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

// ─── Visible area ───────────────────────────────────────────────────────────

interface Box { x0: number; y0: number; x1: number; y1: number }

/** The world rect the canvas currently shows, from the context's transform. */
const visibleBox = (ctx: CanvasRenderingContext2D): Box => {
  const inv = ctx.getTransform().inverse()
  const w = ctx.canvas.width
  const h = ctx.canvas.height
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]] as const) {
    const x = inv.a * cx + inv.c * cy + inv.e
    const y = inv.b * cx + inv.d * cy + inv.f
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return { x0, y0, x1, y1 }
}

const hits = (box: Box, x: number, y: number, w: number, h: number) => x < box.x1 && x + w > box.x0 && y < box.y1 && y + h > box.y0

// ─── Walls ──────────────────────────────────────────────────────────────────

const INSET = 3

/** Whether a point lies inside another wall's inner face, where that wall's own detail already shows. */
const coveredByOther = (x: number, y: number, self: Wall, walls: ReadonlyArray<Wall>) =>
  walls.some((o) => o !== self && x > o.x + INSET && x < o.x + o.width - INSET && y > o.y + INSET && y < o.y + o.height - INSET)

interface LedSegment { x: number; y: number; w: number; h: number; phase: number }

interface WallPlan {
  shadow: Path2D
  body: Path2D
  rim: Path2D
  face: Path2D
  light: Path2D
  dark: Path2D
  facetLight: Path2D
  facetDark: Path2D
  seams: Path2D
  groove: Path2D
  bolts: Path2D
  caps: Array<{ x: number; y: number; w: number; h: number }>
  leds: Array<LedSegment>
  bounds: Box
}

const wallPlans = new WeakMap<Arena, WallPlan>()

/** A straight line along x or y, minus the stretches that run inside another wall. */
const addLine = (path: Path2D, ax: number, ay: number, bx: number, by: number, self: Wall, walls: ReadonlyArray<Wall>) => {
  const length = Math.hypot(bx - ax, by - ay)
  const steps = Math.max(1, Math.ceil(length / 4))
  let open = false
  for (let i = 0; i <= steps; i++) {
    const x = ax + ((bx - ax) * i) / steps
    const y = ay + ((by - ay) * i) / steps
    const hidden = coveredByOther(x, y, self, walls)
    if (!hidden && !open) { path.moveTo(x, y); open = true }
    else if (!hidden) path.lineTo(x, y)
    else open = false
  }
}

const planWalls = (arena: Arena): WallPlan | null => {
  const walls = arena.walls ?? []
  if (walls.length === 0) return null
  const cached = wallPlans.get(arena)
  if (cached) return cached
  const plan: WallPlan = {
    shadow: new Path2D(), body: new Path2D(), rim: new Path2D(), face: new Path2D(), light: new Path2D(), dark: new Path2D(),
    facetLight: new Path2D(), facetDark: new Path2D(), seams: new Path2D(), groove: new Path2D(), bolts: new Path2D(),
    caps: [], leds: [], bounds: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  }
  walls.forEach((wall, index) => {
    const { x, y, width: w, height: h } = wall
    plan.bounds.x0 = Math.min(plan.bounds.x0, x)
    plan.bounds.y0 = Math.min(plan.bounds.y0, y)
    plan.bounds.x1 = Math.max(plan.bounds.x1, x + w + 6)
    plan.bounds.y1 = Math.max(plan.bounds.y1, y + h + 8)
    plan.shadow.rect(x + 5, y + 7, w, h)
    plan.body.rect(x, y, w, h)
    plan.rim.rect(x + 1, y + 1, w - 2, h - 2)
    plan.face.rect(x + INSET, y + INSET, w - INSET * 2, h - INSET * 2)
    // Light from the top-left: a cold highlight on those edges, a shade on the others.
    addLine(plan.light, x + 4, y + 4.5, x + w - 4, y + 4.5, wall, walls)
    addLine(plan.light, x + 4.5, y + 4, x + 4.5, y + h - 4, wall, walls)
    addLine(plan.dark, x + 4, y + h - 4.5, x + w - 4, y + h - 4.5, wall, walls)
    addLine(plan.dark, x + w - 4.5, y + 4, x + w - 4.5, y + h - 4, wall, walls)

    // Work along the long axis: `u` along it, `v` across it.
    const horizontal = w >= h
    const long = horizontal ? w : h
    const short = horizontal ? h : w
    const at = (u: number, v: number): [number, number] => (horizontal ? [x + u, y + v] : [x + v, y + u])
    const lo = 6
    const hi = short - 6

    // Ice facets: alternating slanted plates across the face.
    for (let u = 10, k = 0; u + 34 < long - 8; u += 44, k++) {
      const [cx, cy] = at(u + 17, short / 2)
      if (coveredByOther(cx, cy, wall, walls)) continue
      const path = k % 2 === 0 ? plan.facetLight : plan.facetDark
      const a = at(u, lo), b = at(u + 30, lo), c = at(u + 12 + ((k * 7) % 11), hi)
      path.moveTo(a[0], a[1]); path.lineTo(b[0], b[1]); path.lineTo(c[0], c[1]); path.closePath()
    }
    // Plate seams every 96 units.
    for (let u = 96; u < long - 24; u += 96) {
      const [cx, cy] = at(u, short / 2)
      if (coveredByOther(cx, cy, wall, walls)) continue
      const a = at(u, lo - 1), b = at(u, hi + 1)
      plan.seams.moveTo(a[0], a[1]); plan.seams.lineTo(b[0], b[1])
    }
    // Segmented LED strip down the middle, sitting in a dark groove.
    const seg = 12, gap = 6, thick = 4
    const runStart = 14
    const runEnd = long - 14
    let first: number | null = null
    let last = 0
    for (let u = runStart; u + seg <= runEnd; u += seg + gap) {
      const [cx, cy] = at(u + seg / 2, short / 2)
      if (coveredByOther(cx, cy, wall, walls)) continue
      const [sx, sy] = at(u, short / 2 - thick / 2)
      const sw = horizontal ? seg : thick
      const sh = horizontal ? thick : seg
      plan.leds.push({ x: sx, y: sy, w: sw, h: sh, phase: u / 34 + index * 1.7 })
      const g = at(u - gap / 2, short / 2 - thick / 2 - 2)
      plan.groove.rect(g[0], g[1], horizontal ? seg + gap : thick + 4, horizontal ? thick + 4 : seg + gap)
      first ??= u
      last = u + seg
    }
    // Status caps in the level's colour at both ends of the strip.
    if (first !== null) {
      for (const u of [first - 8, last + 4]) {
        const [cx, cy] = at(u, short / 2 - 3)
        plan.caps.push({ x: cx, y: cy, w: horizontal ? 4 : 6, h: horizontal ? 6 : 4 })
      }
    }
    // Bolts in the corners of each plate run.
    for (const [bu, bv] of [[7, 7], [long - 7, 7], [7, short - 7], [long - 7, short - 7]] as const) {
      const [bx, by] = at(bu, bv)
      if (coveredByOther(bx, by, wall, walls)) continue
      plan.bolts.moveTo(bx + 1.6, by)
      plan.bolts.arc(bx, by, 1.6, 0, Math.PI * 2)
    }
  })
  // A hex joint plate where two partitions meet.
  walls.forEach((a, i) => walls.slice(i + 1).forEach((b) => {
    const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y)
    const x1 = Math.min(a.x + a.width, b.x + b.width), y1 = Math.min(a.y + a.height, b.y + b.height)
    if (x1 - x0 < 16 || y1 - y0 < 16) return
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.min(x1 - x0, y1 - y0) * 0.3
    hexPath(plan.bolts, cx, cy, r)
  }))
  wallPlans.set(arena, plan)
  return plan
}

const hexPath = (path: Path2D | CanvasRenderingContext2D, cx: number, cy: number, r: number, flat = false) => {
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + (flat ? 0 : -Math.PI / 2)
    const px = cx + Math.cos(a) * r
    const py = cy + Math.sin(a) * r
    if (i === 0) path.moveTo(px, py)
    else path.lineTo(px, py)
  }
  path.closePath()
}

const drawWalls = (ctx: CanvasRenderingContext2D, plan: WallPlan, accent: string, time: number, box: Box) => {
  const b = plan.bounds
  if (!hits(box, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)) return
  ctx.fillStyle = "rgba(0,6,14,0.38)"
  ctx.fill(plan.shadow)
  // Opaque: the walls are the only solid thing on the overlay.
  ctx.fillStyle = shade(accent, -0.86)
  ctx.fill(plan.body)
  ctx.strokeStyle = shade(accent, -0.22)
  ctx.lineWidth = 2
  ctx.stroke(plan.rim)
  ctx.fillStyle = shade(accent, -0.76)
  ctx.fill(plan.face)
  ctx.fillStyle = "rgba(200,240,255,0.07)"
  ctx.fill(plan.facetLight)
  ctx.fillStyle = "rgba(0,0,0,0.16)"
  ctx.fill(plan.facetDark)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = "rgba(0,0,0,0.4)"
  ctx.stroke(plan.seams)
  ctx.lineWidth = 1
  ctx.strokeStyle = "rgba(210,245,255,0.3)"
  ctx.stroke(plan.light)
  ctx.strokeStyle = "rgba(0,0,0,0.35)"
  ctx.stroke(plan.dark)
  ctx.fillStyle = "rgba(2,8,14,0.7)"
  ctx.fill(plan.groove)
  ctx.fillStyle = shade(accent, -0.35)
  ctx.fill(plan.bolts)
  // LEDs: a slow cold wave running along each strip, only the segments on screen.
  for (const led of plan.leds) {
    if (!hits(box, led.x - 3, led.y - 3, led.w + 6, led.h + 6)) continue
    const k = 0.5 + 0.5 * Math.sin(time * 2.4 - led.phase)
    ctx.globalAlpha = 0.12 + 0.22 * k
    ctx.fillStyle = ICE
    ctx.fillRect(led.x - 2, led.y - 2, led.w + 4, led.h + 4)
    ctx.globalAlpha = 0.45 + 0.55 * k
    ctx.fillStyle = k > 0.85 ? ICE_HI : ICE
    ctx.fillRect(led.x, led.y, led.w, led.h)
  }
  ctx.globalAlpha = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(time * 1.3))
  ctx.fillStyle = accent
  for (const cap of plan.caps) ctx.fillRect(cap.x, cap.y, cap.w, cap.h)
  ctx.globalAlpha = 1
}

// ─── Level dressing ─────────────────────────────────────────────────────────

type RailStyle = "bar" | "dot" | "chevron"

interface Motif {
  /** The insignia's glyph, drawn in a ±14 box with the stroke and fill already set. */
  glyph: (g: CanvasRenderingContext2D) => void
  rail: RailStyle
  traces: number
  dash: ReadonlyArray<number>
}

const glyphs = {
  snowflake: (g: CanvasRenderingContext2D) => {
    g.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i
      const c = Math.cos(a), s = Math.sin(a)
      g.moveTo(0, 0); g.lineTo(c * 13, s * 13)
      for (const side of [-1, 1]) {
        const b = a + side * 0.7
        g.moveTo(c * 7, s * 7); g.lineTo(c * 7 + Math.cos(b) * 4, s * 7 + Math.sin(b) * 4)
      }
    }
    g.stroke()
  },
  branches: (g: CanvasRenderingContext2D) => {
    g.beginPath()
    g.moveTo(0, 13); g.lineTo(0, -12)
    g.moveTo(0, 5); g.lineTo(-10, -5); g.lineTo(-10, -10)
    g.moveTo(0, -1); g.lineTo(9, -10)
    g.stroke()
    for (const [x, y] of [[0, -12], [-10, -11], [9, -10], [0, 13]] as const) {
      g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill()
    }
  },
  keystone: (g: CanvasRenderingContext2D) => {
    g.beginPath()
    g.moveTo(-13, -11); g.lineTo(13, -11); g.lineTo(7, 12); g.lineTo(-7, 12); g.closePath()
    g.stroke()
    g.beginPath(); g.moveTo(-6, -4); g.lineTo(6, -4); g.moveTo(-4, 4); g.lineTo(4, 4); g.stroke()
  },
  gear: (g: CanvasRenderingContext2D) => {
    g.beginPath()
    for (let i = 0; i < 16; i++) {
      const a = (Math.PI / 8) * i
      const r = i % 2 === 0 ? 13 : 10
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    g.closePath(); g.stroke()
    g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.stroke()
  },
  tree: (g: CanvasRenderingContext2D) => {
    g.strokeRect(-4, -13, 8, 6)
    g.beginPath(); g.moveTo(0, -7); g.lineTo(0, 0); g.moveTo(-10, 0); g.lineTo(10, 0)
    for (const x of [-10, 0, 10]) { g.moveTo(x, 0); g.lineTo(x, 5) }
    g.stroke()
    for (const x of [-10, 0, 10]) g.strokeRect(x - 3, 5, 6, 6)
  },
  services: (g: CanvasRenderingContext2D) => {
    const spots = [[0, -8], [-9, 7], [9, 7]] as const
    g.beginPath()
    for (const [x, y] of spots) for (const [u, v] of spots) if (x < u || (x === u && y < v)) { g.moveTo(x, y); g.lineTo(u, v) }
    g.stroke()
    for (const [x, y] of spots) { g.beginPath(); hexPath(g, x, y, 4.5); g.fill(); g.stroke() }
  },
  terminal: (g: CanvasRenderingContext2D) => {
    g.strokeRect(-13, -10, 26, 20)
    g.beginPath(); g.moveTo(-8, -4); g.lineTo(-3, 0); g.lineTo(-8, 4); g.moveTo(0, 5); g.lineTo(7, 5); g.stroke()
  },
  warning: (g: CanvasRenderingContext2D) => {
    g.beginPath(); g.moveTo(0, -13); g.lineTo(13, 11); g.lineTo(-13, 11); g.closePath(); g.stroke()
    g.beginPath(); g.moveTo(0, -4); g.lineTo(0, 3); g.stroke()
    g.beginPath(); g.arc(0, 7, 1.6, 0, Math.PI * 2); g.fill()
  },
  infinity: (g: CanvasRenderingContext2D) => {
    g.beginPath()
    g.moveTo(0, 0)
    g.bezierCurveTo(5, -9, 14, -9, 14, 0); g.bezierCurveTo(14, 9, 5, 9, 0, 0)
    g.bezierCurveTo(-5, -9, -14, -9, -14, 0); g.bezierCurveTo(-14, 9, -5, 9, 0, 0)
    g.stroke()
  },
  desk: (g: CanvasRenderingContext2D) => {
    g.strokeRect(-7, -12, 14, 9)
    g.beginPath(); g.moveTo(0, -3); g.lineTo(0, 1); g.moveTo(-13, 1); g.lineTo(13, 1)
    g.moveTo(-11, 1); g.lineTo(-11, 12); g.moveTo(11, 1); g.lineTo(11, 12); g.stroke()
  },
  cubicles: (g: CanvasRenderingContext2D) => {
    g.beginPath()
    g.moveTo(-13, -2); g.lineTo(-13, -13); g.lineTo(-2, -13)
    g.moveTo(2, -13); g.lineTo(13, -13); g.lineTo(13, -2)
    g.moveTo(-13, 2); g.lineTo(-13, 13); g.lineTo(-2, 13)
    g.moveTo(2, 13); g.lineTo(13, 13); g.lineTo(13, 2)
    g.moveTo(-6, 0); g.lineTo(6, 0); g.moveTo(0, -6); g.lineTo(0, 6)
    g.stroke()
  }
}

const motifs: Record<string, Motif> = {
  glacier: { glyph: glyphs.snowflake, rail: "bar", traces: 0, dash: [] },
  sidequests: { glyph: glyphs.branches, rail: "dot", traces: 16, dash: [10, 7] },
  keystone: { glyph: glyphs.keystone, rail: "bar", traces: 12, dash: [] },
  foundry: { glyph: glyphs.gear, rail: "chevron", traces: 10, dash: [] },
  monorepo: { glyph: glyphs.tree, rail: "bar", traces: 18, dash: [] },
  microservices: { glyph: glyphs.services, rail: "dot", traces: 22, dash: [] },
  legacy: { glyph: glyphs.terminal, rail: "bar", traces: 14, dash: [3, 5] },
  production: { glyph: glyphs.warning, rail: "chevron", traces: 12, dash: [] },
  endless: { glyph: glyphs.infinity, rail: "bar", traces: 16, dash: [16, 6, 2, 6] },
  hotdesk: { glyph: glyphs.desk, rail: "dot", traces: 10, dash: [] },
  cubicles: { glyph: glyphs.cubicles, rail: "bar", traces: 12, dash: [6, 4] }
}

interface Decor {
  traces: Path2D
  nodes: Path2D
  rails: Array<{ x: number; y: number; along: "x" | "y"; s: number; accent: boolean }>
  insignia: HTMLCanvasElement
  /** The insignia's logical size and where its centres go. */
  badge: { w: number; h: number; spots: ReadonlyArray<readonly [number, number]> }
  brackets: Path2D
  glow: { ctx: CanvasRenderingContext2D | null; gradients: Array<{ g: CanvasGradient; x: number; y: number; r: number }> }
}

const decors = new Map<string, Decor>()

const RAIL_INSET = 12
const RAIL_STEP = 28
const RAIL_LEN = 16

const buildDecor = (level: Level, arena: Arena, motif: Motif): Decor => {
  const { width: W, height: H } = arena
  const rand = seeded(level.id)
  const walls = arena.walls ?? []
  const blocked = (x: number, y: number) => walls.some((w) => x > w.x - 24 && x < w.x + w.width + 24 && y > w.y - 24 && y < w.y + w.height + 24)

  // Painted traces: in from an edge, a 45° bend, then along it, ending in a node. Kept in the outer band.
  const traces = new Path2D()
  const nodes = new Path2D()
  for (let i = 0, made = 0; i < motif.traces * 4 && made < motif.traces; i++) {
    const edge = Math.floor(rand() * 4)
    const t = 0.08 + rand() * 0.84
    const in1 = 30 + rand() * 90
    const bend = 16 + rand() * 40
    const run = (rand() < 0.5 ? -1 : 1) * (50 + rand() * 170)
    // Edge-local frame: `p` along the edge, `q` inward.
    const len = edge % 2 === 0 ? W : H
    const p0 = t * len
    const pts: Array<[number, number]> = [[p0, 26], [p0, 26 + in1], [p0 + Math.sign(run) * bend, 26 + in1 + bend], [p0 + Math.sign(run) * bend + run, 26 + in1 + bend]]
    const world = pts.map(([p, q]): [number, number] =>
      edge === 0 ? [p, q] : edge === 1 ? [W - q, p] : edge === 2 ? [W - p, H - q] : [q, H - p])
    if (world.some(([x, y]) => x < 26 || y < 26 || x > W - 26 || y > H - 26 || blocked(x, y))) continue
    world.forEach(([x, y], k) => (k === 0 ? traces.moveTo(x, y) : traces.lineTo(x, y)))
    const [ex, ey] = world[world.length - 1]!
    nodes.moveTo(ex + 4, ey)
    nodes.arc(ex, ey, 4, 0, Math.PI * 2)
    const [sx, sy] = world[0]!
    nodes.moveTo(sx + 2, sy)
    nodes.arc(sx, sy, 2, 0, Math.PI * 2)
    made++
  }

  // Edge rails: a segmented LED run all round, every fourth segment in the level's colour.
  const rails: Decor["rails"] = []
  let s = 0
  for (let x = 40; x + RAIL_LEN < W - 40; x += RAIL_STEP) {
    rails.push({ x, y: RAIL_INSET, along: "x", s: s++, accent: s % 4 === 0 })
    rails.push({ x, y: H - RAIL_INSET - 3, along: "x", s: s, accent: s % 4 === 0 })
  }
  for (let y = 40; y + RAIL_LEN < H - 40; y += RAIL_STEP) {
    rails.push({ x: RAIL_INSET, y, along: "y", s: s++, accent: s % 4 === 0 })
    rails.push({ x: W - RAIL_INSET - 3, y, along: "y", s: s, accent: s % 4 === 0 })
  }

  // Corner brackets.
  const brackets = new Path2D()
  for (const [cx, cy, dx, dy] of [[22, 22, 1, 1], [W - 22, 22, -1, 1], [22, H - 22, 1, -1], [W - 22, H - 22, -1, -1]] as const) {
    brackets.moveTo(cx + dx * 64, cy); brackets.lineTo(cx + dx * 10, cy); brackets.lineTo(cx, cy + dy * 10); brackets.lineTo(cx, cy + dy * 64)
    brackets.moveTo(cx + dx * 16, cy + dy * 24); brackets.lineTo(cx + dx * 24, cy + dy * 16)
  }

  const badge = { w: 150, h: 86, spots: [[W / 2, 52], [W / 2, H - 52], [60, H / 2], [W - 60, H / 2]] as const }
  return { traces, nodes, rails, insignia: paintInsignia(level, motif, badge.w, badge.h), badge, brackets, glow: { ctx: null, gradients: [] } }
}

/** The level's badge: a hex with its glyph, flanked by its sprint and name. Drawn once, at 2×. */
const paintInsignia = (level: Level, motif: Motif, w: number, h: number): HTMLCanvasElement => {
  const scale = 2
  const c = document.createElement("canvas")
  c.width = w * scale
  c.height = h * scale
  const g = c.getContext("2d")!
  g.scale(scale, scale)
  g.translate(w / 2, 30)
  const accent = level.theme.accent
  g.lineJoin = "round"
  g.lineCap = "round"
  g.strokeStyle = accent
  g.lineWidth = 1.5
  g.fillStyle = rgba(accent, 0.12)
  g.beginPath(); hexPath(g, 0, 0, 26); g.fill(); g.stroke()
  g.strokeStyle = rgba(accent, 0.7)
  g.lineWidth = 1
  g.beginPath(); hexPath(g, 0, 0, 21); g.stroke()
  // Wings: short ice bars either side of the hex.
  g.fillStyle = rgba(accent, 0.8)
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) g.fillRect(side * (32 + i * 9) - (side < 0 ? 6 : 0), -1.5, 6, 3)
  g.strokeStyle = shade(accent, 0.35)
  g.fillStyle = shade(accent, 0.35)
  g.lineWidth = 2
  motif.glyph(g)
  g.font = `bold 10px ${MONO}`
  g.textAlign = "center"
  g.fillStyle = accent
  g.fillText(`${level.sprint.toUpperCase()} · ${level.name.toUpperCase()}`, 0, 46, w - 8)
  return c
}

const decorOf = (level: Level, arena: Arena): Decor => {
  const key = `${level.id}:${level.sprint}:${arena.width}x${arena.height}:${arena.walls?.length ?? 0}:${locale()}`
  let decor = decors.get(key)
  if (!decor) {
    decor = buildDecor(level, arena, motifs[level.id] ?? motifs.endless!)
    decors.set(key, decor)
  }
  return decor
}

const drawDecor = (ctx: CanvasRenderingContext2D, level: Level, arena: Arena, time: number, box: Box) => {
  const motif = motifs[level.id] ?? motifs.endless!
  const decor = decorOf(level, arena)
  const accent = level.theme.accent
  const { width: W, height: H } = arena

  // Subdued coloured light pooled in the corners; gradients made once per context.
  if (decor.glow.ctx !== ctx) {
    const r = Math.min(W, H) * 0.3
    decor.glow = {
      ctx,
      gradients: [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => {
        const g = ctx.createRadialGradient(x!, y!, 0, x!, y!, r)
        g.addColorStop(0, rgba(accent, 0.11))
        g.addColorStop(1, rgba(accent, 0))
        return { g, x: x!, y: y!, r }
      })
    }
  }
  for (const glow of decor.glow.gradients) {
    const x = glow.x === 0 ? 0 : glow.x - glow.r
    const y = glow.y === 0 ? 0 : glow.y - glow.r
    if (!hits(box, x, y, glow.r, glow.r)) continue
    ctx.fillStyle = glow.g
    ctx.fillRect(x, y, glow.r, glow.r)
  }

  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.setLineDash(motif.dash as Array<number>)
  ctx.strokeStyle = rgba(accent, 0.17)
  ctx.lineWidth = 2
  ctx.stroke(decor.traces)
  ctx.setLineDash([])
  ctx.fillStyle = rgba(accent, 0.18 + 0.12 * (0.5 + 0.5 * Math.sin(time * 1.6)))
  ctx.fill(decor.nodes)

  ctx.strokeStyle = rgba(accent, 0.42)
  ctx.lineWidth = 3
  ctx.stroke(decor.brackets)

  // Edge rails, culled, with a pulse that runs round the arena.
  for (const seg of decor.rails) {
    const w = seg.along === "x" ? RAIL_LEN : 3
    const h = seg.along === "x" ? 3 : RAIL_LEN
    if (!hits(box, seg.x - 4, seg.y - 4, w + 8, h + 8)) continue
    const k = Math.max(0, Math.cos((seg.s * 0.16 - time * 1.8) % (Math.PI * 2))) ** 6
    ctx.globalAlpha = 0.16 + 0.5 * k
    ctx.fillStyle = seg.accent ? palettes[level.id].jacket : accent
    if (motif.rail === "bar") ctx.fillRect(seg.x, seg.y, w, h)
    else if (motif.rail === "dot") {
      const n = 3
      for (let i = 0; i < n; i++) {
        const o = i * (RAIL_LEN / n) + 1
        ctx.fillRect(seg.along === "x" ? seg.x + o : seg.x, seg.along === "x" ? seg.y : seg.y + o, 3, 3)
      }
    } else {
      // Chevrons, pointing clockwise round the arena.
      ctx.beginPath()
      if (seg.along === "x") {
        const dir = seg.y < H / 2 ? 1 : -1
        const cx = seg.x + RAIL_LEN / 2
        ctx.moveTo(cx - dir * 4, seg.y - 3); ctx.lineTo(cx + dir * 3, seg.y + 1.5); ctx.lineTo(cx - dir * 4, seg.y + 6)
      } else {
        const dir = seg.x > W / 2 ? 1 : -1
        const cy = seg.y + RAIL_LEN / 2
        ctx.moveTo(seg.x - 3, cy - dir * 4); ctx.lineTo(seg.x + 1.5, cy + dir * 3); ctx.lineTo(seg.x + 6, cy - dir * 4)
      }
      ctx.lineWidth = 2
      ctx.strokeStyle = ctx.fillStyle
      ctx.stroke()
    }
  }

  // Insignia at the middle of each edge.
  const { w: bw, h: bh, spots } = decor.badge
  ctx.globalAlpha = 0.34
  for (const [x, y] of spots) {
    if (!hits(box, x - bw / 2, y - 30, bw, bh)) continue
    ctx.drawImage(decor.insignia, x - bw / 2, y - 30, bw, bh)
  }
  ctx.globalAlpha = 1
}

/**
 * The props over the Rive floor, in world coordinates: the arena's walls, exactly on
 * `arena.walls`, and, for every level but Glacier (whose look is the floor itself), its dressing.
 */
export function drawGlacierScenery(ctx: CanvasRenderingContext2D, view: View): void {
  const level = view.level
  const arena = arenaOf(level)
  const time = view.run.time
  const box = visibleBox(ctx)
  ctx.save()
  if (level.id !== "glacier") drawDecor(ctx, level, arena, time, box)
  const plan = planWalls(arena)
  if (plan) drawWalls(ctx, plan, level.theme.accent, time, box)
  ctx.restore()
}

// ─── Pickups ────────────────────────────────────────────────────────────────

const pickupColors = {
  hotfix: "#ff9440",
  refactor: "#c79bff",
  coffee: "#e3b341",
  unitTest: "#7ee787",
  revert: "#7fdcff",
  pizza: "#ff6b8a",
  tools: "#3ee6c4",
  ai: "#ff6bd5",
  pairProgramming: "#6fa8ff",
  codeFreeze: "#bfefff",
  memoryLeak: "#8cff6a",
  pushForce: "#ff5a4f",
  flameWar: "#ff7a2d",
  breakpoint: "#ff4d5e"
} as const satisfies Record<PickupKind, string>

/** Each kind's icon, in a ±10 box, white line art over its colour. */
const icons: Record<PickupKind, (g: CanvasRenderingContext2D, color: string) => void> = {
  hotfix: (g, color) => {
    g.beginPath()
    g.moveTo(0, 10)
    g.bezierCurveTo(-7, 10, -9, 2, -4, -4)
    g.quadraticCurveTo(-3, 0, 0, 0)
    g.quadraticCurveTo(-1, -6, 2, -10)
    g.bezierCurveTo(9, -4, 9, 10, 0, 10)
    g.closePath()
    g.fillStyle = color; g.fill(); g.stroke()
    g.fillStyle = "#fff6c8"
    g.beginPath(); g.ellipse(0.5, 5.5, 2.6, 3.6, 0, 0, Math.PI * 2); g.fill()
  },
  refactor: (g) => {
    g.beginPath()
    for (const [x, y] of [[8, -7], [9, 0], [8, 7]] as const) {
      g.moveTo(-8, 0); g.lineTo(x, y)
      const a = Math.atan2(y, x + 8)
      g.moveTo(x, y); g.lineTo(x - Math.cos(a - 0.5) * 4, y - Math.sin(a - 0.5) * 4)
      g.moveTo(x, y); g.lineTo(x - Math.cos(a + 0.5) * 4, y - Math.sin(a + 0.5) * 4)
    }
    g.stroke()
    g.beginPath(); g.arc(-8, 0, 2, 0, Math.PI * 2); g.fill()
  },
  coffee: (g, color) => {
    g.fillStyle = color
    roundRect(g, -7, -2, 11, 11, 2); g.fill(); g.stroke()
    g.beginPath(); g.arc(4.5, 3.5, 3.2, -Math.PI / 2, Math.PI / 2); g.stroke()
    g.beginPath()
    g.moveTo(-4, -4); g.quadraticCurveTo(-6, -7, -4, -10)
    g.moveTo(0, -4); g.quadraticCurveTo(-2, -7, 0, -10)
    g.stroke()
  },
  unitTest: (g, color) => {
    g.beginPath()
    g.moveTo(0, -10); g.lineTo(8, -7); g.lineTo(8, 0); g.quadraticCurveTo(8, 7, 0, 10); g.quadraticCurveTo(-8, 7, -8, 0); g.lineTo(-8, -7)
    g.closePath()
    g.fillStyle = rgba(color, 0.45); g.fill(); g.stroke()
    g.beginPath(); g.moveTo(-4, 0); g.lineTo(-1, 3.5); g.lineTo(4.5, -3.5); g.lineWidth = 2.4; g.stroke()
  },
  revert: (g) => {
    g.beginPath(); g.arc(0, 1, 7, -Math.PI * 0.25, Math.PI * 1.05); g.stroke()
    g.beginPath(); g.moveTo(-6.9, -5); g.lineTo(-10.5, 1); g.lineTo(-3.3, 1); g.closePath(); g.fill()
    g.beginPath(); g.arc(0, 1, 1.8, 0, Math.PI * 2); g.fill()
  },
  pizza: (g) => {
    g.beginPath(); g.moveTo(-8, -6); g.lineTo(8, -6); g.lineTo(0, 10); g.closePath()
    g.fillStyle = "#ffd27a"; g.fill(); g.stroke()
    g.strokeStyle = "#c97a2b"
    g.lineWidth = 3
    g.beginPath(); g.moveTo(-8.5, -7.5); g.lineTo(8.5, -7.5); g.stroke()
    g.fillStyle = "#e5484d"
    for (const [x, y] of [[-3, -2], [3, -2.5], [0, 3]] as const) { g.beginPath(); g.arc(x, y, 1.8, 0, Math.PI * 2); g.fill() }
  },
  tools: (g) => {
    g.lineWidth = 3.4
    g.beginPath(); g.moveTo(-7, 7); g.lineTo(1, -1); g.stroke()
    g.lineWidth = 2.6
    const a = -Math.PI / 4
    g.beginPath(); g.arc(4, -4, 4.2, a + 0.8, a - 0.8 + Math.PI * 2); g.stroke()
  },
  ai: (g, color) => {
    g.fillStyle = rgba(color, 0.5)
    roundRect(g, -6.5, -6.5, 13, 13, 2); g.fill(); g.stroke()
    g.beginPath()
    for (const o of [-3.5, 0, 3.5]) {
      g.moveTo(o, -6.5); g.lineTo(o, -10); g.moveTo(o, 6.5); g.lineTo(o, 10)
      g.moveTo(-6.5, o); g.lineTo(-10, o); g.moveTo(6.5, o); g.lineTo(10, o)
    }
    g.lineWidth = 1.3; g.stroke()
    g.fillStyle = "#ffffff"
    g.font = `bold 7px ${MONO}`
    g.textAlign = "center"; g.textBaseline = "middle"
    g.fillText("AI", 0, 0.5)
  },
  pairProgramming: (g, color) => {
    g.fillStyle = color
    for (const x of [-4.5, 4.5]) {
      g.beginPath(); g.arc(x, -3.5, 3.2, 0, Math.PI * 2); g.fill(); g.stroke()
      g.beginPath(); g.arc(x, 9, 6, Math.PI * 1.08, Math.PI * 1.92); g.stroke()
    }
  },
  codeFreeze: (g) => {
    g.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2
      const c = Math.cos(a), s = Math.sin(a)
      g.moveTo(0, 0); g.lineTo(c * 10, s * 10)
      for (const side of [-1, 1]) {
        const b = a + side * 0.75
        g.moveTo(c * 5.5, s * 5.5); g.lineTo(c * 5.5 + Math.cos(b) * 3.5, s * 5.5 + Math.sin(b) * 3.5)
      }
    }
    g.stroke()
  },
  memoryLeak: (g, color) => {
    g.fillStyle = color
    g.beginPath(); g.moveTo(-5.2, 2); g.lineTo(5.2, 2); g.lineTo(7.6, 7.2); g.lineTo(6, 9); g.lineTo(-6, 9); g.lineTo(-7.6, 7.2); g.closePath(); g.fill()
    g.beginPath()
    g.moveTo(-3, -9); g.lineTo(-3, -3); g.lineTo(-8, 7); g.quadraticCurveTo(-9, 9.5, -6, 9.5); g.lineTo(6, 9.5); g.quadraticCurveTo(9, 9.5, 8, 7); g.lineTo(3, -3); g.lineTo(3, -9)
    g.moveTo(-5, -9); g.lineTo(5, -9)
    g.stroke()
    g.fillStyle = "#eaffe0"
    for (const [x, y, r] of [[1, -1, 1.3], [-1, -5, 1], [2, 5, 1.2]] as const) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill() }
  },
  pushForce: (g, color) => {
    g.save()
    g.rotate(Math.PI / 4)
    g.fillStyle = "#ffd84a"
    g.beginPath(); g.moveTo(-2.5, 6); g.lineTo(0, 11); g.lineTo(2.5, 6); g.closePath(); g.fill()
    g.fillStyle = color
    g.beginPath(); g.moveTo(-3.5, 2); g.lineTo(-7, 7); g.lineTo(-3.5, 6); g.closePath(); g.fill()
    g.beginPath(); g.moveTo(3.5, 2); g.lineTo(7, 7); g.lineTo(3.5, 6); g.closePath(); g.fill()
    g.fillStyle = "#e8ecf4"
    g.beginPath(); g.moveTo(0, -10); g.quadraticCurveTo(4.5, -5, 3.5, 6); g.lineTo(-3.5, 6); g.quadraticCurveTo(-4.5, -5, 0, -10); g.closePath()
    g.fill(); g.stroke()
    g.fillStyle = color
    g.beginPath(); g.arc(0, -2, 1.8, 0, Math.PI * 2); g.fill()
    g.restore()
  },
  flameWar: (g, color) => {
    g.fillStyle = rgba(color, 0.55)
    roundRect(g, -10, -9, 20, 13, 3); g.fill(); g.stroke()
    g.beginPath(); g.moveTo(-5, 4); g.lineTo(-7, 9.5); g.lineTo(0, 4); g.stroke()
    g.fillStyle = "#ffffff"
    g.font = `bold 8px ${MONO}`
    g.textAlign = "center"; g.textBaseline = "middle"
    g.fillText("#@!", 0, -2.2)
  },
  breakpoint: (g, color) => {
    g.strokeStyle = color
    g.beginPath(); g.arc(0, 0, 8.5, 0, Math.PI * 2); g.stroke()
    g.strokeStyle = "#ffffff"
    g.fillStyle = "#e5484d"
    g.beginPath(); g.arc(0, 0, 4.8, 0, Math.PI * 2); g.fill(); g.stroke()
  }
}

interface PickupSprite { canvas: HTMLCanvasElement; w: number; h: number; cx: number; cy: number }

const pickupSprites = new Map<string, PickupSprite>()
if (typeof document !== "undefined") document.fonts?.addEventListener?.("loadingdone", () => pickupSprites.clear())

const HEX = 19
const LABEL_FONT = `bold 9.5px ${MONO}`

/** A pickup's sprite: hex crystal case on (cx, cy), the label's pill underneath, at the screen's density. */
const pickupSprite = (kind: PickupKind): PickupSprite => {
  const scale = Math.max(2, Math.ceil(globalThis.devicePixelRatio || 1))
  const key = `${kind}:${locale()}:${scale}`
  const cached = pickupSprites.get(key)
  if (cached) return cached
  const color = pickupColors[kind]
  const label = pickupInfo(kind).label
  const measure = document.createElement("canvas").getContext("2d")!
  measure.font = LABEL_FONT
  const labelW = Math.ceil(measure.measureText(label).width) + 14
  const w = Math.max(76, labelW + 12)
  const h = 92
  const cx = w / 2
  const cy = 36
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  const g = canvas.getContext("2d")!
  g.scale(scale, scale)
  g.translate(cx, cy)
  g.lineJoin = "round"
  g.lineCap = "round"

  const weapon = isWeapon(kind)
  // Halo and outer shell.
  g.shadowColor = color
  g.shadowBlur = 16
  g.fillStyle = rgba(color, 0.2)
  g.strokeStyle = color
  g.lineWidth = 2
  g.beginPath(); hexPath(g, 0, 0, HEX); g.fill(); g.stroke()
  g.shadowBlur = 0
  // Weapons get an outer frame with corner brackets.
  if (weapon) {
    g.lineWidth = 1.6
    g.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2
      const r = HEX + 6
      const px = Math.cos(a) * r, py = Math.sin(a) * r
      for (const side of [-1, 1]) {
        const b = a + side * (Math.PI / 3)
        const qx = Math.cos(b) * r, qy = Math.sin(b) * r
        g.moveTo(px, py); g.lineTo(px + (qx - px) * 0.22, py + (qy - py) * 0.22)
      }
    }
    g.stroke()
  }
  // Ice crystal body: cold light from the top-left into a deep tinted core.
  const body = g.createLinearGradient(-HEX, -HEX, HEX, HEX)
  body.addColorStop(0, "rgba(230,250,255,0.42)")
  body.addColorStop(0.45, rgba(color, 0.28))
  body.addColorStop(1, "rgba(6,16,30,0.82)")
  g.fillStyle = body
  g.beginPath(); hexPath(g, 0, 0, HEX - 2); g.fill()
  // Facets: spokes to each vertex and a bright upper-left plane.
  g.strokeStyle = "rgba(255,255,255,0.14)"
  g.lineWidth = 1
  g.beginPath()
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2
    g.moveTo(0, 0); g.lineTo(Math.cos(a) * (HEX - 2), Math.sin(a) * (HEX - 2))
  }
  g.stroke()
  g.fillStyle = "rgba(255,255,255,0.12)"
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(Math.cos(-Math.PI / 2) * (HEX - 2), Math.sin(-Math.PI / 2) * (HEX - 2))
  g.lineTo(Math.cos(-Math.PI * 5 / 6) * (HEX - 2), Math.sin(-Math.PI * 5 / 6) * (HEX - 2))
  g.closePath(); g.fill()
  g.strokeStyle = "rgba(225,248,255,0.55)"
  g.beginPath(); hexPath(g, 0, 0, HEX - 4.5); g.stroke()
  // A glint on the top-left edge.
  g.strokeStyle = "rgba(255,255,255,0.9)"
  g.lineWidth = 1.6
  g.beginPath()
  g.moveTo(Math.cos(-Math.PI * 5 / 6) * (HEX - 1) * 0.85, Math.sin(-Math.PI * 5 / 6) * (HEX - 1) * 0.85 + 1)
  g.lineTo(Math.cos(-Math.PI * 0.62) * (HEX - 1), Math.sin(-Math.PI * 0.62) * (HEX - 1))
  g.stroke()

  // The icon.
  g.save()
  g.shadowColor = color
  g.shadowBlur = 6
  g.strokeStyle = "#f4fbff"
  g.fillStyle = "#f4fbff"
  g.lineWidth = 1.8
  icons[kind](g, color)
  g.restore()

  // The localized name on a dark pill with two LED ticks.
  const pillY = HEX + 12
  g.fillStyle = "rgba(6,14,24,0.8)"
  g.strokeStyle = rgba(color, 0.65)
  g.lineWidth = 1
  roundRect(g, -labelW / 2, pillY, labelW, 15, 4)
  g.fill(); g.stroke()
  g.fillStyle = color
  g.fillRect(-labelW / 2 + 3, pillY + 5, 2, 5)
  g.fillRect(labelW / 2 - 5, pillY + 5, 2, 5)
  g.font = LABEL_FONT
  g.textAlign = "center"
  g.textBaseline = "middle"
  g.fillStyle = shade(color, 0.6)
  g.fillText(label, 0, pillY + 8)

  const sprite = { canvas, w, h, cx, cy }
  pickupSprites.set(key, sprite)
  return sprite
}

/** A power-up centred on the origin: an ice hexagon with its icon, its name underneath. */
export function drawGlacierPickup(ctx: CanvasRenderingContext2D, kind: PickupKind): void {
  const sprite = pickupSprite(kind)
  ctx.drawImage(sprite.canvas, -sprite.cx, -sprite.cy, sprite.w, sprite.h)
}
