import { BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, Shape, type Material, type Object3D } from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"

/**
 * Small kit shared by the two final bosses (Legacy and Production): a fresh
 * palette per model, and helpers that drop bevelled hard-surface parts into a
 * group. Every part faces the camera on +Z; depth is its thickness along Z.
 */

export interface FinalPalette {
  /** Ice titanium armour, lit. */
  armor: MeshStandardMaterial
  /** Paler bevel caps and glints. */
  frost: MeshStandardMaterial
  /** Navy plating in shadow. */
  navy: MeshStandardMaterial
  /** Ink black recesses, visors and holes. */
  ink: MeshStandardMaterial
  /** Gunmetal joints, pistons and bolts. */
  steel: MeshStandardMaterial
  /** Hot white specular stripes. */
  glint: MeshBasicMaterial
}

// A common brushed finish lets the batcher combine all the alloys of a
// moving part into one draw, preserving each panel's colour at its vertices.
const alloy = (color: number) => new MeshStandardMaterial({ color, metalness: .32, roughness: .36 })

export const finalPalette = (): FinalPalette => ({
  armor: alloy(0xa9d3ea),
  frost: alloy(0xe4f6ff),
  navy: alloy(0x24416b),
  ink: alloy(0x08101f),
  steel: alloy(0x5e7f9f),
  glint: new MeshBasicMaterial({ color: 0xf4fdff })
})

export const glow = (color: number): MeshBasicMaterial => new MeshBasicMaterial({ color })

/** Marks a mesh so it keeps its own material and is never merged away. */
export const dynamic = <T extends Object3D>(o: T): T => {
  o.userData["dynamic"] = true
  return o
}

export const place = <T extends Object3D>(parent: Object3D, o: T, x = 0, y = 0, z = 0, rz = 0): T => {
  o.position.set(x, y, z)
  o.rotation.z = rz
  parent.add(o)
  return o
}

export const mesh = (parent: Object3D, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0, rz = 0): Mesh =>
  place(parent, new Mesh(geometry, material), x, y, z, rz)

/** A bevelled box centred at (x, y, z). */
export const block = (parent: Object3D, material: Material, w: number, h: number, d: number, x: number, y: number, z: number, bevel = 1.6, rz = 0): Mesh => {
  const r = Math.max(0.05, Math.min(bevel, w / 2 - 0.05, h / 2 - 0.05, d / 2 - 0.05))
  return mesh(parent, new RoundedBoxGeometry(w, h, d, r < 1 ? 1 : 2, r), material, x, y, z, rz)
}

/** An extruded polygon in the XY plane (flat list x0, y0, x1, y1…), from z to z + depth. */
export const slab = (parent: Object3D, material: Material, points: ReadonlyArray<number>, depth: number, z: number, bevel = 0.8, x = 0, y = 0, rz = 0): Mesh => {
  const shape = new Shape()
  for (let i = 0; i < points.length; i += 2) {
    const px = points[i] ?? 0
    const py = points[i + 1] ?? 0
    if (i === 0) shape.moveTo(px, py)
    else shape.lineTo(px, py)
  }
  shape.closePath()
  const b = Math.max(0, Math.min(bevel, depth / 2 - 0.05))
  const geometry = new ExtrudeGeometry(shape, { depth: depth - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 6 })
  geometry.translate(0, 0, b)
  return mesh(parent, geometry, material, x, y, z, rz)
}

/** An annular sector from angle a0 to a1 between radii r0 and r1, extruded from z to z + depth. */
export const sector = (parent: Object3D, material: Material, r0: number, r1: number, a0: number, a1: number, depth: number, z: number, bevel = 1): Mesh => {
  const shape = new Shape()
  shape.moveTo(Math.cos(a0) * r1, Math.sin(a0) * r1)
  shape.absarc(0, 0, r1, a0, a1, false)
  shape.lineTo(Math.cos(a1) * r0, Math.sin(a1) * r0)
  shape.absarc(0, 0, r0, a1, a0, true)
  shape.closePath()
  const b = Math.max(0, Math.min(bevel, depth / 2 - 0.05))
  const geometry = new ExtrudeGeometry(shape, { depth: depth - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 10 })
  geometry.translate(0, 0, b)
  return mesh(parent, geometry, material, 0, 0, z)
}

/** A round stud or lens facing the camera. */
export const stud = (parent: Object3D, material: Material, r: number, h: number, x: number, y: number, z: number, sides = 10): Mesh => {
  const m = mesh(parent, new CylinderGeometry(r, r * 1.08, h, sides), material, x, y, z + h / 2)
  m.rotation.x = Math.PI / 2
  return m
}

/** A faceted spike of length `length` pointing along angle `a` in the XY plane, base at (x, y). */
export const spike = (parent: Object3D, material: Material, length: number, r: number, x: number, y: number, z: number, a: number, sides = 4): Mesh => {
  const geometry = new ConeGeometry(r, length, sides)
  geometry.translate(0, length / 2, 0)
  const m = mesh(parent, geometry, material, x, y, z, a - Math.PI / 2)
  m.scale.z = 0.7
  return m
}

/** An angry slanted eye pair, each eye a parallelogram, mirrored about x = 0. */
export const angryEyes = (parent: Object3D, material: Material, gap: number, y: number, z: number, w: number, h: number, slant: number, depth = 1.4): Mesh[] =>
  ([-1, 1] as const).map((s) => {
    const inner = gap / 2
    const outer = gap / 2 + w
    // Inner corner lower than the outer one: a frown.
    const pts = [s * inner, y - slant, s * outer, y, s * outer, y + h * 0.55, s * inner, y + h - slant * 1.4]
    // Extrusion fixes the winding of the mirrored eye on its own.
    return slab(parent, material, pts, depth, z, 0.3)
  })

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
