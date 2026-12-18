import {
  Color, DoubleSide, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene,
  ShaderMaterial, Vector2, WebGLRenderTarget
} from "three"
import type { Object3D, Vector3, WebGLRenderer } from "three"
import type { WorldFrame } from "./frame.ts"
import { FLOOR_Z } from "./projection.ts"

// Each mask follows its own boss. Keep texels stable as the camera moves and
// leave room for the tall stack, banking wings and their projected silhouettes.
const SIZE = 128
const EXTENT = 160

export function createBossShadows(world: Scene, renderer: WebGLRenderer, key: Vector3) {
  const mask = new Scene()
  mask.background = new Color(0)
  mask.matrixWorldAutoUpdate = false
  const camera = new OrthographicCamera()
  const origin = new Vector2()
  const slope = new Vector2(-key.x / key.z, -key.y / key.z)
  const caster = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { origin: { value: origin }, slope: { value: slope }, extent: { value: EXTENT } },
    vertexShader: `
      uniform vec2 origin, slope;
      uniform float extent;
      varying float height;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
        height = max(0., p.z - float(${FLOOR_Z}));
        // Project along the key light onto the deck. Depth keeps the part
        // closest to the deck, where the edge should be sharpest.
        gl_Position = vec4((p.xy - origin + slope * height) / extent, height / 256., 1.);
      }`,
    fragmentShader: `
      varying float height;
      void main() {
        float high = smoothstep(4., 40., height);
        gl_FragColor = vec4(1. - high, high, 0., 1.);
      }`
  })

  // Borrow only opaque geometry and transforms. The original joints, layers,
  // transparent FX and materials stay untouched for play and the archive.
  const meshes: Mesh[] = []
  let used = 0
  function collect(part: Object3D) {
    if (!(part instanceof Mesh) || !part.layers.isEnabled(0) || part.material.transparent || !part.material.visible) return
    let mesh = meshes[used++]
    if (!mesh) {
      mesh = new Mesh(part.geometry, caster)
      mesh.frustumCulled = false
      meshes.push(mesh)
      mask.add(mesh)
    }
    mesh.visible = true
    mesh.geometry = part.geometry
    mesh.matrixWorld.copy(part.matrixWorld)
  }

  const plane = new PlaneGeometry(EXTENT * 2, EXTENT * 2)
  function makeSlot() {
    const target = new WebGLRenderTarget(SIZE, SIZE, {
      generateMipmaps: true, minFilter: LinearMipmapLinearFilter
    })
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { silhouette: { value: target.texture } },
      vertexShader: `
        varying vec2 coord;
        void main() {
          coord = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D silhouette;
        varying vec2 coord;
        // A soft 5x5 filter in nine bilinear samples. Use the
        // coarser mip for the broad, lighter shadow of elevated parts.
        vec2 blur(float lod) {
          float d = 1.33333 * exp2(lod) / float(textureSize(silhouette, 0).x);
          vec2 total = vec2(0.);
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              float weight = (i == 0 ? 6. : 3.) * (j == 0 ? 6. : 3.);
              total += weight * textureLod(silhouette, coord + vec2(i, j) * d, lod).rg;
            }
          }
          return total / 144.;
        }
        void main() {
          float shade = blur(1.).r * .52 + blur(2.).g * .31;
          gl_FragColor = vec4(.006, .016, .045, min(.55, shade));
        }`
    })
    const shadow = new Mesh(plane, material)
    shadow.renderOrder = -1
    shadow.visible = false
    world.add(shadow)
    return { shadow, target }
  }

  function project(root: Object3D, target: WebGLRenderTarget) {
    root.updateMatrixWorld()
    used = 0
    root.traverseVisible(collect)
    for (let i = used; i < meshes.length; i++) meshes[i]!.visible = false
    origin.set(root.position.x, root.position.y)
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(target)
      renderer.render(mask, camera)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }

  const slots: ReturnType<typeof makeSlot>[] = []
  let count = 0
  return {
    // Prepare the mask and its shader before the first encounter. The floor
    // plane joins the normal scene warm-up and stays hidden until combat.
    warm(model: Object3D) {
      if (slots.length) return
      const slot = makeSlot()
      slots.push(slot)
      project(model, slot.target)
    },
    begin() {
      count = 0
      for (const { shadow } of slots) shadow.visible = false
    },
    cast(root: Object3D, frame: Pick<WorldFrame, "left" | "right" | "top" | "bottom">) {
      const { x, y } = root.position
      if (x + EXTENT < frame.left || x - EXTENT > frame.right || -y + EXTENT < frame.top || -y - EXTENT > frame.bottom) return
      const { shadow, target } = slots[count++] ??= makeSlot()
      project(root, target)
      shadow.position.set(x, y, FLOOR_Z + .2)
      shadow.visible = true
    },
    dispose() {
      for (const { shadow, target } of slots) {
        shadow.removeFromParent()
        shadow.material.dispose()
        target.dispose()
      }
      plane.dispose()
      caster.dispose()
    }
  }
}
