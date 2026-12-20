// A full rematch loop through the real menu. No debug unlocks or state changes.
import assert from "node:assert/strict"
import { check, expected, gameUrl, launch, playing, watch } from "./browser.ts"

const browser = await launch()
try {
  const page = watch(await browser.newPage({ viewport: { width: 1100, height: 720 } }), "lab")
  // Hold the 3D bundle until after the player selects the duel.
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  if (expected === "three") {
    await page.route("**/host/glacier.ts*", async route => {
      await gate
      await route.continue()
    })
  }
  await page.goto(gameUrl("lang=it"))
  await page.locator("[data-archive]").click()
  const practice = page.locator("[data-practice]")
  await page.keyboard.press("ArrowRight")
  assert.equal(await practice.count(), 0)
  await page.keyboard.press("ArrowLeft")
  const enter = async () => {
    await playing(page, "glacier")
    await page.waitForFunction(() => Reflect.get(window, "__bugKiller").view()?.run.phase === "boss")
    assert.equal(await page.locator("#overlay").isVisible(), false)
    await check(page, "duel")
    if (expected === "three") {
      assert.equal(await page.evaluate(() => Reflect.get(window, "__glacierStats")?.bossModel), "baku")
    }
  }
  await practice.click()
  if (expected === "three") {
    await page.locator('.lab-result [role="status"]').waitFor()
    release()
  }
  await enter()
  await page.mouse.move(550, 20)
  await page.mouse.down()
  for (const [second, key] of [[2, "q"], [5, "s"], [8, "e"]] as const) {
    await page.waitForFunction(t => Reflect.get(window, "__bugKiller").view().run.time >= t, second, { timeout: 60000 })
    if (key === "s") {
      await page.keyboard.down("s")
      await page.keyboard.press("Space")
      await page.waitForFunction(() => Reflect.get(window, "__bugKiller").view().player.dashCooldown > 0)
      await page.keyboard.up("s")
    } else await page.keyboard.press(key)
  }
  await page.locator(".lab-result").waitFor({ timeout: 60000 })
  await page.mouse.up()
  const result = await page.locator(".lab-finish strong").innerText()
  assert.match(result, /^\d+:\d{2}\.\d{2}$/)
  assert.equal(await page.evaluate(() => localStorage.getItem("bugkiller:progress")), null)
  await page.keyboard.press("r")
  await enter()
  await page.keyboard.press("Escape")
  await page.locator('[data-act="archive"]').click()
  await practice.waitFor()
  assert.ok((await page.locator(".archive-lab").innerText()).includes(result))
  await page.keyboard.press("Escape")
  await page.locator("[data-hardcore]").click()
  await page.locator("[data-archive]").click()
  assert.ok(!(await page.locator(".archive-lab").innerText()).includes(result))
  await check(page, "rematch")
  console.log("Boss Lab passed")
} finally {
  await browser.close()
}
