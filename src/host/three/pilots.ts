import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3
} from "three"
import type { Object3D } from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import { DT } from "../../sim/constants.ts"
import { LEAN } from "./projection.ts"
import { palettes } from "../palette.ts"
import type { WorldFrame } from "./frame.ts"

// The developer: an orange-parka polar pilot with a wraparound visor and a
// chunky cannon. Local model space: X forward (aim), Y left, Z up; the root sits
// on the pilot's position at z 35 so every part stays inside the 35..80 band.
//
// Draw calls per pilot: shadow, two legs, parka, gear, glow, visor, sleeves,
// cannon, cannon glow, muzzle flash (only while firing), dash thrust (only
// while dashing): at most 12, usually 10. Geometry is built once and shared.

type Actor = WorldFrame["view"]["players"][number]

const BASE_Z = 35
const LOCAL_Z = 36
const SHADOW_Z = 0.4

const INK = "#0b1829"
const NAVY = "#1d3354"
const STEEL = "#253a57"
const TITANIUM = "#bcd8ee"
const TITANIUM_DARK = "#7093b4"
const FUR = "#f3e8d4"
const ACCENT = "#ff8a2a"
const CYAN = "#62f4ff"
const AQUA = "#2fd8ff"
const HOT = "#ffffff"
const AMBER = "#ffbf5a"

// ---------------------------------------------------------------- geometry

const scratchMatrix = new Matrix4()
const scratchQuat = new Quaternion()
const scratchEuler = new Euler()
const scratchPos = new Vector3()
const scratchScale = new Vector3()
const UP_Y = new Vector3(0, 1, 0)

/** Non-indexed, uv-free, painted: every part merges with every other. */
function paint(source: BufferGeometry, color: string): BufferGeometry {
  const geo = source.index ? source.toNonIndexed() : source
  if (geo !== source) source.dispose()
  if (geo.getAttribute("uv")) geo.deleteAttribute("uv")
  if (geo.getAttribute("uv1")) geo.deleteAttribute("uv1")
  const c = new Color(color)
  const count = geo.getAttribute("position").count
  const data = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    data[i * 3] = c.r
    data[i * 3 + 1] = c.g
    data[i * 3 + 2] = c.b
  }
  geo.setAttribute("color", new BufferAttribute(data, 3))
  return geo
}

/** Scale, then rotate (XYZ Euler), then place. */
function at(geo: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  scratchQuat.setFromEuler(scratchEuler.set(rx, ry, rz))
  geo.applyMatrix4(scratchMatrix.compose(scratchPos.set(x, y, z), scratchQuat, scratchScale.set(sx, sy, sz)))
  return geo
}

/** Point a Y-axis geometry from `a` to `b`. */
function along(geo: BufferGeometry, a: readonly number[], b: readonly number[]) {
  const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!, dz = b[2]! - a[2]!
  const len = Math.hypot(dx, dy, dz) || 1
  scratchQuat.setFromUnitVectors(UP_Y, scratchPos.set(dx / len, dy / len, dz / len))
  geo.applyMatrix4(scratchMatrix.compose(
    scratchPos.set((a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2, (a[2]! + b[2]!) / 2), scratchQuat, scratchScale.set(1, 1, 1)))
  return geo
}

const sphere = (r: number, w = 20, h = 14) => new SphereGeometry(r, w, h)
const box = (x: number, y: number, z: number, r = 1) =>
  new RoundedBoxGeometry(x, y, z, 2, Math.min(r, x / 2 - 0.01, y / 2 - 0.01, z / 2 - 0.01))
/** A cylinder along X. */
const rod = (r: number, len: number, sides = 16, r2 = r) => new CylinderGeometry(r2, r, len, sides).rotateZ(-Math.PI / 2)
/** A cylinder along Z. */
const post = (r: number, len: number, sides = 16, top = r) => new CylinderGeometry(top, r, len, sides).rotateX(Math.PI / 2)
/** A ring around X. */
const hoop = (r: number, tube: number, sides = 24) => new TorusGeometry(r, tube, 8, sides).rotateY(Math.PI / 2)
/** A ring around Z. */
const belt = (r: number, tube: number, sides = 32) => new TorusGeometry(r, tube, 8, sides)

function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  if (!merged) throw new Error("pilots: geometry merge failed")
  merged.computeBoundingSphere()
  return merged
}

// The face looks forward and a little up, so the top-down camera reads it.
const FACE_PITCH = 0.62
const FACE_N = [Math.cos(FACE_PITCH), 0, Math.sin(FACE_PITCH)] as const
const FACE_UP = [-Math.sin(FACE_PITCH), 0, Math.cos(FACE_PITCH)] as const
const FACE_C = [7.4, 0, 28.6] as const
/** A point on the face frame: u left, v up the visor, w out of it. */
function face(u: number, v: number, w: number): [number, number, number] {
  return [
    FACE_C[0] + FACE_N[0] * w + FACE_UP[0] * v,
    u,
    FACE_C[2] + FACE_N[2] * w + FACE_UP[2] * v
  ]
}

function parkaGeometry() {
  const g: BufferGeometry[] = []
  // Quilted puffer bands, widest at the hem.
  g.push(paint(at(post(1, 3.2, 28, 1), -0.5, 0, 4.4, 0, 0, 0, 13.6, 15.4, 1), HOT))
  g.push(paint(at(sphere(1, 24, 14), -0.8, 0, 9.2, 0, 0, 0, 13.2, 15.2, 6.6), HOT))
  g.push(paint(at(sphere(1, 24, 14), 0, 0, 14.6, 0, 0, 0, 13.4, 15.4, 6.6), HOT))
  g.push(paint(at(sphere(1, 24, 14), 0.4, 0, 20.2, 0, 0, 0, 12.4, 14.6, 6.2), HOT))
  // Shoulders.
  for (const s of [1, -1]) g.push(paint(at(sphere(6.2), 0, s * 11, 21.4, 0, 0, 0, 1.05, 0.95, 0.85), HOT))
  // Helmet-hood: a domed shell with a peaked back.
  g.push(paint(at(sphere(10, 24, 16), -0.4, 0, 27.4, 0, 0, 0, 1, 1, 0.92), HOT))
  g.push(paint(at(sphere(5), -6.4, 0, 30.4, 0, -0.3, 0, 1.35, 0.85, 0.85), HOT))
  return merge(g)
}

function gearGeometry() {
  const g: BufferGeometry[] = []
  // Fur ruff framing the face: a ring and a crown of tufts.
  g.push(paint(at(belt(7.3, 2.4, 28), ...face(0, 0, -0.8), 0, Math.PI / 2 - FACE_PITCH, 0, 1, 1.08, 1), FUR))
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const [x, y, z] = face(Math.cos(a) * 8.2, Math.sin(a) * 7.6, -1.2)
    g.push(paint(at(sphere(2.3, 10, 8), x, y, z), FUR))
  }
  // Hard-shell crest down the hood, and its brow lamp housing.
  g.push(paint(at(box(17, 3.4, 3, 1.2), -1.2, 0, 35.4, 0, 0.12, 0), TITANIUM_DARK))
  g.push(paint(at(box(4, 5.2, 2.6, 1), 5.6, 0, 34.4, 0, 0.35, 0), TITANIUM))
  // Quilting seams.
  g.push(paint(at(belt(1, 0.06, 32), -0.4, 0, 11.9, 0, 0, 0, 13.6, 15.5, 10), NAVY))
  g.push(paint(at(belt(1, 0.06, 32), 0.2, 0, 17.4, 0, 0, 0, 13.4, 15.3, 10), NAVY))
  // Utility belt with buckle and pouches.
  g.push(paint(at(belt(1, 0.11, 36), -0.6, 0, 6.6, 0, 0, 0, 13.9, 15.7, 12), INK))
  g.push(paint(at(box(2.4, 6, 3.6, 0.8), 13.2, 0, 6.6), TITANIUM))
  for (const s of [1, -1]) g.push(paint(at(box(4.6, 3, 4.4, 1), 6, s * 14.6, 7, 0, 0, s * 0.45), STEEL))
  // Harness straps and a chest plate.
  for (const s of [1, -1]) g.push(paint(at(box(2.2, 2.8, 15, 0.8), 11.4, s * 6.4, 14.6, 0, 0.18, 0), INK))
  g.push(paint(at(box(3, 9.6, 6.4, 1.2), 12.6, 0, 16.4, 0, 0.2, 0), TITANIUM))
  // Armoured shoulder pads, readable from above.
  for (const s of [1, -1]) {
    g.push(paint(at(box(9, 6, 3.2, 1.4), -0.4, s * 12.2, 26, s * 0.38, 0, 0), TITANIUM))
    g.push(paint(at(box(9.4, 1.4, 1.4, 0.6), -0.4, s * 9.4, 26.6, s * 0.38, 0, 0), INK))
  }
  // Backpack reactor: chassis, lid, side canisters, rear port, antennas.
  g.push(paint(at(box(10, 19, 17, 2.6), -14.6, 0, 19.4), STEEL))
  g.push(paint(at(box(8.6, 17, 1.6, 0.7), -14.4, 0, 28.4), TITANIUM))
  g.push(paint(at(box(1.4, 15, 12, 0.6), -19.8, 0, 19.4), INK))
  for (const s of [1, -1]) {
    g.push(paint(at(post(2.7, 15, 12), -14.8, s * 10.8, 19), TITANIUM_DARK))
    g.push(paint(at(post(3.1, 1.4, 12), -14.8, s * 10.8, 26.8), INK))
  }
  g.push(paint(at(hoop(4.4, 1.3), -20.6, 3.6, 18.6), ACCENT))
  g.push(paint(at(rod(3.2, 1.6, 16), -20.8, 3.6, 18.6), TITANIUM))
  g.push(paint(at(post(0.6, 13, 6), -17.6, -6, 35), INK))
  g.push(paint(at(post(0.55, 8, 6), -17.6, -2.2, 32.6), INK))
  g.push(paint(at(post(1.3, 2.2, 10), -17.6, -6, 30), TITANIUM_DARK))
  return merge(g)
}

function glowGeometry() {
  const g: BufferGeometry[] = []
  // Cyan rim around the visor and hot specular streaks across it.
  g.push(paint(at(belt(5.6, 0.42, 32), ...face(0, 0, 1.6), 0, Math.PI / 2 - FACE_PITCH, 0, 1, 1.12, 1), CYAN))
  g.push(paint(at(box(0.5, 1.1, 4.8, 0.2), ...face(2.4, 1.2, 4.2), -0.5, -FACE_PITCH, 0), HOT))
  g.push(paint(at(box(0.5, 0.8, 2.6, 0.2), ...face(3.9, -0.3, 3.9), -0.5, -FACE_PITCH, 0), HOT))
  g.push(paint(at(box(0.5, 0.6, 1.2, 0.2), ...face(-3.4, 2.6, 3.4), -0.4, -FACE_PITCH, 0), HOT))
  // Brow lamp.
  g.push(paint(at(box(1, 3.6, 1, 0.4), 7.7, 0, 35.2, 0, 0.35, 0), CYAN))
  // Reactor seams on the backpack lid, side cells, port core.
  for (const x of [-11.8, -14.4, -17]) g.push(paint(at(box(1, 12, 0.6, 0.3), x, 0, 29.4), CYAN))
  for (const s of [1, -1]) g.push(paint(at(box(1.2, 0.6, 9, 0.3), -14.8, s * 13.6, 19), AQUA))
  g.push(paint(at(rod(2, 0.6, 16), -21.8, 3.6, 18.6), CYAN))
  g.push(paint(at(sphere(1.3, 10, 8), -17.6, -6, 41.8), CYAN))
  g.push(paint(at(sphere(1, 10, 8), -17.6, -2.2, 37), AMBER))
  // Chest status bar, shoulder pad pips, belt light.
  g.push(paint(at(box(0.6, 6, 1.2, 0.3), 14.2, 0, 17.4, 0, 0.2, 0), CYAN))
  for (const s of [1, -1]) g.push(paint(at(sphere(0.9, 10, 8), 3.4, s * 12.6, 27.6), s > 0 ? CYAN : AMBER))
  return merge(g)
}

function visorGeometry() {
  const geo = at(sphere(1, 28, 18), ...face(0, 0, 0.6), 0, -FACE_PITCH, 0, 4.4, 5.9, 5.4)
  return merge([paint(geo, INK)])
}

/** One leg, hanging from a hip pivot at the origin; the sole rests at z -12.3. */
function legGeometry() {
  const g: BufferGeometry[] = []
  g.push(paint(along(new CapsuleGeometry(4.2, 5, 4, 12), [0, 0, 0], [1.4, 0, -6.8]), NAVY))
  g.push(paint(at(box(2.8, 5.4, 4.4, 1), 4, 0, -4.8, 0, 0.25, 0), TITANIUM))
  g.push(paint(at(box(10.4, 6.8, 5.4, 2), 2.4, 0, -9.2), INK))
  g.push(paint(at(box(3.4, 6.2, 3.8, 1.4), 6.6, 0, -9), TITANIUM_DARK))
  g.push(paint(at(box(11, 7.2, 1.6, 0.6), 2.4, 0, -11.5), STEEL))
  return merge(g)
}

// The arm rig: sleeves are parka, everything else is cannon.
const R_SHOULDER = [0.4, -11.4, 21] as const
const R_ELBOW = [7.2, -11.2, 18.4] as const
const R_HAND = [13.2, -6.6, 19.2] as const
const L_SHOULDER = [0.4, 11.4, 21] as const
const L_ELBOW = [9.6, 9.6, 19.2] as const
const L_HAND = [22.4, 0.4, 20.6] as const
const BORE_Y = -4
const BORE_Z = 21
export const MUZZLE_X = 36.6

function sleeveGeometry() {
  const g: BufferGeometry[] = []
  const limb = (a: readonly number[], b: readonly number[], r: number) => {
    const len = Math.max(0.1, Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!) - r * 0.4)
    g.push(paint(along(new CapsuleGeometry(r, len, 4, 14), a, b), HOT))
  }
  limb(R_SHOULDER, R_ELBOW, 4.4)
  limb(R_ELBOW, R_HAND, 3.8)
  limb(L_SHOULDER, L_ELBOW, 4.4)
  limb(L_ELBOW, L_HAND, 3.8)
  return merge(g)
}

function cannonGeometry() {
  const g: BufferGeometry[] = []
  // Fur cuffs and armoured gloves.
  const cuff = (elbow: readonly number[], hand: readonly number[]) => {
    const t = 0.78
    const p = [0, 1, 2].map(i => elbow[i]! + (hand[i]! - elbow[i]!) * t)
    const q = [0, 1, 2].map(i => p[i]! + (hand[i]! - elbow[i]!) * 0.1)
    g.push(paint(along(new TorusGeometry(3.6, 1.3, 8, 18).rotateX(-Math.PI / 2), p, q), FUR))
  }
  cuff(R_ELBOW, R_HAND)
  cuff(L_ELBOW, L_HAND)
  g.push(paint(at(sphere(3.6, 14, 10), R_HAND[0] + 1, R_HAND[1], R_HAND[2], 0, 0, 0, 1.25, 1.05, 0.95), INK))
  g.push(paint(at(box(3.6, 3.2, 1.2, 0.5), R_HAND[0] + 1.4, R_HAND[1], R_HAND[2] + 3.2), TITANIUM_DARK))
  g.push(paint(at(sphere(3.4, 14, 10), L_HAND[0] + 0.6, L_HAND[1], L_HAND[2], 0, 0, 0, 1.2, 1.05, 0.95), INK))
  g.push(paint(at(box(3.4, 3, 1.2, 0.5), L_HAND[0] + 1, L_HAND[1], L_HAND[2] + 3), TITANIUM_DARK))
  // Receiver: titanium shell, dark under-panel, orange band, stock, rail.
  g.push(paint(at(box(15, 9.2, 9.4, 2.4), 19, BORE_Y, BORE_Z), TITANIUM))
  g.push(paint(at(box(11, 9.8, 4.6, 1.4), 19.6, BORE_Y, BORE_Z - 2.6), STEEL))
  g.push(paint(at(box(2.6, 9.9, 9.9, 0.9), 14.4, BORE_Y, BORE_Z), ACCENT))
  g.push(paint(at(box(7, 7.4, 7.6, 2), 9.6, BORE_Y - 0.4, BORE_Z - 0.6), INK))
  g.push(paint(at(box(13, 3, 2, 0.8), 19.6, BORE_Y, BORE_Z + 5.4), INK))
  g.push(paint(at(box(4.6, 3.6, 3, 1), 16.8, BORE_Y, BORE_Z + 7.2), STEEL))
  g.push(paint(at(rod(1.3, 1.2, 12), 19.4, BORE_Y, BORE_Z + 7.2), TITANIUM))
  // Side energy drum.
  g.push(paint(at(rod(3.1, 9, 8), 18.4, BORE_Y - 5.6, BORE_Z - 0.6), TITANIUM_DARK))
  g.push(paint(at(rod(3.4, 1.2, 8), 13.6, BORE_Y - 5.6, BORE_Z - 0.6), INK))
  g.push(paint(at(rod(3.4, 1.2, 8), 23.2, BORE_Y - 5.6, BORE_Z - 0.6), INK))
  // Barrel: hex shroud, core, faceted muzzle brake, dark bore.
  g.push(paint(at(rod(2.7, 9, 16), 30.4, BORE_Y, BORE_Z), INK))
  g.push(paint(at(rod(3.9, 4.4, 6), 28.2, BORE_Y, BORE_Z, Math.PI / 6), STEEL))
  g.push(paint(at(rod(4.1, 2.8, 6, 3.6), 35, BORE_Y, BORE_Z, Math.PI / 6), TITANIUM))
  g.push(paint(at(rod(1.8, 0.4, 12), MUZZLE_X + 0.1, BORE_Y, BORE_Z), "#02060c"))
  return merge(g)
}

function cannonGlowGeometry() {
  const g: BufferGeometry[] = []
  for (const s of [1, -1]) g.push(paint(at(box(11, 0.8, 0.8, 0.3), 19.4, BORE_Y + s * 4.5, BORE_Z + 4.3), CYAN))
  for (const x of [31.4, 33]) g.push(paint(at(hoop(3.05, 0.5, 20), x, BORE_Y, BORE_Z), CYAN))
  g.push(paint(at(box(6, 0.6, 1.2, 0.3), 18.4, BORE_Y - 8.8, BORE_Z - 0.6), AQUA))
  g.push(paint(at(box(1.2, 2.2, 0.5, 0.2), 16.8, BORE_Y, BORE_Z + 8.8), HOT))
  g.push(paint(at(sphere(0.9, 10, 8), 24.6, BORE_Y + 4.4, BORE_Z + 3.4), AMBER))
  return merge(g)
}

/** A hot star in the XY plane, white at the core, tinted at the tips. */
function flashGeometry() {
  const shape = new Shape()
  const points = 8
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2
    const r = i % 2 === 0 ? (i % 4 === 0 ? 1 : 0.62) : 0.24
    const x = Math.cos(a) * r, y = Math.sin(a) * r
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  const geo = paint(new ShapeGeometry(shape), HOT)
  const pos = geo.getAttribute("position")
  const col = geo.getAttribute("color")
  const core = new Color(HOT), edge = new Color(AMBER), tip = new Color(CYAN), mix = new Color()
  for (let i = 0; i < pos.count; i++) {
    const d = Math.min(1, Math.hypot(pos.getX(i), pos.getY(i)))
    mix.copy(core).lerp(d > 0.7 ? tip : edge, Math.min(1, d * 1.4))
    col.setXYZ(i, mix.r, mix.g, mix.b)
  }
  geo.computeBoundingSphere()
  return geo
}

function shadowTexture() {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1
      const d = Math.hypot(dx, dy)
      // A tight contact core inside a soft penumbra.
      const soft = Math.max(0, 1 - d) ** 1.6
      const core = Math.max(0, 1 - d / 0.55) ** 0.8
      const a = Math.min(1, soft * 0.55 + core * 0.5)
      const i = (y * size + x) * 4
      data[i] = data[i + 1] = data[i + 2] = 255
      data[i + 3] = Math.round(a * 255)
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat)
  tex.needsUpdate = true
  return tex
}

// ---------------------------------------------------------------- motion

const TAU = Math.PI * 2
const wrap = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU)
const approach = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt))
const approachAngle = (from: number, to: number, rate: number, dt: number) =>
  wrap(from + wrap(to - from) * (1 - Math.exp(-rate * dt)))

/** A slightly under-damped spring: settles fast, overshoots a touch. */
interface Spring { x: number; v: number }
function spring(s: Spring, target: number, dt: number, k = 170, c = 15) {
  let left = dt
  while (left > 0) {
    const h = Math.min(left, 1 / 120)
    s.v += (k * (target - s.x) - c * s.v) * h
    s.x += s.v * h
    left -= h
  }
}

// ---------------------------------------------------------------- module

interface Shared {
  parka: BufferGeometry
  gear: BufferGeometry
  glow: BufferGeometry
  visor: BufferGeometry
  leg: BufferGeometry
  sleeves: BufferGeometry
  cannon: BufferGeometry
  cannonGlow: BufferGeometry
  flash: BufferGeometry
  shadowPlane: BufferGeometry
  shadowMap: DataTexture
  gearMat: MeshStandardMaterial
  visorMat: MeshPhongMaterial
  glowMat: MeshBasicMaterial
  flashMat: MeshBasicMaterial
  shadowMat: MeshBasicMaterial
}

async function buildShared(checkpoint: () => Promise<void>): Promise<Shared> {
  const shadowMap = shadowTexture()
  const parka = parkaGeometry()
  await checkpoint()
  const gear = gearGeometry()
  await checkpoint()
  const glow = glowGeometry()
  const visor = visorGeometry()
  const leg = legGeometry()
  await checkpoint()
  return {
    parka, gear, glow, visor, leg,
    sleeves: sleeveGeometry(),
    cannon: cannonGeometry(),
    cannonGlow: cannonGlowGeometry(),
    flash: flashGeometry(),
    shadowPlane: new PlaneGeometry(1, 1),
    shadowMap,
    gearMat: new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.18 }),
    visorMat: new MeshPhongMaterial({ color: 0x08101d, specular: 0xc8f4ff, shininess: 140, emissive: 0x03101c }),
    glowMat: new MeshBasicMaterial({ vertexColors: true }),
    flashMat: new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }),
    shadowMat: new MeshBasicMaterial({ color: 0x050d1c, map: shadowMap, transparent: true, opacity: 0.62, depthWrite: false })
  }
}

class Pilot {
  readonly root = new Group()
  readonly shadow: Mesh
  private readonly lean = new Group()
  private readonly torso = new Group()
  private readonly rig = new Group()
  private readonly tip = new Vector3()
  private tipReady = false
  private readonly lower = new Group()
  private readonly legL: Mesh
  private readonly legR: Mesh
  private readonly flash: Mesh
  private readonly thrust: Mesh
  private readonly jacket: MeshStandardMaterial
  private jacketHex = ""

  private primed = false
  private lastX = 0
  private lastY = 0
  private vx = 0
  private vy = 0
  private aimYaw = 0
  private torsoYaw = 0
  private lowerYaw = 0
  private stride = 0
  private kick = 0
  private flashT = 0
  private shots = 0
  private lastCooldown = 0
  private readonly leanX: Spring = { x: 0, v: 0 }
  private readonly leanY: Spring = { x: 0, v: 0 }
  private readonly bounce: Spring = { x: 0, v: 0 }

  private readonly seed: number

  constructor(scene: Object3D, shared: Shared, seed: number) {
    this.seed = seed
    this.jacket = new MeshStandardMaterial({ color: 0xff9a3c, roughness: 0.66, metalness: 0, emissive: 0x000000 })
    const mesh = (geo: BufferGeometry, mat: MeshStandardMaterial | MeshPhongMaterial | MeshBasicMaterial, parent: Group) => {
      const m = new Mesh(geo, mat)
      m.matrixAutoUpdate = false
      m.updateMatrix()
      parent.add(m)
      return m
    }
    this.root.add(this.lower, this.lean)
    this.lean.add(this.torso)
    this.torso.add(this.rig)
    this.rig.rotation.order = "ZYX"
    this.legL = mesh(shared.leg, shared.gearMat, this.lower)
    this.legR = mesh(shared.leg, shared.gearMat, this.lower)
    for (const leg of [this.legL, this.legR]) leg.matrixAutoUpdate = true
    this.legL.position.set(0, 6.2, 12.3)
    this.legR.position.set(0, -6.2, 12.3)
    mesh(shared.parka, this.jacket, this.torso)
    mesh(shared.gear, shared.gearMat, this.torso)
    mesh(shared.glow, shared.glowMat, this.torso)
    mesh(shared.visor, shared.visorMat, this.torso)
    mesh(shared.sleeves, this.jacket, this.rig)
    mesh(shared.cannon, shared.gearMat, this.rig)
    mesh(shared.cannonGlow, shared.glowMat, this.rig)
    this.flash = new Mesh(shared.flash, shared.flashMat)
    this.flash.position.set(MUZZLE_X + 3.6, BORE_Y, BORE_Z + 1)
    this.flash.visible = false
    this.flash.renderOrder = 2
    this.rig.add(this.flash)
    this.thrust = new Mesh(shared.flash, shared.flashMat)
    this.thrust.visible = false
    this.thrust.renderOrder = 2
    this.root.add(this.thrust)
    this.shadow = new Mesh(shared.shadowPlane, shared.shadowMat)
    this.shadow.renderOrder = -1
    scene.add(this.root, this.shadow)
  }

  update(actor: Actor, color: string, local: boolean, visible: boolean, time: number, dt: number) {
    const { x, y } = actor.position
    const wx = x, wy = -y

    if (this.jacketHex !== color) {
      this.jacketHex = color
      this.jacket.color.set(color)
    }

    // Movement from where the pilot was: the view carries no velocity.
    if (!this.primed || Math.hypot(x - this.lastX, y - this.lastY) > 160) {
      this.primed = true
      this.vx = this.vy = 0
      this.lastCooldown = actor.fireCooldown
    } else if (dt > 0) {
      this.vx = approach(this.vx, (x - this.lastX) / dt, 18, dt)
      this.vy = approach(this.vy, (y - this.lastY) / dt, 18, dt)
    }
    this.lastX = x
    this.lastY = y

    // Aim: correct for the barrel's side offset so the bore lines up with the cursor.
    const ax = actor.aim.x - x, ay = actor.aim.y - y
    const reach = Math.hypot(ax, ay)
    if (reach > 1e-3) this.aimYaw = wrap(-Math.atan2(ay, ax) + Math.atan2(-BORE_Y, Math.max(40, reach)))

    // Age the previous impulse before starting the next. A long frame
    // should never swallow the new flash or weaken its first recoil.
    this.kick *= Math.exp(-dt * 16)
    this.flashT = Math.max(0, this.flashT - dt)
    // Ignore a one-tick correction when the server confirms the predicted shot.
    if (actor.fireCooldown > this.lastCooldown + DT + 1e-4) {
      this.kick = 1
      this.flashT = 0.07
      this.shots++
    }
    this.lastCooldown = actor.fireCooldown

    const dashing = actor.dashTime > 0
    const speed = Math.hypot(this.vx, this.vy)
    const moving = Math.min(1, speed / 200)
    const heading = -Math.atan2(this.vy, this.vx)

    // Torso swings to the aim with a little lag; the cannon tracks it exactly.
    this.torsoYaw = approachAngle(this.torsoYaw, this.aimYaw, 16, dt)
    const twist = wrap(this.aimYaw - this.torsoYaw)
    if (Math.abs(twist) > 0.45) this.torsoYaw = wrap(this.aimYaw - Math.sign(twist) * 0.45)

    // Hips face the run; backpedal instead of turning around.
    let backwards = 1
    let hipTarget = this.torsoYaw
    if (moving > 0.15) {
      hipTarget = heading
      if (Math.abs(wrap(heading - this.aimYaw)) > 1.9) {
        hipTarget = wrap(heading + Math.PI)
        backwards = -1
      }
    }
    this.lowerYaw = approachAngle(this.lowerYaw, hipTarget, 12, dt)
    this.stride += dt * (2 + speed * 0.05) * backwards * (moving > 0.05 ? 1 : 0)

    const swing = dashing ? 0 : Math.sin(this.stride * 2.2) * 0.75 * moving
    this.legL.rotation.y = dashing ? -0.55 : swing
    this.legR.rotation.y = dashing ? -0.2 : -swing
    this.legL.position.z = 12.3 + Math.max(0, Math.sin(this.stride * 2.2)) * 2 * moving
    this.legR.position.z = 12.3 + Math.max(0, -Math.sin(this.stride * 2.2)) * 2 * moving

    // Lean into the motion (world frame) through springs, harder in a dash.
    const lean = dashing ? 0.0011 : 0.00065
    spring(this.leanX, Math.max(-0.42, Math.min(0.42, this.vx * lean)), dt)
    spring(this.leanY, Math.max(-0.42, Math.min(0.42, -this.vy * lean)), dt)
    this.lean.rotation.set(-this.leanY.x, this.leanX.x, 0)

    // Footfall bob, idle breathing, squash on landing, crouch in a dash.
    const bobTarget = Math.abs(Math.sin(this.stride * 2.2)) * 1.6 * moving - (dashing ? 3 : 0)
    spring(this.bounce, bobTarget, dt, 220, 14)
    const breathe = Math.sin(time * 2.4 + this.seed * 1.7) * 0.016
    this.lean.position.z = this.bounce.x
    this.torso.scale.set(1 - breathe * 0.5, 1 - breathe * 0.5, 1 + breathe - this.bounce.v * 0.0025)

    this.torso.rotation.z = this.torsoYaw
    this.lower.rotation.z = this.lowerYaw

    // Recoil: the rig slides back and noses up, then springs home.
    this.rig.rotation.set(0, -0.12 * this.kick, twist)
    this.rig.position.set(-3.2 * this.kick * Math.cos(twist), -3.2 * this.kick * Math.sin(twist), 0)

    const firing = this.flashT > 0
    this.flash.visible = firing
    if (firing) {
      const pop = 0.75 + 0.35 * Math.abs(Math.sin(this.shots * 2.399))
      const life = this.flashT / 0.07
      this.flash.scale.set(9.5 * pop * (0.6 + life * 0.4), 6.8 * pop, 1)
      this.flash.rotation.set(0, 0, (this.shots * 0.9) % 0.5 - 0.25)
    }

    // Dash: a reactor plume streams away from the direction of travel.
    this.thrust.visible = dashing
    if (dashing) {
      const dx = actor.dashDirection.x, dy = actor.dashDirection.y
      const dyaw = -Math.atan2(dy, dx)
      const flicker = 0.85 + 0.15 * Math.sin(time * 70 + this.seed)
      this.thrust.rotation.set(0, 0, dyaw)
      this.thrust.position.set(-Math.cos(dyaw) * 24, -Math.sin(dyaw) * 24, 20)
      this.thrust.scale.set(16 * flicker, 6.5, 1)
    }

    // Hurt glow on the parka while invulnerable after a hit.
    const hurt = actor.invulnerable > 0 && actor.buffs.unitTest <= 0 && !dashing
    this.jacket.emissive.setRGB(hurt ? 0.18 : 0, hurt ? 0.05 : 0, hurt ? 0.03 : 0)

    this.root.position.set(wx, wy, local ? LOCAL_Z : BASE_Z)
    this.tipReady = false
    this.root.visible = visible

    // Contact shadow, nudged away from the key light and stretched by speed.
    const stretch = 1 + Math.min(0.5, speed / 1400)
    this.shadow.visible = visible
    this.shadow.position.set(wx + 3.5 + this.leanX.x * 10, wy + 8 + this.leanY.x * 10, SHADOW_Z)
    this.shadow.rotation.set(0, 0, speed > 30 ? heading : this.torsoYaw)
    this.shadow.scale.set(46 * stretch, 40, 1)
  }

  // Project the animated barrel into the same Y-down plane as the shots.
  // All bullets in a volley share one transform, including lean and recoil.
  muzzle() {
    if (!this.tipReady) {
      this.rig.localToWorld(this.tip.set(MUZZLE_X, BORE_Y, BORE_Z))
      this.tip.y = -this.tip.y - LEAN * this.tip.z
      this.tipReady = true
    }
    return this.tip
  }

  dispose() {
    this.root.removeFromParent()
    this.shadow.removeFromParent()
    this.jacket.dispose()
  }
}

export async function createPilots(scene: Object3D, checkpoint: () => Promise<void>) {
  const shared = await buildShared(checkpoint)
  const pilots = new Map<number, Pilot>()
  const seen = new Set<number>()
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)")
  let lastTime: number | null = null

  function update(frame: WorldFrame) {
    const view = frame.view
    const dt = lastTime === null ? 0 : Math.max(0, Math.min(0.1, frame.time - lastTime))
    lastTime = frame.time
    const party = view.players.length > 1
    const levelJacket = (palettes as Record<string, { jacket: string } | undefined>)[view.level.id]?.jacket ?? "#ff9a3c"
    const localSlot = view.player?.slot ?? -1
    // Keep the silhouette and thruster visible throughout a dash.
    const blinkOff = !(reduced && reduced.matches) && Math.floor(frame.time * 20) % 2 === 0

    seen.clear()
    for (const actor of view.players) {
      seen.add(actor.slot)
      let pilot = pilots.get(actor.slot)
      if (!pilot) {
        pilot = new Pilot(scene, shared, actor.slot)
        pilots.set(actor.slot, pilot)
      }
      const down = actor.hp <= 0 && party
      const blinking = actor.dashTime <= 0 && actor.invulnerable > 0 && actor.buffs.unitTest <= 0 && blinkOff
      const color = party ? actor.color : levelJacket
      pilot.update(actor, color, actor.slot === localSlot, !down && !blinking, frame.time, dt)
    }
    for (const [slot, pilot] of pilots) {
      if (seen.has(slot)) continue
      pilot.dispose()
      pilots.delete(slot)
    }
  }

  function dispose() {
    for (const pilot of pilots.values()) pilot.dispose()
    pilots.clear()
    for (const value of Object.values(shared)) (value as { dispose(): void }).dispose()
  }

  return { update, dispose, muzzle: (slot: number) => pilots.get(slot)?.muzzle() }
}
