import { CatmullRomCurve3, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry, TubeGeometry, Vector3 } from "three"
import type { BossModel } from "./boss-model.ts"
import { angryEyes, block, clamp01, dynamic, finalPalette, glow, mesh, place, sector, slab, spike, stud } from "./final-parts.ts"

/**
 * Legacy, the infinite loop: a segmented turbine ring of ice armour rolling
 * round its circuit, an iris spinning in the black hole at its heart and a
 * phosphor green ∞ that a hot tracer never stops running round.
 */

const TAU = Math.PI * 2
const SEGMENTS = 10
const TRAIL = 14
const INF_W = 25
const INF_Z = 24

const lemniscate = (s: number, out: Vector3): Vector3 => {
  const d = 1 + Math.sin(s) ** 2
  return out.set((INF_W * Math.cos(s)) / d, (INF_W * Math.sin(s) * Math.cos(s)) / d - 2, INF_Z)
}

export function createBoss(): BossModel {
  const p = finalPalette()
  const phosphor = glow(0x3dff86)
  const phosphorDeep = glow(0x14b85a)
  const amber = glow(0xff9a2e)
  const vortex = glow(0x041a17)
  const vortexRim = glow(0x0c5a46)

  const group = new Group()
  /** Hover, tilt and roll of the whole body. */
  const body = place(group, new Group())
  /** The armour ring, turning as the loop rolls round its circuit. */
  const ring = place(body, new Group())
  /** The iris turning the other way, faster. */
  const iris = place(body, new Group())
  /** Fixed housing: back plate, hole, visor head and the vent pod. */
  const hull = place(body, new Group())

  // ---- Hull: the black hole and its collar.
  const back = new CylinderGeometry(49, 50, 6, 48)
  back.rotateX(Math.PI / 2)
  mesh(hull, back, p.ink, 0, 0, 4)
  sector(hull, p.navy, 29, 34, 0, TAU, 8, 6, 1)
  const hole = new CylinderGeometry(30, 30, 1, 40)
  hole.rotateX(Math.PI / 2)
  mesh(hull, hole, vortex, 0, 0, 7.6)
  sector(hull, vortexRim, 24, 29.5, 0, TAU, 1, 8, 0)
  sector(hull, p.glint, 33.2, 34.6, Math.PI * 0.62, Math.PI * 0.92, 1.2, 13.6, 0)

  // ---- Ring: chunky segments with fins, chevrons and seams.
  const gap = 0.05
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = (i / SEGMENTS) * TAU + gap
    const a1 = ((i + 1) / SEGMENTS) * TAU - gap
    const mid = (a0 + a1) / 2
    const tall = i % 2 === 0
    sector(ring, p.navy, 33, 50, a0, a1, tall ? 22 : 18, 6, 1.4)
    const top = tall ? 28 : 24
    sector(ring, p.armor, 35.5, 48, a0 + 0.04, a1 - 0.04, 2, top, 0.8)
    // Lit bevel along the outer edge: bright toward the key light (upper left).
    const lit = clamp01(0.5 + Math.cos(mid - Math.PI * 0.72) * 0.5)
    sector(ring, lit > 0.55 ? p.frost : p.steel, 46.5, 50.5, a0 + 0.02, a1 - 0.02, 3, top, 0.6)
    // Bolts at both ends of the segment.
    for (const a of [a0 + 0.1, a1 - 0.1]) stud(ring, p.steel, 1.5, 1.6, Math.cos(a) * 41.5, Math.sin(a) * 41.5, top + 2, 6)
    if (i % 2 === 1) {
      // Glowing chevrons pointing along the spin.
      const ca = mid
      const cx = Math.cos(ca) * 41.5
      const cy = Math.sin(ca) * 41.5
      for (let k = 0; k < 2; k++) {
        const o = (k - 0.5) * 5
        slab(ring, phosphor, [-2.6, -3.6, 0.4, 0, -2.6, 3.6, -0.6, 3.6, 2.4, 0, -0.6, -3.6], 1.2, top + 2.1, 0.2, cx + Math.cos(ca + Math.PI / 2) * o, cy + Math.sin(ca + Math.PI / 2) * o, ca + Math.PI / 2)
      }
    } else {
      // Vent slits.
      for (let k = -1; k <= 1; k++) {
        const a = mid + k * 0.09
        block(ring, p.ink, 7, 1.4, 1.2, Math.cos(a) * 41.5, Math.sin(a) * 41.5, top + 2.2, 0.4, a)
      }
    }
  }
  // Tangential fins / spikes, four of them, like blades of a turbine.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4
    const bx = Math.cos(a) * 48
    const by = Math.sin(a) * 48
    slab(ring, p.navy, [0, -6, 21, -1.5, 0, 6], 9, 10, 1, bx, by, a + 0.35)
    spike(ring, p.frost, 22, 5.2, bx, by, 15, a + 0.35)
    block(ring, amber, 3.2, 8, 1, Math.cos(a) * 44.5, Math.sin(a) * 44.5, 31.4, 0.3, a)
  }

  // ---- Iris: curved blades spiralling into the dark.
  const BLADES = 9
  for (let i = 0; i < BLADES; i++) {
    const a = (i / BLADES) * TAU
    const blade = slab(iris, i % 2 ? p.navy : p.steel, [7, -1.5, 27, -4, 29, 1.5, 26, 6, 12, 4], 2.2, 8.6, 0.4)
    blade.rotation.z = a
    slab(iris, phosphorDeep, [26, -3.4, 29, 1.5, 27.5, 2.8], 0.8, 10.6, 0, 0, 0, a)
  }

  // ---- The infinity: a thick phosphor tube on a dark bed, with a tracer.
  const pts: Vector3[] = []
  for (let i = 0; i < 64; i++) pts.push(lemniscate((i / 64) * TAU, new Vector3()))
  const curve = new CatmullRomCurve3(pts, true)
  mesh(body, new TubeGeometry(curve, 128, 4.4, 8, true), p.ink, 0, 0, -4)
  const infMat = glow(0x5bff9b)
  dynamic(mesh(body, new TubeGeometry(curve, 128, 2.5, 8, true), infMat))
  const trailMat = new MeshBasicMaterial({ color: 0xffffff })
  const trail = dynamic(new InstancedMesh(new SphereGeometry(1, 10, 8), trailMat, TRAIL))
  body.add(trail)
  const trailColor = new Color()
  for (let i = 0; i < TRAIL; i++) trail.setColorAt(i, trailColor.setRGB(0.6 + (0.4 * (TRAIL - i)) / TRAIL, 1, 0.75 + (0.25 * (TRAIL - i)) / TRAIL))

  // ---- Head: the visor fused to the top of the rim.
  const head = place(hull, new Group(), 0, 47, 0)
  slab(head, p.navy, [-24, -8, 24, -8, 20, 10, 12, 15, -12, 15, -20, 10], 26, 8, 1.4)
  slab(head, p.armor, [-21, -5, 21, -5, 17.5, 8.5, 10.5, 13, -10.5, 13, -17.5, 8.5], 2, 34, 0.8)
  slab(head, p.glint, [-14, 11.8, 9, 11.8, 8, 12.8, -13, 12.8], 1, 36, 0)
  block(head, p.ink, 30, 9.5, 3, 0, 1.6, 35.4, 3.2)
  stud(head, p.steel, 1.4, 1.2, -18, -2, 36, 6)
  stud(head, p.steel, 1.4, 1.2, 18, -2, 36, 6)
  const eyeMat = glow(0x6dffa6)
  const eyes = place(head, new Group(), 0, 0, 0)
  for (const e of angryEyes(eyes, eyeMat, 5, -0.6, 37, 8.5, 5.2, 1.8, 1.2)) dynamic(e)
  // Crown spike on top, the one fixed horn.
  spike(head, p.frost, 15, 4.5, 6, 13, 20, Math.PI * 0.42)

  // ---- Vent pod under the ring, the orange underglow.
  const pod = place(hull, new Group(), 0, -48, 0)
  slab(pod, p.navy, [-17, -7, 17, -7, 21, 6, -21, 6], 24, 8, 1.2)
  slab(pod, p.armor, [-14.5, -5, 14.5, -5, 17.5, 4, -17.5, 4], 2, 32, 0.6)
  for (let k = 0; k < 2; k++) block(pod, amber, 18, 1.8, 1, 0, -2.6 + k * 3.6, 34.4, 0.5)
  block(pod, amber, 22, 1.2, 1, 0, -7.4, 10, 0.4)

  const tmp = new Vector3()
  const m4 = new Matrix4()
  let last = Number.NaN

  return {
    group,
    update(boss, time) {
      const worn = 1 - clamp01(boss.hp / Math.max(1, boss.maxHp))
      const rage = 1 + worn * 1.4
      // Roll with the circuit: a lap of the course turns the ring a little over twice.
      ring.rotation.z = -boss.course * 2.2 - time * 0.35
      iris.rotation.z = time * (1.6 + worn * 2.2)
      // Hover, a lazy precession, a judder when wounded.
      body.position.set(Math.sin(time * 7.3) * worn * 0.8, Math.sin(time * 1.7) * 1.6, Math.sin(time * 2.1) * 1.2)
      body.rotation.x = Math.sin(time * 0.9) * 0.08
      body.rotation.y = Math.cos(time * 0.9) * 0.08

      // The ∞ breathes; the tracer runs it.
      const pulse = 0.5 + 0.5 * Math.sin(time * 4 * rage)
      infMat.color.setRGB(0.22 + pulse * 0.2, 0.85 + pulse * 0.15, 0.48 + pulse * 0.2)
      eyeMat.color.setRGB(0.3 + pulse * 0.5, 1, 0.55 + pulse * 0.35)
      head.position.y = 47 + Math.sin(time * 3.4) * 0.5
      eyes.scale.y = (time * 0.31) % 1 < 0.03 ? 0.15 : 1

      if (time !== last) {
        last = time
        const head0 = time * 3.2 * rage + boss.course
        for (let i = 0; i < TRAIL; i++) {
          lemniscate(head0 - i * 0.075, tmp)
          const s = 3.4 * (1 - i / TRAIL) + 0.6
          m4.makeScale(s, s, s).setPosition(tmp.x, tmp.y, tmp.z + 1.8)
          trail.setMatrixAt(i, m4)
        }
        trail.instanceMatrix.needsUpdate = true
      }
    }
  }
}
