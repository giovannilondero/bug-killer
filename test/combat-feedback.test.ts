import assert from "node:assert/strict"
import { test } from "node:test"

import { arenas } from "../src/content/arenas.ts"
import { levels } from "../src/content/levels.ts"
import { assist } from "../src/host/aim.ts"
import { CRASH_WARNING } from "../src/sim/bosses.ts"
import { BREAKPOINT, DT, PLAYER } from "../src/sim/constants.ts"
import { bossLanding } from "../src/sim/math.ts"
import { idleInput } from "../src/sim/simulation.ts"
import { inWall } from "../src/sim/walls.ts"
import { dist, gunner, scene } from "./scene.ts"

test("Crash locks the marked position and fires from it, even in Cubicles", () => {
  for (const arena of Object.values(arenas)) {
    const { until } = scene({ ...levels[1]!, bugs: [], arena })
    const start = until(v => !!v.bosses[0]?.restartAt, 2)
    const boss = start.bosses[0]!
    const dest = boss.restartAt
    assert.ok(dest && !inWall(arena, dest, boss.radius))
    assert.ok(dist(dest, start.player!.position) >= 320)
    assert.ok(Math.abs(boss.timer - CRASH_WARNING) <= DT)
    const fired = until(v => v.hostile.length > 0, 1, v => {
      if (!v.hostile.length) assert.deepEqual(v.bosses[0]!.restartAt, dest)
    })
    assert.equal(fired.bosses[0]!.restartAt, null)
    assert.deepEqual(fired.bosses[0]!.position, dest)
    assert.equal(fired.hostile.length, 12)
    for (const shot of fired.hostile) assert.deepEqual(shot.position, dest)
  }
})

test("boss placement respects every pilot and the walls, preserving an open entrance", () => {
  const at = { x: 900, y: 360 }
  const team = [at, { x: 900, y: 120 }, { x: 660, y: 360 }, { x: 1140, y: 360 }]
  const landing = bossLanding(at, 62, team, arenas.walls, 240)
  assert.ok(!inWall(arenas.walls, landing, 62))
  assert.ok(team.every(p => dist(p, landing) >= 240))
  assert.deepEqual(bossLanding(at, 62, [landing], arenas.walls, 240), at)
})

test("a shield deflects manual shots and releases aim assist and the turret until it drops", () => {
  const { until, fx, drop } = scene({ ...levels[0]!, bugs: [] }, { input: gunner })
  drop("ai")
  const guarded = until(v => v.bosses.length > 0 && v.turrets.length > 0, 1)
  const me = guarded.player!.position
  assert.equal(assist(me, null, guarded), null)
  const later = until(v => v.bosses[0]!.shield < 0.2, 2)
  assert.equal(later.turrets[0]!.cooldown, 0)
  assert.ok(fx.some(e => e.type === "deflect"))
  assert.ok(!fx.some(e => e.type === "hit"))
  const open = until(v => v.turrets[0]!.cooldown > 0, 1)
  assert.ok(open.turrets[0]!.cooldown > 0)
  assert.deepEqual(assist(me, null, open), open.bosses[0]!.position)
  until(() => fx.some(e => e.type === "hit"), 1)
  assert.ok(fx.some(e => e.type === "hit"))
})

test("full inventories leave spare pickups on the floor until needed", () => {
  let spend = false
  const { until, drop, fx } = scene(levels[2]!, {
    guarded: false, input: () => ({ ...idleInput, bomb: spend, breakpoint: spend })
  })
  drop("pizza")
  for (let i = PLAYER.bombs; i <= PLAYER.maxBombs; i++) drop("revert")
  for (let i = BREAKPOINT.charges; i <= BREAKPOINT.max; i++) drop("breakpoint")
  const full = until(() => false, DT)
  assert.deepEqual(full.pickups.map(p => p.kind), ["pizza", "revert", "breakpoint"])
  assert.ok(!fx.some(e => e.type === "pickup" && e.kind === "pizza"))
  spend = true
  const refilled = until(() => false, DT)
  assert.equal(refilled.player!.bombs, PLAYER.maxBombs)
  assert.equal(refilled.player!.breakpoints, BREAKPOINT.max)
  assert.deepEqual(refilled.pickups.map(p => p.kind), ["pizza"])
})
