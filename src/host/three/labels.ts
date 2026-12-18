import { DataTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, RGBAFormat, ShaderMaterial, UnsignedByteType } from "three"
import type { Object3D } from "three"
import { bugKinds } from "../../content/bugs.ts"
import type { WorldFrame } from "./frame.ts"

/**
 * Bug names and damage bars, drawn as two instanced meshes (plates + bars, then glyphs).
 *
 * Text never gets a texture per key: every label is laid out each frame from a small, fixed glyph atlas
 * (one 512² texture, filled lazily, printable ASCII pre-seeded so a match rarely uploads). Thousands of
 * unique, changing keys cost one draw call and no allocation; buffers grow geometrically to a hard cap.
 */

type Bug = WorldFrame["view"]["bugs"][number]

// ---------------------------------------------------------------- pure layout rules (tested)

export const LABEL = {
  /** Game-space offset of the name's centre above the bug's rim. */
  nameGap: 12,
  /** Game-space offset of the damage bar's centre below the bug's rim. */
  barGap: 7,
  size: 11,
  plateHeight: 16,
  platePad: 4,
  barHeight: 4,
  z: 115
} as const

export const LABEL_COLORS = {
  plain: "#e8ecf4",
  target: "#ff6b81",
  reopened: "#ff6b81",
  zombie: "#9dff6b",
  outline: "#04070f",
  plate: "#0a1222",
  barBack: "#03060c"
} as const

export const ZOMBIE_PREFIX = "🧟 "
export const REOPENED_SUFFIX = " ↺"

/** Text colour of a bug's name, as the 2D renderer chooses it. */
export const labelColor = (bug: Pick<Bug, "key" | "reopened" | "resurrectedBy">, targetKey: string | null): string =>
  bug.key === targetKey ? LABEL_COLORS.target : bug.resurrectedBy ? LABEL_COLORS.zombie : bug.reopened ? LABEL_COLORS.reopened : LABEL_COLORS.plain

/** Full label text (for reference/tests; the renderer lays out the three parts without concatenating). */
export const labelText = (bug: Pick<Bug, "key" | "reopened" | "resurrectedBy">): string =>
  bug.resurrectedBy ? `${ZOMBIE_PREFIX}${bug.key}` : bug.reopened ? `${bug.key}${REOPENED_SUFFIX}` : bug.key

/** Health fraction to draw, or -1 when the bug is unhurt and gets no bar. */
export const barFraction = (hp: number, maxHp: number): number => (hp < maxHp && maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : -1)

/** Reads the code point at `i`, joining surrogate pairs. Returns it; its length is `cp > 0xffff ? 2 : 1`. */
export const codePointAt = (text: string, i: number): number => {
  const hi = text.charCodeAt(i)
  if (hi >= 0xd800 && hi <= 0xdbff && i + 1 < text.length) {
    const lo = text.charCodeAt(i + 1)
    if (lo >= 0xdc00 && lo <= 0xdfff) return (hi - 0xd800) * 0x400 + (lo - 0xdc00) + 0x10000
  }
  return hi
}

const rgbCache = new Map<string, [number, number, number]>()
/** `#rrggbb` → 0..1 sRGB components (written straight to output, matching the 2D canvas). Bounded by the palette. */
export const hexRgb = (hex: string): [number, number, number] => {
  let rgb = rgbCache.get(hex)
  if (!rgb) {
    const n = Number.parseInt(hex.slice(1, 7), 16) || 0
    rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
    if (rgbCache.size < 256) rgbCache.set(hex, rgb)
  }
  return rgb
}

// ---------------------------------------------------------------- glyph atlas

const FONT_PX = 33 // 3 atlas px per world unit at size 11: crisp up to 3x zoom, mipmapped below.
const PX = FONT_PX / LABEL.size
const ATLAS = 512
const CELL_H = 48
const BASELINE = 35 // within a cell, from its top
const PAD = 5 // outline + mip bleed margin
const OUTLINE_PX = 6
const MAX_GLYPHS = 65536
const MAX_RECTS = 32768
const MONO = `"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace`

interface Glyph {
  /** Advance in world units. */
  advance: number
  /** Quad width in world units (cell incl. padding). */
  width: number
  u0: number
  v0: number
  u1: number
  v1: number
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const scratchContext = (): Ctx | null => {
  try {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(96, CELL_H).getContext("2d", { willReadFrequently: true })
    if (typeof document !== "undefined") {
      const c = document.createElement("canvas")
      c.width = 96
      c.height = CELL_H
      return c.getContext("2d", { willReadFrequently: true })
    }
  } catch {
    // No canvas: labels stay blank rather than crash.
  }
  return null
}

class Atlas {
  readonly data = new Uint8Array(ATLAS * ATLAS * 4)
  readonly texture: DataTexture
  private readonly glyphs = new Map<number, Glyph>()
  private readonly ctx: Ctx | null = scratchContext()
  private penX = 0
  private penY = 0
  private full = false
  dirty = false

  constructor() {
    this.texture = new DataTexture(this.data, ATLAS, ATLAS, RGBAFormat, UnsignedByteType)
    this.texture.generateMipmaps = true
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.magFilter = LinearFilter
    this.texture.anisotropy = 1
    if (this.ctx) {
      this.ctx.font = `bold ${FONT_PX}px ${MONO}`
      this.ctx.textBaseline = "alphabetic"
      this.ctx.textAlign = "left"
      this.ctx.lineJoin = "round"
      this.ctx.miterLimit = 2
    }
    for (let c = 32; c < 127; c++) this.add(c)
    for (const c of [0xb7, 0x21ba, 0x1f9df]) this.add(c) // ·, ↺, 🧟
    this.texture.needsUpdate = true
    this.dirty = false
  }

  get(cp: number): Glyph | undefined {
    return this.glyphs.get(cp) ?? this.add(cp) ?? this.glyphs.get(63) // "?"
  }

  private add(cp: number): Glyph | undefined {
    const ctx = this.ctx
    if (!ctx || this.full) return undefined
    const ch = String.fromCodePoint(cp)
    const adv = Math.ceil(ctx.measureText(ch).width)
    const w = Math.min(96, adv + PAD * 2)
    if (this.penX + w > ATLAS) {
      this.penX = 0
      this.penY += CELL_H
    }
    if (this.penY + CELL_H > ATLAS) {
      this.full = true
      return undefined
    }
    // Fill coverage goes to R, outline coverage to G; the shader tints the first and darkens the second.
    ctx.clearRect(0, 0, 96, CELL_H)
    ctx.fillStyle = "#fff"
    ctx.fillText(ch, PAD, BASELINE)
    const fill = ctx.getImageData(0, 0, w, CELL_H).data
    ctx.clearRect(0, 0, 96, CELL_H)
    ctx.strokeStyle = "#fff"
    ctx.lineWidth = OUTLINE_PX
    ctx.strokeText(ch, PAD, BASELINE)
    ctx.fillText(ch, PAD, BASELINE)
    const line = ctx.getImageData(0, 0, w, CELL_H).data
    const { data, penX, penY } = this
    for (let y = 0; y < CELL_H; y++) {
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4 + 3
        const d = ((penY + y) * ATLAS + penX + x) * 4
        data[d] = fill[s] ?? 0
        data[d + 1] = line[s] ?? 0
        data[d + 2] = 0
        data[d + 3] = 255
      }
    }
    const glyph: Glyph = {
      advance: adv / PX,
      width: w / PX,
      u0: penX / ATLAS,
      u1: (penX + w) / ATLAS,
      v0: penY / ATLAS,
      v1: (penY + CELL_H) / ATLAS
    }
    this.glyphs.set(cp, glyph)
    this.penX += w + 2
    this.dirty = true
    return glyph
  }

  dispose(): void {
    this.texture.dispose()
    this.glyphs.clear()
  }
}

// ---------------------------------------------------------------- instanced quads

const VERTEX = /* glsl */ `
attribute vec4 iRect;
attribute vec4 iColor;
attribute vec4 iExtra;
uniform float uZ;
varying vec2 vLocal;
varying vec4 vColor;
varying vec4 vExtra;
void main() {
  vLocal = position.xy;
  vColor = iColor;
  vExtra = iExtra;
  vec3 p = vec3(iRect.xy + position.xy * iRect.zw, uZ);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

// Rects: iExtra = (halfW, halfH, cornerRadius, unused). Antialiased rounded box; later instances draw on top.
const RECT_FRAGMENT = /* glsl */ `
uniform float uScale;
varying vec2 vLocal;
varying vec4 vColor;
varying vec4 vExtra;
void main() {
  vec2 half_ = vExtra.xy;
  vec2 p = vLocal * 2.0 * half_;
  float r = min(vExtra.z, min(half_.x, half_.y));
  vec2 q = abs(p) - half_ + r;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  float a = clamp(0.5 - d * uScale, 0.0, 1.0) * vColor.a;
  if (a <= 0.003) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}
`

// Glyphs: iExtra = (u0, v0, u1, v1) in atlas space, v0 at the cell's top row.
const GLYPH_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uOutline;
uniform float uOutlineAlpha;
varying vec2 vLocal;
varying vec4 vColor;
varying vec4 vExtra;
void main() {
  vec2 t = vLocal + 0.5;
  vec2 uv = vec2(mix(vExtra.x, vExtra.z, t.x), mix(vExtra.w, vExtra.y, t.y));
  vec2 s = texture2D(uAtlas, uv).rg;
  float a = max(s.r, s.g * uOutlineAlpha);
  if (a <= 0.003) discard;
  vec3 c = mix(uOutline, vColor.rgb, clamp(s.r / a, 0.0, 1.0));
  gl_FragColor = vec4(c, a * vColor.a);
}
`

class Batch {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private rect!: InstancedBufferAttribute
  private color!: InstancedBufferAttribute
  private extra!: InstancedBufferAttribute
  count = 0
  private capacity = 0

  private readonly base: PlaneGeometry
  private readonly max: number

  constructor(base: PlaneGeometry, material: ShaderMaterial, initial: number, max: number, renderOrder: number) {
    this.base = base
    this.max = max
    this.mesh = new Mesh(this.build(initial), material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = renderOrder
    this.mesh.matrixAutoUpdate = false
  }

  private build(capacity: number): InstancedBufferGeometry {
    const geometry = new InstancedBufferGeometry()
    geometry.index = this.base.index
    geometry.setAttribute("position", this.base.getAttribute("position"))
    const attr = (name: string, old: InstancedBufferAttribute | undefined) => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
      a.setUsage(DynamicDrawUsage)
      if (old) (a.array as Float32Array).set(old.array as Float32Array)
      geometry.setAttribute(name, a)
      return a
    }
    this.rect = attr("iRect", this.rect)
    this.color = attr("iColor", this.color)
    this.extra = attr("iExtra", this.extra)
    geometry.instanceCount = 0
    this.capacity = capacity
    return geometry
  }

  /** Returns the instance's float offset, or -1 when the hard cap is reached. */
  push(): number {
    if (this.count >= this.capacity) {
      if (this.capacity >= this.max) return -1
      const old = this.mesh.geometry
      this.mesh.geometry = this.build(Math.min(this.max, this.capacity * 2))
      // Shared index/position belong to `base`: detach before disposing so only the instanced buffers go.
      old.index = null
      old.deleteAttribute("position")
      old.dispose()
    }
    return this.count++ * 4
  }

  set(o: number, x: number, y: number, w: number, h: number, rgb: readonly number[], alpha: number, e0: number, e1: number, e2: number, e3: number): void {
    const r = this.rect.array as Float32Array
    r[o] = x
    r[o + 1] = y
    r[o + 2] = w
    r[o + 3] = h
    const c = this.color.array as Float32Array
    c[o] = rgb[0] ?? 0
    c[o + 1] = rgb[1] ?? 0
    c[o + 2] = rgb[2] ?? 0
    c[o + 3] = alpha
    const e = this.extra.array as Float32Array
    e[o] = e0
    e[o + 1] = e1
    e[o + 2] = e2
    e[o + 3] = e3
  }

  commit(): void {
    const n = this.count * 4
    this.mesh.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    if (n === 0) return
    for (const a of [this.rect, this.color, this.extra]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, n)
      a.needsUpdate = true
    }
  }

  dispose(): void {
    const g = this.mesh.geometry
    g.index = null
    g.deleteAttribute("position")
    g.dispose()
  }
}

// ---------------------------------------------------------------- module

export const createLabels = (scene: Object3D) => {
  const atlas = new Atlas()
  const base = new PlaneGeometry(1, 1)
  const common = { transparent: true, depthWrite: false, depthTest: true, vertexShader: VERTEX }
  const outline = hexRgb(LABEL_COLORS.outline)
  const scaleUniform = { value: 1 }
  const rectMaterial = new ShaderMaterial({ ...common, fragmentShader: RECT_FRAGMENT, uniforms: { uZ: { value: LABEL.z }, uScale: scaleUniform } })
  const glyphMaterial = new ShaderMaterial({
    ...common,
    fragmentShader: GLYPH_FRAGMENT,
    uniforms: { uZ: { value: LABEL.z + 0.5 }, uAtlas: { value: atlas.texture }, uOutline: { value: outline }, uOutlineAlpha: { value: 0.92 } }
  })
  const rects = new Batch(base, rectMaterial, 256, MAX_RECTS, 1000)
  const glyphs = new Batch(base, glyphMaterial, 1024, MAX_GLYPHS, 1001)
  rects.mesh.name = "labels:rects"
  glyphs.mesh.name = "labels:glyphs"
  scene.add(rects.mesh, glyphs.mesh)

  const plateRgb = hexRgb(LABEL_COLORS.plate)
  const barBackRgb = hexRgb(LABEL_COLORS.barBack)

  const measure = (text: string): number => {
    let w = 0
    for (let i = 0; i < text.length; ) {
      const cp = codePointAt(text, i)
      i += cp > 0xffff ? 2 : 1
      const g = atlas.get(cp)
      if (g) w += g.advance
    }
    return w
  }

  /** Emits glyphs for `text` with the pen at `pen`; returns the new pen. */
  const emit = (text: string, pen: number, y: number, rgb: readonly number[]): number => {
    for (let i = 0; i < text.length; ) {
      const cp = codePointAt(text, i)
      i += cp > 0xffff ? 2 : 1
      const g = atlas.get(cp)
      if (!g) continue
      if (cp !== 32) {
        const o = glyphs.push()
        if (o < 0) return pen
        glyphs.set(o, pen - PAD / PX + g.width / 2, y, g.width, CELL_H / PX, rgb, 1, g.u0, g.v0, g.u1, g.v1)
      }
      pen += g.advance
    }
    return pen
  }

  // Vertical placement, world units relative to the label centre (Y up): the 2D plate spans
  // baseline-size .. baseline+5, so the baseline sits 3 below the centre; the cell is centred around it.
  const baselineFromCenter = -(LABEL.plateHeight / 2 - 5)
  const cellCenterFromBaseline = (BASELINE - CELL_H / 2) / PX

  const update = (frame: WorldFrame): void => {
    rects.count = 0
    glyphs.count = 0
    scaleUniform.value = frame.scale * frame.pixelRatio
    const { view, chip } = frame
    const mission = view.missions.active
    const targetKey = mission?.kind === "killTarget" ? mission.target : null
    const chipKey = chip ? chip.key : null
    const margin = 120
    const left = frame.left - margin
    const right = frame.right + margin
    const top = frame.top - margin
    const bottom = frame.bottom + margin

    for (const bug of view.bugs) {
      if (bug.key === chipKey) continue
      const gx = bug.position.x
      const gy = bug.position.y
      if (gx < left || gx > right || gy < top || gy > bottom) continue
      const r = bug.radius

      // Name plate + glyphs.
      const prefix = bug.resurrectedBy ? ZOMBIE_PREFIX : ""
      const suffix = !bug.resurrectedBy && bug.reopened ? REOPENED_SUFFIX : ""
      const width = measure(prefix) + measure(bug.key) + measure(suffix)
      const cy = -(gy - r - LABEL.nameGap)
      const plateW = width + LABEL.platePad * 2
      const po = rects.push()
      if (po >= 0) rects.set(po, gx, cy, plateW, LABEL.plateHeight, plateRgb, 0.66, plateW / 2, LABEL.plateHeight / 2, 4, 0)
      const rgb = hexRgb(labelColor(bug, targetKey))
      const gyBase = cy + baselineFromCenter + cellCenterFromBaseline
      let pen = gx - width / 2
      if (prefix) pen = emit(prefix, pen, gyBase, rgb)
      pen = emit(bug.key, pen, gyBase, rgb)
      if (suffix) emit(suffix, pen, gyBase, rgb)

      // Damage bar.
      const f = barFraction(bug.hp, bug.maxHp)
      if (f < 0) continue
      const by = -(gy + r + LABEL.barGap)
      const w = r * 2
      const bo = rects.push()
      if (bo >= 0) rects.set(bo, gx, by, w + 2, LABEL.barHeight + 2, barBackRgb, 0.72, w / 2 + 1, LABEL.barHeight / 2 + 1, 3, 0)
      if (f > 0) {
        const fw = w * f
        const fo = rects.push()
        if (fo >= 0) rects.set(fo, gx - w / 2 + fw / 2, by, fw, LABEL.barHeight, hexRgb(bugKinds[bug.priority].color), 1, fw / 2, LABEL.barHeight / 2, 2, 0)
      }
    }

    rects.commit()
    glyphs.commit()
    if (atlas.dirty) {
      atlas.dirty = false
      atlas.texture.needsUpdate = true
    }
  }

  const dispose = (): void => {
    scene.remove(rects.mesh, glyphs.mesh)
    rects.dispose()
    glyphs.dispose()
    base.dispose()
    rectMaterial.dispose()
    glyphMaterial.dispose()
    atlas.dispose()
  }

  return { update, dispose }
}
