/** Check resource stability on the dense moving benchmark after all pools have grown. */
import assert from "node:assert/strict"
import { base, check, expected, launch, watch } from "./browser.ts"

assert.equal(expected, "three", "the GPU soak requires Three")
const browser = await launch()
try {
  const page = watch(await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 }), "soak")
  await page.goto(new URL("bench/?bugs=3000&warmup=120&frames=100000", base).href)
  await page.waitForFunction(() => Reflect.get(window, "__glacierStats")?.triangles > 500000)
  await page.waitForTimeout(3000)
  const snapshots = await page.evaluate(async () => {
    const read = () => {
      const { geometries, textures, calls } = Reflect.get(window, "__glacierStats") as Record<string, number>
      return { geometries, textures, calls }
    }
    const result = [read()]
    for (let n = 0; n < 6; n++) {
      await new Promise(resolve => setTimeout(resolve, 10_000))
      result.push(read())
    }
    return result
  })
  await check(page, "end of 60-second soak")
  console.table(snapshots)
  const start = snapshots[0]!
  assert.ok(start.geometries && start.textures)
  for (const sample of snapshots) {
    assert.equal(sample.geometries, start.geometries)
    assert.equal(sample.textures, start.textures)
    assert.ok(sample.calls && sample.calls <= 60)
  }
} finally {
  await browser.close()
}
