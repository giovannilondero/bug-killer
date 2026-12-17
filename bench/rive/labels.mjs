// Original, script-free RIVE v7 label sheet. Run with Node to regenerate labels.riv.
// One static artboard per label, named with the label's literal text. Our own 5x7 pixel
// face: each glyph is 5 wide + 1 px spacing, so an artboard is 6 * length by 7, origin
// top left, 1 unit per pixel. Each artboard is one Shape holding merged pixel rectangles
// (horizontal runs, stacked rows with the same run merged) under one solid Fill.
// Keys as in rive-runtime/include/rive/generated (see timeout.mjs).
import { writeFileSync } from "node:fs"
import { bytes, float, record } from "./fixture.mjs"

const LIGHT = 0xe4f2ff
const ICE = 0x8fd8ff
const MINT = 0x7cf0c0

const labels = [
  ["GLC-37", ICE], ["GLACIER"], ["TIMEOUT", MINT], ["FLUSSO", ICE], ["VITA"], ["PUNTI"],
  ["START", ICE], ["BOOT"], ["INVIO O CLIC"], ["WASD / MOUSE / SPAZIO"], ["TRASCINA PER MUOVERTI"], ["SPRINT 1"], ["BOSS"], ["FINE"], ["PAUSA"], ["RIPROVA"],
  ["RISOLTO"], ["KO"], ["DASH"], ["BUG"], ["HP"], ...[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.s%/-"].map((c) => [c])
]

// prettier-ignore
const glyphs = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  V: ["#...#", "#...#", "#...#", "#...#", ".#.#.", ".#.#.", "..#.."],
  0: [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  1: ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  3: ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  6: [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  7: ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  9: [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  ".": [".....", ".....", ".....", ".....", ".....", ".....", "..#.."],
  s: [".....", ".....", ".####", "#....", ".###.", "....#", "####."],
  "%": ["##..#", "##..#", "...#.", "..#..", ".#...", "#..##", "#..##"],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  "-": [".....", ".....", ".....", ".###.", ".....", ".....", "....."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."]
}

// Rectangles [x, y, w, h] covering the label's pixels.
function rects(text) {
  const rows = Array.from({ length: 7 }, (_, y) => [...text].map((c) => {
    if (!glyphs[c]) throw new Error(`No glyph for ${JSON.stringify(c)}`)
    return glyphs[c][y] + "."
  }).join(""))
  const out = []
  let open = new Map() // "x,w" -> rect still growing downwards
  rows.forEach((row, y) => {
    const next = new Map()
    for (const m of row.matchAll(/#+/g)) {
      const k = `${m.index},${m[0].length}`
      const r = open.get(k) ?? (out.push([m.index, y, m[0].length, 0]), out.at(-1))
      r[3]++
      next.set(k, r)
    }
    open = next
  })
  return out
}

const argb = (rgb) => { const b = Buffer.alloc(4); b.writeUInt32LE((0xff000000 | rgb) >>> 0); return [...b] }

record(23, {}) // Backboard
let total = 0
for (const [text, color = LIGHT] of labels) {
  record(1, { 4: text, 7: float(6 * text.length), 8: float(7) }) // Artboard, id 0, origin 0,0
  record(3, { 5: 0 }) // Shape, id 1
  const rs = rects(text)
  for (const [x, y, w, h] of rs) record(7, { 5: 1, 13: float(x + w / 2), 14: float(y + h / 2), 20: float(w), 21: float(h) })
  const fill = 2 + rs.length
  record(20, { 5: 1 }) // Fill
  record(18, { 5: fill, 37: argb(color) }) // SolidColor
  total += rs.length
}
writeFileSync(new URL("./labels.riv", import.meta.url), Buffer.from(bytes))
console.log(`${labels.length} artboards, ${total} rectangles, ${bytes.length} bytes`)
