import assert from "node:assert/strict"
import { test } from "node:test"

import { rejoinWait } from "../src/host/net.ts"

test("the waits between tries to rejoin double from half a second, up to four", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 50].map((tries) => rejoinWait(tries, 0)), [500, 1000, 2000, 4000, 4000, 4000])
})

test("the tries stop after about the minute the server keeps an empty run", () => {
  let elapsed = 0
  let tries = 0
  for (let wait = rejoinWait(0, 0); wait !== null; wait = rejoinWait(tries, elapsed)) {
    elapsed += wait
    tries += 1
    assert.ok(tries < 100, "it never gives up")
  }
  assert.ok(elapsed > 55000 && elapsed <= 60000, `stopped after ${elapsed} ms`)
  // Tries that take long to fail count too.
  assert.equal(rejoinWait(1, 59500), null)
})
