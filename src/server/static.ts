/**
 * The built game's files over HTTP, for the production server (`main.ts`).
 */
import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import type { RequestListener } from "node:http"
import { extname, join, normalize } from "node:path"

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
}

/** The file a request names, or null when its address makes no sense. */
const pathOf = (url: string | undefined): string | null => {
  try {
    return normalize(decodeURIComponent(new URL(url ?? "/", "http://localhost").pathname))
  } catch {
    return null
  }
}

/** Answers with the files under `root`; every path that is not one of them is the game. */
export const serveFiles = (root: string): RequestListener => async (request, response) => {
  const path = pathOf(request.url)
  // Said here: nobody catches what this throws, and the whole server would stop with every run in it.
  if (path === null) {
    response.writeHead(400).end()
    return
  }
  let file = join(root, path)
  // Nothing outside dist/, and every unknown path is the game.
  if (!file.startsWith(root)) file = join(root, "index.html")
  const found = await stat(file).catch(() => null)
  if (!found || found.isDirectory()) file = join(root, "index.html")
  response.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream")
  if (file.includes(`${join(root, "assets")}`)) response.setHeader("Cache-Control", "public, max-age=31536000, immutable")
  const missing = () => {
    // Cut short halfway: too late for a status, so the browser sees the connection drop.
    if (response.headersSent) response.destroy()
    else response.writeHead(404).end()
  }
  createReadStream(file).on("error", missing).pipe(response)
}
