import assert from "node:assert/strict"
import { test } from "node:test"
import { backlog } from "../src/content/backlog.ts"
import { armorTile, reviewTile } from "../src/host/rive/markers.ts"
import { SpriteCommands } from "../src/host/rive/commands.ts"
import { ticketLayout } from "../src/host/rive/tickets.ts"
import { poses, tileId, tiles } from "../src/host/rive/tiles.ts"

test("the sprite atlas fits the 8 by 8 texture with a tile for every ticket character", () => {
  assert.equal(armorTile, 62)
  assert.equal(reviewTile, 63)
  assert.ok(poses + tiles.length <= armorTile)
  assert.equal(tiles.length, tileId.size)
  for (const c of "GLC-37") assert.ok(tileId.has(c))
})

test("the entire campaign backlog fits the ticket atlas without truncation", () => {
  const { slots } = ticketLayout(backlog)
  for (const { key } of backlog) {
    assert.ok(slots.has(key), key)
    for (const char of key) assert.ok(tileId.has(char), key)
  }
})

test("sprite commands preserve the coordinates and orientation expected by sprites.luau", () => {
  const commands = new SpriteCommands()
  commands.add("Shot", -12.25, 1199.75, 24, 12, -Math.PI / 2)
  const data = commands.take()
  const digit = (i: number) => data.charCodeAt(i) - 32
  const pair = (i: number) => digit(i) * 96 + digit(i + 1)
  assert.equal(data.length, 10)
  assert.equal(pair(0) / 4 - 128, -12.25)
  assert.equal(pair(2) / 4 - 128, 1199.75)
  assert.equal(pair(4) / 32, 24)
  assert.equal(pair(6) / 32, 12)
  assert.equal(digit(8), 72)
  assert.equal(digit(9), tileId.get("Shot"))
})

test("a large swarm survives UTF-8 transfer and the next layer starts empty", () => {
  const commands = new SpriteCommands()
  for (let i = 0; i < 35000; i++) commands.add(i % poses, i % 1800, i % 1200, 60, 60)
  assert.equal(commands.count, 35000)
  const data = commands.take()
  assert.equal(Buffer.byteLength(data), 350000)
  assert.equal(data.charCodeAt(349999) - 32, 34999 % poses)
  assert.equal(commands.count, 0)
  assert.equal(commands.take(), "")
  assert.throws(() => commands.add("missing", 0, 0, 1, 1))
  assert.equal(commands.count, 0)
})

test("ticket slots are unique and the 3,000-ticket stress scene fits in one image", () => {
  const keys = Array.from({ length: 3000 }, (_, i) => ({ key: "MSVC-" + (100 + i) }))
  const { slots, columns, width, height } = ticketLayout([...keys, { key: "MSVC-100" }])
  assert.equal(slots.size, 3000)
  assert.equal(slots.get("MSVC-100"), 0)
  assert.equal(slots.get("MSVC-3099"), 2999)
  assert.equal(width, 2048)
  assert.equal(height, 4032)
  for (const [key, slot] of slots) {
    assert.ok(slot % columns * 128 + 4 + key.length * 12 < width)
    assert.ok(1025 + Math.floor(slot / columns) * 16 + 14 < height)
  }
})

test("oversized and late tickets stay on the per-character path", () => {
  const keys = Array.from({ length: 6200 }, (_, i) => ({ key: "KEY-" + i }))
  const { slots, width, height } = ticketLayout([{ key: "ABCDEFG-123" }, ...keys])
  assert.equal(width, 4096)
  assert.equal(height, 4096)
  assert.equal(slots.size, 6144)
  assert.equal(slots.has("ABCDEFG-123"), false)
  assert.equal(slots.has("KEY-6144"), false)
  assert.equal(slots.has("GLC-37"), false)
})

test("a whole ticket occupies one record with the same centre as the glyph run", () => {
  const commands = new SpriteCommands()
  commands.ticket(2999, 9, 450.25, 117.5)
  commands.add("A", 450.25, 117.5, 7.5, 8.75)
  const data = commands.take()
  assert.equal(data.length, 20)
  assert.equal(data.slice(0, 4), data.slice(10, 14))
  assert.equal((data.charCodeAt(4) - 32) * 96 + data.charCodeAt(5) - 32, 2999)
  assert.equal(data.charCodeAt(7) - 32, 9)
  assert.equal(data.charCodeAt(9), 96)
  assert.equal(data.charCodeAt(19) - 32, tileId.get("A"))
})
