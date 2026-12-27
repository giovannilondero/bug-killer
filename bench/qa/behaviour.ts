// What a player keeps whatever the screen was doing: a sprint cleared together, what another tab won, and a run that
// starts without the dash or the bomb of a key pressed before it. The run server is played by this script
// (`routeWebSocket`), so a clear takes a message, not a sprint. Start the game (pnpm dev, or set BASE_URL).
// Usage: node bench/qa/behaviour.ts   (see browser.ts for env)
import assert from "node:assert/strict"
import type { BrowserContext, Page, WebSocketRoute } from "playwright-core"
import { levels } from "../../src/content/levels.ts"
import type { ServerMessage } from "../../src/net/protocol.ts"
import { PLAYER } from "../../src/sim/constants.ts"
import type { Phase } from "../../src/sim/schema.ts"
import { createSimulation, idleInput } from "../../src/sim/simulation.ts"
import type { View } from "../../src/sim/simulation.ts"
import { check, gameUrl, launch, playing, watch } from "./browser.ts"

const STORED = "bugkiller:progress"
const party = [
  { slot: 0, name: "Host", color: "#3a6df0" },
  { slot: 1, name: "Guest", color: "#e0569b" }
]
const made = createSimulation({
  level: levels[0]!,
  seed: 7,
  locale: "en",
  party,
  inputs: { snapshot: () => [idleInput, idleInput] },
  presentation: { fx: () => undefined, chat: () => undefined }
})
assert.ok(made.ok)
const { level: _level, ...first } = made.value.view()

/** What the run server says, as `src/server/rooms.ts` does: the guest is seat 1 of sprint 1. */
const said = {
  room: (state: "lobby" | "playing"): ServerMessage => ({
    t: "room",
    room: { code: "RUN-1234", state, level: "glacier", hardcore: false, arena: "normal", host: 0, members: party.map((member) => ({ ...member, connected: true })) },
    you: 1
  }),
  started: { t: "started", level: "glacier", arena: "normal", locale: "en", you: 1 } satisfies ServerMessage,
  frame: (step: number, phase: Phase, hardcore = false): ServerMessage => ({ t: "frame", step, ack: -1, view: { ...first, hardcore, run: { ...first.run, phase } }, fx: [], chat: [] })
}

/** A page that joined the run of this script, in the lobby; `send` says something to it, `hang` closes its socket. */
const guest = async (context: BrowserContext, name: string) => {
  const page = watch(await context.newPage(), name)
  let route: WebSocketRoute | null = null
  await page.routeWebSocket(/\/runs$/, (ws) => {
    route = ws
    ws.onMessage((data) => {
      if ((JSON.parse(String(data)) as { t: string }).t === "join") ws.send(JSON.stringify(said.room("lobby")))
    })
  })
  await page.goto(gameUrl("lang=en&run=RUN-1234"))
  await page.locator("[name=name]").fill("Guest")
  await page.locator("[data-join]").click()
  await page.waitForSelector('body[data-mode="lobby"] .lobby')
  const send = (...messages: ReadonlyArray<ServerMessage>) => {
    for (const message of messages) route!.send(JSON.stringify(message))
  }
  /** The run begins, and its first frame is on the screen. */
  const start = async () => {
    send(said.started, said.room("playing"), said.frame(0, "waves"))
    await page.waitForSelector('body[data-mode="playing"]')
    await page.waitForFunction(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.phase === "waves")
  }
  return { page, send, start, hang: () => route!.close() }
}

const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as { unlocked?: number; best?: Record<string, number>; badges?: string[] } | null, STORED)
const me = (page: Page) => page.evaluate(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()!.player!)

const browser = await launch()
const fresh = () => browser.newContext({ viewport: { width: 1280, height: 720 } })
const failed: string[] = []
/** Each case on its own, so that one that fails does not hide the others. */
const prove = async (name: string, body: (context: BrowserContext) => Promise<void>) => {
  const context = await fresh()
  try {
    await body(context)
    console.log(`ok    ${name}`)
  } catch (error) {
    failed.push(name)
    console.log(`FAIL  ${name}\n      ${String(error instanceof Error ? error.message : error).split("\n").slice(0, 6).join("\n      ")}`)
  } finally {
    await context.close()
  }
}

try {
  await prove("a sprint cleared together is the guest's when the results are shown", async (context) => {
    const { page, send, start } = await guest(context, "results")
    await start()
    assert.equal(await stored(page), null)
    send(said.frame(2, "boss"))
    await page.waitForTimeout(200)
    assert.equal(await stored(page), null, "a boss is not a clear")
    send(said.frame(4, "cleared"))
    await page.waitForSelector('body[data-mode="over"] .win')
    assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
    await check(page)
  })

  await prove("and when the next run begins before the results could be", async (context) => {
    const { page, send, start } = await guest(context, "next run")
    await start()
    send(said.frame(2, "cleared"), said.room("lobby"), said.started, said.room("playing"), said.frame(0, "waves"))
    await page.waitForTimeout(400)
    assert.equal(await page.evaluate(() => document.body.dataset.mode), "playing")
    assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
  })

  await prove("and when the guest is paused all through them", async (context) => {
    const { page, send, start } = await guest(context, "paused")
    await start()
    await page.keyboard.press("p")
    await page.waitForSelector('body[data-mode="paused"]')
    send(said.frame(2, "cleared", true), said.frame(4, "cleared", true))
    await page.waitForTimeout(400)
    assert.equal(await page.evaluate(() => document.body.dataset.mode), "paused")
    // Hardcore, as the server's frame says: the badge with it, and no best score, which stays solo.
    assert.deepEqual(await stored(page), { unlocked: 2, best: {}, badges: ["glacier"] })
  })

  await prove("and when the connection is lost right after the clear", async (context) => {
    const { page, send, start, hang } = await guest(context, "cut off")
    await start()
    send(said.frame(2, "cleared"))
    hang()
    await page.waitForSelector('body[data-mode="over"] .lose')
    assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
  })

  await prove("a run together that is lost, or left before its end, opens nothing", async (context) => {
    const { page, send, start } = await guest(context, "lost")
    await start()
    send(said.frame(2, "dead"), said.room("lobby"), said.started, said.room("playing"), said.frame(0, "boss"))
    await page.waitForTimeout(400)
    assert.equal(await stored(page), null)
  })

  await prove("what another tab won since this one was opened is kept when this one saves", async (context) => {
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

  await prove("the key that starts a sprint from its briefing is not its first dash, nor its first bomb", async (context) => {
    for (const key of [" ", "q"]) {
      const page = watch(await context.newPage(), `briefing ${key}`)
      await page.goto(gameUrl("lang=en"))
      await page.locator("[data-play]").click()
      await page.waitForSelector(".intro")
      await page.waitForTimeout(550)
      await page.keyboard.press(key)
      await playing(page, levels[0]!.id)
      await page.waitForTimeout(150)
      const player = await me(page)
      assert.deepEqual([player.dashCooldown, player.dashTime, player.bombs], [0, 0, PLAYER.bombs], `after "${key}"`)
      // A dash asked for in the run is still one.
      await page.keyboard.press(" ")
      await page.waitForFunction(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()!.player!.dashCooldown > 0)
      await page.close()
    }
  })

  await prove("keys pressed while paused do nothing when the run goes on", async (context) => {
    const page = watch(await context.newPage(), "pause")
    await page.goto(gameUrl("lang=en"))
    await page.locator("[data-play]").click()
    await page.waitForSelector(".intro")
    await page.waitForTimeout(550)
    await page.locator(".intro").click()
    await playing(page, levels[0]!.id)
    await page.keyboard.press("p")
    await page.waitForSelector('body[data-mode="paused"]')
    await page.keyboard.press(" ")
    await page.keyboard.press("q")
    await page.keyboard.press("p")
    await page.waitForSelector('body[data-mode="playing"]')
    await page.waitForTimeout(150)
    const player = await me(page)
    assert.deepEqual([player.dashCooldown, player.dashTime, player.bombs], [0, 0, PLAYER.bombs])
  })
} finally {
  await browser.close()
}
if (failed.length > 0) {
  console.log(`behaviour QA: ${failed.length} failed`)
  process.exit(1)
}
console.log("behaviour QA ok")
