import assert from "node:assert/strict"
import { test } from "node:test"

import { followCamera } from "../src/host/camera.ts"
import { PLAYER } from "../src/sim/constants.ts"

test("tracking a straight run at changing refresh rates never pulls the pilot backwards", () => {
  const camera = { x: 0, y: 0, scale: 1 }
  const follow = followCamera(camera)
  follow(0, 0, 0)
  let x = 0
  let offset = 0
  for (let i = 0; i < 160; i++) {
    const dt = i % 8 === 7 ? 1 / 80 : 1 / 160
    x += PLAYER.speed * dt
    follow(x, 0, dt)
    assert.ok(x - camera.x >= offset - 1e-8, "pilot moved backwards at frame " + i)
    offset = x - camera.x
  }
})

test("splitting a frame preserves the camera path, even when changing direction", () => {
  function run(parts: number) {
    const camera = { x: 15, y: 40, scale: 1.2 }
    const follow = followCamera(camera)
    follow(0, 0, 0)
    for (let i = 1; i <= parts; i++) follow(i * 5 / parts, 0, 1 / (60 * parts))
    for (let i = 1; i <= parts; i++) follow(5, -i * 5 / parts, 1 / (60 * parts))
    return camera
  }
  const a = run(1)
  const b = run(3)
  assert.ok(Math.abs(a.x - b.x) < 1e-9)
  assert.ok(Math.abs(a.y - b.y) < 1e-9)
})
