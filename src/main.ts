import { Command } from "@typeonce/ritmo"
import { BrowserTickSource } from "@typeonce/ritmo-browser"
import * as FixedLoop from "@typeonce/ritmo/FixedLoop"
import * as Result from "@typeonce/ritmo/Result"

import { bugKinds, ticketColors } from "./content/bugs.ts"
import { clients } from "./content/clients.ts"
import { locales } from "./content/i18n.ts"
import { arenaOf } from "./content/arenas.ts"
import type { ArenaId } from "./content/arenas.ts"
import { bossLab, bonusLevels, endlessArenaOf, endlessArenas, endlessIn, endlessLevel, isEndlessArena, levels, ticketsOf } from "./content/levels.ts"
import type { Level, LevelId } from "./content/levels.ts"
import { makeAudio } from "./host/audio.ts"
import { personalImpact } from "./host/damage.ts"
import { makeChat } from "./host/chat.ts"
import { enterFullscreen, fullscreenSupported, isFullscreen, onFullscreenChange, standalone, toggleFullscreen } from "./host/fullscreen.ts"
import { interpolateView } from "./host/interpolate.ts"
import { makeInput, typing } from "./host/input.ts"
import { formatNumber, locale, setLocale, setRunLocale, t } from "./host/language.ts"
import { connect, makeFrames, REJOIN_ANSWER_MS, rejoinWait } from "./host/net.ts"
import { makeOutcome } from "./host/outcome.ts"
import { makeOwnShots } from "./host/own-shots.ts"
import { palettes } from "./host/palette.ts"
import { makePrediction } from "./host/predict.ts"
import type { Connection } from "./host/net.ts"
import { bindSettings, settingsButton } from "./host/settings.ts"
import { finishLab, remainingHealth, stopwatch } from "./host/lab.ts"
import { bindArchive } from "./host/archive.ts"
import { createRenderer } from "./host/renderer.ts"
import { read, readStored, savingFails, write } from "./host/storage.ts"
import { makeTouchControls, onTouchMode, touchMode } from "./host/touch.ts"
import { codePattern, NAME_MAX } from "./net/protocol.ts"
import type { ErrorCode, RoomInfo, ServerMessage } from "./net/protocol.ts"
import { bestScore, bonusUnlocked, clearBonus, clearSprint, endEndless, endlessArenaUnlocked, endlessBest, hardcoreBadge, loadProgress, mergeProgress, saveProgress, sprintsCleared, sprintUnlocked, unlockEverySprint } from "./progress.ts"
import type { Progress, RunResult } from "./progress.ts"
import { minionPrefixes } from "./sim/bosses.ts"
import { STEP } from "./sim/constants.ts"
import { makePickup } from "./sim/drafts.ts"
import { matches } from "./sim/matches.ts"
import { BossWrite, BugWrite, PlayerWrite } from "./sim/queries.ts"
import { Game, Pickup } from "./sim/schema.ts"
import type { FxValue, InputValue, Phase, PickupKind } from "./sim/schema.ts"
import { createSimulation, idleInput } from "./sim/simulation.ts"
import type { View } from "./sim/simulation.ts"
import { applyStatus } from "./sim/statuses.ts"
import "@fontsource/oxanium/latin-800.css"
import "@fontsource/oxanium/latin-600.css"
import "@fontsource/barlow/latin-500.css"
import "@fontsource/barlow/latin-700.css"
import "./style.css"
import "./glacier.css"

type Simulation = Extract<ReturnType<typeof createSimulation>, { ok: true }>["value"]

/** What is stored, with what this tab could not save on top: another tab may have won something since. */
const readProgress = () => mergeProgress(loadProgress(readStored("bugkiller:progress")), loadProgress(read("bugkiller:progress")))
/** Saves on top of what is stored, not over it: another tab may have won something since this one read. Returns what was saved. */
const writeProgress = (p: Progress): Progress => {
  const merged = mergeProgress(readProgress(), p)
  write("bugkiller:progress", saveProgress(merged))
  return merged
}

const overlay = document.querySelector<HTMLElement>("#overlay")!
const chatRoot = document.querySelector<HTMLElement>("#chat")!
const touchRoot = document.querySelector<HTMLElement>("#touch")!
const rotateText = document.querySelector<HTMLElement>("#rotate-text")!

const { renderer, canvas, ready, betweenRuns } = createRenderer(document.querySelector<HTMLCanvasElement>("#game")!)
const audio = makeAudio()
const toggleMute = () => {
  const muted = audio.toggleMute()
  touch.setMuted(muted)
  if (mode === "playing") renderer.showBanner(muted ? t().hud.audioOff : t().hud.audioOn, "", "#ffffff", 0.8)
}
const touch = makeTouchControls(touchRoot, {
  pause: () => {
    if (mode === "playing") showPause()
  },
  mute: () => toggleMute(),
  fullscreen: () => void toggleFullscreen()
})
touch.setMuted(audio.isMuted())
const input = makeInput(canvas, renderer, touch, () => view)
/** What this browser really achieved: what gets saved, and what the menu shows as won. */
let progress = readProgress()
/** `?tutti` opens every sprint for this session, for demos and playtests: nothing of it is saved or shown as won. */
const demo = new URLSearchParams(location.search).has("tutti")
/** What can be played or picked here: what was won, or everything in a demo. */
const unlockedHere = (): Progress => (demo ? unlockEverySprint(progress) : progress)
/** The menu's hardcore toggle: every solo run, and every run this browser hosts, until it is turned off. */
let hardcore = read("bugkiller:hardcore") === "on"
const setHardcore = (on: boolean) => {
  hardcore = on
  write("bugkiller:hardcore", on ? "on" : "off")
}
/** Endless's arena, picked in the menu: every solo Endless, and every room this browser opens. */
let endlessArena: ArenaId = (() => {
  const saved = read("bugkiller:arena")
  return isEndlessArena(saved) ? saved : "normal"
})()
const setEndlessArena = (arena: ArenaId) => {
  endlessArena = arena
  write("bugkiller:arena", arena)
}
/** The picked arena while it is unlocked here, the normal one otherwise. */
const pickedArena = (): ArenaId => (endlessArenaUnlocked(unlockedHere(), endlessArena) ? endlessArena : "normal")
/** What a locked arena says: the bonus level that opens it. */
const arenaLock = (arena: ArenaId) => {
  const by = endlessArenas.find((entry) => entry.id === arena)?.unlockedBy
  return t().arena.locked(by ? levelById(by).name : "")
}
/** The arenas a host may pick: those unlocked here. Shown only while Endless is the chosen level. */
const arenaField = (selected: ArenaId, level: LevelId) => html`
  <label class="field" data-arena-field ${levelById(level).endless ? "" : "hidden"}><span>${t().arena.label}</span><select name="arena">${endlessArenas
    .filter(({ id }) => endlessArenaUnlocked(unlockedHere(), id))
    .map(({ id }) => html`<option value="${id}" ${id === selected ? "selected" : ""}>${t().arena.names[id]}</option>`)
    .join("")}</select></label>`
/** Shows the arena field when the level picked next to it is Endless. */
const wireArenaField = (root: ParentNode) => {
  const select = root.querySelector<HTMLSelectElement>("[name=level]")
  const box = root.querySelector<HTMLElement>("[data-arena-field]")
  select?.addEventListener("change", () => {
    if (box) box.hidden = playable.find((level) => level.id === select.value)?.endless === undefined
  })
}
const chosenArena = (root: ParentNode, fallback: ArenaId): ArenaId => {
  const value = root.querySelector<HTMLSelectElement>("[name=arena]")?.value
  return isEndlessArena(value) ? value : fallback
}
/** The toggle's rules, under its name: the menu and the lobby say the same thing. */
const hardcoreRules = () => html`<span class="hardcore-name">☠ ${t().hardcore.name}</span><span class="hardcore-rules">${escape(t().hardcore.rules)}</span>`

/** The sprints, then endless, then the bonus levels: menu buttons and restarts index into this. */
const playable = [...levels, endlessLevel, ...bonusLevels]

let sim: Simulation | null = null
let view: View | null = null
// Consecutive simulation ticks, never previous render samples. One paint can span
// several ticks or none at all on a variable-refresh display.
let previousTick: View | null = null
let currentTick: View | null = null
let levelIndex = 0
/** A level cleared, solo or together, is kept the moment it is known. Crediting the same clear twice changes nothing. */
const creditClear = (level: Level, index: number, result: RunResult) => {
  progress = writeProgress(level.bonus ? clearBonus(progress, level, result) : clearSprint(progress, index, result))
}

/** A multiplayer run: the server steps the world, this browser sends input and draws its frames. */
interface Remote {
  /** A new one for every try to come back. */
  connection: Connection
  /** The name this browser asked for its seat with: the same one gives it back. */
  name: string
  /** Leaving fullscreen opts out for the rest of this room. The touch control still works. */
  windowed: boolean
  /** While the connection is lost: since when, the tries made since, and whether one is waiting for its answer. */
  lost: { readonly since: number; tries: number; asking: boolean } | null
  /** The next try to come back, or the end of the wait for an answer. */
  timer: number | undefined
  readonly frames: ReturnType<typeof makeFrames>
  /** This browser's developer, drawn ahead of the frames: where its input has already taken them. */
  readonly prediction: ReturnType<typeof makePrediction>
  /** Its bullets, drawn on the same clock as the developer who fires them. */
  readonly ownShots: ReturnType<typeof makeOwnShots>
  room: RoomInfo | null
  you: number
  level: Level
  running: boolean
  /** The room's number for the run being played; none from a server that does not count them. */
  run: number | undefined
  /** Whether the run being played has already been counted as cleared. */
  credited: boolean
}
let remote: Remote | null = null
/**
 * Every step's input goes to the run server, numbered, two steps to a
 * message: half the messages (the Durable Object counts them). What the
 * developer does (a press, a trigger, a turn) goes out on the step it happens.
 */
const INPUT_EVERY = 2
/** Steps taken since the last message, oldest first; `unsentSeq` numbers the last. */
let unsent: Array<InputValue> = []
let unsentSeq = -1
let sent: InputValue = idleInput
/** Numbers one step of input and has the prediction apply it, showing what it fired; it goes out with the next message. */
const record = (r: Remote, value: InputValue) => {
  unsent.push(value)
  const { seq, fired } = r.prediction.record(value)
  unsentSeq = seq
  for (const event of fired.fx) playFx(event)
  r.ownShots.fire(fired.bullets)
}
/** What this browser already showed when its developer did it: the server's copy would come a round trip late. */
const predictedFx = (event: FxValue, you: number) => (event.type === "shoot" || event.type === "dash" || event.type === "flame") && event.slot === you
/** Once the server says how the run ended, nothing the developer does belongs to it any more. */
const runOver = (r: Remote) => {
  const phase = r.frames.latest()?.run.phase
  return phase === "dead" || phase === "cleared"
}
const flushInput = (r: Remote) => {
  if (unsent.length === 0) return
  r.connection.send({ t: "input", inputs: unsent, seq: unsentSeq, ...(r.run === undefined ? {} : { run: r.run }) })
  sent = unsent[unsent.length - 1]!
  unsent = []
}
/** A move this much off the last one sent is a turn, not a stick's drift. */
const TURN = 0.5
const urgent = (value: InputValue) =>
  value.dash ||
  value.bomb ||
  value.breakpoint ||
  value.fire !== sent.fire ||
  Math.abs(value.move.x - sent.move.x) + Math.abs(value.move.y - sent.move.y) > TURN
const levelById = (id: LevelId): Level => playable.find((level) => level.id === id) ?? endlessLevel

/** "lobby" is every multiplayer screen before a run: the join form and the room. */
type Mode = "menu" | "lobby" | "intro" | "playing" | "paused" | "over"
let mode: Mode = "menu"
/** Every screen change goes through here: the touch sticks only exist while playing. */
const setMode = (next: Mode) => {
  if (next !== mode) overlay.querySelector<HTMLDialogElement>("dialog.settings")?.close()
  // Keys and buttons pressed on the screen being left are not the run's first moves.
  if (next === "playing" && mode !== "playing") input.forget()
  mode = next
  document.body.dataset.mode = next
  if (next === "menu" || next === "intro" || next === "lobby") betweenRuns()
  rotateText.textContent = t().touch.rotate
  if (next === "playing" && touchMode() && view) touch.update(view)
  touch.setVisible(next === "playing" && touchMode())
  syncMusic()
}
let lastPhase: Phase = "waves"
let phaseShownAt = 0

/** Something calm on the menu, the loop while a sprint is played (faster for the boss), silence elsewhere. */
const syncMusic = () => {
  const phase = view?.run.phase
  if (mode === "menu" || mode === "lobby") return audio.music("menu")
  audio.music(mode !== "playing" ? null : phase === "boss" ? "boss" : phase === "waves" ? "sprint" : null)
}

const playFx = (event: FxValue) => {
  const injury = event.type === "hurt" ? personalImpact(event, remote?.you ?? 0) : null
  renderer.fx(event, injury)
  switch (event.type) {
    case "shoot": audio.shoot(event.weapon); break
    case "deflect": if (!event.quiet) audio.deflect(); break
    case "hit": if (!event.quiet) audio.hit(); break
    case "kill":
      if (event.boss) audio.bossDown()
      else audio.kill(view?.run.combo ?? 0)
      break
    case "hurt": if (injury) audio.hurt(); break
    case "pickup": audio.pickup(); break
    case "turret": audio.turret(); break
    case "hallucination": audio.hallucination(); break
    case "bomb": audio.bomb(); break
    case "explosion": audio.explosion(); break
    case "dash": audio.dash(); break
    case "catch": if (event.slot === (remote?.you ?? 0)) audio.counter(!!event.target); break
    case "breakpointSet": audio.breakpointSet(); break
    case "breakpoint": audio.breakpoint(); break
    case "reopen": audio.reopen(); break
    case "fuse": audio.fuse(); break
    case "deploy": audio.deploy(); break
    case "teleport": audio.teleport(); break
    case "resurrect": break
    case "bossPhase": audio.boss(); break
    case "spawn": break
    case "ping": audio.ping(); break
    case "callDone": break
  }
}

const chat = makeChat(chatRoot, (event) => {
  switch (event.type) {
    case "mission": audio.chat(event.client === "ugo"); break
    case "outcome": if (event.success) audio.success(); else audio.failure(); break
    case "resurrect": audio.laugh(event.client === "ugo"); break
    case "nudge": audio.nudge(); break
    case "call": audio.ring(event.kind); break
  }
})

// --- Screens --------------------------------------------------------------

const html = (strings: TemplateStringsArray, ...values: Array<unknown>) =>
  strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ""), "")

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const saveNotice = () => savingFails() ? html`<div class="save-notice" role="status"></div>` : ""

const show = (content: string, className = "") => {
  overlay.className = `overlay ${className}`
  overlay.innerHTML = content
  overlay.hidden = false
  bindSettings(overlay, audio, toggleMute)
  // Let assistive technology find the live region before giving it the news.
  const notice = overlay.querySelector(".save-notice")
  if (notice) requestAnimationFrame(() => requestAnimationFrame(() => {
    if (notice.isConnected) notice.textContent = t().saveNotice
  }))
}
const hide = () => {
  overlay.hidden = true
  overlay.innerHTML = ""
}

const avatars = (ids: ReadonlyArray<keyof typeof clients>) =>
  [...new Set(ids)].map((id) => html`<span class="avatar" style="background:${clients[id].color}" title="${clients[id].name}">${clients[id].name[0]}</span>`).join("")

const coverModes = ["campaign", "endless", "bonus"] as const
let coverMode: typeof coverModes[number] = "campaign"
const bossPortrait = (i: number) => html`<span class="portrait" aria-hidden="true" style="--boss:${i * 100 / 7}%"></span>`
const showTitle = (archiveIndex?: number) => {
  // Leave is at the foot of the results. Open the menu at the top even after a long scroll.
  if (mode !== "menu") overlay.scrollTop = 0
  setMode("menu")
  chatRoot.hidden = true
  // Another tab may have gone further: the whole menu is drawn from what the two won between them.
  progress = mergeProgress(readProgress(), progress)
  const cleared = sprintsCleared(progress)
  const next = Math.min(cleared, levels.length - 1)
  const cards = levels.map((level, i) => {
    const locked = !sprintUnlocked(unlockedHere(), i)
    const best = bestScore(progress, level.id)
    const status = locked ? t().menu.locked : best ? t().menu.best(formatNumber(best)) : t().menu.fresh
    return html`
      <button class="stage ${locked ? "locked" : ""} ${i === next ? "next" : ""}" data-level="${i}" ${locked ? "disabled" : ""} style="--accent:${level.theme.accent}" title="${escape(status)}">
        <span class="stage-num">${level.sprint}</span>
        ${locked ? '<span aria-hidden="true" class="padlock"></span>' : i < cleared ? '<span class="complete">✓</span>' : ""}
        ${bossPortrait(i)}
        <span class="stage-name">${level.name}${hardcoreBadge(progress, level.id) ? html` <span class="hardcore-badge" title="${t().hardcore.badge}" aria-label="${t().hardcore.badge}">☠</span>` : ""}</span>
      </button>`
  }).join("")
  const details = (i: number) => {
    const level = levels[i]!
    const best = bestScore(progress, level.id)
    return html`<span class="mission-copy"><b>${level.name}</b> ${escape(t().taglines[level.id])}</span>
      <span class="stage-info">${avatars(level.clients)}<span>${t().menu.openBugs(level.bugs.length)}<br/><strong>${level.boss.key}</strong> · ${escape(t().bossConcepts[level.boss.pattern])}</span></span>
      <span class="stage-record">${!sprintUnlocked(unlockedHere(), i) ? t().menu.locked : best ? t().menu.best(formatNumber(best)) : t().menu.fresh}</span>`
  }
  // The record of the arena picked and the mode the toggle is on: each combination keeps its own.
  const endlessRecord = endlessBest(progress, { hardcore, arena: pickedArena() })
  const endlessCard = html`
    <button class="level endless" data-level="${levels.length}" style="--accent:${endlessLevel.theme.accent}">
      <span class="level-name">∞ ${endlessLevel.name}</span>
      <span class="level-tagline">${escape(t().taglines.endless)}</span>
      <span class="level-meta">${t().menu.endless(endlessLevel.endless?.every ?? 0)}</span>
      <span class="level-clients">${avatars(endlessLevel.clients)}</span>
      <span class="level-best">${endlessRecord ? t().menu.best(formatNumber(endlessRecord)) : t().menu.fresh}${hardcore ? " ☠" : ""}</span>
    </button>`
  const arenaPicker = html`
    <div class="arena-picker" role="group" aria-label="${t().arena.label}">
      <span class="arena-label">∞ ${t().arena.label}</span>
      ${endlessArenas.map(({ id }) => {
        const locked = !endlessArenaUnlocked(unlockedHere(), id)
        return html`<button data-arena="${id}" aria-pressed="${id === pickedArena()}" ${locked ? "disabled" : ""}>${t().arena.names[id]}${locked ? html` <span class="arena-locked">${escape(arenaLock(id))}</span>` : ""}</button>`
      }).join("")}
    </div>`
  // Bonus levels: their own group and a tagged, dashed card, so they don't read as one more sprint.
  const bonusCards = bonusLevels.map((level) => {
    const locked = !bonusUnlocked(unlockedHere(), level)
    const best = bestScore(progress, level.id)
    return html`
      <button class="level bonus ${locked ? "locked" : ""}" data-level="${playable.indexOf(level)}" ${locked ? "disabled" : ""} style="--accent:${level.theme.accent}">
        <span class="level-tag">${t().menu.bonusTag}</span>
        <span class="level-name">★ ${level.name}${hardcoreBadge(progress, level.id) ? html` <span class="hardcore-badge" title="${t().hardcore.badge}" aria-label="${t().hardcore.badge}">☠</span>` : ""}</span>
        <span class="level-tagline">${escape(t().taglines[level.id])}</span>
        <span class="level-meta">${t().menu.bonusMeta(ticketsOf(level))}</span>
        <span class="level-clients">${avatars(level.clients)}</span>
        <span class="level-best">${locked ? t().menu.bonusLocked(level.bonus?.after ?? 0) : best ? t().menu.best(formatNumber(best)) : t().menu.fresh}</span>
      </button>`
  }).join("")
  const modeNames = [t().menu.campaign, endlessLevel.name, t().menu.bonus]
  show(html`
    <div class="title">
      <header class="key-art">
        <div class="hero-art" aria-hidden="true">
          <div class="hero-scene">
            <div class="hero-boss"></div>
          </div>
        </div>
        <div class="hero-copy">
          <h1 class="logo" aria-label="Bug Killer"><span>BUG</span><span>KILLER</span></h1>
          <p class="subtitle">${t().menu.subtitle}</p>
          <div class="launch">
            <button type="button" class="deploy" data-play><span class="play-icon" aria-hidden="true"></span>${t().menu.play} · ${levels[next]!.sprint}</button>
            <button type="button" class="crew" data-multi title="${escape(t().multi.cardTagline)}">
              <svg width="21" height="20" viewBox="0 0 24 22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="7" r="4"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 3a4 4 0 0 1 0 8m2 3q4 1 4 6"/></svg>
              ${t().multi.menuButton.replace("👥 ", "")}
            </button>
          </div>
        </div>
      ${settingsButton()}
      <div class="languages" role="group" aria-label="${t().menu.language}">
        ${locales.map((code) => html`<button data-lang="${code}" class="${code === locale() ? "active" : ""}" aria-pressed="${code === locale()}" title="${t().languageName}">${code.toUpperCase()}</button>`).join("")}
      </div>
      </header>
      <main class="hangar">
        ${saveNotice()}
        <div class="mode-bar">
          <div class="modes" role="group" aria-label="${t().menu.extras}">
            ${coverModes.map((m, i) => html`<button data-mode-tab="${m}" aria-pressed="${m === coverMode}">${modeNames[i]}</button>`).join("")}
          </div>
          <button class="hardcore-toggle" data-hardcore aria-pressed="${hardcore}" title="${escape(t().hardcore.rules)}">
            <span class="hardcore-name">☠ ${t().hardcore.name}</span><span class="hardcore-state">${hardcore ? t().hardcore.on : t().hardcore.off}</span>
          </button>
        </div>
        ${hardcore ? html`<div class="warning-line">${escape(t().hardcore.rules)}</div>` : ""}
        <section class="campaign" data-section="campaign" ${coverMode === "campaign" ? "" : "hidden"}>
          <div class="track">${cards}</div>
          <div class="inspection" data-inspection>${details(next)}</div>
          <div class="campaign-progress"><span class="progress-ticks" aria-hidden="true">${levels.map((_, i) => `<i class="${i < cleared ? "done" : ""}"></i>`).join("")}</span>${t().menu.campaignProgress(cleared, levels.length)}</div>
        </section>
        <section data-section="endless" ${coverMode === "endless" ? "" : "hidden"}>
          <div class="levels extras">${endlessCard}</div>
          ${arenaPicker}
        </section>
        <section data-section="bonus" ${coverMode === "bonus" ? "" : "hidden"}>
          <div class="levels bonus">${bonusCards}</div>
        </section>
      <div class="legend">
        ${Object.entries(bugKinds).map(([p, k]) => html`<span><i style="background:${k.color}"></i>${p}</span>`).join("")}
      </div>
      <p class="fineprint">
        <span data-controls>${touchMode() ? t().menu.touchControls : t().menu.controls}</span><br/>
        ${t().menu.disclaimer}
      </p>
      ${touchMode() && !fullscreenSupported() && !standalone() ? html`<p class="fineprint home-hint">📲 ${t().touch.homeScreen}</p>` : ""}
      </main>
    </div>`, "menu home")
  overlay.querySelector<HTMLButtonElement>("[data-play]")!.onclick = () => {
    audio.unlock()
    startLevel(next)
  }
  const title = overlay.querySelector<HTMLElement>(".title")!
  bindArchive(title, i => sprintUnlocked(unlockedHere(), i), renderer.drawModel, ready, {
    hardcore, start: index => startLevel(index, true), ...(archiveIndex === undefined ? {} : { initial: archiveIndex })
  })
  void ready.then(() => {
    const warm = () => {
      if (title.isConnected && !title.querySelector("dialog[open]")) renderer.prepare(featured ?? levels[next]!)
    }
    if (typeof requestIdleCallback === "function") requestIdleCallback(warm, { timeout: 500 })
    else setTimeout(warm, 0)
  })
  const inspection = overlay.querySelector<HTMLElement>("[data-inspection]")!
  const hero = title.querySelector<HTMLElement>(".hero-boss")!
  let featured: Level | undefined
  let loop = 0
  // Only Endless cycles. The CSS animation stops with the menu and respects reduced motion.
  hero.onanimationiteration = () => {
    const bosses = featured?.endless?.bosses
    if (bosses?.length) hero.dataset.boss = bosses[++loop % bosses.length]!.pattern
  }
  const preview = (index: number) => {
    const level = playable[index]!
    if (featured === level) return
    featured = level
    loop = 0
    hero.dataset.boss = (level.endless?.bosses[0] ?? level.boss).pattern
    hero.classList.toggle("cycling", !!level.endless)
    title.dataset.levelId = level.id
    const { rotation, jacket } = palettes[level.id]
    title.style.setProperty("--rotation", rotation + "deg")
    title.style.setProperty("--ice", level.theme.accent)
    title.style.setProperty("--jacket", jacket)
    if (coverMode === "campaign") inspection.innerHTML = details(index)
  }
  const restore = () => preview(coverMode === "campaign" ? next : coverMode === "endless" ? levels.length : levels.length + 1)
  restore()
  for (const button of overlay.querySelectorAll<HTMLButtonElement>("[data-mode-tab]")) {
    button.onclick = () => {
      const mode = coverModes.find(m => m === button.dataset.modeTab)
      if (!mode) return
      coverMode = mode
      restore()
      for (const item of overlay.querySelectorAll("[data-mode-tab]")) item.setAttribute("aria-pressed", String(item === button))
      for (const section of overlay.querySelectorAll<HTMLElement>("[data-section]")) section.hidden = section.dataset.section !== mode
    }
  }
  for (const section of overlay.querySelectorAll<HTMLElement>("[data-section]")) {
    section.onpointerleave = restore
  }
  overlay.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((button) =>
    button.addEventListener("click", () => {
      const code = locales.find((l) => l === button.dataset.lang)
      if (code && code !== locale()) {
        setLocale(code)
        showTitle()
      }
    })
  )
  for (const button of overlay.querySelectorAll<HTMLButtonElement>("[data-level]")) {
    const index = Number(button.dataset.level)
    button.onpointerenter = button.onfocus = () => preview(index)
    button.onblur = restore
    button.onclick = () => {
      audio.unlock()
      startLevel(index)
    }
  }
  overlay.querySelector<HTMLButtonElement>("[data-multi]")?.addEventListener("click", () => showMulti())
  overlay.querySelectorAll<HTMLButtonElement>("[data-arena]").forEach((button) =>
    button.addEventListener("click", () => {
      const arena = button.dataset.arena
      if (!isEndlessArena(arena)) return
      setEndlessArena(arena)
      showTitle()
      overlay.querySelector<HTMLButtonElement>(`[data-arena="${arena}"]`)?.focus()
    })
  )
  overlay.querySelector<HTMLButtonElement>("[data-hardcore]")?.addEventListener("click", () => {
    setHardcore(!hardcore)
    showTitle()
    overlay.querySelector<HTMLButtonElement>("[data-hardcore]")?.focus()
  })
}

// --- Playing together -----------------------------------------------------

onFullscreenChange(() => {
  if (remote && !isFullscreen()) remote.windowed = true
})

/** A guest has no start button. Ask on their way into the room, never on a server message. */
const fullscreenForRun = (event: Event) => {
  if (event.isTrusted && touchMode() && !remote?.windowed && !standalone()) void enterFullscreen()
}

const loadName = () => read("bugkiller:name") ?? ""
const saveName = (name: string) => write("bugkiller:name", name)

/** Whether a level of `playable` is open here: Endless always is. */
const canPlay = (level: Level, index: number): boolean =>
  level.endless !== undefined || (level.bonus ? bonusUnlocked(unlockedHere(), level) : sprintUnlocked(unlockedHere(), index))

/** The sprints and bonus levels this browser has unlocked, and endless: what a host may pick. */
const levelOptions = (selected: LevelId) =>
  playable
    .filter(canPlay)
    .map((level) => html`<option value="${level.id}" ${level.id === selected ? "selected" : ""}>${level.endless ? "∞" : level.bonus ? "★" : escape(level.sprint)} · ${escape(level.name)}</option>`)
    .join("")

const shareLink = (code: string) => `${location.origin}${location.pathname}?run=${code}`

/** Keeps the address bar on the run, so a reload or a copied URL comes back to it. */
const markRun = (code: string | null) => {
  const url = new URL(location.href)
  if (code) url.searchParams.set("run", code)
  else url.searchParams.delete("run")
  history.replaceState(null, "", url)
}

const onServer = (message: ServerMessage) => {
  const r = remote
  if (!r) return
  switch (message.t) {
    case "room":
      r.room = message.room
      r.you = message.you
      markRun(message.room.code)
      if (r.lost) {
        // Back in the seat. A run in progress, or one that ended meanwhile, follows with its own `started`.
        clearTimeout(r.timer)
        r.lost = null
        if (message.room.state === "lobby") showLobby()
      } else if (mode === "lobby") showLobby()
      else if (mode === "over") fillOverActions()
      break
    case "started": {
      setRunLocale(message.locale)
      r.you = message.you
      const level = levelById(message.level)
      // Endless is played in the arena the host picked.
      r.level = level.endless ? endlessIn(message.arena) : level
      r.running = true
      r.run = message.run
      r.credited = false
      renderer.resetEffects()
      r.frames.reset()
      r.prediction.reset(r.level)
      r.ownShots.reset()
      // The server starts every seat standing still.
      sent = idleInput
      unsent = []
      levelIndex = playable.indexOf(level)
      view = null
      lastPhase = "waves"
      chat.reset()
      chatRoot.hidden = false
      hide()
      setMode("playing")
      audio.rewindMusic()
      break
    }
    case "frame":
      r.frames.push(message.view, message.step)
      r.prediction.confirm(
        message.view.players.find((p) => p.slot === r.you),
        message.view.run.phase,
        message.ack
      )
      for (const event of message.fx) if (!predictedFx(event, r.you)) playFx(event)
      for (const event of message.chat) chat.push(event)
      // The clear is this browser's as soon as the server says so: the results come seconds later,
      // and a pause, the next run or a lost connection may come before them.
      if (r.running && !r.credited && message.view.run.phase === "cleared") {
        r.credited = true
        creditClear(r.level, levelIndex, { score: message.view.run.score, solo: false, hardcore: message.view.hardcore })
      }
      break
    case "error":
      if (r.lost) rejoinRefused(r, message.code)
      else if (mode === "lobby" && !r.room) showMulti(message.code)
      else showLobbyError(message.code)
      break
  }
}

/** A socket to the run server; what it says counts only while it is the run's own, not one given up on. */
const dial = (): Connection => {
  const connection = connect({
    message: (message) => {
      if (remote?.connection === connection) onServer(message)
    },
    closed: () => {
      if (remote?.connection === connection) onClosed(remote)
    }
  })
  return connection
}

const onClosed = (r: Remote) => {
  if (r.room) {
    if (!r.lost) showLost(r)
    rejoinLater(r)
    return
  }
  remote = null
  markRun(null)
  // Still on the form: a busy or unreachable server is said there, not on a screen of its own.
  const line = overlay.querySelector(".multi-error")
  if (line && !line.textContent) line.textContent = t().multi.unreachable
}

/** The connection dropped with a seat in the room: the server keeps it for a while, and this browser asks for it back. */
const showLost = (r: Remote) => {
  // Recovery instructions are for this player. Coming back to the run brings its language back too.
  setRunLocale(null)
  r.lost = { since: performance.now(), tries: 0, asking: false }
  r.running = false
  setMode("over")
  chatRoot.hidden = true
  show(html`
    <div class="panel reconnect">
      <div class="run-code">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M3 3l18 18M2 8q1-1 3-2m4-1q7-1 13 3M5 12q2-2 5-2m5 0q2 0 4 2M8 16q4-3 8 0M12 20h.01"/>
        </svg>
        ${escape(r.room!.code)}
      </div>
      <h2 id="lost-title">${t().multi.lost}</h2>
      <p id="rejoin-status" role="status"></p>
      <div class="actions">
        <button data-act="rejoin" class="primary" aria-describedby="lost-title rejoin-status"></button>
        <button data-act="menu">${t().pause.menu}</button>
      </div>
    </div>`)
  bindActions()
  sayRejoin(r)
  const button = overlay.querySelector<HTMLButtonElement>('[data-act="rejoin"]')!
  button.focus()
  button.addEventListener("click", (event) => {
    if (!r.lost || r.lost.asking) return
    fullscreenForRun(event)
    r.lost = { since: performance.now(), tries: 0, asking: false }
    rejoin(r)
  })
}

/** Only a seat lost mid-run is held. Keep the same live line between automatic tries. */
const sayRejoin = (r: Remote, stopped = false) => {
  const s = t().multi
  const line = overlay.querySelector("#rejoin-status")
  const button = overlay.querySelector('[data-act="rejoin"]')
  if (!line || !button) return
  const text = stopped ? s.rejoinStopped : s.rejoining(r.room?.state === "playing" && !runOver(r))
  if (line.textContent !== text) line.textContent = text
  const busy = !!r.lost?.asking
  // A native disabled button would lose keyboard focus on every try.
  button.setAttribute("aria-disabled", String(busy))
  button.setAttribute("aria-busy", String(busy))
  button.textContent = busy ? s.connecting : s.rejoin
}

const rejoinLater = (r: Remote) => {
  if (!r.lost) return
  clearTimeout(r.timer)
  r.lost.asking = false
  const wait = rejoinWait(r.lost.tries, performance.now() - r.lost.since)
  sayRejoin(r, wait === null)
  if (wait !== null) r.timer = window.setTimeout(() => rejoin(r), wait)
}

/** One try: a new socket, asking for the same seat of the same run. */
const rejoin = (r: Remote) => {
  if (!r.lost || !r.room) return
  clearTimeout(r.timer)
  r.lost.tries += 1
  r.lost.asking = true
  sayRejoin(r)
  r.connection = dial()
  r.connection.send({ t: "join", code: r.room.code, name: r.name })
  r.timer = window.setTimeout(() => {
    r.connection.close()
    rejoinLater(r)
  }, REJOIN_ANSWER_MS)
}

const rejoinRefused = (r: Remote, code: ErrorCode) => {
  // The server may not have noticed yet that the old connection is dead, or may be full for a moment.
  if (code === "nameTaken" || code === "busy") {
    r.connection.close()
    rejoinLater(r)
    return
  }
  leaveRemote()
  const why = code === "notFound" ? t().multi.rejoinGone : code === "started" ? t().multi.rejoinStarted : t().multi.errors[code]
  const line = overlay.querySelector("#rejoin-status")
  if (!line) return
  line.textContent = why
  overlay.querySelector('[data-act="rejoin"]')!.remove()
  const menu = overlay.querySelector<HTMLButtonElement>('[data-act="menu"]')!
  menu.classList.add("primary")
  menu.setAttribute("aria-describedby", "rejoin-status")
  menu.focus()
}

/** The connection to the run server, opened if there is none, for a seat under `name`. */
const openRemote = (name: string): Remote => {
  if (remote) {
    remote.name = name
    return remote
  }
  remote = {
    connection: dial(),
    name,
    windowed: false,
    lost: null,
    timer: undefined,
    frames: makeFrames(),
    prediction: makePrediction(),
    ownShots: makeOwnShots(),
    room: null,
    you: 0,
    level: playable[0] ?? endlessLevel,
    running: false,
    run: undefined,
    credited: false
  }
  return remote
}

const leaveRemote = () => {
  if (!remote) return
  setRunLocale(null)
  clearTimeout(remote.timer)
  remote.connection.send({ t: "leave" })
  remote.connection.close()
  remote = null
  markRun(null)
}

/** Choose a name, then create a run or join one by its code. */
const showMulti = (error?: ErrorCode, code = new URLSearchParams(location.search).get("run") ?? "") => {
  setMode("lobby")
  chatRoot.hidden = true
  const name = (overlay.querySelector<HTMLInputElement>("[name=name]")?.value ?? loadName()).trim()
  show(html`
    <form class="panel multi" novalidate>
      <h2>${t().multi.title}</h2>
      <p>${t().multi.body}</p>
      <label class="field"><span>${t().multi.name}</span>
        <input name="name" maxlength="${NAME_MAX}" autocomplete="nickname" placeholder="${escape(t().multi.namePlaceholder)}" value="${escape(name)}" required /></label>
      <div class="multi-choices">
        <div class="multi-box">
          <label class="field"><span>${t().multi.level}</span><select name="level">${levelOptions(playable[Math.min(levelIndex, playable.length - 1)]?.id ?? "glacier")}</select></label>
          ${arenaField(pickedArena(), playable[Math.min(levelIndex, playable.length - 1)]?.id ?? "glacier")}
          <button type="button" class="primary" data-create>${t().multi.create}</button>
        </div>
        <div class="multi-box">
          <label class="field"><span>${t().multi.code}</span>
            <input name="code" placeholder="RUN-0000" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${escape(code)}" /></label>
          <button type="button" data-join>${t().multi.join}</button>
        </div>
      </div>
      <p class="multi-error" role="alert">${error ? t().multi.errors[error] : ""}</p>
      <div class="actions"><button type="button" data-back>${t().multi.back}</button></div>
    </form>`, "menu")
  const form = overlay.querySelector<HTMLFormElement>("form")!
  wireArenaField(form)
  const field = (key: string) => form.querySelector<HTMLInputElement>(`[name=${key}]`)!
  const fail = (code: ErrorCode) => {
    form.querySelector(".multi-error")!.textContent = t().multi.errors[code]
  }
  const chosenName = (): string | null => {
    const value = field("name").value.trim()
    if (!value) {
      fail("badName")
      field("name").focus()
      return null
    }
    saveName(value)
    // A new try: whatever went wrong last time is no longer news.
    form.querySelector(".multi-error")!.textContent = ""
    return value
  }
  const join = (event: Event) => {
    const name = chosenName()
    const runCode = field("code").value.trim().toUpperCase()
    if (!name) return
    if (!codePattern.test(runCode)) return fail("notFound")
    fullscreenForRun(event)
    audio.unlock()
    openRemote(name).connection.send({ t: "join", code: runCode, name })
  }
  form.querySelector("[data-create]")!.addEventListener("click", (event) => {
    const name = chosenName()
    if (!name) return
    fullscreenForRun(event)
    audio.unlock()
    const level = form.querySelector<HTMLSelectElement>("[name=level]")!.value
    openRemote(name).connection.send({ t: "create", name, level: playable.find((l) => l.id === level)?.id ?? "glacier", locale: locale(), hardcore, arena: chosenArena(form, pickedArena()) })
  })
  form.querySelector("[data-join]")!.addEventListener("click", join)
  // Two text fields and no submit button: the browser would not send the form on Enter by itself.
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    if (field("code").value.trim()) join(event)
    else field("code").focus()
  })
  form.querySelector("[data-back]")!.addEventListener("click", () => {
    leaveRemote()
    showTitle()
  })
  ;(code && !name ? field("name") : code ? form.querySelector<HTMLButtonElement>("[data-join]")! : field("name")).focus()
}

const members = (room: RoomInfo, you: number) =>
  room.members.map((member) => html`
    <li class="${member.connected ? "" : "offline"}">
      <i style="background:${member.color}"></i>
      <b>${escape(member.name)}</b>
      ${member.slot === room.host ? html`<span class="tag">${t().multi.host}</span>` : ""}
      ${member.slot === you ? html`<span class="tag you">${t().multi.you}</span>` : ""}
      ${member.connected ? "" : html`<span class="tag">${t().multi.offline}</span>`}
    </li>`).join("")

/** The room before a run: who is in, the link to share, and the host's start button. */
const showLobby = () => {
  const r = remote
  if (!r?.room) return showMulti()
  setMode("lobby")
  chatRoot.hidden = true
  const room = r.room
  const isHost = room.host === r.you
  const host = room.members.find((m) => m.slot === room.host)?.name ?? ""
  const level = levelById(room.level)
  // Every change the host makes comes back as a new room: keep the control they were on.
  const focused = document.activeElement?.getAttribute("name")
  show(html`
    <div class="panel multi lobby" style="--accent:${level.theme.accent}">
      <h2>${t().multi.lobby(room.code)}</h2>
      <p>${t().multi.share}</p>
      <div class="share"><code>${escape(shareLink(room.code))}</code><button data-copy>${t().multi.copyLink}</button></div>
      <ul class="members">${members(room, r.you)}</ul>
      ${isHost
        ? html`<label class="field"><span>${t().multi.level}</span><select name="level">${levelOptions(room.level)}</select></label>
          ${arenaField(room.arena, room.level)}
          <label class="hardcore-check"><input type="checkbox" name="hardcore" ${room.hardcore ? "checked" : ""} />${hardcoreRules()}</label>`
        : html`<p class="lobby-level"><b>${level.endless ? "∞" : escape(level.sprint)} · ${escape(level.name)}${level.endless ? html` · ${t().arena.label} ${t().arena.names[room.arena]}` : ""}</b> — ${escape(t().taglines[level.id])}</p>
          ${room.hardcore ? html`<p class="hardcore-check">${hardcoreRules()}</p>` : ""}
          <p class="waiting">${escape(t().multi.waiting(host))}</p>`}
      <p class="multi-error" role="alert"></p>
      <div class="actions">
        ${isHost ? html`<button class="primary" data-start>${t().multi.start}</button>` : ""}
        <button data-leave>${t().multi.leave}</button>
      </div>
    </div>`, "menu")
  wireArenaField(overlay)
  if (focused) overlay.querySelector<HTMLElement>(`[name="${focused}"]`)?.focus()
  // The host's picks go out as they change, so the whole team sees the rules it will play by.
  const chosen = () => ({
    level: playable.find((l) => l.id === overlay.querySelector<HTMLSelectElement>("[name=level]")?.value)?.id ?? room.level,
    hardcore: overlay.querySelector<HTMLInputElement>("[name=hardcore]")?.checked ?? room.hardcore,
    arena: chosenArena(overlay, room.arena)
  })
  overlay.querySelectorAll("[name=level], [name=hardcore], [name=arena]").forEach((control) =>
    control.addEventListener("change", () => r.connection.send({ t: "settings", ...chosen() }))
  )
  overlay.querySelector<HTMLButtonElement>("[data-copy]")?.addEventListener("click", (event) => {
    const button = event.currentTarget as HTMLButtonElement
    void navigator.clipboard.writeText(shareLink(room.code)).then(() => {
      button.textContent = t().multi.copied
    })
  })
  overlay.querySelector<HTMLButtonElement>("[data-start]")?.addEventListener("click", (event) => {
    fullscreenForRun(event)
    audio.unlock()
    r.connection.send({ t: "start", ...chosen() })
  })
  overlay.querySelector<HTMLButtonElement>("[data-leave]")?.addEventListener("click", () => {
    leaveRemote()
    showTitle()
  })
}

const showLobbyError = (code: ErrorCode) => {
  const line = overlay.querySelector(".multi-error")
  if (line) line.textContent = t().multi.errors[code]
}

/** The team's results: everyone's points and fixes, best first. */
const team = (v: View) => {
  if (v.players.length < 2) return ""
  const rows = [...v.players]
    .sort((a, b) => b.points - a.points)
    .map((p) => html`<li><i style="background:${p.color}"></i><b>${escape(p.name)}</b><span>${formatNumber(p.points)} SP · ${p.fixed} ✔</span></li>`)
    .join("")
  return html`<div class="team"><div class="notes-title">${t().multi.team}</div><ol>${rows}</ol></div>`
}

/** Under a multiplayer result: the host starts the next run, everyone else waits for them. */
const fillOverActions = () => {
  const box = overlay.querySelector<HTMLElement>("[data-over-actions]")
  const r = remote
  if (!box || !r?.room || !view) return
  const isHost = r.room.host === r.you
  const host = r.room.members.find((m) => m.slot === r.room?.host)?.name ?? ""
  const next = view.run.phase === "cleared" && levelIndex < levels.length - 1 ? playable[levelIndex + 1] : undefined
  box.innerHTML = html`
    ${isHost && next ? html`<button data-act="mnext" class="primary">${t().cleared.next}</button>` : ""}
    ${isHost ? html`<button data-act="mstart" class="${next ? "" : "primary"}">${t().multi.playAgain}</button>` : html`<p class="waiting">${escape(t().multi.waiting(host))}</p>`}
    ${view.run.phase === "cleared" ? html`<button data-act="copy">${t().cleared.copy}</button>` : ""}
    <button data-act="leave">${t().multi.leave}</button>`
  bindActions()
}

const startLevel = (index: number, practice = false) => {
  const picked = playable[index]
  if (!picked || !canPlay(picked, index)) return showTitle()
  const chosen = practice ? bossLab(index) : picked
  if (!chosen) return showTitle()
  // Endless is played in the arena picked in the menu.
  const level = chosen.endless ? endlessIn(pickedArena()) : chosen
  leaveRemote()
  levelIndex = index
  // Phones play fullscreen and landscape where the browser allows it; this runs inside the tap.
  if (touchMode()) void enterFullscreen()
  chat.reset()
  const created = createSimulation({
    level,
    locale: locale(),
    seed: practice ? 7919 + index : (Date.now() ^ (index * 7919)) >>> 0,
    hardcore,
    input,
    presentation: { fx: playFx, chat: (event) => chat.push(event) }
  })
  if (!created.ok) {
    show(html`<div class="panel"><h2>${t().errors.runtime}</h2><pre>${escape(JSON.stringify(created.error, null, 2))}</pre></div>`)
    return
  }
  renderer.resetEffects()
  sim = created.value
  outcome.reset()
  previousTick = null
  currentTick = sim.view()
  view = currentTick
  lastPhase = "waves"
  audio.rewindMusic()
  chatRoot.hidden = practice
  if (practice) {
    audio.unlock()
    // Give WebGL a safe transition and load the rig before the first boss
    // tick. The player can leave while either download is still pending.
    setMode("intro")
    show(html`<div class="panel lab-result">
      <div class="lab-key">BOSS LAB · ${level.boss.key}</div>
      <p role="status">${t().lab.loading}</p>
      <div class="actions"><button data-act="archive">${t().lab.select}</button></div>
    </div>`)
    bindActions()
    void ready.then(async () => {
      if (sim !== created.value) return
      await renderer.prepare(level)
      if (sim !== created.value) return
      hide()
      setMode("playing")
    })
    return
  }
  setMode("intro")
  show(html`
    <div class="intro" style="--accent:${level.theme.accent}">
      <div class="intro-sprint">${level.sprint}</div>
      <div class="intro-name">${level.name}</div>
      <div class="intro-tagline">${escape(t().taglines[level.id])}</div>
      ${hardcore ? html`<div class="intro-hardcore">${hardcoreRules()}</div>` : ""}
      <div class="intro-meta">${level.endless ? `${t().menu.endless(level.endless.every)} · ${t().arena.label} ${t().arena.names[endlessArenaOf(level)]}` : level.bonus ? t().menu.bonusMeta(level.bonus.tickets) : t().menu.openBugs(level.bugs.length)} · ${t().intro.clientsOnline} ${avatars(level.clients)}</div>
      <div class="briefing">
        ${bossPortrait(levels.findIndex(l => l.boss.pattern === level.boss.pattern))}
        <div><strong>${level.boss.key} · ${escape(t().bossConcepts[level.boss.pattern])}</strong>
          <p>${escape(t().archive.tactics[level.boss.pattern])}</p>
        </div>
      </div>
      <div class="intro-go">${touchMode() ? t().intro.startTouch : t().intro.start}</div>
    </div>`, "intro-overlay")
  const opened = performance.now()
  const begin = (event: Event) => {
    // A second click or tap on Play can land on the newly opened briefing.
    if (event instanceof MouseEvent && performance.now() - opened < 300) return
    if (event instanceof KeyboardEvent && (event.repeat || event.key.toLowerCase() === "m")) return
    window.removeEventListener("keydown", begin)
    overlay.removeEventListener("click", begin, true)
    if (mode !== "intro") return
    if (event instanceof KeyboardEvent && event.key === "Escape") {
      sim = null
      view = previousTick = currentTick = null
      showTitle()
      return
    }
    hide()
    setMode("playing")
  }
  window.addEventListener("keydown", begin)
  // Capture has already passed for the click that selected this sprint.
  overlay.addEventListener("click", begin, true)
}

const showPause = () => {
  setMode("paused")
  if (remote) {
    // The run goes on: stand still rather than keep running into the bugs.
    if (!runOver(remote)) {
      record(remote, { ...idleInput, aim: view?.player?.aim ?? idleInput.aim })
      flushInput(remote)
    }
    show(html`
      <div class="panel">
        <h2>${t().pause.title}</h2>
        <p>${t().multi.pauseBody}</p>
        <div class="actions">
          <button data-act="resume" class="primary">${t().pause.resume}</button>
          ${settingsButton()}
          <button data-act="leave">${t().multi.leave}</button>
        </div>
      </div>`)
    bindActions()
    return
  }
  show(html`
    <div class="panel">
      <h2>${t().pause.title}</h2>
      <p>${view?.level.practice ? t().lab.rule : t().pause.body}</p>
      ${view?.level.practice ? html`<p>${t().lab.hint}</p>` : ""}
      <div class="actions">
        <button data-act="resume" class="primary">${t().pause.resume}</button>
        ${settingsButton()}
        <button data-act="restart">${view?.level.practice ? t().lab.retry : t().pause.restart}</button>
        ${view?.level.practice ? html`<button data-act="archive">${t().lab.select}</button>` : ""}
        <button data-act="menu">${t().pause.menu}</button>
      </div>
    </div>`)
  bindActions()
}

const catchCount = (v: View) => v.players.reduce((sum, p) => sum + (p.counter?.count ?? 0), 0)

const stats = (v: View) => html`
  ${v.hardcore ? html`<p class="hardcore-run">${t().hardcore.run}</p>` : ""}
  <div class="stats">
    <div><b>${formatNumber(v.run.score)}</b><span>${t().stats.points}</span></div>
    <div><b>${v.run.fixed.length}</b><span>${t().stats.closed}</span></div>
    <div><b>×${v.run.bestCombo}</b><span>${t().stats.bestCombo}</span></div>
    <div><b>${v.run.missionsWon}/${v.run.missionsWon + v.run.missionsLost}</b><span>${t().stats.missions}</span></div>
    <div><b>${v.calls.answered}/${v.calls.answered + v.calls.missed}</b><span>${t().stats.calls}</span></div>
    <div><b>${v.run.hitsTaken}</b><span>${t().stats.breakdowns}</span></div>
  </div>
  ${catchCount(v) ? html`<div class="catch-count">⟨ ${t().lab.catches} ×${catchCount(v)} ⟩</div>` : ""}
  ${team(v)}`

/**
 * The release's version: a sprint's number, and a bonus level as a pre-release
 * of the sprint that unlocks it (`v3.4.12-hotdesk`). Endless is never cleared, so it has none.
 */
const versionOf = (v: View): string => {
  const sprint = levels.findIndex((level) => level.id === v.level.id)
  const major = v.level.bonus ? v.level.bonus.after : sprint + 1
  return `v${major}.${v.run.wave}.${v.run.fixed.length}${v.level.bonus ? `-${v.level.id}` : ""}`
}

/** Whether a fixed ticket goes in the release notes: not scope creep, nor a boss's minion. */
const noteworthy = (f: { readonly key: string }) => !["ESC-", ...minionPrefixes].some((prefix) => f.key.startsWith(prefix))

const releaseNotes = (v: View) => {
  const items = v.run.fixed
    .filter(noteworthy)
    .map((f) => html`<li><b style="color:${bugKinds[f.priority].color}">${f.key}</b>${f.type === "bug" ? "" : html`<em class="notes-type" style="color:${ticketColors[f.type]}">${escape(t().ticketTypes[f.type].label)}</em>`} ${escape(f.summary)}</li>`)
    .join("")
  const creep = v.run.fixed.filter((f) => f.key.startsWith("ESC-"))
  return html`
    <div class="notes">
      <div class="notes-title">${t().notes.title} · ${escape(v.level.name)} ${versionOf(v)}</div>
      <ul>${items}</ul>
      ${v.run.subtasks ? html`<div class="notes-creep">${escape(t().notes.subtasks(v.run.subtasks))}</div>` : ""}
      ${creep.length ? html`<div class="notes-creep">${escape(t().notes.scopeCreep(creep.length))}</div>` : ""}
      ${v.interruptions.resurrections ? html`<div class="notes-creep">${escape(t().notes.resurrections(v.interruptions.resurrections))}</div>` : ""}
    </div>`
}

const markdownNotes = (v: View) =>
  [`## Release notes — ${v.level.name}`, "", ...v.run.fixed.filter(noteworthy).map((f) => `- **${f.key}**${f.type === "bug" ? "" : ` _${t().ticketTypes[f.type].label}_`} ${f.summary}`), ...(v.run.subtasks ? ["", t().notes.subtasks(v.run.subtasks)] : [])].join("\n")

/**
 * What a solo run won, decided and kept on the tick it ended: the results come seconds later, and the player
 * may pause, leave or start again before them. Together, the server's frame credits a clear and nothing sets a record.
 */
const outcome = makeOutcome((v: View) => {
  if (v.level.practice) return { record: false, lab: finishLab(v) }
  const result = { score: v.run.score, solo: true, hardcore: v.hardcore }
  if (v.run.phase === "cleared") creditClear(v.level, levelIndex, result)
  if (!v.level.endless) return { record: false, lab: null }
  // Endless only ends in defeat, so this is where its best score is kept.
  // A record is one against what this browser holds, whichever tab set it.
  const ended = endEndless(mergeProgress(readProgress(), progress), { ...result, arena: endlessArenaOf(v.level) })
  if (ended.record) progress = writeProgress(ended.progress)
  return { record: ended.record, lab: null }
})

const showCleared = (v: View) => {
  setMode("over")
  const last = levelIndex === levels.length - 1
  const next = !last && !v.level.bonus
  show(html`
    <div class="panel wide">
      ${last
        ? html`<h2 class="win">${t().cleared.allTitle}</h2>
          <p>${t().cleared.allBody}</p>
          <div class="final-msg"><span class="avatar" style="background:${clients.ugo.color}">${clients.ugo.name[0]}</span><div><b style="color:${clients.ugo.color}">Ugo</b><p>${t().cleared.ugoFinal}</p></div></div>`
        : html`<h2 class="win">${t().cleared.title}</h2><p>${escape(t().cleared.body(v.level.name))}</p>`}
      ${saveNotice()}
      ${stats(v)}
      ${releaseNotes(v)}
      ${remote
        ? html`<div class="actions" data-over-actions></div>`
        : html`<div class="actions">
          ${next ? html`<button data-act="next" class="primary">${t().cleared.next}</button>` : ""}
          <button data-act="copy">${t().cleared.copy}</button>
          <button data-act="restart">${t().cleared.replay}</button>
          <button data-act="menu">${t().pause.menu}</button>
        </div>`}
    </div>`)
  bindActions()
  fillOverActions()
}

const bossReport = (v: View) => {
  const boss = v.bosses[0]
  if (!boss) return ""
  const left = remainingHealth(v.bosses)
  return html`<div class="boss-report" style="--accent:${boss.color}">
    ${bossPortrait(levels.findIndex(l => l.boss.pattern === boss.pattern))}
    <div><strong>${escape(t().bossConcepts[boss.pattern])} · ${t().lab.left(left)}</strong>
    <div class="duel-track" aria-hidden="true"><i style="width:${left}%"></i></div>
    <p>${escape(t().archive.tactics[boss.pattern])}</p></div>
  </div>`
}

const showLabResult = (v: View, { time, record, best }: ReturnType<typeof finishLab>) => {
  setMode("over")
  const s = t().lab
  const won = v.run.phase === "cleared"
  const title = won ? v.run.hitsTaken ? s.success : s.flawless : s.failed
  show(html`<div class="panel lab-result" style="--accent:${v.level.boss.color}">
    <div class="lab-key">BOSS LAB · ${v.level.boss.key}${v.hardcore ? " · ☠ " + t().hardcore.name : ""}</div>
    <h2 class="${won ? "win" : "lose"}">${title}</h2>
    ${won ? html`<div class="lab-finish">${bossPortrait(levelIndex)}<div>
      <strong>${stopwatch(time)}</strong>
      <span>${record ? s.record : s.best + " · " + stopwatch(best!)}</span>
    </div></div>` : bossReport(v)}
    ${record ? saveNotice() : ""}
    <div class="stats">
      <div><b>${won ? v.player!.hp + "/" + v.player!.maxHp : stopwatch(time)}</b><span>${won ? t().hud.sanity : s.time}</span></div>
      <div><b>${catchCount(v)}</b><span>${s.catches}</span></div>
      <div><b>${v.run.hitsTaken}</b><span>${s.hits}</span></div>
    </div>
    <div class="actions">
      <button data-act="restart" class="primary">${s.retry}${touchMode() ? "" : " · R"}</button>
      <button data-act="archive">${s.select}</button>
      <button data-act="menu">${t().pause.menu}</button>
    </div>
  </div>`)
  bindActions()
}

const showDead = (v: View, record: boolean) => {
  setMode("over")
  const summary = v.level.endless
    ? html`${escape(t().dead.endless(v.run.wave, v.run.loop))}${record ? html` <b>${t().dead.record}</b>` : ""}`
    : v.bosses.length ? "" : html`${t().dead.stillOpen} <b>${ticketsOf(v.level) - Math.min(ticketsOf(v.level), v.run.nextBug) + v.bugs.length}</b>`
  show(html`
    <div class="panel">
      <h2 class="lose">💀 ${t().dead.lines[Math.floor(Math.random() * t().dead.lines.length)]}</h2>
      ${summary ? html`<p>${summary}</p>` : ""}
      ${record ? saveNotice() : ""}
      ${bossReport(v)}
      ${stats(v)}
      ${remote
        ? html`<div class="actions" data-over-actions></div>`
        : html`<div class="actions">
          <button data-act="restart" class="primary">${t().dead.retry}</button>
          ${v.bosses.length && levels[levelIndex] ? html`<button data-act="practice">${t().lab.practice}</button>` : ""}
          <button data-act="menu">${t().pause.menu}</button>
        </div>`}
    </div>`)
  bindActions()
  fillOverActions()
}

const bindActions = () => {
  overlay.querySelectorAll<HTMLButtonElement>("[data-act]").forEach((button) =>
    button.addEventListener("click", (event) => {
      audio.unlock()
      switch (button.dataset.act) {
        case "resume":
          hide()
          setMode("playing")
          break
        case "practice":
          startLevel(levelIndex, true)
          break
        case "restart":
          startLevel(levelIndex, !!view?.level.practice)
          break
        case "next":
          startLevel(levelIndex + 1)
          break
        case "archive":
        case "menu":
        case "leave":
          leaveRemote()
          sim = null
          currentTick = previousTick = null
          view = null
          chat.reset()
          showTitle(button.dataset.act === "archive" ? levelIndex : undefined)
          break
        case "mstart":
          fullscreenForRun(event)
          remote?.connection.send({ t: "start", level: remote.level.id })
          break
        case "mnext": {
          fullscreenForRun(event)
          const next = playable[levelIndex + 1]
          if (next) remote?.connection.send({ t: "start", level: next.id })
          break
        }
        case "reload":
          location.reload()
          break
        case "copy": {
          // The notes on the screen: a solo run's are those it ended with.
          const shown = (remote ? null : outcome.ended()?.view) ?? view
          if (shown) {
            void navigator.clipboard.writeText(markdownNotes(shown)).then(() => {
              button.textContent = t().cleared.copied
            })
          }
          break
        }
      }
    })
  )
}

window.addEventListener("keydown", (event) => {
  if (typing(event) || event.repeat) return
  if (mode === "over" && view?.level.practice && event.code === "KeyR" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    startLevel(levelIndex, true)
    return
  }
  if (event.key === "m" || event.key === "M") toggleMute()
  if (event.key === "p" || event.key === "P" || event.key === "Escape") {
    if (mode === "playing") showPause()
    else if (mode === "paused") {
      hide()
      setMode("playing")
    }
  }
})
// The first tap or key anywhere is allowed to start sound: the menu music begins there.
for (const type of ["click", "touchend", "keydown"] as const) {
  window.addEventListener(type, () => audio.unlock(), { capture: true, once: true })
}
window.addEventListener("blur", () => {
  if (mode === "playing") showPause()
})
// Turning the phone upright mid-sprint pauses: the arena does not fit.
const portrait = matchMedia("(orientation: portrait)")
portrait.addEventListener("change", () => {
  if (portrait.matches && touchMode() && mode === "playing") showPause()
})
// Only swap the text: re-rendering the menu would swallow the tap that switched modes.
onTouchMode(() => {
  const controls = overlay.querySelector<HTMLElement>("[data-controls]")
  if (controls) controls.innerHTML = t().menu.touchControls
  setMode(mode)
})

// --- Loop -----------------------------------------------------------------

let updateStart = 0
const loop = FixedLoop.start({
  source: BrowserTickSource.make(window),
  step: STEP,
  maxFrameSeconds: 0.25,
  maxStepsPerFrame: 5,
  update: () => {
    updateStart ||= performance.now()
    if (remote) {
      // Multiplayer: the server steps the world; this browser only says what its developer does.
      if (remote.running && mode === "playing" && !runOver(remote)) {
        const latest = input.snapshot()
        record(remote, latest)
        if (unsent.length >= INPUT_EVERY || urgent(latest)) flushInput(remote)
      }
      return Result.success(undefined)
    }
    if (!sim || mode !== "playing") return Result.success(undefined)
    const result = sim.step()
    if (result.ok) {
      previousTick = currentTick
      currentTick = sim.view()
      outcome.see(currentTick)
    }
    return result
  },
  render: (frame) => {
    const start = updateStart || performance.now()
    updateStart = 0
    if (mode === "menu") {
      renderer.timing(frame.elapsedSeconds * 1000, 0)
      return
    }
    if (remote) {
      if (!remote.running) return
      view = remote.frames.sample(remote.level, remote.you) ?? view
      const own = remote.prediction.draw()
      const you = remote.you
      if (view?.player && own) {
        const player = { ...view.player, ...own }
        view = { ...view, player, players: view.players.map((p) => (p.slot === you ? player : p)) }
      }
      if (view) view = { ...view, shots: remote.ownShots.draw(view, you, arenaOf(remote.level)) }
    } else if (sim && currentTick) {
      if (mode !== "playing" || frame.droppedSeconds > 0) previousTick = null
      view = previousTick && currentTick.player
        ? interpolateView(previousTick, currentTick, currentTick.level, currentTick.player.slot, frame.alpha)
        : currentTick
    } else {
      return
    }
    if (!view) return
    const phase = view.run.phase
    if (phase !== lastPhase) {
      const previous = lastPhase
      lastPhase = phase
      phaseShownAt = performance.now()
      syncMusic()
      if (phase === "boss") {
        audio.boss()
      } else if (previous === "boss" && phase === "waves") {
        renderer.showBanner(t().hud.nextRound(view.run.loop + 1), t().hud.nextRoundSub, view.level.theme.accent, 2.6)
      }
    }
    if (mode === "playing" && (phase === "dead" || phase === "cleared") && performance.now() - phaseShownAt > (view.level.practice ? 650 : phase === "dead" ? 1400 : 2600)) {
      // A solo run is shown as it ended, not as it went on; together, the server stops at the end.
      const end = remote ? null : outcome.ended()
      const last = end?.view ?? view
      if (end?.decided.lab) showLabResult(last, end.decided.lab)
      else if (phase === "dead") showDead(last, end?.decided.record ?? false)
      else showCleared(last)
    }
    if (mode === "playing" && touchMode()) touch.update(view)
    chat.update(view.missions, view.calls)
    renderer.draw(view, input.cursor(), mode === "playing" ? frame.elapsedSeconds : Math.min(frame.elapsedSeconds, 0.016))
    renderer.timing(frame.elapsedSeconds * 1000, performance.now() - start)
  },
  onFailure: (failure) => {
    console.error(failure)
    show(html`<div class="panel"><h2>${t().errors.crashed}</h2><pre>${escape(JSON.stringify(failure, null, 2))}</pre><div class="actions"><button data-act="reload">${t().errors.reload}</button></div></div>`)
    bindActions()
  }
})

if (!loop.ok) console.error(loop.error)

if (import.meta.env.DEV) {
  // Lets a scripted playtest read the world and aim like a player.
  // `drop("ai")` drops a power-up at the developer's feet in a solo run, to try it without waiting for luck.
  const drop = (kind: PickupKind) => {
    const at = view?.player?.position
    if (!sim || !at) return
    const Drop = Game.System("Dev/Drop", { commands: Command.allow(Command.spawns(Pickup)) }, ({ commands }) => {
      commands.spawn(makePickup(kind, { x: at.x + 60, y: at.y }))
    })
    const ran = sim.runtime.tick(Game.Schedule(Drop, Game.Schedule.applyDeferred()))
    if (!ran.ok) console.error(ran.error)
  }
  // For scripted checks, which cannot play a whole run: they only take health away, and the simulation's own rules do
  // the rest. `burn()` leaves every bug and boss in a solo run a breath from fixed and on fire, `faint()` the developer at zero sanity.
  const burn = () => {
    const Burn = Game.System("Dev/Burn", { queries: { bugs: BugWrite, bosses: BossWrite } }, ({ queries }) => {
      for (const { data } of matches(queries.bugs, BugWrite)) data.bug.update((bug) => ({ ...bug, hp: 0.01, statuses: applyStatus(bug.statuses, "burn", 0) }))
      for (const { data } of matches(queries.bosses, BossWrite)) data.boss.update((boss) => ({ ...boss, hp: 0.01, shield: 0, statuses: applyStatus(boss.statuses, "burn", 0) }))
    })
    const ran = sim?.runtime.tick(Game.Schedule(Burn))
    if (ran && !ran.ok) console.error(ran.error)
  }
  const faint = () => {
    const Faint = Game.System("Dev/Faint", { queries: { player: PlayerWrite } }, ({ queries }) => {
      for (const { data } of matches(queries.player, PlayerWrite)) data.player.update((player) => ({ ...player, hp: 0 }))
    })
    const ran = sim?.runtime.tick(Game.Schedule(Faint))
    if (ran && !ran.ok) console.error(ran.error)
  }
  Object.assign(window, {
    __bugKiller: { view: () => view, camera: renderer.camera, drop, burn, faint }
  })
}

// A shared link (`?run=RUN-1234`) opens straight on the join form.
if (new URLSearchParams(location.search).has("run")) showMulti()
else showTitle()
