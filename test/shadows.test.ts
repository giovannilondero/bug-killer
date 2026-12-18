import assert from "node:assert/strict"
import { test } from "node:test"
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector3 } from "three"
import type { WebGLRenderer, WebGLRenderTarget } from "three"
import { createBossShadows } from "../src/host/three/boss-shadows.ts"

const frame = { left: 0, right: 1280, top: 0, bottom: 720 }

function setup() {
  const scene = new Scene()
  const targets = new Set<WebGLRenderTarget>()
  let target: WebGLRenderTarget | null = null
  const passes: number[][] = []
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget(next: WebGLRenderTarget | null) { target = next },
    render(mask: Scene) {
      assert.ok(target)
      targets.add(target)
      passes.push(mask.children.filter(m => m.visible).map(m => m.matrixWorld.elements[12]))
    }
  }
  const shadows = createBossShadows(scene, renderer as unknown as WebGLRenderer, new Vector3(-350, 450, 650))
  return { shadows, targets, scene, passes, renderer }
}

test("the silhouette follows animated joints, ignoring hidden parts, glows and inactive layers", () => {
  const { shadows, passes, scene } = setup()
  const root = new Group()
  const arm = new Group()
  const glow = new Mesh(undefined, new MeshBasicMaterial({ transparent: true }))
  const slider = new Mesh()
  slider.layers.set(1)
  arm.add(new Mesh(new BoxGeometry()))
  root.add(arm, glow, slider)
  root.position.set(400, -200, 3)
  root.scale.setScalar(.5)
  arm.position.x = 40
  shadows.warm(root)
  assert.ok(scene.children.every(child => !child.visible))
  arm.position.x = -20
  shadows.begin()
  shadows.cast(root, frame)
  arm.visible = false
  slider.layers.set(0)
  shadows.begin()
  shadows.cast(root, frame)
  assert.deepEqual(passes, [[420], [390], [400]])
  assert.equal(arm.parent, root)
  shadows.dispose()
})

test("twins reuse independent targets and leave no shadow when one disappears or goes offscreen", () => {
  const { shadows, scene, targets, passes, renderer } = setup()
  const a = new Mesh(), b = new Mesh()
  a.position.x = 100
  b.position.x = 500
  const visible = () => scene.children.filter(m => m.visible).map(m => m.position.x)
  shadows.begin()
  shadows.cast(a, frame)
  shadows.cast(b, frame)
  assert.deepEqual(visible(), [100, 500])
  a.position.x = -800
  shadows.begin()
  shadows.cast(a, frame)
  shadows.cast(b, frame)
  assert.deepEqual(visible(), [500])
  assert.equal(passes.length, 3)
  assert.equal(targets.size, 2)
  shadows.begin()
  assert.deepEqual(visible(), [])
  renderer.render = () => { throw new Error("interrupted") }
  assert.throws(() => shadows.cast(b, frame), /interrupted/)
  assert.equal(renderer.getRenderTarget(), null)
  let disposed = 0
  for (const target of targets) target.addEventListener("dispose", () => disposed++)
  shadows.dispose()
  assert.equal(disposed, 2)
  assert.equal(scene.children.length, 0)
})
