// Where the browser blocks storage, or has no room left, the game plays on: what cannot be saved lasts until the tab closes.
import assert from "node:assert/strict"
import { levels } from "../../../src/content/levels.ts"
import { errors, gameUrl, playing, watch } from "../browser.ts"
import { guest, prove, said, stored } from "./harness.ts"

/** What the page called `name` logged, whatever the cases before it did. */
const logged = (name: string) => errors.filter((error) => error.startsWith(name))

prove("a browser that blocks storage still shows the menu, keeps its choices and starts a sprint", async (context) => {
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError") } })
  })
  const page = watch(await context.newPage(), "blocked")
  await page.goto(gameUrl())
  await page.waitForSelector("[data-play]")
  await page.locator('[data-lang="it"]').click()
  await page.waitForSelector('[data-lang="it"][aria-pressed="true"]')
  assert.equal(await page.evaluate(() => document.documentElement.lang), "it")
  await page.locator("[data-hardcore]").click()
  await page.waitForSelector('[data-hardcore][aria-pressed="true"]')
  await page.locator("[data-play]").click()
  await page.waitForSelector(".intro .intro-hardcore")
  // The briefing ignores the click that opened it for a moment.
  await page.waitForTimeout(550)
  await page.locator(".intro").click()
  await playing(page, levels[0]!.id)
  assert.deepEqual(logged("blocked"), [])
})

prove("with storage full, a sprint cleared together reaches its results and opens the next one for the session", async (context) => {
  await context.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError") }
  })
  const { page, send, start } = await guest(context, "full")
  await start()
  send(said.frame(2, "cleared"))
  await page.waitForSelector('body[data-mode="over"] .win')
  await page.locator('[data-act="leave"]').click()
  await page.waitForSelector("[data-play]")
  assert.equal(await page.locator(".stage:enabled").count(), 2)
  assert.equal(await page.locator(".stage .complete").count(), 1)
  assert.equal(await stored(page), null)
  assert.deepEqual(logged("full"), [])
})
