import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  type Material,
  type MeshBasicMaterialParameters,
  type Object3D
} from "three"
import { emergingShot } from "../muzzle.ts"
import { MUZZLE_X, type createPilots } from "./pilots.ts"
import type { WorldFrame } from "./frame.ts"

/**
 * Friendly bolts and hostile water drops, drawn as instanced layers at z≈105.
 *
 * Every shot is a handful of instances across shared layers, so the whole volley costs a
 * fixed ~11 draw calls however many shots are in flight. A shot's position is its tip: the
 * bolt's head sits on it and the trail streams back against the velocity.
 */

const Z = 105

const PALETTE = {
  normal: { glow: 0x38d9ff, core: 0xc8f6ff, halo: 0x6fe6ff },
  hotfix: { glow: 0xff7a1f, core: 0xffd9a8, halo: 0xff9b3d },
  homing: { glow: 0xffa21f, core: 0xffe2a0, halo: 0xffb347 },
  drop: { glow: 0x2aa8ff, halo: 0x4cc4ff }
} as const

/** A tapered comet: round head with its front at x=0, tail to x=-length; vertex brightness fades along it. */
const comet = (length: number, tailFade: number, curve: number): BufferGeometry => {
  const shape = new Shape()
  shape.moveTo(-1, -1)
  shape.absarc(-1, 0, 1, -Math.PI / 2, Math.PI / 2, false)
  shape.quadraticCurveTo(-length * curve, 0.55, -length, 0)
  shape.quadraticCurveTo(-length * curve, -0.55, -1, -1)
  const geometry = new ShapeGeometry(shape, 10)
  const position = geometry.getAttribute("position")
  const colors = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    const t = Math.min(1, Math.max(0, -position.getX(i) / length))
    const k = Math.pow(1 - t, 1.6) * (1 - tailFade) + tailFade * (1 - t)
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = k
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3))
  return geometry
}

/** Core gradient: white-hot at the head, the instance color down the tail. */
const coreComet = (length: number): BufferGeometry => {
  const geometry = comet(length, 0, 0.4)
  const color = geometry.getAttribute("color") as BufferAttribute
  for (let i = 0; i < color.count; i++) {
    const k = color.getX(i)
    // Instance color multiplies this, so keep >1 headroom off: mix toward 1 near the head.
    const v = 0.55 + 0.45 * k
    color.setXYZ(i, v, v, v)
  }
  return geometry
}

/** Three curved seeker blades that spin around a homing bolt's head. */
const seekerBlades = (): BufferGeometry => {
  const shape = new Shape()
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI * 2
    const pt = (r: number, da: number) => [Math.cos(a + da) * r, Math.sin(a + da) * r] as const
    const [x0, y0] = pt(0.62, -0.32)
    const [x1, y1] = pt(1.0, 0.0)
    const [x2, y2] = pt(0.78, 0.55)
    const [x3, y3] = pt(0.72, 0.2)
    if (b === 0) shape.moveTo(x0, y0)
    else shape.lineTo(x0, y0)
    shape.quadraticCurveTo(x1, y1, x2, y2)
    shape.quadraticCurveTo(x3, y3, x0, y0)
  }
  return new ShapeGeometry(shape, 4)
}

/** A faceted liquid teardrop: sphere in front, drawn out to a point behind along -X. */
const dropBody = (): BufferGeometry => {
  const geometry = new IcosahedronGeometry(1, 1)
  const position = geometry.getAttribute("position") as BufferAttribute
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    if (x < 0) {
      const pinch = 1 + x * 0.62
      position.setXYZ(i, x * 1.9, position.getY(i) * pinch, position.getZ(i) * pinch)
    }
  }
  geometry.computeVertexNormals()
  return geometry
}

const radialTexture = (): CanvasTexture => {
  const size = 64
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")!
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, "rgba(255,255,255,1)")
  g.addColorStop(0.18, "rgba(255,255,255,0.75)")
  g.addColorStop(0.45, "rgba(255,255,255,0.22)")
  g.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** One instanced layer that grows (never shrinks) when a volley outnumbers it. */
export class ShotLayer {
  mesh: InstancedMesh
  count = 0
  private readonly scene: Object3D
  private readonly geometry: BufferGeometry
  private readonly material: Material
  private readonly order: number
  private readonly colored: boolean
  private capacity = 128

  constructor(scene: Object3D, geometry: BufferGeometry, material: Material, order: number, colored: boolean) {
    this.scene = scene
    this.geometry = geometry
    this.material = material
    this.order = order
    this.colored = colored
    this.mesh = this.build()
  }

  private build(): InstancedMesh {
    const mesh = new InstancedMesh(this.geometry, this.material, this.capacity)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    if (this.colored) {
      mesh.setColorAt(0, WHITE)
      mesh.instanceColor!.setUsage(DynamicDrawUsage)
    }
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.renderOrder = this.order
    this.scene.add(mesh)
    return mesh
  }

  begin(): void {
    this.count = 0
  }

  /** Writes rotation about Z by (cos, sin), scale (sx, sy, sz) and translation, column-major. */
  push(x: number, y: number, z: number, c: number, s: number, sx: number, sy: number, sz: number, color?: Color): void {
    if (this.count >= this.capacity) {
      const old = this.mesh
      this.capacity *= 2
      this.mesh = this.build()
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array)
      if (old.instanceColor) this.mesh.instanceColor!.array.set(old.instanceColor.array)
      this.scene.remove(old)
      old.dispose()
    }
    const i = this.count++
    const m = this.mesh.instanceMatrix.array as Float32Array
    const o = i * 16
    m[o] = c * sx; m[o + 1] = s * sx; m[o + 2] = 0; m[o + 3] = 0
    m[o + 4] = -s * sy; m[o + 5] = c * sy; m[o + 6] = 0; m[o + 7] = 0
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = sz; m[o + 11] = 0
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1
    if (color && this.mesh.instanceColor) {
      const a = this.mesh.instanceColor.array as Float32Array
      a[i * 3] = color.r; a[i * 3 + 1] = color.g; a[i * 3 + 2] = color.b
    }
  }

  end(): void {
    this.mesh.count = this.count
    this.mesh.visible = this.count > 0
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  dispose(): void {
    this.scene.remove(this.mesh)
    this.mesh.dispose()
  }
}

const WHITE = new Color(1, 1, 1)

interface Trace {
  x: number
  y: number
  /** Smoothed heading in scene space, unit length. */
  dx: number
  dy: number
  seen: number
}

export function createShots(scene: Object3D, muzzle: Awaited<ReturnType<typeof createPilots>>["muzzle"]) {
  const haloTexture = radialTexture()

  const additive = (extra: MeshBasicMaterialParameters = {}) =>
    new MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, toneMapped: false, ...extra })

  const geometries = {
    halo: new PlaneGeometry(2, 2),
    ink: comet(9, 0.25, 0.35),
    glow: comet(11, 0, 0.42),
    core: coreComet(7.5),
    gem: new IcosahedronGeometry(1, 0),
    blades: seekerBlades(),
    dropTrail: comet(6, 0, 0.4),
    dropBody: dropBody(),
    glint: new IcosahedronGeometry(1, 0)
  }
  const materials = {
    halo: additive({ map: haloTexture, opacity: 0.85 }),
    ink: new MeshBasicMaterial({ color: 0x0a1428, transparent: true, opacity: 0.5, depthWrite: false, depthTest: false, vertexColors: true }),
    glow: additive({ vertexColors: true, opacity: 0.95 }),
    core: new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }),
    gem: new MeshPhongMaterial({ color: 0xffffff, transparent: true, emissive: 0xbfefff, specular: 0xffffff, shininess: 90, flatShading: true, depthTest: false, depthWrite: false }),
    blades: additive({ opacity: 0.9, side: DoubleSide }),
    dropTrail: additive({ vertexColors: true, opacity: 0.8 }),
    dropBody: new MeshPhongMaterial({
      color: 0x47b8ff,
      emissive: 0x0b4fa0,
      specular: 0xffffff,
      shininess: 140,
      flatShading: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      depthTest: false
    }),
    glint: new MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, depthTest: false, toneMapped: false })
  }

  // Every layer is transparent with depth test off, so renderOrder alone stacks them above the arena.
  const layers = {
    halo: new ShotLayer(scene, geometries.halo, materials.halo, 50, true),
    dropHalo: new ShotLayer(scene, geometries.halo, materials.halo, 50, true),
    ink: new ShotLayer(scene, geometries.ink, materials.ink, 51, false),
    dropTrail: new ShotLayer(scene, geometries.dropTrail, materials.dropTrail, 52, true),
    glow: new ShotLayer(scene, geometries.glow, materials.glow, 53, true),
    core: new ShotLayer(scene, geometries.core, materials.core, 54, true),
    dropBody: new ShotLayer(scene, geometries.dropBody, materials.dropBody, 55, false),
    blades: new ShotLayer(scene, geometries.blades, materials.blades, 56, true),
    gem: new ShotLayer(scene, geometries.gem, materials.gem, 57, true),
    glint: new ShotLayer(scene, geometries.glint, materials.glint, 58, false)
  }
  const all = Object.values(layers)

  const tint = {
    normal: { glow: new Color(PALETTE.normal.glow), core: new Color(PALETTE.normal.core), halo: new Color(PALETTE.normal.halo).multiplyScalar(0.55) },
    hotfix: { glow: new Color(PALETTE.hotfix.glow), core: new Color(PALETTE.hotfix.core), halo: new Color(PALETTE.hotfix.halo).multiplyScalar(0.6) },
    homing: { glow: new Color(PALETTE.homing.glow), core: new Color(PALETTE.homing.core), halo: new Color(PALETTE.homing.halo).multiplyScalar(0.65) }
  }
  const dropGlow = new Color(PALETTE.drop.glow)
  const dropHalo = new Color(PALETTE.drop.halo).multiplyScalar(0.5)
  const scratch = new Color()

  const traces = new Map<number, Trace>()
  let stamp = 0

  return {
    update(frame: WorldFrame): void {
      const { view, time } = frame
      for (const layer of all) layer.begin()
      stamp++

      const hotfix = (view.player?.buffs.hotfix ?? 0) > 0
      for (const shot of view.shots) {
        const vx = shot.velocity.x
        const vy = -shot.velocity.y
        const len = Math.hypot(vx, vy)
        const c = len > 0 ? vx / len : 1
        const s = len > 0 ? vy / len : 0
        const launch = emergingShot(shot, view.players, c, -s, MUZZLE_X, muzzle)
        const trail = launch?.trail ?? Infinity
        if (trail <= 0) continue
        const x = (launch ?? shot.position).x
        const y = -(launch ?? shot.position).y
        const kind = shot.homing ? tint.homing : hotfix ? tint.hotfix : tint.normal
        // Each bolt shimmers on its own phase so a volley never pulses in lockstep.
        const phase = time * 22 + shot.id * 1.7
        const flicker = 1 + 0.08 * Math.sin(phase) + 0.05 * Math.sin(phase * 2.3)
        const big = shot.homing ? 1.25 : hotfix ? 1.15 : 1
        const w = 3 * big * flicker
        const stretch = shot.homing ? 1.15 : hotfix ? 1.3 : 1

        // Each comet has a different local length. Limit the whole tail,
        // including the hotfix stretch, to what has cleared the muzzle.
        const halo = Math.min(15 * big * flicker, trail * 0.75)
        const back = Math.min(4, trail * 0.25)
        layers.halo.push(x - c * back, y - s * back, Z - 1, 1, 0, halo, halo, 1, kind.halo)
        layers.ink.push(x + c * 0.8, y + s * 0.8, Z - 0.5, c, s, Math.min(w * 1.45, trail / 9), w * 1.45, 1)
        layers.glow.push(x, y, Z, c, s, Math.min(w * 1.25 * stretch, trail / 11), w * 1.25, 1, kind.glow)
        layers.core.push(x, y, Z + 0.3, c, s, Math.min(w * 0.72 * stretch, trail / 7.5), w * 0.62, 1, kind.core)
        // A faceted hot-white gem riding the tip, slowly tumbling for a glint.
        const spin = time * 9 + shot.id
        layers.gem.push(x - c * 1.6, y - s * 1.6, Z + 1, Math.cos(spin), Math.sin(spin), w * 0.62, w * 0.62, w * 0.62, scratch.copy(kind.core).lerp(WHITE, 0.6))
        if (shot.homing) {
          const turn = time * 8 + shot.id * 0.9
          const r = Math.min(8.5 + Math.sin(time * 10 + shot.id) * 0.8, Math.max(0, trail - 3))
          layers.blades.push(x - c * 3, y - s * 3, Z + 0.8, Math.cos(turn), Math.sin(turn), r, r, 1, kind.glow)
        }
      }

      let drops = 0
      for (const shot of view.hostile) {
        if (shot.text !== "💧") continue
        drops++
        const x = shot.position.x
        const y = -shot.position.y
        let trace = traces.get(shot.id)
        if (!trace) {
          // Unknown heading until it moves: assume falling toward the screen bottom.
          trace = { x, y, dx: 0, dy: -1, seen: stamp }
          traces.set(shot.id, trace)
        } else {
          const mx = x - trace.x
          const my = y - trace.y
          const d = Math.hypot(mx, my)
          if (d > 0.01 && d < 120) {
            trace.dx += (mx / d - trace.dx) * 0.5
            trace.dy += (my / d - trace.dy) * 0.5
            const n = Math.hypot(trace.dx, trace.dy) || 1
            trace.dx /= n
            trace.dy /= n
          }
          trace.x = x
          trace.y = y
          trace.seen = stamp
        }
        const c = trace.dx
        const s = trace.dy
        const wob = Math.sin(time * 14 + shot.id * 2.1)
        const r = 6.2
        // Liquid squash: alternately stretched along and across its heading.
        const along = r * (1 + 0.07 * wob)
        const across = r * (1 - 0.06 * wob)

        layers.dropHalo.push(x - c * 2, y - s * 2, Z - 1, 1, 0, 17, 17, 1, dropHalo)
        layers.dropTrail.push(x - c * r * 1.2, y - s * r * 1.2, Z - 0.3, c, s, across * 0.85, across * 0.85, 1, dropGlow)
        layers.dropBody.push(x, y, Z, c, s, along, across, across)
        // Highlight fixed toward the key light (upper-left), whatever the heading.
        layers.glint.push(x - r * 0.38, y + r * 0.4, Z + 2, 1, 0, 1.5, 1.1, 0.4)
      }

      for (const layer of all) layer.end()

      // Forget drops that have gone (one stale pass, no per-frame allocation).
      if (traces.size > drops) {
        for (const [id, trace] of traces) if (trace.seen !== stamp) traces.delete(id)
      }
    },

    dispose(): void {
      for (const layer of all) layer.dispose()
      for (const geometry of Object.values(geometries)) geometry.dispose()
      for (const material of Object.values(materials)) material.dispose()
      haloTexture.dispose()
      traces.clear()
    }
  }
}
