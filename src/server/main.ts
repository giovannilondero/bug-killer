/**
 * The production server: the built game from `dist/` and the runs, on one
 * port. `pnpm build && pnpm serve`; `PORT` picks the port (default 8080).
 */
import { createServer } from "node:http"
import { resolve } from "node:path"

import { attachRuns } from "./socket.ts"
import { serveFiles } from "./static.ts"

const root = resolve(import.meta.dirname, "../../dist")
const port = Number(process.env.PORT ?? 8080)

const server = createServer(serveFiles(root))

attachRuns(server)
server.listen(port, () => console.log(`Bug Killer on http://localhost:${port}`))
