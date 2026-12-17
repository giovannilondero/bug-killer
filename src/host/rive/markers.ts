import { poses, tiles } from "./tiles.ts"

// The two free cells in the signed 8×8 atlas. Each layer has the same 160-unit
// coordinate system as Bug and rotates independently of the scuttle animation.
export const armorTile = poses + tiles.length
export const reviewTile = armorTile + 1

export function paintMarkers(ctx: OffscreenCanvasRenderingContext2D) {
  if (reviewTile >= 64) throw new Error("Missing marker cells in Glacier atlas")
  for (const id of [armorTile, reviewTile]) {
    ctx.save()
    ctx.translate(id % 8 * 128 + 64, Math.floor(id / 8) * 128 + 64)
    ctx.lineWidth = 3
    ctx.strokeStyle = id === armorTile ? "#daf5ff" : "#c7a6ff"
    ctx.setLineDash(id === armorTile ? [10, 4] : [5, 6])
    ctx.beginPath()
    ctx.arc(0, 0, id === armorTile ? 34 : 51, 0, Math.PI * 1.94)
    ctx.stroke()
    if (id === armorTile) {
      ctx.setLineDash([])
      ctx.fillStyle = "#132b45"
      ctx.beginPath()
      ctx.moveTo(-14, -12); ctx.lineTo(0, -16); ctx.lineTo(14, -12)
      ctx.quadraticCurveTo(16, 8, 0, 17); ctx.quadraticCurveTo(-16, 8, -14, -12)
      ctx.fill(); ctx.stroke()
      ctx.fillStyle = "#8cd9ff"
      ctx.fillRect(-6, -4, 12, 8)
    }
    ctx.restore()
  }
}
