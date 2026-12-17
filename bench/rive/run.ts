// pnpm dev, then node bench/rive/run.ts <output-directory> [frames] [rounds] [direct|sheets|cli|shared|instanced|pixi-scale|tickets|game]
import { mkdirSync, writeFileSync } from "node:fs"
import { cpus } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright-core"

const out = process.argv[2] ?? "/tmp/bug-killer-rive"
const frames = Number(process.argv[3] ?? 240)
const rounds = Number(process.argv[4] ?? 3)
if (!Number.isInteger(frames) || frames <= 60 || !Number.isInteger(rounds) || rounds < 0) throw new Error("Expected >60 frames and >=0 rounds")
const base = process.env.BENCH_URL ?? "http://127.0.0.1:5199/bench/"
const suites = {
  hybrid: ["pixi", "rive-2d-boss", "rive-gl-boss", "rive-cache-boss", "rive-cache", "rive-2d", "rive-gl"],
  direct: ["direct-gl", "direct-gl-mini", "direct-gl-keys", "direct-2d"],
  sheets: ["pixi", "sheet-boss", "sheet", "rive-cache-boss", "rive-2d-boss"],
  cli: ["pixi", "direct-gl-keys", "direct-cli"],
  "pixi-scale": ["pixi"],
  game: ["direct-tickets", "glacier", "pixi"],
  tickets: ["direct-instanced", "direct-tickets", "direct-no-tickets"],
  instanced: ["direct-cli", "direct-instanced"],
  shared: ["direct-cli", "direct-cli-shared"]
}
const suite = process.argv[5] ?? "hybrid"
if (!Object.hasOwn(suites, suite)) throw new Error("Unknown benchmark suite: " + suite)
const modes = suites[suite as keyof typeof suites]
const scale = suite === "game" || suite === "tickets" || suite === "instanced" || suite === "pixi-scale"
const cli = scale || suite === "shared" || suite === "cli"
const viewport = { width: 1280, height: 720 }
const deviceScaleFactor = 2
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ headless: false, executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath() })
const results: unknown[] = []
const hardware = { cpu: cpus()[0]?.model, browser: browser.version(), gpu: "", viewport, deviceScaleFactor, frames, warmup: 60 }

async function run(mode: string, count: number, round: number, scene?: string, phone = false) {
  const context = await browser.newContext(phone ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true } : { viewport, deviceScaleFactor })
  try {
    const page = await context.newPage()
    page.on("console", msg => { if (msg.type() === "error") console.error(mode, msg.text()) })
    const failure = page.waitForEvent("pageerror", { timeout: 0 }).then(e => { throw e })
    await Promise.race([failure, (async () => {
      const query = scene === "swarm" ? "bugs=24&frames=72" : scene ? "scene=" + scene : "bugs=" + count + "&frames=" + frames
      await page.goto(base + "?timeout&renderer=" + mode + "&" + query)
      const result = await page.waitForFunction(key => Reflect.get(window, key), scene && scene !== "swarm" ? "__ready" : "__bench", { timeout: 240_000 })
      if (mode === "glacier" && await page.locator("#game").getAttribute("data-renderer") !== "glacier") {
        throw new Error("Glacier fell back during the run")
      }
      if (mode.startsWith("sheet") && await page.evaluate(() => performance.getEntriesByType("resource").some(r => /@rive-app|@rive_app|\.(wasm|riv)($|[?#])/i.test(r.name)))) {
        throw new Error("Unexpected Rive dependency in sprite mode")
      }
      if ((mode.startsWith("direct-") || mode === "glacier") && await page.evaluate(() => performance.getEntriesByType("resource").some(r => /pixi/i.test(r.name)))) {
        throw new Error("Unexpected Pixi dependency in direct mode")
      }
      if (!hardware.gpu) hardware.gpu = await page.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl2")!
        const ext = gl.getExtension("WEBGL_debug_renderer_info")
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown"
      })
      if (scene) {
        const name = [phone ? "phone" : "desktop", scene, mode].join("-")
        await page.screenshot({ path: join(out, name + ".png") })
        console.log(name)
      } else {
        const row = { round, ...(await result.jsonValue() as object) }
        results.push(row)
        writeFileSync(join(out, "results.json"), JSON.stringify({ hardware, results }, null, 2) + "\n")
        console.log(JSON.stringify(row))
      }
    })()])
  } finally {
    await context.close()
  }
}

try {
  for (const phone of [false, true]) {
    for (const mode of modes) await run(mode, 0, 0, "boss-GLC-37", phone)
    if (cli) for (const mode of modes) await run(mode, 0, 0, "swarm", phone)
    else if (suite !== "direct") for (const mode of ["pixi", suite === "sheets" ? "sheet" : "rive-cache"]) await run(mode, 0, 0, suite === "sheets" ? "swarm" : "crowd", phone)
  }
  for (let round = 1; round <= rounds; round++) {
    const offset = (round - 1) * (modes.length % 2 === 0 ? 1 : 2) % modes.length
    const order = [...modes.slice(offset), ...modes.slice(0, offset)]
    for (const bugs of scale ? [60, 300, 1000, 3000] : [60, 300]) {
      for (const mode of order) await run(mode, bugs, round)
    }
  }
} finally {
  await browser.close()
}
