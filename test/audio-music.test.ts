import assert from "node:assert/strict"
import { test } from "node:test"

import { compiled, tempo } from "../src/host/music.ts"

const STEPS_PER_BAR = 16

test("every track compiles into whole bars", () => {
  for (const track of ["menu", "sprint", "boss"] as const) {
    assert.ok(compiled[track].length > 0)
    assert.equal(compiled[track].length % STEPS_PER_BAR, 0, track)
  }
})

test("the boss is more than a faster sprint: a longer form, crashes, tom fills and a heavier voicing", () => {
  const boss = compiled.boss
  assert.ok(tempo("boss") > tempo("sprint"))
  assert.equal(boss.length, 8 * STEPS_PER_BAR, "two four-bar phrases")
  // A crash opens each phrase.
  assert.equal(boss[0]!.drum, "c")
  assert.equal(boss[4 * STEPS_PER_BAR]!.drum, "c")
  // The last bar of each phrase fills on the toms.
  for (const bar of [3, 7]) {
    const drums = boss.slice(bar * STEPS_PER_BAR, (bar + 1) * STEPS_PER_BAR).map((step) => step.drum)
    assert.ok(drums.includes("t"), `bar ${bar} has a fill`)
  }
  for (const bar of [1, 2, 5, 6]) {
    const drums = boss.slice(bar * STEPS_PER_BAR, (bar + 1) * STEPS_PER_BAR).map((step) => step.drum)
    assert.ok(!drums.includes("t") && !drums.includes("c"), `bar ${bar} keeps the groove`)
  }
  // The other tracks keep their old kits.
  for (const track of ["menu", "sprint"] as const) {
    assert.ok(compiled[track].every((step) => step.drum !== "t" && step.drum !== "c"), track)
  }
})

test("the boss's second phrase ends on the dominant, leading back to D minor", () => {
  const boss = compiled.boss
  const lastBar = boss.slice(7 * STEPS_PER_BAR)
  const notes = lastBar.flatMap((step) => (step.lead ? [step.lead.note % 12] : []))
  // A, C#, E, A, G, F, E: A7(b9) in D harmonic minor.
  assert.deepEqual(notes, [9, 1, 4, 9, 7, 5, 4])
})
