import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  type Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import type { WorldFrame } from "./frame.ts"

/**
 * The swarm: every bug on the field as articulated metal insects, drawn with a
 * fixed set of InstancedMeshes (about 30 draw calls whatever the count).
 *
 * Model space: one unit is the bug's hit radius, +X is forward, +Y is the
 * bug's left, +Z is up. Each archetype splits into a painted shell (tinted by
 * priority through instance colours), a titanium chassis, and luminous parts
 * (eyes, seams). Legs are separate instances that scuttle in a tripod gait.
 * Small or crowded bugs fall back to one merged low-poly mesh per archetype.
 */

type V3 = readonly [number, number, number]
type Bug = WorldFrame["view"]["bugs"][number]

// --- palette (sRGB hex) --------------------------------------------------

const PAINT = 0xffffff
const PAINT_MID = 0x9a9a9a
const PAINT_DARK = 0x4a4a4a
const TI = 0xc2dcee
const TI_DIM = 0x86a3bf
const INK = 0x161c36
const NAVY = 0x27335e
const ORANGE = 0xff7a1c
const AQUA = 0x3ff2ff
const HOT = 0xffffff

const PRIORITY_COLORS = [0x5ab0ff, 0x58e6a0, 0xffd84a, 0xff9440, 0xff4d6d] as const
const PRIORITY_INDEX: Record<string, number> = { Lowest: 0, Low: 1, Medium: 2, High: 3, Highest: 4 }
const ZOMBIE = 0x9dff6b
const REOPEN = 0x4ff0ff

// --- budgets --------------------------------------------------------------

/** Detailed bugs drawn at most; past this, all but the big ones go low-poly. */
const DETAIL_MAX = 480
/** While crowded, only this many big bugs (Highest, Story, Epic) stay detailed. */
const CROWDED_DETAIL = 140
const HI_CAP = 1024
const LO_CAP = 4096
const CAP = 4096
const LEGS = 6
/** Below this on-screen radius (pixels) a bug is drawn low-poly. */
const DETAIL_PIXELS = 8.5
/** Feet sit slightly above the floor so contact shadows (z 0.4) never fight. */
const BASE_Z = 1.6
/** Leg hips sit this high, in radii; legs reach down to the floor from there. */
const HIP_Z = 0.32

// --- geometry kit ---------------------------------------------------------

const tmpM = new Matrix4()
const tmpQ = new Quaternion()
const tmpE = new Euler()
const tmpP = new Vector3()
const tmpS = new Vector3()
const tmpD = new Vector3()
const tmpC = new Color()
const UP = new Vector3(0, 1, 0)

class Kit {
  readonly parts: BufferGeometry[] = []

  /** Parts smaller than this (bounding radius, in model units) are left out: trims the low-poly level. */
  readonly minSize: number

  constructor(minSize = 0) {
    this.minSize = minSize
  }

  addMatrix(source: BufferGeometry, color: number, matrix: Matrix4): void {
    const geo = source.index ? source.toNonIndexed() : source
    if (geo !== source) source.dispose()
    geo.deleteAttribute("uv")
    geo.applyMatrix4(matrix)
    if (this.minSize > 0) {
      geo.computeBoundingSphere()
      if (geo.boundingSphere!.radius < this.minSize) {
        geo.dispose()
        return
      }
    }
    tmpC.set(color)
    const n = geo.getAttribute("position").count
    const colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      colors[i * 3] = tmpC.r
      colors[i * 3 + 1] = tmpC.g
      colors[i * 3 + 2] = tmpC.b
    }
    geo.setAttribute("color", new Float32BufferAttribute(colors, 3))
    this.parts.push(geo)
  }

  add(source: BufferGeometry, color: number, p: V3, s: V3 = [1, 1, 1], r: V3 = [0, 0, 0]): void {
    tmpE.set(r[0], r[1], r[2])
    tmpQ.setFromEuler(tmpE)
    tmpM.compose(tmpP.set(p[0], p[1], p[2]), tmpQ, tmpS.set(s[0], s[1], s[2]))
    this.addMatrix(source, color, tmpM)
  }

  /** The same part on both flanks (y and -y), mirrored by rotation rather than a negative scale. */
  pair(make: () => BufferGeometry, color: number, p: V3, s: V3 = [1, 1, 1], r: V3 = [0, 0, 0]): void {
    this.add(make(), color, p, s, r)
    this.add(make(), color, [p[0], -p[1], p[2]], s, [-r[0], r[1], -r[2]])
  }

  /** A tapered strut from a to b. */
  strut(a: V3, b: V3, r0: number, r1: number, color: number, sides: number, open = false): void {
    tmpD.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const length = tmpD.length()
    tmpQ.setFromUnitVectors(UP, tmpD.normalize())
    tmpP.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
    tmpM.compose(tmpP, tmpQ, tmpS.set(1, 1, 1))
    this.addMatrix(new CylinderGeometry(r1, r0, length, sides, 1, open), color, tmpM)
  }

  strutPair(a: V3, b: V3, r0: number, r1: number, color: number, sides: number): void {
    this.strut(a, b, r0, r1, color, sides)
    this.strut([a[0], -a[1], a[2]], [b[0], -b[1], b[2]], r0, r1, color, sides)
  }

  build(): BufferGeometry {
    const merged = this.parts.length > 0 ? mergeGeometries(this.parts, false) : new BufferGeometry()
    for (const part of this.parts) part.dispose()
    this.parts.length = 0
    merged.computeBoundingSphere()
    return merged
  }
}

// Primitive makers; `q` is the segment budget of the level of detail.
const ball = (q: number) => () => new SphereGeometry(1, q, Math.max(3, Math.round(q * 0.6)))
const cone = (q: number) => () => new ConeGeometry(1, 1, Math.max(3, Math.round(q / 2)), 1)
const box = () => new BoxGeometry(1, 1, 1)
const gem = () => new OctahedronGeometry(1, 0)
/** Cone rotations: tip along +X, +Z, -X. */
const FWD: V3 = [0, 0, -Math.PI / 2]
const BACK: V3 = [0, 0, Math.PI / 2]

interface Parts {
  shell: Kit
  chassis: Kit
  glow: Kit
}

interface Archetype {
  build(k: Parts, q: number): void
  /** Hip x positions (front, middle, rear) and their half-width. */
  hips: readonly [number, number, number]
  hipY: number
  legReach: number
  /** Gait speed multiplier. */
  gait: number
  /** Where the armour cap sits (z, in radii) and how wide it is. */
  armorZ: number
  armorScale: number
  /** Shadow stretch along the body. */
  length: number
}

/** Two glowing eyes with a hot core and a coloured lens. */
function eyes(k: Parts, q: number, x: number, y: number, z: number, size: number, lens: number): void {
  k.glow.pair(ball(Math.max(4, q - 4)), lens, [x, y, z], [size, size, size])
  if (q < 8) return
  k.glow.pair(ball(4), HOT, [x + size * 0.55, y, z + size * 0.25], [size * 0.45, size * 0.45, size * 0.45])
  k.chassis.pair(ball(Math.max(4, q - 4)), INK, [x - size * 0.35, y * 1.05, z], [size * 1.25, size * 1.25, size * 1.1])
}

function antennae(k: Parts, from: V3, elbow: V3, tip: V3, q: number): void {
  k.chassis.strutPair(from, elbow, 0.035, 0.03, INK, 4)
  k.chassis.strutPair(elbow, tip, 0.03, 0.018, TI_DIM, 4)
  k.chassis.pair(ball(Math.max(4, q - 6)), ORANGE, tip, [0.055, 0.055, 0.055])
}

const archetypes: readonly Archetype[] = [
  // Lowest: a round mite with a split dome and spots.
  {
    hips: [0.32, 0.02, -0.3], hipY: 0.32, legReach: 0.82, gait: 1.2, armorZ: 0.84, armorScale: 0.62, length: 1.05,
    build(k, q) {
      k.chassis.add(ball(q)(), NAVY, [-0.1, 0, 0.3], [0.7, 0.6, 0.2])
      k.shell.pair(ball(q), PAINT, [-0.12, 0.17, 0.44], [0.7, 0.45, 0.38])
      k.chassis.add(box(), INK, [-0.14, 0, 0.78], [1.2, 0.05, 0.06])
      k.shell.pair(ball(Math.max(4, q - 4)), PAINT_DARK, [-0.05, 0.3, 0.66], [0.15, 0.13, 0.07])
      k.shell.pair(ball(Math.max(4, q - 4)), PAINT_DARK, [-0.42, 0.24, 0.6], [0.12, 0.11, 0.07])
      k.chassis.add(box(), ORANGE, [0.42, 0, 0.46], [0.1, 0.56, 0.14])
      k.chassis.add(ball(q)(), TI, [0.6, 0, 0.42], [0.3, 0.32, 0.24])
      k.chassis.pair(cone(q), ORANGE, [0.88, 0.1, 0.34], [0.05, 0.16, 0.05], [0, 0, -Math.PI / 2 + 0.4])
      eyes(k, q, 0.76, 0.15, 0.5, 0.085, 0x9ff4ff)
      antennae(k, [0.72, 0.1, 0.58], [0.9, 0.22, 0.82], [1.08, 0.36, 0.86], q)
      k.glow.add(box(), AQUA, [-0.8, 0, 0.42], [0.06, 0.28, 0.05])
    }
  },
  // Low: a long ant with three segments and a banded abdomen.
  {
    hips: [0.22, 0.06, -0.12], hipY: 0.2, legReach: 1.02, gait: 1.35, armorZ: 0.82, armorScale: 0.5, length: 1.3,
    build(k, q) {
      k.shell.add(ball(q)(), PAINT, [-0.55, 0, 0.48], [0.48, 0.4, 0.36])
      k.shell.add(new CylinderGeometry(1, 1, 1, q), PAINT_DARK, [-0.48, 0, 0.5], [0.39, 0.06, 0.34], [0, 0, Math.PI / 2])
      k.shell.add(new CylinderGeometry(1, 1, 1, q), PAINT_DARK, [-0.68, 0, 0.5], [0.33, 0.05, 0.29], [0, 0, Math.PI / 2])
      k.shell.add(ball(q)(), PAINT, [0.6, 0, 0.5], [0.3, 0.29, 0.22])
      k.chassis.add(ball(q)(), TI, [0.06, 0, 0.44], [0.3, 0.22, 0.2])
      k.chassis.strut([-0.22, 0, 0.42], [-0.1, 0, 0.44], 0.08, 0.07, INK, 5)
      k.chassis.strut([0.22, 0, 0.44], [0.36, 0, 0.48], 0.07, 0.08, INK, 5)
      k.chassis.pair(cone(q), TI_DIM, [0.12, 0.08, 0.66], [0.06, 0.18, 0.06], [0.3, 0, 0.6])
      k.chassis.pair(cone(q), ORANGE, [0.9, 0.12, 0.42], [0.06, 0.22, 0.06], [0, 0, -Math.PI / 2 + 0.45])
      eyes(k, q, 0.76, 0.17, 0.56, 0.075, 0xa8ffd6)
      antennae(k, [0.74, 0.1, 0.64], [0.84, 0.3, 0.92], [1.12, 0.42, 0.9], q)
      k.glow.add(ball(4)(), AQUA, [-1.02, 0, 0.5], [0.07, 0.07, 0.07])
      k.chassis.add(ball(q)(), INK, [-0.98, 0, 0.5], [0.08, 0.1, 0.1])
    }
  },
  // Medium: a striped wasp with blade wings and a stinger.
  {
    hips: [0.3, 0.14, -0.02], hipY: 0.25, legReach: 0.95, gait: 1.25, armorZ: 0.9, armorScale: 0.56, length: 1.3,
    build(k, q) {
      k.shell.add(ball(q)(), PAINT, [0.14, 0, 0.5], [0.36, 0.34, 0.3])
      const bands: ReadonlyArray<readonly [number, number, number]> = [[-0.24, 0.32, PAINT_DARK], [-0.44, 0.31, PAINT], [-0.63, 0.26, PAINT_DARK], [-0.8, 0.18, PAINT]]
      for (const [x, r, c] of bands) k.shell.add(ball(q)(), c, [x, 0, 0.46], [0.16, r, r * 0.92])
      k.chassis.add(cone(q)(), ORANGE, [-1.0, 0, 0.42], [0.06, 0.26, 0.06], BACK)
      k.chassis.add(ball(q)(), TI, [0.55, 0, 0.54], [0.25, 0.3, 0.24])
      k.chassis.pair(box, TI_DIM, [-0.18, 0.34, 0.84], [0.74, 0.24, 0.03], [0.22, 0, 0.55])
      k.chassis.pair(box, TI, [-0.08, 0.28, 0.9], [0.52, 0.16, 0.03], [0.3, 0, 0.32])
      k.chassis.strutPair([0.1, 0.12, 0.8], [-0.52, 0.56, 0.88], 0.025, 0.015, INK, 4)
      k.chassis.pair(cone(q), ORANGE, [0.82, 0.1, 0.42], [0.06, 0.2, 0.06], [0, 0, -Math.PI / 2 + 0.5])
      eyes(k, q, 0.64, 0.19, 0.62, 0.11, 0xfff0a0)
      antennae(k, [0.7, 0.08, 0.72], [0.82, 0.18, 0.96], [1.04, 0.3, 1.0], q)
      k.glow.pair(box, AQUA, [0.12, 0.14, 0.8], [0.12, 0.05, 0.04])
    }
  },
  // High: a flat stalker with scythe claws, a spiked back, and a curled tail.
  {
    hips: [0.14, -0.06, -0.26], hipY: 0.28, legReach: 1.02, gait: 1.6, armorZ: 0.72, armorScale: 0.6, length: 1.35,
    build(k, q) {
      k.chassis.add(ball(q)(), INK, [-0.05, 0, 0.32], [0.6, 0.4, 0.16])
      k.shell.add(ball(q)(), PAINT, [-0.05, 0, 0.44], [0.62, 0.42, 0.22])
      k.shell.add(box(), PAINT_MID, [0.2, 0, 0.6], [0.3, 0.5, 0.08], [0, 0.15, 0])
      for (let i = 0; i < 4; i++) k.shell.add(cone(q)(), PAINT, [0.22 - i * 0.2, 0, 0.62 - i * 0.02], [0.07, 0.24 - i * 0.03, 0.07], [0, -0.6, 0])
      k.shell.pair(cone(q), PAINT, [-0.1, 0.44, 0.46], [0.06, 0.26, 0.06], [0, 0, 0.25])
      k.shell.pair(cone(q), PAINT, [-0.34, 0.4, 0.44], [0.05, 0.22, 0.05], [0, 0, 0.6])
      k.chassis.add(cone(q)(), TI, [0.58, 0, 0.44], [0.2, 0.36, 0.16], FWD)
      // Scythe claws.
      k.chassis.strutPair([0.32, 0.26, 0.46], [0.62, 0.5, 0.6], 0.08, 0.06, TI, 5)
      k.chassis.pair(ball(Math.max(4, q - 4)), ORANGE, [0.62, 0.5, 0.6], [0.08, 0.08, 0.08])
      k.chassis.pair(cone(q), TI, [0.86, 0.46, 0.54], [0.07, 0.48, 0.05], [0, 0, -Math.PI / 2 - 0.25])
      k.chassis.pair(cone(q), ORANGE, [1.08, 0.38, 0.5], [0.035, 0.12, 0.035], [0, 0, -Math.PI / 2 - 0.6])
      // Tail.
      k.chassis.add(ball(q)(), TI_DIM, [-0.66, 0, 0.48], [0.14, 0.14, 0.13])
      k.chassis.add(ball(q)(), TI_DIM, [-0.84, 0, 0.64], [0.12, 0.12, 0.12])
      k.chassis.add(ball(q)(), TI_DIM, [-0.88, 0, 0.84], [0.11, 0.11, 0.11])
      k.chassis.add(cone(q)(), ORANGE, [-0.74, 0, 0.96], [0.06, 0.22, 0.06], [0, 0, -Math.PI / 2 - 0.6])
      k.glow.add(ball(4)(), AQUA, [-0.88, 0, 0.92], [0.07, 0.07, 0.07])
      eyes(k, q, 0.66, 0.12, 0.54, 0.07, 0xffb27a)
      k.glow.pair(box, ORANGE, [0.28, 0.24, 0.65], [0.12, 0.03, 0.03])
    }
  },
  // Highest: a rhino titan with a great horn, ridged elytra and glowing seams.
  {
    hips: [0.26, 0.0, -0.3], hipY: 0.32, legReach: 0.95, gait: 0.95, armorZ: 0.9, armorScale: 0.66, length: 1.25,
    build(k, q) {
      k.chassis.add(ball(q)(), NAVY, [-0.15, 0, 0.32], [0.72, 0.56, 0.18])
      k.shell.pair(ball(q), PAINT, [-0.24, 0.2, 0.5], [0.62, 0.3, 0.4])
      k.shell.add(ball(q)(), PAINT_MID, [0.3, 0, 0.56], [0.34, 0.5, 0.32])
      k.shell.pair(cone(q), PAINT, [0.36, 0.48, 0.6], [0.07, 0.26, 0.07], [0, 0, -0.55])
      k.chassis.add(ball(q)(), TI, [0.62, 0, 0.46], [0.2, 0.26, 0.2])
      k.chassis.add(cone(q)(), TI, [0.84, 0, 0.66], [0.12, 0.62, 0.12], [0, 0, -Math.PI / 2 + 0.75])
      k.chassis.add(cone(q)(), ORANGE, [0.44, 0, 0.92], [0.07, 0.24, 0.07], [0, 0, -0.35])
      for (let i = 0; i < 3; i++) {
        k.chassis.pair(cone(q), INK, [-0.05 - i * 0.28, 0.22, 0.86 - i * 0.03], [0.06, 0.2, 0.06], [0, 0, 0])
        k.chassis.pair(ball(4), ORANGE, [-0.05 - i * 0.28, 0.22, 0.97 - i * 0.03], [0.035, 0.035, 0.035])
      }
      k.chassis.pair(box, TI_DIM, [-0.86, 0.15, 0.42], [0.12, 0.12, 0.14])
      k.glow.pair(box, ORANGE, [-0.92, 0.15, 0.42], [0.04, 0.08, 0.08])
      k.glow.add(box(), AQUA, [-0.26, 0, 0.88], [0.98, 0.035, 0.04])
      k.glow.pair(box, AQUA, [0.3, 0.3, 0.84], [0.05, 0.18, 0.03], [0, 0, 0.4])
      eyes(k, q, 0.74, 0.15, 0.5, 0.07, 0xff6a7c)
    }
  },
  // Story: a carrier with three glowing sub-task pods on its back.
  {
    hips: [0.3, 0.0, -0.3], hipY: 0.32, legReach: 0.9, gait: 1.1, armorZ: 0.92, armorScale: 0.62, length: 1.15,
    build(k, q) {
      k.chassis.add(ball(q)(), INK, [-0.1, 0, 0.3], [0.7, 0.5, 0.16])
      k.shell.add(ball(q)(), PAINT, [-0.1, 0, 0.42], [0.72, 0.5, 0.26])
      k.chassis.pair(box, INK, [-0.16, 0.13, 0.64], [0.95, 0.04, 0.06])
      for (let i = 0; i < 3; i++) {
        const x = 0.14 - i * 0.3
        k.shell.add(ball(q)(), PAINT_MID, [x, 0, 0.66], [0.16, 0.2, 0.16])
        k.glow.add(ball(Math.max(4, q - 4))(), 0x7ff8ff, [x, 0, 0.8], [0.09, 0.11, 0.05])
        k.chassis.pair(box, ORANGE, [x, 0.2, 0.62], [0.08, 0.05, 0.1])
      }
      k.chassis.add(ball(q)(), TI, [0.62, 0, 0.42], [0.24, 0.3, 0.22])
      k.chassis.pair(cone(q), ORANGE, [0.84, 0.12, 0.36], [0.05, 0.16, 0.05], [0, 0, -Math.PI / 2 + 0.4])
      eyes(k, q, 0.78, 0.14, 0.48, 0.075, 0xa6fbff)
      antennae(k, [0.72, 0.08, 0.56], [0.86, 0.2, 0.78], [1.04, 0.32, 0.82], q)
    }
  },
  // Epic: a hive queen, bloated and crowned, sitting in a spiked nest ring.
  {
    hips: [0.42, 0.22, 0.02], hipY: 0.32, legReach: 0.8, gait: 0.45, armorZ: 0.98, armorScale: 0.7, length: 1.15,
    build(k, q) {
      k.chassis.add(new TorusGeometry(1, 0.08, 4, q + 4), INK, [0, 0, 0.06], [1.05, 1.05, 1])
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8
        k.chassis.add(cone(q)(), TI_DIM, [Math.cos(a) * 1.05, Math.sin(a) * 1.05, 0.16], [0.07, 0.3, 0.07], [Math.sin(a) * -0.5, Math.cos(a) * 0.5, 0])
      }
      k.shell.add(ball(q)(), PAINT, [-0.24, 0, 0.48], [0.76, 0.6, 0.44])
      for (const x of [-0.02, -0.3, -0.58]) k.shell.add(new CylinderGeometry(1, 1, 1, q), PAINT_DARK, [x, 0, 0.5], [x === -0.3 ? 0.6 : 0.52, 0.05, x === -0.3 ? 0.44 : 0.38], [0, 0, Math.PI / 2])
      for (const x of [-0.16, -0.44]) k.glow.add(new TorusGeometry(1, 0.06, 3, q + 4), AQUA, [x, 0, 0.5], [x === -0.16 ? 0.47 : 0.46, x === -0.16 ? 0.62 : 0.56, 1], [0, Math.PI / 2, 0])
      k.shell.add(ball(q)(), PAINT_MID, [0.44, 0, 0.5], [0.3, 0.32, 0.28])
      k.chassis.add(ball(q)(), TI, [0.7, 0, 0.5], [0.2, 0.24, 0.2])
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.42
        k.chassis.add(cone(q)(), TI, [0.66 + Math.cos(a) * 0.04, Math.sin(a) * 0.18, 0.74], [0.05, 0.24, 0.05], [Math.sin(a) * -0.7, -0.3, 0])
        k.glow.add(gem(), ORANGE, [0.62 + Math.cos(a) * 0.02, Math.sin(a) * 0.24, 0.88], [0.035, 0.035, 0.05])
      }
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2
        k.glow.add(ball(4)(), 0xd8b8ff, [-0.24 + Math.cos(a) * 0.36, Math.sin(a) * 0.3, 0.88], [0.05, 0.05, 0.04])
      }
      eyes(k, q, 0.84, 0.13, 0.54, 0.07, 0xe8c8ff)
    }
  }
]

/** One leg: hip at the origin, reaching out along +Y and down to the floor. */
function buildLeg(k: Kit, q: number): void {
  const knee: V3 = [0, 0.5, 0.34]
  const foot: V3 = [0.06, 1.0, -HIP_Z]
  const sides = q > 6 ? 5 : 3
  if (q <= 4) {
    k.strut([0, 0, 0], knee, 0.07, 0.06, NAVY, 3, true)
    k.strut(knee, foot, 0.06, 0.02, TI, 3, true)
    return
  }
  k.strut([0, 0, 0], knee, 0.075, 0.06, NAVY, sides)
  if (q > 6) k.add(box(), TI, [0, 0.26, 0.24], [0.1, 0.36, 0.05], [0.6, 0, 0])
  k.add(new SphereGeometry(1, q > 6 ? 6 : 4, q > 6 ? 4 : 3), ORANGE, knee, [0.075, 0.075, 0.075])
  k.strut(knee, [0.04, 0.9, -0.2], 0.055, 0.04, TI, sides)
  k.strut([0.04, 0.9, -0.2], foot, 0.04, 0.012, INK, sides)
}

// --- instancing ------------------------------------------------------------

function instanced(geometry: BufferGeometry, material: Material, capacity: number, colored: boolean): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, capacity)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  if (colored) {
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    mesh.instanceColor.setUsage(DynamicDrawUsage)
  }
  mesh.count = 0
  mesh.visible = false
  mesh.frustumCulled = false
  return mesh
}

/** Writes Rz(yaw)·Rx(roll)·S into a column-major instance matrix. */
function writeMatrix(e: Float32Array, o: number, x: number, y: number, z: number, yaw: number, roll: number, sx: number, sy: number, sz: number): void {
  const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(roll), sb = Math.sin(roll)
  e[o] = ca * sx; e[o + 1] = sa * sx; e[o + 2] = 0; e[o + 3] = 0
  e[o + 4] = -sa * cb * sy; e[o + 5] = ca * cb * sy; e[o + 6] = sb * sy; e[o + 7] = 0
  e[o + 8] = sa * sb * sz; e[o + 9] = -ca * sb * sz; e[o + 10] = cb * sz; e[o + 11] = 0
  e[o + 12] = x; e[o + 13] = y; e[o + 14] = z; e[o + 15] = 1
}

function writeColor(mesh: InstancedMesh, i: number, rgb: Float32Array, o: number): void {
  const a = mesh.instanceColor!.array as Float32Array
  a[i * 3] = rgb[o]!; a[i * 3 + 1] = rgb[o + 1]!; a[i * 3 + 2] = rgb[o + 2]!
}

function commit(mesh: InstancedMesh, count: number): void {
  mesh.count = count
  mesh.visible = count > 0
  if (count === 0) return
  mesh.instanceMatrix.clearUpdateRanges()
  mesh.instanceMatrix.addUpdateRange(0, count * 16)
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) {
    mesh.instanceColor.clearUpdateRanges()
    mesh.instanceColor.addUpdateRange(0, count * 3)
    mesh.instanceColor.needsUpdate = true
  }
}

function shadowTexture(): CanvasTexture {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext("2d")!
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, "rgba(255,255,255,0.62)")
  g.addColorStop(0.55, "rgba(255,255,255,0.34)")
  g.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  return new CanvasTexture(canvas)
}

function armorGeometry(): BufferGeometry {
  const k = new Kit()
  k.add(new CylinderGeometry(0.3, 0.34, 0.1, 6), TI, [0, 0, 0.02], [1, 1, 1], [Math.PI / 2, 0, 0])
  k.add(new CylinderGeometry(0.16, 0.2, 0.06, 6), ORANGE, [0, 0, 0.09], [1, 1, 1], [Math.PI / 2, 0, 0])
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const c = Math.cos(a), s = Math.sin(a)
    k.add(new CylinderGeometry(0.2, 0.24, 0.08, 6), i % 2 ? TI_DIM : TI, [c * 0.56, s * 0.56, -0.12], [1, 1, 1], [Math.PI / 2 + s * 0.5, -c * 0.5, 0])
    k.add(new SphereGeometry(1, 4, 3), INK, [c * 0.36, s * 0.36, 0.0], [0.05, 0.05, 0.05])
  }
  return k.build()
}

function reopenGeometry(): BufferGeometry {
  const k = new Kit()
  k.add(new TorusGeometry(1, 0.05, 4, 40), PAINT, [0, 0, 0])
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2
    // Arrowheads riding the ring, pointing along it.
    k.add(new ConeGeometry(0.12, 0.26, 4), PAINT, [Math.cos(a), Math.sin(a), 0], [1, 1, 0.5], [0, 0, a])
  }
  return k.build()
}

// --- per-bug tracking --------------------------------------------------------

interface Track {
  x: number
  y: number
  heading: number
  speed: number
  clock: number
  seen: number
}

const wrap = (a: number): number => {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

function hasFreeze(bug: Bug): boolean {
  for (const s of bug.statuses) if (s.kind === "freeze") return true
  return false
}

function archetypeOf(bug: Bug): number {
  if (bug.type === "epic") return 6
  if (bug.type === "story") return 5
  return PRIORITY_INDEX[bug.priority] ?? 0
}

export async function createSwarm(scene: Object3D, checkpoint: () => Promise<void>) {
  const group = new Group()
  group.name = "swarm"
  scene.add(group)

  const shellMaterial = new MeshStandardMaterial({ vertexColors: true, metalness: 0.32, roughness: 0.3, flatShading: true })
  const chassisMaterial = new MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.36, flatShading: true })
  const glowMaterial = new MeshBasicMaterial({ vertexColors: true })
  const loMaterial = new MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.4, flatShading: true })
  const texture = shadowTexture()
  const shadowMaterial = new MeshBasicMaterial({ color: 0x0a1430, map: texture, transparent: true, depthWrite: false })

  const geometries: BufferGeometry[] = []
  const shell: InstancedMesh[] = []
  const chassis: InstancedMesh[] = []
  const glow: InstancedMesh[] = []
  const lo: InstancedMesh[] = []
  const legRoots: Float32Array[] = []

  for (const arch of archetypes) {
    const hi: Parts = { shell: new Kit(), chassis: new Kit(), glow: new Kit() }
    arch.build(hi, 10)
    const parts = [hi.shell.build(), hi.chassis.build(), hi.glow.build()] as const
    const low = new Kit()
    const lowParts: Parts = { shell: new Kit(0.1), chassis: new Kit(0.16), glow: low }
    arch.build(lowParts, 5)
    low.parts.push(lowParts.shell.build(), lowParts.chassis.build())
    // Low-poly legs baked at rest.
    const legKit = new Kit()
    buildLeg(legKit, 4)
    const legGeo = legKit.build()
    for (let i = 0; i < LEGS; i++) {
      const side = i < 3 ? 1 : -1
      const row = i % 3
      const lean = (1 - row) * 0.55
      const yaw = side > 0 ? -lean : Math.PI + lean
      tmpE.set(0, 0, yaw)
      tmpQ.setFromEuler(tmpE)
      tmpM.compose(tmpP.set(arch.hips[row]!, arch.hipY * side, HIP_Z), tmpQ, tmpS.set(arch.legReach, arch.legReach, 1))
      low.addMatrix(legGeo.clone(), INK, tmpM)
    }
    legGeo.dispose()
    const loGeo = low.build()
    geometries.push(...parts, loGeo)
    shell.push(instanced(parts[0], shellMaterial, HI_CAP, true))
    chassis.push(instanced(parts[1], chassisMaterial, HI_CAP, false))
    glow.push(instanced(parts[2], glowMaterial, HI_CAP, true))
    lo.push(instanced(loGeo, loMaterial, LO_CAP, true))
    // Hip offsets and rest yaw per leg: x, y, yaw, side.
    const roots = new Float32Array(LEGS * 4)
    for (let i = 0; i < LEGS; i++) {
      const side = i < 3 ? 1 : -1
      const row = i % 3
      const lean = (1 - row) * 0.55
      roots[i * 4] = arch.hips[row]!
      roots[i * 4 + 1] = arch.hipY * side
      roots[i * 4 + 2] = side > 0 ? -lean : Math.PI + lean
      roots[i * 4 + 3] = side
    }
    legRoots.push(roots)
    await checkpoint()
  }

  const legKit = new Kit()
  buildLeg(legKit, 10)
  const legGeometry = legKit.build()
  const shadowGeometry = new PlaneGeometry(2, 2)
  const armor = armorGeometry()
  const ring = reopenGeometry()
  geometries.push(legGeometry, shadowGeometry, armor, ring)

  const legs = instanced(legGeometry, chassisMaterial, HI_CAP * LEGS, false)
  const shadows = instanced(shadowGeometry, shadowMaterial, CAP, false)
  shadows.renderOrder = -1
  const armors = instanced(armor, chassisMaterial, CAP, false)
  const rings = instanced(ring, glowMaterial, CAP, true)

  group.add(shadows, ...lo, ...shell, ...chassis, ...glow, legs, armors, rings)

  // Linear colour triplets: priorities, then zombie, then reopen.
  const palette = new Float32Array((PRIORITY_COLORS.length + 4) * 3)
  const setPalette = (i: number, hex: number): void => {
    tmpC.set(hex)
    palette[i * 3] = tmpC.r; palette[i * 3 + 1] = tmpC.g; palette[i * 3 + 2] = tmpC.b
  }
  PRIORITY_COLORS.forEach((hex, i) => setPalette(i, hex))
  const P_ZOMBIE = PRIORITY_COLORS.length, P_REOPEN = P_ZOMBIE + 1, P_WHITE = P_ZOMBIE + 2, P_FROST = P_ZOMBIE + 3
  setPalette(P_ZOMBIE, ZOMBIE)
  setPalette(P_REOPEN, REOPEN)
  setPalette(P_WHITE, 0xffffff)
  setPalette(P_FROST, 0xd2f4ff)

  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)")
  const tracks = new Map<number, Track>()
  const pool: Track[] = []
  const counts = new Int32Array(archetypes.length * 2)
  let stamp = 0
  let lastTime = Number.NaN

  function update(frame: WorldFrame): void {
    const { view, time } = frame
    const dt = Number.isFinite(lastTime) ? Math.min(0.1, Math.max(0, time - lastTime)) : 0
    lastTime = time
    stamp++

    const left = frame.left, right = frame.right, top = frame.top, bottom = frame.bottom
    const bugs = view.bugs
    // Pass 1: how many are on screen, to pick the level of detail.
    let visible = 0
    for (const bug of bugs) {
      const m = bug.radius * 1.6 + 12
      const { x, y } = bug.position
      if (x > left - m && x < right + m && y > top - m && y < bottom + m) visible++
    }
    const crowded = visible > DETAIL_MAX

    counts.fill(0)
    let detailed = 0, legCount = 0, shadowCount = 0, armorCount = 0, ringCount = 0
    const players = view.players

    for (const bug of bugs) {
      const { x, y } = bug.position
      let track = tracks.get(bug.id)
      if (!track) {
        track = pool.pop() ?? { x: 0, y: 0, heading: 0, speed: 0, clock: 0, seen: 0 }
        track.x = x; track.y = y; track.speed = 0; track.clock = (bug.id * 1.618) % (Math.PI * 2)
        track.heading = 0
        let best = Infinity
        for (const p of players) {
          const d = (p.position.x - x) ** 2 + (p.position.y - y) ** 2
          if (d < best) { best = d; track.heading = Math.atan2(p.position.y - y, p.position.x - x) }
        }
        tracks.set(bug.id, track)
      }
      track.seen = stamp
      const frozen = hasFreeze(bug)
      const dx = x - track.x, dy = y - track.y
      const moved = Math.hypot(dx, dy)
      track.x = x; track.y = y
      const arch = archetypeOf(bug)
      const def = archetypes[arch]!
      if (!frozen && dt > 0) {
        track.speed += (Math.min(400, moved / dt) - track.speed) * Math.min(1, dt * 8)
        if (moved > 0.12 && moved < 60) {
          track.heading += wrap(Math.atan2(dy, dx) - track.heading) * Math.min(1, dt * 10)
        } else if (bug.type === "epic" && players.length > 0) {
          const p = players[0]!
          track.heading += wrap(Math.atan2(p.position.y - y, p.position.x - x) - track.heading) * Math.min(1, dt * 1.5)
        }
        track.clock += dt * def.gait * (3 + Math.min(14, track.speed * 0.09))
      }

      const margin = bug.radius * 1.6 + 12
      if (x < left - margin || x > right + margin || y < top - margin || y > bottom + margin) continue

      const appear = Math.min(1, bug.age / 0.4)
      const impact = Math.min(1, Math.max(0, bug.hitFlash * 10))
      const s = bug.radius * (0.4 + 0.6 * appear) * (reduced && reduced.matches ? 1 : 1 + .08 * impact)
      const yaw = -track.heading
      const wx = x, wy = -y
      const clock = track.clock
      const stride = frozen ? 0 : Math.min(1, 0.25 + track.speed / 90)
      const bob = frozen ? 0 : Math.abs(Math.sin(clock)) * 0.035 * s * stride
      const roll = frozen ? 0 : Math.sin(clock) * 0.05 * stride
      const z = BASE_Z + bob
      const ca = Math.cos(yaw), sa = Math.sin(yaw)

      const tint = impact > .38 ? P_WHITE : bug.resurrectedBy ? P_ZOMBIE : PRIORITY_INDEX[bug.priority] ?? 0
      const glowTint = bug.resurrectedBy ? P_ZOMBIE : frozen ? P_FROST : P_WHITE
      const big = arch >= 4
      const hi = detailed < (crowded ? (big ? CROWDED_DETAIL : 0) : DETAIL_MAX) && s * frame.scale >= DETAIL_PIXELS
      if (hi) {
        const i = counts[arch * 2]!++
        detailed++
        const sm = shell[arch]!, cm = chassis[arch]!, gm = glow[arch]!
        const se = sm.instanceMatrix.array as Float32Array
        writeMatrix(se, i * 16, wx, wy, z, yaw, roll, s, s, s)
        const cc = cm.instanceMatrix.array, gc = gm.instanceMatrix.array
        for (let j = i * 16; j < i * 16 + 16; j++) cc[j] = gc[j] = se[j]!
        writeColor(sm, i, palette, tint * 3)
        writeColor(gm, i, palette, glowTint * 3)

        const roots = legRoots[arch]!
        const le = legs.instanceMatrix.array as Float32Array
        const reach = def.legReach * s
        for (let l = 0; l < LEGS; l++) {
          const hx = roots[l * 4]! * s, hy = roots[l * 4 + 1]! * s
          const rest = roots[l * 4 + 2]!, side = roots[l * 4 + 3]!
          // Tripod gait: front and rear of one side move with the middle of the other.
          const phase = clock + ((l % 3) % 2 === (side > 0 ? 0 : 1) ? 0 : Math.PI)
          const swing = frozen ? 0 : Math.sin(phase) * 0.32 * stride * -side
          const lift = frozen ? 0 : Math.max(0, Math.cos(phase)) * 0.28 * stride
          writeMatrix(le, legCount * 16, wx + ca * hx - sa * hy, wy + sa * hx + ca * hy, z + HIP_Z * s, yaw + rest + swing, lift, reach, reach, s)
          legCount++
        }
      } else {
        const i = counts[arch * 2 + 1]!++
        if (i >= LO_CAP) continue
        const lm = lo[arch]!
        writeMatrix(lm.instanceMatrix.array as Float32Array, i * 16, wx, wy, z, yaw, roll, s, s, s)
        writeColor(lm, i, palette, tint * 3)
      }

      if (shadowCount < CAP) {
        const pulse = 1 - bob / (s * 0.2 + 1)
        writeMatrix(shadows.instanceMatrix.array as Float32Array, shadowCount * 16, wx - s * 0.06, wy - s * 0.08, 0.4, yaw, 0, s * def.length * 1.08 * pulse, s * 0.98 * pulse, 1)
        shadowCount++
      }
      if (bug.trait === "armored" && armorCount < CAP) {
        const as = s * def.armorScale
        writeMatrix(armors.instanceMatrix.array as Float32Array, armorCount * 16, wx - ca * s * 0.12, wy - sa * s * 0.12, z + def.armorZ * s, yaw, roll, as, as, as)
        armorCount++
      }
      if ((bug.trait === "reopens" || bug.reopened || bug.resurrectedBy !== null) && ringCount < CAP) {
        const rs = s * 1.32
        writeMatrix(rings.instanceMatrix.array as Float32Array, ringCount * 16, wx, wy, 2.2, (frozen ? 0 : time * 2.4) + bug.id, 0, rs, rs, rs)
        writeColor(rings, ringCount, palette, (bug.resurrectedBy ? P_ZOMBIE : P_REOPEN) * 3)
        ringCount++
      }
    }

    // Forget bugs that are gone; their tracks go back to the pool.
    if (tracks.size > bugs.length) {
      for (const [id, track] of tracks) {
        if (track.seen !== stamp) { tracks.delete(id); pool.push(track) }
      }
    }

    for (let a = 0; a < archetypes.length; a++) {
      const h = Math.min(HI_CAP, counts[a * 2]!)
      commit(shell[a]!, h)
      commit(chassis[a]!, h)
      commit(glow[a]!, h)
      commit(lo[a]!, Math.min(LO_CAP, counts[a * 2 + 1]!))
    }
    commit(legs, legCount)
    commit(shadows, shadowCount)
    commit(armors, armorCount)
    commit(rings, ringCount)
  }

  function dispose(): void {
    scene.remove(group)
    for (const child of group.children) (child as InstancedMesh).dispose()
    for (const geometry of geometries) geometry.dispose()
    shellMaterial.dispose(); chassisMaterial.dispose(); glowMaterial.dispose(); loMaterial.dispose(); shadowMaterial.dispose()
    texture.dispose()
    tracks.clear()
    pool.length = 0
  }

  return { update, dispose }
}
