import type { FxValue, Vec } from "../sim/schema.ts"

type Injury = Extract<FxValue, { type: "hurt" }>

// Effects are broadcast to the entire team, even when two pilots occupy the same spot.
export function personalImpact(event: Injury, slot: number) {
  if (event.slot !== slot) return null
  return { angle: event.dx || event.dy ? Math.atan2(event.dy, event.dx) : null, life: 0.48 }
}

export function drawImpact(ctx: CanvasRenderingContext2D, at: Vec, angle: number | null, life: number, calm: boolean) {
  const strength = Math.min(1, life / 0.36)
  const radius = 44 + (calm ? 0 : (1 - strength) * 10)
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.rotate(angle ?? 0)
  ctx.globalAlpha = strength
  const spread = angle === null ? Math.PI : 0.68
  ctx.beginPath()
  ctx.arc(0, 0, radius, -spread, spread)
  ctx.lineWidth = 9
  ctx.strokeStyle = "#200916"
  ctx.stroke()
  ctx.lineWidth = 5
  ctx.strokeStyle = "#ff3558"
  ctx.stroke()
  if (angle !== null) {
    ctx.beginPath()
    ctx.moveTo(radius - 4, -7)
    ctx.lineTo(radius + 8, 0)
    ctx.lineTo(radius - 4, 7)
    ctx.closePath()
    ctx.fillStyle = "#fff2df"
    ctx.fill()
  }
  ctx.restore()
}
