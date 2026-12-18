// Settings, keyboard isolation and touch controls in the actual game. See browser.ts for env.
import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { check, gameUrl, launch, playing, watch } from "./browser.ts"

const browser = await launch()
const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })
try {
  for (const mobile of [false, true]) {
    const name = mobile ? "touch" : "desktop"
    const page = watch(await browser.newPage({
      viewport: mobile ? { width: 844, height: 390 } : { width: 1280, height: 720 },
      hasTouch: mobile, isMobile: mobile, reducedMotion: "no-preference"
    }), name)
    const snap = async (label: string) => {
      if (out) await page.screenshot({ path: `${out}/${name}-${label}.png` })
    }
    const click = (selector: string) => mobile ? page.locator(selector).tap() : page.locator(selector).click()
    await page.goto(gameUrl("tutti&lang=it"))
    await click("[data-settings]")
    await page.locator("#music").press("Home")
    await page.locator("#effects").press("End")
    await page.locator("#effects").press("ArrowLeft")
    for (const field of ["reduce", "hideHints", "hideTickets", "sound"]) await click(`[name=${field}]`)
    await snap("settings")
    await page.reload()
    await click("[data-settings]")
    assert.equal(await page.locator("#music").inputValue(), "0")
    assert.equal(await page.locator("#effects").inputValue(), "99")
    assert.equal(await page.locator("html.calm").count(), 1)
    assert.equal(await page.locator("[name=sound]").isChecked(), false)
    assert.equal(await page.locator("[name=hideTickets]").isChecked(), true)
    await click("[name=sound]")
    await click(".settings button")
    const play = page.locator("[data-play]")
    if (mobile) {
      const box = (await play.boundingBox())!
      for (let i = 0; i < 2; i++) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    } else await play.dblclick({ delay: 30 })
    await page.waitForSelector(".briefing")
    await page.waitForTimeout(600)
    await snap("intro")
    await page.keyboard.press("Escape")
    await click("[data-play]")
    await page.keyboard.press("Enter")
    await playing(page, "glacier")
    if (mobile) assert.equal(await page.locator(".touch-btn.breakpoint").isVisible(), false)
    await page.keyboard.press("Escape")
    await snap("pause")
    await click("[data-settings]")
    await page.keyboard.press("Escape")
    await page.waitForSelector("dialog.settings", { state: "detached" })
    assert.equal(await page.locator("body").getAttribute("data-mode"), "paused")
    await click("[data-act=menu]")
    await click('[data-level="2"]')
    await page.waitForTimeout(600)
    await click(".intro")
    await playing(page, "keystone")
    if (mobile) {
      await page.waitForSelector(".touch-btn.breakpoint")
      assert.equal(await page.locator(".breakpoint .stock").textContent(), "2")
      await click(".touch-btn.breakpoint")
      await page.waitForFunction(() => document.querySelector(".breakpoint .stock")?.textContent === "1")
    }
    await snap("play")
    await check(page, name)
    await page.close()
  }
  console.log("Settings persisted, Escape stayed inside the dialog and touch inventory matched each sprint.")
} finally {
  await browser.close()
}
