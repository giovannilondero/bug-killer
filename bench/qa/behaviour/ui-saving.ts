import assert from "node:assert/strict"
import type { Page } from "playwright-core"
import type { View } from "../../../src/sim/simulation.ts"
import { gameUrl, patience, playing, watch } from "../browser.ts"
import { guest, prove, said } from "./harness.ts"

const notice = (page: Page) => page.locator('[role="status"]', { hasText: /until you close this tab/i })
const full = () => {
  Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError") }
}

for (const fails of [true, false]) {
  prove(`with storage ${fails ? "full" : "working"}, the clear and menu ${fails ? "warn about" : "never show"} temporary progress`, async (context) => {
    if (fails) await context.addInitScript(full)
    const { page, send, start } = await guest(context, "saving")
    await page.setViewportSize({ width: 844, height: 390 })
    await start()
    assert.equal(await page.locator(".save-notice").count(), 0)
    send(said.frame(2, "cleared"))
    await page.waitForSelector(".win")
    const check = async () => {
      if (fails) await notice(page).waitFor({ timeout: 3000 * patience })
      else assert.equal(await page.locator(".save-notice").count(), 0)
    }
    await check()
    // After scrolling down to Leave, the menu should open with the controls and warning in view.
    await page.locator("#overlay").evaluate(el => { el.scrollTop = el.scrollHeight })
    await page.locator('[data-act="leave"]').click()
    await page.waitForSelector("[data-play]")
    await check()
    assert.equal(await page.locator("#overlay").evaluate(el => el.scrollTop), 0)
  })
}

prove("the menu warns in Italian on the first failed save and clears the warning after a successful save", async (context) => {
  const page = watch(await context.newPage(), "saving again")
  await page.goto(gameUrl("lang=it"))
  await page.waitForSelector("[data-play]")
  const warning = page.locator('[role="status"]', { hasText: /finché non chiudi questa scheda/i })
  assert.equal(await warning.count(), 0)
  await page.evaluate(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      Storage.prototype.setItem = save
      throw new DOMException("full", "QuotaExceededError")
    }
  })
  await page.locator("[data-hardcore]").click()
  await warning.waitFor({ timeout: 3000 * patience })
  await page.locator("[data-hardcore]").click()
  assert.equal(await warning.count(), 0)
})

for (const lab of [true, false]) {
  prove(`a new ${lab ? "Boss Lab time" : "Endless score"} warns when storage is full`, async (context) => {
    await context.addInitScript(full)
    const page = watch(await context.newPage(), "temporary record")
    await page.setViewportSize({ width: 844, height: 390 })
    await page.goto(gameUrl("lang=it"))
    if (lab) {
      await page.locator("[data-archive]").click()
      await page.locator("[data-practice]").click()
    } else {
      await page.locator('[data-mode-tab="endless"]').click()
      await page.locator(".level.endless").click()
      await page.waitForSelector(".intro")
      await page.keyboard.press("Enter")
    }
    await playing(page, lab ? "glacier" : "endless")
    await page.waitForFunction((lab) => {
      const game = Reflect.get(window, "__bugKiller") as { view: () => View; burn: () => void; faint: () => void }
      const { run, bugs } = game.view()
      if (lab && run.phase === "cleared") return true
      if (!lab && run.score > 0) {
        if (!bugs.length) return false
        game.faint()
        return true
      }
      game.burn()
      return false
    }, lab, { timeout: 60000 * patience })
    await page.waitForSelector(lab ? ".lab-finish" : ".lose")
    await page.locator('[role="status"]', { hasText: /finché non chiudi questa scheda/i }).waitFor({ timeout: 3000 * patience })
    assert.ok(await page.locator(".actions").evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
  })
}
