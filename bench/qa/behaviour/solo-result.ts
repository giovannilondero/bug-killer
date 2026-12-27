// A run played alone is over the moment it ends: what it won is kept then, whatever the player does before the
// results are shown, and the results show the run as it ended, not what went on burning after it.
import assert from "node:assert/strict"
import type { BrowserContext, Page } from "playwright-core"
import { bonusLevels, endlessLevel, levels } from "../../../src/content/levels.ts"
import type { Phase } from "../../../src/sim/schema.ts"
import type { View } from "../../../src/sim/simulation.ts"
import { check, gameUrl, patience, playing, watch } from "../browser.ts"
import { prove, stored, STORED } from "./harness.ts"

interface Hook {
  readonly view: () => View | null
  readonly burn: () => void
  readonly faint: () => void
}

const LAB = `bugkiller:lab:${levels[0]!.boss.pattern}:normal`
const lab = (page: Page) => page.evaluate((key) => localStorage.getItem(key), LAB)
const live = (page: Page) => page.evaluate(() => (Reflect.get(window, "__bugKiller") as Hook).view()!.run)
const points = async (page: Page) => Number((await page.locator(".stats b").first().innerText()).replace(/\D/g, ""))

/** The menu, with `saved` as what this browser has already won. */
const menu = async (context: BrowserContext, name: string, saved?: object) => {
  const page = watch(await context.newPage(), name)
  // A whole run is played: a small screen is quicker to draw without a GPU.
  await page.setViewportSize({ width: 800, height: 450 })
  if (saved) await context.addInitScript(([key, value]) => localStorage.getItem(key!) ?? localStorage.setItem(key!, value!), [STORED, JSON.stringify(saved)])
  await page.goto(gameUrl("lang=en"))
  await page.waitForSelector("[data-play]")
  return page
}

/** Past the briefing, which ignores a click that comes too soon after the one that opened it. */
const begin = async (page: Page, levelId: string) => {
  await page.waitForSelector(".intro")
  await page.waitForFunction(() => {
    document.querySelector<HTMLElement>(".intro")?.click()
    return document.body.dataset.mode === "playing"
  })
  await playing(page, levelId)
}

/** Burns every ticket and the boss as they come, until the run is cleared; with `pause`, P is pressed that very instant. Returns the run as it was then. */
const clear = async (page: Page, pause: boolean) => {
  const run = await page.waitForFunction((pause) => {
    const { view, burn } = Reflect.get(window, "__bugKiller") as Hook
    const run = view()!.run
    if (run.phase !== "cleared") {
      burn()
      return null
    }
    if (pause) window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", code: "KeyP" }))
    return run
  }, pause, { timeout: 60000 * patience })
  return (await run.jsonValue())!
}

/** Has a few bugs fixed, then the developer faints; with `pause`, P is pressed as the run ends. Returns the run as it was then. */
const lose = async (page: Page, pause: boolean) => {
  await page.waitForFunction(() => {
    const { view, burn } = Reflect.get(window, "__bugKiller") as Hook
    if (view()!.run.score > 0) return true
    burn()
    return false
  })
  // Someone must be left on the field to go on burning.
  await page.waitForFunction(() => {
    const { view, faint } = Reflect.get(window, "__bugKiller") as Hook
    if (view()!.bugs.length === 0) return false
    faint()
    return true
  })
  const run = await page.waitForFunction((pause) => {
    const run = (Reflect.get(window, "__bugKiller") as Hook).view()!.run
    if (run.phase !== "dead") return null
    if (pause) window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", code: "KeyP" }))
    return run
  }, pause)
  return (await run.jsonValue())!
}

/** From the pause that came before the results, back to the menu. */
const leave = async (page: Page) => {
  await page.waitForSelector('body[data-mode="paused"]')
  await page.locator('[data-act="menu"]').click()
  await page.waitForSelector("[data-play]")
}

const ended = (run: { readonly phase: Phase; readonly score: number }, phase: Phase) => {
  assert.equal(run.phase, phase)
  assert.ok(run.score > 0, "the run ended with a score")
}

prove("a sprint cleared alone is kept when the player pauses and leaves before the results", async (context) => {
  const page = await menu(context, "sprint left")
  await page.locator("[data-play]").click()
  await begin(page, levels[0]!.id)
  const run = await clear(page, true)
  ended(run, "cleared")
  await leave(page)
  assert.deepEqual(await stored(page), { unlocked: 2, best: { [levels[0]!.id]: run.score } })
  await check(page)
})

prove("and when they restart it instead, which is then a run of its own", async (context) => {
  const page = await menu(context, "sprint restarted")
  await page.locator("[data-play]").click()
  await begin(page, levels[0]!.id)
  const run = await clear(page, true)
  await page.waitForSelector('body[data-mode="paused"]')
  await page.locator('[data-act="restart"]').click()
  await begin(page, levels[0]!.id)
  assert.deepEqual(await stored(page), { unlocked: 2, best: { [levels[0]!.id]: run.score } })
  // The new run ends its own way: its results are not the first one's.
  const second = await lose(page, false)
  await page.waitForSelector('body[data-mode="over"] .lose')
  assert.equal(await points(page), second.score)
  assert.deepEqual(await stored(page), { unlocked: 2, best: { [levels[0]!.id]: run.score } })
})

prove("a bonus level cleared alone is kept the same way", async (context) => {
  const bonus = bonusLevels[0]!
  const page = await menu(context, "bonus left", { unlocked: 4, best: {} })
  await page.locator('[data-mode-tab="bonus"]').click()
  await page.locator(".level.bonus").first().click()
  await begin(page, bonus.id)
  const run = await clear(page, true)
  ended(run, "cleared")
  await leave(page)
  assert.deepEqual(await stored(page), { unlocked: 4, best: { [bonus.id]: run.score } })
})

prove("an Endless record is kept the same way", async (context) => {
  const page = await menu(context, "endless left")
  await page.locator('[data-mode-tab="endless"]').click()
  await page.locator(".level.endless").click()
  await begin(page, endlessLevel.id)
  const run = await lose(page, true)
  ended(run, "dead")
  await leave(page)
  assert.deepEqual(await stored(page), { unlocked: 1, best: { endless: run.score } })
})

prove("and so is a Boss Lab time", async (context) => {
  const page = await menu(context, "lab left")
  await page.locator("[data-archive]").click()
  await page.locator("[data-practice]").click()
  await playing(page, levels[0]!.id)
  ended(await clear(page, true), "cleared")
  await leave(page)
  assert.ok(Number(await lab(page)) > 0, "the time is stored")
  assert.equal(await stored(page), null, "practice is not progress")
})

prove("the results show the score the run ended with, and so does the record, whatever burns afterwards", async (context) => {
  const page = await menu(context, "burning on")
  await page.locator('[data-mode-tab="endless"]').click()
  await page.locator(".level.endless").click()
  await begin(page, endlessLevel.id)
  const run = await lose(page, false)
  ended(run, "dead")
  await page.evaluate(() => (Reflect.get(window, "__bugKiller") as Hook).burn())
  await page.waitForSelector('body[data-mode="over"] .lose')
  assert.ok((await live(page)).score > run.score, "the live score did rise after the end")
  assert.equal(await points(page), run.score)
  assert.equal(await page.locator(".panel p b").count(), 1, "and it is said to be a record")
  assert.deepEqual(await stored(page), { unlocked: 1, best: { endless: run.score } })
})

prove("a win is credited once: the results add nothing to what its last moment decided", async (context) => {
  const page = await menu(context, "credited once")
  // Every time the progress is written, from the start of the run to its results.
  await page.evaluate((key) => {
    const writes: Array<string> = []
    Reflect.set(window, "__writes", writes)
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name === key) writes.push(value)
      setItem.call(this, name, value)
    }
  }, STORED)
  await page.locator("[data-play]").click()
  await begin(page, levels[0]!.id)
  const run = await clear(page, false)
  const won = { unlocked: 2, best: { [levels[0]!.id]: run.score } }
  assert.equal(await page.evaluate(() => document.body.dataset.mode), "playing", "the results are still to come")
  assert.deepEqual(await stored(page), won)
  await page.waitForSelector('body[data-mode="over"] .win')
  assert.equal(await points(page), run.score)
  assert.deepEqual(await stored(page), won)
  assert.equal(await page.evaluate(() => (Reflect.get(window, "__writes") as Array<string>).length), 1)
  await check(page)
})
