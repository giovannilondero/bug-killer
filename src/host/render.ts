import { preferences, reducedMotion } from "./preferences.ts"
import type { Glacier } from "./glacier.ts"
import { charge, drawCharge } from "./boss-cues.ts"
import { drawRecovery, makeCounters } from "./counter.ts"
import { drawImpact, type personalImpact } from "./damage.ts"
import { makeHostileOverlay } from "./hostile.ts"
import { panelOpacity } from "./hud-visibility.ts"
import { drawGlacierHud } from "./glacier-hud.ts"
import { drawGlacierEffects, drawStatuses } from "./glacier-effects.ts"
import { drawGlacierPickup } from "./glacier-props.ts"
import { palettes } from "./palette.ts"
import { emergingShot } from "./muzzle.ts"
import { duelFocus, followCamera } from "./camera.ts"
import { budget, Look, makeParticles } from "./particles.ts"
import type { Particle } from "./particles.ts"
import type { Camera } from "./camera.ts"
import { arenaOf } from "../content/arenas.ts"
import type { Arena } from "../content/arenas.ts"
import { bugKinds } from "../content/bugs.ts"
import { clients } from "../content/clients.ts"
import type { BossPattern } from "../content/levels.ts"
import { lapOf, otherThread, raceSpot } from "../sim/bosses.ts"
import { BREAKPOINT, DEPLOY, PARTY, PLAYER, ROCKET, TURRET } from "../sim/constants.ts"
import { hasStatus } from "../sim/statuses.ts"
import type { FxValue, Vec } from "../sim/schema.ts"
import type { View } from "../sim/simulation.ts"
import { t } from "./language.ts"
import { conflictMarkerColors, conflictMarkers, flameColor, floorKey, fuseBlink, fuseProgress, MONO, paintBreakpoint, paintBug, paintFlame, paintFloor, paintFuseRing, paintLabel, paintNest, paintPickup, paintPing, paintPlayer, paintCircuit, paintRestartGhost, paintRocket, paintRocketTarget, paintMinimapWalls, paintStack, paintTooltip, pickupInfo, roundRect, SANS, shade, shieldLabel, tooltipHeight, TOOLTIP_WIDTH, truncate } from "./paint.ts"
import type { BugLook } from "./paint.ts"
import { touchMode } from "./touch.ts"

type ViewBoss = View["bosses"][number]

interface Floater {
  x: number
  y: number
  life: number
  max: number
  text: string
  sub: string
  color: string
  big: boolean
}

/** Seconds of travel a spark's streak trails behind it. */
const STREAK = 0.04

export const makeRenderer = (canvas: HTMLCanvasElement) => {
  let world: Glacier | undefined
  function attachWorld(layer: Glacier) {
    world = layer
    canvas.dataset.renderer = "three"
    floor = null
    floorLevel = ""
  }
  function timing(ms: number, cpuMs: number) {
    try {
      world?.timing(ms, cpuMs, canvas.width, canvas.height)
    } catch (error) {
      fallback(error)
    }
  }
  function prepare(level: View["level"]) {
    try {
      return world?.prepare(level)
    } catch (error) {
      fallback(error)
    }
  }
  function drawModel(...args: Parameters<Glacier["drawModel"]>) {
    try {
      return world?.drawModel(...args) ?? false
    } catch (error) {
      fallback(error)
      return false
    }
  }
  function fallback(error: unknown) {
    console.warn("Glacier frame failed, continuing in Canvas", error)
    stopWorld()
    canvas.dataset.renderer = "canvas"
  }
  function stopWorld() {
    world?.dispose()
    world = undefined
  }
  window.addEventListener("pagehide", event => { if (!event.persisted) stopWorld() })
  const ctx = canvas.getContext("2d")!
  const hostileOverlay = makeHostileOverlay()
  // Canvas fallback. Scale one soft footprint in local coordinates.
  const footprint = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  footprint.addColorStop(0, "rgba(1,3,10,.62)")
  footprint.addColorStop(.55, "rgba(1,3,10,.24)")
  footprint.addColorStop(1, "rgba(1,3,10,0)")
  const contact = (r: number, heading: number) => {
    ctx.save()
    ctx.translate(.28 * r, .4 * r)
    ctx.rotate(heading)
    ctx.scale(1.48 * r, 1.16 * r)
    ctx.fillStyle = footprint
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  const camera: Camera = { x: 0, y: 0, scale: 1 }
  let follow = followCamera(camera)
  let firstFrame = true
  /** Sparks, debris and smoke: a fixed pool, so a frantic wave never grows the heap or the frame. */
  const counters = makeCounters()
  const particles = makeParticles(900)
  /** Flame war's puffs: a particle whose colour comes from its age. */
  const flames = makeParticles(320)
  const floaters: Array<Floater> = []
  let shake = 0
  let flash = 0
  let injury: ReturnType<typeof personalImpact> = null
  let floor: HTMLCanvasElement | null = null
  let floorLevel = ""
  let banner: { title: string; subtitle: string; color: string; life: number; max: number } | null = null
  let time = 0
  let nextDeflection = 0
  let previousShots: View["shots"] = []
  const trails = Array.from({ length: PARTY.maxPlayers }, () => makeParticles(20))

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.floor(canvas.clientWidth * dpr)
    canvas.height = Math.floor(canvas.clientHeight * dpr)
  }
  resize()
  window.addEventListener("resize", resize)

  const toWorld = (screen: Vec): Vec => ({ x: camera.x + screen.x / camera.scale, y: camera.y + screen.y / camera.scale })
  const toScreen = (world: Vec): Vec => ({ x: (world.x - camera.x) * camera.scale, y: (world.y - camera.y) * camera.scale })

  /** How many of `count` sparks to add now: fewer as the pool fills, and fewer and calmer under reduced motion. */
  const allow = (count: number) => budget(count, particles.live, particles.capacity, reducedMotion.matches)
  const calm = () => reducedMotion.matches ? 0.6 : 1

  const burst = (x: number, y: number, color: string, count: number, speed: number, size = 3) => {
    const n = allow(count)
    const pace = speed * calm()
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const s = pace * (0.3 + Math.random())
      particles.add(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.3 + Math.random() * 0.5, color, size * (0.5 + Math.random()))
    }
  }

  /** Evenly spaced sparks flying out as a ring (a bomb's or a breakpoint's shockwave). */
  const ring = (x: number, y: number, color: string, count: number, speed: number, life: number, size: number) => {
    const n = allow(count)
    if (reducedMotion.matches) {
      particles.add(x, y, 0, 0, life, color, 24, Look.Ring, 1)
      return
    }
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      particles.add(x, y, Math.cos(a) * speed, Math.sin(a) * speed, life, color, size)
    }
  }

  /**
   * A hit: a few short white-hot streaks that snap outward and die within a tenth of a second or two,
   * and a small glint in the bug's colour. Tactile, but quiet enough to repeat at full fire rate.
   */
  const spark = (x: number, y: number, color: string) => {
    if (reducedMotion.matches) {
      particles.add(x, y, 0, 0, 0.12, color, 8, Look.Ring, 1)
      return
    }
    const n = allow(3)
    // The simulation may already have removed the bolt. Look for its
    // incoming direction in the last frame, falling back to a radial hit.
    let nearest = 52 ** 2
    let incoming: Vec | undefined
    for (const shot of previousShots) {
      const dx = x - shot.position.x, dy = y - shot.position.y
      const d = dx * dx + dy * dy
      if (d < nearest && dx * shot.velocity.x + dy * shot.velocity.y > 0) {
        nearest = d
        incoming = shot.velocity
      }
    }
    const base = incoming ? Math.atan2(incoming.y, incoming.x) : Math.random() * Math.PI * 2
    for (let i = 0; i < n; i++) {
      const spread = incoming ? (i - (n - 1) / 2) * 0.65 : (i / n) * Math.PI * 2
      const a = base + spread + (Math.random() - 0.5) * 0.45
      const s = 420 + Math.random() * 260
      particles.add(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.09 + Math.random() * 0.06, i === 0 ? color : "#ffffff", 1.6, Look.Streak, 0.8)
    }
    particles.add(x, y, 0, 0, 0.12, color, 9, Look.Ring, 1)
  }

  /** A kill: the bug's colour shatters outward with bright streaks and one quick pop ring, clearly bigger than a hit. */
  const pop = (x: number, y: number, color: string, boss: boolean) => {
    burst(x, y, color, boss ? 120 : 18, boss ? 520 : 240, boss ? 6 : 3)
    const n = reducedMotion.matches ? 0 : allow(boss ? 28 : 8)
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const s = (boss ? 900 : 560) * (0.6 + Math.random() * 0.6)
      particles.add(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.16 + Math.random() * 0.1, "#ffffff", boss ? 2.4 : 1.8, Look.Streak, 0.85)
    }
    particles.add(x, y, 0, 0, boss ? 0.45 : 0.22, color, boss ? 70 : 26, Look.Ring, 1)
  }

  /** A wisp of smoke left behind a rocket each frame. */
  const puff = (at: Vec, velocity: Vec) => {
    const len = Math.hypot(velocity.x, velocity.y) || 1
    particles.add(at.x - (velocity.x / len) * 26, at.y - (velocity.y / len) * 26, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, 0.35 + Math.random() * 0.25, "#9aa4b8", 4)
  }

  function resetEffects() {
    firstFrame = true
    counters.clear()
    particles.clear()
    nextDeflection = 0
    flames.clear()
    for (const trail of trails) trail.clear()
    previousShots = []
    floaters.length = 0
    shake = flash = 0
    injury = banner = null
  }

  let screenWidth = 0, screenHeight = 0
  const fx = (event: FxValue, impact: ReturnType<typeof personalImpact> = null) => {
    const onScreen = event.x >= camera.x && event.y >= camera.y &&
      event.x < camera.x + screenWidth && event.y < camera.y + screenHeight
    switch (event.type) {
      case "kill":
        pop(event.x, event.y, event.color, event.boss)
        if (event.summary) {
          floaters.push({ x: event.x, y: event.y - 20, life: event.boss ? 3 : 1.6, max: event.boss ? 3 : 1.6, text: `✔ ${event.key}`, sub: event.summary, color: event.color, big: event.boss })
        }
        floaters.push({ x: event.x + 24, y: event.y + 6, life: 0.9, max: 0.9, text: `+${event.points}`, sub: "", color: "#ffffff", big: false })
        if (onScreen) shake = Math.max(shake, event.boss ? 18 : 3)
        if (event.boss) {
          if (onScreen) flash = 0.7
          banner = { title: t().hud.bossFixed, subtitle: t().hud.movedToDone(event.key), color: event.color, life: 3, max: 3 }
        }
        break
      case "deflect":
        // One pulse for a whole spread, including sustained Flame war.
        if (!onScreen || time < nextDeflection) break
        nextDeflection = time + 0.16
        particles.add(event.x, event.y, 0, 0, 0.16, "#87efff", event.radius * 1.6, Look.Ring, 1)
        break
      case "hit":
        spark(event.x, event.y, event.color)
        break
      case "hurt":
        if (impact) {
          injury = impact
          shake = Math.max(shake, 12)
        }
        burst(event.x, event.y, "#ff4d6d", 18, 260, 3)
        break
      case "bomb":
        if (onScreen) shake = Math.max(shake, 22)
        if (onScreen) flash = 0.65
        ring(event.x, event.y, "#ffffff", 80, 900, 0.5, 4)
        floaters.push({ x: event.x, y: event.y - 40, life: 1.4, max: 1.4, text: "git reset --hard", sub: "", color: "#ffffff", big: true })
        break
      case "pickup": {
        const info = pickupInfo(event.kind)
        floaters.push({ x: event.x, y: event.y - 20, life: 1.3, max: 1.3, text: `${info.icon} ${info.label}`, sub: info.hint, color: "#9dffb0", big: false })
        burst(event.x, event.y, "#9dffb0", 16, 200, 3)
        break
      }
      case "fuse":
        burst(event.x, event.y, "#ff5a3c", 10, 140, 2)
        break
      case "deploy":
        if (onScreen) shake = Math.max(shake, 14)
        if (onScreen) flash = Math.max(flash, 0.35)
        burst(event.x, event.y, "#ffb347", 46, DEPLOY.radius * 3.2, 4)
        burst(event.x, event.y, "#ff5a3c", 24, DEPLOY.radius * 2, 3)
        floaters.push({ x: event.x, y: event.y - 30, life: 1.4, max: 1.4, text: t().hud.deployed, sub: t().hud.deployedSub, color: "#ffb347", big: false })
        break
      case "reopen":
        floaters.push({ x: event.x, y: event.y - 24, life: 1.6, max: 1.6, text: "REOPENED", sub: t().hud.reopenedSub(event.key), color: "#ff4d6d", big: false })
        burst(event.x, event.y, "#ff4d6d", 14, 180, 3)
        break
      case "resurrect":
        floaters.push({ x: event.x, y: event.y - 30, life: 2.6, max: 2.6, text: t().hud.resurrected(event.key), sub: t().hud.resurrectedSub(clients[event.client].name), color: "#9dff6b", big: true })
        burst(event.x, event.y, "#9dff6b", 40, 260, 4)
        if (onScreen) shake = Math.max(shake, 8)
        break
      case "catch":
        counters.add(event)
        floaters.push({ x: event.x, y: event.y - 36, life: 0.65, max: 0.65,
          text: event.cleared > 1 ? `CATCH ×${event.cleared}` : "CATCH", sub: "", color: "#77ffda", big: false })
        break
      case "dash":
        burst(event.x, event.y, "#7fdcff", 10, 140, 2)
        break
      case "spawn":
        burst(event.x, event.y, "#ffffff", 8, 90, 2)
        break
      case "teleport":
        burst(event.x, event.y, "#c6ff6b", 30, 300, 3)
        break
      case "bossPhase":
        floaters.push({ x: event.x, y: event.y - 80, life: 2, max: 2, text: event.text, sub: "", color: "#ffffff", big: true })
        if (onScreen) shake = Math.max(shake, 10)
        break
      case "ping":
        floaters.push({ x: event.x, y: event.y - 20, life: 1.2, max: 1.2, text: `✔✔ ${event.text}`, sub: "", color: "#7fb8ff", big: false })
        burst(event.x, event.y, "#7fb8ff", 14, 180, 3)
        break
      case "callDone":
        floaters.push({ x: event.x, y: event.y - 50, life: 2, max: 2, text: t().calls.answered(event.points), sub: t().calls.kinds[event.kind], color: "#ffd84a", big: true })
        burst(event.x, event.y, "#ffd84a", 36, 280, 4)
        break
      case "down":
        floaters.push({ x: event.x, y: event.y - 40, life: 2.4, max: 2.4, text: t().hud.teammateDown(event.name), sub: t().hud.teammateDownSub, color: "#ff9440", big: true })
        burst(event.x, event.y, "#ff9440", 30, 220, 4)
        break
      case "revived":
        floaters.push({ x: event.x, y: event.y - 40, life: 2, max: 2, text: t().hud.revived(event.name), sub: "", color: "#9dffb0", big: true })
        burst(event.x, event.y, "#9dffb0", 30, 260, 4)
        break
      case "turret":
        // The pickup already says what it is: the turret just powers up.
        burst(event.x, event.y, "#7fdcff", 26, 220, 3)
        break
      case "hallucination":
        floaters.push({ x: event.x, y: event.y - 30, life: 1.2, max: 1.2, text: t().hud.hallucination, sub: "", color: "#c792ff", big: false })
        break
      case "breakpointSet":
        burst(event.x, event.y, "#ff4d6d", 10, 120, 2)
        break
      case "breakpoint":
        // Execution paused: an icy ring (the blast itself comes as an explosion), and everything caught in it stops.
        ring(event.x, event.y, "#9be7ff", 40, 420, 0.4, 3)
        floaters.push({ x: event.x, y: event.y - 30, life: 1.3, max: 1.3, text: t().hud.breakpointHit, sub: "", color: "#9be7ff", big: false })
        break
      case "flame":
        // A gust of fire filling the cone: each puff leaves the nozzle small and white-hot, then swells and cools to red.
        for (let i = 0; i < 14; i++) {
          const a = event.angle + (Math.random() * 2 - 1) * event.spread
          // Puffs lose 8% of their speed each 60th of a second, so a launch speed of range / 0.21 carries the fastest to about the cone's tip.
          const s = (event.range / 0.21) * (0.3 + Math.random() * 0.7)
          flames.add(event.x, event.y, Math.cos(a) * s, Math.sin(a) * s, 0.3 + Math.random() * 0.2, "", 5 + Math.random() * 4)
        }
        break
      case "explosion":
        if (onScreen) shake = Math.max(shake, 12)
        if (onScreen) flash = Math.max(flash, 0.25)
        burst(event.x, event.y, "#ff9440", 40, event.radius * 3, 5)
        burst(event.x, event.y, "#ffd84a", 24, event.radius * 2, 4)
        burst(event.x, event.y, "#ffffff", 10, event.radius, 3)
        break
      case "shoot":
        break
    }
  }

  /** Draws one spark, defined once so the frame loop allocates nothing. */
  const paintParticle = (p: Particle) => {
    const k = p.life / p.max
    if (p.look === Look.Streak) {
      // A tail as long as the distance the spark covers in the next 40ms, so fast sparks read as crisp lines.
      ctx.globalAlpha = Math.min(1, k * 1.6)
      ctx.strokeStyle = p.color
      ctx.lineWidth = p.size
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - p.vx * STREAK, p.y - p.vy * STREAK)
      ctx.stroke()
    } else if (p.look === Look.Ring) {
      // Eases out to full size as it fades: a glint, not a shockwave.
      const grow = reducedMotion.matches ? 1 : 1 - k * k
      ctx.globalAlpha = k * 0.9
      ctx.strokeStyle = p.color
      ctx.lineWidth = 1 + k * 2
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size * (0.35 + 0.65 * grow), 0, Math.PI * 2)
      ctx.stroke()
    } else {
      ctx.globalAlpha = k
      ctx.fillStyle = p.color
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
    }
  }
  const paintPuff = (f: Particle) => {
    const k = 1 - f.life / f.max
    ctx.globalAlpha = 0.85 * (1 - k * k)
    ctx.save()
    ctx.translate(f.x, f.y)
    paintFlame(ctx, f.size * (1 + k * 2.5), flameColor(k))
    ctx.restore()
  }

  const showBanner = (title: string, subtitle: string, color: string, seconds = 3) => {
    banner = { title, subtitle, color, life: seconds, max: seconds }
  }

  // --- Drawing helpers ----------------------------------------------------

  const drawBug = (x: number, y: number, r: number, color: string, heading: number, t: number, look: BugLook) => {
    const lit = fuseProgress(look.fuse)
    const options = lit !== null && !reducedMotion.matches && fuseBlink(lit, t) ? { ...look, flash: 1 } : look
    if (lit !== null) {
      // The blast radius, and a ring closing in on the bug as the fuse burns down.
      ctx.save()
      ctx.translate(x, y)
      ctx.globalAlpha = 0.45 + lit * 0.5
      paintFuseRing(ctx, DEPLOY.radius)
      ctx.globalAlpha = 0.8
      ctx.scale(1 - lit, 1 - lit)
      paintFuseRing(ctx, DEPLOY.radius)
      ctx.restore()
    }
    ctx.save()
    ctx.translate(x, y)
    contact(r, heading)
    if (options.trait === "jittery" && Math.sin(t * 40) > 0.6) {
      // Glitchy RGB split for bugs that are "In development".
      ctx.globalAlpha = 0.5
      ctx.fillStyle = "#ff00ff"
      ctx.beginPath(); ctx.ellipse(-3, 0, r * 0.8, r * 0.6, heading, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = "#00ffff"
      ctx.beginPath(); ctx.ellipse(3, 0, r * 0.8, r * 0.6, heading, 0, Math.PI * 2); ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.rotate(heading)
    paintBug(ctx, r, color, t, options)
    ctx.restore()
    if (options.burning) {
      ctx.font = `${Math.round(r * 0.9)}px ${SANS}`
      ctx.textAlign = "center"
      ctx.fillText("🔥", x, y - r * 0.7 + Math.sin(t * 20) * 2)
    }
    if (options.trait === "armored") {
      ctx.font = `${Math.round(r * 0.7)}px ${SANS}`
      ctx.textAlign = "center"
      ctx.fillText("🔒", x, y + r * 0.25)
    }
    if (options.trait === "reopens") {
      ctx.strokeStyle = "rgba(255,255,255,0.35)"
      ctx.lineWidth = 1.5
      ctx.setLineDash([3, 5])
      ctx.beginPath(); ctx.arc(x, y, r * 1.35, t * 2, t * 2 + Math.PI * 1.6); ctx.stroke()
      ctx.setLineDash([])
    }
    if (options.trait === "deploying") {
      ctx.font = `${Math.round(r * 0.7)}px ${SANS}`
      ctx.textAlign = "center"
      ctx.fillText("🚀", x, y + r * 0.25)
    }
  }

  /** A developer in burnout: lying down, greyed out, with the revive filling up around them. */
  const drawDown = (view: NonNullable<View["player"]>) => {
    const { x, y } = view.position
    ctx.save()
    ctx.globalAlpha = 0.55
    ctx.fillStyle = "#6b7280"
    ctx.beginPath(); ctx.ellipse(x, y, PLAYER.radius * 1.2, PLAYER.radius * 0.8, 0.3, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = "#f2c9a0"
    ctx.beginPath(); ctx.arc(x + 12, y - 4, 7, 0, Math.PI * 2); ctx.fill()
    ctx.globalAlpha = 1
    ctx.font = `18px ${SANS}`
    ctx.textAlign = "center"
    ctx.fillText("🔥", x, y - 24 + Math.sin(time * 6) * 2)
    ctx.strokeStyle = "rgba(255,255,255,0.15)"
    ctx.lineWidth = 4
    ctx.beginPath(); ctx.arc(x, y, PARTY.reviveRadius, 0, Math.PI * 2); ctx.stroke()
    if (view.revive > 0) {
      ctx.strokeStyle = "#9dffb0"
      ctx.beginPath(); ctx.arc(x, y, PARTY.reviveRadius, -Math.PI / 2, -Math.PI / 2 + (view.revive / PARTY.reviveSeconds) * Math.PI * 2); ctx.stroke()
    }
    ctx.restore()
    label(`${t().hud.burnout} · ${view.name}`, x, y + PLAYER.radius + 22, "#ff9440", 10)
  }

  const paintTrail = (p: Particle) => {
    const k = p.life / p.max
    ctx.globalAlpha = k * 0.27
    ctx.fillStyle = p.color
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size * (0.25 + 0.75 * k), 0, Math.PI * 2)
    ctx.fill()
  }

  const drawPlayer = (view: NonNullable<View["player"]>, named: boolean, jacket: string) => {
    const color = named ? view.color : jacket
    if (view.hp <= 0 && named) {
      drawDown(view)
      return
    }
    const { x, y } = view.position
    const aim = Math.atan2(view.aim.y - y, view.aim.x - x)
    const protectedNow = view.dashTime <= 0 && view.invulnerable > 0 && view.buffs.unitTest <= 0
    if (protectedNow || (world && (named || view.buffs.hotfix > 0))) {
      // Keep the pilot visible. The rim alone pulses during grace frames.
      ctx.save()
      if (protectedNow) ctx.globalAlpha = reducedMotion.matches ? 0.7 : 0.65 + 0.3 * Math.cos(time * 10)
      ctx.strokeStyle = protectedNow ? "#ffffff" : view.buffs.hotfix > 0 ? "#ff893e" : view.color
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(x, y, PLAYER.radius * 1.45, 0, Math.PI * 2); ctx.stroke()
      ctx.restore()
    }
    if (!world) {
      ctx.save()
      ctx.translate(x, y)
      contact(PLAYER.radius, aim)
      ctx.rotate(aim)
      paintPlayer(ctx, color, view.buffs.hotfix > 0)
      ctx.restore()
      ctx.globalAlpha = 1
    }
    ctx.globalAlpha = 1
    if (view.buffs.unitTest > 0) {
      ctx.strokeStyle = "#58e6a0"
      ctx.lineWidth = 3
      ctx.shadowColor = "#58e6a0"
      ctx.shadowBlur = 16
      ctx.beginPath()
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 2 + time
        const px = x + Math.cos(a) * 30
        const py = y + Math.sin(a) * 30
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
      }
      ctx.stroke()
      ctx.shadowBlur = 0
      ctx.font = `bold 11px ${MONO}`
      ctx.fillStyle = "#58e6a0"
      ctx.textAlign = "center"
      ctx.fillText(t().hud.testsPassing, x, y - 38)
    }
    if (named) label(view.name, x, y - PLAYER.radius - 14, view.color, 10)
  }

  /** The bonus call in the arena: the Meet room to stand in, or the Slack messages to go read. */
  const drawCall = (view: View) => {
    const call = view.calls.active
    if (!call) return
    const color = clients[call.client].color
    const fading = call.timeLeft < 4 && Math.floor(time * 6) % 2 === 0
    ctx.globalAlpha = fading ? 0.45 : 1
    if (call.kind === "meet") {
      const { x, y } = call.room
      const r = call.radius
      const inside = view.player !== null && (view.player.position.x - x) ** 2 + (view.player.position.y - y) ** 2 <= r * r
      const glow = ctx.createRadialGradient(x, y, r * 0.2, x, y, r)
      glow.addColorStop(0, shade(color, -0.55))
      glow.addColorStop(1, shade(color, -0.75))
      ctx.globalAlpha *= inside ? 0.75 : 0.5
      ctx.fillStyle = glow
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
      ctx.globalAlpha = fading ? 0.45 : 1
      ctx.strokeStyle = color
      ctx.lineWidth = 3
      ctx.shadowColor = color
      ctx.shadowBlur = inside ? 24 : 12
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke()
      ctx.shadowBlur = 0
      ctx.lineWidth = 2
      ctx.setLineDash([10, 8])
      ctx.beginPath(); ctx.arc(x, y, r + 10 + Math.sin(time * 4) * 3, time * 0.6, time * 0.6 + Math.PI * 2); ctx.stroke()
      ctx.setLineDash([])
      // How long you have sat in the meeting.
      ctx.lineWidth = 7
      ctx.strokeStyle = "#ffd84a"
      ctx.beginPath(); ctx.arc(x, y, r - 8, -Math.PI / 2, -Math.PI / 2 + (call.progress / call.goal) * Math.PI * 2); ctx.stroke()
      ctx.font = `34px ${SANS}`
      ctx.textAlign = "center"
      ctx.fillText("📹", x, y + 12 + Math.sin(time * 3) * 3)
      label(`${t().calls.room} · ${clients[call.client].name}`, x, y - r - 14, color, 12)
      label(truncate(call.title, 40), x, y + r + 22, "#e8ecf4", 11)
    } else {
      for (const [i, ping] of call.pings.entries()) {
        const bob = Math.sin(time * 4 + i * 2) * 4
        ctx.save()
        ctx.translate(ping.x, ping.y + bob)
        paintPing(ctx, ping.text, color)
        ctx.restore()
      }
    }
    ctx.globalAlpha = 1
  }

  /** What each boss pattern adds to the plain boss: drawn under it, or over it. */
  const bossMarks: Record<BossPattern, { readonly under?: (boss: ViewBoss, heading: number, arena: Arena) => void; readonly over?: (boss: ViewBoss, arena: Arena) => void }> = {
    dispenser: {},
    crash: {
      // Glitches now and then, a ghost of the restart.
      under: (boss, heading) => {
        if (world || reducedMotion.matches || Math.sin(time * 30) <= 0.7) return
        ctx.save()
        ctx.globalAlpha = 0.4
        ctx.translate(Math.random() * 10 - 5, 0)
        drawBug(boss.position.x, boss.position.y, boss.radius, "#ff00ff", heading, boss.age, { flash: 0, trait: "plain", reopened: false, boss: true })
        ctx.restore()
      }
    },
    twoFactor: {
      over: (boss) => {
        if (boss.phase !== 2) return
        ctx.font = `bold 13px ${MONO}`
        ctx.fillStyle = "#c79bff"
        ctx.textAlign = "center"
        ctx.fillText(t().hud.factor, boss.position.x, boss.position.y + boss.radius * 1.6)
      }
    },
    undefined: {
      over: (boss) => {
        ctx.font = `bold 13px ${MONO}`
        ctx.fillStyle = "rgba(255,122,89,0.8)"
        ctx.textAlign = "center"
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + time * 0.8
          ctx.fillText(i % 2 ? "null" : "undefined", boss.position.x + Math.cos(a) * boss.radius * 1.6, boss.position.y + Math.sin(a) * boss.radius * 1.6)
        }
      }
    },
    mergeConflict: {
      over: (boss) => {
        ctx.font = `bold 13px ${MONO}`
        ctx.textAlign = "center"
        if (boss.side) {
          ctx.fillStyle = boss.color
          ctx.fillText(t().hud.sides[boss.side], boss.position.x, boss.position.y + boss.radius * 1.6)
          return
        }
        // Whole, the conflict markers circle it.
        for (const [i, marker] of conflictMarkers.entries()) {
          const a = (i / conflictMarkers.length) * Math.PI * 2 - time * 0.6
          ctx.fillStyle = conflictMarkerColors[i]!
          ctx.fillText(marker, boss.position.x + Math.cos(a) * boss.radius * 1.6, boss.position.y + Math.sin(a) * boss.radius * 1.6)
        }
      }
    },
    raceCondition: {
      over: (boss, arena) => {
        if (!boss.thread) return
        ctx.font = `bold 13px ${MONO}`
        ctx.textAlign = "center"
        ctx.fillStyle = boss.color
        ctx.fillText(t().hud.threads[boss.thread], boss.position.x, boss.position.y + boss.radius * 1.6)
        if (boss.revive <= 0) return
        // Its twin was fixed: a ghost where it restarts, and the seconds left to stop it.
        const spot = raceSpot(arena, boss.age, otherThread(boss.thread))
        ctx.save()
        ctx.translate(spot.x, spot.y)
        ctx.rotate(time * 1.5)
        paintRestartGhost(ctx, boss.radius, "#ffffff")
        ctx.restore()
        ctx.font = `bold 14px ${MONO}`
        ctx.fillStyle = Math.sin(time * 12) > 0 ? "#ffffff" : boss.color
        ctx.fillText(t().hud.restarting(boss.revive), spot.x, spot.y + 5)
      }
    },
    infiniteLoop: {
      // The circuit it runs, and the lap it is on.
      under: (boss, _heading, arena) => paintCircuit(ctx, arena, boss.color),
      over: (boss) => {
        ctx.font = `bold 13px ${MONO}`
        ctx.textAlign = "center"
        ctx.fillStyle = boss.color
        ctx.fillText(t().hud.lap(lapOf(boss.course) + 1), boss.position.x, boss.position.y + boss.radius * 1.6)
      }
    },
    stackOverflow: {
      // The frames still stacked on it, and how deep the stack is.
      under: (boss) => {
        if (world) return
        ctx.save()
        ctx.translate(boss.position.x, boss.position.y)
        paintStack(ctx, boss.radius, boss.frames, boss.color)
        ctx.restore()
      },
      over: (boss) => {
        ctx.font = `bold 13px ${MONO}`
        ctx.textAlign = "center"
        ctx.fillStyle = boss.color
        ctx.fillText(t().hud.depth(boss.frames), boss.position.x, boss.position.y + boss.radius * 1.6)
      }
    }
  }

  const drawBoss = (boss: ViewBoss, arena: Arena) => {
    const { x, y } = boss.position
    const heading = Math.atan2(boss.position.y - (boss.position.y - 1), 0) + Math.sin(boss.age) * 0.2 + Math.PI / 2
    const marks = bossMarks[boss.pattern]
    marks.under?.(boss, heading, arena)
    if (world) {
      drawStatuses(ctx, boss)
    } else drawBug(x, y, boss.radius, boss.color, heading, boss.age, { flash: boss.hitFlash, trait: "plain", reopened: true, boss: true, frozen: hasStatus(boss.statuses, "freeze"), poisoned: hasStatus(boss.statuses, "poison"), burning: hasStatus(boss.statuses, "burn") })
    if (boss.shield > 0) {
      ctx.strokeStyle = "rgba(255,255,255,0.8)"
      ctx.lineWidth = 4
      ctx.shadowColor = "#ffffff"
      ctx.shadowBlur = 20
      ctx.beginPath(); ctx.arc(x, y, boss.radius * 1.35, 0, Math.PI * 2); ctx.stroke()
      ctx.shadowBlur = 0
      ctx.font = `bold 14px ${MONO}`
      ctx.fillStyle = "#ffffff"
      ctx.textAlign = "center"
      ctx.fillText(shieldLabel(boss), x, y - boss.radius * 1.5)
    }
    const warning = charge(boss)
    if (warning > 0) {
      ctx.save()
      const origin = boss.restartAt ?? boss.position
      ctx.translate(origin.x, origin.y)
      if (boss.restartAt) {
        paintRestartGhost(ctx, boss.radius, "#ffffff")
        label("⟳", 0, 8, "#ffffff", 22)
      }
      drawCharge(ctx, boss.radius, warning, reducedMotion.matches)
      ctx.restore()
    }
    marks.over?.(boss, arena)
    if (world) return
    ctx.font = `bold 14px ${MONO}`
    ctx.fillStyle = "#ffffff"
    ctx.textAlign = "center"
    ctx.fillText(boss.key, x, y - boss.radius - 14)
  }

  const label = (text: string, x: number, y: number, color: string, size = 11, border?: string) => paintLabel(ctx, text, x, y, color, size, border)

  // --- Frame ------------------------------------------------------------

  const draw = (view: View, cursor: Vec, dt: number) => {
    previousShots = view.shots
    time += dt
    if (!world && floorLevel !== floorKey(view.level)) {
      floor = paintFloor(view.level)
      floorLevel = floorKey(view.level)
    }
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const dpr = canvas.width / Math.max(1, width)
    const entrance = !view.level.practice && !reducedMotion.matches && view.run.phase === "boss" && view.run.phaseTime < 2
      ? Math.sin(Math.PI * view.run.phaseTime / 2) ** 2 : 0
    camera.scale = view.level.practice
      ? Math.max(0.42, Math.min(1.2, width / 1150, height / 920))
      : Math.max(0.5, Math.min(1.2, width / 1150, height / 760)) * (1 + entrance * .06)
    const viewW = width / camera.scale
    const viewH = height / camera.scale
    screenWidth = viewW
    screenHeight = viewH
    const arena = arenaOf(view.level)
    const pilot = view.player?.position ?? { x: arena.width / 2, y: arena.height / 2 }
    const focus = view.level.practice ? duelFocus(pilot, view.bosses, viewH) : pilot
    const targetX = viewW >= arena.width ? (arena.width - viewW) / 2 : Math.max(0, Math.min(arena.width - viewW, focus.x - viewW / 2))
    const targetY = viewH >= arena.height ? (arena.height - viewH) / 2 : Math.max(0, Math.min(arena.height - viewH, focus.y - viewH / 2))
    if (firstFrame) {
      // A rematch starts in frame even if the previous duel ended in a corner.
      camera.x = targetX
      camera.y = targetY
      follow = followCamera(camera)
      firstFrame = false
    }
    follow(targetX, targetY, dt)

    shake = reducedMotion.matches ? 0 : Math.max(0, shake - dt * 60)
    flash = Math.max(0, flash - dt * 2.5)
    const sx = (Math.random() - 0.5) * shake
    const sy = (Math.random() - 0.5) * shake

    const aimWorld = toWorld(cursor)
    let hovered: View["bugs"][number] | null = null
    let hoveredDistance = 70 ** 2
    for (const bug of view.bugs) {
      const d = (aimWorld.x - bug.position.x) ** 2 + (aimWorld.y - bug.position.y) ** 2
      if (d < hoveredDistance) {
        hovered = bug
        hoveredDistance = d
      }
    }
    // On a phone the aimed bug's name grows into a chip with its priority and trait, instead of the tooltip.
    const chip = touchMode() && !preferences.hideTickets ? hovered : null
    if (world) {
      try {
        world.draw(view, camera, sx, sy, canvas, chip, time)
      } catch (error) {
        fallback(error)
        floor = paintFloor(view.level)
        floorLevel = floorKey(view.level)
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (world) ctx.clearRect(0, 0, width, height)
    else {
      ctx.fillStyle = "#05060a"
      ctx.fillRect(0, 0, width, height)
    }
    ctx.setTransform(dpr * camera.scale, 0, 0, dpr * camera.scale, (-camera.x * camera.scale + sx) * dpr, (-camera.y * camera.scale + sy) * dpr)
    if (!world && floor) ctx.drawImage(floor, 0, 0)

    const mission = view.missions.active

    drawCall(view)

    // AI turrets: a little tripod with a barrel tracking its target, and a ring for the time left.
    for (const turret of view.turrets) {
      const { x, y } = turret.position
      const ending = turret.life < 2.5 && Math.floor(time * 8) % 2 === 0
      ctx.globalAlpha = ending ? 0.5 : 1
      ctx.strokeStyle = "rgba(127,220,255,0.25)"
      ctx.lineWidth = 3
      ctx.beginPath(); ctx.arc(x, y, TURRET.radius + 8, 0, Math.PI * 2); ctx.stroke()
      ctx.strokeStyle = "#7fdcff"
      ctx.beginPath(); ctx.arc(x, y, TURRET.radius + 8, -Math.PI / 2, -Math.PI / 2 + (turret.life / TURRET.seconds) * Math.PI * 2); ctx.stroke()
      ctx.strokeStyle = "#2b2f3a"
      ctx.lineWidth = 4
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 2
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20); ctx.stroke()
      }
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(turret.aim)
      ctx.fillStyle = "#3a4152"
      ctx.fillRect(4, -4, 22, 8)
      ctx.fillStyle = "#7fdcff"
      ctx.shadowColor = "#7fdcff"
      ctx.shadowBlur = 10
      ctx.fillRect(22, -3, 5, 6)
      ctx.restore()
      ctx.fillStyle = "#1b2030"
      ctx.strokeStyle = "#7fdcff"
      ctx.lineWidth = 2
      ctx.shadowColor = "#7fdcff"
      ctx.shadowBlur = 14
      ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      ctx.shadowBlur = 0
      ctx.font = `bold 9px ${MONO}`
      ctx.textAlign = "center"
      ctx.fillStyle = "#7fdcff"
      ctx.fillText("AI", x, y + 3)
      ctx.globalAlpha = 1
    }

    // Breakpoints: the editor's red dot, and the reach that sets it off, breathing.
    for (const trap of view.breakpoints) {
      const { x, y } = trap.position
      ctx.globalAlpha = 0.2 + 0.15 * Math.sin(time * 4)
      ctx.strokeStyle = "#ff4d6d"
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(x, y, BREAKPOINT.trigger, 0, Math.PI * 2); ctx.stroke()
      ctx.globalAlpha = 1
      ctx.save()
      ctx.translate(x, y)
      paintBreakpoint(ctx, view.players.find((p) => p.slot === trap.owner)?.color ?? "#ffffff")
      ctx.restore()
    }

    // Pickups
    for (const pickup of view.pickups) {
      const { x, y } = pickup.position
      const bob = Math.sin(time * 4 + x) * 3
      const fading = pickup.life < 3 && Math.floor(time * 8) % 2 === 0
      if (fading) continue
      ctx.save()
      ctx.translate(x, y + bob)
      if (world) drawGlacierPickup(ctx, pickup.kind)
      else paintPickup(ctx, pickup.kind)
      ctx.restore()
    }

    // Bugs
    for (const bug of view.bugs) {
      const { x, y } = bug.position
      if (world && (x + 160 < camera.x || x - 160 > camera.x + viewW || y + 160 < camera.y || y - 160 > camera.y + viewH)) continue
      if (world) drawGlacierEffects(ctx, bug)
      else {
        const heading = view.player ? Math.atan2(view.player.position.y - y, view.player.position.x - x) : 0
        const appear = Math.min(1, bug.age / 0.4)
        ctx.globalAlpha = appear
        if (bug.type === "epic") {
          // An Epic sits in its nest.
          ctx.save()
          ctx.translate(x, y)
          paintNest(ctx, bug.radius)
          ctx.restore()
        }
        if (bug.resurrectedBy) {
          // A zombie ticket: a sickly green aura and the client's colour around it.
          const glow = ctx.createRadialGradient(x, y, bug.radius * 0.5, x, y, bug.radius * 2)
          glow.addColorStop(0, "rgba(157,255,107,0.35)")
          glow.addColorStop(1, "rgba(157,255,107,0)")
          ctx.fillStyle = glow
          ctx.beginPath(); ctx.arc(x, y, bug.radius * 2, 0, Math.PI * 2); ctx.fill()
          ctx.strokeStyle = clients[bug.resurrectedBy].color
          ctx.lineWidth = 2
          ctx.setLineDash([2, 6])
          ctx.beginPath(); ctx.arc(x, y, bug.radius * 1.45, -time * 3, -time * 3 + Math.PI * 2); ctx.stroke()
          ctx.setLineDash([])
        }
        drawBug(x, y, bug.radius * (0.4 + appear * 0.6), bug.resurrectedBy ? "#9dff6b" : bugKinds[bug.priority].color, heading, bug.age, { flash: bug.hitFlash, trait: bug.trait, reopened: bug.reopened || bug.resurrectedBy !== null, frozen: hasStatus(bug.statuses, "freeze"), poisoned: hasStatus(bug.statuses, "poison"), burning: hasStatus(bug.statuses, "burn"), type: bug.type, fuse: bug.fuse })
        ctx.globalAlpha = 1
      }
      const isTarget = mission?.kind === "killTarget" && mission.target === bug.key
      if (isTarget) {
        ctx.strokeStyle = "#ff2040"
        ctx.lineWidth = 3
        const pulse = bug.radius * 1.6 + Math.sin(time * 8) * 4
        ctx.beginPath(); ctx.arc(x, y, pulse, 0, Math.PI * 2); ctx.stroke()
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + time
          ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * pulse, y + Math.sin(a) * pulse); ctx.lineTo(x + Math.cos(a) * (pulse + 10), y + Math.sin(a) * (pulse + 10)); ctx.stroke()
        }
      }
      if (world && bug !== chip) continue
      const name = bug.resurrectedBy ? `🧟 ${bug.key}` : bug.reopened ? `${bug.key} ↺` : bug.key
      if (bug === chip) {
        const trait = t().traits[bug.trait].split(":")[0]
        label([name, bug.type === "bug" ? "" : t().ticketTypes[bug.type].label, bug.priority, trait].filter(Boolean).join(" · "), x, y - bug.radius - 10, bugKinds[bug.priority].color, 16, bugKinds[bug.priority].color)
      } else {
        label(name, x, y - bug.radius - 10, isTarget ? "#ff6b81" : bug.resurrectedBy ? "#9dff6b" : bug.reopened ? "#ff6b81" : "#e8ecf4")
      }
      if (!world && bug.hp < bug.maxHp) {
        const w = bug.radius * 2
        ctx.fillStyle = "rgba(0,0,0,0.6)"
        ctx.fillRect(x - w / 2, y + bug.radius + 6, w, 4)
        ctx.fillStyle = bugKinds[bug.priority].color
        ctx.fillRect(x - w / 2, y + bug.radius + 6, w * Math.max(0, bug.hp / bug.maxHp), 4)
      }
    }

    for (const boss of view.bosses) drawBoss(boss, arena)

    // Shots
    ctx.lineCap = "round"
    if (!world) for (const shot of view.shots) {
      const { x, y } = shot.position
      const len = Math.hypot(shot.velocity.x, shot.velocity.y) || 1
      const dx = shot.velocity.x / len, dy = shot.velocity.y / len
      const trail = Math.min(16, emergingShot(shot, view.players, dx, dy, 32)?.trail ?? Infinity)
      if (trail <= 0) continue
      const tx = dx * trail
      const ty = dy * trail
      ctx.strokeStyle = shot.homing ? "#ffb347" : view.player && view.player.buffs.hotfix > 0 ? "#ffb070" : "#a8f0ff"
      ctx.shadowColor = ctx.strokeStyle
      ctx.shadowBlur = 10
      ctx.lineWidth = 5
      ctx.beginPath(); ctx.moveTo(x - tx, y - ty); ctx.lineTo(x, y); ctx.stroke()
    }
    ctx.shadowBlur = 0

    // Rockets: where each will go off, then the rocket with its smoke.
    for (const rocket of view.rockets) {
      ctx.save()
      ctx.translate(rocket.target.x, rocket.target.y)
      paintRocketTarget(ctx, ROCKET.blastRadius)
      ctx.restore()
      ctx.save()
      ctx.translate(rocket.position.x, rocket.position.y)
      ctx.rotate(Math.atan2(rocket.velocity.y, rocket.velocity.x))
      paintRocket(ctx)
      ctx.restore()
      puff(rocket.position, rocket.velocity)
    }

    counters.draw(ctx, dt, reducedMotion.matches)
    hostileOverlay(ctx, view.hostile, !!world, camera.scale)

    // Trail stamps belong to a single pilot and are painted exactly once,
    // even in a four-player room. Sample by elapsed time, not refresh rate.
    const stamp = Math.floor(time * 60) !== Math.floor((time - dt) * 60)
    if (stamp && !reducedMotion.matches) for (const actor of view.players) {
      if (actor.hp <= 0 || (actor.dashTime <= 0 && actor.buffs.coffee <= 0)) continue
      const tint = view.players.length > 1 ? actor.color : palettes[view.level.id].jacket
      trails[actor.slot]?.add(actor.position.x, actor.position.y, 0, 0, 0.2, tint, PLAYER.radius * 0.82, Look.Dot, 1)
    }
    for (const trail of trails) trail.step(dt, paintTrail)
    ctx.globalAlpha = 1

    // Teammates first, then whoever this screen follows on top.
    const jacket = palettes[view.level.id].jacket
    const named = view.players.length > 1
    for (const teammate of view.players) {
      if (teammate.slot !== view.player?.slot) drawPlayer(teammate, named, jacket)
    }
    if (view.player) {
      drawPlayer(view.player, named, jacket)
      if (view.player.hp > 0) drawRecovery(ctx, view.player.position, view.player.dashCooldown)
    }

    // Particles
    particles.step(dt, paintParticle)
    ctx.lineCap = "butt"
    // Flame war's fire, added onto the floor so the thick of the cone burns brightest.
    ctx.globalCompositeOperation = "lighter"
    flames.step(dt, paintPuff)
    ctx.globalCompositeOperation = "source-over"
    ctx.globalAlpha = 1
    // Floating texts
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i]!
      f.life -= dt
      if (f.life <= 0) {
        floaters.splice(i, 1)
        continue
      }
      const k = f.life / f.max
      ctx.globalAlpha = Math.min(1, k * 2)
      const y = f.y - (reducedMotion.matches ? 0 : (1 - k) * 40)
      ctx.textAlign = "center"
      ctx.font = `bold ${f.big ? 22 : 13}px ${MONO}`
      ctx.fillStyle = "#000"
      ctx.fillText(f.text, f.x + 1, y + 1)
      ctx.fillStyle = f.color
      ctx.fillText(f.text, f.x, y)
      // On a phone the small popups keep only their headline: the ticket summary covers the arena.
      if (f.sub && (f.big || (!touchMode() && !preferences.hideTickets && view.hostile.length === 0))) {
        ctx.font = `${f.big ? 14 : 11}px ${SANS}`
        ctx.fillStyle = "#d8dee9"
        ctx.fillText(truncate(f.sub, f.big ? 70 : 46), f.x, y + (f.big ? 22 : 15))
      }
    }
    ctx.globalAlpha = 1

    // --- Screen space ---------------------------------------------------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    if (flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${flash * (reducedMotion.matches ? 0.06 : 0.35)})`
      ctx.fillRect(0, 0, width, height)
    }
    if (injury) {
      injury.life -= dt
      if (injury.life <= 0) injury = null
      else if (view.player) {
        const at = toScreen(view.player.position)
        drawImpact(ctx, { x: at.x + sx, y: at.y + sy }, injury.angle, injury.life, reducedMotion.matches)
      }
    }
    if (view.player && view.player.hp <= 0 && view.players.length > 1 && view.run.phase !== "dead") {
      ctx.fillStyle = "rgba(20,22,30,0.45)"
      ctx.fillRect(0, 0, width, height)
      ctx.textAlign = "center"
      ctx.font = `bold 16px ${MONO}`
      ctx.fillStyle = "#ff9440"
      ctx.fillText(t().hud.youAreDown, width / 2, height * 0.68)
    } else if (view.player && view.player.hp <= 2 && view.player.hp < view.player.maxHp && view.run.phase !== "dead") {
      const g = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.3, width / 2, height / 2, Math.max(width, height) * 0.7)
      g.addColorStop(0, "rgba(255,0,40,0)")
      g.addColorStop(1, `rgba(255,0,40,${reducedMotion.matches ? 0.18 : 0.25 + Math.sin(time * 5) * 0.1})`)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, width, height)
    }

    // Intersect the actual bearing with the safe area inside the HUD.
    const pointAt = (world: Vec, color: string, text: string, textColor: string) => {
      const sxT = (world.x - camera.x) * camera.scale
      const syT = (world.y - camera.y) * camera.scale
      if (sxT >= 0 && syT >= 0 && sxT <= width && syT <= height) return
      const cx = width / 2
      const cy = height / 2
      const dx = sxT - cx, dy = syT - cy
      const a = Math.atan2(dy, dx)
      const t = Math.min((cx - 44) / Math.abs(dx), (cy - (dy < 0 ? 96 : 48)) / Math.abs(dy))
      const ex = cx + dx * t
      const ey = cy + dy * t
      ctx.save()
      ctx.translate(ex, ey)
      ctx.rotate(a)
      ctx.fillStyle = color
      ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-10, -12); ctx.lineTo(-10, 12); ctx.closePath(); ctx.fill()
      ctx.restore()
      label(text, ex, ey + 28, textColor, 11)
    }
    const restart = view.bosses[0]?.restartAt
    if (restart) {
      pointAt(restart, "#ff4779", "⟳", "#ffffff")
    } else if (view.bosses.length && !view.bosses.some(({ position, radius }) =>
      position.x + radius >= camera.x && position.y + radius >= camera.y &&
      position.x - radius <= camera.x + viewW && position.y - radius <= camera.y + viewH
    )) {
      const boss = view.bosses[0]!
      pointAt(boss.position, "#ff4779", boss.key, "#ffd6e2")
    }
    if (mission?.kind === "killTarget") {
      const target = view.bugs.find((b) => b.key === mission.target)
      if (target) pointAt(target.position, "#ff2040", target.key, "#ff6b81")
    }
    for (const teammate of view.players) {
      if (teammate.hp <= 0 && teammate.slot !== view.player?.slot && view.run.phase !== "dead") pointAt(teammate.position, "#ff9440", `🔥 ${teammate.name}`, "#ffb070")
    }
    const call = view.calls.active
    if (call?.kind === "meet") pointAt(call.room, clients[call.client].color, t().calls.kinds.meet, "#e8ecf4")
    if (call?.kind === "slack" && view.player) {
      const me = view.player.position
      const nearest = [...call.pings].sort((a, b) => (a.x - me.x) ** 2 + (a.y - me.y) ** 2 - ((b.x - me.x) ** 2 + (b.y - me.y) ** 2))[0]
      if (nearest) pointAt(nearest, "#7fb8ff", t().calls.kinds.slack, "#e8ecf4")
    }

    // Ticket tooltip: read the ticket you are aiming at (desktop; a phone has the chip).
    if (hovered && !chip && !preferences.hideTickets && view.hostile.length === 0) {
      const hx = (hovered.position.x - camera.x) * camera.scale
      const hy = (hovered.position.y - camera.y) * camera.scale
      const boxW = TOOLTIP_WIDTH
      const boxH = tooltipHeight(hovered)
      const bx = Math.min(width - boxW - 10, hx + 30)
      const by = Math.max(110, Math.min(height - boxH - 10, hy - boxH / 2))
      ctx.save()
      ctx.translate(bx, by)
      paintTooltip(ctx, hovered, bugKinds[hovered.priority].color)
      ctx.restore()
    }

    const hudShade = ctx.createLinearGradient(0, 0, 0, 120)
    hudShade.addColorStop(0, "rgba(5,6,10,0.42)")
    hudShade.addColorStop(1, "rgba(5,6,10,0)")
    ctx.fillStyle = hudShade
    ctx.fillRect(0, 0, width, 120)
    drawMinimap(view, width, height, viewW, viewH)
    const centreBottom = drawGlacierHud(ctx, view, width, height, camera)
    const notice = touchMode() && !!banner && banner.life > dt && view.run.phase !== "cleared"
    if (canvas.hasAttribute("data-notice") !== notice) canvas.toggleAttribute("data-notice", notice)

    if (banner) {
      banner.life -= dt
      const k = banner.life / banner.max
      if (banner.life <= 0) banner = null
      else if (view.run.phase !== "cleared") {
        // Leave the playfield clear. Full-width celebrations are for victory only.
        ctx.save()
        ctx.globalAlpha = Math.min(1, k * 5, (1 - k) * 10)
        const y = Math.max(centreBottom + 5, touchMode() ? 44 : 75)
        const title = banner.subtitle && !touchMode() ? banner.title + "  ·  " + banner.subtitle : banner.title
        ctx.font = `800 14px Oxanium, ${SANS}`
        const w = Math.min(width * 0.48, ctx.measureText(title).width + 38)
        ctx.globalAlpha *= panelOpacity(view, camera, (width - w) / 2, y, w, 26)
        ctx.fillStyle = "#05111fe6"
        roundRect(ctx, (width - w) / 2, y, w, 26, 5)
        ctx.fill()
        ctx.fillStyle = banner.color
        ctx.textAlign = "center"
        ctx.fillText(title, width / 2, y + 18, w - 20)
        ctx.restore()
      } else {
        const alpha = Math.min(1, k * 4, (1 - k) * 8)
        ctx.globalAlpha = alpha
        ctx.fillStyle = "rgba(0,0,0,0.65)"
        ctx.fillRect(0, height * 0.32, width, 110)
        ctx.textAlign = "center"
        ctx.font = `800 ${Math.min(42, width / 18)}px Oxanium, ${SANS}`
        ctx.fillStyle = banner.color
        ctx.fillText(banner.title, width / 2, height * 0.32 + 55, width - 48)
        ctx.font = `16px ${MONO}`
        ctx.fillStyle = "#e8ecf4"
        ctx.fillText(truncate(banner.subtitle, 90), width / 2, height * 0.32 + 85, width - 48)
        ctx.globalAlpha = 1
      }
    }

    // Crosshair
    if (view.run.phase !== "dead" && view.run.phase !== "cleared") {
      ctx.strokeStyle = hovered ? bugKinds[hovered.priority].color : "#ffffff"
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(cursor.x, cursor.y, 10, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cursor.x - 16, cursor.y); ctx.lineTo(cursor.x - 5, cursor.y)
      ctx.moveTo(cursor.x + 5, cursor.y); ctx.lineTo(cursor.x + 16, cursor.y)
      ctx.moveTo(cursor.x, cursor.y - 16); ctx.lineTo(cursor.x, cursor.y - 5)
      ctx.moveTo(cursor.x, cursor.y + 5); ctx.lineTo(cursor.x, cursor.y + 16)
      ctx.stroke()
    }
  }

  /** Bottom-centre, where the eye reaches it on a wide screen and between the two thumbs on a phone. */
  const minimapRect = (width: number, height: number, arena: Arena) => {
    const w = Math.round(Math.max(105, Math.min(180, width * 0.14)))
    const h = Math.round((w * arena.height) / arena.width)
    return { x: Math.round(width / 2 - w / 2), y: height - h - 10, w, h }
  }

  /** The whole arena at a glance: bugs, bosses, power-ups, the call to answer, and what the camera sees. */
  const drawMinimap = (view: View, width: number, height: number, viewW: number, viewH: number) => {
    if (!view.player || (view.run.phase !== "waves" && view.run.phase !== "boss")) return
    const arena = arenaOf(view.level)
    const { x, y, w, h } = minimapRect(width, height, arena)
    const opacity = panelOpacity(view, camera, x, y, w, h)
    const k = w / arena.width
    const at = (p: Vec) => ({ x: x + p.x * k, y: y + p.y * k })
    const dot = (p: Vec, r: number, color: string) => {
      const m = at(p)
      ctx.fillStyle = color
      ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, Math.PI * 2); ctx.fill()
    }

    ctx.save()
    ctx.globalAlpha = 0.9 * opacity
    ctx.fillStyle = "rgba(10,12,20,0.78)"
    ctx.strokeStyle = "rgba(255,255,255,0.18)"
    ctx.lineWidth = 1
    roundRect(ctx, x, y, w, h, 6)
    ctx.fill(); ctx.stroke()
    ctx.clip()
    ctx.save()
    ctx.translate(x, y)
    paintMinimapWalls(ctx, arena, k)
    ctx.restore()

    // What is on screen right now.
    ctx.strokeStyle = "rgba(255,255,255,0.35)"
    ctx.strokeRect(x + camera.x * k, y + camera.y * k, viewW * k, viewH * k)

    const call = view.calls.active
    if (call) {
      const blink = call.timeLeft < 4 && Math.floor(time * 6) % 2 === 0
      ctx.globalAlpha = (blink ? 0.4 : 0.9) * opacity
      if (call.kind === "meet") {
        const room = at(call.room)
        ctx.strokeStyle = clients[call.client].color
        ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.arc(room.x, room.y, Math.max(4, call.radius * k), 0, Math.PI * 2); ctx.stroke()
      } else {
        for (const ping of call.pings) dot(ping, 2.5, "#7fb8ff")
      }
      ctx.globalAlpha = 0.9 * opacity
    }

    for (const pickup of view.pickups) {
      const m = at(pickup.position)
      ctx.fillStyle = "#9dffb0"
      ctx.fillRect(m.x - 2, m.y - 2, 4, 4)
    }
    for (const turret of view.turrets) {
      const m = at(turret.position)
      ctx.strokeStyle = "#7fdcff"
      ctx.lineWidth = 1.5
      ctx.strokeRect(m.x - 3, m.y - 3, 6, 6)
    }
    const mission = view.missions.active
    for (const bug of view.bugs) {
      const target = mission?.kind === "killTarget" && mission.target === bug.key
      if (!target && world) {
        ctx.fillStyle = bug.resurrectedBy ? "#9dff6b" : bugKinds[bug.priority].color
        ctx.fillRect(x + bug.position.x * k - 1.5, y + bug.position.y * k - 1.5, 3, 3)
      } else dot(bug.position, target ? 3 : 1.8, target ? "#ff2040" : bug.resurrectedBy ? "#9dff6b" : bugKinds[bug.priority].color)
      if (target && Math.floor(time * 4) % 2 === 0) {
        const m = at(bug.position)
        ctx.strokeStyle = "#ff2040"
        ctx.lineWidth = 1
        ctx.beginPath(); ctx.arc(m.x, m.y, 6, 0, Math.PI * 2); ctx.stroke()
      }
    }
    for (const boss of view.bosses) {
      dot(boss.position, 5, boss.color)
      if (boss.restartAt) {
        const m = at(boss.restartAt)
        ctx.strokeStyle = "#ff4779"
        ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(m.x, m.y, 6, 0, Math.PI * 2); ctx.stroke()
      }
    }

    ctx.globalAlpha = opacity
    for (const teammate of view.players) {
      if (teammate.slot === view.player.slot) continue
      dot(teammate.position, 3, teammate.hp > 0 ? teammate.color : "#ff9440")
    }
    dot(view.player.position, 3.5, "#ffffff")
    dot(view.player.position, 2, view.player.color)
    ctx.restore()
  }

  return { resetEffects, attachWorld, timing, prepare, drawModel, draw, fx, toWorld, toScreen, showBanner, camera, clientColor: (id: keyof typeof clients) => clients[id].color }
}

export type Renderer = ReturnType<typeof makeRenderer>
