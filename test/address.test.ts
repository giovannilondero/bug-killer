import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { test } from "node:test"

import { WebSocket } from "ws"

import { SOCKET_PATH } from "../src/net/protocol.ts"
import type { ServerMessage } from "../src/net/protocol.ts"
import { peerAddress, readTrust } from "../src/server/address.ts"
import type { ProxyTrust } from "../src/server/address.ts"
import { MAX_ROOMS_PER_ADDRESS } from "../src/server/rooms.ts"
import { attachRuns } from "../src/server/socket.ts"

test("a browser's address is the socket's, or the trusted proxy's word for it", () => {
  const claimed = { "x-forwarded-for": "10.0.0.1, 203.0.113.7", "cf-connecting-ip": "198.51.100.1" }
  const table: Array<[string | undefined, Record<string, string>, ProxyTrust, string | undefined]> = [
    ["203.0.113.9", {}, null, "203.0.113.9"],
    ["2001:db8::1", {}, null, "2001:db8::1"],
    ["203.0.113.9", claimed, null, "203.0.113.9"],
    ["127.0.0.1", {}, null, undefined],
    ["127.8.8.8", claimed, null, undefined],
    ["::1", {}, null, undefined],
    ["::ffff:127.0.0.1", {}, null, undefined],
    ["::ffff:203.0.113.9", {}, null, "::ffff:203.0.113.9"],
    [undefined, {}, null, undefined],
    ["127.0.0.1", claimed, "cloudflare", "198.51.100.1"],
    ["127.0.0.1", { "x-forwarded-for": "203.0.113.7" }, "cloudflare", undefined],
    ["127.0.0.1", { "cf-connecting-ip": " " }, "cloudflare", undefined],
    ["127.0.0.1", claimed, "forwarded", "203.0.113.7"],
    ["127.0.0.1", { "x-forwarded-for": "203.0.113.7" }, "forwarded", "203.0.113.7"],
    ["203.0.113.9", {}, "forwarded", undefined],
    ["127.0.0.1", { "x-forwarded-for": "" }, "forwarded", undefined],
    ["127.0.0.1", { "x-forwarded-for": "10.0.0.1, " }, "forwarded", undefined]
  ]
  for (const [remote, headers, trust, expected] of table) assert.equal(peerAddress(remote, headers, trust), expected, JSON.stringify([remote, headers, trust]))
})

test("only the two known proxies are trusted", () => {
  assert.deepEqual(["cloudflare", "forwarded", "true", "", undefined].map(readTrust), ["cloudflare", "forwarded", null, null, null])
})

/** Opens one run more than an address may hold, all with the same header, and says how each went. */
const crowd = async (trust?: ProxyTrust) => {
  const http = createServer()
  attachRuns(http, trust === undefined ? {} : { trust })
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve))
  const { port } = http.address() as AddressInfo
  const sockets: Array<WebSocket> = []
  const answers: Array<string> = []
  try {
    for (let i = 0; i <= MAX_ROOMS_PER_ADDRESS; i++) {
      const socket = new WebSocket(`ws://127.0.0.1:${port}${SOCKET_PATH}`, { headers: { "X-Forwarded-For": `10.0.0.${i}, 203.0.113.7` } })
      sockets.push(socket)
      answers.push(
        await new Promise<string>((resolve, reject) => {
          socket.on("error", reject)
          socket.on("open", () => socket.send(JSON.stringify({ t: "create", name: `Dev${i}`, level: "glacier", locale: "en" })))
          socket.on("message", (data) => {
            const message = JSON.parse(data.toString()) as ServerMessage
            resolve(message.t === "error" ? message.code : message.t)
          })
        })
      )
    }
  } finally {
    for (const socket of sockets) socket.terminate()
    await new Promise((resolve) => http.close(resolve))
  }
  return answers
}

test("behind a trusted proxy one address holds only so many runs; an undeclared one is not counted", async () => {
  assert.deepEqual(await crowd("forwarded"), ["room", "room", "busy"])
  assert.deepEqual(await crowd(), ["room", "room", "room"])
})
