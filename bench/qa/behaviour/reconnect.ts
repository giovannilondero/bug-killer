// A guest whose connection drops asks for the seat back by itself: the run goes on, or ends, as if it had not dropped.
import assert from "node:assert/strict"
import type { BrowserContext, WebSocketRoute } from "playwright-core"
import type { ClientMessage, ServerMessage } from "../../../src/net/protocol.ts"
import type { View } from "../../../src/sim/simulation.ts"
import { gameUrl, patience, watch } from "../browser.ts"
import { prove, said, stored } from "./harness.ts"

const seat = { t: "join", code: "RUN-1234", name: "Guest" }
const LOST = 'body[data-mode="over"] [data-act="rejoin"]'

/**
 * A guest in the lobby of a run whose server can drop them, stop answering or
 * come back. `answers` holds what it says to each `join`, in order; to one it
 * has no answer for, it says nothing. The page's clock can be moved on.
 */
const dropped = async (context: BrowserContext, name: string) => {
  const page = watch(await context.newPage(), name)
  await page.clock.install()
  const joins: ClientMessage[] = []
  const inputs: Array<Extract<ClientMessage, { t: "input" }>> = []
  const answers: Array<ReadonlyArray<ServerMessage>> = [[said.room("lobby")]]
  const server = { reachable: true, sockets: 0 }
  let route: WebSocketRoute | null = null
  await page.routeWebSocket(/\/runs$/, (ws) => {
    server.sockets += 1
    if (!server.reachable) return void ws.close()
    route = ws
    ws.onMessage((data) => {
      const message = JSON.parse(String(data)) as ClientMessage
      if (message.t === "input") inputs.push(message)
      if (message.t !== "join") return
      joins.push(message)
      for (const answer of answers.shift() ?? []) ws.send(JSON.stringify(answer))
    })
  })
  await page.goto(gameUrl("lang=en&run=RUN-1234"))
  await page.locator("[name=name]").fill("Guest")
  await page.locator("[data-join]").click()
  await page.waitForSelector('body[data-mode="lobby"] .lobby')
  const start = async () => {
    for (const message of [{ ...said.started, run: 1 }, said.room("playing"), said.frame(500, "waves")]) route!.send(JSON.stringify(message))
    await page.waitForSelector('body[data-mode="playing"]')
    await page.waitForFunction(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.phase === "waves")
  }
  /** Moves the page's clock on, a second at a time, until `done`; how many seconds it took. */
  const pass = async (seconds: number, done: () => boolean | Promise<boolean> = () => false) => {
    for (let second = 0; second < seconds; second++) {
      if (await done()) return second
      await page.clock.fastForward(1000)
      // The page's sockets open and close on the real clock.
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return seconds
  }
  const run = () => new URL(page.url()).searchParams.get("run")
  return { page, joins, inputs, answers, server, start, pass, run, hang: () => route!.close() }
}

/** `frame`, with a score to know it by. */
const scored = (step: number, phase: "waves" | "cleared", score: number): ServerMessage => {
  const frame = said.frame(step, phase)
  return frame.t === "frame" ? { ...frame, view: { ...frame.view, run: { ...frame.view.run, score } } } : frame
}

prove("a guest cut off mid-run gets back into it by themselves", async (context) => {
  const { page, joins, inputs, answers, start, run, hang } = await dropped(context, "mid-run")
  await start()
  // At first the server still believes in the old connection.
  answers.push([{ t: "error", code: "nameTaken" }], [said.room("playing"), { ...said.started, run: 1 }, scored(40, "waves", 4242)])
  hang()
  await page.waitForSelector(LOST)
  assert.equal(run(), "RUN-1234")
  await page.waitForSelector('body[data-mode="playing"]')
  await page.waitForFunction(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.score === 4242)
  assert.deepEqual(joins, [seat, seat, seat])
  assert.equal(run(), "RUN-1234")
  assert.equal(await page.locator("#overlay").isHidden(), true)
  // And their input reaches the server again.
  const before = inputs.length
  for (let waited = 0; inputs.length < before + 3 && waited < 200 * patience; waited++) await page.waitForTimeout(25)
  assert.ok(inputs.length >= before + 3, "no input after coming back")
})

prove("a guest cut off in the lobby is back in the lobby", async (context) => {
  const { page, joins, answers, run, hang } = await dropped(context, "lobby")
  answers.push([said.room("lobby")])
  hang()
  await page.waitForSelector(LOST)
  await page.waitForSelector('body[data-mode="lobby"] .lobby')
  assert.deepEqual(joins, [seat, seat])
  assert.equal(run(), "RUN-1234")
})

prove("with the server unreachable the tries end, rejoining by hand still works, and Menu stops it all", async (context) => {
  const { page, joins, server, start, pass, run, hang } = await dropped(context, "unreachable")
  await start()
  server.reachable = false
  hang()
  await page.waitForSelector(LOST)
  const status = page.locator('[role="status"]')
  const trying = await status.textContent()
  await pass(90, async () => (await status.textContent()) !== trying)
  const tried = server.sockets
  assert.ok(tried > 8 && tried < 25, `${tried} sockets in a minute`)
  await pass(20)
  assert.equal(server.sockets, tried, "it has stopped by itself")

  // Reachable again: only the button asks, and this server never answers.
  server.reachable = true
  await page.locator('[data-act="rejoin"]').click()
  for (let waited = 0; joins.length < 2 && waited < 200 * patience; waited++) await page.waitForTimeout(25)
  assert.deepEqual(joins, [seat, seat])
  assert.equal(await status.textContent(), trying)
  // Left without an answer, it asks again on another socket.
  await pass(15, () => joins.length > 2)
  assert.deepEqual(joins, [seat, seat, seat])

  await page.locator('[data-act="menu"]').click()
  await page.waitForSelector('body[data-mode="menu"] [data-play]')
  assert.equal(run(), null)
  const left = server.sockets
  await pass(30)
  assert.equal(server.sockets, left, "nothing is tried from the menu")
})

prove("a sprint the team cleared while a guest was cut off is theirs too, results and all", async (context) => {
  const { page, answers, start, hang } = await dropped(context, "cleared while away")
  await start()
  assert.equal(await stored(page), null)
  answers.push([said.room("lobby"), { ...said.started, run: 1 }, scored(900, "cleared", 4242)])
  hang()
  await page.waitForSelector('body[data-mode="over"] .win')
  assert.deepEqual(await stored(page), { unlocked: 2, best: {} })
  await page.waitForSelector('[data-over-actions] [data-act="leave"]')
})

for (const [code, why] of [["notFound", "That run is over"], ["started", "started a new run without you"]] as const) {
  prove(`a rejoin refused with ${code} is the end of it: only the menu is left`, async (context) => {
    const { page, joins, answers, server, start, pass, run, hang } = await dropped(context, code)
    await start()
    answers.push([{ t: "error", code }])
    hang()
    await page.locator('[role="status"]', { hasText: why }).waitFor()
    assert.deepEqual(await page.locator("#overlay button").evaluateAll((buttons) => buttons.map((button) => (button as HTMLElement).dataset.act)), ["menu"])
    assert.equal(run(), null)
    await pass(20)
    assert.deepEqual([joins.length, server.sockets], [2, 2])
    await page.locator('[data-act="menu"]').click()
    await page.waitForSelector('body[data-mode="menu"] [data-play]')
  })
}
