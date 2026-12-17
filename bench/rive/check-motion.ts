// Run with pnpm dev. Replay movement and direction changes at high refresh rates through the real game loop.
import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import { PLAYER } from "../../src/sim/constants.ts"

const base = new URL("/", process.env.BENCH_URL ?? "http://127.0.0.1:5199/bench/")
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(), headless: false })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(base.href)
  await page.locator('[data-level="0"]').click()
  await page.waitForTimeout(500)
  await page.locator(".intro").click()
  await page.waitForSelector('body[data-mode="playing"]')
  await page.keyboard.down("d")
  const samples = await page.evaluate(async () => {
    const game = Reflect.get(window, "__bugKiller")
    const raf = window.requestAnimationFrame
    // Take over the next scheduled frame and supply deterministic presentation times.
    const queued: FrameRequestCallback[] = []
    window.requestAnimationFrame = callback => queued.push(callback)
    const start = await new Promise<number>(resolve => raf(resolve))
    const result = []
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
  assert.equal(await page.locator("#game").getAttribute("data-renderer"), "glacier")
  // Allow the two simulation ticks surrounding a turn, plus a margin for the
  // initial key press. Every subsequent frame must move at the intended speed.
  for (const [start, end, dx, dy] of [[0, 64, 1, 0], [64, 96, -1, 0], [96, 128, 0, -1]] as const) {
    const moving = samples.slice(start + 6, end)
    const previous = (i: number) => samples[start + i + 5]!
    const repeated = moving.filter(({ x, y }, i) => x === previous(i).x && y === previous(i).y)
    const backwards = moving.filter(({ sx, sy }, i) => dx * (sx - previous(i).sx) + dy * (sy - previous(i).sy) < -.01)
    console.log({ dx, dy, frames: moving.length, repeated: repeated.length, backwards: backwards.length })
    assert.equal(repeated.length, 0)
    assert.equal(backwards.length, 0)
    for (const [i, { x, y, dt }] of moving.entries()) {
      const expected = PLAYER.speed * dt / 1000
      assert.ok(Math.abs(x - previous(i).x - dx * expected) < .001, "unexpected horizontal speed")
      assert.ok(Math.abs(y - previous(i).y - dy * expected) < .001, "unexpected vertical speed")
    }
  }
} finally {
  await browser.close()
}
