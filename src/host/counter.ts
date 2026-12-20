import { CATCH, PLAYER } from "../sim/constants.ts"
import type { FxValue, Vec } from "../sim/schema.ts"

type Catch = Extract<FxValue, { type: "catch" }>
type Context = CanvasRenderingContext2D
const MINT = "#5affd4"

// A short, broken arc under the pilot keeps the next dodge in peripheral vision.
export function drawRecovery(ctx: Context, at: Vec, cooldown: number) {
  if (cooldown <= 0) return
  const start = Math.PI / 2 - 0.64
  ctx.save()
  ctx.lineCap = "round"
  ctx.beginPath()
  ctx.arc(at.x, at.y, 35, start, start + 1.28)
  ctx.strokeStyle = "#021829"
  ctx.lineWidth = 6
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(at.x, at.y, 35, start, start + 1.28 * (1 - cooldown / PLAYER.dashCooldown))
  ctx.strokeStyle = MINT
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.restore()
}

/** One stroke per pilot. The next dash is always farther away than the fade. */
export function makeCounters() {
  const pulses = new Map<number, { event: Catch; age: number }>()
  return {
    add(event: Catch) {
      pulses.set(event.slot, { event, age: 0 })
    },
    clear() {
      pulses.clear()
    },
    draw(ctx: Context, dt: number, calm: boolean) {
      for (const [slot, pulse] of pulses) {
        const { event, age } = pulse
        pulse.age += dt
        if (age >= 0.32) {
          pulses.delete(slot)
          continue
        }
        ctx.save()
        ctx.translate(event.x, event.y)
        const remaining = 1 - age / 0.32
        const reach = CATCH.pulse * (calm ? 1 : 1 - 0.69 * remaining ** 3)
        ctx.globalAlpha = Math.min(1, remaining * 1.6)
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        ctx.beginPath()
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2
          ctx.moveTo(reach * Math.cos(a - 0.51), reach * Math.sin(a - 0.51))
          ctx.arc(0, 0, reach, a - 0.51, a + 0.51)
        }
        ctx.strokeStyle = "#042530"
        ctx.lineWidth = 6
        ctx.stroke()
        ctx.strokeStyle = MINT
        ctx.lineWidth = 3
        ctx.stroke()
        if (event.target && age < 0.21) {
          const dx = event.target.x - event.x, dy = event.target.y - event.y
          ctx.rotate(Math.atan2(dy, dx))
          const length = Math.hypot(dx, dy)
          const bend = calm ? 0 : Math.min(9, length * 0.06)
          ctx.globalAlpha = (1 - age / 0.21) * (calm ? 0.55 : 1)
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(length * 0.38, -bend)
          ctx.lineTo(length * 0.32, bend)
          ctx.lineTo(length * 0.75, -bend * 0.6)
          ctx.lineTo(length, 0)
          ctx.strokeStyle = "#00878e"
          ctx.lineWidth = 7
          ctx.stroke()
          ctx.strokeStyle = "#dafff0"
          ctx.lineWidth = 2.5
          ctx.stroke()
        }
        ctx.restore()
      }
    }
  }
}
