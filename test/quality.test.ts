import assert from "node:assert/strict"
import { test } from "node:test"
import { resolutionGovernor } from "../src/host/three/quality.ts"

test("steady refresh caps don't trigger resolution drops", () => {
  for (const hz of [30, 40, 60, 90, 144]) {
    const q = resolutionGovernor()
    q.idle(90)
    for (let i = 0; i < 30; i++) q.idle(1000 / hz)
    for (let i = 0; i < 1000; i++) {
      q.sample(1000 / hz, 3)
      assert.equal(q.factor, 1)
    }
  }
})

test("crosses two vsync steps even when overloaded from the first draw", () => {
  const q = resolutionGovernor()
  for (let i = 0; i < 400; i++) {
    const gpuMs = 25 * q.factor ** 2
    q.sample(Math.ceil(gpuMs / (1000 / 60)) * (1000 / 60), 4)
  }
  assert.equal(q.factor, .75)
  q.pause()
  for (let i = 0; i < 300; i++) q.sample(1500, 4)
  assert.equal(q.factor, .75)
  for (let i = 0; i < 1500; i++) q.sample(16.7, 4)
  assert.equal(q.factor, 1)
})

test("CPU work over budget never initiates a GPU probe", () => {
  const q = resolutionGovernor()
  for (let i = 0; i < 1000; i++) q.sample(33, 22)
  assert.equal(q.factor, 1)
})

test("unchanged jitter restores full detail and retries at increasing intervals", () => {
  const q = resolutionGovernor()
  const probes: number[] = []
  for (let i = 0; i < 4500; i++) {
    const last = q.factor
    q.sample(i % 5 === 0 ? 33 : 16.7, 3)
    if (last === 1 && q.factor < last) probes.push(i)
  }
  assert.equal(q.factor, 1)
  assert.equal(probes.length, 3)
  assert.ok(probes[2]! - probes[1]! > probes[1]! - probes[0]!)
})

test("fullscreen keeps the learned refresh period across a buffer resize", () => {
  const menu = resolutionGovernor()
  for (let i = 0; i < 21; i++) menu.idle(1000 / 30)
  const resized = resolutionGovernor(menu.displayPeriod)
  for (let i = 0; i < 200; i++) resized.sample(1000 / 30, 2)
  assert.equal(resized.factor, 1)
  for (let i = 0; i < 21; i++) resized.idle(1000 / 60)
  assert.equal(resized.displayPeriod, 1000 / 60)
})
