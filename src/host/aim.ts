import { arenaOf } from "../content/arenas.ts"
import type { Vec } from "../sim/schema.ts"
import type { View } from "../sim/simulation.ts"
import { blocked } from "../sim/walls.ts"

/** Aim assist for thumbs: how far, and how wide a cone around the stick, a target may be. */
const ASSIST_RANGE = 700
const ASSIST_CONE = Math.cos((28 * Math.PI) / 180)

/** With a stick direction, the target closest to that line; without one, the nearest target. */
export const assist = (me: Vec, direction: Vec | null, view: Pick<View, "level" | "bugs" | "bosses">): Vec | null => {
  const arena = arenaOf(view.level)
  let best: Vec | null = null
  let bestScore = Infinity
  for (const enemy of [...view.bugs, ...view.bosses]) {
    if ("shield" in enemy && enemy.shield > 0) continue
    const target = enemy.position
    const dx = target.x - me.x
    const dy = target.y - me.y
    const distance = Math.hypot(dx, dy)
    if (distance === 0 || distance > ASSIST_RANGE) continue
    let score = distance
    if (direction) {
      const alignment = (dx * direction.x + dy * direction.y) / distance
      if (alignment < ASSIST_CONE) continue
      score = distance * (2 - alignment) * (2 - alignment)
    }
    if (score < bestScore && !blocked(arena, me, target)) {
      bestScore = score
      best = target
    }
  }
  return best
}
