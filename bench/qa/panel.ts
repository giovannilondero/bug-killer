import assert from "node:assert/strict"
import { base, errors, launch, watch } from "./browser.ts"

const browser = await launch()
try {
  for (const mobile of [false, true]) {
    const page = watch(await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
      reducedMotion: "reduce"
    }), "results")
    if (mobile) await page.addInitScript(() => {
      Object.defineProperty(window, "WebGL2RenderingContext", { value: undefined })
      const get = HTMLCanvasElement.prototype.getContext
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          return type.startsWith("webgl") ? null : Reflect.apply(get, this, [type, ...args])
        }
      })
    })
    await page.goto(base + "bench/?workload=combat&bugs=60&frames=40&warmup=5&panel=1")
    const panel = page.locator(".bench-panel")
    await panel.waitFor()
    const result = await page.evaluate(() => Reflect.get(window, "__bench"))
    assert.equal(result.renderer, mobile ? "canvas" : "three")
    assert.equal(result.valid, true)
    assert.equal(result.workload, "combat")
    assert.equal(result.samples.interval.length, 40)
    assert.equal(result.calls !== null, !mobile)
    assert.ok(result.idleMs > 0)
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth))
    if (process.argv[2]) await page.screenshot({ path: process.argv[2] + "/" + result.renderer + "-panel.png" })
    await page.getByLabel("Hide results").click()
    await page.getByLabel("Show results").click()
    await page.getByLabel("Workload").selectOption("crowd")
    await page.getByLabel("Bug count").selectOption("300")
    await page.getByText("Rerun").click()
    await page.waitForFunction(() => Reflect.get(window, "__bench")?.bugs === 300)
    assert.equal(await page.evaluate(() => Reflect.get(window, "__bench").workload), "crowd")
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log("Combat and crowd results, rerun and mobile Canvas fallback passed")
} finally {
  await browser.close()
}
