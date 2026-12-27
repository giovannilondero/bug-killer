// What a player keeps whatever the screen was doing: a sprint cleared together, what another tab won, and a run that
// starts without the dash or the bomb of a key pressed before it. The run server is played by this script
// (`routeWebSocket`), so a clear takes a message, not a sprint. Start the game (pnpm dev, or set BASE_URL), or let
// `--serve` start a dev server of its own, on a free port, for as long as the check lasts.
// The cases live in `bench/qa/behaviour/`, one file per subject: every file there but `harness.ts` is run.
// Usage: node bench/qa/behaviour.ts [--serve] [words]
// (see browser.ts for env; with words, only the files and cases naming one)
import { readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import type { Browser } from "playwright-core"
import { createServer } from "vite"
import type { Case } from "./behaviour/harness.ts"

const args = process.argv.slice(2)
const only = args.filter((arg) => arg !== "--serve").map((word) => word.toLowerCase())
const wanted = (text: string) => only.length === 0 || only.some((word) => text.toLowerCase().includes(word))

/** The dev server, not the built game: only there can a script read the world (`__bugKiller`). */
const serve = async () => {
  const server = await createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    logLevel: "warn",
    // A file saved during the check must not reload the page under a case. What a page logs is reported with its case.
    server: { host: "127.0.0.1", port: 0, watch: null, forwardConsole: false }
  })
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string") throw new Error("the dev server has no port")
    process.env.BASE_URL = `http://127.0.0.1:${address.port}/`
  } catch (error) {
    await server.close()
    throw error
  }
  return server
}

const CASE_SECONDS = 60

/** Rejects when `work` takes longer than a case may: closing its pages is then up to the caller. */
const within = async (seconds: number, work: Promise<void>): Promise<void> => {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`still running after ${seconds} seconds`)), seconds * 1000)
  })
  try {
    await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

const reason = (error: unknown) => String(error instanceof Error ? error.message : error).split("\n").slice(0, 6)

const run = async (): Promise<boolean> => {
  // Imported here: browser.ts reads BASE_URL as soon as it loads, and `--serve` has only just set it.
  const { errors, launch, patience, tolerated } = await import("./browser.ts")
  const { cases } = await import("./behaviour/harness.ts")
  const origin = new Map<string, string>()
  for (const file of readdirSync(new URL("./behaviour/", import.meta.url)).filter((name) => name.endsWith(".ts") && name !== "harness.ts").sort()) {
    const before = cases.length
    await import(`./behaviour/${file}`)
    for (const { name } of cases.slice(before)) origin.set(name, file)
  }
  const chosen = cases.filter(({ name }) => wanted(name) || wanted(origin.get(name) ?? ""))
  if (chosen.length === 0) {
    console.log("behaviour QA: no case matches")
    return false
  }

  /** Why the case failed, line by line; nothing when it passed. */
  const play = async (browser: Browser, { body, expects = [], seconds = CASE_SECONDS }: Case): Promise<string[]> => {
    errors.length = 0
    tolerated.splice(0, tolerated.length, ...expects)
    const problems: string[] = []
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    try {
      await within(seconds * patience, body(context))
    } catch (error) {
      problems.push(...reason(error))
    } finally {
      await context.close()
    }
    // Read once the pages are gone: what they logged on the way out counts too.
    return [...problems, ...errors.map((error) => `the page logged: ${error}`)]
  }

  const browser = await launch()
  let failed = 0
  try {
    for (const one of chosen) {
      const began = performance.now()
      const problems = await play(browser, one)
      const took = `(${((performance.now() - began) / 1000).toFixed(1)} s)`
      if (problems.length === 0) console.log(`ok    ${one.name} ${took}`)
      else {
        failed++
        console.log(`FAIL  ${one.name} ${took}\n      ${problems.join("\n      ")}`)
      }
    }
  } finally {
    await browser.close()
  }
  console.log(failed > 0 ? `behaviour QA: ${failed} of ${chosen.length} failed` : `behaviour QA ok (${chosen.length} cases)`)
  return failed === 0
}

const server = args.includes("--serve") ? await serve() : null
let ok = false
try {
  ok = await run()
} finally {
  await server?.close()
}
// A case that ran out of time may have left something waiting: do not wait for it.
process.exit(ok ? 0 : 1)
