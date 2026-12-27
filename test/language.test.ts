import assert from "node:assert/strict"
import { test } from "node:test"

test("the run changes the page language and number format without writing a preference", async () => {
  const root = { lang: "" }
  const writes: string[][] = []
  Object.assign(globalThis, {
    location: { search: "?lang=it" },
    document: { documentElement: root },
    localStorage: { setItem: (key: string, value: string) => writes.push([key, value]) }
  })
  const { locale, setLocale, setRunLocale, formatNumber, t } = await import("../src/host/language.ts")
  setLocale("en")
  setRunLocale("it")
  assert.deepEqual([locale(), root.lang, t().pause.resume, formatNumber(12345)], ["it", "it", "Riprendi", "12.345"])
  setRunLocale(null)
  assert.deepEqual([locale(), root.lang, t().pause.resume, formatNumber(12345)], ["en", "en", "Resume", "12,345"])
  assert.deepEqual(writes, [["bugkiller:lang", "en"]])
})
