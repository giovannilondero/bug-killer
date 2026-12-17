// Run against pnpm dev. Compare the signed Rive script's output to each original glyph.
import { chromium } from "playwright-core"

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(), headless: false })
try {
  const page = await browser.newPage()
  const base = process.env.BENCH_URL ?? "http://127.0.0.1:5199/bench/"
  await page.route(base, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }))
  await page.goto(base)
  const checked = await page.evaluate(async () => {
    const runtime = "../src/host/rive/runtime.ts", tickets = "../src/host/rive/tickets.ts", batch = "../src/host/rive/batch.ts"
    const { loadRive } = await import(runtime) as typeof import("../../src/host/rive/runtime.ts")
    const { loadSwarm } = await import(tickets) as typeof import("../../src/host/rive/tickets.ts")
    const { makeBatch } = await import(batch) as typeof import("../../src/host/rive/batch.ts")
    const keys = Array.from({ length: 3000 }, (_, i) => ({ key: (i % 2 ? "MSVC-" : "GLC-") + (100 + i) }))
    const rive = await loadRive(true)
    const { file, slots } = await loadSwarm(rive, keys)
    if (slots?.size !== keys.length) throw new Error("Missing ticket slots")
    // 20 × 75 tickets per page. A 1.6 scale gives exactly 12 × 14 texels per glyph.
    const canvas = document.createElement("canvas")
    canvas.width = 2400
    canvas.height = 1800
    const renderer = rive.makeRenderer(canvas, false)
    const group = makeBatch(file, renderer, slots)
    const matrix = new rive.Mat2D()
    matrix.xx = matrix.yy = 1.6
    const readback = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d", { willReadFrequently: true })!
    function draw(start: number, packed: boolean) {
      for (let i = 0; i < 1500; i++) {
        const { key } = keys[start + i]!
        const left = i % 20 * 75, y = Math.floor(i / 20) * 15 + 4.5
        if (packed) group.buffer.ticket(slots!.get(key)!, key.length, left + key.length * 3.75, y)
        else for (let j = 0; j < key.length; j++) group.buffer.add(key[j]!, left + j * 7.5 + 3.75, y, 7.5, 8.75)
      }
      renderer.clear()
      renderer.save()
      renderer.transform(matrix)
      group.swarm.draw()
      renderer.restore()
      renderer.flush()
      rive.resolveAnimationFrame()
      readback.clearRect(0, 0, canvas.width, canvas.height)
      readback.drawImage(canvas, 0, 0)
      return readback.getImageData(0, 0, canvas.width, canvas.height).data
    }
    for (const start of [0, 1500]) {
      const expected = draw(start, false), actual = draw(start, true)
      for (let i = 0; i < 1500; i++) {
        let ink = 0
        for (let row = 0; row < 7; row++) {
          const y = Math.floor(i / 20) * 24 + row * 2 + 1
          for (let col = 0; col < 60; col++) {
            const x = i % 20 * 120 + col * 2 + 1
            const index = (y * canvas.width + x) * 4 + 3
            if ((actual[index]! > 127) !== (expected[index]! > 127)) {
              throw new Error("Pixel mismatch at " + keys[start + i]!.key + " (" + col + ", " + row + ")")
            }
            if (actual[index]! > 127) ink++
          }
        }
        if (!ink) throw new Error("Blank ticket " + keys[start + i]!.key)
      }
    }
    matrix.delete()
    group.delete()
    renderer.delete()
    return keys.length
  })
  console.log(checked, "ticket masks matched")
} finally {
  await browser.close()
}
