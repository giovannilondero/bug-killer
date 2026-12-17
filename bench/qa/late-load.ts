// A download that finishes after Play must not swap the renderer during combat.
import assert from "node:assert/strict"
import { base, check, launch, watch } from "./browser.ts"

const browser = await launch()
try {
  const page = watch(await browser.newPage(), "late-load")
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(/\/(?:glacier\.ts|glacier-[\w-]+\.js)(?:\?.*)?$/, async route => {
    await gate
    await route.continue()
  })
  await page.goto(base, { waitUntil: "domcontentloaded" })
  await page.locator("[data-play]").click()
  await page.waitForSelector(".intro")
  await page.waitForTimeout(600)
  await page.locator(".intro").click()
  await page.waitForSelector('body[data-mode="playing"]')
  release()
  await page.waitForSelector('#game[data-renderer="canvas"]')
  assert.equal(await page.locator("canvas[data-world]").count(), 0)
  await page.keyboard.press("Escape")
  await page.locator('[data-act="menu"]').click()
  await page.waitForSelector('#game[data-renderer="three"]')
  await check(page, "returned to menu")
  console.log("The delayed world was attached between runs")
} finally {
  await browser.close()
}
