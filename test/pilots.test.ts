import assert from "node:assert/strict"
import { test } from "node:test"
import { Group, Mesh } from "three"

import { levels } from "../src/content/levels.ts"
import { createPilots } from "../src/host/three/pilots.ts"
import { LEAN } from "../src/host/three/projection.ts"
import { DT, PLAYER } from "../src/sim/constants.ts"
import { createSimulation } from "../src/sim/simulation.ts"

test("a delayed frame preserves recoil, a correction adds no flash and dashes stay visible", async () => {
  const sim = createSimulation({ level: levels[0]!, seed: 1, presentation: { fx() {}, chat() {} } })
  assert.ok(sim.ok)
  const base = sim.value.view()
  const actor = { ...base.player!, aim: { x: 1500, y: 600 }, position: { x: 900, y: 600 }, invulnerable: 0 }
  const view = { ...base, player: actor, players: [actor] }
  const layer = new Group()
  layer.position.y = -50 * LEAN
  const pilots = await createPilots(layer, async () => {})
  const draw = (time: number) => {
    pilots.update({ view, time, chip: null, left: 0, top: 0, right: 1800, bottom: 1200, scale: 1, pixelRatio: 1 })
    let visible = 0
    layer.traverseVisible(node => { if (node instanceof Mesh) visible++ })
    return visible
  }
  try {
    actor.fireCooldown = 0
    const idle = draw(0)
    const resting = pilots.muzzle(actor.slot)!.x
    actor.fireCooldown = PLAYER.fireCooldown
    assert.equal(draw(0.1), idle + 1, "new flash survives a 100 ms frame")
    assert.ok(pilots.muzzle(actor.slot)!.x < resting - 2)
    actor.fireCooldown -= 0.1
    assert.equal(draw(0.2), idle)
    actor.fireCooldown += DT
    assert.equal(draw(0.2 + DT), idle, "one-tick reconciliation")
    actor.invulnerable = 1
    assert.equal(draw(0.22), idle, "grace frames never hide the pilot")
    actor.dashTime = PLAYER.dashTime
    actor.dashDirection = { x: 1, y: 0 }
    actor.invulnerable = 0.2
    for (const time of [0.24, 0.26, 0.31]) assert.equal(draw(time), idle + 1, "body plus thruster")
  } finally {
    pilots.dispose()
  }
  assert.equal(layer.children.length, 0)
})
