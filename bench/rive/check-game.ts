// pnpm dev, then node bench/rive/check-game.ts <directory>. Isolated browser storage only.
import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright-core"
import type { Page } from "playwright-core"
import { bonusLevels, endlessLevel, levels } from "../../src/content/levels.ts"
import { palettes } from "../../src/host/palette.ts"

const out = process.argv[2] ?? "/tmp/bug-killer-glacier"
mkdirSync(out, { recursive: true })
const base = new URL("/", process.env.BENCH_URL ?? "http://127.0.0.1:5199/bench/").href
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(), headless: false })
const errors: string[] = []
function watch(page: Page) {
  page.setDefaultTimeout(15000)
  page.on("pageerror", e => errors.push(e.message))
}
async function check(page: Page) {
  assert.deepEqual(errors, [])
  assert.equal(await page.locator("#game").getAttribute("data-renderer"), "glacier")
  assert.equal(await page.evaluate(() => performance.getEntriesByType("resource").some(r => /pixi/i.test(r.name))), false)
}
async function snap(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: join(out, name + ".png"), animations: "disabled" })
  await check(page)
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  watch(page)
  await page.goto(base + "?lang=it")
  await page.waitForSelector("[data-play]")
  assert.equal(await page.locator(".stage:disabled").count(), levels.length - 1)
  await snap(page, "campaign")
  await page.goto(base + "?lang=it&tutti")
  await page.waitForSelector("[data-play]")
  await page.locator("[data-lang=en]").click()
  assert.equal(await page.locator("html").getAttribute("lang"), "en")
  await page.locator("[data-lang=it]").click()
  await page.locator("[data-hardcore]").click()
  assert.equal(await page.locator("[data-hardcore]").getAttribute("aria-pressed"), "true")
  await page.locator("[data-hardcore]").click()
  for (const [i, level] of [...levels, endlessLevel, ...bonusLevels].entries()) {
    const mode = level.bonus ? "bonus" : level.endless ? "endless" : "campaign"
    await page.locator("[data-mode-tab=" + mode + "]").click()
    if (level.endless) await page.locator("[data-arena=small]").click()
    const card = page.locator('[data-level="' + i + '"]')
    await card.hover()
    const colors = await page.locator(".title").evaluate(el => {
      const css = getComputedStyle(el)
      return ["--ice", "--jacket", "--rotation"].map(key => css.getPropertyValue(key).trim())
    })
    const hero = page.locator(".hero-boss")
    assert.equal(await hero.getAttribute("data-boss"), level.boss.pattern, level.name)
    assert.equal(await hero.isVisible(), level.id !== "glacier", level.name)
    assert.equal(await hero.evaluate(el => el.classList.contains("cycling")), !!level.endless)
    const palette = palettes[level.id]
    assert.deepEqual(colors, [level.theme.accent, palette.jacket, palette.rotation + "deg"], level.name)
    await card.click()
    await page.waitForSelector(".intro")
    await page.waitForTimeout(500)
    await page.locator(".intro").click()
    await page.waitForSelector('body[data-mode="playing"]')
    await page.waitForFunction(id => Reflect.get(window, "__bugKiller").view()?.level.id === id, level.id)
    await page.waitForTimeout(160)
    await check(page)
    await page.keyboard.press("p")
    await page.locator('[data-act="menu"]').click()
  }
  await page.locator("[data-multi]").click()
  await page.locator("[name=name]").fill("Ada")
  await page.locator("[data-create]").click()
  const url = await page.locator(".share code").innerText()
  assert.equal(new URL(url).origin, new URL(base).origin)
  const guest = await browser.newPage({ viewport: { width: 1280, height: 768 } })
  watch(guest)
  await guest.goto(url)
  await guest.locator("[name=name]").fill("Linus")
  await guest.locator("[data-join]").click()
  await page.waitForSelector(".members li:nth-child(2)")
  const label = await page.locator("[name=level] option").filter({ hasText: "Cubicles" }).innerText()
  await page.locator("[name=level]").selectOption({ label })
  await guest.waitForSelector(".lobby-level", { state: "visible" })
  await guest.waitForFunction(() => document.querySelector(".lobby-level")?.textContent?.includes("Cubicles"))
  await snap(page, "lobby")
  await page.locator("[data-start]").click()
  for (const client of [guest, page]) {
    await client.waitForFunction(() => {
      const view = Reflect.get(window, "__bugKiller").view()
      return view?.players.length === 2 && view.level.id === "cubicles"
    })
    await check(client)
  }
  await guest.waitForTimeout(2800)
  await snap(guest, "co-op")
  await page.close()
  await guest.close()

  const mobile = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, deviceScaleFactor: 2 })
  watch(mobile)
  await mobile.goto(base + "?lang=it")
  await mobile.waitForSelector("[data-play]")
  await snap(mobile, "touch-menu")
  await mobile.locator("[data-play]").tap()
  await mobile.waitForSelector(".intro")
  await mobile.waitForTimeout(550)
  await mobile.locator(".intro").tap()
  await mobile.waitForSelector('body[data-mode="playing"]')
  await mobile.waitForTimeout(3200)
  await snap(mobile, "touch-game")
  await mobile.close()

  // Render the saved simulation states with a single renderer, including every boss.
  const scene = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  watch(scene)
  await scene.route(base, route => route.fulfill({ contentType: "text/html", body: '<!doctype html><style>body{margin:0;background:#05111f}#game{width:100vw;height:100vh}</style><canvas id="game"></canvas>' }))
  await scene.goto(base)
  const names = await scene.evaluate(async () => {
    const module = "/src/host/renderer.ts"
    const { createRenderer } = await import(module) as typeof import("../../src/host/renderer.ts")
    const { renderer } = await createRenderer(document.querySelector("canvas")!)
    const fixtures = await (await fetch("/bench/fixtures.json")).json()
    Object.assign(window, { paintFixture: (id: string) => {
      const view = fixtures[id]
      renderer.draw(view, { x: 660, y: 460 }, .125)
    } })
    return Object.keys(fixtures)
  })
  for (const name of names) {
    await scene.evaluate(id => Reflect.get(window, "paintFixture")(id), name)
    await snap(scene, name)
  }
  console.log("Campaign, Endless, bonus levels, LAN lobby, two players, touch and", names.length, "saved scenes passed")
} finally {
  await browser.close()
}
