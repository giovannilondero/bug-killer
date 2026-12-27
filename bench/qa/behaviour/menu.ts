// What the menu opens and what it says was achieved: the `?tutti` demo, and another tab that went further.
import assert from "node:assert/strict"
import type { BrowserContext, WebSocketRoute } from "playwright-core"
import { bonusLevels, endlessArenas, levels } from "../../../src/content/levels.ts"
import type { ServerMessage } from "../../../src/net/protocol.ts"
import { gameUrl, watch } from "../browser.ts"
import { prove, said, stored, STORED } from "./harness.ts"

/** The menu opened with `?tutti`, and a run of this script to join from it: the harness's `guest` starts on the join form. */
const demo = async (context: BrowserContext) => {
  const page = watch(await context.newPage(), "tutti")
  let route: WebSocketRoute | null = null
  await page.routeWebSocket(/\/runs$/, (ws) => {
    route = ws
    ws.onMessage((data) => {
      if ((JSON.parse(String(data)) as { t: string }).t === "join") ws.send(JSON.stringify(said.room("lobby")))
    })
  })
  await page.goto(gameUrl("lang=en&tutti"))
  await page.waitForSelector("[data-play]")
  return {
    page,
    send: (...messages: ReadonlyArray<ServerMessage>) => {
      for (const message of messages) route!.send(JSON.stringify(message))
    }
  }
}

prove("?tutti opens everything for the session, and a win saves only what was won", async (context) => {
  const { page, send } = await demo(context)
  /** Every sprint, bonus level and arena can be played, while the menu counts only the sprints really `cleared`. */
  const allOpen = async (cleared: number) => {
    assert.equal(await page.locator(".stage:enabled").count(), levels.length)
    assert.equal(await page.locator(".level.bonus:enabled").count(), bonusLevels.length)
    assert.equal(await page.locator("[data-arena]:enabled").count(), endlessArenas.length)
    assert.equal(await page.locator(".stage .complete").count(), cleared)
    assert.match(await page.locator(".campaign-progress").innerText(), new RegExp(`${cleared}/${levels.length}`))
  }
  await allOpen(0)

  await page.locator("[data-multi]").click()
  // A host may pick any of them too: the sprints, Endless and the bonus levels.
  assert.equal(await page.locator("[name=level] option").count(), levels.length + 1 + bonusLevels.length)
  await page.locator("[name=name]").fill("Guest")
  await page.locator("[name=code]").fill("RUN-1234")
  await page.locator("[data-join]").click()
  await page.waitForSelector('body[data-mode="lobby"] .lobby')
  send(said.started, said.room("playing"), said.frame(0, "waves"))
  await page.waitForSelector('body[data-mode="playing"]')
  send(said.frame(2, "cleared"))
  await page.waitForSelector('body[data-mode="over"] .win')
  assert.deepEqual(await stored(page), { unlocked: 2, best: {} })

  await page.locator('[data-act="leave"]').click()
  await page.waitForSelector("[data-play]")
  await allOpen(1)
  // The last sprint starts, although it was never unlocked.
  await page.locator(`.stage[data-level="${levels.length - 1}"]`).click()
  await page.waitForSelector(".intro")
  assert.equal(await page.locator(".intro-name").textContent(), levels.at(-1)!.name)
  assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
})

prove("the menu agrees with itself when another tab has gone further", async (context) => {
  const page = watch(await context.newPage(), "menu tab")
  await page.goto(gameUrl("lang=en"))
  await page.waitForSelector("[data-play]")
  assert.equal(await page.locator(".stage:enabled").count(), 1)
  const other = watch(await context.newPage(), "further tab")
  await other.goto(gameUrl("lang=en"))
  await other.waitForSelector("[data-play]")
  await other.evaluate((key) => localStorage.setItem(key, JSON.stringify({ unlocked: 5, best: { glacier: 9000 }, badges: ["sidequests"] })), STORED)
  await other.close()

  await page.locator("[data-hardcore]").click()
  await page.waitForSelector('[data-hardcore][aria-pressed="true"]')
  assert.deepEqual({
    open: await page.locator(".stage:enabled").count(),
    done: await page.locator(".stage .complete").count(),
    badges: await page.locator(".stage .hardcore-badge").count(),
    next: await page.locator(".stage.next:enabled").getAttribute("data-level", { timeout: 1000 }).catch(() => "locked"),
    play: (await page.locator("[data-play]").innerText()).toLowerCase()
  }, { open: 5, done: 4, badges: 1, next: "4", play: `play · ${levels[4]!.sprint}`.toLowerCase() })
  await page.locator("[data-play]").click()
  await page.waitForSelector(".intro")
  assert.equal(await page.locator(".intro-name").textContent(), levels[4]!.name)
})

prove("a level that is still locked does not start, whatever the card says", async (context) => {
  const page = watch(await context.newPage(), "locked")
  await page.goto(gameUrl("lang=en"))
  await page.waitForSelector("[data-play]")
  for (const card of ['.stage[data-level="4"]', ".level.bonus"]) {
    await page.locator(card).first().evaluate((el) => {
      const button = el as HTMLButtonElement
      button.disabled = false
      button.click()
    })
    assert.equal(await page.evaluate(() => document.body.dataset.mode), "menu", card)
  }
})
