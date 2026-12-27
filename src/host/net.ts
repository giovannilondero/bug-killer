/**
 * The browser's side of a multiplayer run: the socket to the run server,
 * and the frames it sends, smoothed so that 30 updates a second draw like 60
 * even when the network delivers them unevenly.
 */
import type { Level } from "../content/levels.ts"
import { KEEPALIVE_MS, SOCKET_PATH } from "../net/protocol.ts"
import type { ClientMessage, NetView, ServerMessage } from "../net/protocol.ts"
import { DT } from "../sim/constants.ts"
import type { View } from "../sim/simulation.ts"
import { interpolateView } from "./interpolate.ts"

export interface Connection {
  readonly send: (message: ClientMessage) => void
  readonly close: () => void
}

/** Opens the socket on the same host that served the page (the dev server or production). */
export const connect = (handlers: { readonly message: (message: ServerMessage) => void; readonly closed: () => void }): Connection => {
  const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${SOCKET_PATH}`)
  const queue: Array<string> = []
  let closing = false
  socket.addEventListener("open", () => {
    for (const data of queue.splice(0)) socket.send(data)
  })
  socket.addEventListener("message", (event) => {
    // Whatever was still on its way when this browser hung up is not for it any more.
    if (closing || typeof event.data !== "string") return
    try {
      handlers.message(JSON.parse(event.data) as ServerMessage)
    } catch (error) {
      console.error("bad message from the run server", error)
    }
  })
  const send = (message: ClientMessage) => {
    const data = JSON.stringify(message)
    if (socket.readyState === WebSocket.OPEN) socket.send(data)
    else if (socket.readyState === WebSocket.CONNECTING) queue.push(data)
  }
  // Between inputs (in the lobby, on the results screen) the server would not hear from this browser otherwise.
  const keepalive = setInterval(() => send({ t: "ping" }), KEEPALIVE_MS)
  socket.addEventListener("close", () => {
    clearInterval(keepalive)
    if (!closing) handlers.closed()
  })
  return {
    send,
    close: () => {
      closing = true
      socket.close()
    }
  }
}

/** The first wait before trying to get back into a run; each one after it is twice as long, up to the longest. */
const REJOIN_FIRST_MS = 500
const REJOIN_LONGEST_MS = 4000
/** As long as the server keeps a run nobody is connected to: after that there may be nothing to come back to. */
const REJOIN_FOR_MS = 60000
/** A server that says nothing for this long is not going to: the next try gets a socket of its own. */
export const REJOIN_ANSWER_MS = 5000

/** How long to wait before the next try to rejoin, after `tries` of them and `elapsed` ms without a connection; null when it is time to stop. */
export const rejoinWait = (tries: number, elapsed: number): number | null => {
  const wait = Math.min(REJOIN_LONGEST_MS, REJOIN_FIRST_MS * 2 ** tries)
  return elapsed + wait > REJOIN_FOR_MS ? null : wait
}

/** Frames leave the server every other step: this far apart on its clock. */
const FRAME_MS = 2 * DT * 1000
/** The recent frames the buffer learns the network from: ten seconds of them. */
const WINDOW = 300
/** The buffer waits for all but the latest 1% of frames: past that, each late frame would cost every other one more delay. */
const LATE_SHARE = 0.01
/** Never closer to the newest frame than one frame and a margin, never further than a quarter second. */
const MIN_DELAY_MS = FRAME_MS + 5
const MAX_DELAY_MS = 250
/** How fast the drawn moment may slide toward where it should be: the screen runs at most 10% slow or fast, it never jumps. */
const DRIFT = 0.1
/** Further off than this (the first frame, a long stall), the screen just catches up. */
const SNAP_MS = 500
/** Enough frames to cover the longest delay. */
const KEEP = 16

interface Timed {
  /** When the server stepped this frame, on its clock. */
  readonly server: number
  readonly view: NetView
}

/**
 * A jitter buffer: frames are placed on the server's clock, and the screen
 * draws a little behind the newest one, as far behind as late frames need.
 * Placing them on arrival instead would turn every late frame into a freeze
 * and then a jump.
 */
export const makeFrames = () => {
  let frames: Array<Timed> = []
  /** For each recent frame, when it arrived minus when the server stepped it: the network's delay plus the two clocks' offset. */
  let offsets: Array<number> = []
  /** Local time minus this is the server moment the screen should draw. */
  let target = 0
  /** The same for the moment the screen does draw: it slides toward `target`. */
  let behind: number | null = null
  let sampledAt = 0
  return {
    push: (view: NetView, step: number, at = performance.now()) => {
      const server = step * DT * 1000
      // A step back is a new run's clock.
      if (server < (frames[frames.length - 1]?.server ?? 0)) {
        frames = []
        offsets = []
        behind = null
      }
      frames.push({ server, view })
      if (frames.length > KEEP) frames = frames.slice(-KEEP)
      offsets.push(at - server)
      if (offsets.length > WINDOW) offsets = offsets.slice(-WINDOW)
      // The quickest frame sets the base; how much later the slow ones came sets the delay.
      const sorted = [...offsets].sort((a, b) => a - b)
      const base = sorted[0]!
      const late = sorted[sorted.length - 1 - Math.floor(sorted.length * LATE_SHARE)]! - base
      target = base + Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_MS, FRAME_MS + late))
    },
    reset: () => {
      frames = []
      offsets = []
      behind = null
    },
    latest: (): NetView | null => frames[frames.length - 1]?.view ?? null,
    /** The world at the moment the buffer draws, between the two frames around it, followed by `slot`'s developer. */
    sample: (level: Level, slot: number, now = performance.now()): View | null => {
      const last = frames[frames.length - 1]
      if (!last) return null
      const elapsed = now - sampledAt
      sampledAt = now
      if (behind === null || Math.abs(target - behind) > SNAP_MS) behind = target
      else behind += Math.max(-DRIFT * elapsed, Math.min(DRIFT * elapsed, target - behind))
      const time = now - behind
      let a = frames[0]!
      // Before the oldest frame there is only the oldest frame: a newer one would show what has not happened yet.
      let b = time < a.server ? a : last
      for (let i = frames.length - 1; i > 0; i--) {
        if (frames[i - 1]!.server <= time) {
          a = frames[i - 1]!
          b = frames[i]!
          break
        }
      }
      const k = b.server === a.server ? 1 : Math.max(0, Math.min(1, (time - a.server) / (b.server - a.server)))
      return interpolateView(a.view, b.view, level, slot, k)
    }
  }
}
