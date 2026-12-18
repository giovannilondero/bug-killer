/**
 * Crash: a squat ice-titanium brute, its breastplate split by a neon lime
 * lightning crack, pounding outward with two block fists and glitching harder
 * the closer it gets to going down.
 */
import { Color, Group, type Mesh, type MeshBasicMaterial } from "three"
import type { Boss, BossModel } from "./boss-model.ts"
import {
  FROST,
  GLASS,
  ICE,
  INK,
  NAVY,
  ORANGE,
  STEEL,
  add,
  angryEye,
  blink,
  chamfer,
  halo,
  hash,
  inked,
  live,
  lum,
  mirror,
  put,
  rivets,
  rod,
  shift,
  slab,
  slits,
  std,
  strip,
  stud,
} from "./trio.ts"

const LIME = 0xb8ff2c
const LIME_HOT = 0xf0ffc0
const LIME_DIM = 0x5f9a10

/** The lightning crack down the breastplate. */
const BOLT = [2, 8, -7, -15, -1, -15, -6, -34, 10, -9, 4, -9, 10, 8]
const HULL = [-22, -38, 22, -38, 38, -15, 34, 26, 19, 41, -19, 41, -34, 26, -38, -15]
const CHEST = [-24, -30, 0, -37, 24, -30, 26, 10, -26, 10]
const PAULDRON = [22, 18, 46, 10, 50, 28, 40, 41, 22, 38]
const BOOT = [10, -58, 36, -58, 32, -48, 14, -48]

export function createBoss(): BossModel {
  const ink = std(INK, 0.85, 0)
  const navy = std(NAVY, 0.55, 0.25)
  const steel = std(STEEL, 0.45, 0.3)
  const ice = std(ICE, 0.36, 0.2)
  const frost = std(FROST, 0.3, 0.12)
  const glass = std(GLASS, 0.18, 0.5)
  const studs = std(0xb4ecff, 0.3, 0.45)
  const lime = lum(LIME)
  const orange = lum(ORANGE)

  const group = new Group()
  const body = new Group()
  group.add(body)

  // ---- legs and boots, under everything
  for (const s of [-1, 1] as const) {
    const boot = s > 0 ? BOOT : mirror(BOOT)
    inked(body, boot, 1, 1, 2.6, ink)
    put(body, slab(boot, 5, 1.6, 1.2), ice, 0, 0, 2)
    put(body, slab(chamfer(18, 4, 1.5, s * 23, -50), 0.6, 0.6, 0.4), frost, 0, 0, 10)
    put(body, strip([s * 12, -57.6, s * 34, -57.6], 1.3), orange, 0, 0, 10.4)
    put(body, slab(chamfer(14, 12, 3, s * 20, -43), 5, 1.4), navy, 0, 0, 4)
    put(body, stud(3.2, 2.2, 8), steel, s * 20, -42, 12)
    put(body, slab(chamfer(8, 2, 0.8, s * 20, -47.5), 0.3, 0.3, 0.2), lime, 0, 0, 12)
  }
  put(body, slab(chamfer(46, 9, 3, 0, -38), 6, 1.5), navy, 0, 0, 7)

  // ---- hull
  inked(body, HULL, 6, 2, 3.2, ink)
  put(body, slab(HULL, 14, 2.5, 1.5), steel, 0, 0, 8)
  put(body, slab([-30, 25, 30, 25, 18, 38.5, -18, 38.5], 0.6, 0.8, 0.6), frost, 0, 0, 27)
  put(body, slab([24, -33, 35.5, -15, 32, 22, 27, 22], 0.5, 0.6, 0.4), navy, 0, 0, 27)
  put(body, slab([-35.5, -15, -24, -33, -27, 22, -32, 22], 0.5, 0.6, 0.4), ice, 0, 0, 27)
  slits(body, -31, -2, 3, 6, 3.4, 1.2, 29, lime, 0.6)
  slits(body, 31, -2, 3, 6, 3.4, 1.2, 29, lime, -0.6)
  rivets(body, [-30, 18, 30, 18, -20, -34, 20, -34], 28.4, studs, 1.3)

  // ---- breastplate and its crack
  inked(body, CHEST, 26.5, 1, 1.8, ink)
  put(body, slab(CHEST, 3, 1.5, 1.2), frost, 0, 0, 27)
  put(body, slab([-24, 8, -2, 8, -3, -34, -22, -29], 0.3, 0.4, 0.3), ice, 0, 0, 33)
  rivets(body, [-20, 4, 20, 4, -18, -26, 18, -26], 33.6, studs, 1.2)
  inked(body, BOLT, 33.2, 0.6, 1.8, ink)
  const boltMat = lum(LIME)
  const boltMesh = live(put(body, slab(BOLT, 0.4, 0.5, 0.2), boltMat, 0, 0, 34.3))
  const coreMat = lum(LIME_HOT)
  live(put(body, slab(shift([1, 0, -2.5, -8, 3, -8], 0, -4), 0.2, 0.2, 0.1), coreMat, 0, 0, 35.6))
  // Hairline fractures running off the bolt.
  const crackMat = lum(LIME)
  for (const line of [
    [10, 8, 15, 5, 19, 7, 24, 3],
    [-7, -15, -13, -11, -16, -14, -22, -12],
    [-6, -34, -10, -30, -14, -31],
    [10, -9, 16, -14, 19, -21],
  ]) live(put(body, strip(line, 0.8), crackMat, 0, 0, 33.9))
  const glow = halo(26, LIME, 0.55, 0.8, 1.2)
  glow.position.set(1, -12, 36)
  body.add(glow)

  // ---- pauldrons
  for (const s of [-1, 1] as const) {
    const p = s > 0 ? PAULDRON : mirror(PAULDRON)
    inked(body, p, 24, 2, 3, ink)
    put(body, slab(p, 6, 2, 1.5), ice, 0, 0, 26)
    const cap = [24, 31, 42, 27, 47, 29, 39, 39.5, 24, 37]
    put(body, slab(s > 0 ? cap : mirror(cap), 0.4, 0.6, 0.4), frost, 0, 0, 36)
    slits(body, s * 36, 19, 3, 9, 3, 1.1, 36.3, lime, s * -0.8)
    rivets(body, [s * 26, 22, s * 44, 14], 36, studs, 1.2)
    // A chip knocked out of the shoulder.
    put(body, strip([s * 30, 38, s * 33, 34, s * 31, 30], 0.7), lime, 0, 0, 37)
  }

  // ---- head: heavy brow over a dark glass visor
  const head = new Group()
  body.add(head)
  inked(head, chamfer(42, 22, 6, 0, 32), 28, 2, 2.6, ink)
  put(head, slab(chamfer(42, 22, 6, 0, 32), 7, 2, 1.2), ice, 0, 0, 30)
  put(head, slab(chamfer(33, 10.5, 3, 0, 30.5), 0.4, 0.6, 0.5), glass, 0, 0, 41.2)
  put(head, slab([-22, 37, -3, 34.6, 3, 34.6, 22, 37, 22.5, 43.5, -22.5, 43.5], 1.2, 1, 0.8), frost, 0, 0, 42.6)
  put(head, slab([-10, 41.5, -7, 41.5, -5, 53, -8, 54], 1.2, 0.6, 0.5), navy, 0, 0, 38)
  live(put(head, stud(1.8, 1.6, 6), lime, -6.5, 53.5, 41))
  const eyeL = lum(LIME)
  const eyeR = lum(LIME)
  const eyes: Mesh[] = []
  for (const s of [-1, 1] as const) {
    const e = live(put(head, slab(angryEye(11, 6, 2.6, s), 0.2, 0.25, 0.2), s < 0 ? eyeL : eyeR, s * 8.5, 30.5, 43.2))
    eyes.push(e)
  }
  const eyeGlow = halo(18, LIME, 0.4, 1.4, 0.5)
  eyeGlow.position.set(0, 30.5, 44.6)
  head.add(eyeGlow)
  // The visor took a hit too.
  put(head, strip([11, 35, 13.5, 31.5, 12, 28], 0.5), frost, 0, 0, 43)

  // ---- fists: each on its own shoulder pivot
  const fists: Group[] = []
  for (const s of [-1, 1] as const) {
    const fist = new Group()
    fist.position.set(s * 37, 4, 16)
    group.add(fist)
    fists.push(fist)
    put(fist, stud(5.5, 4, 8), navy, 0, 0, 0)
    const arm = put(fist, rod(3.6, 14, 6), steel, s * 7, -5, 4)
    arm.rotation.z = s * -0.55
    const cuff = chamfer(16, 12, 3, s * 12, -10)
    inked(fist, cuff, 1, 2, 2, ink)
    put(fist, slab(cuff, 7, 1.5), navy, 0, 0, 2)
    put(fist, strip([s * 6, -13, s * 18, -13], 1.1), lime, 0, 0, 12.2)
    const block = chamfer(26, 24, 6.5, s * 16, -16)
    inked(fist, block, 0, 2, 3, ink)
    put(fist, slab(block, 13, 2.6, 1.6), ice, 0, 0, 1)
    // Fingers curled on top, thumb wrapped round the inside.
    for (const [fx, fy] of [[-5.5, -9.5], [5.5, -9.5], [-5.5, -20], [5.5, -20]] as const) {
      put(fist, slab(chamfer(9.5, 8.5, 2.2, s * 16 + fx, fy), 1.4, 1.1, 0.6), frost, 0, 0, 19.2)
    }
    put(fist, slab(chamfer(7, 15, 2, s * 4.5, -19), 3, 1.2), steel, 0, 0, 14)
    put(fist, strip([s * 5, -28.5, s * 27, -28.5], 1.1), orange, 0, 0, 16.5)
    rivets(fist, [s * 26, -6, s * 26, -24], 19, studs, 1.1)
  }

  // ---- glitch: slices of signal tearing across the hull
  const bars: Mesh[] = []
  const barMats: MeshBasicMaterial[] = [add(0xff2bd6, 0.75), add(LIME, 0.7), add(0xffffff, 0.55)]
  for (const m of barMats) {
    const bar = live(put(group, strip([-58, 0, 58, 0], 2.2), m, 0, 0, 58))
    bar.visible = false
    bars.push(bar)
  }

  const dim = new Color(LIME_DIM)
  const hot = new Color(LIME_HOT)
  const base = new Color(LIME)
  const glowMat = glow.material as MeshBasicMaterial
  const eyeGlowMat = eyeGlow.material as MeshBasicMaterial

  return {
    group,
    update(boss: Boss, time: number) {
      const t = time
      const hurt = boss.maxHp > 0 ? 1 - Math.max(0, Math.min(1, boss.hp / boss.maxHp)) : 0

      // Breathing and a heavy sway.
      body.position.z = Math.sin(t * 2) * 0.7
      body.rotation.z = Math.sin(t * 0.9) * 0.015
      head.rotation.z = Math.sin(t * 1.3) * 0.035

      // The crack flickers like a failing tube.
      const flicker = 0.72 + 0.28 * Math.sin(t * 17) * Math.sin(t * 5.3)
      boltMat.color.lerpColors(dim, base, flicker)
      crackMat.color.lerpColors(dim, hot, flicker * 0.6)
      coreMat.color.lerpColors(base, hot, flicker)
      glowMat.opacity = flicker
      boltMesh.position.z = 34.3 + flicker * 0.3

      // Fists pound in turn, wind back, then slam outward.
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1
        const beat = t * 2.4 + (s > 0 ? 0 : Math.PI)
        const slam = Math.max(0, Math.sin(beat)) ** 6
        const wind = Math.max(0, -Math.sin(beat)) * 0.5
        const fist = fists[i]!
        fist.position.x = s * (37 + slam * 6 - wind * 4)
        fist.position.y = 4 + Math.sin(t * 1.7 + s) * 1.5 - slam * 2
        fist.position.z = 16 + wind * 6 - slam * 4
        fist.rotation.z = s * (slam * 0.18 - wind * 0.1)
        fist.rotation.y = s * slam * 0.22
      }

      // One eye steady, the other stutters.
      const open = blink(t, 2.4)
      eyes[0]!.scale.y = open
      const stutter = Math.sin(t * 31) > 0.6 - hurt * 0.4 ? 0.25 : open
      eyes[1]!.scale.y = stutter
      eyeR.color.copy(stutter < 0.5 ? dim : base)
      eyeL.color.copy(base)
      eyeGlowMat.opacity = 0.6 + 0.4 * flicker

      // Glitch bursts, more often as it breaks down.
      const g = Math.sin(t * 23) + Math.sin(t * 7.3)
      const threshold = 1.55 - hurt * 0.7
      const glitching = g > threshold
      const tick = Math.floor(t * 12)
      if (glitching) {
        const push = (g - threshold) * 7 * (hash(tick) > 0.5 ? 1 : -1)
        body.position.x = push
        head.position.x = -push * 0.6
        for (let i = 0; i < bars.length; i++) {
          const bar = bars[i]!
          bar.visible = true
          bar.position.y = -40 + hash(tick * 3 + i) * 90
          bar.position.x = (hash(tick * 5 + i) - 0.5) * 16
          bar.scale.set(0.4 + hash(tick * 7 + i) * 0.7, 0.6 + hash(tick + i * 11) * 1.4, 1)
        }
      } else {
        body.position.x = 0
        head.position.x = 0
        for (const bar of bars) bar.visible = false
      }
    },
  }
}
