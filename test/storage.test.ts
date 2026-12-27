import assert from "node:assert/strict"
import { test } from "node:test"

import { makeStore } from "../src/host/storage.ts"

/** A browser's storage that can be blocked, unreadable or full, and get better. */
const browser = () => {
  const items = new Map<string, string>()
  const state = { blocked: false, unreadable: false, full: false }
  const open = () => {
    if (state.blocked) throw new DOMException("denied", "SecurityError")
    return {
      getItem: (key: string) => {
        if (state.unreadable) throw new Error("unreadable")
        return items.get(key) ?? null
      },
      setItem: (key: string, value: string) => {
        if (state.full) throw new DOMException("full", "QuotaExceededError")
        items.set(key, value)
      }
    }
  }
  return { items, state, store: makeStore(open) }
}

test("what is written is stored, and read back from there", () => {
  const { items, store } = browser()
  assert.equal(store.read("lang"), null)
  store.write("lang", "it")
  assert.equal(items.get("lang"), "it")
  assert.equal(store.read("lang"), "it")
  items.set("lang", "en")
  assert.equal(store.read("lang"), "en", "another tab's choice is seen")
  assert.equal(store.savingFails(), false)
})

test("storage that throws when merely touched reads as empty and keeps choices for the session", () => {
  const { items, state, store } = browser()
  state.blocked = true
  assert.equal(store.read("lang"), null)
  assert.equal(store.savingFails(), false, "nothing was lost yet")
  store.write("lang", "it")
  assert.equal(store.read("lang"), "it")
  assert.equal(store.savingFails(), true)
  assert.equal(items.size, 0)
})

test("a browser without storage at all is like a blocked one", () => {
  const store = makeStore(() => null)
  assert.equal(store.read("lang"), null)
  store.write("lang", "it")
  assert.equal(store.read("lang"), "it")
  assert.equal(store.savingFails(), true)
})

test("storage that cannot be read reads as nothing stored", () => {
  const { items, state, store } = browser()
  items.set("lang", "it")
  state.unreadable = true
  assert.equal(store.read("lang"), null)
  assert.equal(store.readStored("lang"), null)
})

test("with storage full the new value is read back, and what is stored can still be told apart", () => {
  const { items, state, store } = browser()
  store.write("progress", "one")
  state.full = true
  store.write("progress", "two")
  assert.equal(store.read("progress"), "two")
  assert.equal(store.savingFails(), true)
  // Another tab wrote meanwhile: this one can still find it.
  items.set("progress", "three")
  assert.equal(store.read("progress"), "two")
  assert.equal(store.readStored("progress"), "three")
})

test("once a key can be written again, storage takes over from memory", () => {
  const { items, state, store } = browser()
  state.full = true
  store.write("lang", "it")
  store.write("arena", "small")
  state.full = false
  store.write("lang", "en")
  assert.equal(store.savingFails(), false)
  assert.equal(items.get("lang"), "en")
  items.set("lang", "it")
  assert.equal(store.read("lang"), "it", "the value held in memory is gone")
  assert.equal(store.read("arena"), "small", "a key not written since is still remembered")
})
