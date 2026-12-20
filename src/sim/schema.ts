import { Descriptor, Schema } from "@typeonce/ritmo"
import type * as Random from "@typeonce/ritmo/Random"

import type { Priority, StatusTrait, TicketType } from "../content/bugs.ts"
import type { CallKind, ClientId, MissionKind } from "../content/clients.ts"
import type { Locale } from "../content/i18n.ts"
import type { BossPattern, ConflictSide, Level, RaceThread } from "../content/levels.ts"
import type { StatusValue } from "./statuses.ts"
import type { TierTable } from "./tiers.ts"
import type { Cone, WeaponKind, WeaponValue } from "./weapons.ts"

export type Vec = { x: number; y: number }

// --- Components ---------------------------------------------------------

export const Position = Descriptor.TransientComponent<Vec>()("BugKiller/Position")
export const Velocity = Descriptor.TransientComponent<Vec>()("BugKiller/Velocity")
export const Body = Descriptor.TransientComponent<{ radius: number }>()("BugKiller/Body")

export interface PlayerValue {
  /** Seat in the party: index into the input array and the roster. */
  slot: number
  name: string
  color: string
  /** At 0 the developer is down (burnout) until a teammate stands close for long enough. */
  hp: number
  maxHp: number
  /** Seconds of invulnerability left after a hit or a dash. */
  invulnerable: number
  fireCooldown: number
  dashCooldown: number
  dashTime: number
  dashDirection: Vec
  /** Last successful catch, on the run clock, and total for this pilot. */
  counter?: { at: number; count: number }
  aim: Vec
  bombs: number
  /** Breakpoints left to place. */
  breakpoints: number
  /** The weapon in hand and how long it lasts. */
  weapon: WeaponValue
  /** Seconds left on each power-up. */
  buffs: Record<PickupKind, number>
  /** While down: seconds a teammate has spent reviving. */
  revive: number
  /** This developer's share of the run, for the party's leaderboard. */
  points: number
  fixed: number
}
export const Player = Descriptor.TransientComponent<PlayerValue>()("BugKiller/Player")

export interface BugValue {
  key: string
  summary: string
  priority: Priority
  trait: StatusTrait
  hp: number
  maxHp: number
  speed: number
  /** Seconds since spawn: drives wobble, jitter, and the spawn-in animation. */
  age: number
  hitFlash: number
  reopened: boolean
  /** The client who swore it is not fixed and brought it back. */
  resurrectedBy: ClientId | null
  /** A regression spawned by a Highest bug's death. */
  regression: boolean
  /** Code freeze and the other status effects on it, with who applied them. */
  statuses: ReadonlyArray<StatusValue>
  /** Bug, Story, Epic, or a Story's or Epic's sub-task. */
  type: TicketType
  /** An Epic's nest: seconds to its next sub-task and how many it has released. `null` for every other ticket. */
  nest: { next: number; released: number } | null
  /** The key of the Epic that released this sub-task; `null` for every other ticket. */
  parent: string | null
  /** Seconds left before a Deploying bug goes off; `null` until its fuse is lit. */
  fuse: number | null
}
export const Bug = Descriptor.TransientComponent<BugValue>()("BugKiller/Bug")

export interface BossValue {
  key: string
  title: string
  pattern: BossPattern
  shotText: string
  color: string
  hp: number
  maxHp: number
  /** Second life of the two-factor boss. */
  phase: 1 | 2
  shield: number
  timer: number
  volley: number
  /** Crash commits to this spot for the final part of its countdown. */
  restartAt?: Vec | null
  hitFlash: number
  age: number
  /** Status effects slow a boss but never stop it. */
  statuses: ReadonlyArray<StatusValue>
  /** Which half of a merge conflict it is; `null` for a boss in one piece. */
  side: ConflictSide | null
  /** Which twin of a race condition it is; `null` for any other boss, and for a race condition before it forks. */
  thread: RaceThread | null
  /** Seconds until its fixed twin comes back; 0 while the twin is running, or for any other boss. */
  revive: number
  /** How far an infinite loop has run round its circuit, in radians: a lap every 2π. 0 for any other boss. */
  course: number
  /** How many frames a stack overflow's tower has left, counting the one at the bottom; 0 for any other boss. */
  frames: number
}
export const Boss = Descriptor.TransientComponent<BossValue>()("BugKiller/Boss")

/** `homing` shots, fired while using the _strumenti_, steer toward the nearest bug. */
export const Shot = Descriptor.TransientComponent<{ damage: number; life: number; pierce: number; homing: boolean; owner: number }>()("BugKiller/Shot")
export const HostileShot = Descriptor.TransientComponent<{ damage: number; life: number; text: string }>()("BugKiller/HostileShot")

/** A slow rocket flying to the point it was aimed at, where it explodes unless a bug or a boss is in the way first. */
export const Rocket = Descriptor.TransientComponent<{ target: Vec; owner: number }>()("BugKiller/Rocket")

export const pickupKinds = ["hotfix", "refactor", "coffee", "unitTest", "revert", "pizza", "tools", "ai", "pairProgramming", "codeFreeze", "memoryLeak", "pushForce", "flameWar", "breakpoint"] as const
export type PickupKind = (typeof pickupKinds)[number]
export const Pickup = Descriptor.TransientComponent<{ kind: PickupKind; life: number }>()("BugKiller/Pickup")

/**
 * The rare "AI" drop: a turret that shoots the nearest bug on its own for a
 * few seconds, for whoever picked it up. Now and then it hallucinates and
 * fires at nothing.
 */
export interface TurretValue {
  owner: number
  life: number
  cooldown: number
  /** Where the barrel points, in radians. */
  aim: number
  hallucinateIn: number
}
export const Turret = Descriptor.TransientComponent<TurretValue>()("BugKiller/Turret")

/** A Breakpoint a developer set down: it waits for a bug to come close, then goes off for its owner. */
export const Breakpoint = Descriptor.TransientComponent<{ owner: number }>()("BugKiller/Breakpoint")

// --- Resources ----------------------------------------------------------

/** One fixed update's input, in world coordinates. The host builds it. */
export interface InputValue {
  move: Vec
  aim: Vec
  fire: boolean
  dash: boolean
  bomb: boolean
  /** Set down a Breakpoint where the developer stands. */
  breakpoint: boolean
}
/** Every developer's input this update, by slot; a missing slot stands still. */
export type InputsValue = Array<InputValue>
export const InputSource = Descriptor.Service<{ snapshot: () => InputsValue }>()("BugKiller/InputSource")
export const Input = Descriptor.TransientResource<InputsValue>()("BugKiller/Input")

/** Who plays this run: one seat each, fixed when the run starts. */
export interface TeammateValue {
  slot: number
  name: string
  color: string
}
export const Party = Descriptor.TransientResource<Array<TeammateValue>>()("BugKiller/Party")

export const LevelSpec = Descriptor.TransientResource<Level>()("BugKiller/Level")
/** The language clients write in, fixed for the whole level. */
export const Language = Descriptor.TransientResource<Locale>()("BugKiller/Language")
/** Hardcore: one sanity and no Pizza, fixed for the whole run like the language. */
export const Hardcore = Descriptor.TransientResource<boolean>()("BugKiller/Hardcore")
/** Which content tier each pickup belongs to: the table in `tiers.ts`, unless a test tiers something up. */
export const Tiers = Descriptor.TransientResource<TierTable>()("BugKiller/Tiers")
// Progress saves unlocks and records only. The RNG shares the run lifetime.
export const Rng = Descriptor.TransientResource<ReturnType<typeof Random.seed>>()("BugKiller/Rng")

export type Phase = "waves" | "boss" | "cleared" | "dead"

export interface RunValue {
  time: number
  phase: Phase
  score: number
  combo: number
  comboTimer: number
  bestCombo: number
  /** Index of the next bug in the level's backlog to release. */
  nextBug: number
  waveTimer: number
  wave: number
  /** Extra bugs added by failed missions ("scope creep"). */
  escalations: number
  hitsTaken: number
  /** The release notes: every ticket closed, except regressions and sub-tasks. */
  fixed: Array<{ key: string; summary: string; priority: Priority; type: TicketType }>
  /** Sub-tasks closed: the release notes count them instead of listing them. */
  subtasks: number
  missionsWon: number
  missionsLost: number
  /** Seconds since the phase changed: the host times banners with it. */
  phaseTime: number
  /** `time` of the last fix or boss hit: how Tobia knows you are slow. */
  lastProgressAt: number
  /** Endless mode: bosses beaten so far, and the wave that calls in the next one. */
  loop: number
  nextBossAt: number
}
export const Run = Descriptor.TransientResource<RunValue>()("BugKiller/Run")

export interface MissionValue {
  client: ClientId
  kind: MissionKind
  text: string
  goal: number
  progress: number
  timeLeft: number
  duration: number
  /** Ticket the client wants dead, for `killTarget`. */
  target: string | null
  priority: Priority | null
}
export interface MissionsValue {
  active: MissionValue | null
  nextIn: number
  /** Index into the level's client rotation. */
  turn: number
}
export const Missions = Descriptor.TransientResource<MissionsValue>()("BugKiller/Missions")

/** Unscheduled visits: clients resurrecting fixed bugs, and Tobia checking on you. */
export interface InterruptionsValue {
  resurrectIn: number
  /** Seconds before Tobia may write again. */
  tobiaIn: number
  tobiaLine: number
  resurrections: number
}
export const Interruptions = Descriptor.TransientResource<InterruptionsValue>()("BugKiller/Interruptions")

/**
 * Bonus calls: a client starts a Meet (stand in the meeting room for a few
 * seconds) or writes on Slack (go read the messages). Answering pays;
 * ignoring them costs nothing but the client's mood.
 */
export interface CallValue {
  kind: CallKind
  client: ClientId
  /** The meeting's title, or the Slack thread's first line. */
  title: string
  /** Meet: the meeting room. */
  room: Vec
  radius: number
  /** Slack: the messages still unread, where they float in the arena. */
  pings: Array<Vec & { text: string }>
  /** Meet: seconds spent in the room; Slack: messages read. */
  progress: number
  goal: number
  timeLeft: number
  duration: number
}
export interface CallsValue {
  active: CallValue | null
  nextIn: number
  answered: number
  missed: number
}
export const Calls = Descriptor.TransientResource<CallsValue>()("BugKiller/Calls")

// --- Events -------------------------------------------------------------

export type FxValue =
  | { type: "kill"; x: number; y: number; color: string; key: string; summary: string; points: number; boss: boolean }
  /** `quiet`: flash it, but no hit sound (a weapon whose own sound covers its hits, like Flame war). */
  | { type: "deflect"; x: number; y: number; radius: number; quiet: boolean }
  | { type: "hit"; x: number; y: number; color: string; quiet?: boolean }
  /** `slot`: the developer who fired; none for a turret. */
  | { type: "shoot"; x: number; y: number; weapon: WeaponKind; slot?: number }
  /** Vector pointing back at the threat, before knockback. */
  | { type: "hurt"; x: number; y: number; slot: number; dx: number; dy: number }
  | { type: "pickup"; x: number; y: number; kind: PickupKind }
  | { type: "reopen"; x: number; y: number; key: string }
  | { type: "bomb"; x: number; y: number }
  | { type: "catch"; x: number; y: number; slot: number; target: Vec | null; cleared: number }
  | { type: "dash"; x: number; y: number; slot: number }
  | { type: "spawn"; x: number; y: number }
  | { type: "bossPhase"; x: number; y: number; text: string }
  | { type: "teleport"; x: number; y: number }
  | { type: "resurrect"; x: number; y: number; key: string; client: ClientId }
  | { type: "ping"; x: number; y: number; text: string }
  | { type: "callDone"; x: number; y: number; kind: CallKind; points: number }
  | { type: "down"; x: number; y: number; slot: number; name: string }
  | { type: "revived"; x: number; y: number; slot: number; name: string }
  | { type: "turret"; x: number; y: number }
  | { type: "hallucination"; x: number; y: number }
  | { type: "fuse"; x: number; y: number }
  | { type: "deploy"; x: number; y: number }
  | { type: "explosion"; x: number; y: number; radius: number }
  /** One puff of Flame war: from `x, y` along `angle`, as far and as wide as the cone it burns. */
  | { type: "flame"; x: number; y: number; angle: number; range: number; spread: number; slot: number }
  | { type: "breakpointSet"; x: number; y: number }
  | { type: "breakpoint"; x: number; y: number }
export const Fx = Descriptor.Event<FxValue>()("BugKiller/Fx")

export type ChatValue =
  | { type: "mission"; client: ClientId; text: string }
  | { type: "outcome"; client: ClientId; text: string; success: boolean }
  | { type: "resurrect"; client: ClientId; text: string; key: string }
  | { type: "nudge"; client: ClientId; text: string }
  | { type: "call"; client: ClientId; text: string; kind: CallKind }
export const Chat = Descriptor.Event<ChatValue>()("BugKiller/Chat")

/** A bug killed by the player, read by the mission system. */
export const BugFixed = Descriptor.Event<{ key: string; priority: Priority }>()("BugKiller/BugFixed")
export const PlayerHurt = Descriptor.Event<{ damage: number; slot: number }>()("BugKiller/PlayerHurt")
/** `git reset --hard`: a developer's screen-clearing bomb. */
export const BombBlast = Descriptor.Event<Vec & { slot: number }>()("BugKiller/BombBlast")
/** Flame war: one puff of fire, burning whatever is inside the cone, for the developer `owner`. */
export const FlameBurst = Descriptor.Event<Cone & { owner: number }>()("BugKiller/FlameBurst")

/**
 * Where effects and chat leave the simulation: particles, sounds, and the
 * client chat panel. The host implements it; tests pass a recorder.
 */
export const Presentation = Descriptor.Service<{
  fx: (event: FxValue) => void
  chat: (event: ChatValue) => void
}>()("BugKiller/Presentation")

/** The game's root: what brands its entities, queries, and systems. */
export const Root = Schema.defineRoot("BugKiller")

export const Game = Schema.bind(
  Schema.fragment({
    components: { Position, Velocity, Body, Player, Bug, Boss, Shot, HostileShot, Pickup, Turret, Rocket, Breakpoint },
    requires: [
      Schema.requires(Player, Position, Velocity, Body),
      Schema.requires(Bug, Position, Velocity, Body),
      Schema.requires(Boss, Position, Velocity, Body),
      Schema.requires(Shot, Position, Velocity, Body),
      Schema.requires(HostileShot, Position, Velocity, Body),
      Schema.requires(Pickup, Position, Body),
      Schema.requires(Turret, Position, Body),
      Schema.requires(Rocket, Position, Velocity, Body),
      Schema.requires(Breakpoint, Position, Body)
    ],
    resources: { Input, Party, LevelSpec, Language, Tiers, Hardcore, Rng, Run, Missions, Interruptions, Calls },
    events: { Fx, Chat, BugFixed, PlayerHurt, BombBlast, FlameBurst }
  }),
  Root
)
