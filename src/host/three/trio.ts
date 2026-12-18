/**
 * Shared parts for the hand-built boss models (Crash, 2FA, Undefined): faceted
 * extruded plates with chamfered bevels, flat glowing strips, additive halos.
 *
 * Every helper makes fresh geometry and materials, so each model owns what it
 * builds and nothing is cached between models.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  Shape,
  type ColorRepresentation,
  type Material,
  type Object3D,
} from "three"

export const TAU = Math.PI * 2

/** A flat list of x, y pairs. */
export type Pts = ReadonlyArray<number>

// Glacier palette: ice titanium, navy shadow, ink outline, orange glints.
export const INK = 0x08111f
export const NAVY = 0x14284a
export const STEEL = 0x356a93
export const ICE = 0x8ccbe6
export const FROST = 0xdaf4ff
export const GLASS = 0x0a1630
export const ORANGE = 0xff8a2a
export const AQUA = 0x5ff0ff
export const WHITE = 0xf4ffff

// ---------------------------------------------------------------- shapes

const pathFrom = <T extends Path>(p: T, pts: Pts): T => {
  p.moveTo(pts[0]!, pts[1]!)
  for (let i = 2; i + 1 < pts.length; i += 2) p.lineTo(pts[i]!, pts[i + 1]!)
  p.closePath()
  return p
}

export const toShape = (pts: Pts, holes: ReadonlyArray<Pts> = []): Shape => {
  const s = pathFrom(new Shape(), pts)
  for (const h of holes) s.holes.push(pathFrom(new Path(), h))
  return s
}

/** A rectangle with cut corners, centred on (cx, cy). */
export const chamfer = (w: number, h: number, c: number, cx = 0, cy = 0): number[] => {
  const x = w / 2
  const y = h / 2
  return [cx - x + c, cy - y, cx + x - c, cy - y, cx + x, cy - y + c, cx + x, cy + y - c, cx + x - c, cy + y, cx - x + c, cy + y, cx - x, cy + y - c, cx - x, cy - y + c]
}

/** A rectangle with rounded corners, centred on (cx, cy). */
export const rounded = (w: number, h: number, r: number, cx = 0, cy = 0, steps = 4): number[] => {
  const out: number[] = []
  const x = w / 2 - r
  const y = h / 2 - r
  const corners = [[x, -y, -Math.PI / 2], [x, y, 0], [-x, y, Math.PI / 2], [-x, -y, Math.PI]] as const
  for (const [ox, oy, a0] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (i / steps) * (Math.PI / 2)
      out.push(cx + ox + Math.cos(a) * r, cy + oy + Math.sin(a) * r)
    }
  }
  return out
}

/** A regular polygon (counter-clockwise), optionally squashed. */
export const ngon = (n: number, r: number, rot = 0, cx = 0, cy = 0, sx = 1, sy = 1): number[] => {
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU
    out.push(cx + Math.cos(a) * r * sx, cy + Math.sin(a) * r * sy)
  }
  return out
}

/** An annular sector between two radii, its arcs cut into `steps` facets. */
export const sector = (a0: number, a1: number, r0: number, r1: number, steps = 2): number[] => {
  const out: number[] = []
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps
    out.push(Math.cos(a) * r1, Math.sin(a) * r1)
  }
  for (let i = steps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / steps
    out.push(Math.cos(a) * r0, Math.sin(a) * r0)
  }
  return out
}

/** Mirror a polygon across the Y axis, keeping its winding. */
export const mirror = (pts: Pts): number[] => {
  const out: number[] = []
  for (let i = pts.length - 2; i >= 0; i -= 2) out.push(-pts[i]!, pts[i + 1]!)
  return out
}

/** Move a polygon. */
export const shift = (pts: Pts, dx: number, dy: number): number[] => pts.map((v, i) => v + (i % 2 === 0 ? dx : dy))

// ---------------------------------------------------------------- geometry

/**
 * A plate extruded toward the viewer with a single chamfer facet: the caps
 * keep the outline, the sides swell by `grow`. Sits on z = 0 and rises to
 * `depth + 2 * bevel`.
 */
export const slab = (outline: Pts | Shape, depth: number, bevel = 1.5, grow = bevel, holes: ReadonlyArray<Pts> = []): ExtrudeGeometry => {
  const shape = outline instanceof Shape ? outline : toShape(outline, holes)
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(0.05, depth),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: grow,
    bevelSegments: 1,
    curveSegments: 12,
  })
  g.translate(0, 0, bevel)
  return g
}

/** A flat ribbon along a polyline, facing +Z: cracks, seams, vents, glyphs. */
export const strip = (pts: Pts, width: number, closed = false): BufferGeometry => {
  const pos: number[] = []
  const n = pts.length / 2
  const hw = width / 2
  const quad = (ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax
    const dy = by - ay
    const len = Math.hypot(dx, dy) || 1
    // Extend each segment by half the width so joints close.
    const ux = (dx / len) * hw
    const uy = (dy / len) * hw
    const nx = -uy
    const ny = ux
    const x0 = ax - ux
    const y0 = ay - uy
    const x1 = bx + ux
    const y1 = by + uy
    pos.push(x0 + nx, y0 + ny, 0, x0 - nx, y0 - ny, 0, x1 - nx, y1 - ny, 0)
    pos.push(x0 + nx, y0 + ny, 0, x1 - nx, y1 - ny, 0, x1 + nx, y1 + ny, 0)
  }
  for (let i = 0; i + 1 < n; i++) quad(pts[i * 2]!, pts[i * 2 + 1]!, pts[i * 2 + 2]!, pts[i * 2 + 3]!)
  if (closed && n > 2) quad(pts[(n - 1) * 2]!, pts[(n - 1) * 2 + 1]!, pts[0]!, pts[1]!)
  const g = new BufferGeometry()
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3))
  const normals = new Float32Array(pos.length)
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1
  g.setAttribute("normal", new BufferAttribute(normals, 3))
  return g
}

/** A stud standing on z = 0, axis along Z. */
export const stud = (r: number, h: number, sides = 8): BufferGeometry => {
  const g = new CylinderGeometry(r * 0.8, r, h, sides)
  g.rotateX(Math.PI / 2)
  g.translate(0, 0, h / 2)
  return g
}

/** A short bar along X, centred on the origin: shafts, axles, arms. */
export const rod = (r: number, len: number, sides = 8): BufferGeometry => {
  const g = new CylinderGeometry(r, r, len, sides)
  g.rotateZ(Math.PI / 2)
  return g
}

/** A glaring eye slanted down toward the nose; `side` is -1 for the left eye. */
export const angryEye = (w: number, h: number, tilt: number, side: 1 | -1): number[] => {
  const x = w / 2
  const y = h / 2
  // The inner corner (toward x = 0) drops; the outer bottom corner lifts.
  return side < 0 ? [-x, -y * 0.5, x, -y, x, y - tilt, -x, y] : [-x, -y, x, -y * 0.5, x, y, -x, y - tilt]
}

/** A soft additive disc: centre colour fading to nothing at the rim. */
export const halo = (radius: number, color: ColorRepresentation, alpha = 1, sx = 1, sy = 1): Mesh => {
  const segs = 28
  const pos = new Float32Array((segs + 2) * 3)
  const col = new Float32Array((segs + 2) * 4)
  const c = new Color(color)
  col.set([c.r, c.g, c.b, alpha], 0)
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU
    pos.set([Math.cos(a) * radius * sx, Math.sin(a) * radius * sy, 0], (i + 1) * 3)
    col.set([c.r, c.g, c.b, 0], (i + 1) * 4)
  }
  const index: number[] = []
  for (let i = 1; i <= segs; i++) index.push(0, i, i + 1)
  const g = new BufferGeometry()
  g.setAttribute("position", new BufferAttribute(pos, 3))
  g.setAttribute("color", new BufferAttribute(col, 4))
  g.setIndex(index)
  const m = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }))
  m.userData.dynamic = true
  m.renderOrder = 2
  return m
}

// ---------------------------------------------------------------- materials

/** Faceted hard-surface material. */
export const std = (color: ColorRepresentation, roughness = 0.42, metalness = 0.22, emissive: ColorRepresentation = 0x000000, emissiveIntensity = 1): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity, flatShading: true })

/** Unlit luminous colour. */
export const lum = (color: ColorRepresentation): MeshBasicMaterial => new MeshBasicMaterial({ color })

/** Unlit additive colour, for glitches and light that should not occlude. */
export const add = (color: ColorRepresentation, opacity = 1): MeshBasicMaterial =>
  new MeshBasicMaterial({ color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })

// ---------------------------------------------------------------- placing

export const put = (parent: Object3D, geo: BufferGeometry, mat: Material, x = 0, y = 0, z = 0, rz = 0): Mesh => {
  const m = new Mesh(geo, mat)
  m.position.set(x, y, z)
  m.rotation.z = rz
  parent.add(m)
  return m
}

/** Marks a mesh as animated so the batcher leaves it alone. */
export const live = <T extends Object3D>(o: T): T => {
  o.userData.dynamic = true
  return o
}

/** An ink silhouette under a plate, swollen by `line`: the thick outline of the art. */
export const inked = (parent: Object3D, pts: Pts, z: number, depth: number, line: number, mat: Material, holes: ReadonlyArray<Pts> = []): Mesh =>
  put(parent, slab(pts, depth, 0.6, line, holes), mat, 0, 0, z)

/** A row of studs. */
export const rivets = (parent: Object3D, pts: Pts, z: number, mat: Material, r = 1.5, h = 1.6) => {
  for (let i = 0; i + 1 < pts.length; i += 2) put(parent, stud(r, h, 6), mat, pts[i]!, pts[i + 1]!, z)
}

/** Parallel glowing slits, e.g. vents. */
export const slits = (parent: Object3D, cx: number, cy: number, n: number, len: number, gap: number, width: number, z: number, mat: Material, tilt = 0) => {
  for (let i = 0; i < n; i++) {
    const y = cy + (i - (n - 1) / 2) * gap
    put(parent, strip([cx - len / 2, y - tilt, cx + len / 2, y + tilt], width), mat, 0, 0, z)
  }
}

// ---------------------------------------------------------------- animation

/** A stable pseudo-random number in [0, 1) for an integer. */
export const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** Eyes shut briefly about once per period. */
export const blink = (t: number, period: number): number => {
  const p = (t % period) / period
  return p > 0.94 ? Math.abs(p - 0.97) / 0.03 : 1
}

/** Frame-rate independent approach toward a target. */
export const approach = (value: number, target: number, rate: number, dt: number): number => value + (target - value) * (1 - Math.exp(-rate * Math.max(0, dt)))
