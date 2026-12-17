import assert from "node:assert/strict"
import { test } from "node:test"
import { Group, InstancedBufferGeometry, InstancedMesh, Mesh, OrthographicCamera, Scene } from "three"
import type { WebGLRenderer } from "three"
import { warmBuffers } from "../src/host/three/warmup.ts"

test("the upload pass includes dormant pools and restores them even on failure", () => {
  const scene = new Scene()
  const group = new Group()
  const rig = new InstancedMesh(undefined, undefined, 128)
  const labels = new Mesh(new InstancedBufferGeometry())
  labels.geometry.instanceCount = rig.count = 0
  group.visible = labels.visible = false
  group.add(rig, labels)
  scene.add(group)
  let scissored = false
  const renderer = {
    setScissor() {},
    setScissorTest(active: boolean) { scissored = active },
    render() {
      assert.ok(group.visible && labels.visible && scissored)
      assert.ok(!rig.frustumCulled && !labels.frustumCulled)
      assert.equal(rig.count, 1)
      assert.equal(labels.geometry.instanceCount, 1)
      throw new Error("upload interrupted")
    }
  } as unknown as WebGLRenderer
  assert.throws(() => warmBuffers(renderer, scene, new OrthographicCamera()), /upload interrupted/)
  assert.ok(!scissored && !group.visible && !labels.visible)
  assert.ok(rig.frustumCulled && labels.frustumCulled)
  assert.equal(rig.count, 0)
  assert.equal(labels.geometry.instanceCount, 0)
})
