/**
 * The run server's rooms, without the network: who is in which run, the
 * lobby, and the simulation each running room steps. The WebSocket layer
 * (`socket.ts`) feeds it messages and a clock; tests drive it directly.
 */
import { Inspector } from "@typeonce/ritmo"

import type { ArenaId } from "../content/arenas.ts"
import { isLocale } from "../content/i18n.ts"
import type { Locale } from "../content/i18n.ts"
import { bonusLevels, endlessIn, endlessLevel, levelIds, levels } from "../content/levels.ts"
import type { Level, LevelId } from "../content/levels.ts"
import { cleanName, readClientMessage } from "../net/protocol.ts"
import type { ErrorCode, Member, NetView, RoomInfo, ServerMessage } from "../net/protocol.ts"
import { DT, PARTY } from "../sim/constants.ts"
import { Game, Run } from "../sim/schema.ts"
import type { ChatValue, FxValue, InputValue } from "../sim/schema.ts"
import { createSimulation, idleInput } from "../sim/simulation.ts"

type Simulation = Extract<ReturnType<typeof createSimulation>, { ok: true }>["value"]

/** Frames go out every other step: 30 a second. */
const STEPS_PER_FRAME = 2
/** A running room nobody is connected to waits this long for someone to come back. */
const EMPTY_GRACE_SECONDS = 60
const MAX_STEPS_PER_ADVANCE = 5
/**
 * Steps of input a seat may have waiting. Each step uses one, so a browser's
 * inputs move its developer exactly as it predicted; past a few, the wait
 * only adds delay for everyone else, and the oldest go.
 */
const QUEUE_MAX = 3
/** Every run steps in one thread: past a handful, they would all lag together. */
export const MAX_ROOMS = 10
/** So that one address cannot hold every run, while an office still fits two teams. */
export const MAX_ROOMS_PER_ADDRESS = 2

const playable: ReadonlyArray<Level> = [...levels, endlessLevel, ...bonusLevels]
export const isLevelId = (id: unknown): id is LevelId => (levelIds as ReadonlyArray<unknown>).includes(id)
/** The level a run plays: Endless in the host's arena, anything else in its own. */
const levelOf = (id: LevelId, arena: ArenaId): Level => {
  const level = playable.find((candidate) => candidate.id === id) ?? endlessLevel
  return level.endless ? endlessIn(arena) : level
}

/** Only how the run is going: asked several times a step, when the whole view is needed once a frame. */
const PhaseInspector = Game.Inspector("BugKiller/Phase", { resources: { run: Game.System.readResource(Run) } }, ({ resources }) => resources.run.get().phase)

/** One browser connection, as the rooms see it. */
export interface Peer {
  readonly send: (message: ServerMessage) => void
  /** Where the browser connects from, when the server knows it; without it only `maxRooms` applies. */
  readonly address?: string
}

interface Seat {
  slot: number
  name: string
  peer: Peer | null
  /** Inputs not stepped yet, oldest first, with their browser's numbers (none from a page that does not number them). */
  queue: Array<{ readonly input: InputValue; readonly seq?: number }>
  /** The number of the last input stepped: every frame tells the browser, so it knows what is left to predict. */
  ack: number
}

interface Room {
  readonly code: string
  level: LevelId
  locale: Locale
  hardcore: boolean
  arena: ArenaId
  host: number
  seats: Array<Seat>
  sim: Simulation | null
  /** What the run is played on: between runs the host may already have picked something else for the next. */
  played: { readonly level: LevelId; readonly arena: ArenaId }
  /** How many runs the room has started: the number of the one being played, or of the last. */
  run: number
  /** Each seat's latest input; a dash, bomb or Breakpoint is kept until a step uses it. */
  inputs: Array<InputValue>
  fx: Array<FxValue>
  chat: Array<ChatValue>
  pending: number
  steps: number
  emptyFor: number
}

export interface RoomsOptions {
  /** Defaults to `Math.random`; tests pass a seeded one. */
  readonly random?: () => number
  /** Defaults to `MAX_ROOMS`. */
  readonly maxRooms?: number
  /** Defaults to `MAX_ROOMS_PER_ADDRESS`. */
  readonly maxRoomsPerAddress?: number
}

export const makeRooms = (options: RoomsOptions = {}) => {
  const random = options.random ?? Math.random
  const maxRooms = options.maxRooms ?? MAX_ROOMS
  const maxRoomsPerAddress = options.maxRoomsPerAddress ?? MAX_ROOMS_PER_ADDRESS
  const rooms = new Map<string, Room>()
  const where = new Map<Peer, { room: Room; slot: number }>()

  const info = (room: Room): RoomInfo => ({
    code: room.code,
    state: room.sim && !over(room) ? "playing" : "lobby",
    level: room.level,
    hardcore: room.hardcore,
    arena: room.arena,
    host: room.host,
    members: room.seats.map((seat): Member => ({ slot: seat.slot, name: seat.name, color: colorOf(seat.slot), connected: seat.peer !== null }))
  })

  const colorOf = (slot: number) => PARTY.colors[slot % PARTY.colors.length] ?? PARTY.colors[0]

  const over = (room: Room) => {
    if (!room.sim) return false
    const phase = Inspector.run(room.sim.runtime, PhaseInspector)
    return phase === "dead" || phase === "cleared"
  }

  const broadcast = (room: Room, message: (seat: Seat) => ServerMessage) => {
    for (const seat of room.seats) seat.peer?.send(message(seat))
  }

  const announce = (room: Room) => {
    const shared = info(room)
    broadcast(room, (seat) => ({ t: "room", room: shared, you: seat.slot }))
  }

  /** `input`, also pressing whatever `earlier` pressed. */
  const withPresses = (input: InputValue, earlier: InputValue): InputValue => ({
    ...input,
    dash: earlier.dash || input.dash,
    bomb: earlier.bomb || input.bomb,
    breakpoint: earlier.breakpoint || input.breakpoint
  })

  const fail = (peer: Peer, code: ErrorCode) => peer.send({ t: "error", code })

  const newCode = (): string => {
    for (;;) {
      const code = `RUN-${String(Math.floor(random() * 10000)).padStart(4, "0")}`
      if (!rooms.has(code)) return code
    }
  }

  const freeSlot = (room: Room): number | null => {
    for (let slot = 0; slot < PARTY.maxPlayers; slot++) {
      if (!room.seats.some((seat) => seat.slot === slot)) return slot
    }
    return null
  }

  /** Rooms where someone connected from `address` is seated. */
  const roomsFrom = (address: string) => {
    let count = 0
    for (const room of rooms.values()) if (room.seats.some((seat) => seat.peer?.address === address)) count += 1
    return count
  }

  const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0

  /** While anyone is connected the host is one of them: only the host can start the next run. */
  const keepHost = (room: Room) => {
    const connected = room.seats.filter((seat) => seat.peer !== null)
    if (connected.some((seat) => seat.slot === room.host)) return
    // With nobody there the host stays who it was, until someone comes back.
    room.host = connected[0]?.slot ?? room.host
  }

  const seatPeer = (room: Room, seat: Seat, peer: Peer) => {
    seat.peer = peer
    // A new connection numbers its inputs from scratch.
    seat.queue = []
    seat.ack = -1
    where.set(peer, { room, slot: seat.slot })
    keepHost(room)
  }

  const leave = (peer: Peer) => {
    const at = where.get(peer)
    if (!at) return
    where.delete(peer)
    const { room } = at
    const seat = room.seats.find((s) => s.slot === at.slot)
    if (!seat) return
    if (room.sim && !over(room)) {
      // Mid-run the seat stays: the developer stands still until they come back.
      seat.peer = null
      seat.queue = []
      room.inputs[seat.slot] = { ...idleInput, aim: room.inputs[seat.slot]?.aim ?? idleInput.aim }
    } else {
      room.seats = room.seats.filter((s) => s !== seat)
    }
    if (room.seats.every((s) => s.peer === null) && !(room.sim && !over(room))) {
      rooms.delete(room.code)
      return
    }
    keepHost(room)
    announce(room)
  }

  const started = (room: Room, seat: Seat): ServerMessage => ({ t: "started", ...room.played, locale: room.locale, you: seat.slot, run: room.run })

  const start = (room: Room, level: LevelId, hardcore: boolean, arena: ArenaId) => {
    // Whoever left between runs does not get a seat in the next one.
    room.seats = room.seats.filter((seat) => seat.peer !== null)
    room.level = level
    room.hardcore = hardcore
    room.arena = arena
    room.played = { level, arena }
    const party = room.seats.map((seat) => ({ slot: seat.slot, name: seat.name, color: colorOf(seat.slot) }))
    room.inputs = []
    for (const seat of room.seats) {
      room.inputs[seat.slot] = idleInput
      seat.queue = []
    }
    room.fx = []
    room.chat = []
    const made = createSimulation({
      level: levelOf(level, arena),
      seed: Math.floor(random() * 2 ** 31),
      locale: room.locale,
      hardcore,
      party,
      inputs: { snapshot: () => room.inputs.map((input) => input ?? idleInput) },
      presentation: { fx: (event) => room.fx.push(event), chat: (event) => room.chat.push(event) }
    })
    if (!made.ok) {
      room.sim = null
      return
    }
    room.sim = made.value
    room.pending = 0
    room.steps = 0
    room.run += 1
    broadcast(room, (seat) => started(room, seat))
    announce(room)
    sendFrame(room)
  }

  /** The world as it travels: the level goes as its id, in `started`. */
  const netView = (sim: Simulation): NetView => {
    const { level: _level, ...view } = sim.view()
    return view
  }

  const sendFrame = (room: Room) => {
    if (!room.sim) return
    const view = netView(room.sim)
    const fx = room.fx
    const chat = room.chat
    room.fx = []
    room.chat = []
    broadcast(room, (seat) => ({ t: "frame", step: room.steps, ack: seat.ack, view, fx, chat }))
  }

  const receive = (peer: Peer, raw: string) => {
    const message = readClientMessage(raw, isLevelId, isLocale)
    if (!message) return
    const at = where.get(peer)
    switch (message.t) {
      case "create": {
        const name = cleanName(message.name)
        if (!name) return fail(peer, "badName")
        if (at) leave(peer)
        if (rooms.size >= maxRooms) return fail(peer, "busy")
        if (peer.address !== undefined && roomsFrom(peer.address) >= maxRoomsPerAddress) return fail(peer, "busy")
        const room: Room = {
          code: newCode(),
          level: message.level,
          locale: message.locale,
          hardcore: message.hardcore === true,
          arena: message.arena ?? "normal",
          host: 0,
          seats: [],
          sim: null,
          played: { level: message.level, arena: message.arena ?? "normal" },
          run: 0,
          inputs: [],
          fx: [],
          chat: [],
          pending: 0,
          steps: 0,
          emptyFor: 0
        }
        rooms.set(room.code, room)
        const seat: Seat = { slot: 0, name, peer: null, queue: [], ack: -1 }
        room.seats.push(seat)
        seatPeer(room, seat, peer)
        announce(room)
        return
      }
      case "join": {
        const name = cleanName(message.name)
        if (!name) return fail(peer, "badName")
        const room = rooms.get(message.code)
        if (!room) return fail(peer, "notFound")
        if (at?.room === room) return
        const running = room.sim !== null && !over(room)
        const namesake = room.seats.find((seat) => sameName(seat.name, name))
        if (namesake && namesake.peer === null) {
          // Coming back to a seat left mid-run: same name, same developer.
          if (at) leave(peer)
          seatPeer(room, namesake, peer)
          announce(room)
          if (room.sim) {
            peer.send(started(room, namesake))
            // The run ended without them and no more frames are coming: the last one says how it went.
            if (!running) peer.send({ t: "frame", step: room.steps, ack: namesake.ack, view: netView(room.sim), fx: [], chat: [] })
          }
          return
        }
        if (namesake) return fail(peer, "nameTaken")
        if (running) return fail(peer, "started")
        const slot = freeSlot(room)
        if (slot === null) return fail(peer, "full")
        if (at) leave(peer)
        const seat: Seat = { slot, name, peer: null, queue: [], ack: -1 }
        room.seats.push(seat)
        room.seats.sort((a, b) => a.slot - b.slot)
        seatPeer(room, seat, peer)
        announce(room)
        return
      }
      case "start": {
        if (!at) return
        if (at.room.host !== at.slot) return fail(peer, "notHost")
        if (at.room.sim && !over(at.room)) return
        start(at.room, message.level ?? at.room.level, message.hardcore ?? at.room.hardcore, message.arena ?? at.room.arena)
        return
      }
      case "settings": {
        if (!at) return
        if (at.room.host !== at.slot) return fail(peer, "notHost")
        if (at.room.sim && !over(at.room)) return
        at.room.level = message.level ?? at.room.level
        at.room.hardcore = message.hardcore ?? at.room.hardcore
        at.room.arena = message.arena ?? at.room.arena
        announce(at.room)
        return
      }
      case "input": {
        // Between runs there is nothing to play an input in, and the next run must not find it waiting.
        if (!at || !at.room.sim || over(at.room)) return
        // Sent late in an earlier run. A page loaded before runs were numbered says none: its inputs are this run's.
        if (message.run !== undefined && message.run !== at.room.run) return
        const seat = at.room.seats.find((s) => s.slot === at.slot)
        if (!seat) return
        const { inputs, seq } = message
        inputs.forEach((input, i) => seat.queue.push(seq === undefined ? { input } : { input, seq: seq - (inputs.length - 1 - i) }))
        while (seat.queue.length > QUEUE_MAX) {
          // The oldest goes, but a press in it still happens, on the next step.
          const oldest = seat.queue.shift()!
          const next = seat.queue[0]!
          seat.queue[0] = { ...next, input: withPresses(next.input, oldest.input) }
        }
        return
      }
      case "leave":
        leave(peer)
        return
      case "ping":
        // Only says the browser is still there: the socket layer keeps track of that.
        return
    }
  }

  /** Steps every running room by `seconds` of wall time, and sends the frames that are due. */
  const advance = (seconds: number) => {
    for (const room of rooms.values()) {
      if (!room.sim) continue
      const connected = room.seats.some((seat) => seat.peer !== null)
      room.emptyFor = connected ? 0 : room.emptyFor + seconds
      if (room.emptyFor > EMPTY_GRACE_SECONDS) {
        rooms.delete(room.code)
        continue
      }
      if (over(room)) continue
      room.pending = Math.min(room.pending + seconds, DT * MAX_STEPS_PER_ADVANCE)
      while (room.pending >= DT) {
        room.pending -= DT
        // One waiting input per seat a step; with none, the developer keeps doing what they did.
        for (const seat of room.seats) {
          const next = seat.queue.shift()
          if (!next) continue
          room.inputs[seat.slot] = next.input
          if (next.seq !== undefined) seat.ack = next.seq
        }
        const stepped = room.sim.step()
        if (!stepped.ok) {
          console.error(`run ${room.code} failed`, stepped.error)
          room.sim = null
          announce(room)
          break
        }
        // A dash, a bomb or a Breakpoint is one press: used by this step, gone for the next.
        room.inputs = room.inputs.map((input) => input && { ...input, dash: false, bomb: false, breakpoint: false })
        room.steps += 1
        if (room.steps % STEPS_PER_FRAME === 0 || over(room)) sendFrame(room)
        if (over(room)) {
          // Back to the lobby: the host can start the next run from the results screen.
          announce(room)
          break
        }
      }
    }
  }

  return {
    receive,
    leave,
    advance,
    /** For tests and the server log. */
    count: () => rooms.size,
    room: (code: string) => {
      const room = rooms.get(code)
      return room ? info(room) : null
    }
  }
}

export type Rooms = ReturnType<typeof makeRooms>
