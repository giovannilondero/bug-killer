// What the behaviour cases share: the run server played by the script (`routeWebSocket`), a guest page joined to
// its run, and what the page stored. A case file calls `prove` at its top level; `bench/qa/behaviour.ts` runs them.
import assert from "node:assert/strict"
import type { BrowserContext, Page, WebSocketRoute } from "playwright-core"
import { levels } from "../../../src/content/levels.ts"
import type { ServerMessage } from "../../../src/net/protocol.ts"
import type { Phase } from "../../../src/sim/schema.ts"
import { createSimulation, idleInput } from "../../../src/sim/simulation.ts"
import type { View } from "../../../src/sim/simulation.ts"
import { gameUrl, watch } from "../browser.ts"

export const STORED = "bugkiller:progress"
export const party = [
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

/** The first view of sprint 1 played by `party`, as the run server would send it. */
export const firstView = first

/** What the run server says, as `src/server/rooms.ts` does: the guest is seat 1 of sprint 1. */
export const said = {
  room: (state: "lobby" | "playing"): ServerMessage => ({
    t: "room",
    room: { code: "RUN-1234", state, level: "glacier", hardcore: false, arena: "normal", host: 0, members: party.map((member) => ({ ...member, connected: true })) },
    you: 1
  }),
  started: { t: "started", level: "glacier", arena: "normal", locale: "en", you: 1 } satisfies ServerMessage,
  frame: (step: number, phase: Phase, hardcore = false): ServerMessage => ({ t: "frame", step, ack: -1, view: { ...first, hardcore, run: { ...first.run, phase } }, fx: [], chat: [] })
}

/** A page that joined the run of this script, in the lobby; `send` says something to it, `hang` closes its socket. */
export const guest = async (context: BrowserContext, name: string) => {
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

export const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as { unlocked?: number; best?: Record<string, number>; badges?: string[] } | null, STORED)
export const me = (page: Page) => page.evaluate(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()!.player!)

export interface Case {
  readonly name: string
  readonly body: (context: BrowserContext) => Promise<void>
}
export const cases: Array<Case> = []
/** Each case on its own, in a browser context of its own, so that one that fails does not hide the others. */
export const prove = (name: string, body: (context: BrowserContext) => Promise<void>): void => {
  cases.push({ name, body })
}
