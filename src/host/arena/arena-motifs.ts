import type { Arena } from "../../content/arenas.ts"

/**
 * The art of each sprint's floor, painted once per level into a 2D canvas:
 * the Three.js deck bakes it into its floor texture, the Canvas fallback
 * paints it straight. Every motif is a material and a few drawn details,
 * kept low in contrast; the middle of the floor, where the fight happens,
 * stays a calm surface with a faint inlay, framed by a themed rim.
 * Nothing here reads as a wall, a hazard or text.
 */

/** Which picture a floor paints. */
export type Motif = "ice" | "trails" | "vault" | "furnace" | "tree" | "mesh" | "terminal" | "datacenter" | "void" | "carpet" | "cubicles"

/** The colors a motif paints with. */
export interface MotifInk {
  readonly background: string
  readonly grid: string
  readonly accent: string
  readonly hot: string
  readonly metal: string
  readonly frost: string
}

/** The calm disc in the middle: smooth material only, inside `r`. */
export interface Quiet {
  readonly x: number
  readonly y: number
  readonly r: number
}

type Ctx = CanvasRenderingContext2D
type Rand = () => number
type Painter = (g: Ctx, arena: Arena, ink: MotifInk, rand: Rand, q: Quiet) => void

const TAU = Math.PI * 2

export const rgba = (hex: string, a: number): string => {
  const n = parseInt(hex.slice(1), 16)
  const k = Math.max(0, Math.min(1, a))
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.round(k * 1000) / 1000})`
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 0 inside the quiet disc, easing up to 1 a little past its edge. */
const away = (q: Quiet, x: number, y: number, inner = 1.02, outer = 1.3): number => smooth(q.r * inner, q.r * outer, Math.hypot(x - q.x, y - q.y))

/** Like `away`, for the point of a rectangle nearest the middle. */
const awayRect = (q: Quiet, x: number, y: number, w: number, h: number, inner = 1.02, outer = 1.3): number =>
  away(q, Math.max(x, Math.min(q.x, x + w)), Math.max(y, Math.min(q.y, y + h)), inner, outer)

const line = (g: Ctx, pts: ReadonlyArray<readonly [number, number]>, style: string, width: number) => {
  if (pts.length < 2) return
  g.strokeStyle = style
  g.lineWidth = width
  g.beginPath()
  pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.stroke()
}

const ring = (g: Ctx, x: number, y: number, r: number, style: string, width: number) => {
  g.strokeStyle = style
  g.lineWidth = width
  g.beginPath()
  g.arc(x, y, r, 0, TAU)
  g.stroke()
}

const dot = (g: Ctx, x: number, y: number, r: number, style: string) => {
  g.fillStyle = style
  g.beginPath()
  g.arc(x, y, r, 0, TAU)
  g.fill()
}

const glow = (g: Ctx, x: number, y: number, r: number, color: string, a: number) => {
  const grad = g.createRadialGradient(x, y, 0, x, y, r)
  grad.addColorStop(0, rgba(color, a))
  grad.addColorStop(1, rgba(color, 0))
  g.fillStyle = grad
  g.fillRect(x - r, y - r, r * 2, r * 2)
}

/** A sunk seam: a dark groove with a faint lit lip below-right of it. */
const seam = (g: Ctx, pts: ReadonlyArray<readonly [number, number]>, lip: string, a: number, width = 2) => {
  line(g, pts.map(([x, y]) => [x + 0.8, y + 1.1] as const), rgba("#000000", 0.4 * a), width + 1)
  line(g, pts, rgba(lip, 0.09 * a), 1)
}

/** A seam from `a` to `b`, in short pieces that fade out as they near the quiet disc. */
const fadedSeam = (g: Ctx, q: Quiet, a: readonly [number, number], b: readonly [number, number], lip: string, alpha: number, width = 2) => {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40))
  for (let i = 0; i < n; i++) {
    const p0 = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n] as const
    const p1 = [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n] as const
    const f = Math.min(away(q, p0[0], p0[1]), away(q, p1[0], p1[1]))
    if (f > 0.01) seam(g, [p0, p1], lip, alpha * f, width)
  }
}

/** A random spot on the floor, outside the quiet disc and `margin` in from the edges. */
const spotOutside = (arena: Arena, q: Quiet, rand: Rand, margin: number, pad = 1.15): [number, number] => {
  for (let i = 0; i < 40; i++) {
    const x = margin + rand() * (arena.width - margin * 2)
    const y = margin + rand() * (arena.height - margin * 2)
    if (Math.hypot(x - q.x, y - q.y) > q.r * pad) return [x, y]
  }
  return [margin, margin]
}

// ── Glacier: a frozen lake ───────────────────────────────────────────────────

/** Faceted ice slabs split by glowing cracks, a clear frozen pool in the middle and snow on the rim. */
const ice: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  // Light trapped deep under the sheet, and darker water further down.
  for (let i = 0; i < 12; i++) glow(g, rand() * w, rand() * h, 160 + rand() * 260, ink.accent, 0.03 + rand() * 0.025)
  for (let i = 0; i < 6; i++) glow(g, rand() * w, rand() * h, 200 + rand() * 200, "#000000", 0.16)

  // A jittered lattice of slabs; each facet a hair lighter or darker.
  const S = 112
  const cols = Math.ceil(w / S) + 1
  const rows = Math.ceil(h / S) + 1
  const v: Array<Array<[number, number]>> = []
  for (let j = 0; j <= rows; j++) {
    const row: Array<[number, number]> = []
    for (let i = 0; i <= cols; i++) {
      const edge = i === 0 || j === 0 || i === cols || j === rows
      row.push([i * S + (edge ? 0 : (rand() - 0.5) * S * 0.7), j * S + (edge ? 0 : (rand() - 0.5) * S * 0.7)])
    }
    v.push(row)
  }
  const at = (i: number, j: number): [number, number] => v[j]?.[i] ?? [i * S, j * S]
  const edges: Array<[[number, number], [number, number]]> = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = at(i, j)
      const b = at(i + 1, j)
      const c = at(i + 1, j + 1)
      const d = at(i, j + 1)
      const f = Math.min(...[a, b, c, d].map(([x, y]) => away(q, x, y, 0.95, 1.35)))
      const split = rand() < 0.55
      const flip = rand() < 0.5
      const tris = split ? (flip ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) : [[a, b, c, d]]
      for (const tri of tris) {
        const s = rand() - 0.5
        if (f <= 0) continue
        g.fillStyle = s > 0 ? rgba(ink.frost, s * 0.14 * f) : rgba("#000000", -s * 0.22 * f)
        g.beginPath()
        tri.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.fill()
      }
      edges.push([a, b], [a, d])
      if (split) edges.push(flip ? [a, c] : [b, d])
    }
  }
  for (const [p, r] of edges) {
    if (rand() < 0.14) continue
    fadedSeam(g, q, p, r, ink.frost, 0.7 + rand() * 0.6, 1.2)
  }

  // A few long cracks that catch the light, like the lake on the cover.
  g.lineCap = "round"
  g.lineJoin = "round"
  for (let k = 0; k < 15; k++) {
    let i = rand() < 0.5 ? (rand() < 0.5 ? 0 : cols) : 1 + Math.floor(rand() * (cols - 1))
    let j = i === 0 || i === cols ? 1 + Math.floor(rand() * (rows - 1)) : rand() < 0.5 ? 0 : rows
    const pts: Array<[number, number]> = [at(i, j)]
    for (let s = 0; s < 9; s++) {
      const ci = Math.sign(cols / 2 - i)
      const cj = Math.sign(rows / 2 - j)
      if (rand() < 0.5) i += ci || 1
      else j += cj || 1
      if (rand() < 0.3) i += rand() < 0.5 ? -1 : 1
      i = Math.max(0, Math.min(cols, i))
      j = Math.max(0, Math.min(rows, j))
      const p = at(i, j)
      if (Math.hypot(p[0] - q.x, p[1] - q.y) < q.r * 1.12) break
      pts.push(p)
    }
    line(g, pts, rgba(ink.accent, 0.045), 18)
    line(g, pts, rgba(ink.accent, 0.09), 8)
    line(g, pts, rgba(ink.accent, 0.08), 3.5)
    line(g, pts, rgba(ink.frost, 0.32), 1.2)
  }

  // Air frozen in the sheet.
  for (let i = 0; i < 14; i++) {
    const [cx, cy] = spotOutside(arena, q, rand, 60, 1.2)
    for (let k = 0; k < 3 + rand() * 4; k++) ring(g, cx + (rand() - 0.5) * 40, cy + (rand() - 0.5) * 40, 1.2 + rand() * 2.5, rgba(ink.frost, 0.05 + rand() * 0.05), 1)
  }

  // The pool: clear ice, a breath brighter, ringed by a jagged frost line.
  const pool = g.createRadialGradient(q.x, q.y - q.r * 0.2, q.r * 0.05, q.x, q.y, q.r)
  pool.addColorStop(0, rgba(ink.accent, 0.085))
  pool.addColorStop(0.8, rgba(ink.accent, 0.045))
  pool.addColorStop(1, rgba(ink.accent, 0))
  g.fillStyle = pool
  g.fillRect(q.x - q.r, q.y - q.r, q.r * 2, q.r * 2)
  for (const k of [0.38, 0.66]) ring(g, q.x, q.y, q.r * k, rgba(ink.frost, 0.03), 1)
  // Sheen on the clear ice: soft diagonal glints, no edges.
  for (const [o, wd] of [[-0.35, 0.22], [0.1, 0.1], [0.4, 0.05]] as const) {
    const sx = q.x + o * q.r
    const sheen = g.createLinearGradient(sx - wd * q.r, 0, sx + wd * q.r, 0)
    sheen.addColorStop(0, rgba(ink.frost, 0))
    sheen.addColorStop(0.5, rgba(ink.frost, 0.025))
    sheen.addColorStop(1, rgba(ink.frost, 0))
    g.save()
    g.beginPath()
    g.arc(q.x, q.y, q.r * 0.96, 0, TAU)
    g.clip()
    g.translate(sx, q.y)
    g.transform(1, 0, -0.6, 1, 0, 0)
    g.translate(-sx, -q.y)
    g.fillStyle = sheen
    g.fillRect(sx - wd * q.r, q.y - q.r, wd * q.r * 2, q.r * 2)
    g.restore()
  }
  const rim: Array<[number, number]> = []
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * TAU
    const r = q.r * (1.0 + rand() * 0.05)
    rim.push([q.x + Math.cos(a) * r, q.y + Math.sin(a) * r])
  }
  line(g, rim.map(([x, y]) => [x + 1, y + 1.5] as const), rgba("#000000", 0.35), 3)
  line(g, rim, rgba(ink.accent, 0.065), 11)
  line(g, rim, rgba(ink.frost, 0.23), 1.4)
  for (let i = 0; i < 70; i++) {
    const a = rand() * TAU
    const r0 = q.r * (1.02 + rand() * 0.04)
    const r1 = r0 + 8 + rand() * 30
    line(g, [[q.x + Math.cos(a) * r0, q.y + Math.sin(a) * r0], [q.x + Math.cos(a + (rand() - 0.5) * 0.04) * r1, q.y + Math.sin(a) * r1]], rgba(ink.frost, 0.06 + rand() * 0.07), 1)
  }

  // Snow drifted against the rim, thickest in the corners.
  for (let i = 0; i < 70; i++) {
    const side = Math.floor(rand() * 4)
    const t = rand()
    const d = rand() * 46
    const x = side === 0 ? d : side === 1 ? w - d : t * w
    const y = side === 2 ? d : side === 3 ? h - d : t * h
    glow(g, x, y, 30 + rand() * 70, ink.frost, 0.035 + rand() * 0.035)
  }
  for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]] as const) {
    glow(g, cx, cy, 280, ink.frost, 0.12)
    for (let i = 0; i < 9; i++) {
      let x = cx
      let y = cy
      const base = Math.atan2(h / 2 - cy, w / 2 - cx) + (rand() - 0.5) * 1.4
      const pts: Array<[number, number]> = [[x, y]]
      for (let s = 0; s < 6; s++) {
        const a = base + (rand() - 0.5) * 0.9
        const len = 18 + rand() * 30
        x += Math.cos(a) * len
        y += Math.sin(a) * len
        pts.push([x, y])
      }
      line(g, pts, rgba(ink.frost, 0.12), 1)
    }
  }
}

// ── Side Quests: a trail map ──────────────────────────────────────────────────

/** A smooth, deterministic height field on a coarse lattice, in 0..1. */
const heightField = (w: number, h: number, rand: Rand) => {
  const layers = [[6, 0.6], [13, 0.3], [27, 0.1]].map(([n, amp]) => {
    const nx = n ?? 6
    const ny = Math.max(2, Math.round((nx * h) / w))
    const grid = Array.from({ length: (nx + 2) * (ny + 2) }, () => rand())
    return { nx, ny, amp: amp ?? 0, grid }
  })
  return (x: number, y: number): number => {
    let v = 0
    for (const { nx, ny, amp, grid } of layers) {
      const fx = (x / w) * nx
      const fy = (y / h) * ny
      const i = Math.floor(fx)
      const j = Math.floor(fy)
      const sx = smooth(0, 1, fx - i)
      const sy = smooth(0, 1, fy - j)
      const p = (a: number, b: number) => grid[b * (nx + 2) + a] ?? 0
      v += amp * ((p(i, j) * (1 - sx) + p(i + 1, j) * sx) * (1 - sy) + (p(i, j + 1) * (1 - sx) + p(i + 1, j + 1) * sx) * sy)
    }
    return v
  }
}

/** Isolines of the hills, a dotted trail linking one waypoint per side project, and a clearing in the middle. */
const trails: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  const raw = heightField(w, h, rand)
  // The clearing: the land flattens out toward the middle, so no line crosses it.
  const height = (x: number, y: number) => 0.5 + (raw(x, y) - 0.5) * away(q, x, y, 0.9, 1.7) * 1.6
  const step = 20
  const nx = Math.ceil(w / step)
  const ny = Math.ceil(h / step)
  const field: Array<number> = []
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) field.push(height(Math.min(w, i * step), Math.min(h, j * step)))
  const f = (i: number, j: number) => field[j * (nx + 1) + i] ?? 0.5
  const levels = 14
  for (let l = 1; l < levels; l++) {
    const iso = l / levels
    if (Math.abs(iso - 0.5) < 0.03) continue
    const major = l % 4 === 0
    g.strokeStyle = rgba(ink.accent, major ? 0.085 : 0.05)
    g.lineWidth = major ? 1.6 : 1
    g.beginPath()
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const corners = [f(i, j), f(i + 1, j), f(i + 1, j + 1), f(i, j + 1)]
        const xy = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as const
        const cross: Array<[number, number]> = []
        for (let e = 0; e < 4; e++) {
          const a = corners[e] ?? 0
          const b = corners[(e + 1) % 4] ?? 0
          if ((a < iso) === (b < iso)) continue
          const t = (iso - a) / (b - a)
          const [ax, ay] = xy[e] ?? [0, 0]
          const [bx, by] = xy[(e + 1) % 4] ?? [0, 0]
          cross.push([(ax + (bx - ax) * t) * step, (ay + (by - ay) * t) * step])
        }
        for (let k = 0; k + 1 < cross.length; k += 2) {
          const [p, r] = [cross[k], cross[k + 1]]
          if (!p || !r) continue
          g.moveTo(p[0], p[1])
          g.lineTo(r[0], r[1])
        }
      }
    }
    g.stroke()
  }

  // Tufts of grass.
  g.strokeStyle = rgba(ink.accent, 0.06)
  g.lineWidth = 1
  g.beginPath()
  for (let i = 0; i < 380; i++) {
    const [x, y] = spotOutside(arena, q, rand, 20, 1.15)
    for (const d of [-4, 0, 4]) {
      g.moveTo(x, y)
      g.lineTo(x + d, y - 5 - rand() * 4)
    }
  }
  g.stroke()

  // The quest trail: a dotted loop around the clearing, one waypoint per side project.
  const n = 7
  const spots: Array<[number, number]> = []
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / n) * TAU + (rand() - 0.5) * 0.25
    spots.push([q.x + Math.cos(a) * w * (0.34 + rand() * 0.06), q.y + Math.sin(a) * h * (0.35 + rand() * 0.05)])
  }
  g.setLineDash([1, 11])
  g.lineCap = "round"
  for (const [width, a] of [[5, 0.06], [2.6, 0.2]] as const) {
    g.strokeStyle = rgba(width > 3 ? "#000000" : ink.accent, width > 3 ? 0.3 : a)
    g.lineWidth = width
    g.beginPath()
    spots.forEach(([x, y], k) => {
      const [px, py] = spots[(k + n - 1) % n] ?? [x, y]
      if (k === 0) g.moveTo(px, py)
      // Bend each leg outward, so the trail wanders around the clearing.
      const mx = (px + x) / 2
      const my = (py + y) / 2
      const out = Math.atan2(my - q.y, mx - q.x)
      const bend = 40 + ((k * 37) % 50)
      g.quadraticCurveTo(mx + Math.cos(out) * bend, my + Math.sin(out) * bend, x, y)
    })
    g.stroke()
  }
  g.setLineDash([])
  // Waypoints: a ringed cairn, each with its own simple mark.
  spots.forEach(([x, y], k) => {
    glow(g, x, y, 46, ink.accent, 0.06)
    dot(g, x + 1.5, y + 2, 15, rgba("#000000", 0.35))
    ring(g, x, y, 15, rgba(ink.accent, 0.2), 1.6)
    ring(g, x, y, 22, rgba(ink.accent, 0.06), 1)
    g.fillStyle = rgba(ink.accent, 0.16)
    g.beginPath()
    const sides = [0, 3, 4, 5, 6, 8, 3][k] ?? 0
    if (sides === 0) g.arc(x, y, 5, 0, TAU)
    else for (let s = 0; s <= sides; s++) {
      const a = -Math.PI / 2 + (s / sides) * TAU + (k === 6 ? Math.PI : 0)
      const r = sides === 8 ? (s % 2 ? 3 : 7) : 6.5
      if (s) g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
      else g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
    }
    g.fill()
  })

  // The clearing, sunlit, ringed with pebbles.
  glow(g, q.x, q.y, q.r, ink.accent, 0.05)
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * TAU + (rand() - 0.5) * 0.05
    const r = q.r * (1.04 + (rand() - 0.5) * 0.03)
    const x = q.x + Math.cos(a) * r
    const y = q.y + Math.sin(a) * r
    const s = 4 + rand() * 6
    g.fillStyle = rgba("#000000", 0.18)
    g.beginPath()
    g.ellipse(x + 1, y + 1.6, s, s * 0.7, a, 0, TAU)
    g.fill()
    g.fillStyle = rgba(ink.accent, 0.07 + rand() * 0.06)
    g.beginPath()
    g.ellipse(x, y, s * 0.9, s * 0.62, a, 0, TAU)
    g.fill()
  }
}

// ── Keystone: a vault ─────────────────────────────────────────────────────────

const keyhole = (g: Ctx, x: number, y: number, s: number, style: string) => {
  g.fillStyle = style
  g.beginPath()
  g.arc(x, y - s * 0.35, s * 0.42, 0, TAU)
  g.moveTo(x - s * 0.18, y - s * 0.2)
  g.lineTo(x + s * 0.18, y - s * 0.2)
  g.lineTo(x + s * 0.32, y + s * 0.75)
  g.lineTo(x - s * 0.32, y + s * 0.75)
  g.closePath()
  g.fill()
}

/** Ashlar masonry, a ring of arch stones locked by a keystone, and keyholes set in brass. */
const vault: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  const course = 66
  for (let y = 0, row = 0; y < h; y += course, row++) {
    let x = row % 2 ? -rand() * 80 : -rand() * 30
    while (x < w) {
      const len = 92 + rand() * 90
      const x1 = Math.min(w, x + len)
      const y1 = Math.min(h, y + course)
      const f = awayRect(q, x, y, x1 - x, y1 - y, 0.98, 1.2)
      if (f > 0) {
        const s = rand() - 0.5
        g.fillStyle = s > 0 ? rgba(ink.metal, s * 0.06 * f) : rgba("#000000", -s * 0.24 * f)
        g.fillRect(x + 2, y + 2, x1 - x - 4, y1 - y - 4)
        // Mortar, and a worn lit edge on top of each stone.
        g.strokeStyle = rgba("#000000", 0.42 * f)
        g.lineWidth = 3
        g.strokeRect(x + 1.5, y + 1.5, x1 - x - 3, y1 - y - 3)
        line(g, [[x + 5, y1 - 6], [x + 5, y + 5], [x1 - 6, y + 5]], rgba(ink.accent, 0.06 * f), 1)
        // A chip or a crack here and there.
        if (rand() < 0.18) line(g, [[x + 10 + rand() * (x1 - x - 20), y + 4], [x + 10 + rand() * (x1 - x - 20), y + course * (0.3 + rand() * 0.5)]], rgba("#000000", 0.3 * f), 1)
      }
      x = x1
    }
  }

  // The floor of the vault: one polished slab.
  const slab = g.createRadialGradient(q.x, q.y, q.r * 0.1, q.x, q.y, q.r)
  slab.addColorStop(0, rgba(ink.accent, 0.05))
  slab.addColorStop(1, rgba(ink.accent, 0.015))
  g.fillStyle = slab
  g.beginPath()
  g.arc(q.x, q.y, q.r * 1.0, 0, TAU)
  g.fill()

  // The arch ring: wedge stones between two radii, the keystone at the top.
  const r0 = q.r * 1.0
  const r1 = q.r * 1.16
  const n = 27
  for (let i = 0; i < n; i++) {
    const key = i === 0
    const mid = -Math.PI / 2 + (i / n) * TAU
    const half = (TAU / n) * (key ? 0.62 : 0.44)
    const a0 = mid - half
    const a1 = mid + half
    const ro = key ? r1 + 10 : r1
    g.beginPath()
    g.arc(q.x, q.y, ro, a0, a1)
    g.arc(q.x, q.y, r0, a1, a0, true)
    g.closePath()
    g.fillStyle = rgba("#000000", 0.3)
    g.fill()
    g.fillStyle = key ? rgba(ink.accent, 0.12) : rgba(ink.metal, i % 2 ? 0.05 : 0.075)
    g.fill()
    g.strokeStyle = rgba(ink.accent, key ? 0.2 : 0.06)
    g.lineWidth = 1
    g.stroke()
    if (key) keyhole(g, q.x, q.y - (r0 + ro) / 2, 14, rgba("#000000", 0.45))
  }

  // Keyholes in brass escutcheons, out by the corners.
  for (const [fx, fy] of [[0.1, 0.16], [0.9, 0.16], [0.1, 0.84], [0.9, 0.84]] as const) {
    const x = w * fx
    const y = h * fy
    dot(g, x + 1.5, y + 2.5, 26, rgba("#000000", 0.35))
    dot(g, x, y, 24, rgba(ink.hot, 0.07))
    ring(g, x, y, 24, rgba(ink.hot, 0.16), 1.5)
    for (let k = 0; k < 4; k++) dot(g, x + Math.cos(k * Math.PI / 2 + Math.PI / 4) * 18, y + Math.sin(k * Math.PI / 2 + Math.PI / 4) * 18, 1.8, rgba(ink.hot, 0.22))
    keyhole(g, x, y, 15, rgba("#000000", 0.5))
  }
}

// ── Foundry: a furnace floor ──────────────────────────────────────────────────

/** Cast-iron tread plate, the arched grates of two furnaces, covered ember channels and a casting flange. */
const furnace: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  // Heat soaking in from the furnaces on the short sides, with temper colors.
  for (const x of [0, w]) {
    const heat = g.createLinearGradient(x, 0, Math.abs(x - w * 0.42), 0)
    heat.addColorStop(0, rgba(ink.accent, 0.23))
    heat.addColorStop(0.45, rgba(ink.hot, 0.06))
    heat.addColorStop(0.7, rgba("#5a8cff", 0.015))
    heat.addColorStop(1, rgba("#5a8cff", 0))
    g.fillStyle = heat
    g.fillRect(0, 0, w, h)
  }

  // Cast panels, joined by heavy welds.
  const PW = 300
  const PH = 240
  for (let y = 0; y < h; y += PH) {
    for (let x = 0; x < w; x += PW) {
      const f = awayRect(q, x, y, PW, PH)
      const s = rand() - 0.5
      g.fillStyle = s > 0 ? rgba(ink.metal, s * 0.04 * f) : rgba("#000000", -s * 0.2 * f)
      g.fillRect(x, y, PW, PH)
      fadedSeam(g, q, [x, y + PH], [x, y], ink.hot, 1.2, 3)
      fadedSeam(g, q, [x, y], [x + PW, y], ink.hot, 1.2, 3)
    }
  }
  // Tread plate: raised diamonds, alternating, out of the casting floor.
  const T = 26
  for (const [lit, dx, dy] of [[false, 1, 1.4], [true, 0, 0]] as const) {
    for (const turn of [0, 1]) {
      g.strokeStyle = lit ? rgba(ink.metal, 0.07) : rgba("#000000", 0.3)
      g.lineWidth = 2.6
      g.lineCap = "round"
      g.beginPath()
      for (let y = T / 2, r = 0; y < h; y += T, r++) {
        for (let x = T / 2, c = 0; x < w; x += T, c++) {
          if ((r + c) % 2 !== turn) continue
          if (Math.hypot(x - q.x, y - q.y) < q.r * 1.12) continue
          const d = turn ? 4.5 : -4.5
          g.moveTo(x - 4.5 + dx, y - d + dy)
          g.lineTo(x + 4.5 + dx, y + d + dy)
        }
      }
      g.stroke()
    }
  }

  // The furnaces' arched grates, open toward the floor.
  for (const [x, dir] of [[0, 1], [w, -1]] as const) {
    const y = h / 2
    glow(g, x, y, 300, ink.hot, 0.1)
    glow(g, x, y, 150, ink.accent, 0.12)
    for (const r of [110, 170, 230]) {
      g.beginPath()
      g.arc(x, y, r, -Math.PI / 2, Math.PI / 2, dir < 0)
      g.strokeStyle = rgba("#000000", 0.5)
      g.lineWidth = 9
      g.stroke()
      g.strokeStyle = rgba(ink.metal, 0.1)
      g.lineWidth = 1.4
      g.stroke()
    }
    for (let k = 1; k < 12; k++) {
      const a = -Math.PI / 2 + (k / 12) * Math.PI
      for (const [ra, rb] of [[120, 160], [180, 220]] as const) {
        const p0: [number, number] = [x + dir * Math.cos(a) * ra, y + Math.sin(a) * ra]
        const p1: [number, number] = [x + dir * Math.cos(a) * rb, y + Math.sin(a) * rb]
        line(g, [p0, p1], rgba("#000000", 0.45), 7)
        line(g, [p0, p1], rgba(ink.hot, ra < 150 ? 0.2 : 0.12), 2)
      }
    }
  }

  // Covered channels along the long sides, embers glowing under the grating.
  for (const y of [64, h - 64]) {
    const x0 = 250
    const x1 = w - 250
    g.fillStyle = rgba("#000000", 0.42)
    g.fillRect(x0, y - 12, x1 - x0, 24)
    const ember = g.createLinearGradient(0, y - 8, 0, y + 8)
    ember.addColorStop(0, rgba(ink.hot, 0))
    ember.addColorStop(0.5, rgba(ink.accent, 0.13))
    ember.addColorStop(1, rgba(ink.hot, 0))
    g.fillStyle = ember
    g.fillRect(x0 + 3, y - 8, x1 - x0 - 6, 16)
    g.strokeStyle = rgba(ink.metal, 0.09)
    g.lineWidth = 2.5
    g.beginPath()
    for (let x = x0 + 8; x < x1; x += 16) {
      g.moveTo(x, y - 12)
      g.lineTo(x, y + 12)
    }
    g.stroke()
    g.strokeStyle = rgba(ink.metal, 0.08)
    g.lineWidth = 1.5
    g.strokeRect(x0, y - 12, x1 - x0, 24)
  }

  // Cooling spatter.
  for (let i = 0; i < 160; i++) {
    const side = rand() < 0.5 ? 0 : w
    const a = (rand() - 0.5) * Math.PI
    const r = 60 + rand() * 360
    const x = side + (side ? -1 : 1) * Math.cos(a) * r
    const y = h / 2 + Math.sin(a) * r * 1.3
    if (Math.hypot(x - q.x, y - q.y) < q.r * 1.15) continue
    dot(g, x, y, 0.8 + rand() * 1.6, rgba(rand() < 0.3 ? ink.hot : ink.accent, 0.1 + rand() * 0.16))
  }

  // The casting flange: a bolted iron ring around a smooth pour plate.
  const plate = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.r)
  plate.addColorStop(0, rgba(ink.accent, 0.07))
  plate.addColorStop(0.7, rgba(ink.hot, 0.025))
  plate.addColorStop(1, rgba("#000000", 0.06))
  g.fillStyle = plate
  g.beginPath()
  g.arc(q.x, q.y, q.r, 0, TAU)
  g.fill()
  ring(g, q.x + 1, q.y + 2, q.r * 1.07, rgba("#000000", 0.26), q.r * 0.1)
  ring(g, q.x, q.y, q.r * 1.07, rgba(ink.metal, 0.06), q.r * 0.09)
  ring(g, q.x, q.y, q.r * 1.015, rgba(ink.hot, 0.13), 1.5)
  ring(g, q.x, q.y, q.r * 1.125, rgba(ink.metal, 0.09), 1)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU
    const x = q.x + Math.cos(a) * q.r * 1.07
    const y = q.y + Math.sin(a) * q.r * 1.07
    dot(g, x + 0.8, y + 1.2, 5, rgba("#000000", 0.55))
    dot(g, x, y, 4, rgba(ink.metal, 0.2))
  }
}

// ── Monorepo: one big directory tree ──────────────────────────────────────────

/** Folder-shaped package plates on shelves, joined to a spine by tree branches, and a root ring. */
const tree: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  const left = 70
  const cols = Math.max(2, Math.round((w - left - 30) / 250))
  const rows = Math.max(2, Math.round((h - 60) / 190))
  const cw = (w - left - 30) / cols
  const rh = (h - 60) / rows
  const spine = left - 34
  const nodes: Array<[number, number]> = []
  for (let r = 0; r < rows; r++) {
    const y = 30 + r * rh
    const branch = y + 28
    let lastX = spine
    for (let c = 0; c < cols; c++) {
      const x = left + c * cw
      const fw = cw - 34
      const fh = rh - 46
      const fx = x + 10
      const fy = y + 30
      // Skip the plates the root ring would sit on.
      const nx = Math.max(fx, Math.min(q.x, fx + fw))
      const ny = Math.max(fy - 14, Math.min(q.y, fy + fh))
      if (Math.hypot(nx - q.x, ny - q.y) < q.r * 1.14) continue
      if (rand() < 0.12) continue
      // The folder: a plate with a tab on its top-left.
      const tab = Math.min(80, fw * 0.36)
      const shape = (dx: number, dy: number) => {
        g.beginPath()
        g.moveTo(fx + dx, fy + fh + dy)
        g.lineTo(fx + dx, fy - 12 + dy)
        g.lineTo(fx + tab - 10 + dx, fy - 12 + dy)
        g.lineTo(fx + tab + dx, fy + dy)
        g.lineTo(fx + fw + dx, fy + dy)
        g.lineTo(fx + fw + dx, fy + fh + dy)
        g.closePath()
      }
      shape(1, 1.5)
      g.strokeStyle = rgba("#000000", 0.45)
      g.lineWidth = 3
      g.stroke()
      shape(0, 0)
      const s = rand()
      g.fillStyle = rgba(ink.accent, 0.018 + s * 0.03)
      g.fill()
      g.strokeStyle = rgba(ink.accent, 0.08)
      g.lineWidth = 1
      g.stroke()
      // Nested packages: a few smaller plates inside some folders.
      if (rand() < 0.55) {
        const k = 2 + Math.floor(rand() * 3)
        const iw = (fw - 24 - (k - 1) * 8) / k
        for (let i = 0; i < k; i++) {
          g.fillStyle = rgba("#000000", 0.16)
          g.fillRect(fx + 12 + i * (iw + 8), fy + fh - 34, iw, 22)
          g.strokeStyle = rgba(ink.accent, 0.05)
          g.strokeRect(fx + 12 + i * (iw + 8), fy + fh - 34, iw, 22)
        }
      }
      nodes.push([fx, branch])
      lastX = fx
    }
    // The branch from the spine to the last folder of this shelf: ├── and └── for the last.
    if (lastX > spine) {
      seam(g, [[spine, branch], [lastX, branch]], ink.accent, 1, 2)
      line(g, [[spine, branch], [lastX, branch]], rgba(ink.accent, 0.09), 1.4)
    }
    if (r === rows - 1) line(g, [[spine, 20], [spine, branch]], rgba(ink.accent, 0.12), 2)
  }
  for (const [x, y] of nodes) {
    g.fillStyle = rgba("#000000", 0.4)
    g.fillRect(x - 5, y - 4, 10, 10)
    g.fillStyle = rgba(ink.accent, 0.18)
    g.fillRect(x - 4, y - 4, 8, 8)
  }

  // The root: a double ring with its first branches, smooth inside.
  glow(g, q.x, q.y, q.r, ink.accent, 0.045)
  ring(g, q.x + 1, q.y + 1.5, q.r * 1.03, rgba("#000000", 0.4), 6)
  ring(g, q.x, q.y, q.r * 1.03, rgba(ink.accent, 0.12), 1.5)
  ring(g, q.x, q.y, q.r * 1.09, rgba(ink.accent, 0.06), 1)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8
    const x = q.x + Math.cos(a) * q.r * 1.03
    const y = q.y + Math.sin(a) * q.r * 1.03
    line(g, [[x, y], [q.x + Math.cos(a) * q.r * 1.16, q.y + Math.sin(a) * q.r * 1.16]], rgba(ink.accent, 0.1), 1.5)
    g.fillStyle = rgba(ink.accent, 0.2)
    g.fillRect(x - 4, y - 4, 8, 8)
  }
}

// ── Microservices: a service mesh ─────────────────────────────────────────────

const hexPath = (g: Ctx, x: number, y: number, r: number, turn = 0) => {
  g.beginPath()
  for (let k = 0; k <= 6; k++) {
    const a = turn + (k / 6) * TAU
    if (k) g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
    else g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
  }
  g.closePath()
}

/** A honeycomb of cells, service pods with their sidecars, mesh links between them and a hexagonal gateway. */
const mesh: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  const s = 44
  const dx = s * 1.5
  const dy = s * Math.sqrt(3)
  const cells: Array<[number, number]> = []
  for (let i = 0, x = 0; x < w + s; i++, x += dx) {
    for (let y = i % 2 ? dy / 2 : 0; y < h + s; y += dy) cells.push([x, y])
  }
  // The comb: shared edges, drawn once per cell (three of six sides).
  for (const [lit, ox, oy] of [[false, 0.8, 1.2], [true, 0, 0]] as const) {
    g.strokeStyle = lit ? rgba(ink.accent, 0.045) : rgba("#000000", 0.32)
    g.lineWidth = lit ? 1 : 2
    g.beginPath()
    for (const [x, y] of cells) {
      if (Math.hypot(x - q.x, y - q.y) < q.r * 1.1) continue
      for (let k = 0; k < 3; k++) {
        const a0 = (k / 6) * TAU
        const a1 = ((k + 1) / 6) * TAU
        g.moveTo(x + Math.cos(a0) * s + ox, y + Math.sin(a0) * s + oy)
        g.lineTo(x + Math.cos(a1) * s + ox, y + Math.sin(a1) * s + oy)
      }
    }
    g.stroke()
  }
  for (const [x, y] of cells) {
    if (rand() < 0.86 || Math.hypot(x - q.x, y - q.y) < q.r * 1.15) continue
    hexPath(g, x, y, s - 3)
    g.fillStyle = rand() < 0.5 ? rgba(ink.accent, 0.025) : rgba("#000000", 0.14)
    g.fill()
  }

  // Pods: a lit cell, a core and a sidecar on one corner.
  const pods = cells.filter(([x, y]) => x > 50 && y > 50 && x < w - 50 && y < h - 50 && Math.hypot(x - q.x, y - q.y) > q.r * 1.3 && rand() < 0.11)
  const links = new Set<string>()
  pods.forEach(([x, y], i) => {
    const near = pods
      .map(([px, py], j) => ({ j, d: Math.hypot(px - x, py - y) }))
      .filter(({ j, d }) => j !== i && d < 460)
      .sort((a, b) => a.d - b.d)
      .slice(0, 2)
    for (const { j } of near) {
      const key = i < j ? `${i}:${j}` : `${j}:${i}`
      if (links.has(key)) continue
      const [px, py] = pods[j] ?? [x, y]
      // Keep the links off the quiet disc: bend each one outward.
      const mx = (x + px) / 2
      const my = (y + py) / 2
      const out = Math.atan2(my - q.y, mx - q.x)
      const cx = mx + Math.cos(out) * 50
      const cy = my + Math.sin(out) * 50
      if (Math.hypot(cx - q.x, cy - q.y) < q.r * 1.3 || Math.hypot(mx - q.x, my - q.y) < q.r * 1.25) continue
      links.add(key)
      g.strokeStyle = rgba(ink.accent, 0.09)
      g.lineWidth = 1.3
      g.setLineDash([10, 6])
      g.beginPath()
      g.moveTo(x, y)
      g.quadraticCurveTo(cx, cy, px, py)
      g.stroke()
      g.setLineDash([])
      // A request in flight.
      const t = 0.3 + rand() * 0.4
      const bx = (1 - t) ** 2 * x + 2 * (1 - t) * t * cx + t * t * px
      const by = (1 - t) ** 2 * y + 2 * (1 - t) * t * cy + t * t * py
      dot(g, bx, by, 2.4, rgba(ink.accent, 0.22))
    }
  })
  for (const [x, y] of pods) {
    glow(g, x, y, 70, ink.accent, 0.05)
    hexPath(g, x + 1, y + 1.5, s - 6)
    g.fillStyle = rgba("#000000", 0.3)
    g.fill()
    hexPath(g, x, y, s - 6)
    g.fillStyle = rgba(ink.accent, 0.045)
    g.fill()
    g.strokeStyle = rgba(ink.accent, 0.15)
    g.lineWidth = 1.4
    g.stroke()
    hexPath(g, x, y, 12, Math.PI / 6)
    g.fillStyle = rgba(ink.accent, 0.1)
    g.fill()
    const a = Math.floor(rand() * 6) * (TAU / 6)
    const sx = x + Math.cos(a) * (s - 6)
    const sy = y + Math.sin(a) * (s - 6)
    dot(g, sx, sy, 6, rgba("#000000", 0.4))
    ring(g, sx, sy, 5, rgba(ink.hot, 0.18), 1.2)
  }

  // The gateway: a hexagonal frame with a port on every corner.
  glow(g, q.x, q.y, q.r * 1.05, ink.accent, 0.04)
  hexPath(g, q.x + 1, q.y + 1.5, q.r * 1.12, Math.PI / 6)
  g.strokeStyle = rgba("#000000", 0.45)
  g.lineWidth = 6
  g.stroke()
  hexPath(g, q.x, q.y, q.r * 1.12, Math.PI / 6)
  g.strokeStyle = rgba(ink.accent, 0.12)
  g.lineWidth = 1.5
  g.stroke()
  hexPath(g, q.x, q.y, q.r * 1.19, Math.PI / 6)
  g.strokeStyle = rgba(ink.accent, 0.05)
  g.lineWidth = 1
  g.stroke()
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + (k / 6) * TAU
    const x = q.x + Math.cos(a) * q.r * 1.12
    const y = q.y + Math.sin(a) * q.r * 1.12
    hexPath(g, x, y, 10)
    g.fillStyle = rgba("#000000", 0.5)
    g.fill()
    g.strokeStyle = rgba(ink.accent, 0.2)
    g.stroke()
  }
}

// ── Legacy: an old terminal ───────────────────────────────────────────────────

const roundRect = (g: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

/** A double-line window, burned into the phosphor, with its drop shadow. */
const tuiWindow = (g: Ctx, x: number, y: number, w: number, h: number, ink: MotifInk, a: number) => {
  g.fillStyle = rgba("#000000", 0.28)
  g.fillRect(x + 12, y + 16, w, h)
  g.fillStyle = rgba(ink.accent, 0.02 * a)
  g.fillRect(x, y, w, h)
  g.strokeStyle = rgba(ink.accent, 0.09 * a)
  g.lineWidth = 1.5
  g.strokeRect(x, y, w, h)
  g.strokeRect(x + 6, y + 6, w - 12, h - 12)
  // A title gap with a close box in it.
  g.fillStyle = rgba("#000000", 0.6)
  g.fillRect(x + 22, y - 2, 46, 12)
  g.fillStyle = rgba(ink.accent, 0.13 * a)
  g.fillRect(x + 30, y - 1, 9, 9)
}

/** A punched card: the clipped corner, and a hole in some of its 12 rows of every column. */
const punchCard = (g: Ctx, x: number, y: number, ink: MotifInk, rand: Rand) => {
  const cw = 300
  const ch = 132
  g.fillStyle = rgba("#000000", 0.25)
  g.beginPath()
  g.moveTo(x + 18, y)
  g.lineTo(x + cw, y)
  g.lineTo(x + cw, y + ch)
  g.lineTo(x, y + ch)
  g.lineTo(x, y + 18)
  g.closePath()
  g.fill()
  g.fillStyle = rgba(ink.accent, 0.035)
  g.fill()
  g.strokeStyle = rgba(ink.accent, 0.1)
  g.lineWidth = 1
  g.stroke()
  g.fillStyle = rgba(ink.accent, 0.12)
  for (let c = 0; c < 40; c++) {
    for (let r = 0; r < 12; r++) {
      if (rand() < 0.86) continue
      g.fillRect(x + 16 + c * 6.8, y + 12 + r * 9.4, 3, 6)
    }
  }
}

/** The whole floor is a CRT: a curved, glowing screen with character cells, burned-in windows and punched cards. */
const terminal: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  const inset = 24
  // The bezel: everything outside the curved glass falls into shadow.
  roundRect(g, inset, inset, w - inset * 2, h - inset * 2, 90)
  g.rect(w, 0, -w, h)
  g.fillStyle = rgba("#000000", 0.55)
  g.fill("evenodd")
  roundRect(g, inset, inset, w - inset * 2, h - inset * 2, 90)
  const glass = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, Math.hypot(w, h) * 0.55)
  glass.addColorStop(0, rgba(ink.accent, 0.09))
  glass.addColorStop(0.55, rgba(ink.accent, 0.03))
  glass.addColorStop(1, rgba("#000000", 0.4))
  g.fillStyle = glass
  g.fill()
  g.strokeStyle = rgba(ink.accent, 0.08)
  g.lineWidth = 2
  g.stroke()

  // Character cells: a dot on every corner of the 80-column grid.
  const cx = (w - inset * 2) / 80
  const cy = cx * 2
  g.fillStyle = rgba(ink.accent, 0.07)
  for (let y = inset + cy; y < h - inset - 10; y += cy) {
    for (let x = inset + cx; x < w - inset - 10; x += cx) {
      if (Math.hypot(x - q.x, y - q.y) < q.r * 1.05) continue
      g.fillRect(x - 0.75, y - 0.75, 1.5, 1.5)
    }
  }

  // The menu bar and the status line, burned in from decades on screen.
  const bar = cy * 1.2
  g.fillStyle = rgba(ink.accent, 0.045)
  g.fillRect(inset + 30, inset + 18, w - inset * 2 - 60, bar)
  g.fillRect(inset + 30, h - inset - 18 - bar, w - inset * 2 - 60, bar)
  g.fillStyle = rgba("#000000", 0.4)
  for (let i = 1; i < 6; i++) g.fillRect(inset + 30 + ((w - inset * 2 - 60) * i) / 6, h - inset - 18 - bar + 6, 3, bar - 12)

  // Windows left on screen, out at the sides.
  const side = Math.max(220, (w - q.r * 2.4) / 2 - 70)
  tuiWindow(g, inset + 56, inset + 90, Math.min(side, 300), h * 0.3, ink, 1)
  tuiWindow(g, w - inset - 56 - Math.min(side, 260), inset + 110, Math.min(side, 260), h * 0.24, ink, 0.8)
  tuiWindow(g, w - inset - 76 - Math.min(side, 280), h - inset - 90 - h * 0.26, Math.min(side, 280), h * 0.26, ink, 0.9)
  // The billing module, still on punched cards.
  for (let i = 0; i < 3; i++) punchCard(g, inset + 70 + i * 16, h - inset - 80 - 132 - i * 14, ink, rand)

  // The prompt: an underline and a block cursor, waiting.
  const py = h - inset - 18 - bar * 2.4
  g.fillStyle = rgba(ink.accent, 0.06)
  g.fillRect(w * 0.5 - 120, py + cy * 0.5, 240, 2)
  g.fillStyle = rgba(ink.accent, 0.2)
  g.fillRect(w * 0.5 + 126, py - cy * 0.35, cx * 0.9, cy * 0.9)

  // The middle: a dialog box framed in double lines, empty and calm.
  const half = q.r * 1.08
  g.strokeStyle = rgba(ink.accent, 0.08)
  g.lineWidth = 1.5
  g.strokeRect(q.x - half * 1.25, q.y - half, half * 2.5, half * 2)
  g.strokeRect(q.x - half * 1.25 + 7, q.y - half + 7, half * 2.5 - 14, half * 2 - 14)
}

// ── Production: the data center ───────────────────────────────────────────────

/** A raised floor of tiles, perforated ones in the cold aisles, cable cutouts and a round air diffuser. */
const datacenter: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  const T = 100
  const cols = Math.ceil(w / T)
  const rows = Math.ceil(h / T)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * T
      const y = r * T
      const f = awayRect(q, x, y, T, T, 1.0, 1.2)
      const s = rand() - 0.5
      g.fillStyle = s > 0 ? rgba(ink.metal, s * 0.05 * f) : rgba("#000000", -s * 0.18 * f)
      g.fillRect(x, y, T, T)
      fadedSeam(g, q, [x, y + T], [x, y], ink.metal, 1, 2)
      fadedSeam(g, q, [x, y], [x + T, y], ink.metal, 1, 2)
      if (f <= 0) continue
      // Cold aisles: every third row is perforated, the cold air rising through it.
      if (r % 3 === 1) {
        g.fillStyle = rgba(ink.metal, 0.035 * f)
        g.fillRect(x + 8, y + 8, T - 16, T - 16)
        g.fillStyle = rgba("#000000", 0.38 * f)
        g.beginPath()
        for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
          g.moveTo(x + 17 + i * 9.4 + 1.8, y + 17 + j * 9.4)
          g.arc(x + 17 + i * 9.4, y + 17 + j * 9.4, 1.8, 0, TAU)
        }
        g.fill()
      } else if (rand() < 0.07) {
        // A cable cutout with its brush grommet.
        const gx = x + 20 + rand() * (T - 70)
        const gy = y + 20 + rand() * (T - 50)
        roundRect(g, gx, gy, 46, 16, 8)
        g.fillStyle = rgba("#000000", 0.4 * f)
        g.fill()
        g.strokeStyle = rgba(ink.metal, 0.08 * f)
        g.lineWidth = 1
        g.stroke()
      }
    }
  }
  // Status lights from racks just off the floor, red for the incident.
  for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]] as const) glow(g, x, y, 320, ink.accent, 0.08)

  // The diffuser: a round, slotted grille around a plain cover plate.
  glow(g, q.x, q.y, q.r, ink.metal, 0.03)
  ring(g, q.x + 1, q.y + 1.5, q.r * 1.08, rgba("#000000", 0.22), q.r * 0.12)
  ring(g, q.x, q.y, q.r * 1.08, rgba(ink.metal, 0.05), q.r * 0.11)
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * TAU
    const p0: [number, number] = [q.x + Math.cos(a) * q.r * 1.04, q.y + Math.sin(a) * q.r * 1.04]
    const p1: [number, number] = [q.x + Math.cos(a) * q.r * 1.12, q.y + Math.sin(a) * q.r * 1.12]
    line(g, [p0, p1], rgba("#000000", 0.38), 3)
    line(g, [[p0[0] + 1.2, p0[1] + 1.2], [p1[0] + 1.2, p1[1] + 1.2]], rgba(ink.metal, 0.06), 1)
  }
  ring(g, q.x, q.y, q.r * 1.0, rgba(ink.accent, 0.1), 1.2)
  ring(g, q.x, q.y, q.r * 1.15, rgba(ink.metal, 0.08), 1)
}

// ── Endless: the void ─────────────────────────────────────────────────────────

/** Deep space: nebulae, stars, an infinity loop traced around the middle, and an event horizon. */
const voidSpace: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  for (let i = 0; i < 8; i++) {
    const [x, y] = spotOutside(arena, q, rand, 0, 0.9)
    glow(g, x, y, 220 + rand() * 260, i % 2 ? ink.accent : ink.frost, 0.035)
  }
  for (let i = 0; i < 520; i++) {
    const x = rand() * w
    const y = rand() * h
    const f = away(q, x, y, 0.95, 1.3)
    if (f <= 0) continue
    const big = rand() < 0.06
    dot(g, x, y, big ? 1.6 : 0.6 + rand() * 0.6, rgba("#ffffff", (big ? 0.28 : 0.06 + rand() * 0.16) * f))
  }
  // The lemniscate, faded where it would cross the middle.
  const a = w * 0.46
  const pts: Array<[number, number]> = []
  for (let i = 0; i <= 360; i++) {
    const t = (i / 360) * TAU
    const d = 1 + Math.sin(t) ** 2
    pts.push([q.x + (a * Math.cos(t)) / d, q.y + (a * Math.sin(t) * Math.cos(t) * (h / w) * 1.6) / d])
  }
  g.lineCap = "round"
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1]
    const r = pts[i]
    if (!p || !r) continue
    const f = away(q, r[0], r[1], 1.05, 1.5)
    if (f <= 0.01) continue
    line(g, [p, r], rgba(ink.accent, 0.035 * f), 9)
    line(g, [p, r], rgba(ink.accent, (i % 6 < 3 ? 0.13 : 0.05) * f), 1.6)
  }
  // The horizon: a dark well with a thin lit edge and a halo.
  glow(g, q.x, q.y, q.r * 1.35, ink.accent, 0.05)
  dot(g, q.x, q.y, q.r * 1.02, rgba("#000000", 0.22))
  ring(g, q.x, q.y, q.r * 1.02, rgba(ink.accent, 0.13), 1.5)
  ring(g, q.x, q.y, q.r * 1.08, rgba(ink.frost, 0.05), 1)
  for (let i = 0; i < 3; i++) {
    const a0 = rand() * TAU
    g.beginPath()
    g.arc(q.x, q.y, q.r * (1.13 + i * 0.05), a0, a0 + 0.8 + rand())
    g.strokeStyle = rgba(ink.frost, 0.08)
    g.lineWidth = 1
    g.stroke()
  }
}

// ── Bonus offices: carpet tiles ───────────────────────────────────────────────

/** Quarter-turned carpet tiles, the office's floor. */
const carpetTiles = (g: Ctx, arena: Arena, ink: MotifInk, rand: Rand, q: Quiet) => {
  const { width: w, height: h } = arena
  const T = 75
  for (const turn of [0, 1]) {
    g.strokeStyle = rgba(ink.metal, 0.035)
    g.lineWidth = 1.5
    g.beginPath()
    for (let y = 0, r = 0; y < h; y += T, r++) {
      for (let x = 0, c = 0; x < w; x += T, c++) {
        if ((r + c) % 2 !== turn) continue
        for (let k = 1; k < 8; k++) {
          const o = (k / 8) * T
          if (turn) {
            g.moveTo(x + o, y + 4)
            g.lineTo(x + o, y + T - 4)
          } else {
            g.moveTo(x + 4, y + o)
            g.lineTo(x + T - 4, y + o)
          }
        }
      }
    }
    g.stroke()
  }
  g.strokeStyle = rgba("#000000", 0.25)
  g.lineWidth = 1.5
  g.beginPath()
  for (let x = T; x < w; x += T) {
    g.moveTo(x, 0)
    g.lineTo(x, h)
  }
  for (let y = T; y < h; y += T) {
    g.moveTo(0, y)
    g.lineTo(w, y)
  }
  g.stroke()
  // Worn paths and a few stains.
  for (let i = 0; i < 10; i++) {
    const [x, y] = spotOutside(arena, q, rand, 60, 1.2)
    glow(g, x, y, 40 + rand() * 60, "#000000", 0.12)
  }
}

/** The rug in the middle: a braided border around a plain weave. */
const rug = (g: Ctx, ink: MotifInk, q: Quiet) => {
  glow(g, q.x, q.y, q.r * 1.1, ink.accent, 0.05)
  dot(g, q.x, q.y, q.r * 1.06, rgba(ink.accent, 0.025))
  ring(g, q.x + 1, q.y + 2, q.r * 1.06, rgba("#000000", 0.35), 4)
  ring(g, q.x, q.y, q.r * 1.06, rgba(ink.accent, 0.11), 1.5)
  g.setLineDash([6, 6])
  ring(g, q.x, q.y, q.r * 1.03, rgba(ink.hot, 0.1), 3)
  g.setLineDash([])
  ring(g, q.x, q.y, q.r * 1.0, rgba(ink.accent, 0.07), 1)
}

/** Hot desks: taped-out desk spots on the carpet, each with a chair mark. */
const carpet: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  carpetTiles(g, arena, ink, rand, q)
  const n = Math.max(3, Math.floor((w - 120) / 190))
  for (const [y, flip] of [[52, false], [h - 52 - 70, true]] as const) {
    for (let i = 0; i < n; i++) {
      const x = 60 + i * ((w - 120) / n) + 20
      const dw = (w - 120) / n - 40
      g.setLineDash([12, 7])
      g.strokeStyle = rgba(ink.hot, 0.09)
      g.lineWidth = 3
      g.strokeRect(x, y, dw, 70)
      g.setLineDash([])
      ring(g, x + dw / 2, flip ? y - 30 : y + 100, 14, rgba(ink.hot, 0.07), 2)
    }
  }
  rug(g, ink, q)
}

/** Cubicle land: carpet tiles, pools of light from the ceiling panels over each pod. */
const cubicles: Painter = (g, arena, ink, rand, q) => {
  const { width: w, height: h } = arena
  carpetTiles(g, arena, ink, rand, q)
  for (const [fx, fy] of [[0.25, 0.3], [0.75, 0.3], [0.25, 0.7], [0.75, 0.7]] as const) {
    glow(g, w * fx, h * fy, 260, ink.frost, 0.05)
  }
  rug(g, ink, q)
}

// A faint inlay at the origin doubles as a landmark when the edges are off screen.
// Coordinates are relative to the centre, on a 200-unit drafting grid.
function inlay(g: Ctx, q: Quiet, ink: MotifInk, motif: Motif) {
  g.save()
  const scale = q.r / 185
  g.transform(scale, 0, 0, scale, q.x, q.y)
  g.setLineDash([])
  g.lineJoin = "bevel"
  g.lineCap = "butt"
  const mark = rgba(ink.accent, 0.06)
  const cut = (...points: [number, number][]) => line(g, points, mark, 6)
  switch (motif) {
    case "ice":
      for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6
        g.save()
        g.transform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0)
        cut([0, -89], [0, -18], [16, -9])
        cut([-21, -71], [0, -50], [21, -71])
        cut([-12, -42], [0, -30], [12, -42])
        line(g, [[-7, -99], [0, -107], [7, -99]], mark, 2)
        g.restore()
      }
      break
    case "trails":
      ring(g, 0, 0, 67, mark, 2)
      cut([-29, 86], [-19, -6], [29, -86], [19, 6], [-29, 86])
      cut([-19, -6], [19, 6])
      break
    case "vault":
      cut([-62, -69], [62, -69], [41, 55], [0, 81], [-41, 55], [-62, -69])
      keyhole(g, 0, -13, 30, mark)
      break
    case "furnace":
      cut([-81, -30], [-42, -30], [-33, -10], [82, -10], [55, 17], [30, 17], [11, 42], [43, 61], [-50, 61], [-20, 42], [-40, 13], [-81, 3], [-81, -30])
      cut([-8, -31], [-18, -62]); cut([14, -33], [21, -77]); cut([34, -26], [54, -52])
      break
    case "tree":
      cut([-36, -52], [-36, 54])
      cut([42, -52], [42, -13], [-36, 26])
      for (const [x, y] of [[-36, -67], [-36, 69], [42, -67]] as const) ring(g, x, y, 15, mark, 6)
      break
    case "mesh":
      for (const [x, y] of [[0, -42], [-38, 23], [38, 23]] as const) {
        hexPath(g, x, y, 36, Math.PI / 6)
        g.strokeStyle = mark
        g.lineWidth = 5
        g.stroke()
      }
      break
    case "terminal":
      cut([-100, -49], [-47, 0], [-100, 49])
      g.fillStyle = mark
      g.fillRect(-18, 38, 100, 12)
      break
    case "datacenter":
      for (let y = -62; y <= 34; y += 48) {
        g.strokeStyle = mark
        g.lineWidth = 5
        g.strokeRect(-83, y, 166, 31)
        cut([-65, y + 15], [-53, y + 15]); cut([20, y + 15], [65, y + 15])
      }
      break
    default: break
  }
  g.restore()
}

const painters: Record<Motif, Painter> = { ice, trails, vault, furnace, tree, mesh, terminal, datacenter, void: voidSpace, carpet, cubicles }

/** Paints `motif` over a floor already filled with its base color, in arena units. */
export const paintMotif = (g: Ctx, arena: Arena, ink: MotifInk, motif: Motif, rand: Rand, quiet: Quiet): void => {
  g.save()
  painters[motif](g, arena, ink, rand, quiet)
  g.restore()
  inlay(g, quiet, ink, motif)
  g.setLineDash([])
  g.lineCap = "butt"
  g.lineJoin = "miter"
}
