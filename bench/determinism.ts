// Determinism regression check: plays every level (and a three-seat party) headless with the
// autopilot and fingerprints each step's view, fx and chat. Run it against two checkouts (e.g.
// Ritmo 0.14 on main vs. the upgraded branch) and compare the fingerprints.
//
//   node bench/determinism.ts [--root <checkout>] [--out <file.json>] [--compare <baseline.json>] [--seconds N] [--only id,id]
//
// --root     the checkout whose src/sim and src/content are played (default: this repo)
// --out      write the fingerprints there (default: print a summary only)
// --compare  exit 1 if any scenario differs from that baseline, naming the first second that diverges
// Each scenario is also played twice in-process: a mismatch there is reported as "nondeterministic".
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

// Only the slice of the simulation API this check needs, so it typechecks against any version.
type Vec = { x: number; y: number }
type Input = { move: Vec; aim: Vec; fire: boolean; dash: boolean; bomb: boolean; breakpoint: boolean }
type Body = { position: Vec }
type Player = Body & { slot: number; hp: number; breakpoints: number }
type View = {
  player: Player | null
  players: ReadonlyArray<Player>
  bugs: ReadonlyArray<Body>
  bosses: ReadonlyArray<Body>
  breakpoints: ReadonlyArray<Body>
  run: { phase: string; time: number; fixed: ReadonlyArray<unknown>; hitsTaken: number }
}
type Level = { id: string }
type Result<T> = { ok: true; value: T } | { ok: false; error: unknown }
type Sim = { step: () => Result<unknown>; view: () => View }
type SimModule = {
  createSimulation: (options: {
    level: Level
    seed: number
    locale: string
    party?: Array<{ slot: number; name: string; color: string }>
    inputs?: { snapshot: () => Array<Input> }
    presentation: { fx: (e: unknown) => void; chat: (e: unknown) => void }
  }) => Result<Sim>
  idleInput: Input
}
type LevelsModule = { levels: ReadonlyArray<Level>; bonusLevels: ReadonlyArray<Level> }

type Fingerprint = {
  /** One sha256 prefix per simulated second, chained: the first mismatch is the first diverging second. */
  seconds: Array<string>
  final: string
  impacts?: string
  frames: number
  phase: string
  time: number
  fixed: number
  hits: number
  fx: number
  chat: number
}
type Report = { ritmo: string; seconds: number; scenarios: Record<string, Fingerprint> }

const args = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const root = resolve(flag("root") ?? new URL("..", import.meta.url).pathname)
const budget = Number(flag("seconds") ?? 240)
const only = flag("only")?.split(",")

const sim = (await import(pathToFileURL(`${root}/src/sim/simulation.ts`).href)) as SimModule
const content = (await import(pathToFileURL(`${root}/src/content/levels.ts`).href)) as LevelsModule
const ritmo = (JSON.parse(readFileSync(`${root}/node_modules/@typeonce/ritmo/package.json`, "utf8")) as { version: string }).version

/** The test suite's autopilot: kites the nearest bug, shoots it, dashes, bombs and drops Breakpoints. */
const autopilot = (view: () => View | null, tick: () => number): Input => {
  const v = view()
  if (!v?.player) return sim.idleInput
  const me = v.player.position
  let nearest: Vec | undefined
  let best = Infinity
  for (const t of [...v.bugs, ...v.bosses]) {
    const d = Math.hypot(t.position.x - me.x, t.position.y - me.y)
    if (d < best) {
      best = d
      nearest = t.position
    }
  }
  if (!nearest) return { ...sim.idleInput, move: { x: Math.sin(tick() / 40), y: 0 } }
  const away = { x: me.x - nearest.x, y: me.y - nearest.y }
  const length = Math.hypot(away.x, away.y) || 1
  const strafe = best < 220 ? 1 : -0.4
  return {
    move: { x: (away.x / length) * strafe + (-away.y / length) * 0.6, y: (away.y / length) * strafe + (away.x / length) * 0.6 },
    aim: nearest,
    fire: true,
    dash: best < 60,
    bomb: v.bugs.length > 12,
    breakpoint: best < 220 && v.player.breakpoints > 0 && !v.breakpoints.some((b) => Math.hypot(b.position.x - me.x, b.position.y - me.y) < 200)
  }
}

const seat = (v: View | null, slot: number): View | null => v && { ...v, player: v.players.find((p) => p.slot === slot) ?? null }

const play = (level: Level, seats: number, seed: number): Fingerprint => {
  const fx: Array<unknown> = []
  const chat: Array<unknown> = []
  // Keep the historical 0.14 chain intact. Fingerprint the new hit metadata
  // separately, including which tick emitted it and its place in the FX stream.
  const impacts = createHash("sha256")
  const recordFx = (event: unknown) => {
    if (event && typeof event === "object" && "type" in event && event.type === "hurt") {
      const { slot, dx, dy, ...original } = event as { type: "hurt"; slot?: number; dx?: number; dy?: number }
      impacts.update(JSON.stringify([frame, fx.length, slot, dx, dy]))
      fx.push(original)
    } else fx.push(event)
  }
  let current: View | null = null
  let frame = 0
  const made = sim.createSimulation({
    level,
    seed,
    locale: "en",
    ...(seats > 1 ? { party: Array.from({ length: seats }, (_, slot) => ({ slot, name: `dev${slot}`, color: `#00000${slot}` })) } : {}),
    inputs: { snapshot: () => Array.from({ length: seats }, (_, slot) => autopilot(() => seat(current, slot), () => frame)) },
    presentation: { fx: recordFx, chat: (e) => chat.push(e) }
  })
  if (!made.ok) throw new Error(`${level.id}: the runtime does not start: ${JSON.stringify(made.error)}`)
  const s = made.value
  current = s.view()
  const seconds: Array<string> = []
  let chain = ""
  let hash = createHash("sha256")
  let fxSeen = 0
  let chatSeen = 0
  for (; frame < budget * 60; frame++) {
    const ticked = s.step()
    if (!ticked.ok) throw new Error(`${level.id}: tick ${frame} fails: ${JSON.stringify(ticked.error)}`)
    current = s.view()
    hash.update(JSON.stringify(current))
    hash.update(JSON.stringify(fx.slice(fxSeen)))
    hash.update(JSON.stringify(chat.slice(chatSeen)))
    fxSeen = fx.length
    chatSeen = chat.length
    const over = current.run.phase === "cleared" || current.run.phase === "dead"
    if ((frame + 1) % 60 === 0 || over) {
      chain = createHash("sha256").update(chain).update(hash.digest()).digest("hex").slice(0, 16)
      seconds.push(chain)
      hash = createHash("sha256")
    }
    if (over) {
      frame++
      break
    }
  }
  const end = s.view()
  return { seconds, final: chain, impacts: impacts.digest("hex").slice(0, 16), frames: frame, phase: end.run.phase, time: Number(end.run.time.toFixed(3)), fixed: end.run.fixed.length, hits: end.run.hitsTaken, fx: fx.length, chat: chat.length }
}

const scenarios: Array<{ name: string; level: Level; seats: number }> = [
  ...[...content.levels, ...content.bonusLevels].map((level) => ({ name: level.id, level, seats: 1 })),
  { name: `party3:${content.levels[1]!.id}`, level: content.levels[1]!, seats: 3 }
].filter((s) => !only || only.includes(s.name))

const report: Report = { ritmo, seconds: budget, scenarios: {} }
const unstable: Array<string> = []
for (const { name, level, seats } of scenarios) {
  const started = performance.now()
  const a = play(level, seats, 7)
  const b = play(level, seats, 7)
  if (a.final !== b.final || a.impacts !== b.impacts) unstable.push(name)
  report.scenarios[name] = a
  console.log(`${name.padEnd(20)} ${a.final}  ${a.phase.padEnd(7)} ${String(a.time.toFixed(1)).padStart(6)}s fixed ${a.fixed} hits ${a.hits} fx ${a.fx} chat ${a.chat}  (${((performance.now() - started) / 2000).toFixed(1)}s/run)${a.final !== b.final || a.impacts !== b.impacts ? "  NONDETERMINISTIC" : ""}`)
}
console.log(`ritmo ${ritmo} at ${root}`)

const out = flag("out")
if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n")

let failed = unstable.length > 0
if (unstable.length) console.error(`nondeterministic within one process: ${unstable.join(", ")}`)
const comparePath = flag("compare")
if (comparePath) {
  const base = JSON.parse(readFileSync(comparePath, "utf8")) as Report
  if (base.seconds !== budget) throw new Error(`the baseline ran ${base.seconds}s per scenario, this run ${budget}s: pass --seconds ${base.seconds}`)
  for (const [name, mine] of Object.entries(report.scenarios)) {
    const theirs = base.scenarios[name]
    if (!theirs) {
      console.error(`${name}: not in the baseline`)
      failed = true
      continue
    }
    if (theirs.impacts && theirs.impacts !== mine.impacts) {
      console.error(`${name}: different damage recipients or directions`)
      failed = true
    }
    if (theirs.final === mine.final) continue
    failed = true
    const at = mine.seconds.findIndex((h, i) => h !== theirs.seconds[i])
    const first = at < 0 ? Math.min(mine.seconds.length, theirs.seconds.length) : at
    console.error(`${name}: DIFFERS from ritmo ${base.ritmo} from second ${first}: ${theirs.phase} at ${theirs.time}s (fixed ${theirs.fixed}, hits ${theirs.hits}) -> ${mine.phase} at ${mine.time}s (fixed ${mine.fixed}, hits ${mine.hits})`)
  }
  for (const name of Object.keys(base.scenarios)) if (!report.scenarios[name] && !only) {
    console.error(`${name}: missing from this run`)
    failed = true
  }
  if (!failed) console.log(`all ${Object.keys(report.scenarios).length} scenarios match ritmo ${base.ritmo}`)
}
process.exit(failed ? 1 : 0)
