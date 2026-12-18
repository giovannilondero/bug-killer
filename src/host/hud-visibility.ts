import { HOSTILE_SHOT, PLAYER } from "../sim/constants.ts"
import type { View } from "../sim/simulation.ts"
import type { Camera } from "./camera.ts"

type Actors = Pick<View, "players" | "bosses" | "bugs" | "hostile">

/** Fade only the panel an actor crosses. All dimensions here are CSS pixels. */
export function panelOpacity(view: Actors, camera: Camera, x: number, y: number, w: number, h: number) {
  let opacity = 1
  const reveal = (pos: { x: number; y: number }, radius: number, floor: number) => {
    const px = (pos.x - camera.x) * camera.scale
    const py = (pos.y - camera.y) * camera.scale
    const gap = Math.max(x - px, px - x - w, y - py, py - y - h) - radius * camera.scale
    opacity = Math.min(opacity, floor + (1 - floor) * Math.max(0, gap / 30))
  }
  for (const p of view.players) reveal(p.position, PLAYER.radius, 0.2)
  for (const boss of view.bosses) reveal(boss.position, boss.radius * 1.4, 0.2)
  for (const shot of view.hostile) {
    reveal(shot.position, HOSTILE_SHOT.radius, 0.2)
    if (opacity <= 0.2) return opacity
  }
  // Keep the text legible in a dense swarm, even if a bug is always behind it.
  for (const bug of view.bugs) {
    if (opacity <= 0.48) break
    reveal(bug.position, bug.radius, 0.48)
  }
  return opacity
}
