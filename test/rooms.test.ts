import assert from "node:assert/strict"
import { test } from "node:test"

import { personalImpact } from "../src/host/damage.ts"
import { arenas } from "../src/content/arenas.ts"
import type { ServerMessage } from "../src/net/protocol.ts"
import { makeRooms } from "../src/server/rooms.ts"
import type { Peer } from "../src/server/rooms.ts"

/** A browser that keeps everything the server sent it. */
const browser = (address?: string) => {
  const inbox: Array<ServerMessage> = []
  const peer: Peer = { send: (message) => inbox.push(message), ...(address === undefined ? {} : { address }) }
  const last = <T extends ServerMessage["t"]>(t: T) => [...inbox].reverse().find((m): m is Extract<ServerMessage, { t: T }> => m.t === t)
  return { peer, inbox, last }
}

const seeded = () => {
  let s = 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

const send = (rooms: ReturnType<typeof makeRooms>, who: { peer: Peer }, message: object) => rooms.receive(who.peer, JSON.stringify(message))

test("a run is created with a code, and teammates join it with their own names", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "  Ada   Lovelace ", level: "glacier", locale: "it" })
  const created = ada.last("room")
  assert.ok(created)
  assert.match(created.room.code, /^RUN-\d{4}$/)
  assert.equal(created.you, 0)
  assert.equal(created.room.members[0]?.name, "Ada Lovelace")

  send(rooms, bob, { t: "join", code: created.room.code.toLowerCase(), name: "Bob" })
  const joined = bob.last("room")
  assert.equal(joined?.you, 1)
  assert.deepEqual(ada.last("room")?.room.members.map((m) => m.name), ["Ada Lovelace", "Bob"])
})

test("names are checked: empty or already taken in the run is refused", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "it" })
  const code = ada.last("room")!.room.code
  const twin = browser()
  send(rooms, twin, { t: "join", code, name: "ada" })
  assert.equal(twin.last("error")?.code, "nameTaken")
  const blank = browser()
  send(rooms, blank, { t: "join", code, name: " \u0000 " })
  assert.equal(blank.last("error")?.code, "badName")
  const lost = browser()
  send(rooms, lost, { t: "join", code: code === "RUN-1234" ? "RUN-4321" : "RUN-1234", name: "Lost" })
  assert.equal(lost.last("error")?.code, "notFound")
})

test("only the host starts; then everyone gets frames and drives their own developer", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  send(rooms, bob, { t: "start" })
  assert.equal(bob.last("error")?.code, "notHost")

  send(rooms, ada, { t: "start" })
  assert.equal(bob.last("started")?.you, 1)
  assert.equal(rooms.room(code)?.state, "playing")
  const first = bob.last("frame")!.view
  const before = first.players.find((p) => p.slot === 1)!.position
  const adaStart = first.players.find((p) => p.slot === 0)!.position

  for (let i = 0; i < 60; i++) {
    send(rooms, bob, { t: "input", input: { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, fire: false, dash: false, bomb: false } })
    rooms.advance(1 / 60)
  }
  const frame = bob.last("frame")!
  const after = frame.view.players.find((p) => p.slot === 1)!.position
  const adaNow = frame.view.players.find((p) => p.slot === 0)!.position
  assert.ok(after.x > before.x + 150, `Bob moved from ${before.x} to ${after.x}`)
  assert.equal(adaNow.x, adaStart.x, "Ada sent nothing, and stayed put")
  assert.ok(!("level" in frame.view), "the level travels as its id, not in every frame")
})

test("bad input is bounded, not trusted", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  send(rooms, ada, { t: "start" })
  const start = ada.last("frame")!.view.players[0]!.position
  for (let i = 0; i < 30; i++) {
    send(rooms, ada, { t: "input", input: { move: { x: 1e9, y: "x" }, aim: null, fire: "yes", dash: 1, bomb: false } })
    rooms.advance(1 / 60)
  }
  const now = ada.last("frame")!.view.players[0]!.position
  assert.ok(now.x - start.x < 300, `moved ${now.x - start.x} in half a second`)
  rooms.receive(ada.peer, "{not json")
  rooms.receive(ada.peer, JSON.stringify({ t: "start", level: "../etc/passwd" }))
})

test("whoever drops mid-run keeps their seat and gets it back with the same name", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  send(rooms, ada, { t: "start" })
  rooms.leave(bob.peer)
  assert.equal(ada.last("room")?.room.members.find((m) => m.name === "Bob")?.connected, false)

  const stranger = browser()
  send(rooms, stranger, { t: "join", code, name: "Carla" })
  assert.equal(stranger.last("error")?.code, "started")

  const back = browser()
  send(rooms, back, { t: "join", code, name: "Bob" })
  assert.equal(back.last("started")?.you, 1)
  assert.equal(ada.last("room")?.room.members.find((m) => m.name === "Bob")?.connected, true)
})

test("the host leaving hands the run to the next teammate; an empty lobby closes", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  send(rooms, ada, { t: "leave" })
  assert.equal(bob.last("room")?.room.host, 1)
  send(rooms, bob, { t: "leave" })
  assert.equal(rooms.count(), 0)
})

test("four seats at most", () => {
  const rooms = makeRooms({ random: seeded() })
  const host = browser()
  send(rooms, host, { t: "create", name: "Dev0", level: "glacier", locale: "en" })
  const code = host.last("room")!.room.code
  for (const name of ["Dev1", "Dev2", "Dev3"]) send(rooms, browser(), { t: "join", code, name })
  const fifth = browser()
  send(rooms, fifth, { t: "join", code, name: "Dev4" })
  assert.equal(fifth.last("error")?.code, "full")
})

test("past the most runs the server holds, a new one is refused until one closes", () => {
  const rooms = makeRooms({ random: seeded(), maxRooms: 2 })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  send(rooms, bob, { t: "create", name: "Bob", level: "glacier", locale: "en" })
  const late = browser()
  send(rooms, late, { t: "create", name: "Late", level: "glacier", locale: "en" })
  assert.equal(late.last("error")?.code, "busy")
  assert.equal(rooms.count(), 2)
  // Joining a run that exists is still fine.
  send(rooms, late, { t: "join", code: ada.last("room")!.room.code, name: "Late" })
  assert.equal(late.last("room")?.room.members.length, 2)
  send(rooms, bob, { t: "leave" })
  const later = browser()
  send(rooms, later, { t: "create", name: "Later", level: "glacier", locale: "en" })
  assert.ok(later.last("room"))
})

test("one address holds only a couple of runs; others are not affected", () => {
  const rooms = makeRooms({ random: seeded(), maxRoomsPerAddress: 2 })
  for (const name of ["A", "B"]) send(rooms, browser("203.0.113.7"), { t: "create", name, level: "glacier", locale: "en" })
  const third = browser("203.0.113.7")
  send(rooms, third, { t: "create", name: "C", level: "glacier", locale: "en" })
  assert.equal(third.last("error")?.code, "busy")
  const elsewhere = browser("198.51.100.1")
  send(rooms, elsewhere, { t: "create", name: "D", level: "glacier", locale: "en" })
  assert.ok(elsewhere.last("room"))
})

test("when the run ends the room goes back to the lobby, and the host starts the next one", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  send(rooms, ada, { t: "start" })
  // Standing still, the developer burns out within a minute or so.
  for (let i = 0; i < 60 * 120 && ada.last("frame")!.view.run.phase !== "dead"; i++) rooms.advance(1 / 60)
  assert.equal(ada.last("frame")!.view.run.phase, "dead")
  assert.equal(ada.last("room")?.room.state, "lobby")
  send(rooms, ada, { t: "start", level: "sidequests" })
  assert.equal(ada.last("started")?.level, "sidequests")
  assert.equal(ada.last("frame")!.view.run.phase, "waves")
})

test("a Breakpoint press reaches the server and is placed for whoever sent it; malformed ones are not", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "keystone", locale: "en" })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  send(rooms, ada, { t: "start" })
  const idle = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, fire: false, dash: false, bomb: false }

  for (const breakpoint of ["yes", 1, {}, null]) {
    send(rooms, bob, { t: "input", input: { ...idle, breakpoint } })
    for (let i = 0; i < 4; i++) rooms.advance(1 / 60)
  }
  assert.deepEqual(bob.last("frame")!.view.breakpoints, [], "only `true` sets one down")

  // Pressed and released between two steps: the press still counts, once.
  send(rooms, bob, { t: "input", input: { ...idle, breakpoint: true } })
  send(rooms, bob, { t: "input", input: { ...idle, breakpoint: false } })
  for (let i = 0; i < 4; i++) rooms.advance(1 / 60)
  const view = ada.last("frame")!.view
  assert.deepEqual(view.breakpoints.map((b) => b.owner), [1], "Bob's Breakpoint, seen by Ada too")
  assert.equal(view.players.find((p) => p.slot === 1)!.breakpoints, 1)
  assert.equal(view.players.find((p) => p.slot === 0)!.breakpoints, 2, "Ada keeps hers")
})

test("the host sets hardcore in the lobby, and it reaches every teammate's run", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en", hardcore: true })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  assert.equal(bob.last("room")?.room.hardcore, true, "teammates see it in the lobby")
  send(rooms, ada, { t: "start" })
  for (const who of [ada, bob]) {
    const view = who.last("frame")!.view
    assert.equal(view.hardcore, true)
    assert.deepEqual(view.players.map((p) => p.maxHp), [1, 1])
  }

  // Back in the lobby the host may turn it off for the next run; a teammate cannot.
  for (let i = 0; i < 60 * 120 && ada.last("frame")!.view.run.phase !== "dead"; i++) rooms.advance(1 / 60)
  assert.equal(ada.last("room")?.room.state, "lobby")
  send(rooms, bob, { t: "start", hardcore: false })
  assert.equal(bob.last("error")?.code, "notHost")
  send(rooms, ada, { t: "start", hardcore: false })
  assert.equal(bob.last("room")?.room.hardcore, false)
  assert.equal(bob.last("frame")!.view.hardcore, false)
  assert.deepEqual(bob.last("frame")!.view.players.map((p) => p.maxHp), [6, 6])
})

test("a run is not hardcore unless the host says so, and only a real true counts", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  assert.equal(ada.last("room")?.room.hardcore, false)
  const cara = browser()
  send(rooms, cara, { t: "create", name: "Cara", level: "glacier", locale: "en", hardcore: "yes" })
  assert.equal(cara.last("room"), undefined, "a malformed flag is refused")
  send(rooms, ada, { t: "start", hardcore: 1 })
  assert.equal(ada.last("started"), undefined, "a malformed flag is refused")
})

test("the host can pick a bonus level in the lobby, and everyone plays it", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  send(rooms, bob, { t: "join", code: ada.last("room")!.room.code, name: "Bob" })
  send(rooms, ada, { t: "start", level: "hotdesk" })
  assert.equal(ada.last("started")?.level, "hotdesk")
  assert.equal(bob.last("started")?.level, "hotdesk")
  assert.equal(bob.last("room")?.room.level, "hotdesk")
  rooms.advance(1 / 30)
  const players = bob.last("frame")!.view.players
  assert.equal(players.length, 2)
  // The team starts near the middle of the small arena, not of the normal one.
  for (const p of players) {
    assert.ok(Math.abs(p.position.x - arenas.small.width / 2) < 200 && Math.abs(p.position.y - arenas.small.height / 2) < 200, JSON.stringify(p.position))
  }
})

test("the host picks Endless's arena, and the whole team plays in it", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "endless", locale: "en", arena: "small" })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  assert.equal(bob.last("room")?.room.arena, "small", "teammates see it in the lobby")
  send(rooms, bob, { t: "start", arena: "normal" })
  assert.equal(bob.last("error")?.code, "notHost", "a teammate cannot pick it")
  send(rooms, ada, { t: "start" })
  for (const who of [ada, bob]) assert.equal(who.last("started")?.arena, "small")
  rooms.advance(1 / 30)
  for (const p of bob.last("frame")!.view.players) {
    assert.ok(Math.abs(p.position.x - arenas.small.width / 2) < 200 && Math.abs(p.position.y - arenas.small.height / 2) < 200, JSON.stringify(p.position))
  }
})

test("an arena Endless doesn't offer is refused, and a sprint is always played in its own", () => {
  const rooms = makeRooms({ random: seeded() })
  const cara = browser()
  send(rooms, cara, { t: "create", name: "Cara", level: "endless", locale: "en", arena: "moon" })
  assert.equal(cara.last("room"), undefined, "an unknown arena is refused")
  const ada = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  assert.equal(ada.last("room")?.room.arena, "normal", "the normal arena unless the host says otherwise")
  send(rooms, ada, { t: "start", arena: 3 })
  assert.equal(ada.last("started"), undefined, "a malformed arena is refused")
  send(rooms, ada, { t: "start", arena: "small" })
  rooms.advance(1 / 30)
  // Glacier keeps the normal floor: the team starts in its middle.
  const [p] = ada.last("frame")!.view.players
  assert.ok(Math.abs(p!.position.x - arenas.normal.width / 2) < 200, JSON.stringify(p!.position))
})

test("the host's level, hardcore and Endless arena reach the teammates' lobby as soon as they change", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "endless", locale: "en" })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  send(rooms, ada, { t: "settings", hardcore: true, arena: "small" })
  assert.equal(bob.last("room")?.room.hardcore, true, "Bob sees hardcore before the run starts")
  assert.equal(bob.last("room")?.room.arena, "small")
  assert.equal(bob.last("room")?.room.state, "lobby")
  send(rooms, ada, { t: "settings", hardcore: false })
  assert.equal(bob.last("room")?.room.hardcore, false, "each change goes out")
  assert.equal(bob.last("room")?.room.arena, "small", "what the host didn't touch stays")
  send(rooms, ada, { t: "settings", level: "glacier" })
  assert.equal(bob.last("room")?.room.level, "glacier")
  send(rooms, ada, { t: "settings", level: "endless" })

  // A teammate cannot change them, and a malformed change is refused.
  send(rooms, bob, { t: "settings", hardcore: true })
  assert.equal(bob.last("error")?.code, "notHost")
  const seen = bob.inbox.length
  for (const bad of [{ t: "settings", hardcore: "yes" }, { t: "settings", arena: "moon" }, { t: "settings", arena: 3 }, { t: "settings", level: "../etc" }]) send(rooms, ada, bad)
  assert.equal(bob.inbox.length, seen, "nothing went out")
  assert.equal(rooms.room(code)?.hardcore, false)
  assert.equal(rooms.room(code)?.arena, "small")

  // And the run the host starts plays by them.
  send(rooms, ada, { t: "start" })
  assert.equal(bob.last("started")?.arena, "small")
})

test("each step uses one waiting input, and every frame says which was the last", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  send(rooms, ada, { t: "start" })
  assert.equal(ada.last("frame")?.ack, -1, "nothing stepped yet")
  const right = { move: { x: 1, y: 0 }, aim: { x: 0, y: 0 }, fire: false, dash: false, bomb: false, breakpoint: false }
  const start = ada.last("frame")!.view.players[0]!.position
  send(rooms, ada, { t: "input", inputs: [right, right], seq: 1 })
  rooms.advance(1 / 60)
  rooms.advance(1 / 60)
  const frame = ada.last("frame")!
  assert.equal(frame.ack, 1)
  assert.equal(frame.view.players[0]!.position.x, start.x + 270 * (2 / 60), "two steps, one input each")
})

test("past a few waiting inputs the oldest go, but not what they pressed", () => {
  const rooms = makeRooms({ random: seeded() })
  const ada = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  send(rooms, ada, { t: "start" })
  const still = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, fire: false, dash: false, bomb: false, breakpoint: false }
  send(rooms, ada, { t: "input", inputs: [{ ...still, dash: true }, still, still, still, still, still], seq: 5 })
  rooms.advance(1 / 60)
  rooms.advance(1 / 60)
  const frame = ada.last("frame")!
  assert.equal(frame.ack, 4, "six came, three over the limit went, and two of the rest were stepped")
  assert.ok(frame.view.players[0]!.dashCooldown > 0, "the dash in a dropped input still happened")
})

test("every seat sees the hit but only its victim receives personal feedback", () => {
  const rooms = makeRooms({ random: seeded() })
  const party = [browser(), browser(), browser()]
  const host = party[0]!
  send(rooms, host, { t: "create", name: "Ada", level: "glacier", locale: "en", hardcore: true })
  const code = host.last("room")!.room.code
  for (const [i, peer] of party.slice(1).entries()) send(rooms, peer, { t: "join", code, name: "Guest" + i })
  send(rooms, host, { t: "start" })
  const victims = new Set<number>()
  for (let i = 0; i < 1800 && victims.size < party.length; i++) {
    rooms.advance(1 / 30)
    const frame = host.last("frame")!
    for (const event of frame.fx) {
      if (event.type !== "hurt") continue
      assert.ok(frame.fx.some(f => f.type === "down" && f.slot === event.slot))
      victims.add(event.slot)
      for (const [slot, peer] of party.entries()) {
        const hit: (typeof frame.fx)[number] | undefined = peer.last("frame")!.fx.find(f => f.type === "hurt" && f.slot === event.slot)
        assert.ok(hit?.type === "hurt")
        const cue = personalImpact(hit, slot)
        if (slot !== event.slot) assert.equal(cue, null)
        else assert.ok(cue && Number.isFinite(cue.angle))
      }
    }
  }
  assert.equal(victims.size, 3)
})

/** A room with Ada (the host) and Bob, their run just started. */
const duo = (random = seeded()) => {
  const rooms = makeRooms({ random })
  const ada = browser()
  const bob = browser()
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en", hardcore: true })
  const code = ada.last("room")!.room.code
  send(rooms, bob, { t: "join", code, name: "Bob" })
  send(rooms, ada, { t: "start" })
  /** A new browser taking back the seat left by `name`. */
  const back = (name: string) => {
    const who = browser()
    send(rooms, who, { t: "join", code, name })
    return who
  }
  /** Nobody moves: hardcore burns everyone out in a few seconds. */
  const burnOut = () => {
    for (let i = 0; i < 60 * 50 && rooms.room(code)?.state === "playing"; i++) rooms.advance(1 / 60)
    assert.equal(rooms.room(code)?.state, "lobby", "the run ended")
  }
  return { rooms, ada, bob, code, back, burnOut }
}

test("a guest who comes back alone is the host, and can start the next run", () => {
  const { rooms, ada, bob, back, burnOut } = duo()
  rooms.leave(bob.peer)
  rooms.leave(ada.peer)
  const guest = back("Bob")
  assert.equal(guest.last("room")?.room.host, 1, "the seat that is there, not Ada's empty one")
  burnOut()
  send(rooms, guest, { t: "start" })
  assert.equal(guest.last("error"), undefined)
  assert.equal(guest.last("room")?.room.state, "playing")
})

test("a guest who comes back alone after the run ended can start the next one too", () => {
  const { rooms, ada, bob, back, burnOut } = duo()
  rooms.leave(bob.peer)
  rooms.leave(ada.peer)
  burnOut()
  const guest = back("Bob")
  assert.equal(guest.last("room")?.room.host, 1)
  send(rooms, guest, { t: "start" })
  assert.equal(guest.last("room")?.room.state, "playing")
})

test("someone new who finds only empty seats after the run is the host", () => {
  const { rooms, ada, bob, back, burnOut } = duo()
  rooms.leave(bob.peer)
  rooms.leave(ada.peer)
  burnOut()
  assert.equal(back("Carla").last("room")?.room.host, 2)
})

test("when everyone drops and comes back, whoever is first is the one host", () => {
  for (const order of [["Ada", "Bob"], ["Bob", "Ada"]]) {
    const { rooms, ada, bob, back, burnOut } = duo()
    rooms.leave(ada.peer)
    rooms.leave(bob.peer)
    const [first, second] = order.map(back)
    assert.equal(first!.last("room")?.room.host, first!.last("room")?.you)
    assert.equal(second!.last("room")?.room.host, first!.last("room")?.you, "everyone is told the same host")
    burnOut()
    send(rooms, second!, { t: "start" })
    assert.equal(second!.last("error")?.code, "notHost")
    send(rooms, first!, { t: "start" })
    assert.equal(first!.last("room")?.room.state, "playing")
  }
})

/** What a browser coming back to a run that is over is told, in order: the final frame, and nothing it missed. */
const assertFinal = (who: ReturnType<typeof browser>, phase: "dead" | "cleared", slot: number) => {
  assert.deepEqual(who.inbox.map((m) => m.t), ["room", "started", "frame"])
  assert.equal(who.last("room")?.room.state, "lobby")
  assert.equal(who.last("started")?.you, slot)
  const frame = who.last("frame")!
  assert.equal(frame.view.run.phase, phase)
  assert.ok(!("level" in frame.view))
  assert.equal(frame.ack, -1, "a new connection numbers its inputs from scratch")
  assert.deepEqual([frame.fx, frame.chat], [[], []])
}

test("whoever comes back after the team burned out gets the final frame, and only they do", () => {
  const { rooms, ada, bob, back, burnOut } = duo()
  rooms.leave(bob.peer)
  burnOut()
  const seen = ada.inbox.length
  const returned = back("Bob")
  assertFinal(returned, "dead", 1)
  assert.equal(returned.last("frame")!.step, ada.last("frame")!.step)
  assert.deepEqual(ada.inbox.slice(seen).map((m) => m.t), ["room"], "Ada only hears that Bob is back")
})

test("a run that is over is told as it was played, not as the host has set up the next one", () => {
  const { rooms, ada, bob, back, burnOut } = duo()
  rooms.leave(bob.peer)
  burnOut()
  send(rooms, ada, { t: "settings", level: "endless", arena: "small" })
  const returned = back("Bob")
  assert.equal(returned.last("room")?.room.level, "endless", "the lobby shows the next one")
  assert.equal(returned.last("started")?.level, "glacier")
  assert.equal(returned.last("started")?.arena, "normal")
})

type Frame = Extract<ServerMessage, { t: "frame" }>

/** Kites the nearest bug and shoots it. */
const autopilot = (view: Frame["view"], slot: number) => {
  const me = view.players.find((p) => p.slot === slot)!.position
  const away = (at: { x: number; y: number }) => Math.hypot(at.x - me.x, at.y - me.y)
  const nearest = [...view.bugs, ...view.bosses].map((t) => t.position).sort((a, b) => away(a) - away(b))[0]
  if (!nearest) return { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, fire: false, dash: false, bomb: false, breakpoint: false }
  const far = away(nearest) || 1
  const [x, y] = [(me.x - nearest.x) / far, (me.y - nearest.y) / far]
  const back = far < 220 ? 1 : -0.4
  return { move: { x: x * back - y * 0.6, y: y * back + x * 0.6 }, aim: nearest, fire: true, dash: far < 60, bomb: view.bugs.length > 12, breakpoint: false }
}

test("a sprint the team cleared while a teammate was away reaches them when they come back", () => {
  const rooms = makeRooms({ random: seeded() })
  const party = [browser(), browser(), browser()]
  const [ada, , cara] = party as [ReturnType<typeof browser>, ReturnType<typeof browser>, ReturnType<typeof browser>]
  send(rooms, ada, { t: "create", name: "Ada", level: "glacier", locale: "en" })
  const code = ada.last("room")!.room.code
  for (const [i, who] of party.slice(1).entries()) send(rooms, who, { t: "join", code, name: ["Bob", "Cara"][i] })
  send(rooms, ada, { t: "start" })
  let away = false
  for (let i = 0; i < 60 * 120 && rooms.room(code)?.state === "playing"; i++) {
    const { view } = ada.last("frame")!
    if (!away && view.run.phase === "boss") {
      rooms.leave(cara.peer)
      away = true
    }
    for (const [slot, who] of party.entries()) send(rooms, who, { t: "input", input: autopilot(view, slot) })
    rooms.advance(1 / 60)
  }
  assert.ok(away, "Cara missed the boss")
  assert.equal(ada.last("frame")!.view.run.phase, "cleared", "three autopilots win Glacier")
  const returned = browser()
  send(rooms, returned, { t: "join", code, name: "Cara" })
  assertFinal(returned, "cleared", 2)
  assert.equal(returned.last("frame")!.view.run.score, ada.last("frame")!.view.run.score)
})

test("whoever comes back mid-run is told of the run, and gets the next frame with everyone", () => {
  const { rooms, bob, back } = duo()
  rooms.leave(bob.peer)
  rooms.advance(1 / 30)
  const returned = back("Bob")
  assert.deepEqual(returned.inbox.map((m) => m.t), ["room", "started"])
  rooms.advance(1 / 30)
  assert.equal(returned.last("frame")?.view.run.phase, "waves")
})

const press = { move: { x: 0, y: 0 }, aim: { x: 0, y: 0 }, fire: false, dash: false, bomb: true, breakpoint: false }

test("a bomb pressed late in one run is not spent in the next", () => {
  const { rooms, ada, bob, back, burnOut } = duo()
  assert.equal(bob.last("started")?.run, 1)
  burnOut()
  // Sent while the results were on screen: no run is there to play it.
  send(rooms, bob, { t: "input", inputs: [press], seq: 0, run: 1 })
  send(rooms, ada, { t: "start" })
  for (const who of [ada, bob]) assert.equal(who.last("started")?.run, 2)
  const bombs = () => bob.last("frame")!.view.players.find((p) => p.slot === 1)!.bombs
  const before = bombs()
  assert.ok(before > 0)
  // And the one that arrives once the next run is on.
  send(rooms, bob, { t: "input", inputs: [press], seq: 1, run: 1 })
  rooms.advance(1 / 30)
  assert.equal(bombs(), before)
  assert.equal(bob.last("frame")!.ack, -1, "not stepped at all")
  send(rooms, bob, { t: "input", inputs: [press], seq: 2, run: 2 })
  rooms.advance(1 / 30)
  assert.equal(bombs(), before - 1, "one of this run is")

  rooms.leave(bob.peer)
  assert.equal(back("Bob").last("started")?.run, 2, "whoever comes back learns the number too")
})

test("inputs from a page that does not number its runs are played in the current one", () => {
  const { rooms, ada, bob, burnOut } = duo()
  burnOut()
  send(rooms, ada, { t: "start" })
  const before = bob.last("frame")!.view.players[1]!.bombs
  send(rooms, bob, { t: "input", inputs: [press], seq: 0 })
  rooms.advance(1 / 30)
  assert.equal(bob.last("frame")!.view.players[1]!.bombs, before - 1)
})
