// Offline only. Run with Node and a Playwright Chromium installation, or set CHROMIUM_PATH.
import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright-core"
import type { CanvasRendererProxy } from "@rive-app/canvas-advanced"
import { cell } from "../../src/host/sheet-layout.ts"

const runtime = import.meta.resolve("@rive-app/canvas-advanced")
const files = new Map([
  ["/runtime.mjs", new URL(runtime)],
  ["/rive.wasm", new URL("rive.wasm", runtime)],
  ["/timeout.riv", new URL("./timeout.riv", import.meta.url)],
  ["/actors.riv", new URL("./actors.riv", import.meta.url)]
])
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath() })
try {
  const page = await browser.newPage()
  // Supply local files directly. The exporter needs neither a dev server nor a CDN.
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname
    if (path === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html>" })
    const file = files.get(path)
    return file ? route.fulfill({ path: fileURLToPath(file) }) : route.abort()
  })
  await page.goto("http://export.local/")
  const poses = Array.from({ length: 5 }, (_, i) => ({ time: i / 24, boss: cell("boss", i), bug: cell("bug", i) }))
  const url = await page.evaluate(async ({ poses, dial }) => {
    const src = "/runtime.mjs"
    const { default: init } = await import(src) as typeof import("@rive-app/canvas-advanced")
    const rive = await init({ locateFile: () => "/rive.wasm" })
    const atlas = document.createElement("canvas")
    atlas.width = 960
    atlas.height = 640
    const ctx = atlas.getContext("2d")!
    const tile = document.createElement("canvas")
    for (const kind of ["boss", "bug"] as const) {
      const boss = kind === "boss"
      const { size } = poses[0]![kind]
      tile.width = tile.height = size
      const renderer = rive.makeRenderer(tile, false) as CanvasRendererProxy
      const file = await rive.load(new Uint8Array(await (await fetch(boss ? "/timeout.riv" : "/actors.riv")).arrayBuffer()))
      const board = file.artboardByName(boss ? "Timeout" : "MiniFlash")
      const tick = new rive.LinearAnimationInstance(board.animationByName("Tick"), board)
      const glass = boss ? board.node("Hourglass") : null
      function draw(time: number) {
        tick.time = time
        tick.advance(0)
        tick.apply(1)
        board.advance(0)
        renderer.clear()
        renderer.save()
        renderer.transform(size / 160, 0, 0, size / 160, 0, 0)
        board.draw(renderer)
        renderer.restore()
        renderer.flush()
        rive.resolveAnimationFrame()
      }
      if (glass) {
        draw(0)
        // Sample just inside the dial rim. Its centre sits 9 artboard units left of the body.
        const x = dial.x + dial.size / 2
        const y = dial.y + dial.size / 2
        ctx.save()
        ctx.beginPath()
        ctx.arc(x, y, 36, 0, 2 * Math.PI)
        ctx.clip()
        ctx.drawImage(tile, x - 142, y - 160)
        ctx.restore()
        glass.scaleX = glass.scaleY = 0
      }
      for (const pose of poses) {
        draw(pose.time)
        ctx.drawImage(tile, pose[kind].x, pose[kind].y)
      }
      tick.delete()
      board.delete()
      renderer.delete()
      file.unref()
    }
    for (const { x, y, size } of [...poses.flatMap(p => [p.boss, p.bug]), dial]) {
      const data = ctx.getImageData(x, y, size, size).data
      if (!data.some((v, i) => i % 4 === 3 && v > 0)) throw new Error("Empty atlas frame")
    }
    return atlas.toDataURL()
  }, { poses, dial: cell("dial") })
  const png = Buffer.from(url.split(",")[1]!, "base64")
  writeFileSync(new URL("../../src/host/bugs.png", import.meta.url), png)
  console.log("bugs.png", png.length, "bytes")
} finally {
  await browser.close()
}
