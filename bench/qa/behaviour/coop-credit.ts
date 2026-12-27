// A sprint cleared together is the guest's as soon as the server says so, whatever the screen was doing.
import assert from "node:assert/strict"
import { check } from "../browser.ts"
import { guest, prove, reached, said, stored } from "./harness.ts"

prove("a sprint cleared together is the guest's when the results are shown", async (context) => {
  const { page, send, start } = await guest(context, "results")
  await start()
  assert.equal(await stored(page), null)
  send(said.frame(2, "boss"))
  await reached(page, "boss")
  assert.equal(await stored(page), null, "a boss is not a clear")
  send(said.frame(4, "cleared"))
  await page.waitForSelector('body[data-mode="over"] .win')
  assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
  await check(page)
})

prove("and when the next run begins before the results could be", async (context) => {
  const { page, send, start } = await guest(context, "next run")
  await start()
  send(said.frame(2, "cleared"), said.room("lobby"), said.started, said.room("playing"), said.frame(0, "boss"))
  // The run before was in no boss fight: this frame is the next run's.
  await reached(page, "boss")
  assert.equal(await page.evaluate(() => document.body.dataset.mode), "playing")
  assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
})

prove("and when the guest is paused all through them", async (context) => {
  const { page, send, start } = await guest(context, "paused")
  await start()
  await page.keyboard.press("p")
  await page.waitForSelector('body[data-mode="paused"]')
  send(said.frame(2, "cleared", true), said.frame(4, "cleared", true))
  await reached(page, "cleared")
  assert.equal(await page.evaluate(() => document.body.dataset.mode), "paused")
  // Hardcore, as the server's frame says: the badge with it, and no best score, which stays solo.
  assert.deepEqual(await stored(page), { unlocked: 2, best: {}, badges: ["glacier"] })
})

prove("and when the connection is lost right after the clear", async (context) => {
  const { page, send, start, hang } = await guest(context, "cut off")
  await start()
  send(said.frame(2, "cleared"))
  hang()
  await page.waitForSelector('body[data-mode="over"] [data-act="rejoin"]')
  assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
})

prove("a run together that is lost, or left before its end, opens nothing", async (context) => {
  const { page, send, start } = await guest(context, "lost")
  await start()
  send(said.frame(2, "dead"), said.room("lobby"), said.started, said.room("playing"), said.frame(0, "boss"))
  await reached(page, "boss")
  assert.equal(await stored(page), null)
})
