import assert from "node:assert/strict"
import { test } from "node:test"

import { projectileFor, projectiles, TILE, COLUMNS } from "../src/host/projectiles.ts"
import { panelOpacity } from "../src/host/hud-visibility.ts"
import { levels } from "../src/content/levels.ts"
import { chooseLabels, createHeadings, HOSTILE_RADIUS, isDebugText, LABEL_GAP, makeHostileOverlay, MAX_LABELS } from "../src/host/hostile.ts"
import { HOSTILE_SHOT } from "../src/sim/constants.ts"
import type { View } from "../src/sim/simulation.ts"

type Hostile = View["hostile"][number]
const hostile = (id: number, x: number, y: number, text: string): Hostile => ({ id, position: { x, y }, text })

test("every boss's shot is told apart: only emoji go untagged", () => {
  assert.equal(HOSTILE_RADIUS, HOSTILE_SHOT.radius)
  const texts = levels.map(l => l.boss.shotText)
  assert.equal(texts.length, 8)
  assert.deepEqual(texts.filter(t => !isDebugText(t)), ["💧"])
  for (const t of ["SIGABRT", "401", "f()", "<<<<<<<", ">>>>>>>", "409", "412"]) assert.ok(isDebugText(t), t)
})

test("every campaign boss and split phase has its own projectile, independent of arena", () => {
  const designs = levels.map(l => projectileFor(l.boss.shotText))
  assert.deepEqual(designs.map(p => p.shape), ["ice", "crash", "lock", "void", "merge", "main", "loop", "stack"])
  assert.deepEqual(["<<<<<<<", ">>>>>>>", "409", "412"].map(t => projectileFor(t).shape), ["ours", "theirs", "main", "worker"])
  assert.equal(new Set(projectiles.map(p => p.text)).size, projectiles.length)
  assert.equal(projectileFor("unknown").shape, "orb")
  assert.equal(projectileFor("💧").aim, true)
  assert.equal(projectileFor("<<<<<<<").aim, false)
})

test("a heading falls until the shot moves, then snaps to it and is smoothed", () => {
  const h = createHeadings()
  h.begin()
  const first = h.track(1, 0, 0)
  assert.deepEqual([first.dx, first.dy], [0, 1])
  h.end()
  h.begin()
  const second = h.track(1, 10, 0)
  assert.deepEqual([second.dx, second.dy], [1, 0])
  h.end()
  h.begin()
  const third = h.track(1, 10, 10)
  assert.ok(third.dx > 0 && third.dy > 0)
  assert.ok(Math.abs(Math.hypot(third.dx, third.dy) - 1) < 1e-9)
  h.end()
  // A teleport (respawned id) does not swing the heading.
  h.begin()
  const jumped = h.track(1, 900, 900)
  assert.deepEqual([jumped.dx, jumped.dy], [third.dx, third.dy])
  h.end()
})

test("shots that leave are forgotten", () => {
  const h = createHeadings()
  h.begin(); h.track(1, 0, 0); h.track(2, 0, 0); h.end()
  assert.equal(h.size, 2)
  h.begin(); h.track(2, 1, 0); h.end()
  assert.equal(h.size, 1)
})

test("a dense volley gets a few well spaced tags that stay on the same shots", () => {
  const ring = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => hostile(from + i, Math.cos(i / n * Math.PI * 2) * 300, Math.sin(i / n * Math.PI * 2) * 300, "SIGABRT"))
  const out = new Int32Array(MAX_LABELS)
  const volley = ring(64)
  const n = chooseLabels(volley, out)
  assert.ok(n > 0 && n <= MAX_LABELS)
  const chosen = Array.from(out.subarray(0, n), i => volley[i]!)
  for (const a of chosen) for (const b of chosen) {
    if (a !== b) assert.ok(Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) >= LABEL_GAP)
  }
  // The same volley a frame on (a few shots gone) keeps the same tagged ids.
  const later = volley.filter(s => s.id % 7 !== 3)
  const m = chooseLabels(later, out)
  const ids = new Set(Array.from(out.subarray(0, m), i => later[i]!.id))
  assert.ok(chosen.filter(s => s.id % 7 !== 3).every(s => ids.has(s.id)))
  // Sparse shots are all tagged; drops never are.
  assert.equal(chooseLabels([hostile(1, 0, 0, "401"), hostile(2, 200, 0, "401")], out), 2)
  assert.equal(chooseLabels([hostile(1, 0, 0, "💧"), hostile(2, 200, 0, "💧")], out), 0)
})

/** A context that only counts what it is asked to draw. */
const recorder = () => {
  const calls: Record<string, number> = {}
  const texts: string[] = []
  const tiles: number[] = []
  const gradient = { addColorStop: () => undefined }
  const count = (name: string) => () => { calls[name] = (calls[name] ?? 0) + 1 }
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get(target, key) {
      if (key in target) return target[key]
      if (key === "createRadialGradient" || key === "createLinearGradient") return () => gradient
      if (key === "drawImage") return (_image: unknown, x: number, y: number) => tiles.push((y * COLUMNS + x) / TILE)
      if (key === "fillText") return (text: string) => { texts.push(text); calls.fillText = (calls.fillText ?? 0) + 1 }
      return count(String(key))
    },
    set(target, key, value) {
      target[key] = value
      return true
    }
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, texts, tiles }
}

test("Canvas paints a body for every boss shot, emoji included, and tags only debug names", () => {
  const overlay = makeHostileOverlay(() => ({} as HTMLCanvasElement))
  const { ctx, calls, texts, tiles } = recorder()
  overlay(ctx, [hostile(1, 0, 0, "💧"), hostile(2, 300, 0, "SIGABRT")], false, 1)
  assert.deepEqual(tiles.map(i => projectiles[i]?.shape), ["ice", "crash"])
  assert.equal(calls.transform ?? 0, 0)
  overlay(ctx, [hostile(1, 0, 10, "💧")], false, 1)
  assert.equal(calls.transform, 1)
  assert.deepEqual(texts, ["SIGABRT"])
  assert.equal((ctx as unknown as { font: string }).font.includes("9.50px"), true)
})

test("with Three.js only the tags are painted, sized for the screen", () => {
  const overlay = makeHostileOverlay()
  const { ctx, calls, texts, tiles } = recorder()
  overlay(ctx, [hostile(1, 0, 0, "💧"), hostile(2, 300, 0, "f()")], true, 0.5)
  assert.equal(calls.arc ?? 0, 0)
  assert.deepEqual(tiles, [])
  assert.deepEqual(texts, ["f()"])
  assert.equal((ctx as unknown as { font: string }).font.includes("19.00px"), true)
  overlay(ctx, [], true, 0.5)
  assert.deepEqual(texts, ["f()"])
})

test("a shot only fades the panel it crosses at the current camera scale", () => {
  const camera = { x: 200, y: 180, scale: 0.5 }
  const opacity = (px: number) => panelOpacity({
    players: [], bosses: [], bugs: [], hostile: [hostile(1, camera.x + px * 2, 220, "401")]
  }, camera, 100, 10, 100, 40)
  assert.equal(opacity(150), 0.2)
  assert.equal(opacity(204), 0.2)
  assert.ok(opacity(215) > 0.2 && opacity(215) < 1)
  assert.equal(opacity(236), 1)
})
