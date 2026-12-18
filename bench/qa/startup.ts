// Use a production preview. Each run gets a fresh Chromium process, HTTP
// cache and GPU process. Compare identical hardware with and without 4× CPU throttling.
import { check, expected, gameUrl, launch, watch } from "./browser.ts"

for (const rate of [1, 4]) {
  for (let i = 0; i < Number(process.env.REPEAT ?? 3); i++) {
    const browser = await launch()
    try {
      const page = watch(await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 }), "startup")
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("Emulation.setCPUThrottlingRate", { rate })
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector("#game[data-renderer]")) return
          performance.mark("attached")
          observer.disconnect()
        })
        observer.observe(document, { subtree: true, attributes: true, attributeFilter: ["data-renderer"] })
        const tasks: number[] = []
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) tasks.push(entry.duration)
        }).observe({ type: "longtask", buffered: true })
        Object.assign(window, { tasks })
      })
      await page.goto(gameUrl("lang=it"), { waitUntil: "domcontentloaded" })
      await check(page, "menu")
      if (expected === "three") await page.waitForFunction(() => performance.getEntriesByName("glacier:warm").length > 0)
      await page.waitForTimeout(100)
      const menu = await page.evaluate(() => {
        const tasks: number[] = Reflect.get(window, "tasks")
        const warm = performance.getEntriesByName("glacier:warm")[0]
        return {
          paint: Math.round(performance.getEntriesByName("first-contentful-paint")[0]!.startTime),
          attached: Math.round(performance.getEntriesByName("attached")[0]!.startTime),
          warm: warm ? Math.round(warm.startTime) : null,
          blocking: tasks.reduce((sum, ms) => sum + ms - 50, 0),
          tasks
        }
      })
      await page.locator("[data-play]").click()
      await page.waitForSelector(".intro")
      await page.waitForTimeout(600)
      await page.locator(".intro").click()
      await page.waitForSelector('body[data-mode="playing"]')
      await page.mouse.move(900, 320)
      await page.mouse.down()
      await page.keyboard.down("d")
      const play = await page.evaluate(async () => {
        const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve))
        const intervals: number[] = []
        let last = await frame()
        while (intervals.length < 60) {
          const now = await frame()
          intervals.push(now - last)
          last = now
        }
        return { max: +Math.max(...intervals).toFixed(2), over25: intervals.filter(ms => ms > 25).length }
      })
      await check(page, "first sprint")
      console.log(JSON.stringify({ rate, ...menu, play }))
    } finally {
      await browser.close()
    }
  }
}
