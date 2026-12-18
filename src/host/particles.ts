/** Combat sparks: a fixed pool of particles that never grows past its capacity or allocates per frame. */

/** How a particle is drawn. */
export const Look = {
  /** A soft square: smoke, debris, confetti. */
  Dot: 0,
  /** A thin streak along its velocity: a crisp spark that reads its direction. */
  Streak: 1,
  /** An expanding ring: the glint of a hit or the pop of a kill. */
  Ring: 2
} as const
export type Look = typeof Look[keyof typeof Look]

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  color: string
  size: number
  look: Look
  /** Per-frame-at-60Hz velocity kept, so 0.92 loses 8% each 60th of a second whatever the refresh rate. */
  drag: number
}

/** The velocity left after `dt` seconds of a damping tuned as `perFrame` per 60th of a second. */
export const damping = (perFrame: number, dt: number) => perFrame ** (dt * 60)

const travel = (drag: number, dt: number, keep: number) =>
  drag === 1 ? dt : (keep - 1) / (60 * Math.log(drag))

/** How far a particle launched at `speed` coasts in `seconds` under that damping (the integral of the decaying speed). */
export const coast = (speed: number, perFrame: number, seconds: number) => {
  return speed * travel(perFrame, seconds, damping(perFrame, seconds))
}

/**
 * How many of `count` particles a burst may add: fewer as the pool fills, so one busy moment
 * cannot crowd out the next hit, and fewer still when the player asked for reduced motion.
 */
export const budget = (count: number, live: number, capacity: number, reduced: boolean) => {
  const room = Math.max(0, 1 - live / capacity)
  const scaled = count * (reduced ? 0.4 : 1) * Math.min(1, 0.25 + room)
  return Math.min(capacity, Math.max(count > 0 ? 1 : 0, Math.round(scaled)))
}

export const makeParticles = (capacity: number) => {
  const pool: Array<Particle> = Array.from({ length: capacity }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, color: "#fff", size: 1, look: Look.Dot as Look, drag: 1 }))
  let live = 0
  /** Where a full pool overwrites next, so the oldest-ish sparks give way first. */
  let cursor = 0

  /** A slot to fill: a free one, or (pool full) one taken from the live sparks in turn. */
  const take = (): Particle => {
    if (live < capacity) return pool[live++]!
    cursor = (cursor + 1) % capacity
    return pool[cursor]!
  }

  const add = (x: number, y: number, vx: number, vy: number, life: number, color: string, size: number, look: Look = Look.Dot, drag = 0.92) => {
    const p = take()
    p.x = x
    p.y = y
    p.vx = vx
    p.vy = vy
    p.life = life
    p.max = life
    p.color = color
    p.size = size
    p.look = look
    p.drag = drag
  }

  /** Ages and moves every spark, then calls `paint` on each one still alive. Dead ones swap with the last, never splice. */
  const step = (dt: number, paint: (p: Particle) => void) => {
    for (let i = live - 1; i >= 0; i--) {
      const p = pool[i]!
      p.life -= dt
      if (p.life <= 0) {
        live--
        pool[i] = pool[live]!
        pool[live] = p
        continue
      }
      const keep = damping(p.drag, dt)
      const distance = travel(p.drag, dt, keep)
      p.x += p.vx * distance
      p.y += p.vy * distance
      p.vx *= keep
      p.vy *= keep
      paint(p)
    }
  }

  return { add, step, clear() { live = cursor = 0 }, get live() { return live }, capacity }
}
