import assert from "node:assert/strict"
import { test } from "node:test"

import {
  clampLevel,
  levelGain,
  makeGovernor,
  makePacer,
  mergeDuck,
  NO_DUCK,
  readLevel,
  softClipCurve,
  writeLevel
} from "../src/host/audio-mix.ts"
import type { LevelStorage } from "../src/host/audio-mix.ts"

const memory = (): LevelStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
}

test("levels stay in [0, 1] and 1 is exactly the reference gain", () => {
  assert.equal(clampLevel(-0.2), 0)
  assert.equal(clampLevel(1.7), 1)
  assert.equal(clampLevel(Number.NaN, 0.4), 0.4)
  assert.equal(clampLevel(Number.POSITIVE_INFINITY, 0.4), 0.4)
  assert.equal(levelGain(1), 1)
  assert.equal(levelGain(0), 0)
  assert.ok(Math.abs(levelGain(0.5) - 0.25) < 1e-12, "half way is about -12 dB")
  for (let i = 1; i <= 100; i++) assert.ok(levelGain(i / 100) > levelGain((i - 1) / 100), "the curve only rises")
})

test("a stored level is read back, and junk or blocked storage falls back to the default", () => {
  const storage = memory()
  assert.equal(readLevel(storage, "k", 0.8), 0.8)
  writeLevel(storage, "k", 0.3333333)
  assert.equal(storage.data.get("k"), "0.333")
  assert.equal(readLevel(storage, "k", 0.8), 0.333)
  storage.setItem("k", "loud")
  assert.equal(readLevel(storage, "k", 0.8), 0.8)
  storage.setItem("k", "")
  assert.equal(readLevel(storage, "k", 0.8), 0.8)
  storage.setItem("k", "3")
  assert.equal(readLevel(storage, "k", 0.8), 1)
  const blocked: LevelStorage = {
    getItem: () => {
      throw new Error("SecurityError")
    },
    setItem: () => {
      throw new Error("QuotaExceededError")
    }
  }
  assert.equal(readLevel(blocked, "k", 0.6), 0.6)
  assert.doesNotThrow(() => writeLevel(blocked, "k", 0.5))
  assert.equal(readLevel(null, "k", 0.6), 0.6)
})

test("a full mix drops a new shot but lets a hurt cut the oldest shot short", () => {
  const governor = makeGovernor(3)
  const released: string[] = []
  assert.ok(governor.admit(0, 1, 1, () => released.push("a")))
  assert.ok(governor.admit(0.1, 1.2, 1, () => released.push("b")))
  assert.ok(governor.admit(0.2, 1.5, 4, () => released.push("bomb")))
  assert.equal(governor.count(0.3), 3)
  // Equal priority: the oldest shot gives way to the newest.
  assert.ok(governor.admit(0.3, 0.4, 1, () => released.push("c")))
  assert.deepEqual(released, ["a"])
  // A hurt outranks the shots: the one ending first goes.
  assert.ok(governor.admit(0.35, 0.8, 5, () => released.push("hurt")))
  assert.deepEqual(released, ["a", "c"])
  // Another shot still finds a shot to replace...
  assert.ok(governor.admit(0.36, 0.5, 1, () => released.push("d")))
  assert.deepEqual(released, ["a", "c", "b"])
  // ...but nothing that matters less than everything ringing gets in, and nothing is cut for it.
  assert.equal(governor.admit(0.37, 0.5, 0, () => released.push("e")), false)
  assert.deepEqual(released, ["a", "c", "b"])
  // Once they have rung out there is room again.
  assert.equal(governor.count(2), 0)
  assert.ok(governor.admit(2, 2.1, 1, () => {}))
})

test("a burst of the same sound is thinned: too-close repeats drop, the rest get quieter down to a floor", () => {
  const pace = makePacer()
  const rule = { gap: 0.03, window: 0.3, falloff: 0.5, floor: 0.3 }
  assert.equal(pace("hit", 0, rule), 1)
  assert.equal(pace("hit", 0.01, rule), 0, "inside the gap")
  assert.equal(pace("other", 0.01, rule), 1, "each sound has its own history")
  let last = 1
  for (let i = 1; i < 20; i++) {
    const scale = pace("hit", i * 0.031, rule)
    assert.ok(scale > 0 && scale <= last, `repeat ${i} got louder`)
    assert.ok(scale >= rule.floor)
    last = scale
  }
  assert.equal(last, rule.floor)
  // After a pause the burst is forgotten.
  assert.equal(pace("hit", 5, rule), 1)
})

test("ducks combine: a deeper one takes over, a shallower one only holds it longer", () => {
  const bomb = mergeDuck(NO_DUCK, 1, 0.5, 0.4)
  assert.deepEqual(bomb, { depth: 0.5, until: 1.4 })
  const hurt = mergeDuck(bomb, 1.1, 0.4, 0.2)
  assert.deepEqual(hurt, { depth: 0.4, until: 1.4 })
  const ping = mergeDuck(hurt, 1.2, 0.8, 0.5)
  assert.equal(ping.depth, 0.4, "a light duck never lifts a deep one")
  assert.ok(Math.abs(ping.until - 1.7) < 1e-12)
  assert.deepEqual(mergeDuck(ping, 3, 0.8, 0.5), { depth: 0.8, until: 3.5 }, "an old duck is over")
})

test("the soft clipper leaves the mix alone below its knee and never passes full scale", () => {
  const curve = softClipCurve(4097, 0.8)
  let previous = -Infinity
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    const y = curve[i]!
    if (Math.abs(x) <= 0.8) assert.ok(Math.abs(y - x) < 1e-6)
    assert.ok(Math.abs(y) < 1)
    assert.ok(y >= previous, "monotonic")
    previous = y
  }
  assert.ok(Math.abs(curve[0]! + curve[curve.length - 1]!) < 1e-6, "symmetric")
})
