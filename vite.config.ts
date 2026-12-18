import { defineConfig } from "vite"
import type { Plugin } from "vite"

import { attachRuns } from "./src/server/socket.ts"

/** The multiplayer runs, served by the dev and preview servers themselves. */
const runs = (): Plugin => ({
  name: "bug-killer-runs",
  configureServer: (server) => {
    if (server.httpServer) attachRuns(server.httpServer as import("node:http").Server)
  },
  configurePreviewServer: (server) => {
    attachRuns(server.httpServer as import("node:http").Server)
  }
})

// `vite build --mode bench` adds the renderer bench page (bench/index.html) as a second entry, for measuring on
// real devices. The game's own build has a single entry and carries none of the bench.
export default defineConfig(({ mode }) => ({
  plugins: [runs()],
  server: { port: 5199 },
  // Keep the engine cacheable across art updates, behind the same dynamic import.
  build: {
    rolldownOptions: {
      ...(mode === "bench" ? { input: { main: "index.html", bench: "bench/index.html" } } : {}),
      output: {
        codeSplitting: {
          groups: [
            { name: "three-core", test: /[/\\]three[/\\]build[/\\]three\.core\.js$/, priority: 2 },
            { name: "three-webgl", test: /[/\\]three[/\\]build[/\\]/ }
          ]
        }
      }
    }
  }
}))
