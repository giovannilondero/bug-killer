import type { Vec } from "../sim/schema.ts"
import type { View } from "../sim/simulation.ts"

type Shot = Pick<View["shots"][number], "owner" | "position">
type Shooter = Pick<View["players"][number], "slot" | "position">

/** The simulation starts bullets inside the painted barrel. Clip only the
 * emerging trail, never the collision path. This also works across the
 * handover from a predicted shot to its server id. */
export function emergingShot(shot: Shot, players: readonly Shooter[], dx: number, dy: number, length: number, muzzleOf?: (slot: number) => Vec | undefined) {
  const owner = players.find(player => player.slot === shot.owner)?.position
  if (!owner) return
  const x = shot.position.x - owner.x
  const y = shot.position.y - owner.y
  const forward = x * dx + y * dy
  // 110 covers the barrel plus a fully stretched Hotfix trail (~70).
  // Allow the twin lanes (±8) and Refactor's fan. Turret shots share an
  // owner, so they too can be clipped if they pass directly over the pilot.
  if (forward <= 0 || forward > 110 || Math.abs(x * dy - y * dx) > 16) return
  const muzzle = muzzleOf?.(shot.owner)
  if (muzzle) {
    const mx = muzzle.x - owner.x
    const my = muzzle.y - owner.y
    const along = mx * dx + my * dy
    // A turn after firing must not swing the trail around with the cannon.
    if (along > length * 0.7 && Math.abs(mx * dy - my * dx) < 16) {
      const trail = forward - along
      // Fan out from the one visible bore to the simulated lanes.
      const offset = ((my - y) * dx - (mx - x) * dy) * Math.max(0, 1 - trail / 40)
      return { x: shot.position.x - offset * dy, y: shot.position.y + offset * dx, trail }
    }
  }
  return { x: shot.position.x, y: shot.position.y, trail: forward - length }
}
