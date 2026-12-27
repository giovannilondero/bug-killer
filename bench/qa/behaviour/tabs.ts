// Two tabs of one browser each hold their own copy of the progress: saving one keeps what the other won.
import assert from "node:assert/strict"
import { levels } from "../../../src/content/levels.ts"
import { gameUrl, watch } from "../browser.ts"
import { guest, prove, said, stored, STORED } from "./harness.ts"

prove("what another tab won since this one was opened is kept when this one saves", async (context) => {
  const { page, send, start } = await guest(context, "first tab")
  const other = watch(await context.newPage(), "second tab")
  await other.goto(gameUrl("lang=en"))
  await other.waitForSelector("[data-play]")
  // The other tab went far meanwhile: four sprints, a best score, a badge.
  await other.evaluate((key) => localStorage.setItem(key, JSON.stringify({ unlocked: 5, best: { glacier: 9000, endless: 1200 }, badges: ["sidequests"] })), STORED)
  await start()
  send(said.frame(2, "cleared", true))
  await page.waitForSelector('body[data-mode="over"] .win')
  assert.deepEqual(await stored(page), { unlocked: 5, best: { glacier: 9000, endless: 1200 }, badges: ["sidequests", "glacier"] })
  // And this tab knows it from then on: its menu opens what the other one unlocked.
  await page.locator('[data-act="leave"]').click()
  await page.waitForSelector("[data-play]")
  assert.equal(await page.locator(".stage:disabled").count(), levels.length - 5)
})
