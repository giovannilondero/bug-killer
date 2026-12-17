import { AdditiveBlending, NormalBlending, BufferGeometry, Color, Euler, ExtrudeGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Shape, Vector3 } from "three"
import type { Material, Object3D } from "three"
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

/**
 * Small building kit shared by the two "twin" bosses (Merge Conflict and Race
 * Condition): fresh geometry and materials on every call, no caches.
 */

export const TWIN_PALETTE = {
  titanium: 0xc4dcee,
  ice: 0x9ec3e0,
  steel: 0x6f8fb0,
  gunmetal: 0x3a4f6e,
  ink: 0x111a30,
  navy: 0x1d2b4c,
  orange: 0xff8a2a,
  gold: 0xf0b62e,
  goldDark: 0x9a6512,
  white: 0xffffff
} as const

/**
 * One finish for every hard-surface part, so the parent's batching folds all
 * of a group's static armor into a single vertex-colored draw. Callers' finish
 * hints are kept only as a nudge on the color's brightness.
 */
export const standard = (color: number, metalness = 0.55, roughness = 0.38): MeshStandardMaterial => {
  const tone = new Color(color).multiplyScalar(1 + (metalness - 0.55) * 0.25 - (roughness - 0.38) * 0.3)
  return new MeshStandardMaterial({ color: tone, metalness: 0.6, roughness: 0.34 })
}

export const glow = (color: number | Color, opacity = 1, additive = false): MeshBasicMaterial =>
  new MeshBasicMaterial({
    color,
    transparent: opacity < 1 || additive,
    opacity,
    depthWrite: !additive,
    blending: additive ? AdditiveBlending : NormalBlending,
    toneMapped: false
  })

/** Hard-edged facets: unshared vertices so each face carries its own normal. */
export const faceted = <G extends BufferGeometry>(geometry: G): BufferGeometry => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  if (flat !== geometry) geometry.dispose()
  flat.computeVertexNormals()
  return flat
}

export const rounded = (w: number, h: number, d: number, bevel = 2.2): BufferGeometry =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(bevel, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01))

/** A flat outline (XY) extruded toward the viewer (+Z) with a chamfered rim. */
export const slab = (outline: ReadonlyArray<readonly [number, number]>, depth: number, bevel = 2): BufferGeometry => {
  const shape = new Shape()
  outline.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)))
  shape.closePath()
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 })
}

export interface Placement {
  x?: number
  y?: number
  z?: number
  rx?: number
  ry?: number
  rz?: number
  sx?: number
  sy?: number
  sz?: number
  dynamic?: boolean
}

export const put = (parent: Object3D, geometry: BufferGeometry, material: Material, at: Placement = {}): Mesh => {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(at.x ?? 0, at.y ?? 0, at.z ?? 0)
  mesh.rotation.set(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0)
  mesh.scale.set(at.sx ?? 1, at.sy ?? 1, at.sz ?? 1)
  if (at.dynamic) mesh.userData.dynamic = true
  parent.add(mesh)
  return mesh
}

export const group = (parent: Object3D, x = 0, y = 0, z = 0): Group => {
  const g = new Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}

/** Parses a CSS hex color into `into`, keeping `fallback` when it isn't one. */
export const cssColor = (into: Color, css: string, fallback: number): Color => {
  if (/^#[0-9a-f]{6}$/i.test(css)) return into.set(css)
  return into.setHex(fallback)
}

/** 0 at full health, 1 at none. */
export const rageOf = (hp: number, maxHp: number): number => (maxHp > 0 ? Math.min(1, Math.max(0, 1 - hp / maxHp)) : 0)

const scratch = { m: new Matrix4(), q: new Quaternion(), e: new Euler(), p: new Vector3(), s: new Vector3() }

/**
 * Bakes several placed geometries into one (positions and normals only), for
 * parts that share a material whose color changes at run time and so cannot
 * be batched by the parent.
 */
export const fuse = (parts: ReadonlyArray<readonly [BufferGeometry, Placement]>): BufferGeometry => {
  const { m, q, e, p, s } = scratch
  const list = parts.map(([source, at]) => {
    const geometry = source.index ? source.toNonIndexed() : source
    if (geometry !== source) source.dispose()
    for (const name of Object.keys(geometry.attributes)) if (name !== "position" && name !== "normal") geometry.deleteAttribute(name)
    e.set(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0)
    q.setFromEuler(e)
    m.compose(p.set(at.x ?? 0, at.y ?? 0, at.z ?? 0), q, s.set(at.sx ?? 1, at.sy ?? 1, at.sz ?? 1))
    geometry.applyMatrix4(m)
    return geometry
  })
  const merged = mergeGeometries(list)
  for (const geometry of list) geometry.dispose()
  if (!merged) throw new Error("twins: parts could not be fused")
  return merged
}

/**
 * Moves a static sub-assembly's parts up into `parent`, keeping where they
 * sit, so the parent's batching merges them with the rest of the armor.
 */
export const flatten = (parent: Object3D, assembly: Object3D): void => {
  parent.updateWorldMatrix(true, true)
  for (const child of assembly.children.slice()) parent.attach(child)
  parent.remove(assembly)
}
