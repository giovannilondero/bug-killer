import assert from "node:assert/strict"
import { test } from "node:test"
import { charge, splitHealth } from "../src/host/boss-cues.ts"

const base = { phase: 1, side: null, course: 0 } as const

test("the dispenser warns on restart, never when the stream stops", () => {
  assert.equal(charge({ ...base, pattern: "dispenser", volley: 2, timer: 0 }), 0)
  assert.equal(charge({ ...base, pattern: "dispenser", volley: 3, timer: 0 }), 1)
  assert.equal(charge({ ...base, pattern: "crash", volley: 3, timer: 1 }), 0)
  assert.equal(charge({ ...base, pattern: "crash", volley: 3, timer: 0.21 }), 0.5)
})

test("each half keeps its own spot even when one dies and reboots", () => {
  const whole = { thread: null, side: null, hp: 1, maxHp: 2, color: "#fff", shield: 0 }
  const main = { ...whole, thread: "main" as const }
  const worker = { ...whole, thread: "worker" as const }
  const theirs = { ...whole, side: "theirs" as const }
  assert.equal(splitHealth([whole]), null)
  assert.deepEqual(splitHealth([main, worker]), [main, worker])
  assert.deepEqual(splitHealth([worker]), [undefined, worker])
  assert.deepEqual(splitHealth([worker, main]), [main, worker])
  assert.deepEqual(splitHealth([theirs]), [undefined, theirs])
})

test("rapid attacks still leave a quiet gap before each heavy volley", () => {
  const boss = { ...base, timer: 0.12, volley: 2 }
  for (const pattern of ["undefined", "stackOverflow", "raceCondition", "mergeConflict"] as const) {
    assert.ok(charge({ ...boss, pattern }) > 0)
    assert.equal(charge({ ...boss, pattern, volley: 1 }), 0)
  }
  assert.equal(charge({ ...boss, pattern: "twoFactor" }), 0)
  assert.ok(charge({ ...boss, pattern: "twoFactor", phase: 2 }) > 0)
  assert.equal(charge({ ...boss, pattern: "raceCondition", timer: 0.4 }), 0)
  assert.ok(charge({ ...boss, pattern: "mergeConflict", side: "theirs", volley: 1 }) > 0)
  assert.equal(charge({ ...boss, pattern: "infiniteLoop" }), 0)
  assert.ok(charge({ ...boss, pattern: "infiniteLoop", timer: 1, course: Math.PI * 2 - 0.05 }) > 0)
})
