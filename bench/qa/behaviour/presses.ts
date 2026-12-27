// Keys pressed on a briefing or a pause are not the run's first moves.
import assert from "node:assert/strict"
import { levels } from "../../../src/content/levels.ts"
import { PLAYER } from "../../../src/sim/constants.ts"
import type { View } from "../../../src/sim/simulation.ts"
import { gameUrl, playing, watch } from "../browser.ts"
import { me, prove } from "./harness.ts"

prove("the key that starts a sprint from its briefing is not its first dash, nor its first bomb", async (context) => {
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

prove("keys pressed while paused do nothing when the run goes on", async (context) => {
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
