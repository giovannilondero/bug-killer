import { BoxGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, TorusGeometry } from "three"
import type { Mesh } from "three"
import { RACE } from "../../sim/constants.ts"
import type { Boss, BossModel } from "./boss-model.ts"
import type { Placement } from "./twins.ts"
import { cssColor, faceted, fuse, glow, group, put, rageOf, rounded, slab, standard, TWIN_PALETTE as P } from "./twins.ts"

/**
 * Race Condition: a delta-winged rocket racer with a stopwatch for a belly,
 * flying nose-first along its lap. The main thread wears one racing stripe and
 * the boss's turquoise; the worker is its mirror image, two stripes, in its
 * own color. Left alone while its twin's restart clock runs, the stopwatch
 * counts down, the dial flashes and the thrusters burn hot.
 */

const TURQUOISE = 0x3ee6c4

interface Flame {
  pivot: Group
  seed: number
}

/** Both racers bank into their actual velocity, including in network games. */
export function steerRacer(ship: Group) {
  let lastTime = Number.NaN
  let lastX = 0
  let lastY = 0
  let vx = 0
  let vy = 0
  let heading = 0
  let bank = 0

  return (boss: Boss, time: number) => {
    // Velocity from where the boss went since the last frame; jumps (forks, restarts) are ignored.
    const dt = time - lastTime
    if (dt > 0 && dt < 0.25) {
      const dx = boss.position.x - lastX
      const dy = boss.position.y - lastY
      if (Math.hypot(dx, dy) < 60) {
        const k = Math.min(1, dt * 6)
        vx += (dx / dt - vx) * k
        vy += (-dy / dt - vy) * k
      }
    }
    lastTime = time
    lastX = boss.position.x
    lastY = boss.position.y

    // Nose into the motion, leaning diagonally when it idles.
    const speed = Math.hypot(vx, vy)
    const lean = boss.thread === "worker" ? -0.38 : 0.38
    const want = speed > 25 ? Math.atan2(vy, vx) - Math.PI / 2 : lean
    let turn = want - heading
    turn = Math.atan2(Math.sin(turn), Math.cos(turn))
    const step = Math.min(1, Math.max(0, dt) * 5)
    if (Number.isFinite(step)) heading += turn * step
    else heading = want
    bank += (Math.max(-0.3, Math.min(0.3, -turn * 1.2)) - bank) * (Number.isFinite(step) ? step : 1)
    ship.rotation.set(0, bank, heading)
    return speed
  }
}

export function createBoss(): BossModel {
  const root = new Group()
  /** Heading and bank. */
  const ship = group(root)
  ship.rotation.order = "ZYX"
  /** Mirrored for the worker thread. */
  const hull = group(ship)

  const titanium = standard(P.titanium, 0.5, 0.3)
  const ice = standard(P.ice, 0.6, 0.3)
  const steel = standard(P.steel, 0.7, 0.35)
  const gunmetal = standard(P.gunmetal, 0.75, 0.35)
  const ink = standard(P.ink, 0.3, 0.6)
  const orange = glow(P.orange)
  const rivet = new IcosahedronGeometry(1.4, 0)

  const accent = glow(TURQUOISE)
  const dim = glow(0x0c3b3e)
  const flameOuter = glow(TURQUOISE, 0.75, true)
  const flameInner = glow(0xf4fffd, 0.9, true)

  // ---- Static hull.
  put(
    hull,
    slab([[0, 50], [22, 38], [29, 6], [26, -30], [16, -42], [-16, -42], [-26, -30], [-29, 6], [-22, 38]], 18, 5),
    titanium,
    { z: 12 }
  )
  // The shadowed flank: one side of the fuselage in darker steel, a hard light split.
  put(hull, slab([[2, 46], [20, 36], [26, 6], [23, -28], [14, -38], [2, -38]], 2, 1), steel, { z: 35.2 })
  // Nose cone, a ridge toward the viewer.
  put(hull, faceted(new ConeGeometry(17, 32, 6)), ice, { y: 56, z: 26, sz: 0.72 })
  put(hull, new CylinderGeometry(18.5, 18.5, 5, 6), gunmetal, { y: 40, z: 26, sz: 0.72 })
  // Head cowl.
  put(hull, rounded(32, 15, 8, 3), ink, { y: 29, z: 37 })
  put(hull, rounded(36, 5, 6, 2), steel, { y: 38, z: 38 })
  // Dorsal ridge under the stopwatch.
  put(hull, rounded(10, 74, 6, 2.5), ice, { y: 2, z: 36 })
  // Side pods with intakes.
  for (const s of [-1, 1] as const) {
    put(hull, rounded(12, 38, 14, 3.5), gunmetal, { x: s * 30, y: -10, z: 26 })
    for (let i = 0; i < 3; i++) put(hull, new BoxGeometry(8, 1.8, 1), ink, { x: s * 30, y: -2 - i * 5, z: 33.2 })
    put(hull, new BoxGeometry(2, 30, 1.2), orange, { x: s * 36, y: -12, z: 30 })
    put(hull, rivet, steel, { x: s * 30, y: 6, z: 33.4 })
  }
  // Delta wings with a hot orange leading edge.
  for (const s of [-1, 1] as const) {
    const outline: Array<readonly [number, number]> = [[24, 8], [66, -28], [64, -42], [48, -40], [26, -28]]
    put(hull, slab(outline.map(([x, y]) => [s * x, y] as const).reverse(), 4, 1.5), ice, { z: 18 })
    const len = Math.hypot(42, 36)
    put(hull, new BoxGeometry(len, 2.4, 2.4), orange, { x: s * 45, y: -10, z: 24, rz: s * Math.atan2(-36, 42) })
    put(hull, new BoxGeometry(22, 1.6, 1.2), ink, { x: s * 46, y: -35, z: 24, rz: s * 0.08 })
    put(hull, rivet, steel, { x: s * 40, y: -20, z: 24.5 })
    put(hull, rivet, steel, { x: s * 56, y: -36, z: 24.5 })
  }
  // Thruster housings and nozzles.
  for (const s of [-1, 1] as const) {
    put(hull, new CylinderGeometry(11, 10, 16, 10), steel, { x: s * 13, y: -46, z: 24 })
    put(hull, new CylinderGeometry(8.5, 11, 8, 10), ink, { x: s * 13, y: -57, z: 24 })
    put(hull, new BoxGeometry(4, 10, 2), titanium, { x: s * 13, y: -44, z: 35 })
  }
  // Stopwatch housing, bezel, crown and lugs.
  put(hull, new CylinderGeometry(21, 21, 8, 24), gunmetal, { z: 39, rx: Math.PI / 2 })
  put(hull, new TorusGeometry(19, 3, 8, 28), titanium, { z: 43.5 })
  put(hull, new CylinderGeometry(3, 3, 6, 10), steel, { y: 23, z: 40 })
  put(hull, new CylinderGeometry(4.8, 4.8, 3, 10), titanium, { y: 27, z: 40 })
  for (const s of [-1, 1] as const) put(hull, rounded(5, 6, 4, 1.2), steel, { x: s * 13, y: 17, z: 41, rz: s * -0.6 })
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6
    put(hull, rivet, steel, { x: Math.cos(a) * 19, y: Math.sin(a) * 19, z: 46.5 })
  }

  // ---- Accent-colored parts, one draw: eyes, wing lights, ticks, thruster bands.
  const parts: Array<readonly [CylinderGeometry | BoxGeometry, Placement]> = []
  for (const s of [-1, 1] as const) {
    parts.push([new BoxGeometry(11, 4.2, 1.6), { x: s * 8, y: 29, z: 41.4, rz: s * 0.32 }])
    for (let i = 0; i < 3; i++) parts.push([new BoxGeometry(3.4, 7, 1.2), { x: s * (38 + i * 5), y: -24 - i * 3.6, z: 24, rz: s * -0.6 }])
    parts.push([new CylinderGeometry(11.6, 11.6, 2.2, 10), { x: s * 13, y: -40, z: 24 }])
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const major = i % 3 === 0
    parts.push([new BoxGeometry(major ? 2.2 : 1.2, major ? 5 : 3, 0.8), { x: Math.sin(a) * 12.5, y: Math.cos(a) * 12.5, z: 44.8, rz: -a }])
  }
  put(hull, fuse(parts), accent, { dynamic: true })

  // Racing stripes: one for main, two for the worker.
  const stripes = {
    one: put(hull, fuse([[new BoxGeometry(3.6, 26, 1), { y: -30, z: 35.6 }], [new BoxGeometry(3.6, 14, 1), { y: 46, z: 36.2 }]]), accent, { dynamic: true }),
    two: put(
      hull,
      fuse([-5, 5].flatMap((x) => [[new BoxGeometry(2.6, 26, 1), { x, y: -30, z: 35.6 }], [new BoxGeometry(2.4, 14, 1), { x: x * 0.7, y: 46, z: 36.2 }]] as const)),
      accent,
      { dynamic: true }
    )
  }

  // The dial face and the sweeping hand.
  put(hull, new CircleGeometry(16.4, 28), dim, { z: 44.4, dynamic: true })
  const hand = group(hull, 0, 0, 45.4)
  put(hand, new BoxGeometry(2, 14, 0.8), glow(P.white), { y: 5.5 })
  put(hand, new BoxGeometry(1.4, 5, 0.8), glow(P.white), { y: -2.5 })
  put(hand, new CylinderGeometry(2.6, 2.6, 1.6, 10), titanium, { z: 0.6, rx: Math.PI / 2 })
  put(hand, new CircleGeometry(0.9, 8), glow(P.white), { z: 1.5 })

  // Exhaust flames, each its own flicker.
  const flames: Flame[] = []
  for (const s of [-1, 1] as const) {
    const pivot = group(hull, s * 13, -61, 24)
    const outer: Mesh = put(pivot, new ConeGeometry(9, 18, 10, 1, true), flameOuter, { y: -9, rz: Math.PI, dynamic: true })
    outer.renderOrder = 1
    const inner: Mesh = put(pivot, new ConeGeometry(4.6, 11, 8, 1, true), flameInner, { y: -5.5, rz: Math.PI, z: 0.5, dynamic: true })
    inner.renderOrder = 2
    flames.push({ pivot, seed: s > 0 ? 1.3 : 0 })
  }

  // ---- Motion state, purely visual.
  const tint = new Color(TURQUOISE)
  const dimTint = new Color()
  const flash = new Color()
  const white = new Color(P.white)
  let colorKey = ""
  let thread: Boss["thread"] | "" = ""
  const steer = steerRacer(ship)

  const update = (boss: Boss, time: number): void => {
    const rage = rageOf(boss.hp, boss.maxHp)
    if (boss.thread !== thread) {
      thread = boss.thread
      hull.scale.x = thread === "worker" ? -1 : 1
      stripes.one.visible = thread === "main"
      stripes.two.visible = thread !== "main"
    }
    if (boss.color !== colorKey) {
      colorKey = boss.color
      cssColor(tint, boss.color, TURQUOISE)
      flameOuter.color.copy(tint)
      dimTint.copy(tint).multiplyScalar(0.22)
    }

    const speed = steer(boss, time)
    ship.position.set(Math.sin(time * 9.5) * 0.6, Math.sin(time * 3.1) * 1.4, 2 + Math.sin(time * 2.3) * 1.2)

    // The restart clock: counts down on the dial while its twin is fixed.
    const alone = boss.revive > 0
    const left = alone ? boss.revive / RACE.window : 0
    if (alone) {
      hand.rotation.z = -(1 - left) * Math.PI * 2
      const strobe = 0.5 + 0.5 * Math.sin(time * (14 + (1 - left) * 20))
      flash.copy(dimTint).lerp(tint, 0.4 + strobe * 0.6)
      dim.color.copy(flash)
      accent.color.copy(tint).lerp(white, strobe * 0.45)
    } else {
      hand.rotation.z = -time * (2.2 + rage * 3)
      dim.color.copy(dimTint)
      accent.color.copy(tint)
    }

    const burn = Math.min(1.45, (alone ? 1.4 : 1) * (0.7 + Math.min(1, speed / 220) * 0.3 + rage * 0.15))
    for (const flame of flames) {
      const flick = 0.82 + 0.18 * Math.sin(time * 37 + flame.seed * 5) * Math.sin(time * 23 + flame.seed)
      flame.pivot.scale.set(0.9 + flick * 0.15, burn * flick, 0.9 + flick * 0.15)
    }
    flameOuter.opacity = 0.55 + 0.25 * Math.sin(time * 31)
  }

  return { group: root, update }
}
