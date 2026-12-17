import type { View } from "../../src/sim/simulation.ts"

// Keep both actors below the HUD in the standalone duel. Replays use the game's camera.
export function duelFrame(view: View, width: number, height: number) {
  const p = view.player?.position
  const b = view.bosses[0]?.position
  if (!p || !b) return
  return {
    focus: { x: (p.x + b.x) / 2, y: (p.y + b.y) / 2 },
    maxZoom: Math.min(width / (Math.abs(b.x - p.x) + 220), height / (Math.abs(b.y - p.y) + 410))
  }
}
