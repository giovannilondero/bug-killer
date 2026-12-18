import type { Arena, Wall } from "../content/arenas.ts"
import type { Vec } from "./schema.ts"

/**
 * Walls: what stops a body, a projectile or a blast. Every question the
 * simulation asks about them is answered here, from the arena alone.
 */
const wallsOf = (arena: Arena): ReadonlyArray<Wall> => arena.walls ?? []

// `clamp` and a distance of its own, not math.ts's: math.ts imports this module, so importing back would be a cycle.
const within = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** Whether a circle of `radius` at `p` overlaps `wall`; a point (radius 0) only counts inside it. */
const touches = (wall: Wall, p: Vec, radius: number): boolean => {
  const dx = p.x - within(p.x, wall.x, wall.x + wall.width)
  const dy = p.y - within(p.y, wall.y, wall.y + wall.height)
  return radius > 0 ? dx * dx + dy * dy < radius * radius : p.x > wall.x && p.x < wall.x + wall.width && p.y > wall.y && p.y < wall.y + wall.height
}

/** Whether a circle of `radius` at `p` overlaps any wall of the arena. */
export const inWall = (arena: Arena, p: Vec, radius = 0): boolean => {
  for (const wall of wallsOf(arena)) {
    if (touches(wall, p, radius)) return true
  }
  return false
}

/** The circle at `p` moved the shortest way out of `wall`, until it just touches it. */
const pushOut = (wall: Wall, p: Vec, radius: number): Vec => {
  const cx = within(p.x, wall.x, wall.x + wall.width)
  const cy = within(p.y, wall.y, wall.y + wall.height)
  const dx = p.x - cx
  const dy = p.y - cy
  if (dx !== 0 || dy !== 0) {
    const d = Math.sqrt(dx * dx + dy * dy)
    return { x: cx + (dx / d) * radius, y: cy + (dy / d) * radius }
  }
  // The centre is inside: out through the nearest side.
  const exits = [
    { d: p.x - wall.x, to: { x: wall.x - radius, y: p.y } },
    { d: wall.x + wall.width - p.x, to: { x: wall.x + wall.width + radius, y: p.y } },
    { d: p.y - wall.y, to: { x: p.x, y: wall.y - radius } },
    { d: wall.y + wall.height - p.y, to: { x: p.x, y: wall.y + wall.height + radius } }
  ]
  return exits.reduce((best, exit) => (exit.d < best.d ? exit : best)).to
}

/** A circle of `radius` at `p` moved out of every wall it overlaps; the arena's edges are the caller's. */
export const outOfWalls = (arena: Arena, p: Vec, radius: number): Vec => {
  let at = p
  for (const wall of wallsOf(arena)) {
    if (touches(wall, at, radius)) at = pushOut(wall, at, radius)
  }
  return at
}

/**
 * Where the segment from `a` to `b` first meets `wall` grown by `pad` on
 * every side, as a fraction of the way (0 at `a`, 1 at `b`), or null.
 */
const entry = (wall: Wall, a: Vec, b: Vec, pad: number): number | null => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  // The four sides in a fixed order, unrolled: this runs for every wall on every ray, so no arrays.
  let from = 0
  let to = 1
  let p = -dx
  let q = a.x - (wall.x - pad)
  if (p === 0) {
    if (q <= 0) return null
  } else {
    const t = q / p
    if (p < 0) from = Math.max(from, t)
    else to = Math.min(to, t)
    if (from >= to) return null
  }
  p = dx
  q = wall.x + wall.width + pad - a.x
  if (p === 0) {
    if (q <= 0) return null
  } else {
    const t = q / p
    if (p < 0) from = Math.max(from, t)
    else to = Math.min(to, t)
    if (from >= to) return null
  }
  p = -dy
  q = a.y - (wall.y - pad)
  if (p === 0) {
    if (q <= 0) return null
  } else {
    const t = q / p
    if (p < 0) from = Math.max(from, t)
    else to = Math.min(to, t)
    if (from >= to) return null
  }
  p = dy
  q = wall.y + wall.height + pad - a.y
  if (p === 0) {
    if (q <= 0) return null
  } else {
    const t = q / p
    if (p < 0) from = Math.max(from, t)
    else to = Math.min(to, t)
    if (from >= to) return null
  }
  return from
}

/** How far along the way from `a` to `b` (0 to 1) the first wall stands, or null when the way is clear. */
export const firstWall = (arena: Arena, a: Vec, b: Vec, pad = 0): number | null => {
  let first: number | null = null
  for (const wall of wallsOf(arena)) {
    const t = entry(wall, a, b, pad)
    if (t !== null && (first === null || t < first)) first = t
  }
  return first
}

/** Whether a wall stands between `a` and `b`: nothing passes, not a shot, not a flame, not a blast. */
export const blocked = (arena: Arena, a: Vec, b: Vec, pad = 0): boolean => {
  // Any wall will do: no need to find the first.
  for (const wall of wallsOf(arena)) {
    if (entry(wall, a, b, pad) !== null) return true
  }
  return false
}

// Not math.ts's distance: see `within`.
const span = (a: Vec, b: Vec): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)

/**
 * Where a body of `radius` at `from` should head to reach `to`: straight
 * there when nothing is in the way, otherwise round the corner of a wall
 * that it can walk to and that leaves the shortest way on. Deterministic,
 * and one corner at a time: a body that gets there picks the next.
 */
export const detour = (arena: Arena, from: Vec, to: Vec, radius: number): Vec => {
  const walls = wallsOf(arena)
  // A body sliding along a wall touches it: a hair less than its size keeps that from counting as blocked.
  const pad = Math.max(0, radius - 1)
  if (walls.length === 0 || !blocked(arena, from, to, pad)) return to
  const clearance = radius + 6
  let best: Vec | null = null
  let bestCost = 0
  for (const wall of walls) {
    const left = wall.x - clearance
    const right = wall.x + wall.width + clearance
    const top = wall.y - clearance
    const bottom = wall.y + wall.height + clearance
    // The four corners in the same order as ever: top left, top right, bottom left, bottom right; ties keep the first.
    for (let i = 0; i < 4; i++) {
      const cx = (i & 1) === 0 ? left : right
      const cy = i < 2 ? top : bottom
      const there = Math.sqrt((from.x - cx) ** 2 + (from.y - cy) ** 2)
      if (there < 4) continue
      const corner = { x: cx, y: cy }
      if (inWall(arena, corner, radius) || blocked(arena, from, corner, pad)) continue
      // A corner that still has a wall between it and the goal costs extra: another corner will be needed.
      const on = span(corner, to)
      const cost = there + (blocked(arena, corner, to, pad) ? on * 1.5 + 200 : on)
      if (best === null || cost < bestCost) {
        best = corner
        bestCost = cost
      }
    }
  }
  return best ?? to
}
