// The same reconnection, with the run server itself (the one the dev server carries): two browsers in one run,
// and a line between the guest and the server that this script can cut and hold down.
import assert from "node:assert/strict"
import type { BrowserContext, Page } from "playwright-core"
import type { ClientMessage, ServerMessage } from "../../../src/net/protocol.ts"
import type { View } from "../../../src/sim/simulation.ts"
import { gameUrl, patience, watch } from "../browser.ts"
import { prove } from "./harness.ts"

const clock = (page: Page) => page.evaluate(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.time ?? 0)
const phase = (page: Page) => page.evaluate(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.phase)

/** A page whose socket to the run server goes through this script: `cut` drops it, and while `down` no new one gets through. */
const wired = async (context: BrowserContext, name: string) => {
  const page = watch(await context.newPage(), name)
  const said: ClientMessage[] = []
  const heard: ServerMessage[] = []
  const line = { down: false, sockets: 0, cut: () => undefined as void }
  await page.routeWebSocket(/\/runs$/, (ws) => {
    line.sockets += 1
    if (line.down) return void ws.close()
    const server = ws.connectToServer()
    let open = true
    // Nothing crosses a line that was cut: what was still on its way is lost, as on a real one.
    ws.onMessage((data) => {
      if (!open) return
      said.push(JSON.parse(String(data)) as ClientMessage)
      server.send(data)
    })
    server.onMessage((data) => {
      if (!open) return
      heard.push(JSON.parse(String(data)) as ServerMessage)
      ws.send(data)
    })
    line.cut = () => {
      open = false
      void ws.close()
      void server.close()
    }
  })
  return { page, said, heard, line }
}

/** Host and Guest playing sprint 1 of a run the host just created; hardcore when asked, so that standing still ends it soon. */
const together = async (context: BrowserContext, hardcore = false) => {
  const host = await wired(context, "host")
  const guest = await wired(context, "guest")
  await host.page.goto(gameUrl("lang=en"))
  await host.page.locator("[data-multi]").click()
  await host.page.locator("[name=name]").fill("Host")
  await host.page.locator("[data-create]").click()
  await host.page.waitForSelector('body[data-mode="lobby"] .lobby')
  const code = new URL(host.page.url()).searchParams.get("run")
  assert.match(code ?? "", /^RUN-\d{4}$/)
  await guest.page.goto(gameUrl(`lang=en&run=${code}`))
  await guest.page.locator("[name=name]").fill("Guest")
  await guest.page.locator("[data-join]").click()
  await guest.page.waitForSelector('body[data-mode="lobby"] .lobby')
  await host.page.waitForFunction(() => document.querySelectorAll(".members li").length === 2)
  if (hardcore) {
    await host.page.locator("[name=hardcore]").check()
    await guest.page.waitForSelector(".hardcore-check")
  }
  await host.page.locator("[data-start]").click()
  for (const { page } of [host, guest]) {
    await page.waitForSelector('body[data-mode="playing"]')
    await page.waitForFunction(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.phase === "waves")
  }
  return { host, guest, code: code! }
}

/** These two wait for a real run to be lost: a pilot standing still in hardcore, on a machine that may be slow. */
const LONG = { seconds: 150 }

const inputs = (said: ReadonlyArray<ClientMessage>) => said.filter((message): message is Extract<ClientMessage, { t: "input" }> => message.t === "input")

prove("with the run server itself: a guest cut off mid-run is back in the same run by itself, and its inputs are that run's", async (context) => {
  const { guest, code } = await together(context)
  await guest.page.waitForFunction(() => ((Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.time ?? 0) > 0.3)
  assert.ok(inputs(guest.said).length > 0)
  assert.ok(inputs(guest.said).every((message) => message.run === 1), "the server numbered the run, and every input says so")

  const before = guest.said.length
  guest.line.cut()
  await guest.page.waitForFunction(() => document.body.dataset.mode === "playing" && document.querySelector('[data-act="rejoin"]') === null)
  await expectSoon(() => guest.line.sockets === 2)
  // An input or two may still have been on their way when the line was cut.
  assert.deepEqual(guest.said.slice(before).find((message) => message.t !== "input"), { t: "join", code, name: "Guest" })
  assert.equal(guest.heard.filter((message) => message.t === "started").at(-1)?.run, 1, "the same run, not a new one")
  // The world goes on for the guest, and what they do reaches it again.
  const then = await clock(guest.page)
  await guest.page.waitForFunction((time) => ((Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.time ?? 0) > time + 0.3, then)
  const back = guest.said.findIndex((message, i) => i >= before && message.t === "join")
  await expectSoon(() => inputs(guest.said.slice(back)).length > 0)
  assert.ok(inputs(guest.said.slice(back)).every((message) => message.run === 1))
  assert.equal(new URL(guest.page.url()).searchParams.get("run"), code)
})

prove("with the run server itself: everyone drops, the guest comes back alone, and is the one who starts the next run", async (context) => {
  const { host, guest } = await together(context, true)
  // The host never returns; the guest's own tries get through again.
  host.line.down = true
  host.line.cut()
  guest.line.cut()
  await guest.page.waitForFunction(() => document.body.dataset.mode === "playing" && document.querySelector('[data-act="rejoin"]') === null)
  // Hardcore and standing still: the run is lost before long, and the results are the guest's to act on.
  await guest.page.waitForSelector('body[data-mode="over"] [data-act="mstart"]', { timeout: 90000 * patience })
  assert.equal(await phase(guest.page), "dead")
  await guest.page.locator('[data-act="mstart"]').click()
  await guest.page.waitForSelector('body[data-mode="playing"]')
  await expectSoon(() => guest.heard.filter((message) => message.t === "started").at(-1)?.run === 2)
  await guest.page.locator("body").press("p")
  await guest.page.locator('[data-act="leave"]').click()
  await host.page.locator('[data-act="menu"]').click()
}, LONG)

prove("with the run server itself: a run that ended while the guest was away is shown to them when they are back", async (context) => {
  const { host, guest } = await together(context, true)
  guest.line.down = true
  guest.line.cut()
  await guest.page.waitForSelector('body[data-mode="over"] [data-act="rejoin"]')
  // The host alone, standing still in hardcore, does not last.
  await host.page.waitForSelector('body[data-mode="over"] [data-act="mstart"]', { timeout: 90000 * patience })
  guest.line.down = false
  // By hand if the button is still there: the page's own next try may have got through first.
  await guest.page.evaluate(() => document.querySelector<HTMLButtonElement>('[data-act="rejoin"]')?.click())
  await guest.page.waitForSelector('body[data-mode="over"] [data-over-actions] .waiting', { timeout: 30000 * patience }).catch(async (error: unknown) => {
    // Said with the failure: which screen the guest was left on, and what the server last told them.
    const screen = await guest.page.evaluate(() => `${document.body.dataset.mode}: ${document.querySelector("#overlay")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 160)}`)
    const told = guest.heard.filter((message) => message.t !== "frame").slice(-4).map((message) => message.t === "room" ? `room ${message.room.state} host ${message.room.host} you ${message.you}` : JSON.stringify(message))
    throw new Error(`${String(error)}\nthe guest was on ${screen}\nlast heard: ${told.join(" | ")}; frames ${guest.heard.filter((message) => message.t === "frame").length}; sockets ${guest.line.sockets}`)
  })
  assert.equal(await phase(guest.page), "dead")
  const last = guest.heard.filter((message) => message.t === "frame").at(-1)
  assert.equal(last?.view.run.phase, "dead", "the final frame came with the seat")
  await guest.page.locator('[data-act="leave"]').click()
  await host.page.locator('[data-act="leave"]').click()
}, LONG)

/** Waits for something this script itself observes. */
async function expectSoon(seen: () => boolean, within = 10000 * patience): Promise<void> {
  const until = Date.now() + within
  while (!seen()) {
    assert.ok(Date.now() < until, "not seen in time")
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}
