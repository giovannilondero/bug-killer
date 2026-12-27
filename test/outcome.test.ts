import assert from "node:assert/strict"
import { test } from "node:test"

import { makeOutcome } from "../src/host/outcome.ts"
import type { Phase } from "../src/sim/schema.ts"

const tick = (phase: Phase, score: number) => ({ run: { phase, score } })

const watched = () => {
  const decided: Array<number> = []
  const outcome = makeOutcome((view: ReturnType<typeof tick>) => decided.push(view.run.score))
  return { outcome, decided }
}

test("a run ends once, on the first tick it is over, whatever is scored afterwards", () => {
  const { outcome, decided } = watched()
  outcome.see(tick("waves", 60))
  outcome.see(tick("boss", 80))
  assert.equal(outcome.ended(), null)
  assert.deepEqual(decided, [])
  const end = tick("dead", 100)
  outcome.see(end)
  outcome.see(tick("dead", 150))
  assert.equal(outcome.ended()?.view, end)
  assert.equal(outcome.ended()?.decided, 1)
  assert.deepEqual(decided, [100])
})

test("a cleared run ends the same way", () => {
  const { outcome, decided } = watched()
  for (const view of [tick("boss", 900), tick("cleared", 1200), tick("cleared", 1300)]) outcome.see(view)
  assert.deepEqual(decided, [1200])
})

test("the next run starts with nothing decided, and ends its own way", () => {
  const { outcome, decided } = watched()
  outcome.see(tick("dead", 100))
  outcome.reset()
  assert.equal(outcome.ended(), null)
  outcome.see(tick("waves", 0))
  assert.equal(outcome.ended(), null)
  outcome.see(tick("cleared", 40))
  outcome.see(tick("cleared", 70))
  assert.equal(outcome.ended()?.view.run.score, 40)
  assert.deepEqual(decided, [100, 40])
})
