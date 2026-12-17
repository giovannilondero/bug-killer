// One short replay, two renderers. No simulation on the playback path.
import { levels } from "../../src/content/levels.ts"
import { createSimulation, idleInput } from "../../src/sim/simulation.ts"
import type { View } from "../../src/sim/simulation.ts"
import { dispenserPose } from "../../src/host/rive/runtime.ts"
import { makeDirect } from "./direct.ts"

const params = new URLSearchParams(location.search)
const tickets = params.has("tickets")
const instanced = tickets || params.has("instanced")
const cli = instanced || params.has("cli")
const sheet = !cli && params.has("sheet")
const hybrid = !cli && params.has("hybrid")

const replay = () => {
  const frames: View[] = []
  let input = idleInput
  const made = createSimulation({
    level: instanced ? levels[0]! : { ...levels[0]!, bugs: [] },
    seed: 3, locale: "it",
    input: { snapshot: () => input },
    presentation: { fx: () => {}, chat: () => {} }
  })
  if (!made.ok) throw new Error(JSON.stringify(made.error))
  for (let i = 0; i < (instanced ? 841 : 540); i++) {
    if (instanced && i >= 485) {
      const t = (i - 485) / 48 + 1.6
      input = { ...idleInput, move: { x: Math.cos(t), y: Math.sin(t) } }
    }
    const result = made.value.step()
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    const view = made.value.view()
    if (instanced) {
      if (i >= 480) frames.push(view)
      continue
    }
    const boss = view.bosses[0]
    if (!boss || !view.player || view.player.hp <= 0) break
    const dx = view.player.position.x - boss.position.x
    const dy = view.player.position.y - boss.position.y
    const angle = Math.atan2(dy, dx) + (Math.hypot(dx, dy) < 225 ? 1.24 : 1.58)
    input = { ...idleInput, aim: boss.position, fire: boss.shield === 0, move: { x: Math.cos(angle), y: Math.sin(angle) } }
    if (boss.age >= 2.1) frames.push(view)
  }
  return frames
}

const frames = replay()
const slider = document.querySelector("input")!
const button = document.querySelector<HTMLButtonElement>(".timeline button")!
const phase = document.querySelector<HTMLElement>(".phase")!
const elapsed = document.querySelector("output")!
const scenes = document.querySelectorAll<HTMLElement>(".scene")
const resize = () => {
  for (const scene of scenes) scene.style.transform = "scale(" + scene.parentElement!.clientWidth / scene.clientWidth + ")"
}
resize()
window.addEventListener("resize", resize)
const before = document.querySelector<HTMLCanvasElement>("#before")!
const after = document.querySelector<HTMLCanvasElement>("#after")!
const zoom = document.querySelector<HTMLButtonElement>("#zoom")!
async function loadComparison() {
  if (tickets) return Promise.all([makeDirect(before, "direct-instanced"), makeDirect(after, "direct-tickets", levels[0]!.bugs)])
  if (instanced) return Promise.all([makeDirect(before, "direct-cli"), makeDirect(after, "direct-instanced")])
  const { makePixiRenderer } = await import("../../src/host/render-pixi.ts")
  const original = await makePixiRenderer(before)
  const variant = sheet ? await makePixiRenderer(after, await (await import("../../src/host/sheet.ts")).loadSheet(true))
    : hybrid ? await (await import("./atlas.ts")).makeRiveBench(after, "rive-2d-boss", 1, dispenserPose)
    : await makeDirect(after, cli ? "direct-cli" : "direct-gl")
  return [original, variant] as const
}
const [original, variant] = await loadComparison()
if (!instanced && (hybrid || sheet || cli)) {
  document.querySelector("#variant")!.textContent = cli ? "Glacier · Rive CLI" : sheet ? "Pixi · sprite esportati da Rive" : "Pixi + Rive sul boss"
  const link = document.querySelector<HTMLAnchorElement>("#switch")!
  link.href = "?lang=it"
  link.textContent = "Confronta Rive diretto"
}
const other = document.querySelector<HTMLAnchorElement>("#other")!
const zoomLabel = instanced ? "Ingrandisci GLC-11" : "Ingrandisci boss"
if (cli) document.querySelector<HTMLElement>(".tools")!.hidden = false
if (instanced) {
  document.title = tickets ? "Bug Killer · Ticket in Rive" : "Bug Killer · Glacier · Confronto Rive"
  document.querySelector("h1")!.textContent = tickets ? "Glacier · I codici dei ticket" : "Glacier · La prima ondata"
  document.querySelector("main > p")!.textContent = tickets
    ? "Segui il codice sopra GLC-11. Ingrandisci il bug e scorri il replay per verificare la leggibilità del testo in movimento."
    : "Segui GLC-11 nei due riquadri. Metti in pausa e ingrandisci per confrontare zampe, anelli e codici dei ticket."
  document.querySelector("h2")!.textContent = tickets ? "01  Un’istanza per carattere" : "01  Rive vettoriale"
  document.querySelector("#variant")!.textContent = tickets ? "Un’istanza per ticket" : "Rive con instancing GPU"
  zoom.textContent = zoomLabel
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".tools a")) link.href = link.href.replace("?cli", tickets ? "?tickets" : "?instanced")
  document.querySelector("footer p")!.innerHTML = tickets
    ? '<a href="?instanced&amp;lang=it">Confronta Rive vettoriale e istanze GPU</a> · Entrambi i riquadri mostrano la stessa partita in Rive WebGL2.'
    : '<a href="?tickets&amp;lang=it">Confronta i codici dei ticket</a> · Stessa partita sui due lati. A destra le zampe usano 12 pose a 24 fotogrammi al secondo.'
} else if (cli) {
  const playLink = document.querySelector<HTMLAnchorElement>("footer a")!
  playLink.textContent = "Gioca al prototipo iniziale"
  document.querySelector("#cli")!.remove()
  document.querySelector("h1")!.textContent = "Glacier · Il dispenser"
  document.querySelector("main > p")!.textContent = "Nella nuova versione il nucleo diventa verde durante la pausa. Trascina il cursore per vedere quando la clessidra inizia a ruotare."
}
if (sheet) {
  const playLink = document.querySelector<HTMLAnchorElement>("footer a")!
  playLink.href = "./play.html?sheet&lang=it"
  playLink.textContent = "Sfida GLC-37 con gli sprite"
  other.href = "?lang=it&hybrid"
  other.textContent = "Confronta Rive in tempo reale"
}
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches
let frame = 0
let last = performance.now()
function draw() {
  const view = frames[frame]!
  const target = instanced ? view.bugs[0]! : view.bosses[0]!
  for (const r of [original, variant]) {
    // Snap the camera on seeks. Keep the crosshair clear of the body.
    r.draw(view, { x: 480, y: 280 }, 0.125)
  }
  if (zoom.getAttribute("aria-pressed") === "true") {
    const { x, y } = original.toScreen(target.position)
    for (const scene of scenes) {
      scene.querySelector("canvas")!.style.transform = "scale(2.5) translate(" + (480 - x) + "px," + (280 - y) + "px)"
    }
  }
  if (instanced) phase.textContent = view.bugs[0]!.key
  else {
    const boss = view.bosses[0]!
    const pouring = boss.volley % 2 === 0
    phase.style.color = pouring ? "#7fdcff" : "#9dffb0"
    phase.textContent = (pouring ? "FLUSSO  " : "TIMEOUT  ") + (Math.round(boss.timer * 10) / 10).toFixed(1) + " s"
  }
  elapsed.value = (frame / 60).toFixed(2) + " s"
  slider.value = String(frame)
}
function tick(now: number) {
  if (!playing) return
  const steps = Math.floor((now - last) * 60 / 1000)
  if (steps > 0) {
    last += steps * 1000 / 60
    frame = Math.min(frame + steps, frames.length - 1)
    draw()
    if (frame === frames.length - 1) return play(false)
  }
  request = requestAnimationFrame(tick)
}
let request = 0
function play(value: boolean) {
  if (value && frame === frames.length - 1) frame = 0
  playing = value
  button.textContent = playing ? "Pausa" : "Riproduci"
  cancelAnimationFrame(request)
  last = performance.now()
  if (playing) request = requestAnimationFrame(tick)
}
zoom.onclick = () => {
  const close = zoom.getAttribute("aria-pressed") === "true"
  zoom.setAttribute("aria-pressed", String(!close))
  zoom.textContent = close ? zoomLabel : "Mostra arena"
  if (close) for (const scene of scenes) scene.querySelector("canvas")!.style.transform = ""
  draw()
}
button.onclick = () => play(!playing)
slider.oninput = () => {
  play(false)
  frame = slider.valueAsNumber
  draw()
}
slider.max = String(frames.length - 1)
slider.disabled = button.disabled = false
draw()
play(playing)
