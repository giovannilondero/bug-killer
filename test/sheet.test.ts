import assert from "node:assert/strict"
import { test } from "node:test"
import { cell, dialRotation, legPose } from "../src/host/sheet-layout.ts"

test("the exported poses fit the atlas without overlap", () => {
  const tiles = [cell("dial")]
  for (let i = 0; i < 5; i++) tiles.push(cell("boss", i), cell("bug", i))
  for (const [i, a] of tiles.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.size <= 960 && a.y + a.size <= 640)
    for (const b of tiles.slice(0, i)) {
      assert.ok(a.x + a.size <= b.x || b.x + b.size <= a.x || a.y + a.size <= b.y || b.y + b.size <= a.y)
    }
  }
})

test("Tick reverses at one sixth of a second and loops three times per second", () => {
  const poses = Array.from({ length: 25 }, (_, i) => legPose(i / 24))
  const cycle = [0, 1, 2, 3, 4, 3, 2, 1]
  assert.deepEqual(poses, [...cycle, ...cycle, ...cycle, 0])
})

test("the hourglass anticipates each transition and stays continuous when the timer resets", () => {
  for (const volley of [0, 1, 2, 3]) {
    const start = volley * Math.PI / 2
    assert.equal(dialRotation({ volley, timer: 0.8 }), start)
    assert.equal(dialRotation({ volley, timer: 0.4 }), start)
    assert.equal(dialRotation({ volley, timer: 0.2 }), start + Math.PI / 4)
    assert.equal(dialRotation({ volley, timer: -0.01 }), dialRotation({ volley: volley + 1, timer: 1.6 }))
  }
})
