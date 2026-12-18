/**
 * Undefined: an octagonal ring of eight faceted armour plates turning round a
 * molten void. Two plates never got a value and drift loose; a segmented
 * collar grinds over a lava seam; shards orbit through the gaps. Out of the
 * dark glare two red-orange eyes, one only sometimes defined, and a burning
 * question mark.
 */
import { Color, Group, IcosahedronGeometry, OctahedronGeometry, TorusGeometry, type Mesh, type MeshBasicMaterial } from "three"
import type { Boss, BossModel } from "./boss-model.ts"
import {
  AQUA,
  FROST,
  ICE,
  INK,
  NAVY,
  ORANGE,
  STEEL,
  TAU,
  angryEye,
  blink,
  halo,
  inked,
  live,
  lum,
  ngon,
  put,
  sector,
  slab,
  std,
  strip,
  stud,
} from "./trio.ts"

const PLATES = 8
const MISSING = [1, 5] as const
const LAVA = 0xff5a1a
const EMBER = 0xffb347
const MAGMA = 0xc42a0e
const VOID = 0x170a2c

/** Angular span of plate `i`, starting from the top. */
const span = (i: number, gap: number): [number, number] => {
  const a0 = Math.PI / 2 - Math.PI / PLATES + (i / PLATES) * TAU
  return [a0 + gap, a0 + TAU / PLATES - gap]
}

export function createBoss(): BossModel {
  const ink = std(INK, 0.85, 0)
  const navy = std(NAVY, 0.5, 0.3)
  const steel = std(STEEL, 0.42, 0.3)
  const ice = std(ICE, 0.34, 0.2)
  const frost = std(FROST, 0.28, 0.12)
  const studs = std(0xb4ecff, 0.3, 0.45)
  const voidMat = std(VOID, 0.6, 0.1, 0x2a0b4a, 0.8)
  const aqua = lum(AQUA)
  const orange = lum(ORANGE)
  const crystal = std(0xbdeeff, 0.18, 0.3, 0x1b6a8a, 0.6)
  const ember = lum(EMBER)

  const group = new Group()

  // ---- the void and its molten core (fixed, under the turning ring)
  const core = new Group()
  group.add(core)
  put(core, slab(ngon(24, 34), 2, 0.6, 2.4), ink, 0, 0, 2)
  put(core, slab(ngon(24, 31), 3, 0.8, 0.6), voidMat, 0, 0, 4)
  const lavaRingMat = lum(LAVA)
  const lavaRing = live(put(core, new TorusGeometry(31, 1.6, 6, 48), lavaRingMat, 0, 0, 9.5))
  const plasma = halo(34, MAGMA, 0.85)
  plasma.position.z = 9.8
  core.add(plasma)
  // Fissures of magma crawling through the dark.
  const veinMat = lum(MAGMA)
  const veins = live(new Group())
  core.add(veins)
  for (const line of [
    [-26, -12, -18, -8, -14, -14, -6, -12],
    [24, -10, 17, -14, 13, -9, 7, -14],
    [-22, 16, -15, 11, -16, 4],
    [21, 16, 16, 9, 18, 3],
    [-8, -26, -3, -20, 4, -24, 9, -19],
  ]) live(put(veins, strip(line, 1), veinMat, 0, 0, 9.2))
  // A faceted ember turning slowly deep inside.
  const heartMat = std(0x3a0f08, 0.5, 0.2, LAVA, 1.1)
  const heart = live(put(core, new IcosahedronGeometry(5.5, 0), heartMat, 0, -1, 5))

  // ---- face: eyes and the question mark
  const face = new Group()
  group.add(face)
  const eyeMats = [lum(LAVA), lum(LAVA)]
  const eyes: Mesh[] = []
  for (const s of [-1, 1] as const) {
    put(face, slab(angryEye(14, 8, 3.2, s), 0.4, 0.4, 1.6), ink, s * 10, 9, 10.4)
    eyes.push(live(put(face, slab(angryEye(12.5, 6.5, 3, s), 0.2, 0.3, 0.2), eyeMats[s < 0 ? 0 : 1]!, s * 10, 9, 12)))
  }
  const eyeGlow = halo(22, LAVA, 0.55, 1.4, 0.55)
  eyeGlow.position.set(0, 9, 13.5)
  face.add(eyeGlow)
  const markMat = lum(EMBER)
  const mark = live(new Group())
  mark.position.set(0, -9, 12)
  face.add(mark)
  const curl: number[] = []
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI * 0.95 - (i / 12) * Math.PI * 1.45
    curl.push(Math.cos(a) * 5.4, 3.5 + Math.sin(a) * 5.4)
  }
  curl.push(0, -3.2)
  put(mark, strip(curl, 3.6), ink, 0, 0, -0.3)
  live(put(mark, strip(curl, 2.6), markMat, 0, 0, 0.2))
  put(mark, slab(ngon(4, 2.6, Math.PI / 4, 0, -8.5), 0.3, 0.3, 0.8), ink, 0, 0, -0.6)
  live(put(mark, slab(ngon(4, 1.9, Math.PI / 4, 0, -8.5), 0.2, 0.2, 0.2), markMat, 0, 0, 0))
  const markGlow = halo(16, ORANGE, 0.6, 0.8, 1.1)
  markGlow.position.z = 1
  mark.add(markGlow)

  // ---- segmented collar grinding round over the lava seam
  const collar = new Group()
  group.add(collar)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU
    put(collar, slab(sector(a + 0.05, a + TAU / 12 - 0.05, 30, 35, 2), 1.6, 0.8, 0.5), i % 3 === 0 ? steel : navy, 0, 0, 10)
    if (i % 3 === 0) put(collar, stud(0.9, 1, 6), studs, Math.cos(a + 0.26) * 32.5, Math.sin(a + 0.26) * 32.5, 13.2)
  }

  // ---- the ring of plates
  const ring = new Group()
  group.add(ring)
  const loose: Group[] = []
  const plate = (parent: Group, i: number) => {
    const [a0, a1] = span(i, 0.035)
    const mid = (a0 + a1) / 2
    const cx = Math.cos(mid)
    const cy = Math.sin(mid)
    // Plates facing the warm light from the upper left read lighter.
    const lit = Math.max(0, cx * -0.55 + cy * 0.83)
    inked(parent, sector(a0, a1, 34, 54, 2), 2, 2, 2.4, ink)
    put(parent, slab(sector(a0, a1, 35, 53, 2), 9, 2.2, 1.2), lit > 0.45 ? ice : steel, 0, 0, 4)
    put(parent, slab(sector(a0 + 0.04, a1 - 0.04, 45, 52, 2), 1, 1, 0.7), lit > 0.2 ? frost : ice, 0, 0, 17.4)
    put(parent, slab(sector(a0 + 0.06, a1 - 0.06, 37, 42, 1), 0.4, 0.6, 0.4), navy, 0, 0, 17.4)
    put(parent, stud(2.2, 2.2, 8), studs, cx * 43, cy * 43, 17.4)
    // Aqua status ticks along the inner lip.
    for (let k = -1; k <= 1; k++) {
      const a = mid + k * 0.11
      put(parent, strip([Math.cos(a) * 38.4, Math.sin(a) * 38.4, Math.cos(a) * 40.6, Math.sin(a) * 40.6], 1.1), aqua, 0, 0, 18.6)
    }
    // Hot glints on the lower rims.
    if (cy < -0.2) {
      const edge: number[] = []
      for (let k = 0; k <= 4; k++) {
        const a = a0 + 0.05 + ((a1 - a0 - 0.1) * k) / 4
        edge.push(Math.cos(a) * 54.6, Math.sin(a) * 54.6)
      }
      put(parent, strip(edge, 1.3), orange, 0, 0, 14.8)
    }
  }
  for (let i = 0; i < PLATES; i++) {
    if ((MISSING as readonly number[]).includes(i)) {
      // Where a plate never got a value: just its wireframe.
      const [a0, a1] = span(i, 0.05)
      const frame = sector(a0, a1, 36, 52, 3)
      const n = frame.length / 2
      for (let k = 0; k < n; k++) {
        if (k % 2 === 1) continue
        const j = (k + 1) % n
        put(ring, strip([frame[k * 2]!, frame[k * 2 + 1]!, frame[j * 2]!, frame[j * 2 + 1]!], 0.8), aqua, 0, 0, 6)
      }
      const drift = new Group()
      ring.add(drift)
      plate(drift, i)
      loose.push(drift)
    } else plate(ring, i)
  }

  // ---- shards orbiting through the gaps
  const orbitA = new Group()
  const orbitB = new Group()
  group.add(orbitA, orbitB)
  const shard = (parent: Group, r: number, a: number, size: number, z: number, hot: boolean) => {
    const g = new OctahedronGeometry(size, 0)
    g.scale(0.55, 1.35, 0.7)
    const m = put(parent, g, hot ? ember : crystal, Math.cos(a) * r, Math.sin(a) * r, z, a + 0.4)
    m.rotation.x = 0.5
  }
  for (let i = 0; i < 7; i++) shard(orbitA, 58 + (i % 3) * 4, (i / 7) * TAU + 0.2, 2.6 + (i % 2) * 1.4, 22 + (i % 3) * 7, i === 3)
  for (let i = 0; i < 5; i++) shard(orbitB, 63 + (i % 2) * 5, (i / 5) * TAU + 0.9, 2 + (i % 2), 30 + (i % 2) * 8, i === 1)

  const lava = new Color(LAVA)
  const emberC = new Color(EMBER)
  const magma = new Color(MAGMA)
  const off = new Color(0x2a0b10)
  const plasmaMat = plasma.material as MeshBasicMaterial
  const eyeGlowMat = eyeGlow.material as MeshBasicMaterial
  const markGlowMat = markGlow.material as MeshBasicMaterial

  return {
    group,
    update(boss: Boss, time: number) {
      const t = time
      const hurt = boss.maxHp > 0 ? 1 - Math.max(0, Math.min(1, boss.hp / boss.maxHp)) : 0

      // Ring and collar turn against each other; shards orbit both ways.
      ring.rotation.z = t * (0.22 + hurt * 0.25)
      collar.rotation.z = -t * 0.5
      orbitA.rotation.z = t * 0.6
      orbitB.rotation.z = -t * 0.42
      orbitA.position.z = Math.sin(t * 1.4) * 2
      orbitB.position.z = Math.cos(t * 1.1) * 2

      // Lost plates drift out, tumble and never quite slot back.
      for (let i = 0; i < loose.length; i++) {
        const idx = MISSING[i]!
        const [a0, a1] = span(idx, 0)
        const mid = (a0 + a1) / 2
        const out = 7 + Math.sin(t * 1.3 + idx) * 5
        const d = loose[i]!
        d.position.set(Math.cos(mid) * out, Math.sin(mid) * out, 8 + Math.sin(t * 0.9 + idx) * 3)
        d.rotation.set(Math.sin(t * 0.8 + idx) * 0.08 * -Math.sin(mid), Math.sin(t * 0.8 + idx) * 0.08 * Math.cos(mid), Math.sin(t * 0.7 + idx) * 0.08)
      }

      // The core breathes heat.
      const pulse = 0.6 + 0.4 * Math.sin(t * 2.2)
      lavaRingMat.color.lerpColors(magma, emberC, pulse)
      plasmaMat.opacity = 0.55 + 0.45 * pulse
      veinMat.color.lerpColors(magma, lava, 0.5 + 0.5 * Math.sin(t * 3.1 + 1))
      heart.rotation.set(t * 0.7, t * 0.5, t * 0.3)
      heartMat.emissiveIntensity = 0.8 + 0.6 * pulse
      lavaRing.scale.setScalar(1 + 0.015 * Math.sin(t * 4.4))

      // The question mark sways in its own heat.
      mark.position.x = Math.sin(t * 1.7) * 1.6
      mark.rotation.z = Math.sin(t * 1.3) * 0.08
      markMat.color.lerpColors(lava, emberC, pulse)
      markGlowMat.opacity = 0.5 + 0.5 * pulse

      // One eye is there; the other is only sometimes defined.
      const lid = blink(t, 2.3)
      eyes[0]!.scale.y = lid
      const defined = Math.sin(t * 2.7) + Math.sin(t * 6.1) > -0.4 - hurt * 0.3
      eyes[1]!.scale.y = defined ? lid : 0.35
      eyeMats[0]!.color.copy(lava)
      eyeMats[1]!.color.copy(defined ? lava : off)
      eyeGlowMat.opacity = 0.7 + 0.3 * pulse
    },
  }
}
