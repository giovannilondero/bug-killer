// Shared setup for the browser QA scripts. Env: BASE_URL (default http://localhost:5199/),
// CHROMIUM_PATH, HEADLESS=1 (headless Chromium with SwiftShader WebGL, for Linux without a GPU),
// RENDERER=canvas (adds ?renderer=canvas and expects the Canvas 2D fallback instead of "three").
import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import type { Browser, Page } from "playwright-core"

export const base = new URL("/", process.env.BASE_URL ?? "http://localhost:5199/").href
export const expected = process.env.RENDERER === "canvas" ? "canvas" : "three"
const headless = process.env.HEADLESS === "1"

/** The game URL with the chosen renderer and any extra query. */
export const gameUrl = (query = ""): string => {
  const url = new URL(base)
  for (const [key, value] of new URLSearchParams(query)) url.searchParams.set(key, value)
  if (expected === "canvas") url.searchParams.set("renderer", "canvas")
  return url.href
}

export const launch = (): Promise<Browser> =>
  chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(),
    headless,
    args: headless ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : []
  })

/**
 * How many times longer than here everything may take: a hosted CI runner draws without a GPU on a couple of
 * cores, and what takes a second on a desk takes several there. Every limit on a wait is multiplied by it.
 */
export const patience = Math.max(1, Number(process.env.QA_PATIENCE) || 1)

export const errors: string[] = []
/** Errors that are part of what a script does to the page (a refused socket, say): `watch` leaves them out. */
export const tolerated: RegExp[] = []
const report = (error: string) => {
  if (!tolerated.some((pattern) => pattern.test(error))) errors.push(error)
}

/** Collects uncaught errors and console errors from the page. */
export const watch = (page: Page, name: string): Page => {
  page.setDefaultTimeout(15000 * patience)
  page.on("pageerror", (e) => report(`${name}: ${e.message}`))
  page.on("console", (m) => {
    if (m.type() === "error") report(`${name} console: ${m.text()}`)
  })
  return page
}

/** No errors so far and the game canvas is drawn by the expected renderer. */
export const check = async (page: Page, what = ""): Promise<void> => {
  await page.waitForSelector("#game[data-renderer]", { state: "attached" })
  assert.deepEqual(errors, [], what)
  assert.equal(await page.locator("#game").evaluate((el) => (el as HTMLElement).dataset.renderer), expected, what)
}

/** Waits for the game's own view of the given level. */
export const playing = async (page: Page, levelId: string): Promise<void> => {
  await page.waitForSelector('body[data-mode="playing"]')
  await page.waitForFunction((id) => Reflect.get(window, "__bugKiller").view()?.level.id === id, levelId)
}
