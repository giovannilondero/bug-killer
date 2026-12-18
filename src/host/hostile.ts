import { HOSTILE_SHOT } from "../sim/constants.ts"
import type { View } from "../sim/simulation.ts"
import { HALF_TILE, projectileFor, projectileSheet, stampProjectile, type Projectile } from "./projectiles.ts"

type Hostile = View["hostile"][number]

/** The hit radius every boss shot has, so what is drawn is what hurts. */
export const HOSTILE_RADIUS = HOSTILE_SHOT.radius

/** Glacier's ice has no debug tag. */
export const isDebugText = (text: string): boolean => projectileFor(text).shape !== "ice"

export interface Heading {
  x: number
  y: number
  /** Smoothed unit heading in world space (y down). */
  dx: number
  dy: number
  seen: number
  moved: boolean
}

/**
 * Per-id headings estimated from frame-to-frame motion, since the view carries no velocity
 * for boss shots. A shot is assumed to fall toward the bottom until it first moves, then
 * snaps to its real direction and is smoothed after that.
 */
export function createHeadings() {
  const traces = new Map<number, Heading>()
  let stamp = 0
  let live = 0
  return {
    begin(): void {
      stamp++
      live = 0
    },
    track(id: number, x: number, y: number): Heading {
      live++
      let trace = traces.get(id)
      if (!trace) {
        trace = { x, y, dx: 0, dy: 1, seen: stamp, moved: false }
        traces.set(id, trace)
        return trace
      }
      const mx = x - trace.x
      const my = y - trace.y
      const d = Math.hypot(mx, my)
      if (d > 0.01 && d < 120) {
        const k = trace.moved ? 0.5 : 1
        trace.dx += (mx / d - trace.dx) * k
        trace.dy += (my / d - trace.dy) * k
        const n = Math.hypot(trace.dx, trace.dy) || 1
        trace.dx /= n
        trace.dy /= n
        trace.moved = true
      }
      trace.x = x
      trace.y = y
      trace.seen = stamp
      return trace
    },
    /** Forgets shots not tracked since `begin` (one pass, only when some have gone). */
    end(): void {
      if (traces.size > live) for (const [id, trace] of traces) if (trace.seen !== stamp) traces.delete(id)
    },
    get size(): number {
      return traces.size
    },
    clear(): void {
      traces.clear()
    }
  }
}

export type Headings = ReturnType<typeof createHeadings>

/** At most this many tags on screen, however thick the bullet hell. */
export const MAX_LABELS = 5
/** Tags closer than this (world units) to one already placed are dropped, so they never stack. */
export const LABEL_GAP = 70

/**
 * Picks which shots carry a tag, writing their indices into `out` and returning how many.
 * Sampling keys on the id (stride a power of two, so it changes rarely as a volley grows
 * or thins), which keeps a tag on the same shot frame after frame instead of flickering.
 */
export const chooseLabels = (shots: ReadonlyArray<Hostile>, out: Int32Array, max = MAX_LABELS, gap = LABEL_GAP): number => {
  let debug = 0
  for (const shot of shots) if (isDebugText(shot.text)) debug++
  if (debug === 0) return 0
  const limit = Math.min(max, out.length)
  if (limit <= 0) return 0
  let stride = 1
  while (debug > stride * limit) stride *= 2
  const mask = stride - 1
  const gap2 = gap * gap
  let n = 0
  for (let i = 0; i < shots.length && n < limit; i++) {
    const shot = shots[i]!
    if (!isDebugText(shot.text) || (shot.id & mask) !== 0) continue
    const { x, y } = shot.position
    let crowded = false
    for (let j = 0; j < n; j++) {
      const other = shots[out[j]!]!.position
      const ox = other.x - x
      const oy = other.y - y
      if (ox * ox + oy * oy < gap2) {
        crowded = true
        break
      }
    }
    if (!crowded) out[n++] = i
  }
  return n
}

const MONO = `"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace`
/** Tag size on screen, in CSS pixels, whatever the camera zoom. */
const LABEL_PX = 9.5

/** Cache the two gradients for each shot type on this canvas. */
const makePaints = (ctx: CanvasRenderingContext2D, shot: Projectile) => {
  const r = HOSTILE_RADIUS
  const halo = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2.5)
  halo.addColorStop(0, shot.tint + "6b")
  halo.addColorStop(1, shot.tint + "00")
  const tail = ctx.createLinearGradient(0, 0, -r * 4.2, 0)
  tail.addColorStop(0, shot.tint + "de")
  tail.addColorStop(1, shot.tint + "00")
  return { ctx, halo, tail }
}

const TAU = Math.PI * 2
const LABEL_FILL = "rgba(242,248,255,0.94)"
const LABEL_EDGE = "rgba(6,9,24,0.9)"

/**
 * The per-frame boss shot layer, called after rockets in world coordinates. With `three`
 * the WebGL scene already drew the bodies, so only the tags are painted.
 */
export function makeHostileOverlay(sheet = projectileSheet) {
  const headings = createHeadings()
  const picked = new Int32Array(MAX_LABELS)
  const paints: ReturnType<typeof makePaints>[] = []
  let font = ""
  let fontScale = 0

  const body = (ctx: CanvasRenderingContext2D, shot: Hostile): void => {
    const art = projectileFor(shot.text)
    let p = paints[art.index]
    if (p?.ctx !== ctx) paints[art.index] = p = makePaints(ctx, art)
    const { x, y } = shot.position
    const h = headings.track(shot.id, x, y)
    const r = HOSTILE_RADIUS
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = p.halo
    ctx.beginPath()
    ctx.arc(0, 0, r * 2.5, 0, TAU)
    ctx.fill()
    if (h.moved) {
      if (!art.aim) ctx.save()
      ctx.transform(h.dx, h.dy, -h.dy, h.dx, 0, 0)
      ctx.fillStyle = p.tail
      ctx.beginPath()
      ctx.moveTo(-r * 0.3, -r * 0.72)
      ctx.quadraticCurveTo(-r * 2, -r * 0.45, -r * 4.2, 0)
      ctx.quadraticCurveTo(-r * 2, r * 0.45, -r * 0.3, r * 0.72)
      ctx.closePath()
      ctx.fill()
      if (!art.aim) ctx.restore()
    }
    ctx.imageSmoothingQuality = "medium"
    stampProjectile(ctx, sheet(), art, HALF_TILE)
    ctx.restore()
  }

  return (ctx: CanvasRenderingContext2D, shots: View["hostile"], three: boolean, scale: number): void => {
    if (!three) {
      if (shots.length > 0) {
        headings.begin()
        for (const shot of shots) body(ctx, shot)
        headings.end()
      } else if (headings.size > 0) headings.clear()
    }

    const n = chooseLabels(shots, picked)
    if (n === 0) return
    const zoom = scale > 0 ? scale : 1
    if (zoom !== fontScale) {
      fontScale = zoom
      font = `600 ${(LABEL_PX / zoom).toFixed(2)}px ${MONO}`
    }
    ctx.save()
    ctx.font = font
    ctx.textAlign = "center"
    ctx.textBaseline = "bottom"
    ctx.lineJoin = "round"
    ctx.lineWidth = 3 / zoom
    ctx.strokeStyle = LABEL_EDGE
    ctx.fillStyle = LABEL_FILL
    // Above the rim with a little air, so the tag never sits over the nucleus.
    const lift = HOSTILE_RADIUS + 3 / zoom
    for (let i = 0; i < n; i++) {
      const shot = shots[picked[i]!]!
      const { x, y } = shot.position
      ctx.strokeText(shot.text, x, y - lift)
      ctx.fillText(shot.text, x, y - lift)
    }
    ctx.restore()
  }
}
