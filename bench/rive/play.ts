// A standalone GLC-37 encounter, using the existing fixed-step simulation.
import { levels } from "../../src/content/levels.ts"
import { DT } from "../../src/sim/constants.ts"
import { Calls, Game, Interruptions, Missions } from "../../src/sim/schema.ts"
import type { Vec } from "../../src/sim/schema.ts"
import { createSimulation, idleInput } from "../../src/sim/simulation.ts"
import { duelFrame } from "./framing.ts"
import { makeDirect } from "./direct.ts"

const canvas = document.querySelector("canvas")!
const message = document.querySelector("p")!
const params = new URLSearchParams(location.search)
const tickets = params.has("tickets")
const instanced = params.has("instanced") || tickets
const cli = instanced || params.has("cli")
const waves = cli && params.has("waves")
const sheet = !cli && params.has("sheet")
if (cli) {
  document.title = instanced ? "Bug Killer · Glacier · Rive GPU" : "Bug Killer · Glacier · Rive CLI"
  message.hidden = true
}
async function loadRenderer() {
  if (sheet) {
    document.title = "Bug Killer · Glacier · Pixi con sprite"
    const { makePixiRenderer } = await import("../../src/host/render-pixi.ts")
    const { loadSheet } = await import("../../src/host/sheet.ts")
    return makePixiRenderer(canvas, await loadSheet(true), duelFrame)
  }
  if (tickets) return makeDirect(canvas, "direct-tickets", waves ? levels[0]!.bugs : [])
  return makeDirect(canvas, instanced ? "direct-instanced" : cli ? "direct-cli" : params.has("canvas") ? "direct-2d" : "direct-gl")
}
const renderer = await loadRenderer().catch(error => {
  message.hidden = false
  message.textContent = sheet ? "Impossibile caricare gli sprite in Pixi." : "Impossibile caricare Rive. Prova la versione Canvas 2D con ?canvas."
  throw error
})
if (!sheet) message.remove()

const keys = new Set<string>()
let pointer = { x: innerWidth / 2, y: innerHeight / 3 }
let origin: Vec | null = null
let fire = false
let dash = false
let state: "START" | "PAUSA" | "PLAY" = "START"
let dirty = true

// Nothing else should interrupt the duel while playing a boss-only level.
const duel = Game.System("Bench/Duel", {
  resources: { missions: Game.System.writeResource(Missions), calls: Game.System.writeResource(Calls), interruptions: Game.System.writeResource(Interruptions) }
}, ({ resources }) => {
  resources.missions.update(m => ({ ...m, nextIn: 1e6 }))
  resources.calls.update(c => ({ ...c, nextIn: 1e6 }))
  resources.interruptions.update(i => ({ ...i, tobiaIn: 1e6 }))
})
function start() {
  const made = createSimulation({
    level: waves ? levels[0]! : { ...levels[0]!, bugs: [] }, seed: 3, locale: "it",
    input: { snapshot() {
      const held = (code: string, arrow: string) => Number(keys.has(code) || keys.has(arrow))
      const move = origin
        ? { x: (pointer.x - origin.x) / 50, y: (pointer.y - origin.y) / 50 }
        : { x: held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft"), y: held("KeyS", "ArrowDown") - held("KeyW", "ArrowUp") }
      const aim = origin && target ? target : renderer.toWorld(pointer)
      const input = { ...idleInput, move, aim, fire, dash }
      dash = false
      return input
    } },
    presentation: { fx: renderer.fx, chat() {} }
  })
  if (!made.ok) throw new Error(JSON.stringify(made.error))
  const result = made.value.runtime.tick(Game.Schedule(duel))
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  const first = made.value.step()
  if (!first.ok) throw new Error(JSON.stringify(first.error))
  return made.value
}
let target: Vec | undefined
let sim = start()
let view = sim.view()
const ended = () => view.run.phase === "dead" || view.run.phase === "cleared"
let previous = performance.now()
let pending = 0

function resetInput() {
  keys.clear()
  fire = dash = false
  origin = null
}
function resume(restart = false) {
  if (restart || ended()) {
    resetInput()
    sim = start()
    view = sim.view()
  }
  state = "PLAY"
  previous = performance.now()
  pending = 0
  dirty = true
}
function pause() {
  if (state !== "PLAY" || ended()) return
  resetInput()
  state = "PAUSA"
  dirty = true
}
window.addEventListener("blur", pause)
window.addEventListener("resize", () => { dirty = true })
window.addEventListener("keydown", e => {
  if (e.repeat) return
  if (e.code === "KeyR") return resume(true)
  if (e.code === "Enter") return resume()
  if (e.code === "KeyP" || e.code === "Escape") return state === "PLAY" ? pause() : resume()
  keys.add(e.code)
  if (e.code === "Space" || e.code.startsWith("Shift")) dash = true
})
window.addEventListener("keyup", e => keys.delete(e.code))
canvas.onpointerdown = e => {
  if (e.button !== 0 || !e.isPrimary) return
  if (state !== "PLAY" || ended()) resume()
  canvas.setPointerCapture(e.pointerId)
  pointer = { x: e.clientX, y: e.clientY }
  origin = e.pointerType === "touch" ? pointer : null
  fire = true
}
canvas.onpointermove = e => {
  if (e.isPrimary) pointer = { x: e.clientX, y: e.clientY }
}
canvas.onlostpointercapture = e => {
  if (e.isPrimary) { origin = null; fire = false }
}

function tick(now: number) {
  const running = state === "PLAY" && !ended()
  const dt = Math.max(0, Math.min(0.1, (now - previous) / 1000))
  previous = now
  if (running) {
    pending += dt
    while (pending >= DT && !ended()) {
      target = view.bosses[0]?.position
      if (origin && !target && view.player) {
        const { x, y } = view.player.position
        let closest = Infinity
        for (const bug of view.bugs) {
          const distance = Math.hypot(bug.position.x - x, bug.position.y - y)
          if (distance < closest) {
            closest = distance
            target = bug.position
          }
        }
      }
      const result = sim.step()
      if (!result.ok) throw new Error(JSON.stringify(result.error))
      pending -= DT
      view = sim.view()
    }
  }
  if (running || dirty) {
    if (sheet) {
      message.hidden = running
      if (!running) {
        const label = ended() ? (view.run.phase === "cleared" ? "Risolto!" : "Partita finita") : state === "START" ? "GLC-37" : "Pausa"
        message.textContent = label + " · " + (ended() ? "Rigioca" : state === "START" ? "Inizia" : "Riprendi") + " con Invio o tocco"
      }
    }
    const elapsed = sheet && state === "START" ? 0.125 : running ? dt : 0
    renderer.draw(view, origin && target ? renderer.toScreen(target) : pointer, elapsed, state)
    dirty = false
  }
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
