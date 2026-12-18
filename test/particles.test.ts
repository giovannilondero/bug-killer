import assert from "node:assert/strict"
import { test } from "node:test"
import { budget, coast, damping, Look, makeParticles } from "../src/host/particles.ts"

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)

test("damping loses the same speed per second at 30, 60, 144 and 240 Hz", () => {
  close(damping(0.92, 1 / 60), 0.92)
  for (const hz of [30, 144, 240]) {
    let v = 1
    for (let i = 0; i < hz; i++) v *= damping(0.92, 1 / hz)
    close(v, 0.92 ** 60)
  }
  assert.equal(damping(0.92, 0), 1)
})

test("a stepped particle covers the distance coast predicts, whatever the refresh rate", () => {
  for (const hz of [30, 60, 144, 240]) {
    const pool = makeParticles(4)
    pool.add(0, 0, 1000, 0, 0.5, "#fff", 1)
    let x = 0
    for (let i = 0; i < hz / 3; i++) pool.step(1 / hz, p => { x = p.x })
    close(x, coast(1000, 0.92, 1 / 3))
  }
})

test("flame puffs launched at range / 0.21 reach about the cone's tip", () => {
  for (const life of [0.3, 0.5]) {
    const reach = coast(1 / 0.21, 0.92, life)
    assert.ok(reach > 0.7 && reach < 0.9, `${reach}`)
  }
})

test("bursts shrink as the pool fills and under reduced motion, but never vanish", () => {
  assert.equal(budget(20, 0, 900, false), 20)
  assert.ok(budget(20, 600, 900, false) < 20)
  assert.equal(budget(20, 900, 900, false), 5)
  assert.equal(budget(20, 0, 900, true), 8)
  assert.equal(budget(1, 900, 900, true), 1)
  assert.equal(budget(0, 0, 900, false), 0)
  assert.equal(budget(5000, 0, 900, false), 900)
})

test("the pool never grows past its capacity and recycles dead sparks", () => {
  const pool = makeParticles(8)
  for (let i = 0; i < 50; i++) pool.add(i, 0, 0, 0, 1, "#fff", 1, Look.Streak)
  assert.equal(pool.live, 8)
  let seen = 0
  pool.step(0.5, () => seen++)
  assert.equal(seen, 8)
  pool.add(0, 0, 0, 0, 0.1, "#fff", 1)
  assert.equal(pool.live, 8)
  pool.step(0.6, () => {})
  assert.equal(pool.live, 0)
  pool.add(0, 0, 0, 0, 1, "#fff", 1)
  assert.equal(pool.live, 1)
})

test("dead sparks leave without disturbing the living", () => {
  const pool = makeParticles(6)
  const lives = [0.1, 1, 0.1, 1, 0.1, 1]
  lives.forEach((life, i) => pool.add(i, 0, 0, 0, life, "#fff", 1))
  const left: Array<number> = []
  pool.step(0.2, p => left.push(p.x))
  assert.deepEqual(left.sort(), [1, 3, 5])
  assert.equal(pool.live, 3)
})
