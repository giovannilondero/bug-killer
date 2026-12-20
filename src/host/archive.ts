import { reducedMotion } from "./preferences.ts"
// The boss archive: a modal file on every sprint's boss, its 3D model turning in the middle.
// The caller draws the model (see `DrawModel`); this module owns the dialog, its keys and its drag.
import { levels } from "../content/levels.ts"
import { labBest, stopwatch } from "./lab.ts"
import { t } from "./language.ts"
import { projectileFor, projectileSheet, stampProjectile } from "./projectiles.ts"
import "../archive.css"

/** Draws boss `index` into `target` (its backing sized by the caller); false when no model is available. */
export type DrawModel = (target: HTMLCanvasElement, index: number, seconds: number, yaw: number, pitch: number, redraw?: () => void) => boolean

const YAW = 0.68
const PITCH = 0.4
/** Radians per Shift+arrow press, and per pixel dragged. */
const STEP = 0.12
const DRAG = 0.008

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v))

const cube = `<svg class="archive-cube" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4Z"/><path d="M4 7.4 12 12l8-4.6M12 12v9.2" opacity=".7"/></svg>`
const chevron = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`

/**
 * Puts the archive's button on the menu's `.mode-bar` inside `container`, beside Hardcore.
 * Call after each menu render. Returns a cleanup that closes the dialog and removes both.
 */
export function bindArchive(container: HTMLElement, unlocked: (index: number) => boolean, drawModel: DrawModel, ready: Promise<void>, lab: { start: (index: number) => void; hardcore: boolean; initial?: number }): () => void {
  const bar = container.querySelector<HTMLElement>(".mode-bar")
  if (!bar) return () => {}
  container.querySelectorAll("[data-archive], dialog.archive").forEach((old) => old.remove())

  const button = document.createElement("button")
  button.type = "button"
  button.className = "archive-toggle"
  button.dataset.archive = ""
  button.setAttribute("aria-haspopup", "dialog")
  button.setAttribute("aria-label", t().archive.button)
  button.title = t().archive.button
  button.innerHTML = `${cube}<span class="archive-toggle-label">${escape(t().archive.button)}</span>`
  bar.insertBefore(button, bar.querySelector(".hardcore-toggle"))

  const total = levels.length
  const maxHp = Math.max(...levels.map((l) => l.boss.hp))
  const dialog = document.createElement("dialog")
  dialog.className = "archive"
  dialog.setAttribute("aria-labelledby", "archive-name")
  dialog.setAttribute("aria-describedby", "archive-summary")
  container.append(dialog)

  let index = lab.initial ?? 0
  let yaw = 0
  let pitch = 0
  let frame = 0
  let start = 0
  let reduced = false
  let drag: { id: number; x: number; y: number; yaw: number; pitch: number } | undefined

  const render = () => {
    const s = t().archive
    const level = levels[index]!
    const open = unlocked(index)
    const best = open ? labBest(level, lab.hardcore) : null
    const concept = t().bossConcepts[level.boss.pattern]
    const name = open ? concept : "???"
    const { pattern, shotText } = level.boss
    const shots = pattern === "mergeConflict" ? ["<<<<<<<", shotText, ">>>>>>>"]
      : pattern === "raceCondition" ? [shotText, "412"] : [shotText]
    const shotName = pattern === "dispenser" ? s.ice : pattern === "mergeConflict" ? "< = >" : shots.join(" / ")
    dialog.style.setProperty("--accent", level.boss.color)
    dialog.classList.toggle("locked", !open)
    dialog.innerHTML = `
      <div class="archive-frame">
        <header class="archive-head">
          <p class="archive-eyebrow">${cube}<span>${escape(s.title)}</span></p>
          <p class="archive-counter" aria-live="polite">${s.counter(index + 1, total)}</p>
          <button type="button" class="archive-close" data-archive-close aria-label="${escape(s.close)}" title="${escape(s.close)} · Esc">${chevron("M6 6l12 12M18 6 6 18")}</button>
        </header>
        <div class="archive-body">
          <div class="archive-viewer">
            <button type="button" class="archive-nav prev" data-archive-step="-1" aria-label="${escape(s.previous)}">${chevron("M15 5l-7 7 7 7")}</button>
            <div class="archive-stage" data-archive-stage tabindex="0" role="img" aria-label="${escape(s.model(name))}">
              <span class="archive-grid" aria-hidden="true"></span>
              <span class="portrait" aria-hidden="true" style="--boss:${index * 100 / 7}%"></span>
              <canvas class="archive-canvas" aria-hidden="true"></canvas>
              <span class="archive-reticle" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
              <span class="archive-readout" aria-hidden="true">YAW <b data-yaw>+0.00</b> · PITCH <b data-pitch>+0.00</b></span>
            </div>
            <button type="button" class="archive-nav next" data-archive-step="1" aria-label="${escape(s.next)}">${chevron("M9 5l7 7-7 7")}</button>
          </div>
          <section class="archive-file">
            <p class="archive-sprint">${escape(level.sprint)} · ${escape(open ? level.name : s.locked)}</p>
            <h2 class="archive-name" id="archive-name">${escape(name)}</h2>
            <p class="archive-key">${open ? escape(level.boss.key) : "???-???"}</p>
            <p class="archive-summary" id="archive-summary">${open
              ? escape(s.tactics[level.boss.pattern])
              : escape(s.lockedHint(level.sprint))}</p>
            <dl class="archive-specs">
              <div><dt>${escape(s.shot)}</dt><dd class="archive-shot">${open ? `<canvas aria-hidden="true"></canvas><span>${escape(shotName)}</span>` : "—"}</dd></div>
              <div class="archive-health"><dt>${escape(s.health)}</dt><dd>${open ? level.boss.hp : "—"}<span class="archive-bar" aria-hidden="true"><i style="width:${open ? level.boss.hp / maxHp * 100 : 0}%"></i></span></dd></div>
            </dl>
            ${open ? `<div class="archive-lab">
              <button type="button" data-practice><span class="play-icon" aria-hidden="true"></span>Boss Lab${lab.hardcore ? " · ☠ " + escape(t().hardcore.name) : ""}</button>
              <span>${best === null ? escape(t().lab.rule) : escape(t().lab.best) + " · " + stopwatch(best)}</span>
            </div>` : ""}
          </section>
        </div>
        <footer class="archive-foot">
          <p class="archive-hint"><span class="fine">${escape(s.rotateHint)}</span><span class="coarse">${escape(s.touchHint)}</span></p>
          <ol class="archive-pager">${levels.map((l, i) => `<li><button type="button" data-archive-go="${i}" aria-label="${escape(l.sprint)}" ${i === index ? `aria-current="true"` : ""} style="--dot:${l.boss.color}"></button></li>`).join("")}</ol>
        </footer>
      </div>`
    const sample = dialog.querySelector<HTMLCanvasElement>(".archive-shot canvas")
    if (sample) {
      sample.width = shots.length * 64
      sample.height = 64
      const ctx = sample.getContext("2d")!
      ctx.translate(32, 32)
      for (const text of shots) {
        stampProjectile(ctx, projectileSheet(), projectileFor(text), 32)
        ctx.translate(64, 0)
      }
    }
    readout()
  }

  const readout = () => {
    const sign = (v: number) => (v < 0 ? "−" : "+") + Math.abs(v).toFixed(2)
    const y = dialog.querySelector("[data-yaw]")
    const p = dialog.querySelector("[data-pitch]")
    if (y) y.textContent = sign(yaw)
    if (p) p.textContent = sign(pitch)
  }

  const draw = (now: number) => {
    frame = 0
    if (!dialog.open || !dialog.isConnected) return
    const canvas = dialog.querySelector<HTMLCanvasElement>(".archive-canvas")
    const stage = canvas?.parentElement
    if (canvas && stage) {
      const ok = drawModel(canvas, index, reduced ? 0 : (now - start) / 1000, yaw, pitch, reduced ? redraw : undefined)
      stage.classList.toggle("fallback", !ok)
    }
    // Reduced motion: the model holds still; redraw only when something changes.
    if (!reduced) frame = requestAnimationFrame(draw)
  }
  const redraw = () => {
    if (!frame && dialog.open) frame = requestAnimationFrame(draw)
  }

  // Refresh a static preview if WebGL finishes loading after the dialog opens.
  void ready.then(redraw)
  const resize = new ResizeObserver(redraw)
  const go = (next: number, focus?: string) => {
    index = (next + total) % total
    yaw = 0
    pitch = 0
    render()
    if (focus) dialog.querySelector<HTMLElement>(focus)?.focus()
    redraw()
  }
  const turn = (dyaw: number, dpitch: number) => {
    yaw = clamp(yaw + dyaw, YAW)
    pitch = clamp(pitch + dpitch, PITCH)
    readout()
    redraw()
  }

  button.addEventListener("click", () => {
    reduced = reducedMotion.matches
    start = performance.now()
    go(index)
    dialog.showModal()
    resize.observe(dialog)
    dialog.querySelector<HTMLElement>("[data-archive-stage]")?.focus()
    redraw()
  })
  dialog.addEventListener("close", () => {
    resize.disconnect()
    cancelAnimationFrame(frame)
    frame = 0
    drag = undefined
    if (button.isConnected) button.focus()
  })
  dialog.addEventListener("click", (event) => {
    const target = event.target as HTMLElement
    if (target.closest("[data-practice]") && unlocked(index)) {
      dialog.close()
      lab.start(index)
      return
    }
    if (target === dialog) return dialog.close() // the backdrop
    const control = target.closest<HTMLElement>("[data-archive-step], [data-archive-go], [data-archive-close]")
    if (!control) return
    if (control.dataset.archiveStep) go(index + Number(control.dataset.archiveStep), `[data-archive-step="${control.dataset.archiveStep}"]`)
    else if (control.dataset.archiveGo) go(Number(control.dataset.archiveGo), `[data-archive-go="${control.dataset.archiveGo}"]`)
    else dialog.close()
  })
  dialog.addEventListener("keydown", (event) => {
    // Keep the game's own shortcuts (pause, audio…) out of the archive.
    if (event.key !== "Escape" && event.key !== "Tab") event.stopPropagation()
    const horizontal = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0
    const vertical = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0
    if (event.shiftKey && (horizontal || vertical)) turn(horizontal * STEP, vertical * STEP)
    else if (horizontal && !(event.target as HTMLElement).closest("input, textarea")) {
      const focused = (event.target as HTMLElement).dataset
      go(index + horizontal, focused.archiveGo !== undefined ? `[data-archive-go="${(index + horizontal + total) % total}"]` : focused.archiveStep ? `[data-archive-step="${horizontal}"]` : "[data-archive-stage]")
    } else if (event.key === "Home" && event.shiftKey) turn(-yaw, -pitch)
    else return
    event.preventDefault()
  })
  dialog.addEventListener("pointerdown", (event) => {
    const stage = (event.target as HTMLElement).closest<HTMLElement>("[data-archive-stage]")
    if (!stage || event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch }
    stage.setPointerCapture(event.pointerId)
    stage.classList.add("dragging")
  })
  dialog.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return
    turn(drag.yaw + (event.clientX - drag.x) * DRAG - yaw, drag.pitch + (event.clientY - drag.y) * DRAG - pitch)
  })
  const release = (event: PointerEvent) => {
    if (drag?.id !== event.pointerId) return
    drag = undefined
    dialog.querySelector("[data-archive-stage]")?.classList.remove("dragging")
  }
  dialog.addEventListener("pointerup", release)
  dialog.addEventListener("pointercancel", release)

  if (lab.initial !== undefined) button.click()
  return () => {
    resize.disconnect()
    cancelAnimationFrame(frame)
    frame = 0
    if (dialog.open) dialog.close()
    dialog.remove()
    button.remove()
  }
}
