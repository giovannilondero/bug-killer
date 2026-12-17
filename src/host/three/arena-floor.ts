import type { Arena } from "../../content/arenas.ts"
import type { ArenaTheme } from "./arena-theme.ts"

/**
 * Bakes the arena floor once per level into a canvas: dark beveled deck
 * plates, layered circuit traces, the radial core and themed decals. Kept
 * low-contrast so bugs, shots and pilots read on top of it.
 */

/** Texels per game unit: 1800 units become 2700 px, sharp at 1x. */
export const FLOOR_DENSITY = 1.5

type Ctx = CanvasRenderingContext2D

const rgba = (hex: string, a: number): string => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

/** Mixes two hex colors; t=0 is `a`. */
export const mixHex = (a: string, b: string, t: number): string => {
  const x = parseInt(a.slice(1), 16)
  const y = parseInt(b.slice(1), 16)
  const c = (s: number) => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t)
  return `#${((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1)}`
}

/** A small deterministic generator, so a level always bakes the same floor. */
export const rng = (seed: number) => {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

export const seedOf = (text: string): number => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const PLATE = 300

const plates = (g: Ctx, arena: Arena, theme: ArenaTheme, rand: () => number) => {
  const { width: w, height: h } = arena
  const cols = Math.max(1, Math.round(w / PLATE))
  const rows = Math.max(1, Math.round(h / PLATE))
  const pw = w / cols
  const ph = h / rows
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * pw
      const y = r * ph
      // Each plate a hair lighter or darker: a handmade, assembled deck.
      const shade = (rand() - 0.5) * 0.05
      g.fillStyle = shade > 0 ? rgba("#9fd8ff", shade * 0.7) : rgba("#000000", -shade * 2)
      g.fillRect(x + 3, y + 3, pw - 6, ph - 6)
      // Beveled seam: dark groove, lit lip on the top-left.
      g.lineWidth = 3
      g.strokeStyle = rgba("#000000", 0.55)
      g.strokeRect(x + 1.5, y + 1.5, pw - 3, ph - 3)
      g.lineWidth = 1
      g.strokeStyle = rgba(theme.accent, 0.07)
      g.beginPath()
      g.moveTo(x + 4, y + ph - 4)
      g.lineTo(x + 4, y + 4)
      g.lineTo(x + pw - 4, y + 4)
      g.stroke()
      // Rivets in the corners.
      for (const [rx, ry] of [[10, 10], [pw - 10, 10], [10, ph - 10], [pw - 10, ph - 10]] as const) {
        g.fillStyle = rgba("#000000", 0.6)
        g.beginPath()
        g.arc(x + rx + 0.6, y + ry + 0.8, 2.6, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = rgba(theme.metal, 0.22)
        g.beginPath()
        g.arc(x + rx, y + ry, 2, 0, Math.PI * 2)
        g.fill()
      }
      // Some plates carry an inset service hatch or a vent grille.
      const pick = rand()
      if (pick < 0.22) {
        const iw = pw * (0.3 + rand() * 0.25)
        const ih = ph * (0.18 + rand() * 0.2)
        const ix = x + 24 + rand() * (pw - iw - 48)
        const iy = y + 24 + rand() * (ph - ih - 48)
        g.fillStyle = rgba("#000000", 0.18)
        g.fillRect(ix, iy, iw, ih)
        g.strokeStyle = rgba("#000000", 0.45)
        g.lineWidth = 2
        g.strokeRect(ix, iy, iw, ih)
        g.strokeStyle = rgba(theme.accent, 0.06)
        g.lineWidth = 1
        g.strokeRect(ix + 3, iy + 3, iw - 6, ih - 6)
      } else if (pick < 0.36) {
        const vx = x + 30 + rand() * (pw - 130)
        const vy = y + 30 + rand() * (ph - 80)
        for (let i = 0; i < 7; i++) {
          g.fillStyle = rgba("#000000", 0.32)
          g.fillRect(vx + i * 14, vy, 7, 38)
          g.fillStyle = rgba(theme.accent, 0.04)
          g.fillRect(vx + i * 14 + 7, vy, 1.5, 38)
        }
      }
    }
  }
}

const fineGrid = (g: Ctx, arena: Arena, theme: ArenaTheme) => {
  g.lineWidth = 1
  g.strokeStyle = rgba(theme.grid, 0.55)
  g.beginPath()
  for (let x = 50; x < arena.width; x += 50) {
    g.moveTo(x, 0)
    g.lineTo(x, arena.height)
  }
  for (let y = 50; y < arena.height; y += 50) {
    g.moveTo(0, y)
    g.lineTo(arena.width, y)
  }
  g.stroke()
}

/** Octilinear circuit traces wandering in from the rim, avoiding the core. */
const traces = (g: Ctx, arena: Arena, theme: ArenaTheme, rand: () => number, core: { x: number; y: number; r: number }) => {
  const { width: w, height: h } = arena
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const
  const runs = Math.round((w * h) / 52000)
  for (let layer = 0; layer < 2; layer++) {
    const deep = layer === 0
    for (let i = 0; i < runs; i++) {
      // Start on an edge, head inward.
      const side = Math.floor(rand() * 4)
      let x = side === 0 ? 0 : side === 1 ? w : rand() * w
      let y = side === 2 ? 0 : side === 3 ? h : rand() * h
      if (side < 2) y = 40 + rand() * (h - 80)
      else x = 40 + rand() * (w - 80)
      let d = side === 0 ? 0 : side === 1 ? 4 : side === 2 ? 2 : 6
      const pts: Array<[number, number]> = [[x, y]]
      const segs = 2 + Math.floor(rand() * 4)
      for (let s = 0; s < segs; s++) {
        const len = 40 + rand() * (deep ? 220 : 150)
        const [dx, dy] = dirs[d] ?? [1, 0]
        const n = Math.hypot(dx, dy)
        const nx = x + (dx / n) * len
        const ny = y + (dy / n) * len
        if (nx < 12 || ny < 12 || nx > w - 12 || ny > h - 12) break
        if (Math.hypot(nx - core.x, ny - core.y) < core.r + 30) break
        x = nx
        y = ny
        pts.push([x, y])
        d = (d + (rand() < 0.5 ? 1 : 7)) % 8
      }
      if (pts.length < 2) continue
      const width = deep ? 5 : 2
      // A dark channel under each trace gives it a little depth.
      g.lineCap = "round"
      g.lineJoin = "round"
      g.strokeStyle = rgba("#000000", deep ? 0.35 : 0.3)
      g.lineWidth = width + 3
      g.beginPath()
      pts.forEach(([px, py], k) => (k ? g.lineTo(px + 1, py + 1.5) : g.moveTo(px + 1, py + 1.5)))
      g.stroke()
      g.strokeStyle = deep ? rgba(theme.grid, 0.95) : rgba(theme.accent, 0.13)
      g.lineWidth = width
      g.beginPath()
      pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py)))
      g.stroke()
      // The node at the end: a hollow pad.
      const [ex, ey] = pts[pts.length - 1] ?? [x, y]
      g.fillStyle = theme.background
      g.strokeStyle = rgba(theme.accent, deep ? 0.12 : 0.24)
      g.lineWidth = 2
      g.beginPath()
      g.arc(ex, ey, deep ? 7 : 4.5, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      if (!deep && rand() < 0.4) {
        g.beginPath()
        g.arc(ex + 16, ey + 2, 3.5, 0, Math.PI * 2)
        g.stroke()
      }
    }
  }
}

/** The core: concentric rings, ticks and a crosshair, like a reactor hatch. */
const coreDisc = (g: Ctx, theme: ArenaTheme, core: { x: number; y: number; r: number }) => {
  const { x, y, r } = core
  const halo = g.createRadialGradient(x, y, r * 0.1, x, y, r * 1.25)
  halo.addColorStop(0, rgba(theme.accent, 0.08))
  halo.addColorStop(0.75, rgba(theme.accent, 0.035))
  halo.addColorStop(1, rgba(theme.accent, 0))
  g.fillStyle = halo
  g.fillRect(x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.6)
  // A recessed well: dark ring with a lit inner bevel.
  g.lineWidth = 18
  g.strokeStyle = rgba("#000000", 0.38)
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.stroke()
  g.lineWidth = 2
  g.strokeStyle = rgba(theme.accent, 0.28)
  g.beginPath()
  g.arc(x, y, r - 10, 0, Math.PI * 2)
  g.stroke()
  g.strokeStyle = rgba(theme.metal, 0.12)
  g.beginPath()
  g.arc(x, y, r + 10, 0, Math.PI * 2)
  g.stroke()
  // Ticks, every tenth one long.
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2
    const long = i % 10 === 0
    const r0 = r - 22
    const r1 = r - (long ? 46 : 30)
    g.strokeStyle = rgba(theme.accent, long ? 0.3 : 0.14)
    g.lineWidth = long ? 3 : 1.5
    g.beginPath()
    g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0)
    g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1)
    g.stroke()
  }
  for (const [k, a] of [[0.68, 0.18], [0.44, 0.14], [0.2, 0.22]] as const) {
    g.lineWidth = 1.5
    g.strokeStyle = rgba(theme.accent, a)
    g.beginPath()
    g.arc(x, y, r * k, 0, Math.PI * 2)
    g.stroke()
  }
  // Crosshair, broken at the middle ring.
  g.strokeStyle = rgba(theme.accent, 0.16)
  g.lineWidth = 1.5
  g.beginPath()
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    g.moveTo(x + dx * r * 0.24, y + dy * r * 0.24)
    g.lineTo(x + dx * r * 0.62, y + dy * r * 0.62)
  }
  g.stroke()
  g.fillStyle = rgba(theme.accent, 0.4)
  g.beginPath()
  g.arc(x, y, 5, 0, Math.PI * 2)
  g.fill()
  // Four bracket clamps on the outer ring.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2
    g.save()
    g.translate(x + Math.cos(a) * r, y + Math.sin(a) * r)
    g.rotate(a)
    g.fillStyle = rgba("#000000", 0.5)
    g.fillRect(-14, -26, 28, 52)
    g.fillStyle = rgba(theme.metal, 0.16)
    g.fillRect(-10, -22, 20, 44)
    g.fillStyle = rgba(theme.hot, 0.35)
    g.fillRect(-10, -4, 20, 8)
    g.restore()
  }
}

const chevrons = (g: Ctx, x: number, y: number, count: number, color: string, flip: boolean) => {
  g.save()
  g.translate(x, y)
  if (flip) g.scale(-1, 1)
  g.fillStyle = rgba("#000000", 0.45)
  g.fillRect(-10, -18, count * 26 + 14, 36)
  for (let i = 0; i < count; i++) {
    g.fillStyle = rgba(color, 0.22 + (i / count) * 0.18)
    g.beginPath()
    g.moveTo(i * 26, -12)
    g.lineTo(i * 26 + 12, -12)
    g.lineTo(i * 26 + 24, 0)
    g.lineTo(i * 26 + 12, 12)
    g.lineTo(i * 26, 12)
    g.lineTo(i * 26 + 12, 0)
    g.closePath()
    g.fill()
  }
  g.restore()
}

/** Frost creeping in from the corners, with hairline cracks. */
const frost = (g: Ctx, arena: Arena, theme: ArenaTheme, rand: () => number) => {
  for (const [cx, cy] of [[0, 0], [arena.width, 0], [0, arena.height], [arena.width, arena.height]] as const) {
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, 260)
    grad.addColorStop(0, rgba(theme.frost, 0.13))
    grad.addColorStop(1, rgba(theme.frost, 0))
    g.fillStyle = grad
    g.fillRect(cx - 260, cy - 260, 520, 520)
    g.strokeStyle = rgba(theme.frost, 0.12)
    g.lineWidth = 1
    for (let i = 0; i < 9; i++) {
      let x = cx
      let y = cy
      const base = Math.atan2(arena.height / 2 - cy, arena.width / 2 - cx) + (rand() - 0.5) * 1.4
      g.beginPath()
      g.moveTo(x, y)
      for (let s = 0; s < 6; s++) {
        const a = base + (rand() - 0.5) * 0.9
        const len = 18 + rand() * 30
        x += Math.cos(a) * len
        y += Math.sin(a) * len
        g.lineTo(x, y)
      }
      g.stroke()
    }
  }
}

const scanlines = (g: Ctx, arena: Arena, theme: ArenaTheme) => {
  g.fillStyle = rgba("#000000", 0.22)
  for (let y = 0; y < arena.height; y += 4) g.fillRect(0, y, arena.width, 1.5)
  const glow = g.createRadialGradient(arena.width / 2, arena.height / 2, 0, arena.width / 2, arena.height / 2, arena.width * 0.7)
  glow.addColorStop(0, rgba(theme.accent, 0.05))
  glow.addColorStop(1, rgba("#000000", 0.25))
  g.fillStyle = glow
  g.fillRect(0, 0, arena.width, arena.height)
}

/** Paints the whole floor at FLOOR_DENSITY into `canvas`, resizing it if needed. */
export const paintFloor = (canvas: HTMLCanvasElement, arena: Arena, theme: ArenaTheme, seed: number): void => {
  const pw = Math.round(arena.width * FLOOR_DENSITY)
  const ph = Math.round(arena.height * FLOOR_DENSITY)
  if (canvas.width !== pw) canvas.width = pw
  if (canvas.height !== ph) canvas.height = ph
  const g = canvas.getContext("2d")
  if (!g) return
  const rand = rng(seed)
  g.setTransform(FLOOR_DENSITY, 0, 0, FLOOR_DENSITY, 0, 0)
  const { width: w, height: h } = arena
  const core = { x: w / 2, y: h / 2, r: Math.min(w, h) * 0.3 }

  const base = g.createLinearGradient(0, 0, 0, h)
  base.addColorStop(0, mixHex(theme.background, theme.accent, 0.035))
  base.addColorStop(1, mixHex(theme.background, "#000000", 0.25))
  g.fillStyle = base
  g.fillRect(0, 0, w, h)

  fineGrid(g, arena, theme)
  plates(g, arena, theme, rand)
  traces(g, arena, theme, rand, core)
  coreDisc(g, theme, core)

  // Two hazard runs of chevrons, like the dispatch lanes of a hangar.
  const lane = Math.min(5, Math.max(3, Math.round(w / 400)))
  chevrons(g, w * 0.14, h * 0.62, lane, theme.hot, false)
  chevrons(g, w * 0.86, h * 0.38, lane, theme.hot, true)

  // Wall footprints: a soft contact shadow and a scuffed trim.
  for (const wall of arena.walls ?? []) {
    g.save()
    g.shadowColor = "rgba(0,0,0,0.85)"
    g.shadowBlur = 26 * FLOOR_DENSITY
    g.shadowOffsetX = 8 * FLOOR_DENSITY
    g.shadowOffsetY = 10 * FLOOR_DENSITY
    g.fillStyle = "rgba(0,0,0,0.6)"
    g.fillRect(wall.x, wall.y, wall.width, wall.height)
    g.restore()
    g.strokeStyle = rgba(theme.hot, 0.18)
    g.setLineDash([10, 8])
    g.lineWidth = 2
    g.strokeRect(wall.x - 12, wall.y - 12, wall.width + 24, wall.height + 24)
    g.setLineDash([])
  }

  if (theme.frosty) frost(g, arena, theme, rand)
  if (theme.crt) scanlines(g, arena, theme)

  // The rim's contact shadow: an inner vignette along every edge.
  const edge = 70
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
    [0, 0, 0, edge, 0, 0, w, edge],
    [0, h, 0, h - edge, 0, h - edge, w, edge],
    [0, 0, edge, 0, 0, 0, edge, h],
    [w, 0, w - edge, 0, w - edge, 0, edge, h]
  ] as const) {
    const grad = g.createLinearGradient(x0, y0, x1, y1)
    grad.addColorStop(0, "rgba(0,0,0,0.6)")
    grad.addColorStop(1, "rgba(0,0,0,0)")
    g.fillStyle = grad
    g.fillRect(rx, ry, rw, rh)
  }
  g.setTransform(1, 0, 0, 1, 0, 0)
}
