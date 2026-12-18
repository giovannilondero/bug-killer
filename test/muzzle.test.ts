import assert from "node:assert/strict"
import { test } from "node:test"
import { emergingShot } from "../src/host/muzzle.ts"
import { bulletsOf } from "../src/sim/trigger.ts"

const players = [
  { slot: 0, position: { x: 0, y: 0 } },
  { slot: 1, position: { x: 100, y: 200 } }
]
const shot = (x: number, y = 200) => ({ owner: 1, position: { x, y } })

test("a fresh bolt clears its own pilot's recoiling barrel before the trail grows", () => {
  const muzzle = (slot: number) => slot === 1 ? { x: 132, y: 203 } : undefined
  const fire = (x: number) => emergingShot(shot(x), players, 1, 0, 36.6, muzzle)!
  assert.ok(fire(122).trail < 0)
  assert.deepEqual(fire(132), { x: 132, y: 203, trail: 0 })
  assert.deepEqual(fire(152), { x: 152, y: 201.5, trail: 20 })
  assert.deepEqual(fire(172), { x: 172, y: 200, trail: 40 })
})

test("both lanes of the Refactor fan leave one bore and return to their own paths", () => {
  const muzzle = { x: 103, y: 164 }
  const volley = bulletsOf({ weapon: "pairProgramming", muzzle: { x: 100, y: 178 }, aim: { x: 0, y: -1 }, target: { x: 100, y: 0 }, refactor: true, tools: false })
  assert.equal(volley.length, 6)
  for (const { at, direction: { x, y } } of volley) {
    const start = (muzzle.x - at.x) * x + (muzzle.y - at.y) * y
    const fire = (d: number) => emergingShot(shot(at.x + x * d, at.y + y * d), players, x, y, 36.6, () => muzzle)!
    assert.ok(fire(0).trail < 0)
    const tip = fire(start)
    assert.ok(Math.hypot(tip.x - muzzle.x, tip.y - muzzle.y) < 1e-5)
    assert.equal(fire(60).x, at.x + x * 60)
    assert.equal(fire(60).y, at.y + y * 60)
  }
})

test("a turn does not redirect an old shot and distant projectiles stay untouched", () => {
  assert.deepEqual(emergingShot(shot(144), players, 1, 0, 36, () => ({ x: 100, y: 236 })), { x: 144, y: 200, trail: 8 })
  assert.equal(emergingShot(shot(400), players, 1, 0, 36), undefined)
  assert.equal(emergingShot(shot(144, 240), players, 1, 0, 36), undefined)
  assert.equal(emergingShot(shot(144), [], 1, 0, 36), undefined)
})

test("the Canvas barrel also covers the first ten units of travel", () => {
  assert.equal(emergingShot(shot(122), players, 1, 0, 32)?.trail, -10)
  assert.equal(emergingShot(shot(137), players, 1, 0, 32)?.trail, 5)
})
