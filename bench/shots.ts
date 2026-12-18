// Screenshots every saved scene with each renderer, and compares each shot only with the same renderer's
// shot of the same scene and size in a reference directory (renderers draw differently by design).
// `pnpm dev` first, then `node bench/shots.ts <out-dir> [three,canvas] [reference-dir] [--headless]`.
// Env: CHROMIUM_PATH picks the browser, BENCH_URL the bench page (default http://localhost:5199/bench/).
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { chromium } from "playwright-core"

const headless = process.argv.includes("--headless")
const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))
const out = positional[0] ?? "/tmp/bug-killer-shots"
const renderers = (positional[1] ?? "three").split(",")
const reference = positional[2]
const base = process.env.BENCH_URL ?? "http://localhost:5199/bench/"
const scenes = Object.keys(JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url), "utf8")) as object)
const sizes = [{ name: "desktop", width: 1280, height: 720, dpr: 2 }, { name: "phone", width: 844, height: 390, dpr: 3 }]

mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  headless,
  executablePath: process.env.CHROMIUM_PATH ?? chromium.executablePath(),
  args: headless ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--ignore-gpu-blocklist"]
})
const differ = await (await browser.newContext()).newPage()

/** Share of pixels whose channels differ by more than 48 out of 255, compared in the browser. */
const diff = async (a: string, b: string) =>
  differ.evaluate(async ([a, b]) => {
    const load = async (b64: string) => createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
    const [x, y] = await Promise.all([load(a), load(b)])
    if (x.width !== y.width || x.height !== y.height) return 1
    const read = (img: ImageBitmap) => {
      const c = new OffscreenCanvas(img.width, img.height)
      const g = c.getContext("2d")!
      g.drawImage(img, 0, 0)
      return g.getImageData(0, 0, img.width, img.height).data
    }
    const p = read(x)
    const q = read(y)
    let off = 0
    for (let i = 0; i < p.length; i += 4) {
      if (Math.abs(p[i]! - q[i]!) > 48 || Math.abs(p[i + 1]! - q[i + 1]!) > 48 || Math.abs(p[i + 2]! - q[i + 2]!) > 48) off++
    }
    return off / (p.length / 4)
  }, [a, b] as const)

let failed = false
const rows: Array<Record<string, unknown>> = []
for (const size of sizes) {
  for (const scene of scenes) {
    const row: Record<string, unknown> = { size: size.name, scene }
    for (const renderer of renderers) {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.dpr })
      const page = await context.newPage()
      page.on("pageerror", (e) => {
        failed = true
        console.error(scene, renderer, e.message)
      })
      const url = new URL(base)
      if (renderer !== "three") url.searchParams.set("renderer", renderer)
      url.searchParams.set("scene", scene)
      await page.goto(url.href)
      await page.waitForFunction(() => Reflect.get(window, "__ready"), null, { timeout: 30_000 })
      const drawn = (await page.evaluate(() => Reflect.get(window, "__renderer"))) as string
      if (drawn !== renderer) {
        failed = true
        console.error(`${scene}: asked for ${renderer}, the page drew with ${drawn}`)
      }
      const name = `${size.name}-${scene}-${renderer}.png`
      const shot = await page.screenshot({ path: join(out, name) })
      await context.close()
      if (reference) {
        const before = join(reference, name)
        row[`${renderer} vs reference`] = existsSync(before) ? `${((await diff(readFileSync(before).toString("base64"), shot.toString("base64"))) * 100).toFixed(2)}%` : "no reference"
      } else row[renderer] = "saved"
    }
    rows.push(row)
  }
}
await browser.close()
console.table(rows)
console.log(`shots in ${out}`)
if (failed) process.exitCode = 1
