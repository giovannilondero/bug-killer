import assert from "node:assert/strict"
import { base, errors, launch, watch } from "./browser.ts"

const browser = await launch()
try {
  const page = watch(await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 2 }), "recovery")
  await page.goto(base + "?tutti&fixedDpr")
  await page.locator("[data-play]").click()
  await page.waitForSelector(".intro")
  await page.waitForTimeout(600)
  await page.locator(".intro").click()
  await page.waitForFunction(() => (Reflect.get(window, "__glacierStats")?.calls ?? 0) > 0)
  for (const [width, height] of [[1280, 720], [844, 390], [1365, 768]] as const) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(({ w, h }) => {
      const canvases = document.querySelectorAll<HTMLCanvasElement>("canvas[data-world],#game")
      return canvases.length === 2 && [...canvases].every(c => c.width === w * 2 && c.height === h * 2)
    }, { w: width, h: height })
  }
  const time = await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>("canvas[data-world]")!.getContext("webgl2")!
    gl.getExtension("WEBGL_lose_context")!.loseContext()
    return Reflect.get(window, "__bugKiller").view().run.time as number
  })
  await page.waitForSelector('#game[data-renderer="canvas"]')
  await page.waitForFunction(t => Reflect.get(window, "__bugKiller").view().run.time > t + .5, time)
  assert.equal(await page.locator("canvas[data-world]").count(), 0)
  assert.deepEqual(errors, [])
  console.log("Both layers resized at DPR 2 and the same game continued after WebGL loss.")
} finally {
  await browser.close()
}
