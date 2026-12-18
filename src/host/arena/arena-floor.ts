import type { Arena } from "../../content/arenas.ts"
import { paintMotif, rgba } from "./arena-motifs.ts"
import type { ArenaTheme } from "./arena-theme.ts"

/**
 * Bakes the arena floor once per level into a canvas: the sprint's own
 * motif (see `arena-motifs.ts`) over a shaded base, wall footprints and the
 * rim's contact shadow. Kept low-contrast so bugs, shots and pilots read on
 * top of it, and calm in the middle.
 */

/** Texels per game unit: 1800 units become 2700 px, sharp at 1x. */
export const FLOOR_DENSITY = 1.5

type Ctx = CanvasRenderingContext2D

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
  const core = { x: w / 2, y: h / 2, r: Math.min(w, h) * 0.24 }

  const base = g.createLinearGradient(0, 0, 0, h)
  base.addColorStop(0, mixHex(theme.background, theme.accent, 0.035))
  base.addColorStop(1, mixHex(theme.background, "#000000", 0.25))
  g.fillStyle = base
  g.fillRect(0, 0, w, h)

  paintMotif(g, arena, theme, theme.motif, rand, core)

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
