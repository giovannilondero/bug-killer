import assert from "node:assert/strict"
import type { BrowserContext } from "playwright-core"
import { guest, prove, said } from "./harness.ts"

const italianRun = async (context: BrowserContext) => {
  await context.addInitScript(() => localStorage.setItem("bugkiller:lang", "en"))
  const { page, send, hang } = await guest(context, "run language")
  const language = async (lang: string) => {
    assert.deepEqual(await page.evaluate(() => [document.documentElement.lang, localStorage.getItem("bugkiller:lang")]), [lang, "en"])
  }
  await language("en")
  send({ ...said.started, locale: "it" }, said.room("playing"), said.frame(0, "waves"))
  await page.waitForSelector('body[data-mode="playing"]')
  return { page, send, hang, language }
}

prove("an English guest sees Italian chat, pause and results, then an English menu and solo sprint", async (context) => {
  const { page, send, language } = await italianRun(context)
  await language("it")
  assert.equal(await page.locator(".chat-members").textContent(), "5 membri")
  assert.equal(await page.locator(".touch-bar button").last().getAttribute("aria-label"), "Schermo intero")
  await page.keyboard.press("p")
  assert.equal(await page.locator('[data-act="resume"]').innerText(), "Riprendi")
  await page.keyboard.press("p")
  send(said.frame(2, "cleared"), said.room("lobby"))
  await page.waitForSelector(".win")
  await language("it")
  assert.match(await page.locator(".win").innerText(), /Sprint chiuso/)
  assert.equal(await page.locator('[data-act="leave"]').innerText(), "Esci dalla run")
  await page.locator('[data-act="leave"]').click()
  await page.waitForSelector("[data-play]")
  await language("en")
  assert.match(await page.locator("[data-play]").innerText(), /Play/i)
  await page.locator("[data-play]").click()
  await page.waitForSelector(".intro")
  await page.keyboard.press("Enter")
  await page.waitForSelector('body[data-mode="playing"]')
  await language("en")
  assert.equal(await page.locator(".chat-members").textContent(), "5 members")
  assert.equal(await page.locator(".touch-bar button").last().getAttribute("aria-label"), "Fullscreen")
})

prove("an English guest gets recovery instructions and the lobby back in English", async (context) => {
  const { page, hang, language } = await italianRun(context)
  await language("it")
  await hang()
  await page.waitForSelector('[data-act="rejoin"]')
  await language("en")
  await page.waitForSelector(".lobby")
  await language("en")
  assert.equal(await page.locator("[data-leave]").innerText(), "Leave the run")
})
