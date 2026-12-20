import { CRASH_WARNING, lapOf } from "../sim/bosses.ts"
import { LOOP } from "../sim/constants.ts"
import type { BossValue } from "../sim/schema.ts"

type Piece = Pick<BossValue, "thread" | "side" | "hp" | "maxHp" | "color" | "shield">

// The missing twin must keep its empty half. Otherwise closing one of two
// full-health halves can make the survivor appear to recover all lost health.
export function splitHealth<T extends Piece>(pieces: ReadonlyArray<T>) {
  const first = pieces[0]
  if (!first?.thread && !first?.side) return null
  return [
    pieces.find(p => p.thread === "main" || p.side === "ours"),
    pieces.find(p => p.thread === "worker" || p.side === "theirs")
  ] as const
}

// Reserve the alert for rings, the dispenser restarting and the split
// conflict's combined volley. The clock counts down to the *next* volley.
export function charge(boss: Pick<BossValue, "timer" | "pattern" | "volley" | "phase" | "side" | "course">) {
  const next = boss.volley + 1
  let remaining = boss.timer
  let window = 0.42
  switch (boss.pattern) {
    case "crash": window = CRASH_WARNING; break
    case "dispenser":
      if (next % 2 !== 0) return 0
      break
    case "infiniteLoop": {
      // The lap boundary, not the aimed shot timer, releases the ring.
      const lap = lapOf(boss.course)
      const speed = Math.min(LOOP.maxSpeed, LOOP.speed * (1 + LOOP.speedup * lap))
      remaining = ((lap + 1) * 2 * Math.PI - boss.course) / speed
      break
    }
    case "mergeConflict":
      if (next % (boss.side ? 2 : 3) !== 0) return 0
      break
    case "twoFactor":
    case "undefined":
    case "stackOverflow":
    case "raceCondition":
      if (boss.pattern === "twoFactor" && boss.phase === 1) return 0
      if (next % 3 !== 0) return 0
      if (boss.pattern === "raceCondition") window = 0.34
      break
  }
  return Math.min(1, Math.max(0, 1 - remaining / window))
}

export function drawCharge(ctx: CanvasRenderingContext2D, radius: number, amount: number, calm: boolean) {
  const r = radius * 1.18 + (calm ? 0 : (1 - amount) * 8)
  const span = (calm ? 1 : 0.3 + amount * 0.7) * 0.62
  ctx.save()
  ctx.globalAlpha = calm ? 0.86 : 0.4 + 0.6 * amount
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * Math.PI / 2
    ctx.moveTo(Math.cos(a - span) * r, Math.sin(a - span) * r)
    ctx.arc(0, 0, r, a - span, a + span)
  }
  ctx.strokeStyle = "#230916"
  ctx.lineWidth = 7
  ctx.stroke()
  ctx.strokeStyle = "#ff4779"
  ctx.lineWidth = 4
  ctx.stroke()
  ctx.restore()
}
