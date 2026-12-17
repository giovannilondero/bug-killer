// Original, script-free RIVE v7 fixture. Run with Node to regenerate timeout.riv.
// Only the primitives needed here, keyed as in rive-runtime/include/rive/generated.
// https://github.com/rive-app/rive-runtime/tree/fd92e66463450d45bc924dd215b9b0df0023ad4b/include/rive
import { writeFileSync } from "node:fs"
import { beginFile, bytes, float, record } from "./fixture.mjs"

record(23, {}) // Backboard
record(1, { 4: "Timeout", 7: float(160), 8: float(160) })
let tint = 0xffffff
let id = 0
const tracks = []
function node(parent, name, x, y, rotation, keys) {
  record(2, { 4: name, 5: parent, 13: float(x), 14: float(y), 15: float(rotation) })
  id++
  if (keys) tracks.push([id, keys])
  return id
}
// Front to back. Greyscale so Pixi can apply the ticket's priority colour.
function shape(parent, x, y, w, h, grey, radius = 0, rotation = 0) {
  record(3, { 5: parent, 13: float(x), 14: float(y), 15: float(rotation) })
  const shapeId = ++id
  const path = { 5: shapeId, 20: float(w), 21: float(h) }
  if (radius < 0) record(4, path)
  else record(7, { ...path, 31: float(radius) })
  record(20, { 5: shapeId })
  record(18, { 5: shapeId + 2, 37: [...[0, 8, 16].map(shift => Math.round(((tint >> shift) & 255) * grey / 255)), 255] })
  id += 3
}

function beetle(simple) {
  id = 0
  tracks.length = 0
  const body = node(0, "Core", 80, 80, 0)
  if (simple) {
    shape(body, 35, 0, 7, 19, 255, 3)
    shape(body, 29, 0, 36, 45, 37, 15)
    shape(body, -10, 0, 58, 5, 65, 2)
    shape(body, -10, 0, 75, 66, 255, -1)
  } else {
    const glass = node(body, "Hourglass", -9, 0, 0, [[0, 0], [38, 0], [44, -0.12], [56, 3.22], [60, Math.PI]])
    for (const s of [-1, 1]) {
      shape(glass, 0, s * 12, 24, 3.5, 255, 1.75)
      for (const t of [-1, 1]) shape(glass, t * 5, s * 5.5, 3, 15, 255, 1.5, -s * t * 0.74)
    }
    shape(body, -9, 0, 38, 38, 22, -1)
    shape(body, -9, 0, 41, 41, 247, -1)
    for (const s of [-1, 1]) {
      shape(body, 36, s * 8, 6, 9, 255, 2, s * 0.28)
      shape(body, 34, s * 8, 12, 14, 45, 4)
      for (const x of [-30, -22, -14]) shape(body, x, s * 24, 4, 6, 43, 1, -s * 0.3)
      shape(body, 9, s * 23, 12, 3, 255, 1.5, -s * 0.45)
      shape(body, -10, s * 16, 62, 28, 194, 12)
      shape(body, -10, s * 16, 68, 32, 255, 15)
    }
    shape(body, -9, 0, 78, 70, 38, 25)
    shape(body, 32, 0, 34, 41, 24, 12)
    shape(body, 32, 0, 39, 46, 238, 15)
  }
  for (const s of [-1, 1]) {
    if (!simple) shape(body, 62, s * 27, 8, 8, 255, -1)
    if (!simple) shape(body, 52, s * 19, 31, 4, 192, 2, s * 0.69)
    for (const i of [-1, 0, 1]) {
      const swing = s * (i === 0 ? 0.21 : -0.21)
      const keys = Array.from({ length: 7 }, (_, j) => [j * 10, j % 2 ? swing : -swing])
      const leg = node(body, "Leg", 22 * i - 4, 21 * s, 0, keys)
      if (!simple) shape(leg, i * 10, s * 31, 8, 12, 255, 3, s * 0.4)
      shape(leg, i * 5, s * 13, 6, 31, 164, 3, -i * s * 0.35)
    }
  }
  record(31, { 55: "Tick", 56: 60, 57: 60, 59: 1 })
  for (const [target, keys] of tracks) {
    record(25, { 51: target })
    record(26, { 53: 15 }) // rotation
    for (const [frame, value] of keys) record(30, { 67: frame, 68: 1, 70: float(value) })
  }
}
beetle(false)
writeFileSync(new URL("./timeout.riv", import.meta.url), Buffer.from(bytes))

// Direct rendering has no Pixi sprite tint. Bake the palette into the file.
beginFile()
record(23, {})
for (const [priority, color] of Object.entries({ Lowest: 0x5ab0ff, Low: 0x58e6a0, Medium: 0xffd84a, High: 0xff9440, Highest: 0xff4d6d, Ice: 0x7fdcff, Flash: 0xffffff })) {
  tint = color
  for (const simple of [false, true]) {
    record(1, { 4: (simple ? "Mini" : "") + priority, 7: float(160), 8: float(160) })
    beetle(simple)
  }
}
writeFileSync(new URL("./actors.riv", import.meta.url), Buffer.from(bytes))
