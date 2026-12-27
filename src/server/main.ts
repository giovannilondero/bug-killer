/**
 * The production server: the built game from `dist/` and the runs, on one
 * port. `pnpm build && pnpm serve`; `PORT` picks the port (default 8080).
 * An address may hold only a couple of runs: behind a proxy or a tunnel, set
 * `TRUST_PROXY` to `cloudflare` (believe `CF-Connecting-IP`) or `forwarded`
 * (the last entry of `X-Forwarded-For`), and only if nobody can reach the
 * port around it. Left out, no header is believed, and connections from this
 * same machine are not counted.
 */
import { createServer } from "node:http"
import { resolve } from "node:path"

import { readTrust } from "./address.ts"
import { attachRuns } from "./socket.ts"
import { serveFiles } from "./static.ts"

const root = resolve(import.meta.dirname, "../../dist")
const port = Number(process.env.PORT ?? 8080)

const server = createServer(serveFiles(root))

attachRuns(server, { trust: readTrust(process.env.TRUST_PROXY) })
server.listen(port, () => console.log(`Bug Killer on http://localhost:${port}`))
