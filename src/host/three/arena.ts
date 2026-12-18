import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  Group,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Shape,
  SRGBColorSpace,
  Vector3
} from "three"
import type { Scene } from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { arenaOf } from "../../content/arenas.ts"
import type { Arena, Wall } from "../../content/arenas.ts"
import type { Level } from "../../content/levels.ts"
import { FLOOR_DENSITY, mixHex, paintFloor, rng, seedOf } from "./arena-floor.ts"
import { themeOf } from "./arena-theme.ts"
import type { ArenaTheme } from "./arena-theme.ts"
import type { WorldFrame } from "./frame.ts"

/**
 * The 3D arena: a beveled titanium platform hung in a dark industrial void,
 * a mechanical rim with glowing seams, themed formations around it (ice on
 * the Glacier), the baked circuit floor with its radial core, and the walls.
 *
 * Static parts are merged per material, so the whole arena is 8 draw calls.
 * Everything is rebuilt only when the level or its floor changes; per frame
 * it only moves two uniforms and a color.
 */

/** How far the rim reaches outside the playfield. */
const RIM = 46
const FLOOR_Z = -1
const WALL_HEIGHT = 30

// ── geometry helpers ────────────────────────────────────────────────────────

const tmpMatrix = new Matrix4()
const tmpQuat = new Quaternion()
const tmpEuler = new Euler()
const tmpScale = new Vector3()
const tmpPos = new Vector3()
const up = new Vector3(0, 1, 0)

/** Places a part at scene (x, y, z), turned `rz` around Z. */
const at = (x: number, y: number, z: number, rz = 0, rx = 0): Matrix4 =>
  tmpMatrix.compose(tmpPos.set(x, y, z), tmpQuat.setFromEuler(tmpEuler.set(rx, 0, rz)), tmpScale.set(1, 1, 1))

type Shade = Color | ((local: Vector3) => Color)

/** Collects colored parts and merges them into one geometry. */
class Parts {
  private readonly list: Array<BufferGeometry> = []
  private readonly local = new Vector3()

  add(source: BufferGeometry, shade: Shade, matrix: Matrix4): void {
    const geo = source.index ? source.toNonIndexed() : source
    if (geo !== source) source.dispose()
    geo.deleteAttribute("uv")
    if (!geo.getAttribute("normal")) geo.computeVertexNormals()
    const pos = geo.getAttribute("position")
    const colors = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const c = typeof shade === "function" ? shade(this.local.fromBufferAttribute(pos, i)) : shade
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    geo.setAttribute("color", new BufferAttribute(colors, 3))
    geo.applyMatrix4(matrix)
    this.list.push(geo)
  }

  merge(): BufferGeometry {
    const merged = this.list.length ? mergeGeometries(this.list) : null
    for (const geo of this.list) geo.dispose()
    this.list.length = 0
    merged?.computeBoundingSphere()
    return merged ?? new BufferGeometry()
  }
}

const roundedRect = (w: number, h: number, r: number): Shape => {
  const x = -w / 2
  const y = -h / 2
  const k = Math.min(r, w / 2, h / 2)
  const s = new Shape()
  s.moveTo(x + k, y)
  s.lineTo(x + w - k, y)
  s.quadraticCurveTo(x + w, y, x + w, y + k)
  s.lineTo(x + w, y + h - k)
  s.quadraticCurveTo(x + w, y + h, x + w - k, y + h)
  s.lineTo(x + k, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - k)
  s.lineTo(x, y + k)
  s.quadraticCurveTo(x, y, x + k, y)
  return s
}

const chamfered = (w: number, h: number, c: number): Shape => {
  const s = new Shape()
  s.moveTo(-w / 2 + c, -h / 2)
  s.lineTo(w / 2 - c, -h / 2)
  s.lineTo(w / 2, -h / 2 + c)
  s.lineTo(w / 2, h / 2 - c)
  s.lineTo(w / 2 - c, h / 2)
  s.lineTo(-w / 2 + c, h / 2)
  s.lineTo(-w / 2, h / 2 - c)
  s.lineTo(-w / 2, -h / 2 + c)
  s.closePath()
  return s
}

/** A beveled block, centered in XY, from z=0 up to `depth`. */
const block = (w: number, h: number, depth: number, bevel = Math.min(3, depth / 3), round = 2, shape?: Shape): BufferGeometry => {
  const b = Math.max(0.01, Math.min(bevel, w / 3, h / 3, depth / 2.5))
  const outline = shape ?? roundedRect(Math.max(0.5, w - b * 2), Math.max(0.5, h - b * 2), round)
  const geo = new ExtrudeGeometry(outline, { depth: Math.max(0.01, depth - b * 2), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 3 })
  geo.translate(0, 0, b)
  return geo
}

/** A flat box with no bevel: cheap trims and glow strips. */
const unitSlab = new BoxGeometry().toNonIndexed().translate(0, 0, 0.5)
const slab = (w: number, h: number, depth: number) => unitSlab.clone().scale(w, h, depth)

// ── materials and shaders ───────────────────────────────────────────────────

const backgroundShader = {
  vertex: /* glsl */ `
    varying vec2 vWorld;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xy;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragment: /* glsl */ `
    uniform vec3 deep;
    uniform vec3 mid;
    uniform vec3 accent;
    uniform vec2 center;
    uniform vec2 halfExtent;
    varying vec2 vWorld;
    float line(float v, float step, float width) {
      float f = abs(fract(v / step + 0.5) - 0.5) * step;
      float w = fwidth(v) * width;
      return 1.0 - smoothstep(0.0, w, f);
    }
    void main() {
      vec2 p = vWorld - center;
      vec2 q = abs(p) - halfExtent;
      float outside = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      float fade = smoothstep(0.0, 1800.0, outside);
      vec3 col = mix(mid, deep, smoothstep(-200.0, 1500.0, outside));
      // A huge structural grid, and a finer one fading out with distance.
      float big = max(line(p.x, 480.0, 1.5), line(p.y, 480.0, 1.5));
      float fine = max(line(p.x, 120.0, 1.0), line(p.y, 120.0, 1.0));
      col += accent * (big * 0.05 + fine * 0.018) * (1.0 - fade * 0.8);
      // Junction dots on the big grid.
      vec2 cell = abs(fract(p / 480.0 + 0.5) - 0.5) * 480.0;
      col += accent * (1.0 - smoothstep(3.0, 6.0, length(cell))) * 0.12 * (1.0 - fade);
      // Light spill from the platform.
      col += accent * exp(-max(outside, 0.0) / 260.0) * 0.08;
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`
}

const coreShader = {
  vertex: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv * 2.0 - 1.0;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragment: /* glsl */ `
    uniform vec3 accent;
    uniform float time;
    uniform float calm;
    varying vec2 vUv;
    const float TAU = 6.2831853;
    float ring(float r, float at, float w) { return 1.0 - smoothstep(0.0, w, abs(r - at)); }
    void main() {
      float r = length(vUv);
      if (r > 1.0) discard;
      float a = atan(vUv.y, vUv.x);
      // A radar sweep, trailing.
      float s = fract((a - time * 0.55) / TAU);
      float sweep = pow(1.0 - s, 8.0) * (1.0 - smoothstep(0.9, 0.98, r)) * smoothstep(0.08, 0.2, r) * 0.025;
      // A dashed ring turning one way, three arcs the other.
      float dash = step(0.45, fract(a / TAU * 36.0 + time * 0.12));
      float outer = ring(r, 0.86, 0.008) * dash * 0.4;
      float arcs = ring(r, 0.58, 0.01) * step(0.62, fract(a / TAU * 3.0 - time * 0.08)) * 0.45;
      // A slow pulse breathing out from the middle.
      float p = fract(time * 0.22);
      float pulse = ring(r, p * 0.95, 0.02) * (1.0 - p) * 0.25;
      float glow = (sweep + pulse * .16) * calm + outer * .33 + arcs * .2;
      gl_FragColor = vec4(accent * glow, .62);
      #include <colorspace_fragment>
    }`
}

// ── builders ────────────────────────────────────────────────────────────────

interface Palette {
  titanium: Color
  titaniumDark: Color
  titaniumLight: Color
  ink: Color
  inkDeep: Color
  hot: Color
  accent: Color
  white: Color
}

const paletteOf = (theme: ArenaTheme): Palette => ({
  titanium: new Color(mixHex(theme.metal, theme.ink, 0.38)),
  titaniumDark: new Color(mixHex(theme.metal, theme.ink, 0.68)),
  titaniumLight: new Color(theme.metal),
  ink: new Color(mixHex(theme.ink, theme.accent, 0.06)),
  inkDeep: new Color(mixHex(theme.ink, "#000000", 0.35)),
  hot: new Color(theme.hot),
  accent: new Color(theme.accent),
  white: new Color("#f4fdff")
})

/** The platform, its rim and the deep structure under it. */
const buildFrame = (metal: Parts, glow: Parts, arena: Arena, c: Palette) => {
  const { width: w, height: h } = arena
  const cx = w / 2
  const cy = -h / 2

  // Two layered slabs under the deck, stepping down into the void.
  metal.add(block(w + RIM * 2 + 70, h + RIM * 2 + 70, 56, 6, 26), c.titaniumDark, at(cx, cy, -62))
  metal.add(block(w + RIM * 2 + 170, h + RIM * 2 + 170, 50, 8, 60), c.inkDeep, at(cx, cy, -118))
  // Dashed running lights on the slab's lip.
  const lights = (len: number, place: (t: number) => [number, number, number]) => {
    const n = Math.floor(len / 90)
    for (let i = 1; i < n; i++) {
      const [x, y, rz] = place((i / n) * len)
      glow.add(slab(26, 4, 1), c.accent, at(x, y, -5.5, rz))
    }
  }
  const lip = RIM + 22
  lights(w, (t) => [t, lip, 0])
  lights(w, (t) => [t, -h - lip, 0])
  lights(h, (t) => [-lip, -t, Math.PI / 2])
  lights(h, (t) => [w + lip, -t, Math.PI / 2])

  // Girders reaching out into the dark from the corners and the middles.
  // Identical clamps recur around the entire platform. Copy their buffers
  // instead of triangulating the same bevel at each joint.
  const brace = block(10, 58, 30, 2, 2)
  const clamp = block(22, RIM + 4, 19, 3, 2)
  const girder = (x: number, y: number, angle: number, len: number) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    metal.add(block(len, 46, 22, 4, 3), c.inkDeep, at(x + dx * len / 2, y + dy * len / 2, -150, angle))
    metal.add(slab(len - 20, 6, 2), c.titaniumDark, at(x + dx * len / 2, y + dy * len / 2, -128, angle))
    for (let k = 70; k < len; k += 110) {
      metal.add(new BufferGeometry().copy(brace), c.titaniumDark, at(x + dx * k, y + dy * k, -156, angle))
      glow.add(slab(6, 6, 1), c.accent, at(x + dx * (k + 55), y + dy * (k + 55), -127.5, angle))
    }
  }
  const out = RIM + 120
  girder(-out, out, (3 * Math.PI) / 4, 900)
  girder(w + out, out, Math.PI / 4, 900)
  girder(-out, -h - out, (-3 * Math.PI) / 4, 900)
  girder(w + out, -h - out, -Math.PI / 4, 900)
  girder(cx, out - 20, Math.PI / 2, 700)
  girder(cx, -h - out + 20, -Math.PI / 2, 700)
  girder(-out + 20, cy, Math.PI, 700)
  girder(w + out - 20, cy, 0, 700)

  // The rim: segmented titanium bars, an ink lip at the deck edge with a
  // glowing seam, orange clamps at the joints, bolts either side.
  const edge = (len: number, place: (t: number) => [number, number], rz: number, outward: [number, number]) => {
    const segments = Math.max(2, Math.round(len / 300))
    const seg = len / segments
    const bar = block(seg - 6, RIM - 8, 15, 3, 3)
    const [ox, oy] = outward
    const off = (d: number): [number, number] => [ox * d, oy * d]
    for (let i = 0; i < segments; i++) {
      const [mx, my] = place((i + 0.5) * seg)
      const [bx, by] = off(RIM / 2 + 2)
      metal.add(new BufferGeometry().copy(bar), c.titanium, at(mx + bx, my + by, -5, rz))
      // A recessed groove on top of each bar with a ribbed insert.
      const [gx, gy] = off(RIM / 2 + 6)
      metal.add(slab(seg - 60, 7, 1), c.inkDeep, at(mx + gx, my + gy, 9.6, rz))
      for (let r = -seg / 2 + 50; r < seg / 2 - 40; r += 22) {
        const [rx, ry] = [Math.cos(rz) * r, Math.sin(rz) * r]
        metal.add(slab(4, 4, 1.4), c.titaniumLight, at(mx + gx + rx, my + gy + ry, 9.8, rz))
      }
    }
    // The ink lip and its seam along the deck edge.
    const [mx, my] = place(len / 2)
    const [lx, ly] = off(5)
    metal.add(block(len + 2, 10, 18, 2, 1), c.ink, at(mx + lx, my + ly, -4, rz))
    const [sx, sy] = off(3)
    glow.add(slab(len, 2.4, 0.6), c.accent, at(mx + sx, my + sy, 14.1, rz))
    const [tx, ty] = off(RIM - 3)
    glow.add(slab(len, 1.6, 0.5), c.accent, at(mx + tx, my + ty, 10.2, rz))
    // Clamps and bolts at every joint.
    for (let i = 1; i < segments; i++) {
      const [jx, jy] = place(i * seg)
      const [kx, ky] = off(RIM / 2 + 1)
      metal.add(new BufferGeometry().copy(clamp), c.hot, at(jx + kx, jy + ky, -5, rz))
      metal.add(slab(14, RIM - 12, 1), c.inkDeep, at(jx + kx, jy + ky, 13.8, rz))
      const [lx2, ly2] = off(RIM - 8)
      glow.add(slab(8, 4, 0.6), c.white, at(jx + lx2, jy + ly2, 14.9, rz))
      for (const side of [-1, 1]) {
        const [px, py] = [Math.cos(rz) * side * 22, Math.sin(rz) * side * 22]
        for (const d of [14, RIM - 10]) {
          const [qx, qy] = off(d)
          metal.add(new CylinderGeometry(3.2, 3.6, 3, 6), c.titaniumLight, at(jx + px + qx, jy + py + qy, 11, 0, Math.PI / 2))
        }
      }
    }
  }
  edge(w, (t) => [t, 0], 0, [0, 1])
  edge(w, (t) => [t, -h], 0, [0, -1])
  edge(h, (t) => [0, -t], Math.PI / 2, [-1, 0])
  edge(h, (t) => [w, -t], Math.PI / 2, [1, 0])

  // Corner towers: chunky chamfered blocks with a glowing diamond.
  for (const [x, y, sx, sy] of [[0, 0, -1, 1], [w, 0, 1, 1], [0, -h, -1, -1], [w, -h, 1, -1]] as const) {
    const size = RIM + 34
    const px = x + sx * size / 2
    const py = y + sy * size / 2
    metal.add(block(size, size, 26, 5, 0, chamfered(size - 10, size - 10, 16)), c.titanium, at(px, py, -5))
    metal.add(block(size - 26, size - 26, 4, 1.5, 0, chamfered(size - 29, size - 29, 10)), c.inkDeep, at(px, py, 19.5))
    glow.add(slab(14, 14, 0.6), c.accent, at(px, py, 23.6, Math.PI / 4))
    // Orange stripes on the outside faces.
    metal.add(slab(size * 0.5, 6, 1), c.hot, at(px + sx * size * 0.04, py + sy * (size / 2 - 7), 21, 0))
    metal.add(slab(6, size * 0.5, 1), c.hot, at(px + sx * (size / 2 - 7), py + sy * size * 0.04, 21, 0))
    for (const [bx, by] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      metal.add(new CylinderGeometry(3.4, 3.8, 3, 6), c.titaniumLight, at(px + bx * (size / 2 - 18), py + by * (size / 2 - 18), 21.5, 0, Math.PI / 2))
    }
  }
}

/** A cubicle partition or desk, standing on the deck. */
const buildWall = (metal: Parts, glow: Parts, wall: Wall, c: Palette) => {
  const x = wall.x + wall.width / 2
  const y = -(wall.y + wall.height / 2)
  const long = wall.width >= wall.height
  const rz = long ? 0 : Math.PI / 2
  const len = long ? wall.width : wall.height
  const thick = long ? wall.height : wall.width
  metal.add(block(len, thick, WALL_HEIGHT, 4, 4), c.titanium, at(x, y, FLOOR_Z, rz))
  metal.add(block(len - 12, thick - 12, 2, 0.8, 2), c.inkDeep, at(x, y, FLOOR_Z + WALL_HEIGHT - 0.5, rz))
  glow.add(slab(len - 30, 2.4, 0.5), c.accent, at(x, y, FLOOR_Z + WALL_HEIGHT + 1.6, rz))
  // Hot end caps and bolts.
  for (const side of [-1, 1]) {
    const ex = x + Math.cos(rz) * side * (len / 2 - 9)
    const ey = y + Math.sin(rz) * side * (len / 2 - 9)
    metal.add(block(16, thick + 4, WALL_HEIGHT + 3, 2.5, 2), c.hot, at(ex, ey, FLOOR_Z, rz))
    glow.add(slab(6, 4, 0.5), c.white, at(ex, ey, FLOOR_Z + WALL_HEIGHT + 3.2, rz))
  }
  for (let t = -len / 2 + 40; t < len / 2 - 30; t += 60) {
    metal.add(new CylinderGeometry(2.4, 2.8, 2, 6), c.titaniumLight, at(x + Math.cos(rz) * t, y + Math.sin(rz) * t, FLOOR_Z + WALL_HEIGHT + 1.2, 0, Math.PI / 2))
  }
}

/** Points just outside the rim where formations gather, with their outward direction. */
const anchors = (arena: Arena, rand: () => number): Array<{ x: number; y: number; out: number; size: number }> => {
  const { width: w, height: h } = arena
  const list: Array<{ x: number; y: number; out: number; size: number }> = []
  const d = RIM + 40
  for (const [x, y] of [[-d, d], [w + d, d], [-d, -h - d], [w + d, -h - d]] as const) {
    list.push({ x, y, out: Math.atan2(y + h / 2, x - w / 2), size: 1.25 })
  }
  // The left side is heavier: the glacier front pushing against the deck.
  const along = (n: number, f: (t: number) => [number, number], out: number, size: number) => {
    for (let i = 0; i < n; i++) {
      const [x, y] = f((i + 0.3 + rand() * 0.4) / n)
      list.push({ x, y, out, size })
    }
  }
  along(Math.round(h / 260), (t) => [-d - rand() * 30, -t * h], Math.PI, 1)
  along(Math.round(h / 480), (t) => [w + d + rand() * 20, -t * h], 0, 0.75)
  along(Math.round(w / 520), (t) => [t * w, d + rand() * 20], Math.PI / 2, 0.7)
  along(Math.round(w / 420), (t) => [t * w, -h - d - rand() * 20], -Math.PI / 2, 0.85)
  return list
}

const dir = new Vector3()

const shard = (props: Parts, rand: () => number, x: number, y: number, out: number, size: number, tip: Color, base: Color, sides: number) => {
  const height = (40 + rand() * 90) * size
  const radius = (9 + rand() * 14) * size
  const geo = new ConeGeometry(radius, height, sides, 1)
  geo.translate(0, height / 2, 0)
  const a = out + (rand() - 0.5) * 2.2
  const e = 0.35 + rand() * 0.75
  dir.set(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e))
  tmpQuat.setFromUnitVectors(up, dir)
  tmpQuat.multiply(new Quaternion().setFromAxisAngle(up, rand() * Math.PI))
  const color = new Color()
  const shade = (p: Vector3) => color.copy(base).lerp(tip, Math.min(1, Math.max(0, p.y / height)) ** 0.8)
  props.add(geo, shade, tmpMatrix.compose(tmpPos.set(x, y, -18 + rand() * 8), tmpQuat, tmpScale.set(1, 1, 1)))
}

/** Themed formations around the rim, out of the playfield. */
const buildProps = (props: Parts, metal: Parts, glow: Parts, arena: Arena, theme: ArenaTheme, c: Palette, rand: () => number) => {
  const spots = anchors(arena, rand)
  const frost = new Color(theme.frost)
  const deep = new Color(mixHex(theme.frost, theme.ink, 0.72))
  const white = new Color("#ffffff")
  const tipIce = frost.clone().lerp(white, 0.55)
  for (const spot of spots) {
    const { x, y, out, size } = spot
    const ox = Math.cos(out)
    const oy = Math.sin(out)
    switch (theme.props) {
      case "ice":
      case "crystal": {
        const n = 3 + Math.floor(rand() * 5 * size)
        for (let i = 0; i < n; i++) {
          const jx = x + ox * rand() * 60 + (rand() - 0.5) * 90 * size
          const jy = y + oy * rand() * 60 + (rand() - 0.5) * 90 * size
          shard(props, rand, jx, jy, out, size, theme.props === "ice" ? tipIce : frost.clone().lerp(white, 0.3), deep, theme.props === "ice" ? 5 : 4)
        }
        if (theme.props === "crystal") glow.add(new CylinderGeometry(5, 5, 1, 6), frost, at(x, y, 8, 0, Math.PI / 2))
        break
      }
      case "pipes": {
        // A stubby vent stack with a hot grille and pipes running along the rim.
        const r = 18 * size + 6
        metal.add(new CylinderGeometry(r, r + 4, 40, 12), c.titaniumDark, at(x + ox * 40, y + oy * 40, -30, 0, Math.PI / 2))
        metal.add(new CylinderGeometry(r + 6, r + 6, 6, 12), c.titanium, at(x + ox * 40, y + oy * 40, 6, 0, Math.PI / 2))
        glow.add(new CylinderGeometry(r - 5, r - 5, 1, 12), c.hot, at(x + ox * 40, y + oy * 40, 10, 0, Math.PI / 2))
        const len = 160 + rand() * 120
        metal.add(new CylinderGeometry(9, 9, len, 10), c.titanium, at(x + ox * 82, y + oy * 82, -6, out))
        break
      }
      case "racks": {
        // Server racks in a row, LEDs blinking on their tops.
        const n = 2 + Math.floor(rand() * 3)
        for (let i = 0; i < n; i++) {
          const t = (i - (n - 1) / 2) * 44
          const rx = x + ox * 34 - oy * t
          const ry = y + oy * 34 + ox * t
          metal.add(block(40, 60, 30 + rand() * 18, 3, 2), c.titaniumDark, at(rx, ry, -20, out))
          for (let k = 0; k < 3; k++) {
            glow.add(slab(3, 3, 0.5), k === 0 ? c.hot : c.accent, at(rx - Math.sin(out) * (k * 9 - 9), ry + Math.cos(out) * (k * 9 - 9), 30, out))
          }
        }
        break
      }
      case "pods": {
        const n = 3 + Math.floor(rand() * 4)
        for (let i = 0; i < n; i++) {
          const r = 12 + rand() * 14
          const px = x + ox * rand() * 70 + (rand() - 0.5) * 80
          const py = y + oy * rand() * 70 + (rand() - 0.5) * 80
          const tall = 10 + rand() * 26
          metal.add(new CylinderGeometry(r, r, tall, 6), c.titanium, at(px, py, -12 + tall / 2, 0, Math.PI / 2))
          glow.add(new CylinderGeometry(r * 0.45, r * 0.45, 1, 6), c.accent, at(px, py, -11 + tall, 0, Math.PI / 2))
        }
        break
      }
    }
  }
  // Frost spilling over the rim on the Glacier's left edge, pointing away from the deck.
  if (theme.props === "ice") {
    for (let i = 0; i < 9; i++) {
      const y = -(0.08 + rand() * 0.84) * arena.height
      shard(props, rand, -RIM + 6 + rand() * 16, y, Math.PI, 0.55, tipIce, deep, 5)
    }
  }
}

// ── the arena ───────────────────────────────────────────────────────────────

export const createArena = (scene: Scene) => {
  const root = new Group()
  root.name = "arena"
  scene.add(root)

  const background = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      vertexShader: backgroundShader.vertex,
      fragmentShader: backgroundShader.fragment,
      uniforms: {
        deep: { value: new Color() },
        mid: { value: new Color() },
        accent: { value: new Color() },
        center: { value: [0, 0] },
        halfExtent: { value: [0, 0] }
      },
      depthWrite: false
    })
  )
  background.position.z = -320
  background.renderOrder = -10
  background.frustumCulled = false

  const canvas = document.createElement("canvas")
  let texture: CanvasTexture | null = null
  const floorMaterial = new MeshBasicMaterial()
  const floor = new Mesh(new PlaneGeometry(1, 1), floorMaterial)
  floor.position.z = FLOOR_Z

  const core = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      vertexShader: coreShader.vertex,
      fragmentShader: coreShader.fragment,
      uniforms: { accent: { value: new Color() }, time: { value: 0 }, calm: { value: 1 } },
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false
    })
  )
  core.position.z = FLOOR_Z + 0.6

  const metalMaterial = new MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.38 })
  const glowMaterial = new MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  const propMaterial = new MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 90, specular: new Color("#e8fbff") })
  const metal = new Mesh(new BufferGeometry(), metalMaterial)
  const glow = new Mesh(new BufferGeometry(), glowMaterial)
  const props = new Mesh(new BufferGeometry(), propMaterial)

  root.add(background, floor, core, metal, glow, props)

  let builtId = ""
  let builtWidth = 0
  let builtHeight = 0
  let builtWalls: ReadonlyArray<Wall> | undefined
  let builtWallCount = -1

  const build = (level: Level, arena: Arena) => {
    const theme = themeOf(level)
    const c = paletteOf(theme)
    const seed = seedOf(level.id)
    const { width: w, height: h } = arena

    // Floor: repaint into the same canvas; a new texture only when its size changes.
    const sizeChanged = !texture || canvas.width !== Math.round(w * FLOOR_DENSITY) || canvas.height !== Math.round(h * FLOOR_DENSITY)
    paintFloor(canvas, arena, theme, seed)
    if (sizeChanged) {
      texture?.dispose()
      texture = new CanvasTexture(canvas)
      texture.colorSpace = SRGBColorSpace
      texture.anisotropy = 4
      texture.minFilter = LinearMipmapLinearFilter
      floorMaterial.map = texture
      floorMaterial.needsUpdate = true
    } else if (texture) texture.needsUpdate = true
    floor.scale.set(w, h, 1)
    floor.position.set(w / 2, -h / 2, FLOOR_Z)

    const r = Math.min(w, h) * 0.3
    core.scale.set(r * 2, r * 2, 1)
    core.position.set(w / 2, -h / 2, FLOOR_Z + 0.6)
    tint(core.material, "accent", theme.accent).multiplyScalar(0.9)

    const bg = background.material.uniforms
    tint(background.material, "deep", mixHex(theme.background, "#000000", 0.6))
    tint(background.material, "mid", mixHex(theme.background, theme.ink, 0.35))
    tint(background.material, "accent", theme.accent)
    if (bg["center"]) bg["center"].value = [w / 2, -h / 2]
    if (bg["halfExtent"]) bg["halfExtent"].value = [w / 2 + RIM + 85, h / 2 + RIM + 85]
    const span = Math.max(w, h) * 12
    background.scale.set(span, span, 1)
    background.position.set(w / 2, -h / 2, -320)

    const rand = rng(seed ^ 0x9e3779b9)
    const metalParts = new Parts()
    const glowParts = new Parts()
    const propParts = new Parts()
    buildFrame(metalParts, glowParts, arena, c)
    for (const wall of arena.walls ?? []) buildWall(metalParts, glowParts, wall, c)
    buildProps(propParts, metalParts, glowParts, arena, theme, c, rand)
    metal.geometry.dispose()
    glow.geometry.dispose()
    props.geometry.dispose()
    metal.geometry = metalParts.merge()
    glow.geometry = glowParts.merge()
    props.geometry = propParts.merge()
    propMaterial.emissive.set(theme.frost).multiplyScalar(0.12)
  }

  return {
    get floorTexture() { return texture },
    update(frame: WorldFrame): void {
      const level = frame.view.level
      const arena = arenaOf(level)
      const wallCount = arena.walls?.length ?? 0
      if (level.id !== builtId || arena.width !== builtWidth || arena.height !== builtHeight || wallCount !== builtWallCount || (arena.walls !== builtWalls && !sameWalls(arena.walls, builtWalls))) {
        builtId = level.id
        builtWidth = arena.width
        builtHeight = arena.height
        builtWalls = arena.walls
        builtWallCount = wallCount
        build(level, arena)
      }
      const t = frame.time
      const time = core.material.uniforms["time"]
      if (time) time.value = t
      core.material.uniforms["calm"]!.value = frame.view.bosses.length ? 0 : 1
      // The seams breathe, gently.
      glowMaterial.color.setScalar(0.86 + 0.14 * Math.sin(t * 2.1))
    },
    dispose(): void {
      root.removeFromParent()
      for (const mesh of [background, floor, core, metal, glow, props]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      texture?.dispose()
      texture = null
      canvas.width = 0
      canvas.height = 0
    }
  }
}

/** Sets a color uniform in place, so no new Color is made. */
const tint = (material: ShaderMaterial, key: string, hex: string): Color => {
  const uniform = material.uniforms[key]
  if (!uniform) return new Color(hex)
  return (uniform.value as Color).set(hex)
}

const sameWalls = (a: ReadonlyArray<Wall> | undefined, b: ReadonlyArray<Wall> | undefined): boolean => {
  if (!a || !b) return a === b
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const p = a[i]
    const q = b[i]
    if (!p || !q || p.x !== q.x || p.y !== q.y || p.width !== q.width || p.height !== q.height) return false
  }
  return true
}
