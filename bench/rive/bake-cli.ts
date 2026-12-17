// Rebuild the two bitmaps from the original Rive artboards. Run against pnpm dev.
import { writeFileSync } from "node:fs"
import { chromium } from "playwright-core"
import { poses, tiles } from "../../src/host/rive/tiles.ts"

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(), headless: false })
try {
  const page = await browser.newPage()
  const base = process.env.BENCH_URL ?? "http://127.0.0.1:5199/bench/"
  await page.route(base, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }))
  await page.goto(base)
  const data = await page.evaluate(async ({ poses, tiles }) => {
    const src = "../src/host/rive/runtime.ts"
    const { loadRive } = await import(src) as typeof import("../../src/host/rive/runtime.ts")
    const rive = await loadRive(true)
    const load = async (path: string) => rive.load(new Uint8Array(await (await fetch(path)).arrayBuffer()))
    const scene = await load("./rive/glacier.riv")
    const labels = await load("./rive/labels.riv")
    function surface(width: number, height: number) {
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      const renderer = rive.makeRenderer(canvas, false)
      const m = new rive.Mat2D()
      renderer.clear()
      return {
        draw(name: string, x: number, y: number, w: number, h: number, pose = 0) {
          const board = (name.length === 1 ? labels : scene).artboardByName(name)
          if (!board) throw new Error("Missing " + name)
          if (name === "Bug") {
            const tick = new rive.LinearAnimationInstance(board.animationByName("Scuttle"), board)
            tick.time = pose / 24
            tick.advance(0)
            tick.apply(1)
            tick.delete()
          }
          board.advance(0)
          m.xx = w / board.width
          m.yy = h / board.height
          m.tx = x
          m.ty = y
          renderer.save()
          renderer.transform(m)
          board.draw(renderer)
          renderer.restore()
          board.delete()
        },
        finish(type: string) {
          renderer.flush()
          rive.resolveAnimationFrame()
          const result = canvas.toDataURL(type, 0.96)
          renderer.delete()
          m.delete()
          return result
        }
      }
    }
    const floor = surface(2700, 1800)
    floor.draw("Floor", 0, 0, 2700, 1800)
    const background = floor.finish("image/webp")
    const atlas = surface(1024, 1024)
    for (let i = 0; i < poses + tiles.length; i++) {
      const name = i < poses ? "Bug" : tiles[i - poses]!
      atlas.draw(name, i % 8 * 128 + 4, Math.floor(i / 8) * 128 + 4, 120, 120, i)
    }
    const sprites = atlas.finish("image/png")
    scene.unref()
    labels.unref()
    return { background, sprites }
  }, { poses, tiles })
  for (const [name, url] of [["floor.webp", data.background], ["tiles.png", data.sprites]] as const) {
    const bytes = Buffer.from(url.split(",")[1]!, "base64")
    if (bytes.length < 10000) throw new Error("Unexpectedly small image " + name)
    writeFileSync(new URL("./instanced/" + name, import.meta.url), bytes)
    console.log(name, bytes.length)
  }
} finally {
  await browser.close()
}
