import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { Box3, Mesh, MeshStandardMaterial } from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { levels } from "../src/content/levels.ts"
import type { BossPattern } from "../src/content/levels.ts"
import { createBaku } from "../src/host/three/baku.ts"
import type { Boss, BossModel } from "../src/host/three/boss-model.ts"
import { STACK } from "../src/sim/constants.ts"

async function asset(pattern: BossPattern) {
  const file = new URL(`../src/host/three/models/${pattern}.glb`, import.meta.url)
  return new GLTFLoader().parseAsync(new Uint8Array(await readFile(file)).buffer, "")
}

function state(pattern: BossPattern): Boss {
  const spec = levels.find(l => l.boss.pattern === pattern)!.boss
  return {
    ...spec, id: 1, position: { x: 0, y: 0 }, maxHp: spec.hp, age: 0, phase: 1,
    hitFlash: 0, statuses: [], timer: 1, volley: 0, shield: 0, side: null,
    thread: null, revive: 0, course: 0, frames: pattern === "stackOverflow" ? STACK.frames : 0
  }
}

for (const { boss: { pattern } } of levels) {
  test(`Baku ${pattern} animates in model space and survives a rewind`, async () => {
    const model = createBaku(pattern, await asset(pattern))
    const boss = state(pattern)
    const hull = model.group.getObjectByName(pattern === "stackOverflow" ? "Chassis" : "Hull")!
    model.update(boss, 0)
    model.group.updateMatrixWorld(true)
    const initial = hull.matrixWorld.clone()
    for (const time of [.37, 1, 2.7, 4.1, 0]) {
      boss.position = { x: 200 * Math.cos(time * 2), y: 200 * Math.sin(time * 2) }
      model.update(boss, time)
      const box = new Box3().setFromObject(model.group, true)
      assert.ok(box.min.x < -35 && box.max.x > 35 && box.min.y < -30 && box.max.y > 30)
      assert.ok(box.min.z > 0 && box.max.z < 90)
      if (time === .37) assert.ok(!initial.equals(hull.matrixWorld))
    }
  })
}

test("stack racks launch, vanish and return with the next tower", async () => {
  const model = createBaku("stackOverflow", await asset("stackOverflow"))
  const boss = state("stackOverflow")
  const rack = model.group.getObjectByName("Rack_5")!
  const helm = model.group.getObjectByName("Helm")!
  model.update(boss, 0)
  const top = helm.position.y
  boss.frames--
  model.update(boss, .1)
  model.update(boss, .3)
  assert.ok(rack.visible && rack.scale.x < 1)
  model.update(boss, .6)
  assert.ok(!rack.visible && helm.position.y < top)
  model.update(state("stackOverflow"), 0)
  assert.ok(rack.visible && rack.scale.x === 1 && helm.position.y === top)
})

test("each merge branch can fight independently and rejoin in the archive", async () => {
  const model = createBaku("mergeConflict", await asset("mergeConflict"))
  const boss = state("mergeConflict")
  const left = model.group.getObjectByName("Branch_L")!, right = model.group.getObjectByName("Branch_R")!
  const slider = model.group.getObjectByName("Hull")!
  for (const side of ["ours", "theirs", null] as const) {
    model.update({ ...boss, side }, 1)
    assert.equal(left.visible, side !== "theirs")
    assert.equal(right.visible, side !== "ours")
    assert.equal(slider.layers.isEnabled(0), !side)
  }
})

test("race twins share geometry but keep separate paint and restart clocks", async () => {
  const source = await asset("raceCondition")
  const main = createBaku("raceCondition", source), worker = createBaku("raceCondition", source)
  const paint = (model: BossModel) => {
    const node = model.group.getObjectByProperty("isMesh", true)
    assert.ok(node instanceof Mesh && node.material instanceof MeshStandardMaterial)
    return node
  }
  assert.equal(paint(main).geometry, paint(worker).geometry)
  assert.notEqual(paint(main).material, paint(worker).material)
  const boss = state("raceCondition")
  main.update({ ...boss, thread: "main", revive: 2 }, 0)
  worker.update({ ...boss, thread: "worker", color: "#ff9bd2" }, 0)
  assert.equal(main.group.getObjectByName("Hand")!.rotation.z, -Math.PI)
  assert.equal(Math.abs(worker.group.getObjectByName("Hand")!.rotation.z), 0)
})

test("the hourglass turns on the volley and cools during a timeout", async () => {
  const model = createBaku("dispenser", await asset("dispenser"))
  const boss = state("dispenser")
  const glass = model.group.getObjectByName("Glass")!
  const sand = glass.children.find(node => node instanceof Mesh && node.material.name === "Plasma")
  assert.ok(sand instanceof Mesh && sand.material instanceof MeshStandardMaterial)
  model.update(boss, 2)
  const hot = sand.material.emissive.clone()
  model.update({ ...boss, volley: 1 }, 2)
  assert.equal(glass.rotation.z, -Math.PI / 2)
  assert.ok(sand.material.emissive.g > hot.g)
  model.update({ ...boss, volley: 2 }, 2)
  assert.ok(sand.material.emissive.equals(hot))
})

test("the lock only opens in phase two, regardless of the idle clip", async () => {
  const model = createBaku("twoFactor", await asset("twoFactor"))
  const boss = state("twoFactor")
  const lock = model.group.getObjectByName("Shackle")!
  const closed = lock.position.y
  model.update(boss, 2)
  assert.equal(lock.position.y, closed)
  model.update({ ...boss, phase: 2 }, 2)
  assert.ok(lock.position.y > closed)
  model.update(boss, 0)
  assert.equal(lock.position.y, closed)
})
