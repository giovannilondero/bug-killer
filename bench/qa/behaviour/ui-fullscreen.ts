import assert from "node:assert/strict"
import type { BrowserContext, WebSocketRoute } from "playwright-core"
import { gameUrl, watch } from "../browser.ts"
import { prove, said } from "./harness.ts"

const phone = async (context: BrowserContext) => context.browser()!.newContext({
  hasTouch: true, isMobile: true, reducedMotion: "reduce", viewport: { width: 844, height: 390 }
})

/** Record the gesture behind each request. By default the browser leaves the game windowed. */
const room = async (context: BrowserContext, host: boolean, grant = false) => {
  if (!host) await context.clock.install()
  const page = watch(await context.newPage(), "fullscreen")
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  await page.addInitScript(grant => {
    const attempts: boolean[] = []
    Reflect.set(window, "attempts", attempts)
    let current: Element | null = null
    Object.defineProperty(document, "fullscreenElement", { get: () => current })
    Element.prototype.requestFullscreen = async function () {
      attempts.push(navigator.userActivation.isActive)
      if (!grant) throw new DOMException("denied", "NotAllowedError")
      current = this
      document.dispatchEvent(new Event("fullscreenchange"))
    }
    document.exitFullscreen = async () => {
      current = null
      document.dispatchEvent(new Event("fullscreenchange"))
    }
  }, grant)
  let route: WebSocketRoute | null = null
  let joins = 0
  const you = host ? 0 : 1
  await page.routeWebSocket(/\/runs$/, ws => {
    route = ws
    ws.onMessage(data => {
      const { t } = JSON.parse(String(data)) as { t: string }
      // Leave the guest's first automatic try unanswered so the manual tap need not beat it.
      if (t === "join" && ++joins === 2) return
      if (t === "join" || t === "create") ws.send(JSON.stringify({ ...said.room("lobby"), you }))
    })
  })
  await page.goto(gameUrl("lang=en&run=RUN-1234"))
  const press = async (selector: string) => {
    const button = page.locator(selector)
    if (touch) await button.tap()
    else await button.click()
  }
  await page.locator("[name=name]").fill(host ? "Host" : "Guest")
  await press(host ? "[data-create]" : "[data-join]")
  await page.waitForSelector(".lobby")
  const attempts = () => page.evaluate(() => Reflect.get(window, "attempts") as boolean[])
  const start = async () => {
    for (const message of [{ ...said.started, you }, { ...said.room("playing"), you }, said.frame(0, "waves")]) route!.send(JSON.stringify(message))
    await page.waitForSelector('body[data-mode="playing"]')
  }
  return { page, press, attempts, start, hang: () => route!.close(), clear: () => route!.send(JSON.stringify(said.frame(2, "cleared"))) }
}

for (const host of [false, true]) {
  prove(`a touch ${host ? "host creates and starts" : "guest joins"} fullscreen on a tap, never on a server message`, async (context) => {
    const mobile = await phone(context)
    try {
      const { page, press, attempts, start, clear, hang } = await room(mobile, host)
      assert.deepEqual(await attempts(), [true])
      if (host) {
        await press("[data-start]")
        assert.deepEqual(await attempts(), [true, true])
      }
      await start()
      assert.deepEqual(await attempts(), host ? [true, true] : [true])
      if (host) {
        for (const action of ["mstart", "mnext"]) {
          clear()
          await press(`[data-act="${action}"]`)
          await start()
        }
        assert.deepEqual(await attempts(), [true, true, true, true])
      } else {
        await hang()
        await page.waitForSelector('[data-act="rejoin"][aria-busy="true"]')
        await page.clock.fastForward(61000)
        assert.deepEqual(await attempts(), [true])
        await press('[data-act="rejoin"]')
        await page.waitForSelector(".lobby")
        assert.deepEqual(await attempts(), [true, true])
      }
    } finally {
      await mobile.close()
    }
  })
}

prove("leaving fullscreen in the lobby keeps the run windowed until the player taps the fullscreen control", async (context) => {
  const mobile = await phone(context)
  try {
    const { page, press, attempts, start } = await room(mobile, true, true)
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), true)
    await page.evaluate(() => document.exitFullscreen())
    await press("[data-start]")
    await start()
    assert.deepEqual(await attempts(), [true])
    await press('[aria-label="Fullscreen"]')
    assert.deepEqual(await attempts(), [true, true])
    await press('[aria-label="Fullscreen"]')
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false)
  } finally {
    await mobile.close()
  }
})

prove("a mouse player creates and starts a run without asking for fullscreen", async (context) => {
  const { press, attempts, start } = await room(context, true)
  await press("[data-start]")
  await start()
  assert.deepEqual(await attempts(), [])
})
