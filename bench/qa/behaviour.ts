// What a player keeps whatever the screen was doing: a sprint cleared together, what another tab won, and a run that
// starts without the dash or the bomb of a key pressed before it. The run server is played by this script
// (`routeWebSocket`), so a clear takes a message, not a sprint. Start the game (pnpm dev, or set BASE_URL).
// The cases live in `bench/qa/behaviour/`, one file per subject: every file there but `harness.ts` is run.
// Usage: node bench/qa/behaviour.ts [words]   (see browser.ts for env; with words, only the files and cases naming one)
import { readdirSync } from "node:fs"
import { launch } from "./browser.ts"
import { cases } from "./behaviour/harness.ts"

const only = process.argv.slice(2).map((word) => word.toLowerCase())
const wanted = (text: string) => only.length === 0 || only.some((word) => text.toLowerCase().includes(word))
const origin = new Map<string, string>()
for (const file of readdirSync(new URL("./behaviour/", import.meta.url)).filter((name) => name.endsWith(".ts") && name !== "harness.ts").sort()) {
  const before = cases.length
  await import(`./behaviour/${file}`)
  for (const { name } of cases.slice(before)) origin.set(name, file)
}
const chosen = cases.filter(({ name }) => wanted(name) || wanted(origin.get(name) ?? ""))

const browser = await launch()
const failed: string[] = []
try {
  for (const { name, body } of chosen) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    try {
      await body(context)
      console.log(`ok    ${name}`)
    } catch (error) {
      failed.push(name)
      console.log(`FAIL  ${name}\n      ${String(error instanceof Error ? error.message : error).split("\n").slice(0, 6).join("\n      ")}`)
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
if (chosen.length === 0) {
  console.log("behaviour QA: no case matches")
  process.exit(1)
}
if (failed.length > 0) {
  console.log(`behaviour QA: ${failed.length} of ${chosen.length} failed`)
  process.exit(1)
}
console.log(`behaviour QA ok (${chosen.length} cases)`)
