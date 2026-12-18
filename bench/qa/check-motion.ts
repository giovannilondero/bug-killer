// Motion QA: replays movement and direction changes at mixed refresh rates through the real game loop,
// checking the player moves at constant speed and never steps back on screen. Start the game first.
// Usage: node bench/qa/check-motion.ts   (see browser.ts for env)
import assert from "node:assert/strict"
import { PLAYER } from "../../src/sim/constants.ts"
import { check, gameUrl, launch, playing, watch } from "./browser.ts"

const browser = await launch()
try {
  const page = watch(await browser.newPage({ viewport: { width: 1280, height: 720 } }), "motion")
  await page.goto(gameUrl())
  await page.locator('[data-level="0"]').click()
  await page.waitForSelector(".intro")
  await page.waitForTimeout(550)
  await page.locator(".intro").click()
  await playing(page, "glacier")
  await page.keyboard.down("d")
  const samples = await page.evaluate(async () => {
    const game = Reflect.get(window, "__bugKiller")
    const raf = window.requestAnimationFrame.bind(window)
    // Take over scheduled frames and supply deterministic presentation times.
    const queued: FrameRequestCallback[] = []
    window.requestAnimationFrame = (callback) => queued.push(callback)
    const start = await new Promise<number>((resolve) => raf(resolve))
    const result: Array<{ x: number; y: number; dt: number; sx: number; sy: number }> = []
    let now = start
    for (const [part, hz] of [120, 144, 60, 90, 60, 144, 120, 90].entries()) {
      if (part === 4 || part === 6) {
        const release = part === 4 ? "d" : "a"
        const press = part === 4 ? "a" : "w"
        window.dispatchEvent(new KeyboardEvent("keyup", { key: release, code: "Key" + release.toUpperCase() }))
        window.dispatchEvent(new KeyboardEvent("keydown", { key: press, code: "Key" + press.toUpperCase() }))
      }
      for (let i = 0; i < 16; i++) {
        const dt = 1000 / hz
        now += dt
        for (const callback of queued.splice(0)) callback(now)
        const { x, y } = game.view().player.position
        const { x: cx, y: cy, scale } = game.camera
        result.push({ x, y, dt, sx: (x - cx) * scale, sy: (y - cy) * scale })
      }
    }
    return result
  })
  await check(page, "motion")
  // Allow the ticks around each turn; every later frame must move at the intended speed.
  for (const [start, end, dx, dy] of [[0, 64, 1, 0], [64, 96, -1, 0], [96, 128, 0, -1]] as const) {
    const moving = samples.slice(start + 6, end)
    const previous = (i: number) => samples[start + i + 5]!
    const repeated = moving.filter(({ x, y }, i) => x === previous(i).x && y === previous(i).y)
    const backwards = moving.filter(({ sx, sy }, i) => dx * (sx - previous(i).sx) + dy * (sy - previous(i).sy) < -0.01)
    console.log({ dx, dy, frames: moving.length, repeated: repeated.length, backwards: backwards.length })
    assert.equal(repeated.length, 0)
    assert.equal(backwards.length, 0)
    for (const [i, { x, y, dt }] of moving.entries()) {
      const expected = (PLAYER.speed * dt) / 1000
      assert.ok(Math.abs(x - previous(i).x - dx * expected) < 0.001, "unexpected horizontal speed")
      assert.ok(Math.abs(y - previous(i).y - dy * expected) < 0.001, "unexpected vertical speed")
    }
  }
  console.log("motion passed")
} finally {
  await browser.close()
}
