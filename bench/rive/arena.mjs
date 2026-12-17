// Original, script-free RIVE v7 arena scene. Run with Node to regenerate arena.riv.
// Same primitives and keys as timeout.mjs (rive-runtime/include/rive/generated).
// Artboards are drawn in 0..width/height; the host centres them. Shapes front to back.
import { writeFileSync } from "node:fs"
import { bytes, float, record } from "./fixture.mjs"

// 0xRRGGBB + alpha -> little-endian 0xAARRGGBB
const rgb = (hex, a = 255) => [hex & 255, (hex >> 8) & 255, (hex >> 16) & 255, a]

let id = 0
function artboard(name, w, h) {
  record(1, { 4: name, 7: float(w), 8: float(h) })
  id = 0
}
// radius < 0 draws an ellipse, otherwise a (rounded) rectangle; x/y are the centre.
function shape(x, y, w, h, color, radius = 0, rotation = 0) {
  record(3, { 5: 0, 13: float(x), 14: float(y), 15: float(rotation) })
  const shapeId = ++id
  const path = { 5: shapeId, 20: float(w), 21: float(h) }
  if (radius < 0) record(4, path)
  else record(7, { ...path, 31: float(radius) })
  record(20, { 5: shapeId })
  record(18, { 5: shapeId + 2, 37: color })
  id += 3
}
const disc = (x, y, d, color) => shape(x, y, d, d, color, -1)

record(23, {}) // Backboard

// Floor: terminal arena, faint 60px grid, sparse crosshairs, luminous cyan rim.
artboard("Floor", 1800, 1200)
for (let i = 1; i < 30; i++) for (let j = 1; j < 20; j++) {
  if ((i * 7 + j * 11) % 9 !== 0) continue
  shape(i * 60, j * 60, 14, 2, rgb(0x1d4a63))
  shape(i * 60, j * 60, 2, 14, rgb(0x1d4a63))
}
for (let x = 60; x < 1800; x += 60) shape(x, 600, 1, 1188, rgb(0x0d1726))
for (let y = 60; y < 1200; y += 60) shape(900, y, 1788, 1, rgb(0x0d1726))
shape(900, 600, 1788, 1188, rgb(0x060a12))
shape(900, 600, 1794, 1194, rgb(0x2fe6ff))
shape(900, 600, 1800, 1200, rgb(0x0c4258))

// Player: top-down developer in a blue hoodie, facing right, holding a laptop.
artboard("Player", 64, 64)
shape(55, 32, 3, 14, rgb(0x6ff3ff), 1)
shape(54, 32, 8, 20, rgb(0x1a2230), 2)
disc(49, 22, 7, rgb(0xf0c39a))
disc(49, 42, 7, rgb(0xf0c39a))
shape(38, 32, 9, 15, rgb(0xf0c39a), 4)
disc(31, 32, 20, rgb(0x3b2618))
disc(30, 32, 27, rgb(0x3f7ef0))
disc(30, 32, 30, rgb(0x0a1430))
shape(40, 21, 18, 7, rgb(0x2f66d4), 3.5, 0.25)
shape(40, 43, 18, 7, rgb(0x2f66d4), 3.5, -0.25)
shape(26, 32, 28, 52, rgb(0x2a5bc6), 13)
shape(26, 32, 32, 56, rgb(0x0a1430), 15)

// Drop: bright aqua water drop, tip up.
artboard("Drop", 24, 24)
shape(9.2, 15.5, 2.6, 5, rgb(0xeaffff), 1.3, 0.35)
disc(12, 15, 16, rgb(0x3ef2ff))
shape(12, 9.7, 8.5, 8.5, rgb(0x3ef2ff), 0, Math.PI / 4)
disc(12, 15, 19, rgb(0x0a5f86))
shape(12, 9.4, 11, 11, rgb(0x0a5f86), 0, Math.PI / 4)

// Shot: cyan-white tracer, head on the right.
artboard("Shot", 24, 12)
disc(19, 6, 5, rgb(0xffffff))
shape(12, 6, 15, 2.4, rgb(0xe6feff), 1.2)
shape(13, 6, 21, 5.5, rgb(0x41e8ff), 2.75)
shape(12, 6, 24, 10, rgb(0x41e8ff, 70), 5)

// Heart: red heart with a small highlight.
artboard("Heart", 20, 20)
disc(6.3, 6.6, 3, rgb(0xffc2cc))
disc(6.5, 8, 10, rgb(0xff3b5c))
disc(13.5, 8, 10, rgb(0xff3b5c))
shape(10, 11.3, 9.9, 9.9, rgb(0xff3b5c), 0, Math.PI / 4)
disc(6.5, 8, 12.4, rgb(0x4a0c18))
disc(13.5, 8, 12.4, rgb(0x4a0c18))
shape(10, 11.6, 12, 12, rgb(0x4a0c18), 0, Math.PI / 4)

// Bars: square ends so the host can crop them by width.
artboard("Track", 100, 8)
shape(50, 4, 100, 8, rgb(0x1b2738))
artboard("Health", 100, 8)
shape(50, 1.5, 100, 2, rgb(0xb8faff))
shape(50, 4, 100, 8, rgb(0x35e6ff))
artboard("Pause", 100, 8)
shape(50, 1.5, 100, 2, rgb(0xcfffe6))
shape(50, 4, 100, 8, rgb(0x5dffb0))

// Minimap markers.
artboard("Dot", 8, 8)
disc(4, 4, 8, rgb(0x35e6ff))
artboard("Me", 8, 8)
disc(4, 4, 8, rgb(0xffffff))

// Minimap plate: dark with an outline and cyan corner ticks.
artboard("Map", 154, 102)
for (const [x, y] of [[6, 6], [148, 6], [6, 96], [148, 96]]) {
  shape(x, y, 8, 2, rgb(0x35e6ff))
  shape(x, y, 2, 8, rgb(0x35e6ff))
}
shape(77, 51, 150, 98, rgb(0x070d18, 235), 4)
shape(77, 51, 154, 102, rgb(0x2b6f9a), 5)

// HUD panel: dark plate with a thin blue accent.
artboard("Panel", 360, 68)
shape(8, 34, 3, 44, rgb(0x3aa0ff), 1.5)
shape(180, 34, 356, 64, rgb(0x0a1220, 235), 6)
shape(180, 34, 360, 68, rgb(0x1f3350), 8)

writeFileSync(new URL("./arena.riv", import.meta.url), Buffer.from(bytes))
