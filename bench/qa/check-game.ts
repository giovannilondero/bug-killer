// Gameplay QA for the Glacier 3D renderer: menu selection, every level, LAN co-op, touch and the
// saved fixture scenes. Start the game (pnpm dev, or set BASE_URL) and run `node bench/fixtures.ts` first.
// Usage: node bench/qa/check-game.ts [screenshot dir]   (see browser.ts for env)
import assert from "node:assert/strict"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "playwright-core"
import { bonusLevels, endlessLevel, levels } from "../../src/content/levels.ts"
import { base, check, expected, gameUrl, launch, playing, watch } from "./browser.ts"

const out = process.argv[2] ?? "/tmp/bug-killer-qa"
mkdirSync(out, { recursive: true })
const browser = await launch()
const snap = async (page: Page, name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.screenshot({ path: join(out, `${expected}-${name}.png`) })
  await check(page, name)
}
const start = async (page: Page, tap = false) => {
  await page.waitForSelector(".intro")
  await page.waitForTimeout(550)
  await (tap ? page.locator(".intro").tap() : page.locator(".intro").click())
}

try {
  const page = watch(await browser.newPage({ viewport: { width: 1440, height: 900 } }), "desktop")
  await page.goto(gameUrl("lang=it"))
  await page.waitForSelector("[data-play]")
  assert.equal(await page.locator(".stage:disabled").count(), levels.length - 1, "only the first sprint is unlocked")
  await snap(page, "menu")

  // Play button starts the first level.
  await page.locator("[data-play]").click()
  await start(page)
  await playing(page, levels[0]!.id)
  await page.waitForTimeout(1500)
  await snap(page, "first-level")
  await page.keyboard.press("p")
  await page.locator('[data-act="menu"]').click()

  // Every level, picked from its tab in the menu.
  await page.goto(gameUrl("lang=it&tutti"))
  await page.waitForSelector("[data-play]")
  for (const [i, level] of [...levels, endlessLevel, ...bonusLevels].entries()) {
    const mode = level.bonus ? "bonus" : level.endless ? "endless" : "campaign"
    await page.locator(`[data-mode-tab=${mode}]`).click()
    if (level.endless) await page.locator("[data-arena=small]").click()
    await page.locator(`[data-level="${i}"]`).click()
    await start(page)
    await playing(page, level.id)
    // Move and fire for a moment so the scene animates with live entities.
    await page.mouse.move(900, 300)
    await page.keyboard.down("d")
    await page.mouse.down()
    await page.waitForTimeout(700)
    await page.mouse.up()
    await page.keyboard.up("d")
    await snap(page, `level-${i}-${level.id}`)
    await page.keyboard.press("p")
    await page.locator('[data-act="menu"]').click()
    await page.waitForSelector("[data-play]")
  }

  // LAN co-op: host creates, guest joins via the share link, host picks Cubicles and starts.
  await page.locator("[data-multi]").click()
  await page.locator("[name=name]").fill("Ada")
  await page.locator("[data-create]").click()
  const link = await page.locator(".share code").innerText()
  assert.equal(new URL(link).origin, new URL(base).origin)
  const guest = watch(await browser.newPage({ viewport: { width: 1280, height: 768 } }), "guest")
  const guestUrl = new URL(link)
  if (expected === "canvas") guestUrl.searchParams.set("renderer", "canvas")
  await guest.goto(guestUrl.href)
  await guest.locator("[name=name]").fill("Linus")
  await guest.locator("[data-join]").click()
  await page.waitForSelector(".members li:nth-child(2)")
  const label = await page.locator("[name=level] option").filter({ hasText: "Cubicles" }).innerText()
  await page.locator("[name=level]").selectOption({ label })
  await guest.waitForFunction(() => document.querySelector(".lobby-level")?.textContent?.includes("Cubicles"))
  await snap(page, "lobby")
  await page.locator("[data-start]").click()
  for (const client of [guest, page]) {
    await client.waitForFunction(() => {
      const view = Reflect.get(window, "__bugKiller").view()
      return view?.players.length === 2 && view.level.id === "cubicles"
    })
  }
  await guest.waitForTimeout(2800)
  await snap(guest, "co-op-guest")
  await snap(page, "co-op-host")
  await page.close()
  await guest.close()

  // Touch: landscape phone, tap to play.
  const mobile = watch(await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), "touch")
  await mobile.goto(gameUrl("lang=it"))
  await mobile.waitForSelector("[data-play]")
  await snap(mobile, "touch-menu")
  await mobile.locator("[data-play]").tap()
  await start(mobile, true)
  await playing(mobile, levels[0]!.id)
  await mobile.touchscreen.tap(200, 300)
  await mobile.waitForTimeout(3000)
  await snap(mobile, "touch-game")
  await mobile.close()

  // Saved scenes from `node bench/fixtures.ts`, drawn by the bench page's ?scene= mode.
  const names = Object.keys(JSON.parse(readFileSync(new URL("../fixtures.json", import.meta.url), "utf8")) as Record<string, unknown>)
  const scene = watch(await browser.newPage({ viewport: { width: 1280, height: 720 } }), "scene")
  for (const name of names) {
    const url = new URL("bench/", base)
    url.searchParams.set("scene", name)
    if (expected === "canvas") url.searchParams.set("renderer", "canvas")
    await scene.goto(url.href)
    await scene.waitForFunction(() => Reflect.get(window, "__ready") === true)
    if (expected === "three" && name.startsWith("boss-")) {
      assert.equal(await scene.evaluate(() => Reflect.get(window, "__glacierStats")?.bossModel), "baku", name)
    }
    await snap(scene, `scene-${name}`)
  }
  console.log(`${expected}: menu, ${levels.length + 1 + bonusLevels.length} levels, co-op, touch and ${names.length} scenes passed; screenshots in ${out}`)
} finally {
  await browser.close()
}
