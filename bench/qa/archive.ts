// The archive shares the game renderer. Exercise reduced motion and return to play.
import assert from "node:assert/strict"
import { levels } from "../../src/content/levels.ts"
import { check, expected, gameUrl, launch, watch } from "./browser.ts"

const browser = await launch()
try {
  const page = watch(await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), "archive")
  const graphics: string[] = []
  page.on("request", r => {
    if (/\/(?:three[._-]|glacier[-.][^/]*\.js|glacier\.ts|three\/)/.test(new URL(r.url()).pathname)) graphics.push(r.url())
  })
  const toggle = page.locator("[data-archive]")
  const dialog = page.locator("dialog.archive")
  const stage = dialog.locator("[data-archive-stage]")
  const preview = async (variant = "baku") => {
    if (expected === "canvas") {
      await dialog.locator(".fallback .portrait").waitFor()
      return
    }
    await page.waitForFunction(() => {
      const c = document.querySelector<HTMLCanvasElement>(".archive-canvas")
      if (!c || c.width !== c.clientWidth) return false
      const pixels = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data
      let visible = 0
      for (let i = 3; i < pixels.length; i += 64) if (pixels[i]! > 100) visible++
      return visible > c.width * c.height / 500
    })
    assert.equal(await page.locator("canvas[data-world]").count(), 1)
    assert.equal(await dialog.locator(".archive-canvas").getAttribute("data-model"), variant)
  }

  await page.goto(gameUrl("lang=it"))
  await toggle.click()
  await check(page, "initial load")
  assert.equal(await dialog.locator(".archive-shot").innerText(), "Cristalli di ghiaccio")
  await preview()
  await page.keyboard.press("ArrowRight")
  assert.equal(await dialog.locator("#archive-name").textContent(), "???")
  assert.match(await dialog.locator(".archive-summary").innerText(), /Sprint 2/i)
  assert.equal(await dialog.locator(".archive-shot canvas").count(), 0)
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })
  assert.equal(await toggle.evaluate(b => b === document.activeElement), true)

  await page.goto(gameUrl("tutti&lang=en"))
  await check(page)
  await toggle.click()
  for (const [i, level] of levels.entries()) {
    if (i) await page.keyboard.press("ArrowRight")
    assert.equal(await dialog.locator(".archive-key").innerText(), level.boss.key)
    const icons = await dialog.locator(".archive-shot canvas").evaluate((el: HTMLCanvasElement) => {
      const ctx = el.getContext("2d")!
      let drawn = 0
      for (let x = 0; x < el.width; x += el.height) {
        if (ctx.getImageData(x, 0, el.height, el.height).data.some(value => value > 0)) drawn++
      }
      return drawn
    })
    assert.equal(icons, level.boss.pattern === "mergeConflict" ? 3 : level.boss.pattern === "raceCondition" ? 2 : 1)
    await preview()
    await page.keyboard.press("Shift+ArrowLeft")
    assert.notEqual(await dialog.locator("[data-yaw]").textContent(), "+0.00")
    await page.keyboard.press("Shift+Home")
    assert.equal(await dialog.locator("[data-yaw]").textContent(), "+0.00")
  }
  await page.setViewportSize({ width: 844, height: 390 })
  await stage.waitFor()
  await dialog.locator('[data-archive-go="0"]').click()
  await preview()
  await dialog.locator("[data-archive-close]").click()
  await page.locator("[data-play]").click()
  await page.waitForSelector(".intro")
  await page.waitForTimeout(600)
  await page.locator(".intro").click()
  await page.waitForSelector('body[data-mode="playing"]')
  if (expected === "three") await page.locator("canvas[data-world]").waitFor({ state: "visible" })
  else assert.deepEqual(graphics, [], "Canvas requested the 3D bundle")
  await check(page, "leaving archive")
  if (expected === "three") {
    const models: string[] = []
    await page.route(/\.glb$/, async route => {
      models.push(route.request().url())
      await route.fulfill({ contentType: "model/gltf-binary", body: "corrupt" })
    })
    await page.goto(gameUrl("bosses=classic"))
    await toggle.click()
    await preview("classic")
    assert.equal(models.length, 0)
    await page.goto(gameUrl())
    await toggle.click()
    await preview("classic")
    assert.equal(models.length, 1)
    await check(page, "invalid GLB falls back to original 3D model")
  }
  console.log(expected, "archive passed for all eight bosses, keyboard, reduced motion and return to play")
} finally {
  await browser.close()
}
