// What a guest's page tells the run server: the inputs of the run being played, marked with its number, and no others.
import assert from "node:assert/strict"
import type { BrowserContext, WebSocketRoute } from "playwright-core"
import type { ClientMessage, ServerMessage } from "../../../src/net/protocol.ts"
import type { View } from "../../../src/sim/simulation.ts"
import { gameUrl, patience, watch } from "../browser.ts"
import { prove, said } from "./harness.ts"

type Input = Extract<ClientMessage, { t: "input" }>

/** A guest in the lobby, as the harness's, whose every input is kept; `begin` starts a run with that number, or with none. */
const heard = async (context: BrowserContext, name: string) => {
  const page = watch(await context.newPage(), name)
  const inputs: Input[] = []
  let route: WebSocketRoute | null = null
  let news = () => {}
  await page.routeWebSocket(/\/runs$/, (ws) => {
    route = ws
    ws.onMessage((data) => {
      const message = JSON.parse(String(data)) as ClientMessage
      if (message.t === "join") ws.send(JSON.stringify(said.room("lobby")))
      if (message.t !== "input") return
      inputs.push(message)
      news()
    })
  })
  await page.goto(gameUrl("lang=en&run=RUN-1234"))
  await page.locator("[name=name]").fill("Guest")
  await page.locator("[data-join]").click()
  await page.waitForSelector('body[data-mode="lobby"] .lobby')
  const send = (...messages: ReadonlyArray<ServerMessage>) => {
    for (const message of messages) route!.send(JSON.stringify(message))
  }
  const shows = (phase: string) =>
    page.waitForFunction((wanted) => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.phase === wanted, phase)
  /** The next `count` inputs, from now on. */
  const next = (count: number) =>
    new Promise<Input[]>((resolve, reject) => {
      const from = inputs.length
      const late = setTimeout(() => reject(new Error(`only ${inputs.length - from} of ${count} inputs came`)), 10000 * patience)
      news = () => {
        if (inputs.length < from + count) return
        clearTimeout(late)
        news = () => {}
        resolve(inputs.slice(from))
      }
    })
  const begin = async (run?: number) => {
    send({ ...said.started, ...(run === undefined ? {} : { run }) }, said.room("playing"), said.frame(0, "waves"))
    await page.waitForSelector('body[data-mode="playing"]')
    await shows("waves")
  }
  return { page, inputs, send, shows, next, begin }
}

prove("every input says which run it is from, and a finished run gets no more of them", async (context) => {
  const { page, inputs, send, shows, next, begin } = await heard(context, "numbered inputs")
  await begin(1)
  await page.keyboard.down("d")
  await next(5)
  assert.ok(inputs.some((message) => message.inputs.some((input) => input.move.x > 0)), "the held key is sent")
  assert.deepEqual([...new Set(inputs.map((message) => message.run))], [1])

  send(said.frame(2, "cleared"))
  await shows("cleared")
  const sent = inputs.length
  // The key is still held, and more are pressed, until the results come.
  await page.keyboard.down("s")
  await page.keyboard.press("q")
  await page.keyboard.press(" ")
  await page.waitForSelector('body[data-mode="over"] .win')
  assert.equal(inputs.length, sent, "nothing is sent while the results are awaited")

  await begin(2)
  const second = await next(5)
  assert.deepEqual([...new Set(inputs.slice(sent).map((message) => message.run))], [2])
  assert.ok(second.every((message) => message.inputs.every((input) => !input.bomb && !input.dash)), "a press of the first run is not made in the second")
})

prove("pausing after the team is down sends nothing either", async (context) => {
  const { page, send, next, begin } = await heard(context, "paused at the end")
  await begin(1)
  await next(2)
  // Counted in the page, where sending and pausing happen in one order; the script only hears of them later.
  await page.evaluate(() => {
    const sent = { inputs: 0 }
    Reflect.set(window, "__inputsSent", sent)
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (this: WebSocket, data) {
      if (typeof data === "string" && data.startsWith('{"t":"input"')) sent.inputs += 1
      send.call(this, data)
    }
  })
  await next(2)
  assert.ok(await page.evaluate(() => (Reflect.get(window, "__inputsSent") as { inputs: number }).inputs > 0), "the count sees the inputs of a run being played")
  send(said.frame(2, "dead"))
  // P the moment the end is on the screen: a second and a half later the results are there, and it would pause nothing.
  const paused = await page.waitForFunction(() => {
    if ((Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.phase !== "dead") return null
    const sent = Reflect.get(window, "__inputsSent") as { inputs: number }
    const before = sent.inputs
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "p" }))
    return { mode: document.body.dataset.mode, inputs: sent.inputs - before }
  })
  assert.deepEqual(await paused.jsonValue(), { mode: "paused", inputs: 0 })
})

prove("a server that does not number its runs gets inputs without a number", async (context) => {
  const { inputs, next, begin } = await heard(context, "older server")
  await begin()
  await next(3)
  assert.ok(inputs.every((message) => !("run" in message)))
})
