import assert from "node:assert/strict"
import { guest, prove } from "./harness.ts"

prove("rejoin keeps focus through a try, stops, then hands focus to Menu if the seat is gone", async (context) => {
  await context.clock.install()
  const { page, start, hang } = await guest(context, "rejoin controls")
  await start()
  // Keep the new socket open without an answer until the player tries again.
  let refused = false
  await page.routeWebSocket(/\/runs$/, (ws) => {
    ws.onMessage(() => {
      if (refused) ws.send(JSON.stringify({ t: "error", code: "started" }))
    })
  })
  await hang()
  const button = page.locator('[data-act="rejoin"]')
  const status = page.locator('[role="status"]')
  await button.waitFor()
  assert.equal(await button.evaluate(el => el === document.activeElement), true)
  assert.match(await status.innerText(), /seat/i)
  await page.locator('[data-act="rejoin"][aria-busy="true"]').waitFor()
  assert.equal(await button.isDisabled(), true)
  assert.match(await button.innerText(), /connecting/i)
  await page.clock.fastForward(61000)
  assert.match(await status.innerText(), /stopped/i)
  assert.equal(await button.isEnabled(), true)
  assert.equal(await button.innerText(), "Rejoin")
  refused = true
  await page.keyboard.press("Enter")
  await status.filter({ hasText: "started a new run without you" }).waitFor()
  assert.equal(await button.count(), 0)
  assert.equal(await page.locator('[data-act="menu"]').evaluate(el => el === document.activeElement), true)
})

prove("a lost lobby offers rejoin without promising a reserved seat", async (context) => {
  const { page, hang } = await guest(context, "lobby controls")
  await hang()
  await page.waitForSelector('[data-act="rejoin"]')
  const message = await page.locator('[role="status"]').innerText()
  assert.match(message, /automatically/i)
  assert.doesNotMatch(message, /seat/i)
})
