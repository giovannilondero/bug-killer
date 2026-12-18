/**
 * 2FA: a navy titanium padlock on stubby legs, winding itself up with a key on
 * each side. A keypad types its code, the keyhole breathes lilac, and in phase
 * two the shackle pops loose and swings open toward the viewer.
 */
import { CatmullRomCurve3, Color, CylinderGeometry, Group, TubeGeometry, Vector3, type Mesh, type MeshBasicMaterial } from "three"
import type { Boss, BossModel } from "./boss-model.ts"
import {
  FROST,
  GLASS,
  ICE,
  INK,
  NAVY,
  ORANGE,
  STEEL,
  TAU,
  angryEye,
  approach,
  blink,
  chamfer,
  halo,
  inked,
  live,
  lum,
  mirror,
  put,
  rivets,
  rod,
  rounded,
  slab,
  slits,
  std,
  strip,
  stud,
} from "./trio.ts"

const VIOLET = 0xb46bff
const LILAC = 0xe2b8ff
const FURY = 0xff3d9a
const DIM = 0x2a2350

const BODY = rounded(78, 62, 12, 0, -8)
const BOOT = [12, -55, 34, -55, 31, -46, 15, -46]

/** A keyhole: a round head over a tapering slot, centred on the round part. */
const keyhole = (r: number, slot: number, bottom: number, cx: number, cy: number): number[] => {
  const out: number[] = [cx + slot, cy + bottom]
  const a0 = -Math.PI / 2 + Math.asin(Math.min(0.95, (slot * 0.6) / r))
  const a1 = a0 + TAU - 2 * (a0 + Math.PI / 2)
  for (let i = 0; i <= 16; i++) {
    const a = a0 + ((a1 - a0) * i) / 16
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
  }
  out.push(cx - slot, cy + bottom)
  return out
}

/** The U of the shackle, from its left leg, in shackle space. */
const shacklePath = (): CatmullRomCurve3 => {
  const pts: Vector3[] = [new Vector3(0, -12, 0), new Vector3(0, 6, 0)]
  for (let i = 0; i <= 14; i++) {
    const a = Math.PI - (i / 14) * Math.PI
    pts.push(new Vector3(21 + Math.cos(a) * 21, 24 + Math.sin(a) * 21, 0))
  }
  pts.push(new Vector3(42, 6, 0), new Vector3(42, -12, 0))
  return new CatmullRomCurve3(pts, false, "centripetal")
}

export function createBoss(): BossModel {
  const ink = std(INK, 0.85, 0)
  const navy = std(NAVY, 0.5, 0.3)
  const deep = std(0x1d3560, 0.45, 0.3)
  const steel = std(STEEL, 0.4, 0.35)
  const ice = std(ICE, 0.35, 0.2)
  const frost = std(FROST, 0.3, 0.12)
  const glass = std(GLASS, 0.15, 0.5)
  const chrome = std(0xa9d2ea, 0.22, 0.55)
  const studs = std(0xb4ecff, 0.3, 0.45)
  const violet = lum(VIOLET)
  const orange = lum(ORANGE)
  const glint = lum(0xeafcff)

  const group = new Group()
  const body = new Group()
  group.add(body)

  // ---- legs
  for (const s of [-1, 1] as const) {
    const boot = s > 0 ? BOOT : mirror(BOOT)
    inked(body, boot, 1, 1, 2.6, ink)
    put(body, slab(boot, 4, 1.5, 1.2), ice, 0, 0, 2)
    put(body, strip([s * 14, -54.6, s * 32, -54.6], 1.2), orange, 0, 0, 9.2)
    put(body, slab(chamfer(16, 12, 3, s * 22, -41), 5, 1.4), navy, 0, 0, 4)
    slits(body, s * 22, -41, 2, 9, 3.2, 1.1, 11.2, violet)
  }

  // ---- the lock body
  inked(body, BODY, 4, 2, 3.4, ink)
  put(body, slab(BODY, 18, 3, 1.6), deep, 0, 0, 6)
  put(body, slab(rounded(66, 6, 2.5, 0, 18.5, 2), 0.5, 0.7, 0.5), frost, 0, 0, 30)
  put(body, slab(chamfer(7, 46, 2, 33.5, -12), 0.4, 0.6, 0.4), navy, 0, 0, 30)
  put(body, slab(chamfer(7, 46, 2, -33.5, -12), 0.4, 0.6, 0.4), ice, 0, 0, 30)
  rivets(body, [-33, 18, 33, 18, -32, -36, 32, -36], 30, studs, 1.4)
  slits(body, -33.5, -16, 4, 4, 3.2, 1, 31.6, violet)
  slits(body, 33.5, -16, 4, 4, 3.2, 1, 31.6, violet)

  // ---- face plate, visor, keypad, keyhole
  const face = [-27, -36, 27, -36, 29, 3, -29, 3]
  inked(body, face, 29.4, 1, 1.6, ink)
  put(body, slab(face, 2, 1.2, 1), frost, 0, 0, 30)
  put(body, slab([-27, -35, -1, -35, -1, 2, -28.5, 2], 0.2, 0.3, 0.2), ice, 0, 0, 34.4)
  put(body, slab(chamfer(56, 16, 4.5, 0, 11.5), 1.6, 1.2, 1), steel, 0, 0, 30)
  put(body, slab(chamfer(48, 10.5, 3, 0, 11.5), 0.3, 0.5, 0.4), glass, 0, 0, 33.8)

  const capPos: number[] = []
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const x = -12.75 + col * 8.5
      const y = -3.5 - row * 6.2
      capPos.push(x, y)
      put(body, slab(chamfer(6.4, 4.6, 1.3, x, y), 0.6, 0.6, 0.5), navy, 0, 0, 34.4)
    }
  }
  const capMat = lum(LILAC)
  const cap = live(put(body, slab(chamfer(6.4, 4.6, 1.3), 0.2, 0.4, 0.3), capMat, 0, 0, 36.2))

  put(body, slab(keyhole(8.6, 6.2, -14, 0, -22), 0.3, 0.4, 0.4), ink, 0, 0, 34.2)
  const holeMat = lum(LILAC)
  const hole = live(put(body, slab(keyhole(5.6, 3.6, -11.5, 0, -22), 0.2, 0.3, 0.2), holeMat, 0, 0, 35.2))
  const holeGlow = halo(22, VIOLET, 0.7, 0.9, 1.2)
  holeGlow.position.set(0, -26, 36.5)
  body.add(holeGlow)

  // Two factor lights on the brow: one lit, then both screaming.
  const ledMats = [lum(VIOLET), lum(DIM)]
  for (let i = 0; i < 2; i++) {
    put(body, stud(2.6, 1, 8), ink, -5 + i * 10, 18.5, 30.5)
    live(put(body, stud(1.8, 1.4, 8), ledMats[i]!, -5 + i * 10, 18.5, 31.3))
  }

  // The first factor broke something.
  const crackMat = lum(FURY)
  const crack = live(put(body, strip([-27, -6, -22, -10, -24, -16, -19, -22, -21, -27], 0.8), crackMat, 0, 0, 34.7))

  // ---- eyes and brows
  const eyeMats = [lum(VIOLET), lum(VIOLET)]
  const eyes: Mesh[] = []
  const brows: Mesh[] = []
  for (const s of [-1, 1] as const) {
    eyes.push(live(put(body, slab(angryEye(12, 6, 2.4, s), 0.2, 0.25, 0.2), eyeMats[s < 0 ? 0 : 1]!, s * 11, 11, 34.6)))
    const brow = live(put(body, slab(chamfer(14, 2.6, 0.8), 0.6, 0.5, 0.4), navy, s * 11, 15.4, 35))
    brow.rotation.z = s * -0.2
    brows.push(brow)
  }
  const eyeGlow = halo(24, VIOLET, 0.4, 1.3, 0.45)
  eyeGlow.position.set(0, 11, 36)
  body.add(eyeGlow)

  // ---- shackle, pivoting on its left leg
  const shackle = new Group()
  shackle.position.set(-21, 19, 16)
  group.add(shackle)
  const curve = shacklePath()
  put(shackle, new TubeGeometry(curve, 56, 6.4, 8, false), chrome, 0, 0, 0)
  const outline = new TubeGeometry(curve, 40, 8.2, 8, false)
  put(shackle, outline, ink, 0, 0, -2.6)
  for (const x of [0, 42]) {
    put(shackle, new CylinderGeometry(8, 8, 4, 10), steel, x, 3, 0)
    put(shackle, new CylinderGeometry(7.4, 8, 1.4, 10), frost, x, 5.6, 0)
  }
  // Glints along the bend.
  const bend: number[] = []
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * 0.92 - (i / 8) * Math.PI * 0.42
    bend.push(21 + Math.cos(a) * 21.5, 24 + Math.sin(a) * 21.5)
  }
  put(shackle, strip(bend, 1.6), glint, -1.2, 0.4, 6.5)
  put(shackle, strip([-1.6, -4, -1.6, 18], 1.2), glint, 0, 0, 6.5)

  // Where the shackle's right leg was locked.
  const socketMat = lum(LILAC)
  const socket = live(put(body, stud(4, 0.6, 10), socketMat, 21, 22, 30.6))
  const socketGlow = halo(14, VIOLET, 0.9)
  socketGlow.position.set(21, 24, 32)
  body.add(socketGlow)

  // ---- windup keys
  const bows: Group[] = []
  for (const s of [-1, 1] as const) {
    const key = new Group()
    key.position.set(s * 40, -8, 17)
    group.add(key)
    put(key, stud(5, 3, 8), navy, 0, 0, -1.5).rotation.y = Math.PI / 2
    put(key, rod(2.3, 14, 8), chrome, s * 7, 0, 0)
    put(key, rod(3.2, 2.2, 8), steel, s * 12, 0, 0)
    const bow = new Group()
    bow.position.set(s * 19.5, 0, 0)
    key.add(bow)
    bows.push(bow)
    const loop = (cy: number) => {
      const outer: number[] = []
      const inner: number[] = []
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU
        outer.push(Math.cos(a) * 5.4, cy + Math.sin(a) * 6.6)
        inner.push(Math.cos(-a) * 2.2, cy + Math.sin(-a) * 2.8)
      }
      put(bow, slab(outer, 1.4, 1, 0.8, [inner]), chrome, 0, 0, -1.7)
    }
    loop(6.4)
    loop(-6.4)
    put(bow, slab(chamfer(6, 6, 1.6), 1.6, 1, 0.8), steel, 0, 0, -1.8)
  }

  const violetC = new Color(VIOLET)
  const lilacC = new Color(LILAC)
  const furyC = new Color(FURY)
  const dimC = new Color(DIM)
  const eyeGlowMat = eyeGlow.material as MeshBasicMaterial
  const holeGlowMat = holeGlow.material as MeshBasicMaterial
  const socketGlowMat = socketGlow.material as MeshBasicMaterial
  let open = 0
  let last = Number.NaN

  return {
    group,
    update(boss: Boss, time: number) {
      const t = time
      const dt = Number.isNaN(last) ? 1 : Math.min(0.25, Math.max(0, t - last))
      last = t
      const angry = boss.phase === 2
      open = approach(open, angry ? 1 : 0, 5, dt)
      const rage = open

      // Waddle on the stubby legs; shudder once unlocked.
      body.position.z = Math.abs(Math.sin(t * 2.6)) * 1.2
      body.rotation.z = Math.sin(t * 1.3) * 0.02
      body.position.x = Math.sin(t * 43) * 0.35 * rage

      // Shackle: pops up off its seat and swings toward the viewer.
      const strain = Math.sin(t * 9) * 0.04 * rage
      shackle.position.y = 19 + 5 * rage + body.position.z * 0.5
      shackle.position.x = -21 + body.position.x
      shackle.rotation.y = -0.95 * rage
      shackle.rotation.z = 0.14 * rage + strain
      socket.visible = rage > 0.2
      socketMat.color.lerpColors(dimC, lilacC, rage * (0.7 + 0.3 * Math.sin(t * 8)))
      socketGlowMat.opacity = rage * (0.7 + 0.3 * Math.sin(t * 8))

      // Keys wind round; twice as fast when angry.
      const speed = 3.2 + rage * 3.6
      for (let i = 0; i < 2; i++) {
        const bow = bows[i]!
        bow.rotation.x = (i === 0 ? -1 : 1) * (t * speed + i * 1.3)
      }

      // Eyes: violet, turning hot pink-red as the lock breaks.
      const lid = blink(t, 3.1)
      for (let i = 0; i < 2; i++) {
        eyes[i]!.scale.y = lid
        eyeMats[i]!.color.lerpColors(violetC, furyC, rage)
        brows[i]!.rotation.z = (i === 0 ? -1 : 1) * -(0.2 + rage * 0.25)
        brows[i]!.position.y = 15.4 - rage * 1.2
      }
      eyeGlowMat.color.lerpColors(violetC, furyC, rage)
      eyeGlowMat.opacity = 0.75 + 0.25 * Math.sin(t * 4)

      // The keyhole breathes like the core it is.
      const pulse = 0.65 + 0.35 * Math.sin(t * (angry ? 7 : 3))
      holeMat.color.lerpColors(violetC, lilacC, pulse)
      holeGlowMat.opacity = pulse
      hole.position.z = 35.2 + pulse * 0.2

      // The keypad types a code, one key at a time.
      const step = Math.floor(t * (angry ? 9 : 4)) % 11
      if (step < 8) {
        cap.visible = true
        const k = (step * 5) % 8
        cap.position.x = capPos[k * 2]!
        cap.position.y = capPos[k * 2 + 1]!
        capMat.color.lerpColors(lilacC, furyC, rage)
      } else cap.visible = false

      // Factor lights.
      ledMats[0]!.color.lerpColors(violetC, furyC, rage)
      const second = angry ? (Math.sin(t * 12) > 0 ? 1 : 0.3) : 0
      ledMats[1]!.color.lerpColors(dimC, furyC, second)
      crack.visible = angry
      crackMat.color.lerpColors(furyC, lilacC, 0.5 + 0.5 * Math.sin(t * 15))
    },
  }
}
