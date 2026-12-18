/**
 * GLC-37 Timeout: the hunched ice-titanium hourglass mech of the Glacier cover.
 *
 * It reads its whole fight from the simulation. While it pours (`volley` even)
 * the chest hourglass stands upright, orange sand drains through the neck, the
 * spinning turret ring points exactly where the twin streams leave, and the
 * claws snap. When it stops "for timeout" (`volley` odd) the hourglass lies on
 * its side, everything glowing turns timeout green-cyan, the visor squints,
 * the turret retracts and the claws hang: the opening. In the last 0.6 s the
 * eyes flare, the claws spread wide and the glass swings upright again, so the
 * restart is telegraphed before the first shot.
 *
 * Model space: 50-unit radius centred on the origin, +Y up, front toward +Z,
 * local z within 0..60. Static parts are direct children of their group so the
 * parent's batching merges them; every mesh whose material or transform moves
 * is marked dynamic.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import type { Boss, BossModel } from "./boss-model.ts"

type Pts = ReadonlyArray<readonly [number, number]>

const TAU = Math.PI * 2
/** Seconds of one pour and one timeout, as `bossRules.dispenser` sets them. */
const POUR = 3.2
const PAUSE = 1.6
/** How long before the restart the windup tell plays. */
const WINDUP = 0.6

// Palette: ice-white titanium, steel blue, navy ink, saturated orange, timeout green-cyan.
const ICE_WHITE = 0xeafcff
const ICE = 0xb4e4f7
const FROST = 0x86c3e6
const STEEL = 0x4b82b2
const DEEP = 0x173d66
const INK = 0x061430
const VISOR = 0x0a1a34
const GLINT = 0xffffff
const EMBER = 0xff9b38
const ORANGE = new Color(0xff8a1c)
const RAGE_ORANGE = new Color(0xff4f12)
const TIMEOUT = new Color(0x2dffc4)
const SAND = new Color(0xffb236)
const SAND_TIMEOUT = new Color(0x62ffbe)
const WHITE = new Color(0xffffff)
const SPENT = new Color(0x163452)

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (v: number) => {
  const t = clamp01(v)
  return t * t * (3 - 2 * t)
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k

/** The chest dial: a quarter turn per volley, eased over the last 0.4 s of each phase (as in the Rive board). */
const dialRotation = (boss: Boss) => {
  const t = clamp01(1 - boss.timer / 0.4)
  return (boss.volley + t * t * (3 - 2 * t)) * Math.PI / 2
}

// ---------------------------------------------------------------- geometry helpers

const shapeOf = (pts: Pts, sx: number) => {
  const shape = new Shape()
  pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x * sx, y) : shape.lineTo(x * sx, y)))
  shape.closePath()
  return shape
}

/** A chamfered hard-surface plate spanning z .. z + depth + 2·bevel. */
const slabGeo = (pts: Pts, z: number, depth: number, bevel: number, sx = 1, thickness = bevel) => {
  const geo = new ExtrudeGeometry(shapeOf(pts, sx), {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: thickness,
    bevelSegments: 1,
    curveSegments: 4
  })
  geo.translate(0, 0, z + thickness)
  return geo
}

const roundRect = (cx: number, cy: number, hw: number, hh: number, r: number, seg = 4): Pts => {
  const pts: Array<readonly [number, number]> = []
  const corners: Pts = [[hw - r, hh - r], [-hw + r, hh - r], [-hw + r, -hh + r], [hw - r, -hh + r]]
  corners.forEach(([x, y], c) => {
    for (let i = 0; i <= seg; i++) {
      const a = (c + i / seg) * Math.PI / 2
      pts.push([cx + x + Math.cos(a) * r, cy + y + Math.sin(a) * r])
    }
  })
  return pts
}

/** A tapering hook along an arc: the shape of every pincer jaw. */
const crescent = (cx: number, cy: number, radius: number, a0: number, a1: number, w0: number, w1: number, n: number, ox: number, oy: number): Pts => {
  const outer: Array<readonly [number, number]> = []
  const inner: Array<readonly [number, number]> = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const a = (a0 + (a1 - a0) * t) * Math.PI / 180
    // Thick knuckle, then a long taper to a needle tip.
    const w = w1 + (w0 - w1) * Math.pow(1 - t, 0.85)
    const c = Math.cos(a)
    const s = Math.sin(a)
    outer.push([cx + c * (radius + w / 2) - ox, cy + s * (radius + w / 2) - oy])
    if (i < n) inner.push([cx + c * (radius - w / 2) - ox, cy + s * (radius - w / 2) - oy])
  }
  return [...outer, ...inner.reverse()]
}

/** A four-sided ice crystal spike from base to tip, ridge facing the viewer. */
const spikeGeo = (bx: number, by: number, tx: number, ty: number, r: number, z: number) => {
  const len = Math.hypot(tx - bx, ty - by)
  const geo = new ConeGeometry(r, len, 4, 1)
  geo.scale(1, 1, 0.75)
  geo.rotateZ(Math.atan2(ty - by, tx - bx) - Math.PI / 2)
  geo.translate((bx + tx) / 2, (by + ty) / 2, z)
  return geo
}

/** A thin bar between two points: glints, seams, slits. */
const stripGeo = (x0: number, y0: number, x1: number, y1: number, w: number, z: number, d = 0.5) => {
  const geo = new BoxGeometry(Math.hypot(x1 - x0, y1 - y0), w, d)
  geo.rotateZ(Math.atan2(y1 - y0, x1 - x0))
  geo.translate((x0 + x1) / 2, (y0 + y1) / 2, z)
  return geo
}

const discGeo = (r: number, depth: number, x: number, y: number, z: number, seg = 12) => {
  const geo = new CylinderGeometry(r, r, depth, seg)
  geo.rotateX(Math.PI / 2)
  geo.translate(x, y, z)
  return geo
}

const ringGeo = (r: number, tube: number, x: number, y: number, z: number, seg = 16, tubeSeg = 6) => {
  const geo = new TorusGeometry(r, tube, tubeSeg, seg)
  geo.translate(x, y, z)
  return geo
}

const ballGeo = (r: number, x: number, y: number, z: number) => {
  const geo = new SphereGeometry(r, 8, 6)
  geo.translate(x, y, z)
  return geo
}

/** One dynamic mesh out of many pieces that share a material that changes colour. */
const fused = (parts: BufferGeometry[], material: Material) => {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g))
  const merged = mergeGeometries(flat, false)
  for (const g of new Set([...parts, ...flat])) g.dispose()
  if (!merged) throw new Error("Timeout: could not fuse a glowing part")
  const mesh = new Mesh(merged, material)
  mesh.userData.dynamic = true
  return mesh
}

// ---------------------------------------------------------------- the model

export function createBoss(): BossModel {
  const group = new Group()
  group.name = "boss-dispenser"

  // One finish for every opaque plate, so the parent's batching folds each pivot into a single draw call.
  const std = (color: number) => new MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.3, flatShading: true })
  const iceWhite = std(ICE_WHITE)
  const ice = std(ICE)
  const frost = std(FROST)
  const steel = std(STEEL)
  const deep = std(DEEP)
  const ink = std(INK)
  const visor = std(VISOR)
  const glint = new MeshBasicMaterial({ color: GLINT })
  const ember = new MeshBasicMaterial({ color: EMBER })
  // Small glints on moving pivots share the plate finish, so they cost no extra draw call there.
  const glintLit = std(GLINT)
  const emberLit = std(EMBER)
  // Everything below is mutated each frame, so it belongs to this instance only.
  const hot = new MeshBasicMaterial({ color: ORANGE.clone() })
  const tip = new MeshBasicMaterial({ color: ORANGE.clone() })
  const sand = new MeshBasicMaterial({ color: SAND.clone() })
  const glass = new MeshStandardMaterial({
    color: 0xd8f8ff, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.3, depthWrite: false
  })

  const add = (parent: Group, geo: BufferGeometry, material: Material) => {
    const mesh = new Mesh(geo, material)
    parent.add(mesh)
    return mesh
  }
  /** A plate with its navy ink rim sitting just behind it. */
  const inked = (parent: Group, pts: Pts, z: number, depth: number, bevel: number, material: Material, sx = 1, rim = 2.2) => {
    add(parent, slabGeo(pts, z - 1, Math.max(0.4, depth + 2 * bevel - 1.6), bevel + rim, sx, 0.4), ink)
    return add(parent, slabGeo(pts, z, depth, bevel, sx), material)
  }

  // ------------------------------------------------ body (hovers as one piece)
  const body = new Group()
  group.add(body)

  const torso: Pts = [[-28, 30], [28, 30], [37, 18], [36, -12], [25, -29], [10, -35], [-10, -35], [-25, -29], [-36, -12], [-37, 18]]
  inked(body, torso, 8, 20, 2.5, frost)

  const hot0: BufferGeometry[] = []
  const glints: BufferGeometry[] = []
  const embers: BufferGeometry[] = []

  for (const s of [-1, 1]) {
    // Pectoral armour, the brightest ice on the hull.
    const pec: Pts = [[5, 26], [27, 27], [34, 15], [33, -11], [22, -26], [7, -30]]
    inked(body, pec, 31, 3.5, 1.8, iceWhite, s, 1.1)
    // Vents with a glow deep inside.
    for (const y of [7, 1.5, -4]) {
      add(body, stripGeo(s * 17, y + 1.2, s * 30, y - 0.6, 2.8, 39.4, 0.8), ink)
      hot0.push(stripGeo(s * 18.5, y + 1, s * 28.5, y - 0.4, 0.9, 39.9, 0.4))
    }
    glints.push(stripGeo(s * 8, 27.8, s * 26, 28.6, 0.9, 39.2))
    glints.push(stripGeo(s * 34.6, 13, s * 33.8, -8, 0.8, 38))

    // Crown of ice spikes: two tall ones flanking the head, two on the shoulders.
    add(body, spikeGeo(s * 18, 34, s * 33, 68, 11.5, 18), ink)
    add(body, spikeGeo(s * 18, 34, s * 32, 66, 9, 21), iceWhite)
    glints.push(stripGeo(s * 21, 41, s * 30, 60, 0.8, 27.9))
    add(body, spikeGeo(s * 33, 25, s * 54, 47, 8.5, 18), ink)
    add(body, spikeGeo(s * 33, 25, s * 52, 45, 6.6, 21), ice)
    glints.push(stripGeo(s * 37, 31, s * 48, 42, 0.7, 26.3))

    // Stubby dangling legs with hover pads.
    add(body, ballGeo(6.5, s * 16, -31, 18), deep)
    inked(body, [[11, -32], [23, -34], [27, -49], [15, -50]], 10, 9, 2, steel, s)
    inked(body, [[10, -48], [31, -48], [34, -55], [8, -56]], 12, 10, 2.2, ice, s)
    embers.push(stripGeo(s * 10, -57.4, s * 33, -56.6, 0.9, 31))
    hot0.push(stripGeo(s * 13, -58.6, s * 29, -58.6, 1.3, 20, 3))
  }

  // Belly plate and its status bar.
  inked(body, [[-13, -24], [13, -24], [9, -33], [-9, -33]], 30, 3, 1.5, steel, 1, 1)
  hot0.push(stripGeo(-7, -28.2, 7, -28.2, 1.2, 37))
  embers.push(stripGeo(-22, -31.5, -11, -36.6, 0.8, 34), stripGeo(22, -31.5, 11, -36.6, 0.8, 34))

  // Chest core: a deep well, a faceted bezel and the hourglass in front.
  const CORE_Y = -4
  add(body, discGeo(18.8, 9, 0, CORE_Y, 35, 16), deep)
  add(body, ringGeo(20.6, 1.6, 0, CORE_Y, 39, 16, 4), ink)
  add(body, ringGeo(17.4, 2.6, 0, CORE_Y, 40.4, 16, 6), iceWhite)
  hot0.push(ringGeo(14.3, 1.05, 0, CORE_Y, 41.8, 32, 4))
  glints.push(stripGeo(-12, CORE_Y + 13.6, 12, CORE_Y + 13.6, 0.7, 43.2))

  // Hood and head: a capsule pod with a dark visor.
  inked(body, [[-18, 37], [18, 37], [14, 47], [-14, 47]], 16, 9, 2, steel)
  add(body, ringGeo(7, 1.6, 0, 44, 30, 10, 4), deep)
  inked(body, roundRect(0, 30.5, 25, 11, 8), 23, 11, 2.5, ice)
  add(body, slabGeo(roundRect(0, 30, 20.5, 7, 6), 38.5, 2, 1), visor)
  glints.push(stripGeo(-16, 41.4, 16, 41.4, 0.9, 40.2))
  glints.push(stripGeo(-17, 34.6, -9, 35.4, 0.6, 43.4))

  for (const g of glints) add(body, g, glint)
  for (const g of embers) add(body, g, ember)
  body.add(fused(hot0, hot))

  // Angry eyes, squinting into the timeout.
  const eyes = new Group()
  eyes.position.set(0, 30.5, 43)
  body.add(eyes)
  const eyeL: Pts = [[-16.5, 3.2], [-5, -0.3], [-5.4, -3.6], [-15.5, -0.4]]
  eyes.add(fused([slabGeo(eyeL, 0, 0.6, 0.6), slabGeo(eyeL, 0, 0.6, 0.6, -1)], hot))

  // ------------------------------------------------ turret ring: where the streams leave
  const turret = new Group()
  turret.position.set(0, CORE_Y, 0)
  body.add(turret)
  const prong: Pts = [[18.5, -3.2], [24, -2.4], [28.5, 0], [24, 2.4], [18.5, 3.2]]
  const tips: BufferGeometry[] = []
  for (const k of [0, 1, 2, 3]) {
    const a = k * Math.PI / 2
    const geo = slabGeo(prong, 41.5, 1.8, 1)
    geo.rotateZ(a)
    add(turret, geo, k === 3 ? steel : iceWhite)
    const tipGeo = discGeo(1.5, 1, 26.2, 0, 45.6, 8)
    tipGeo.rotateZ(a)
    if (k === 0 || k === 2) tips.push(tipGeo)
    else if (k === 1) add(turret, tipGeo, ink)
    else tipGeo.dispose()
  }
  const tipsMesh = fused(tips, tip)
  turret.add(tipsMesh)
  // The third stream only flows past half health: its nozzle sits at -90° in model space (sim +90°, Y flipped).
  const thirdGeo = discGeo(1.5, 1, 26.2, 0, 45.6, 8)
  thirdGeo.rotateZ(-Math.PI / 2)
  const third = new Mesh(thirdGeo, tip)
  third.userData.dynamic = true
  turret.add(third)

  // ------------------------------------------------ the hourglass
  const hourglass = new Group()
  hourglass.position.set(0, CORE_Y, 46)
  hourglass.scale.setScalar(0.9)
  body.add(hourglass)
  add(hourglass, new CylinderGeometry(8.6, 8.6, 2.4, 8).translate(0, 10.8, 0), steel)
  add(hourglass, new CylinderGeometry(8.6, 8.6, 2.4, 8).translate(0, -10.8, 0), steel)
  add(hourglass, new CylinderGeometry(9.6, 9.6, 0.8, 8).translate(0, 12.3, -1), ink)
  add(hourglass, new CylinderGeometry(9.6, 9.6, 0.8, 8).translate(0, -12.3, -1), ink)
  for (const s of [-1, 1]) add(hourglass, new CylinderGeometry(0.9, 0.9, 20, 6).translate(s * 7.9, 0, 0), iceWhite)
  add(hourglass, stripGeo(-6, 11.6, 6, 11.6, 0.6, 3.2), glintLit)

  const NECK = 0.5
  const H = 8.6
  const coneGeo = () => {
    const geo = new ConeGeometry(6, H, 14)
    geo.rotateX(Math.PI)
    geo.translate(0, H / 2, 0)
    return geo
  }
  const chambers = [new Group(), new Group()] as const
  chambers[1].rotation.z = Math.PI
  const piles = chambers.map((chamber) => {
    hourglass.add(chamber)
    const pile = new Mesh(coneGeo(), sand)
    pile.userData.dynamic = true
    chamber.add(pile)
    return pile
  })
  const stream = new Mesh(new CylinderGeometry(0.55, 0.55, 1, 6).translate(0, -0.5, 0), sand)
  stream.userData.dynamic = true
  hourglass.add(stream)
  const bulb = new LatheGeometry(
    [[6, 10.2], [7, 8], [6.7, 4], [3, 1.4], [1.1, 0], [3, -1.4], [6.7, -4], [7, -8], [6, -10.2]].map(([r, y]) => new Vector2(r, y)),
    18
  )
  const shell = new Mesh(bulb, glass)
  shell.userData.dynamic = true
  shell.renderOrder = 1
  hourglass.add(shell)

  // ------------------------------------------------ arms and pincers
  interface Arm { side: number, arm: Group, claw: Group, upper: Group, lower: Group }
  const arms: Arm[] = [-1, 1].map((s) => {
    const arm = new Group()
    arm.position.set(s * 30, 15, 0)
    arm.scale.setScalar(0.9)
    body.add(arm)
    add(arm, ballGeo(7, 0, 0, 24), deep)
    inked(arm, [[-3, 4], [6, 6], [22, -6], [18, -13], [-2, -5]], 18, 8, 2, steel, s)
    add(arm, ballGeo(5.5, s * 20, -10, 25), deep)
    inked(arm, [[15, -5], [25, -8], [27, -21], [19, -27], [12, -16]], 20, 10, 2.2, ice, s)
    // Shoulder pauldron, in front of the joint.
    inked(arm, [[-8, 9], [8, 13], [18, 5], [15, -7], [3, -9], [-8, -3]], 30, 6, 2.2, iceWhite, s)
    add(arm, stripGeo(s * -5, 10.4, s * 8, 14.4, 0.8, 42.6), glintLit)
    add(arm, stripGeo(s * 4, -10.6, s * 15, -8.4, 0.8, 41.6), emberLit)

    const claw = new Group()
    claw.position.set(s * 22, -24, 0)
    arm.add(claw)
    const hex: Pts = [0, 1, 2, 3, 4, 5].map((k) => {
      const a = (k * 60 + 30) * Math.PI / 180
      return [Math.cos(a) * 9, Math.sin(a) * 9] as const
    })
    inked(claw, hex, 24, 8, 2, ice, s)
    add(claw, ringGeo(4.3, 1, 0, 0, 36.6, 10, 4), ink)
    const light = fused([discGeo(3.4, 1, 0, 0, 37, 10)], hot)
    claw.add(light)

    const jaw = (pivotX: number, pivotY: number, pts: Pts, z: number, depth: number, material: Material, edge: number) => {
      const g = new Group()
      g.position.set(s * pivotX, pivotY, 0)
      claw.add(g)
      inked(g, pts, z, depth, 1.8, material, s)
      // Orange underside glint along the cutting edge.
      const first = pts[edge]
      const second = pts[edge + 2]
      if (first && second) add(g, stripGeo(s * first[0], first[1], s * second[0], second[1], 0.8, z + depth + 4), emberLit)
      return g
    }
    // Big outer hook sweeping down and in, short inner hook curling up: a crab's pincer.
    const upperPts = crescent(-4, -12, 17, 78, -160, 11, 1, 9, 0, -2)
    const lowerPts = crescent(-7, -8, 10, -15, -168, 7.5, 1, 7, -2, -6)
    const upper = jaw(0, -2, upperPts, 22, 8, iceWhite, 14)
    const lower = jaw(-2, -6, lowerPts, 21, 7, frost, 10)
    return { side: s, arm, claw, upper, lower }
  })

  // ------------------------------------------------ animation
  const scratch = new Color()

  return {
    group,
    update(boss: Boss, _time: number) {
      const age = boss.age
      const rage = clamp01(1 - boss.hp / Math.max(1, boss.maxHp))
      const pouring = boss.volley % 2 === 0
      const timer = Math.max(0, boss.timer)
      // e: how exposed the timeout pose is; w: the restart windup.
      const e = pouring ? 0 : smooth((PAUSE - timer) / 0.35)
      const w = pouring ? 0 : smooth((WINDUP - timer) / WINDUP)
      const x = e * (1 - w)

      // Glow: orange (hotter with rage) while pouring, timeout green-cyan when exposed, flickering white in the windup.
      scratch.copy(ORANGE).lerp(RAGE_ORANGE, rage * 0.7).lerp(TIMEOUT, x)
      if (w > 0) scratch.lerp(WHITE, w * (0.35 + 0.35 * Math.sin(age * 46)))
      hot.color.copy(scratch)

      // Hover: a 1.2 s bob, sagging and slumping toward the viewer while timed out.
      const hover = Math.sin(age * TAU / 1.2)
      body.position.y = hover * 1.7 * (1 - 0.6 * x) - 3.5 * x
      body.rotation.z = Math.sin(age * 1.3) * 0.03 * (1 - x) + rage * 0.02 * Math.sin(age * 23) * (pouring ? 1 : 0)
      body.rotation.x = 0.1 * x

      // Eyes: angry while pouring, heavy-lidded when timed out, flaring at the restart.
      const squint = mix(mix(1 + 0.08 * Math.sin(age * 9), 0.32, e), 1.3, w)
      eyes.scale.set(1, squint, 1)
      eyes.position.y = 30.5 - 1.2 * x

      // Turret: aimed at sim angle age·(1.6 + rage), Y flipped; retracted while timed out.
      turret.rotation.z = -age * (1.6 + rage)
      turret.scale.setScalar(1 - 0.2 * x)
      const shot = pouring && boss.timer > 0 ? 1 - (age * 14 - Math.floor(age * 14)) : 0
      tip.color.copy(pouring ? scratch : SPENT).lerp(WHITE, shot * 0.85)
      if (!pouring) tip.color.lerp(scratch, w)
      third.visible = rage > 0.5

      // Hourglass: a quarter turn per volley, sand draining while it pours.
      const rot = dialRotation(boss)
      hourglass.rotation.z = -rot
      const f = pouring ? clamp01(1 - timer / POUR) : 1
      const last = pouring ? boss.volley : boss.volley - 1
      const aDrains = ((last % 4) + 4) % 4 === 0
      const amounts = aDrains ? [1 - f, f] : [f, 1 - f]
      const aOnTop = Math.cos(rot) > 0
      piles.forEach((pile, i) => {
        const amount = amounts[i] ?? 0
        pile.visible = amount > 0.01
        const onTop = (i === 0) === aOnTop
        if (onTop) {
          const k = Math.sqrt(amount)
          pile.position.y = NECK
          pile.scale.set(k, k, k)
        } else {
          pile.position.y = NECK + H * (1 - amount)
          pile.scale.set(1, Math.max(0.001, amount), 1)
        }
      })
      const flowing = pouring && f < 0.995 && Math.abs(Math.cos(rot)) > 0.9
      stream.visible = flowing
      if (flowing) {
        stream.rotation.z = aOnTop ? 0 : Math.PI
        stream.scale.set(0.8 + 0.35 * Math.sin(age * 61), NECK + H * (1 - f) + 0.5, 0.8 + 0.35 * Math.sin(age * 61))
      }
      sand.color.copy(SAND).lerp(SAND_TIMEOUT, x).lerp(WHITE, 0.12 * shot)

      // Arms and pincers: snapping while pouring, hanging shut in the timeout, spread wide before the restart.
      for (const { side, arm, claw, upper, lower } of arms) {
        const phase = age * TAU * 1.75 + (side > 0 ? 0 : Math.PI)
        const raise = mix(mix(0.06 + 0.05 * Math.sin(phase), -0.2 + 0.03 * Math.sin(age * 1.7), e), 0.2, w)
        arm.rotation.z = side * raise
        claw.rotation.z = side * mix(mix(-0.1 + 0.07 * Math.sin(phase + 0.8), -0.34, e), 0.04, w)
        const snap = Math.pow(0.5 + 0.5 * Math.sin(age * TAU * 3.5 + (side > 0 ? 0 : 1.3)), 3)
        const open = mix(mix(0.1 + 0.6 * snap + 0.25 * rage * snap, 0.02, e), 0.95 + 0.06 * Math.sin(age * 50), w)
        upper.rotation.z = side * open * 0.3
        lower.rotation.z = -side * open * 0.3
      }
    }
  }
}
