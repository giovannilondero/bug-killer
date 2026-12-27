// What the behaviour cases share: the run server played by the script (`routeWebSocket`), a guest page joined to
// its run, what the page shows and what it stored. A case file calls `prove` at its top level; `bench/qa/behaviour.ts` runs them.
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
    await reached(page, "waves")
  }
  return { page, send, start, hang: () => route!.close() }
}

export const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as { unlocked?: number; best?: Record<string, number>; badges?: string[] } | null, STORED)
export const me = (page: Page) => page.evaluate(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()!.player!)

/** The screen draws a frame in this phase: everything the server said up to that frame has been heard. */
export const reached = async (page: Page, phase: Phase): Promise<void> => {
  await page.waitForFunction((wanted) => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()?.run.phase === wanted, phase)
}

/** The run's own clock, in seconds: it stands still on a briefing and on a solo pause. */
export const clock = (page: Page) => page.evaluate(() => (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()!.run.time)

/**
 * The developer as soon as the run has gone on for a few steps past `time`: whatever was pressed before has had its
 * effect. Read in the page at that very moment, before a dash can cool down: start waiting before the key that lets
 * the run go on (`Promise.all`).
 */
export const playedOn = async (page: Page, time: number) => {
  const player = await page.waitForFunction((from) => {
    const view = (Reflect.get(window, "__bugKiller") as { view: () => View | null }).view()
    return view?.player && view.run.time > from + 0.1 ? structuredClone(view.player) : null
  }, time)
  return (await player.jsonValue())!
}

/** Clicks the briefing until the run begins: it ignores clicks at first, in case they are the second half of a double click on Play. */
export const begin = async (page: Page): Promise<void> => {
  await page.waitForSelector(".intro")
  while (await page.evaluate(() => document.body.dataset.mode === "intro")) await page.locator(".intro").click()
  await page.waitForSelector('body[data-mode="playing"]')
}

export interface Expectations {
  /** Errors the page may log because of what the case does to it, matched against `<page name>: …` or `<page name> console: …`. Any other error fails the case. */
  readonly expects?: ReadonlyArray<RegExp>
  /** How long the case may take before it fails; a minute unless said otherwise. */
  readonly seconds?: number
}
export interface Case extends Expectations {
  readonly name: string
  readonly body: (context: BrowserContext) => Promise<void>
}
export const cases: Array<Case> = []
/** Each case on its own, in a browser context of its own, so that one that fails does not hide the others. */
export const prove = (name: string, body: (context: BrowserContext) => Promise<void>, expectations: Expectations = {}): void => {
  cases.push({ ...expectations, name, body })
}
