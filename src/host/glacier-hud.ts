import type { Camera } from "./camera.ts"
import { panelOpacity } from "./hud-visibility.ts"
import { labTime, stopwatch } from "./lab.ts"
import { splitHealth } from "./boss-cues.ts"
import { preferences } from "./preferences.ts"
// The in-run HUD in the Glacier look: navy panels with notched corners, icy cyan
// edges, white figures and warm orange for what burns (health, pouring, weapons).
// Only the HUD: the minimap, crosshair, tooltip, chat and banners are drawn elsewhere.
import { ticketsOf } from "../content/levels.ts"
import { lapOf } from "../sim/bosses.ts"
import { comboMultiplier } from "../sim/systems/combat.ts"
import { BUFF_SECONDS, COMBO_WINDOW, PARTY, PLAYER, STACK } from "../sim/constants.ts"
import { isUnlocked } from "../sim/tiers.ts"
import { WEAPONS } from "../sim/weapons.ts"
import type { View } from "../sim/simulation.ts"
import { formatNumber, locale, t } from "./language.ts"
import { bossHealth, pickupIcons, shieldLabel } from "./paint.ts"
import { touchMode } from "./touch.ts"

type Ctx = CanvasRenderingContext2D
type Boss = View["bosses"][number]
type Player = View["players"][number]

const SANS = `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
const MONO = `ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`

const C = {
  navyTop: "rgba(24,50,76,0.94)",
  navyBottom: "rgba(6,16,35,0.96)",
  rim: "#375571",
  edge: "#63c4e6",
  power: "#71eeff",
  ice: "#e8fbff",
  muted: "#8fa9c2",
  dim: "#5f7d99",
  track: "#233a53",
  white: "#ffffff",
  orange: "#ff8a3d",
  gold: "#ffd461",
  red: "#ff4e59"
} as const

/** Words the shared strings do not have yet. */
const words = () =>
  locale() === "it"
    ? { points: "PUNTI STORIA", combo: "COMBO", dash: "DASH", ready: "PRONTO", pour: "FLUSSO", timeout: "TIMEOUT" }
    : { points: "STORY POINTS", combo: "COMBO", dash: "DASH", ready: "READY", pour: "POURING", timeout: "TIMEOUT" }

const BUFFS = ["tools", "hotfix", "refactor", "coffee", "unitTest", "codeFreeze", "memoryLeak"] as const

const MARGIN = 10
const LEFT_W = 232
const RIGHT_W = 152
const GAP = 12

type Opacity = (x: number, y: number, w: number, h: number) => number

export function drawGlacierHud(ctx: Ctx, view: View, width: number, height: number, camera: Camera) {
  // Below 820×420 everything shrinks together, so a phone in landscape keeps the same layout.
  const k = Math.max(0.55, Math.min(1, width / 820, height / 420))
  const W = width / k
  const H = height / k
  const touch = touchMode()
  ctx.save()
  ctx.scale(k, k)
  ctx.textAlign = "left"
  ctx.textBaseline = "alphabetic"
  ctx.lineJoin = "round"

  const opacity: Opacity = (x, y, w, h) => panelOpacity(view, camera, x * k, y * k, w * k, h * k)
  let leftBottom = MARGIN
  if (view.player) leftBottom = drawPlayerPanel(ctx, view, opacity, view.player, touch)
  const rightBottom = drawScorePanel(ctx, view, opacity, W)
  if (view.players.length > 1) {
    // On a phone the touch buttons sit under the score: the party goes left.
    if (touch) leftBottom = drawRoster(ctx, view, opacity, MARGIN, leftBottom + 6)
    else drawRoster(ctx, view, opacity, W - MARGIN - RIGHT_W, rightBottom + 6)
  }
  const centreBottom = drawCentre(ctx, view, opacity, W, touch, k)
  drawHints(ctx, view, opacity, H, touch, k, leftBottom)
  ctx.restore()
  return centreBottom * k
}

// --- Primitives --------------------------------------------------------------

const font = (ctx: Ctx, weight: number, size: number, family: string, spacing = 0) => {
  ctx.font = `${weight} ${size}px ${family}`
  ctx.letterSpacing = `${spacing}px`
}

/** `text`, cut with an ellipsis to fit in `max` pixels at the current font. */
const fit = (ctx: Ctx, text: string, max: number): string => {
  if (ctx.measureText(text).width <= max) return text
  let cut = text
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

const notchedPath = (ctx: Ctx, x: number, y: number, w: number, h: number, n: number) => {
  ctx.beginPath()
  ctx.moveTo(x + n, y)
  ctx.lineTo(x + w, y)
  ctx.lineTo(x + w, y + h - n)
  ctx.lineTo(x + w - n, y + h)
  ctx.lineTo(x, y + h)
  ctx.lineTo(x, y + n)
  ctx.closePath()
}

/** A Glacier panel: navy glass, a thin rim, bright cyan caps on the two cut corners and three power ticks. */
const frame = (ctx: Ctx, x: number, y: number, w: number, h: number, accent: string = C.edge, ticks = true) => {
  const n = Math.min(12, h * 0.3)
  const fill = ctx.createLinearGradient(0, y, 0, y + h)
  fill.addColorStop(0, C.navyTop)
  fill.addColorStop(1, C.navyBottom)
  notchedPath(ctx, x, y, w, h, n)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = C.rim
  ctx.lineWidth = 1
  ctx.stroke()

  const capV = Math.min(h * 0.45, 20)
  const capH = Math.min(70, w * 0.3)
  ctx.strokeStyle = accent
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(x, y + n + capV)
  ctx.lineTo(x, y + n)
  ctx.lineTo(x + n, y)
  ctx.lineTo(x + n + capH, y)
  ctx.moveTo(x + w, y + h - n - capV)
  ctx.lineTo(x + w, y + h - n)
  ctx.lineTo(x + w - n, y + h)
  ctx.lineTo(x + w - n - capH * 0.5, y + h)
  ctx.stroke()

  if (ticks) {
    ctx.fillStyle = C.power
    ctx.fillRect(x + n + capH + 6, y - 1, 10, 2)
    ctx.fillRect(x + n + capH + 19, y - 1, 4, 2)
    ctx.fillRect(x + n + capH + 26, y - 1, 4, 2)
  }
  // Fade the glass more than the figures. Even a sustained volley across
  // a panel must leave health and cooldowns readable.
  ctx.globalAlpha = 0.5 + 0.5 * ctx.globalAlpha
}

/** A bar with its right end cut, like the panels. `left` is 0..1. */
const bar = (ctx: Ctx, x: number, y: number, w: number, h: number, left: number, from: string, to: string) => {
  const cut = Math.min(h, 4)
  const shape = (length: number) => {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + length, y)
    ctx.lineTo(x + Math.max(0, length - cut), y + h)
    ctx.lineTo(x, y + h)
    ctx.closePath()
  }
  shape(w)
  ctx.fillStyle = C.track
  ctx.fill()
  const length = w * Math.max(0, Math.min(1, left))
  if (length <= 0.5) return
  const fill = ctx.createLinearGradient(x, 0, x + w, 0)
  fill.addColorStop(0, from)
  fill.addColorStop(1, to)
  shape(length)
  ctx.fillStyle = fill
  ctx.fill()
  // A thin highlight along the top keeps it crisp on dark glass.
  ctx.fillStyle = "rgba(255,255,255,0.28)"
  ctx.fillRect(x, y, Math.max(0, length - 1), Math.min(1, h / 4))
}

/** The chunky Glacier heart, `s` pixels square. */
const heart = (ctx: Ctx, x: number, y: number, s: number, full: boolean) => {
  const u = s / 20
  const p = (px: number, py: number) => [x + px * u, y + py * u] as const
  ctx.beginPath()
  ctx.moveTo(...p(1, 10))
  ctx.lineTo(...p(1, 4.5))
  ctx.quadraticCurveTo(...p(1, 3.4), ...p(2, 2.9))
  ctx.lineTo(...p(5.2, 1.2))
  ctx.quadraticCurveTo(...p(6, 0.8), ...p(6.8, 1.3))
  ctx.lineTo(...p(10, 4.3))
  ctx.lineTo(...p(13.2, 1.3))
  ctx.quadraticCurveTo(...p(14, 0.8), ...p(14.8, 1.2))
  ctx.lineTo(...p(18, 2.9))
  ctx.quadraticCurveTo(...p(19, 3.4), ...p(19, 4.5))
  ctx.lineTo(...p(19, 10))
  ctx.lineTo(...p(10, 19))
  ctx.closePath()
  if (full) {
    const fill = ctx.createLinearGradient(0, y + u, 0, y + 19 * u)
    fill.addColorStop(0, "#ff9f74")
    fill.addColorStop(0.53, "#ff4e59")
    fill.addColorStop(1, "#cb1752")
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = "#ff9390"
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = "#ffddce"
    ctx.beginPath()
    ctx.ellipse(x + 5.8 * u, y + 5.8 * u, 1.9 * u, 1.3 * u, -0.5, 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.fillStyle = C.track
    ctx.fill()
    ctx.strokeStyle = C.rim
    ctx.lineWidth = 1
    ctx.stroke()
  }
}

/** A small key cap, for keyboard players only. */
const keycap = (ctx: Ctx, x: number, y: number, key: string): number => {
  font(ctx, 700, 8, MONO)
  const w = Math.max(11, ctx.measureText(key).width + 6)
  ctx.strokeStyle = C.dim
  ctx.lineWidth = 1
  ctx.strokeRect(x + 0.5, y - 8.5, w, 11)
  ctx.fillStyle = C.muted
  ctx.textAlign = "center"
  ctx.fillText(key, x + 0.5 + w / 2, y)
  ctx.textAlign = "left"
  return w
}

const diamond = (ctx: Ctx, x: number, y: number, r: number, color: string) => {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
  ctx.fill()
}

// --- Left: who you are and what you carry -------------------------------------

const drawPlayerPanel = (ctx: Ctx, view: View, opacity: Opacity, player: Player, touch: boolean): number => {
  const x = MARGIN, y = MARGIN, w = LEFT_W, h = 74
  const pad = 12
  ctx.globalAlpha = opacity(x, y, w, h)
  frame(ctx, x, y, w, h)

  // Sprint and level, with hardcore claimed on the right.
  let titleMax = w - pad * 2
  if (view.hardcore) {
    font(ctx, 800, 9, MONO, 0.8)
    const label = `☠ ${t().hardcore.hud.toUpperCase()}`
    const lw = ctx.measureText(label).width
    ctx.fillStyle = C.orange
    ctx.textAlign = "right"
    ctx.fillText(label, x + w - pad, y + 17)
    ctx.textAlign = "left"
    titleMax -= lw + 10
  }
  font(ctx, 700, 10, MONO, 1)
  ctx.fillStyle = C.edge
  ctx.fillText(fit(ctx, `${view.level.sprint} · ${view.level.name}`.toUpperCase(), titleMax), x + pad, y + 17)

  // Sanity: chunky hearts, or burnout and how far the revive has come.
  const hy = y + 24
  if (player.hp <= 0) {
    font(ctx, 800, 12, SANS, 1.2)
    ctx.fillStyle = C.orange
    const label = `🔥 ${t().hud.burnout}`
    ctx.fillText(label, x + pad, hy + 14)
    const lw = ctx.measureText(label).width
    bar(ctx, x + pad + lw + 10, hy + 7, w - pad * 2 - lw - 10, 5, player.revive / PARTY.reviveSeconds, "#26cad9", "#94ffcc")
  } else {
    const size = player.maxHp > 8 ? 15 : 18
    const step = size + 4
    const shown = Math.min(player.maxHp, Math.floor((w - pad * 2) / step))
    for (let i = 0; i < shown; i++) heart(ctx, x + pad + i * step, hy, size, i < player.hp)
  }

  // Dash cooldown, then the two consumables.
  const ry = y + 62
  const w0 = words()
  const ready = player.dashCooldown <= 0
  font(ctx, 800, 9, MONO, 1)
  ctx.fillStyle = ready ? C.power : C.muted
  ctx.fillText(w0.dash, x + pad, ry)
  const dashX = x + pad + 34
  const dashW = isUnlocked("breakpoint", view.tier) && !touch ? 40 : 54
  if (ready) bar(ctx, dashX, ry - 7, dashW, 6, 1, "#26cad9", "#94ffcc")
  else bar(ctx, dashX, ry - 7, dashW, 6, 1 - player.dashCooldown / PLAYER.dashCooldown, "#ff643f", C.gold)

  let ix = dashX + dashW + 9
  const item = (icon: string, count: number, key: string) => {
    font(ctx, 400, 13, SANS)
    const panelAlpha = ctx.globalAlpha
    if (!count) ctx.globalAlpha *= 0.35
    ctx.fillStyle = C.white
    ctx.fillText(icon, ix, ry + 1)
    ix += ctx.measureText(icon).width + 3
    font(ctx, 800, 11, MONO)
    ctx.fillStyle = count > 0 ? C.white : C.dim
    const n = `×${count}`
    ctx.fillText(n, ix, ry)
    ix += ctx.measureText(n).width + 4
    ctx.globalAlpha = panelAlpha
    if (!touch) ix += keycap(ctx, ix, ry, key)
    ix += 5
  }
  item(pickupIcons.revert, player.bombs, "Q")
  if (isUnlocked("breakpoint", view.tier)) item(pickupIcons.breakpoint, player.breakpoints, "F")

  // Weapon in hand and running power-ups, as chips under the panel.
  let cy = y + h + 6
  const chip = (icon: string, label: string, left: number, total: number, warm: boolean) => {
    const cw = 160, ch = 18
    ctx.globalAlpha = opacity(x, cy, cw, ch)
    frame(ctx, x, cy, cw, ch, warm ? C.orange : C.edge, false)
    font(ctx, 400, 11, SANS)
    ctx.fillStyle = C.white
    ctx.fillText(icon, x + 6, cy + 13)
    font(ctx, 800, 10, MONO)
    const secs = `${Math.ceil(left)}s`
    const sw = ctx.measureText(secs).width
    ctx.fillStyle = warm ? C.gold : C.ice
    ctx.textAlign = "right"
    ctx.fillText(secs, x + cw - 8, cy + 12.5)
    ctx.textAlign = "left"
    font(ctx, 700, 9, MONO, 0.6)
    ctx.fillStyle = warm ? C.white : C.muted
    ctx.fillText(fit(ctx, label.toUpperCase(), cw - 28 - sw - 14), x + 24, cy + 12)
    bar(ctx, x + 24, cy + ch - 4, cw - 34, 2, left / Math.max(0.001, total), warm ? "#ff643f" : "#26cad9", warm ? C.gold : "#94ffcc")
    cy += ch + 4
  }
  const weapon = player.weapon
  if (weapon.kind !== "gun") chip(pickupIcons[weapon.kind], t().pickups[weapon.kind].label, weapon.seconds, WEAPONS[weapon.kind].seconds, true)
  for (const kind of BUFFS) {
    const left = player.buffs[kind]
    if (left > 0) chip(pickupIcons[kind], t().pickups[kind].label, left, BUFF_SECONDS[kind], false)
  }
  return cy - 4
}

// --- Right: story points and combo --------------------------------------------

const drawScorePanel = (ctx: Ctx, view: View, opacity: Opacity, W: number): number => {
  const run = view.run
  const lab = view.level.practice
  const combo = !lab && run.combo >= 2
  const x = W - MARGIN - RIGHT_W, y = MARGIN, w = RIGHT_W, h = combo ? 74 : 54
  const pad = 12
  ctx.globalAlpha = opacity(x, y, w, h)
  frame(ctx, x, y, w, h)
  const w0 = words()
  ctx.textAlign = "right"
  font(ctx, 700, 9, MONO, 1.2)
  ctx.fillStyle = C.muted
  ctx.fillText(lab ? "BOSS LAB" : w0.points, x + w - pad, y + 16)
  const score = lab ? stopwatch(labTime(run)) : formatNumber(run.score)
  let size = lab ? 23 : 26
  font(ctx, 800, size, lab ? MONO : SANS, -0.5)
  while (size > 14 && ctx.measureText(score).width > w - pad * 2) font(ctx, 800, --size, SANS, -0.5)
  ctx.fillStyle = C.white
  ctx.fillText(score, x + w - pad, y + 43)
  ctx.textAlign = "left"

  if (combo) {
    const hot = run.combo >= 10
    font(ctx, 800, 10, MONO, 0.8)
    ctx.fillStyle = hot ? C.gold : C.ice
    ctx.fillText(`${w0.combo} ×${run.combo}`, x + pad, y + 59)
    // The multiplier, as a warm chip on the right.
    const mult = `${comboMultiplier(run.combo)}x`
    font(ctx, 900, 10, MONO)
    const mw = ctx.measureText(mult).width + 10
    const mx = x + w - pad - mw
    ctx.fillStyle = hot ? C.gold : C.orange
    notchedPath(ctx, mx, y + 50, mw, 12, 3)
    ctx.fill()
    ctx.fillStyle = "#061023"
    ctx.textAlign = "center"
    ctx.fillText(mult, mx + mw / 2, y + 59.5)
    ctx.textAlign = "left"
    bar(ctx, x + pad, y + 65, w - pad * 2, 3, run.comboTimer / COMBO_WINDOW, hot ? "#ff643f" : "#26cad9", hot ? C.gold : "#94ffcc")
  }
  return y + h
}

// --- The party, in multiplayer ------------------------------------------------

const drawRoster = (ctx: Ctx, view: View, opacity: Opacity, x: number, y: number): number => {
  const rowH = 16, pad = 10, w = RIGHT_W
  const h = pad + view.players.length * rowH
  ctx.globalAlpha = opacity(x, y, w, h)
  frame(ctx, x, y, w, h, C.edge, false)
  view.players.forEach((mate, i) => {
    const ry = y + pad / 2 + i * rowH + rowH / 2 + 1
    const me = mate.slot === view.player?.slot
    const down = mate.hp <= 0
    diamond(ctx, x + 12, ry, 4, down ? C.orange : mate.color)
    // Right side first, so the name takes what is left.
    let right = x + w - 10
    if (down) {
      font(ctx, 800, 8, MONO, 0.6)
      ctx.fillStyle = C.orange
      ctx.textAlign = "right"
      ctx.fillText(t().hud.burnout, right, ry + 3)
      ctx.textAlign = "left"
      right -= ctx.measureText(t().hud.burnout).width + 4
      if (mate.revive > 0) {
        bar(ctx, right - 28, ry - 1, 26, 3, mate.revive / PARTY.reviveSeconds, "#26cad9", "#94ffcc")
        right -= 32
      }
    } else {
      const s = 8, step = 9
      const shown = Math.min(mate.maxHp, 6)
      for (let j = shown - 1; j >= 0; j--) heart(ctx, right - (shown - j) * step + 1, ry - s / 2, s, j < mate.hp)
      right -= shown * step + 4
    }
    font(ctx, me ? 800 : 600, 10, SANS)
    ctx.fillStyle = me ? C.white : C.muted
    ctx.fillText(fit(ctx, mate.name || `P${mate.slot + 1}`, right - (x + 22) - 4), x + 22, ry + 3.5)
  })
  return y + h
}

// --- Centre: the backlog, or the boss ------------------------------------------

interface BossStatus {
  readonly label: string
  readonly color: string
  /** 0..1 of the current phase left, for the thin strip under the bar. */
  readonly phase: number | null
}

const DISPENSER_POUR = 3.2
const DISPENSER_TIMEOUT = 1.6

const bossStatus = (pieces: ReadonlyArray<Boss>): BossStatus | null => {
  const boss = pieces[0]
  if (!boss) return null
  const w0 = words()
  const shielded = pieces.find((piece) => piece.shield > 0)
  if (shielded) {
    const countdown = shielded.pattern === "stackOverflow" && shielded.frames < STACK.frames
      ? "" : ` ${shielded.shield.toFixed(1)}s`
    return { label: shieldLabel(shielded) + countdown, color: C.ice, phase: null }
  }
  switch (boss.pattern) {
    case "dispenser": {
      const pouring = boss.volley % 2 === 0
      const timer = Math.max(0, boss.timer)
      return pouring
        ? { label: `${w0.pour} ${timer.toFixed(1)}s`, color: C.orange, phase: timer / DISPENSER_POUR }
        : { label: `${w0.timeout} ${timer.toFixed(1)}s`, color: C.power, phase: timer / DISPENSER_TIMEOUT }
    }
    case "twoFactor":
      return boss.phase === 2 ? { label: t().hud.factor, color: C.gold, phase: null } : null
    case "raceCondition": {
      const waiting = pieces.find((piece) => piece.revive > 0)
      return waiting ? { label: t().hud.restarting(waiting.revive), color: C.orange, phase: null } : null
    }
    case "infiniteLoop":
      return { label: t().hud.lap(lapOf(boss.course) + 1), color: C.ice, phase: null }
    case "stackOverflow":
      return { label: t().hud.depth(boss.frames), color: C.ice, phase: null }
    default:
      return null
  }
}

const drawCentre = (ctx: Ctx, view: View, opacity: Opacity, W: number, touch: boolean, k: number) => {
  const run = view.run
  const side = MARGIN + LEFT_W + GAP
  const room = W - 2 * side
  const cx = W / 2
  // On a phone the chat ticker starts 70 CSS pixels down, under this panel.
  const floor = touch ? 66 / k : Infinity

  // One group per boss key: a merge conflict's halves and a race's twins share a bar.
  const groups = new Map<string, Array<Boss>>()
  for (const boss of view.bosses) {
    const pieces = groups.get(boss.key)
    if (pieces) pieces.push(boss)
    else groups.set(boss.key, [boss])
  }

  if (groups.size > 0) {
    const w = Math.max(200, Math.min(420, room))
    const x = cx - w / 2, y = MARGIN, pad = 12
    const entries = [...groups.entries()]
    const extraRows = entries.length - 1
    const [firstKey, firstPieces] = entries[0]!
    const lead = firstPieces[0]!
    const status = bossStatus(firstPieces)
    const strip = status?.phase !== null && status?.phase !== undefined
    // Height with the title; drop it if the panel would reach the chat ticker.
    const heightWith = (title: boolean) => 23 + (title ? 15 : 0) + 10 + (strip ? 5 : 0) + 7 + extraRows * 13
    const showTitle = y + heightWith(true) <= floor || y + heightWith(false) > floor
    const h = heightWith(showTitle)
    const health = bossHealth(view.bosses, firstKey)
    const pouring = lead.pattern === "dispenser" && !health.shielded && lead.volley % 2 === 0
    const resting = lead.pattern === "dispenser" && !health.shielded && !pouring
    ctx.globalAlpha = opacity(x, y, w, h)
    frame(ctx, x, y, w, h, resting ? C.power : pouring ? C.orange : C.edge)

    // Header: the boss's key on the left, what it is doing on the right.
    let statusW = 0
    if (status) {
      font(ctx, 800, 10, MONO, 0.6)
      const label = fit(ctx, status.label, w * 0.55)
      statusW = ctx.measureText(label).width
      ctx.fillStyle = status.color
      ctx.textAlign = "right"
      ctx.fillText(label, x + w - pad, y + 18)
      ctx.textAlign = "left"
    }
    font(ctx, 900, 12, MONO, 1)
    ctx.fillStyle = lead.color
    ctx.fillText(fit(ctx, `☠ ${firstKey} · ${t().bossConcepts[lead.pattern]}`, w - pad * 2 - statusW - 10), x + pad, y + 18)

    let cy = y + 23
    if (showTitle) {
      font(ctx, 500, 11, SANS)
      ctx.fillStyle = "#c9d6e6"
      ctx.fillText(fit(ctx, lead.title, w - pad * 2), x + pad, cy + 11)
      cy += 15
    }
    const [from, to] = health.shielded ? ["#bff6ff", C.white] : resting ? ["#26cad9", "#94ffcc"] : ["#ff643f", C.gold]
    const halves = splitHealth(firstPieces)
    if (halves) {
      const segment = (w - pad * 2 - 6) / 2
      halves.forEach((piece, i) => {
        const color = piece?.color ?? C.track
        const left = piece ? piece.hp / piece.maxHp : 0
        bar(ctx, x + pad + i * (segment + 6), cy, segment, 10, left, color, piece?.shield ? C.white : color)
      })
    } else bar(ctx, x + pad, cy, w - pad * 2, 10, health.left, from, to)
    if (health.shielded && !halves) {
      // Shield: a row of icy ticks over the bar, so it reads without colour too.
      ctx.fillStyle = "rgba(6,16,35,0.35)"
      for (let tx = x + pad + 6; tx < x + pad + (w - pad * 2) * health.left - 4; tx += 8) ctx.fillRect(tx, cy + 2, 2, 6)
    }
    cy += 10
    if (strip && status) {
      bar(ctx, x + pad, cy + 3, w - pad * 2, 2, status.phase ?? 0, status.color, status.color)
      cy += 5
    }

    // Further bosses: key and a slim bar each.
    for (const [key, pieces] of entries.slice(1)) {
      cy += 13
      const other = pieces[0]!
      const part = bossHealth(view.bosses, key)
      font(ctx, 800, 9, MONO, 0.6)
      ctx.fillStyle = other.color
      const label = fit(ctx, key, 90)
      ctx.fillText(label, x + pad, cy)
      const bx = x + pad + 96
      bar(ctx, bx, cy - 6, x + w - pad - bx, 5, part.left, part.shielded ? "#bff6ff" : "#ff643f", part.shielded ? C.white : C.gold)
    }
    return y + h
  }

  if (run.phase !== "waves") return 0
  const w = Math.max(200, Math.min(360, room))
  const x = cx - w / 2, y = MARGIN, h = 36, pad = 12
  let text: string
  let left: number
  if (view.level.endless) {
    const every = view.level.endless.every
    const bossIn = Math.max(0, run.nextBossAt - run.wave)
    text = t().hud.endless(run.wave, bossIn)
    left = Math.min(1, (every - bossIn) / every)
  } else {
    const total = ticketsOf(view.level)
    const open = total - Math.min(total, run.nextBug) + view.bugs.length
    text = t().hud.backlog(open, run.wave)
    left = Math.max(0, 1 - open / Math.max(1, total))
  }
  ctx.globalAlpha = opacity(x, y, w, h)
  frame(ctx, x, y, w, h)
  font(ctx, 700, 11, MONO, 0.4)
  ctx.fillStyle = C.ice
  ctx.textAlign = "center"
  ctx.fillText(fit(ctx, text, w - pad * 2), cx, y + 17)
  ctx.textAlign = "left"
  bar(ctx, x + pad, y + 23, w - pad * 2, 6, left, "#26cad9", "#94ffcc")
  return y + h
}

// --- The first seconds: how to play ---------------------------------------------

const drawHints = (ctx: Ctx, view: View, opacity: Opacity, H: number, touch: boolean, scale: number, top: number) => {
  if (preferences.hideHints) return
  if (view.run.phase === "boss" && !view.player?.counter && view.run.phaseTime < 4 && (view.level.practice || view.level.id === "glacier")) {
    const x = MARGIN, y = top + 8
    if (y + 50 > H - (touch ? 130 / scale : 0)) return
    ctx.save()
    const lines = t().lab.hint.split("\n")
    const h = 16 + lines.length * 15
    ctx.globalAlpha = opacity(x, y, LEFT_W, h) * Math.min(1, 4 - view.run.phaseTime)
    frame(ctx, x, y, LEFT_W, h, C.power, false)
    font(ctx, 600, 12, SANS)
    ctx.fillStyle = C.ice
    lines.forEach((line, i) => ctx.fillText(line, x + 10, y + 18 + i * 15, LEFT_W - 20))
    ctx.restore()
    return
  }
  if (view.run.time >= 9 || view.run.phase !== "waves") return
  const hints = touch ? t().hud.touchHints : t().hud.hints(isUnlocked("breakpoint", view.tier))
  const lineH = 16, pad = 10
  font(ctx, 500, 11, MONO)
  const w = Math.max(...hints.map((hint) => ctx.measureText(hint).width)) + pad * 2
  const h = hints.length * lineH + pad
  const x = MARGIN, y = H - MARGIN - h - (touch ? 122 / scale : 0)
  if (y < top + 6) return
  const alpha = opacity(x, y, w, h) * Math.min(1, (9 - view.run.time) / 2) * 0.92
  ctx.globalAlpha = alpha
  frame(ctx, x, y, w, h, C.edge, false)
  ctx.globalAlpha = alpha
  font(ctx, 500, 11, MONO)
  ctx.fillStyle = C.muted
  hints.forEach((hint, i) => ctx.fillText(hint, x + pad, y + pad / 2 + (i + 1) * lineH - 4))
  ctx.globalAlpha = 1
}
