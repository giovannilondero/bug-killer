import { Command } from "@typeonce/ritmo"
import assert from "node:assert/strict"
import { test } from "node:test"

import { bossLab, levels } from "../src/content/levels.ts"
import { duelFocus } from "../src/host/camera.ts"
import { labTime, remainingHealth, stopwatch } from "../src/host/lab.ts"
import { makeHostileShot } from "../src/sim/drafts.ts"
import { Game, HostileShot } from "../src/sim/schema.ts"
import { createSimulation, idleInput } from "../src/sim/simulation.ts"
import { gunner, scene } from "./scene.ts"

test("the second pilot can catch a volley before it damages the first pilot", () => {
  let dash = false
  const made = createSimulation({
    level: { ...levels[0]!, waveSize: 0 }, seed: 7,
    party: ["Ada", "Linus"].map((name, slot) => ({ slot, name, color: "#3a6df0" })),
    inputs: { snapshot: () => [idleInput, dash ? { ...idleInput, dash, move: { x: -1, y: 0 } } : idleInput] },
    presentation: { fx() {}, chat() {} }
  })
  assert.ok(made.ok)
  const sim = made.value
  for (let i = 0; i < 96; i++) assert.ok(sim.step().ok)
  const pilots = sim.view().players
  assert.ok(pilots.every(p => p.invulnerable === 0))
  const Volley = Game.System("Test/Volley", { commands: Command.allow(Command.spawns(HostileShot)) }, ({ commands }) => {
    for (const p of pilots) commands.spawn(makeHostileShot(p.position, 0, 0, "500"))
  })
  assert.ok(sim.runtime.tick(Game.Schedule(Volley, Game.Schedule.applyDeferred())).ok)
  dash = true
  assert.ok(sim.step().ok)
  const v = sim.view()
  assert.equal(v.run.hitsTaken, 0)
  assert.equal(v.hostile.length, 0)
  assert.deepEqual(v.players.map(p => p.counter?.count ?? 0), [0, 1])
})

test("Boss Lab starts every campaign encounter directly, without side objectives", () => {
  assert.equal(bossLab(levels.length), undefined)
  for (const [i, level] of levels.entries()) {
    const { until } = scene(bossLab(i)!)
    const start = until(v => v.run.phase === "boss", 1)
    assert.equal(start.bosses[0]!.pattern, level.boss.pattern)
    assert.equal(remainingHealth(start.bosses), 100)
    assert.equal(start.run.wave, 0)
    assert.ok(level.bugs.length > 0 && !level.practice)
  }
  const { until } = scene(bossLab(0)!)
  const v = until(() => false, 45, frame => {
    assert.equal(frame.missions.active, null)
    assert.equal(frame.calls.active, null)
  })
  assert.equal(v.run.phase, "boss")
  assert.equal(v.bugs.length, 0)
})

test("a duel clock stops at victory and shows minutes and hundredths", () => {
  const { until } = scene(bossLab(0)!, { input: gunner })
  const won = until(v => v.run.phase === "cleared", 45)
  assert.equal(won.run.phase, "cleared")
  assert.ok(labTime(won.run) > 0)
  assert.equal(labTime(until(() => false, 2).run), labTime(won.run))
  assert.equal(stopwatch(6102), "01:01.02")
})

test("duel framing gives twins equal weight and keeps the pilot on screen", () => {
  const pilot = { x: 50, y: 500 }
  const twins = [0, 1000].map(y => ({ position: { x: 100, y } }))
  assert.deepEqual(duelFocus(pilot, twins, 400), pilot)
  assert.equal(duelFocus(pilot, twins.slice(0, 1), 400).y, 424)
})
