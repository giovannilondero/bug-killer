import assert from "node:assert/strict"
import { test } from "node:test"
import { Box3, Color, Mesh, MeshBasicMaterial, PlaneGeometry, Scene } from "three"
import { levels } from "../src/content/levels.ts"
import { factories } from "../src/host/three/bosses.ts"
import { batchParts } from "../src/host/three/kit.ts"
import { ShotLayer } from "../src/host/three/shots.ts"

test("a growing volley keeps every transform and colour in its first frame", () => {
  const scene = new Scene()
  const layer = new ShotLayer(scene, new PlaneGeometry(), new MeshBasicMaterial(), 1, true)
  const tint = new Color(.75, .5, .25)
  layer.begin()
  for (let i = 0; i < 520; i++) layer.push(40 + i, -100, 105, 1, 0, 3, 5, 1, tint)
  layer.end()
  assert.equal(scene.children.length, 1)
  assert.equal(layer.mesh.count, 520)
  for (let i = 0; i < 520; i++) {
    assert.equal(layer.mesh.instanceMatrix.array[16 * i + 12], 40 + i)
    assert.equal(layer.mesh.instanceColor!.getX(i), tint.r)
  }
  layer.dispose()
  assert.equal(scene.children.length, 0)
})

for (const { boss } of levels) {
  test(`${boss.key} stays visible and finite after batching and phase changes`, () => {
    const model = factories[boss.pattern]()
    batchParts(model.group)
    for (let i = 0; i < 8; i++) {
      const age = i * .65
      model.update({
        ...boss, id: 1, position: { x: 0, y: 0 }, maxHp: boss.hp, hp: boss.hp * (1 - i / 8),
        phase: i < 4 ? 1 : 2, shield: 0, age, hitFlash: 0, statuses: [], timer: i / 3, volley: i,
        side: i < 4 ? null : i % 2 ? "ours" : "theirs", thread: i % 2 ? "main" : "worker",
        revive: i % 2, course: age, frames: Math.max(1, 6 - i)
      }, age)
      model.group.updateMatrixWorld(true)
      const bounds = new Box3()
      let meshes = 0
      model.group.traverseVisible(node => {
        if (!(node instanceof Mesh)) return
        assert.ok(node.matrixWorld.elements.every(Number.isFinite))
        bounds.expandByObject(node)
        meshes++
      })
      assert.ok(meshes > 0 && meshes < 45, `${meshes} meshes`)
      assert.ok(!bounds.isEmpty() && bounds.min.length() < 260 && bounds.max.length() < 260)
    }
  })
}
