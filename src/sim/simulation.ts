import { Command, Inspector } from "@typeonce/ritmo"
/**
 * One level of Bug Killer without a browser: the schedules, the runtime
 * factory, and the read-only view the renderer draws from.
 *
 * Tests, the browser, and the multiplayer server build it the same way;
 * only the party, the input source, and the presentation sink differ.
 */
import { InputCapture } from "@typeonce/ritmo-browser"
import * as Random from "@typeonce/ritmo/Random"
import * as Result from "@typeonce/ritmo/Result"

import { defaultLocale } from "../content/i18n.ts"
import type { Locale } from "../content/i18n.ts"
import { arenaOf, arenas } from "../content/arenas.ts"
import type { Level } from "../content/levels.ts"
import { BREAKPOINT, CALLS, DT, FIRST_CLIENT_DELAY, TOBIA, PARTY, PLAYER, RESURRECT, WAVE_INTERVAL } from "./constants.ts"
import { makePlayer } from "./drafts.ts"
import { HARDCORE } from "./hardcore.ts"
import { clampToArena } from "./math.ts"
import { BossRead, BugRead, HostileShotRead, PickupRead, PlayerRead, ShotRead } from "./queries.ts"
import { Breakpoint, Calls, Chat, Fx, Game, Hardcore, Input, InputSource, Interruptions, Language, LevelSpec, Missions, Party, Player, Position, Presentation, Rocket, Run, Tiers, Turret, Velocity } from "./schema.ts"
import { contentTiers, isUnlocked, tierOf } from "./tiers.ts"
import type { TierTable } from "./tiers.ts"
import type { CallsValue, ChatValue, FxValue, InputValue, InputsValue, InterruptionsValue, MissionsValue, RunValue, TeammateValue } from "./schema.ts"
import { BossBrainSystem } from "./systems/boss.ts"
import { CallSystem } from "./systems/calls.ts"
import { CombatSystem } from "./systems/combat.ts"
import { EpicSystem } from "./systems/epics.ts"
import { MissionDirectorSystem } from "./systems/missions.ts"
import { TobiaSystem, ResurrectionSystem } from "./systems/interruptions.ts"
import { BugBrainSystem, HomingSystem, IntegrateSystem, LifetimeSystem } from "./systems/movement.ts"
import { PlayerControlSystem } from "./systems/player.ts"
import { TurretSystem } from "./systems/turret.ts"
import { WavesSystem } from "./systems/waves.ts"
import { projectRows } from "./matches.ts"

const CaptureInputSystem = InputCapture.system(Game, {
  name: "BugKiller/CaptureInput",
  source: InputSource,
  resource: Input
})

/** One developer per seat, side by side below the centre. */
const SetupSystem = Game.System(
  "BugKiller/Setup",
  {
    resources: {
      party: Game.System.readResource(Party),
      level: Game.System.readResource(LevelSpec),
      tiers: Game.System.readResource(Tiers),
      hardcore: Game.System.readResource(Hardcore)
    },
    commands: Command.allow(Command.spawns(Player))
  },
  ({ resources, commands }) => {
    const party = resources.party.get()
    const level = resources.level.get()
    const arena = arenaOf(level)
    // Every sprint starts with a couple of Breakpoints, once their tier is in.
    const breakpoints = isUnlocked("breakpoint", tierOf(level, 0), resources.tiers.get()) ? BREAKPOINT.charges : 0
    const maxHp = resources.hardcore.get() ? HARDCORE.maxHp : undefined
    party.forEach((teammate, i) => {
      const at = clampToArena({ x: arena.width / 2 + (i - (party.length - 1) / 2) * 90, y: arena.height / 2 + 150 }, PLAYER.radius, arena)
      commands.spawn(makePlayer(at, { ...teammate }, breakpoints, maxHp))
    })
  }
)

/** Hands this tick's effects and chat messages to the host. */
const PresentSystem = Game.System(
  "BugKiller/Present",
  {
    events: { fx: Game.System.readEvent(Fx), chat: Game.System.readEvent(Chat) },
    services: { presentation: Game.System.service(Presentation) }
  },
  ({ events, services }) => {
    for (const event of events.fx.all()) services.presentation.fx(event)
    for (const event of events.chat.all()) services.presentation.chat(event)
  }
)

export const setupSchedule = Game.Schedule(SetupSystem, Game.Schedule.applyDeferred())

// Advance timers before controls read this step's run. Phase changes still
// happen after movement input, so crossing a wave boundary never eats a shot.
const RunClock = Game.System(
  "BugKiller/RunClock",
  { resources: { run: Game.System.writeResource(Run) } },
  ({ resources }) => {
    const run = resources.run.get()
    const comboTimer = Math.max(0, run.comboTimer - DT)
    resources.run.set({ ...run, time: run.time + DT, phaseTime: run.phaseTime + DT,
      comboTimer, combo: comboTimer === 0 ? 0 : run.combo })
  }
)

const combatSteps = [
  CaptureInputSystem,
  RunClock,
  PlayerControlSystem,
  TurretSystem,
  WavesSystem,
  BugBrainSystem,
  EpicSystem,
  BossBrainSystem,
  HomingSystem,
  IntegrateSystem,
  LifetimeSystem,
  CombatSystem
] as const

const practiceSchedule = Game.Schedule(...combatSteps, PresentSystem, Game.Schedule.applyDeferred())
export const updateSchedule = Game.Schedule(
  ...combatSteps,
  MissionDirectorSystem,
  CallSystem,
  ResurrectionSystem,
  TobiaSystem,
  PresentSystem,
  Game.Schedule.applyDeferred()
)

/** An entity id as the plain number it is at runtime: what a view, a frame on the wire, and the host key things by. */
const plainId = (entity: number): number => entity

/** Everything the renderer and the HUD need, as plain data. */
export const ViewInspector = Game.Inspector(
  "BugKiller/View",
  {
    queries: {
      player: PlayerRead,
      bugs: BugRead,
      bosses: BossRead,
      shots: ShotRead,
      hostile: HostileShotRead,
      pickups: PickupRead,
      turrets: Game.Query({ selection: { position: Game.Query.read(Position), turret: Game.Query.read(Turret) } }),
      rockets: Game.Query({ selection: { position: Game.Query.read(Position), velocity: Game.Query.read(Velocity), rocket: Game.Query.read(Rocket) } }),
      breakpoints: Game.Query({ selection: { position: Game.Query.read(Position), breakpoint: Game.Query.read(Breakpoint) } })
    },
    resources: {
      run: Game.System.readResource(Run),
      missions: Game.System.readResource(Missions),
      interruptions: Game.System.readResource(Interruptions),
      calls: Game.System.readResource(Calls),
      level: Game.System.readResource(LevelSpec),
      language: Game.System.readResource(Language),
      hardcore: Game.System.readResource(Hardcore)
    }
  },
  ({ queries, resources }) => {
    const players = projectRows(queries.player, (batch, i) => ({ position: batch.position[i]!, ...batch.player[i]! }))
      .sort((a, b) => a.slot - b.slot)
    return {
      players,
      /** The developer this screen follows: the first seat here; the multiplayer client picks its own. */
      player: players[0] ?? null,
      bugs: projectRows(queries.bugs, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, radius: batch.body[i]!.radius, ...batch.bug[i]! })),
      bosses: projectRows(queries.bosses, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, radius: batch.body[i]!.radius, ...batch.boss[i]! })),
      shots: projectRows(queries.shots, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, velocity: batch.velocity[i]!, homing: batch.shot[i]!.homing, owner: batch.shot[i]!.owner })),
      hostile: projectRows(queries.hostile, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, text: batch.shot[i]!.text })),
      turrets: projectRows(queries.turrets, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, ...batch.turret[i]! })),
      pickups: projectRows(queries.pickups, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, ...batch.pickup[i]! })),
      rockets: projectRows(queries.rockets, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, velocity: batch.velocity[i]!, ...batch.rocket[i]! })),
      breakpoints: projectRows(queries.breakpoints, (batch, i) => ({ id: plainId(batch.entities[i]!), position: batch.position[i]!, ...batch.breakpoint[i]! })),
      run: resources.run.get(),
      /** The highest content tier on offer right now. */
      tier: tierOf(resources.level.get(), resources.run.get().wave),
      missions: resources.missions.get(),
      interruptions: resources.interruptions.get(),
      calls: resources.calls.get(),
      level: resources.level.get(),
      language: resources.language.get(),
      hardcore: resources.hardcore.get()
    }
  }
)

export type View = ReturnType<typeof ViewInspector.read>

export interface PresentationSink {
  readonly fx: (event: FxValue) => void
  readonly chat: (event: ChatValue) => void
}

export const idleInput: InputValue = { move: { x: 0, y: 0 }, aim: { x: arenas.normal.width / 2, y: 0 }, fire: false, dash: false, bomb: false, breakpoint: false }

/** Playing alone: one seat, no name over the head. */
export const soloParty: Array<TeammateValue> = [{ slot: 0, name: "", color: PARTY.colors[0] }]

/** The world a level starts from. */
export const initialResources = (
  level: Level,
  seed: number,
  locale: Locale = defaultLocale,
  party: Array<TeammateValue> = soloParty,
  tiers: TierTable = contentTiers,
  hardcore = false
) => {
  const run: RunValue = {
    time: 0,
    phase: "waves",
    score: 0,
    combo: 0,
    comboTimer: 0,
    bestCombo: 0,
    nextBug: 0,
    waveTimer: WAVE_INTERVAL,
    wave: 0,
    escalations: 0,
    hitsTaken: 0,
    fixed: [],
    subtasks: 0,
    missionsWon: 0,
    missionsLost: 0,
    phaseTime: 0,
    lastProgressAt: 0,
    loop: 0,
    nextBossAt: level.endless?.every ?? 0
  }
  const missions: MissionsValue = { active: null, nextIn: FIRST_CLIENT_DELAY, turn: 0 }
  const interruptions: InterruptionsValue = { resurrectIn: RESURRECT.first, tobiaIn: TOBIA.firstCooldown, tobiaLine: 0, resurrections: 0 }
  const calls: CallsValue = { active: null, nextIn: CALLS.first, answered: 0, missed: 0 }
  const input: InputsValue = party.map(() => idleInput)
  return { Input: input, Party: party.map((teammate) => ({ ...teammate })), LevelSpec: level, Language: locale, Tiers: tiers, Hardcore: hardcore, Rng: Random.seed(seed), Run: run, Missions: missions, Interruptions: interruptions, Calls: calls }
}

export interface SimulationOptions {
  readonly level: Level
  readonly seed: number
  readonly locale?: Locale
  /** Who plays: one developer by default. */
  readonly party?: Array<TeammateValue>
  /** One sanity and no Pizza for the whole run; off by default. */
  readonly hardcore?: boolean
  /** Every seat's input by slot; `input` is the shorthand for one developer. */
  readonly inputs?: { snapshot: () => InputsValue }
  readonly input?: { snapshot: () => InputValue }
  readonly presentation: PresentationSink
  /** Tests only: a different content-tier table, to gate a pickup that is tier 0 in the game. */
  readonly tiers?: TierTable
}

export const createSimulation = (options: SimulationOptions) => {
  const single = options.input
  const inputs = options.inputs ?? { snapshot: (): InputsValue => [single ? single.snapshot() : idleInput] }
  const made = Game.Runtime.make({
    services: Game.Runtime.services(
      Game.Runtime.service(InputSource, inputs),
      Game.Runtime.service(Presentation, options.presentation)
    ),
    resources: initialResources(options.level, options.seed, options.locale, options.party, options.tiers, options.hardcore)
  })
  const runtime = made.value
  const schedule = options.level.practice ? practiceSchedule : updateSchedule
  const setup = runtime.tick(setupSchedule)
  if (!setup.ok) {
    return Result.failure(setup.error)
  }
  return Result.success({
    runtime,
    step: () => runtime.tick(schedule),
    view: () => Inspector.run(runtime, ViewInspector)
  })
}
