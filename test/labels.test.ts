import assert from "node:assert/strict"
import { test } from "node:test"

import { barFraction, codePointAt, hexRgb, LABEL_COLORS, labelColor, labelText } from "../src/host/three/labels.ts"

const bug = (over: Partial<{ key: string; reopened: boolean; resurrectedBy: "acme" | null }> = {}) =>
  ({ key: "BUG-7", reopened: false, resurrectedBy: null, ...over }) as Parameters<typeof labelColor>[0]

test("label text and colour follow the 2D renderer's rules", () => {
  assert.equal(labelText(bug()), "BUG-7")
  assert.equal(labelText(bug({ reopened: true })), "BUG-7 ↺")
  assert.equal(labelText(bug({ resurrectedBy: "acme" })), "🧟 BUG-7")
  assert.equal(labelColor(bug(), null), LABEL_COLORS.plain)
  assert.equal(labelColor(bug({ reopened: true }), null), LABEL_COLORS.reopened)
  assert.equal(labelColor(bug({ resurrectedBy: "acme" }), null), LABEL_COLORS.zombie)
  assert.equal(labelColor(bug({ resurrectedBy: "acme" }), "BUG-7"), LABEL_COLORS.target)
})

test("damage bars only for hurt bugs, clamped", () => {
  assert.equal(barFraction(3, 3), -1)
  assert.equal(barFraction(1, 4), 0.25)
  assert.equal(barFraction(-2, 4), 0)
})

test("code points join surrogate pairs", () => {
  const s = "🧟A"
  assert.equal(codePointAt(s, 0), 0x1f9df)
  assert.equal(codePointAt(s, 2), 65)
  assert.deepEqual(hexRgb("#ff0000"), [1, 0, 0])
})
