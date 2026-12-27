import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { connect } from "node:net"
import type { AddressInfo, Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Duplex } from "node:stream"
import { test } from "node:test"
import type { TestContext } from "node:test"

import { attachRuns } from "../src/server/socket.ts"
import { serveFiles } from "../src/server/static.ts"

/** A server on a small built game, with a secret next to it. */
const serve = async (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), "bug-killer-"))
  const root = join(dir, "dist")
  mkdirSync(join(root, "assets"), { recursive: true })
  writeFileSync(join(root, "index.html"), "the game")
  writeFileSync(join(root, "assets", "main.js"), "script")
  writeFileSync(join(dir, "secret.txt"), "secret")
  const server = createServer(serveFiles(root))
  const sockets = new Set<Socket>()
  server.on("connection", (socket) => sockets.add(socket))
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  t.after(() => {
    server.close()
    // An upgraded connection is no longer the HTTP server's to close.
    for (const socket of sockets) socket.destroy()
    rmSync(dir, { recursive: true, force: true })
  })
  const { port } = server.address() as AddressInfo
  /** The bytes exactly as written: `fetch` would tidy the path up first. */
  const raw = (head: string) =>
    new Promise<string>((resolve, reject) => {
      const socket = connect(port, "127.0.0.1", () => socket.write(`${head}\r\nHost: localhost\r\nConnection: close\r\n\r\n`))
      let answer = ""
      socket.setTimeout(2000, () => socket.destroy(new Error(`no answer to ${head}`)))
      socket.on("data", (data) => (answer += data)).on("end", () => resolve(answer)).on("error", reject)
    })
  return { server, root, port, raw, get: (path: string) => fetch(`http://127.0.0.1:${port}${path}`) }
}

test("a malformed address is answered 400, and the server goes on", async (t) => {
  const { raw, get } = await serve(t)
  for (const path of ["/%", "/%E0%A4%A", "//"]) {
    assert.match(await raw(`GET ${path} HTTP/1.1`), /^HTTP\/1\.1 400 /, path)
    assert.equal(await (await get("/")).text(), "the game")
  }
})

test("files are served as they are, and any other path is the game", async (t) => {
  const { raw, get } = await serve(t)
  const script = await get("/assets/main.js")
  assert.equal(await script.text(), "script")
  assert.equal(script.headers.get("content-type"), "text/javascript; charset=utf-8")
  assert.equal(script.headers.get("cache-control"), "public, max-age=31536000, immutable")
  for (const path of ["/", "/runs/none", "/assets", "/%00"]) {
    const page = await get(path)
    assert.equal(page.status, 200, path)
    assert.equal(await page.text(), "the game", path)
    assert.equal(page.headers.get("cache-control"), null, path)
  }
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt"]) assert.match(await raw(`GET ${path} HTTP/1.1`), /^HTTP\/1\.1 200 [^]*the game/, path)
})

test("without a built game the answer is 404", async (t) => {
  const { root, get } = await serve(t)
  rmSync(root, { recursive: true })
  assert.equal((await get("/")).status, 404)
})

test("a malformed WebSocket request does not stop the server either", async (t) => {
  const { server, port, get } = await serve(t)
  attachRuns(server)
  const upgrade = "HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"
  for (const path of ["//", "/elsewhere"]) {
    const socket = connect(port, "127.0.0.1", () => socket.write(`GET ${path} ${upgrade}`))
    socket.on("error", () => {})
    const held = await new Promise<Duplex>((resolve) => server.once("upgrade", (_request, theirs) => resolve(theirs)))
    const closed = new Promise((resolve) => held.once("close", resolve))
    // The browser is cut off, not closed.
    socket.resetAndDestroy()
    await closed
    assert.equal(await (await get("/")).text(), "the game", path)
  }
})
