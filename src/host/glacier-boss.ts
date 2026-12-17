/**
 * Glacier bosses: the seven fighting patterns besides the dispenser, drawn in
 * the look of `bench/rive/glacier` — faceted frost armour with navy outlines,
 * a glowing core in the boss's own colour and glaring eyes.
 *
 * Everything is designed in a 100-unit space (100 = the collision radius) and
 * scaled by `boss.radius`. The hull of each boss is baked once into a canvas;
 * limbs, cores, eyes and status effects are drawn live from `boss.age`.
 */
import type { BossPattern } from "../content/levels.ts"
import { hasStatus } from "../sim/statuses.ts"
import type { View } from "../sim/simulation.ts"

type ViewBoss = View["bosses"][number]
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type Surface = HTMLCanvasElement | OffscreenCanvas
type Stops = ReadonlyArray<readonly [number, string]>

const TAU = Math.PI * 2
/** How far the baked hull may reach, in design units: a little past the collision radius. */
const EXTENT = 125

const NAVY = "#041327"
const INK = "#130f21"
const WHITE = "#f7ffff"
const HULL: Stops = [[0, "#e4fcff"], [0.15, "#399ebe"], [0.65, "#164571"], [1, "#061530"]]
const ARMOR: Stops = [[0, "#c8f9ff"], [0.48, "#329ec5"], [1, "#123f70"]]
const LIMB: Stops = [[0, "#8df6ff"], [0.5, "#299bce"], [1, "#0a426d"]]
const BEVEL: Stops = [[0, "#edffff"], [0.5, "#7debfa"], [1, "#2792c5"]]
const GLASS: Stops = [[0, "#295376"], [0.33, "#071429"], [1, "#121127"]]
const RIM: Stops = [[0, "#ffffff"], [0.4, "#80e7ff"], [1, "#14678d"]]
const HOUSING: Stops = [[0, "#112034"], [0.64, "#326384"], [1, "#baf4ff"]]

// ---------------------------------------------------------------- colour

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "")
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6)
  const n = Number.parseInt(full, 16)
  return Number.isNaN(n) ? [255, 255, 255] : [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const rgba = (hex: string, a: number): string => {
  const [r, g, b] = rgb(hex)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`
}
const mix = (a: string, b: string, k: number): string => {
  const x = rgb(a)
  const y = rgb(b)
  const c = (i: 0 | 1 | 2) => Math.round(x[i] + (y[i] - x[i]) * k).toString(16).padStart(2, "0")
  return `#${c(0)}${c(1)}${c(2)}`
}

// ---------------------------------------------------------------- drawing helpers

const path = (c: Ctx, pts: ReadonlyArray<number>, close = true) => {
  c.beginPath()
  for (let i = 0; i + 1 < pts.length; i += 2) {
    if (i === 0) c.moveTo(pts[0]!, pts[1]!)
    else c.lineTo(pts[i]!, pts[i + 1]!)
  }
  if (close) c.closePath()
}
const linear = (c: Ctx, x0: number, y0: number, x1: number, y1: number, stops: Stops): CanvasGradient => {
  const g = c.createLinearGradient(x0, y0, x1, y1)
  for (const [at, color] of stops) g.addColorStop(at, color)
  return g
}
const vertical = (c: Ctx, y0: number, y1: number, stops: Stops) => linear(c, 0, y0, 0, y1, stops)
const tinted = (stops: Stops, color: string, k: number): Stops => stops.map(([at, c]) => [at, mix(c, color, k)] as const)

/** A filled facet with the navy outline every glacier part wears. */
const plate = (c: Ctx, pts: ReadonlyArray<number>, fill: string | CanvasGradient, line = 6) => {
  path(c, pts)
  c.fillStyle = fill
  c.fill()
  if (line > 0) {
    c.lineJoin = "round"
    c.lineWidth = line
    c.strokeStyle = NAVY
    c.stroke()
  }
}
/** A flat facet with no outline: bevels and shadows inside a plate. */
const facet = (c: Ctx, pts: ReadonlyArray<number>, fill: string | CanvasGradient, alpha = 1) => {
  c.globalAlpha = alpha
  path(c, pts)
  c.fillStyle = fill
  c.fill()
  c.globalAlpha = 1
}
/** The frosty glint along a lit edge. */
const shine = (c: Ctx, pts: ReadonlyArray<number>, width = 3, alpha = 0.85) => {
  c.globalAlpha = alpha
  path(c, pts, false)
  c.lineCap = "round"
  c.lineJoin = "round"
  c.lineWidth = width
  c.strokeStyle = WHITE
  c.stroke()
  c.globalAlpha = 1
}
const disc = (c: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient, line = 0) => {
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.fillStyle = fill
  c.fill()
  if (line > 0) {
    c.lineWidth = line
    c.strokeStyle = NAVY
    c.stroke()
  }
}
const rivets = (c: Ctx, pts: ReadonlyArray<number>, r = 2.6) => {
  for (let i = 0; i + 1 < pts.length; i += 2) {
    disc(c, pts[i]!, pts[i + 1]!, r + 1.4, NAVY)
    disc(c, pts[i]! - 0.6, pts[i + 1]! - 0.6, r, "#9ff0ff")
  }
}
const slits = (c: Ctx, x: number, y: number, n: number, w: number, tilt: number) => {
  for (let i = 0; i < n; i++) {
    c.save()
    c.translate(x, y + i * 8)
    c.rotate(tilt)
    c.beginPath()
    c.roundRect(-w / 2, -2.5, w, 5, 2.5)
    c.fillStyle = "#104771"
    c.fill()
    c.restore()
  }
}

/** A dark visor with a frost rim, the glass the eyes glare out of. */
const visor = (c: Ctx, x: number, y: number, w: number, h: number, corner = h * 0.45) => {
  c.beginPath()
  c.roundRect(x - w / 2 - 6, y - h / 2 - 7, w + 12, h + 12, corner + 4)
  c.fillStyle = linear(c, 0, y - h / 2 - 7, 0, y + h / 2 + 5, RIM)
  c.fill()
  c.beginPath()
  c.roundRect(x - w / 2, y - h / 2, w, h, corner)
  c.fillStyle = linear(c, 0, y - h / 2, 0, y + h / 2, GLASS)
  c.fill()
  c.lineWidth = 5
  c.strokeStyle = NAVY
  c.stroke()
  // The glare on the glass.
  c.globalAlpha = 0.35
  c.beginPath()
  c.roundRect(x - w / 2 + 6, y - h / 2 + 3, w * 0.45, 3, 1.5)
  c.fillStyle = "#bdf3ff"
  c.fill()
  c.globalAlpha = 1
}
/** A round socket of frost housing for a core. */
const housing = (c: Ctx, x: number, y: number, r: number) => {
  disc(c, x, y, r + 9, linear(c, 0, y - r - 9, 0, y + r + 9, HOUSING), 5)
  disc(c, x, y, r, INK, 0)
}

/** Glowing light: additive, in the boss's colour. */
const glow = (c: Ctx, x: number, y: number, r: number, color: string, alpha: number) => {
  if (alpha <= 0) return
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, rgba(color, alpha))
  g.addColorStop(0.45, rgba(color, alpha * 0.45))
  g.addColorStop(1, rgba(color, 0))
  c.save()
  c.globalCompositeOperation = "lighter"
  c.fillStyle = g
  c.fillRect(x - r, y - r, r * 2, r * 2)
  c.restore()
}
/** The lit inside of a core socket. */
const coreLight = (c: Ctx, x: number, y: number, r: number, color: string, power: number) => {
  const g = c.createRadialGradient(x, y - r * 0.2, 0, x, y, r)
  g.addColorStop(0, mix(color, "#ffffff", 0.55 * power))
  g.addColorStop(0.45, mix(INK, color, 0.25 + 0.6 * power))
  g.addColorStop(1, INK)
  disc(c, x, y, r, g)
  c.beginPath()
  c.arc(x, y, r - 2, 0, TAU)
  c.lineWidth = 4
  c.strokeStyle = mix(INK, color, 0.4 + 0.6 * power)
  c.stroke()
  glow(c, x, y, r * 2.2, color, 0.55 * power)
}

/**
 * One glaring eye: a slanted bar of light under a heavy brow. `tilt` > 0 drops
 * the inner end, so a pair tilted ±0.25 frowns.
 */
const eye = (c: Ctx, x: number, y: number, len: number, tilt: number, color: string, open: number, power: number) => {
  const h = Math.max(2, 13 * open)
  c.save()
  c.translate(x, y)
  c.rotate(tilt)
  glow(c, 0, 0, len * 0.9, color, 0.5 * power)
  c.beginPath()
  c.roundRect(-len / 2 - 2, -h / 2 - 2, len + 4, h + 4, (h + 4) / 2)
  c.fillStyle = mix(INK, color, 0.35 + 0.65 * power)
  c.fill()
  c.beginPath()
  c.roundRect(-len / 2 + 4, -h / 4, len - 8, Math.max(1, h / 2), h / 4)
  c.fillStyle = mix(color, "#ffffff", 0.35 + 0.4 * power)
  c.fill()
  // The brow pressing down on it.
  c.beginPath()
  c.moveTo(-len / 2 - 5, -h / 2 - 9)
  c.lineTo(len / 2 + 5, -h / 2 - 9)
  c.lineTo(len / 2 + 5, -h / 2 + 1)
  c.lineTo(-len / 2 - 5, -h / 2 - 2)
  c.closePath()
  c.fillStyle = "#071429"
  c.fill()
  c.restore()
}
/** Mostly open; now and then a quick blink. */
const blink = (t: number, seed: number) => {
  const p = (((t * 0.37 + seed) % 3.3) + 3.3) % 3.3
  return p < 0.14 ? 0.15 + Math.abs(p - 0.07) * 10 : 1
}
const pair = (c: Ctx, y: number, gap: number, len: number, color: string, t: number, power: number, tilt = 0.25) => {
  const open = blink(t, 0.4)
  eye(c, -gap, y, len, tilt, color, open, power)
  eye(c, gap, y, len, -tilt, color, open, power)
}

// ---------------------------------------------------------------- baked hulls

interface Baked {
  readonly canvas: Surface
  /** Pixels per design unit. */
  readonly scale: number
  tints: Map<string, Surface>
}
const surface = (w: number, h: number): Surface => {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h)
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  return canvas
}
const context = (s: Surface): Ctx => s.getContext("2d") as Ctx
const cache = new Map<string, Baked>()
const CACHE_LIMIT = 48

const bake = (key: string, radius: number, draw: (c: Ctx) => void): Baked => {
  const hit = cache.get(key)
  if (hit) return hit
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1
  // A pixel per world unit times the screen's density, with headroom for zoom.
  const scale = Math.min(4, Math.max(1.5, dpr * 1.5)) * radius / 100
  const size = Math.ceil(EXTENT * 2 * scale)
  const canvas = surface(size, size)
  const c = context(canvas)
  c.translate(size / 2, size / 2)
  c.scale(scale, scale)
  draw(c)
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  const baked: Baked = { canvas, scale, tints: new Map() }
  cache.set(key, baked)
  return baked
}
/** The hull's silhouette filled with one colour: hit flashes and status glazes. */
const tint = (baked: Baked, color: string): Surface => {
  const hit = baked.tints.get(color)
  if (hit) return hit
  const { width, height } = baked.canvas
  const canvas = surface(width, height)
  const c = context(canvas)
  c.drawImage(baked.canvas, 0, 0)
  c.globalCompositeOperation = "source-in"
  c.fillStyle = color
  c.fillRect(0, 0, width, height)
  baked.tints.set(color, canvas)
  return canvas
}
/** Draws a baked surface in design units, centred on the origin. */
const stamp = (c: Ctx, s: Surface) => c.drawImage(s, -EXTENT, -EXTENT, EXTENT * 2, EXTENT * 2)
/** Draws one horizontal band of a baked hull (design units), shifted by `dx`. */
const band = (c: Ctx, baked: Baked, y0: number, y1: number, dx: number) => {
  const px = baked.canvas.width / (EXTENT * 2)
  const sy = Math.max(0, (y0 + EXTENT) * px)
  const sh = Math.min(baked.canvas.height - sy, (y1 - y0) * px)
  if (sh <= 0) return
  c.drawImage(baked.canvas, 0, sy, baked.canvas.width, sh, -EXTENT + dx, y0, EXTENT * 2, sh / px)
}

// ---------------------------------------------------------------- the bosses

interface Frame {
  readonly boss: ViewBoss
  /** Animation clock: the boss's age, held still while it is frozen. */
  readonly t: number
  readonly color: string
  /** 1 when the boss is fighting; lower while it boots behind its shield. */
  readonly power: number
}
interface Design {
  /** What sets the baked hull apart besides colour and size. */
  readonly variant?: (boss: ViewBoss) => string
  /** Drawn once into the cache. */
  readonly hull: (c: Ctx, boss: ViewBoss) => void
  /** Live parts behind the hull. */
  readonly back?: (c: Ctx, f: Frame) => void
  /** Draws the baked hull; default: the whole of it at once. */
  readonly body?: (c: Ctx, f: Frame, baked: Baked) => void
  /** Live parts over the hull. */
  readonly front?: (c: Ctx, f: Frame) => void
}

// ---- Crash: a cracked brute with hammer fists, glitching as it restarts.

const CRACK = [-6, -26, 6, -8, -4, 6, 9, 26, -2, 40, 6, 58, 0, 76]
const crashFist = (c: Ctx, side: 1 | -1, f: Frame) => {
  // The fists pound in turn, a slam every couple of seconds.
  const beat = f.t * 2.4 + (side > 0 ? 0 : Math.PI)
  const slam = Math.max(0, Math.sin(beat)) ** 6
  const sx = side * 60
  const sy = -12
  const fx = side * (90 - slam * 6)
  const fy = 22 + slam * 16 + Math.sin(f.t * 1.7 + side) * 3
  c.save()
  c.lineCap = "round"
  c.lineWidth = 22
  c.strokeStyle = NAVY
  path(c, [sx, sy, side * 82, fy - 22, fx, fy], false)
  c.stroke()
  c.lineWidth = 12
  c.strokeStyle = linear(c, sx, sy, fx, fy, LIMB)
  c.stroke()
  c.translate(fx, fy)
  c.rotate(side * (0.25 - slam * 0.3))
  c.scale(1.2, 1.2)
  plate(c, [-17, -16, 17, -18, 22, 4, 15, 20, -15, 20, -21, 2], linear(c, 0, -18, 0, 20, ARMOR), 6)
  facet(c, [-14, -13, 14, -15, 17, -4, -17, -2], linear(c, 0, -15, 0, -2, BEVEL))
  // Knuckles.
  for (const k of [-10, 0, 10]) disc(c, k, 13, 3.5, "#9ff0ff", 2)
  c.restore()
}
const crash: Design = {
  hull: (c) => {
    // Pauldrons.
    for (const s of [-1, 1] as const) {
      plate(c, [s * 44, -62, s * 86, -48, s * 80, -8, s * 56, -4], linear(c, s * 80, -60, s * 60, -4, ARMOR), 7)
      facet(c, [s * 48, -59, s * 82, -47, s * 80, -36, s * 50, -44], linear(c, 0, -60, 0, -36, BEVEL))
      shine(c, [s * 50, -58, s * 80, -46])
    }
    // The hull: a squat hexagon.
    const hull = [-68, -52, -38, -82, 38, -82, 68, -52, 76, 30, 44, 80, -44, 80, -76, 30]
    plate(c, hull, vertical(c, -82, 80, HULL), 9)
    facet(c, [-38, -78, 38, -78, 60, -52, -60, -52], linear(c, 0, -80, 0, -52, BEVEL))
    facet(c, [40, -48, 70, -48, 72, 28, 42, 74], "#061530", 0.35)
    facet(c, [-64, -48, -40, -48, -36, 70, -70, 28], "#bff6ff", 0.18)
    shine(c, [-36, -78, 36, -78])
    shine(c, [-70, -46, -72, 22], 2.5, 0.5)
    // Chest plate.
    plate(c, [-44, -16, 44, -16, 40, 56, 0, 70, -40, 56], linear(c, 0, -16, 0, 70, ARMOR), 6)
    facet(c, [-40, -12, 0, -12, 0, 66, -36, 53], "#ffffff", 0.12)
    // The crack it never patched.
    path(c, CRACK, false)
    c.lineWidth = 9
    c.strokeStyle = NAVY
    c.lineJoin = "miter"
    c.stroke()
    c.lineWidth = 4
    c.strokeStyle = INK
    c.stroke()
    slits(c, -58, 36, 3, 14, 0.4)
    slits(c, 58, 36, 3, 14, -0.4)
    rivets(c, [-30, -4, 30, -4, -28, 46, 28, 46])
    visor(c, 0, -48, 104, 32, 12)
    // Antenna stub, bent.
    plate(c, [-3, -82, 4, -82, 12, -98, 6, -101], "#43b7dc", 4)
  },
  back: (c, f) => {
    crashFist(c, -1, f)
    crashFist(c, 1, f)
  },
  body: (c, f, baked) => {
    stamp(c, baked.canvas)
    // A glitch: a slice of the hull jumps sideways for a frame or two.
    const g = Math.sin(f.t * 23) + Math.sin(f.t * 7.3)
    if (g > 1.55) {
      const y = -70 + ((Math.floor(f.t * 9) * 37) % 130)
      band(c, baked, y, y + 14, (g - 1.55) * 40 * (Math.sin(f.t * 50) > 0 ? 1 : -1))
      c.save()
      c.globalCompositeOperation = "lighter"
      c.fillStyle = rgba("#ff00ff", 0.35)
      c.fillRect(-80, y + 2, 160, 3)
      c.fillStyle = rgba(f.color, 0.35)
      c.fillRect(-80, y + 9, 160, 2)
      c.restore()
    }
  },
  front: (c, f) => {
    const flicker = 0.75 + 0.25 * Math.sin(f.t * 17) * Math.sin(f.t * 5)
    c.save()
    c.globalCompositeOperation = "lighter"
    path(c, CRACK, false)
    c.lineJoin = "miter"
    c.lineWidth = 6
    c.strokeStyle = rgba(f.color, 0.35 * flicker * f.power)
    c.stroke()
    c.lineWidth = 2
    c.strokeStyle = rgba(mix(f.color, "#ffffff", 0.6), 0.9 * flicker * f.power)
    c.stroke()
    c.restore()
    // The bolt core.
    const y = 22
    glow(c, 0, y, 46, f.color, 0.5 * flicker * f.power)
    plate(c, [4, y - 22, -12, y + 3, -1, y + 3, -6, y + 22, 13, y - 4, 2, y - 4, 8, y - 22], mix(f.color, "#ffffff", 0.35 * f.power), 3)
    // One eye steady, the other stutters.
    const open = blink(f.t, 1.1)
    eye(c, -24, -48, 30, 0.28, f.color, open, f.power)
    const stutter = Math.sin(f.t * 31) > 0.6 ? 0.25 : open
    eye(c, 24, -48, 30, -0.28, f.color, stutter, f.power * (stutter < 0.5 ? 0.5 : 1))
    // The visor's own crack.
    shine(c, [16, -62, 22, -52, 18, -44, 26, -36], 1.5, 0.6)
  }
}

// ---- Two-factor: a padlock with key arms; in phase two the shackle snaps open.

const twoFactorKey = (c: Ctx, side: 1 | -1, f: Frame) => {
  const turn = Math.cos(f.t * (f.boss.phase === 2 ? 6 : 3.5) + (side > 0 ? 0 : 1.3))
  c.save()
  c.translate(side * 74, 30)
  c.scale(side * 1.15, 1.15 * Math.max(0.4, Math.abs(turn)))
  // Blade, teeth and bow.
  plate(c, [0, -5, 26, -5, 26, 5, 0, 5], linear(c, 0, -5, 0, 5, LIMB), 4)
  plate(c, [14, 5, 18, 5, 18, 11, 14, 11], "#43b7dc", 3)
  plate(c, [20, 5, 24, 5, 24, 14, 20, 14], "#43b7dc", 3)
  c.beginPath()
  c.arc(36, 0, 12, 0, TAU)
  c.arc(36, 0, 5, 0, TAU, true)
  c.fillStyle = turn > 0 ? linear(c, 0, -12, 0, 12, ARMOR) : "#164571"
  c.fill("evenodd")
  c.lineWidth = 4
  c.strokeStyle = NAVY
  c.stroke()
  c.restore()
}
const twoFactor: Design = {
  variant: (boss) => `${boss.phase}`,
  hull: (c, boss) => {
    const angry = boss.phase === 2
    // The lock body.
    c.beginPath()
    c.roundRect(-74, -34, 148, 122, 26)
    c.fillStyle = vertical(c, -34, 88, HULL)
    c.fill()
    c.lineWidth = 9
    c.strokeStyle = NAVY
    c.stroke()
    // Bevelled top band and chamfers.
    c.save()
    c.beginPath()
    c.roundRect(-74, -34, 148, 122, 26)
    c.clip()
    facet(c, [-80, -40, 80, -40, 80, -14, -80, -14], vertical(c, -40, -14, BEVEL))
    facet(c, [50, -14, 80, -14, 80, 92, 54, 92], "#061530", 0.35)
    facet(c, [-80, -14, -56, -14, -60, 92, -80, 92], "#bff6ff", 0.15)
    c.restore()
    shine(c, [-56, -30, 56, -30])
    // Face plate.
    plate(c, [-52, 2, 52, 2, 46, 72, -46, 72], linear(c, 0, 2, 0, 72, ARMOR), 6)
    facet(c, [-50, 5, 0, 5, 0, 69, -44, 69], "#ffffff", 0.12)
    visor(c, 0, -2, 96, 26, 10)
    // The keyhole socket for the core.
    c.beginPath()
    c.arc(0, 40, 16, 0, TAU)
    c.moveTo(-8, 48)
    c.lineTo(-12, 72)
    c.lineTo(12, 72)
    c.lineTo(8, 48)
    c.fillStyle = INK
    c.fill()
    c.lineWidth = 5
    c.strokeStyle = NAVY
    c.stroke()
    // OTP display.
    c.beginPath()
    c.roundRect(-40, 16, 80, 11, 4)
    c.fillStyle = "#071429"
    c.fill()
    rivets(c, [-62, -20, 62, -20, -62, 76, 62, 76])
    if (angry) {
      // The first factor broke something.
      shine(c, [-70, 26, -54, 34, -60, 46, -46, 56], 2, 0.5)
      path(c, [-70, 26, -54, 34, -60, 46, -46, 56], false)
      c.lineWidth = 2
      c.strokeStyle = NAVY
      c.stroke()
    }
  },
  back: (c, f) => {
    // The shackle: shut in phase one, snapped open and straining in phase two.
    const open = f.boss.phase === 2
    c.save()
    if (open) {
      // Pulled up out of the body and swung open on its left leg.
      c.translate(-42, -34)
      c.rotate(-0.32 + Math.sin(f.t * 9) * 0.03)
      c.translate(42, 34 - 12)
    }
    const arch = () => {
      c.beginPath()
      c.moveTo(-42, -20)
      c.lineTo(-42, -62)
      c.arc(0, -62, 42, Math.PI, 0)
      c.lineTo(42, open ? -38 : -20)
    }
    c.lineCap = "butt"
    arch()
    c.lineWidth = 28
    c.strokeStyle = NAVY
    c.stroke()
    arch()
    c.lineWidth = 18
    c.strokeStyle = linear(c, -50, -104, 40, -20, ARMOR)
    c.stroke()
    c.beginPath()
    c.arc(0, -62, 42, Math.PI * 1.1, Math.PI * 1.55)
    c.lineWidth = 4
    c.strokeStyle = rgba(WHITE, 0.8)
    c.stroke()
    c.restore()
    twoFactorKey(c, -1, f)
    twoFactorKey(c, 1, f)
  },
  front: (c, f) => {
    const angry = f.boss.phase === 2
    const eyeColor = angry ? mix(f.color, "#ff4d6d", 0.55) : f.color
    pair(c, -2, 22, 28, eyeColor, f.t, f.power, angry ? 0.36 : 0.22)
    // The keyhole lights up like the core it is.
    const pulse = 0.7 + 0.3 * Math.sin(f.t * (angry ? 7 : 3))
    glow(c, 0, 50, 40, f.color, 0.6 * pulse * f.power)
    c.beginPath()
    c.arc(0, 40, 9, 0, TAU)
    c.moveTo(-4, 44)
    c.lineTo(-7, 64)
    c.lineTo(7, 64)
    c.lineTo(4, 44)
    c.fillStyle = mix(f.color, "#ffffff", 0.45 * pulse * f.power)
    c.fill()
    // ****** typed one digit at a time.
    const typed = Math.floor(f.t * (angry ? 9 : 4)) % 8
    for (let i = 0; i < 6; i++) {
      const lit = i < typed
      c.beginPath()
      c.roundRect(-35 + i * 12, 18.5, 8, 6, 2)
      c.fillStyle = lit ? mix(eyeColor, "#ffffff", 0.4) : "#173a5c"
      c.fill()
    }
  }
}

// ---- Undefined: a hull missing pieces, eyes glaring out of the void inside.

const UNDEF_PANELS = 8
const MISSING = new Set([1, 5])
const panel = (i: number, inner: number, outer: number, gap = 0.04): number[] => {
  const a0 = (i / UNDEF_PANELS) * TAU - Math.PI / 2 - Math.PI / UNDEF_PANELS + gap
  const a1 = ((i + 1) / UNDEF_PANELS) * TAU - Math.PI / 2 - Math.PI / UNDEF_PANELS - gap
  return [Math.cos(a0) * inner, Math.sin(a0) * inner, Math.cos(a0) * outer, Math.sin(a0) * outer, Math.cos(a1) * outer, Math.sin(a1) * outer, Math.cos(a1) * inner, Math.sin(a1) * inner]
}
/** How lit a panel is, facing a light from the top left. */
const lit = (i: number) => {
  const a = ((i + 0.5) / UNDEF_PANELS) * TAU - Math.PI / 2 - Math.PI / UNDEF_PANELS
  return Math.max(0, Math.cos(a) * -0.55 + Math.sin(a) * -0.83)
}
const undefinedPanel = (c: Ctx, i: number) => {
  const l = lit(i)
  const pts = panel(i, 46, 90)
  const outer = panel(i, 78, 90, 0.06)
  plate(c, pts, mix("#123f70", "#7debfa", 0.25 + l * 0.7), 7)
  facet(c, outer, mix("#329ec5", "#edffff", l * 0.8))
  facet(c, panel(i, 46, 54, 0.06), "#061530", 0.5)
}
const undefinedDesign: Design = {
  hull: (c) => {
    // The void it is built around.
    const g = c.createRadialGradient(0, 0, 10, 0, 0, 52)
    g.addColorStop(0, "#1c1036")
    g.addColorStop(0.8, "#06061a")
    g.addColorStop(1, "#020210")
    disc(c, 0, 0, 52, g, 6)
    for (let i = 0; i < UNDEF_PANELS; i++) {
      if (MISSING.has(i)) {
        // Where a panel never got a value: just its wireframe.
        c.setLineDash([5, 6])
        path(c, panel(i, 50, 88))
        c.lineWidth = 2
        c.strokeStyle = rgba("#7debfa", 0.55)
        c.stroke()
        c.setLineDash([])
      } else undefinedPanel(c, i)
    }
    // Studs on the panels it does have.
    for (let i = 0; i < UNDEF_PANELS; i++) {
      if (MISSING.has(i)) continue
      const a = ((i + 0.5) / UNDEF_PANELS) * TAU - Math.PI / 2 - Math.PI / UNDEF_PANELS
      rivets(c, [Math.cos(a) * 66, Math.sin(a) * 66], 3)
    }
    shine(c, [-76, -36, -60, -62, -36, -78], 3, 0.7)
  },
  back: (c, f) => {
    // The panels it lost, drifting round it, never quite coming back.
    for (const i of MISSING) {
      const a = ((i + 0.5) / UNDEF_PANELS) * TAU - Math.PI / 2 - Math.PI / UNDEF_PANELS
      const out = 12 + Math.sin(f.t * 1.3 + i) * 6
      c.save()
      c.globalAlpha = 0.55 + 0.35 * Math.sin(f.t * 2.1 + i * 2)
      c.translate(Math.cos(a) * out, Math.sin(a) * out)
      c.rotate(Math.sin(f.t * 0.9 + i) * 0.18)
      undefinedPanel(c, i)
      c.restore()
    }
  },
  front: (c, f) => {
    // The void's own light, and a question mark deep inside it.
    const pulse = 0.6 + 0.4 * Math.sin(f.t * 2.2)
    glow(c, 0, 12, 50, f.color, 0.35 * pulse * f.power)
    c.save()
    c.font = `900 34px ui-monospace, Menlo, monospace`
    c.textAlign = "center"
    c.textBaseline = "middle"
    c.globalAlpha = 0.5 + 0.45 * pulse
    c.fillStyle = mix(f.color, "#ffffff", 0.3)
    c.fillText("?", Math.sin(f.t * 1.7) * 3, 22)
    c.restore()
    // One eye is there; the other is only sometimes defined.
    const open = blink(f.t, 2.3)
    eye(c, -18, -14, 24, 0.3, f.color, open, f.power)
    const defined = Math.sin(f.t * 2.7) + Math.sin(f.t * 6.1) > -0.4
    if (defined) eye(c, 18, -14, 24, -0.3, f.color, open, f.power * 0.9)
    else {
      c.save()
      c.translate(18, -14)
      c.rotate(-0.3)
      c.setLineDash([3, 3])
      c.beginPath()
      c.roundRect(-13, -7, 26, 14, 7)
      c.lineWidth = 2
      c.strokeStyle = rgba(f.color, 0.8)
      c.stroke()
      c.restore()
    }
  }
}

// ---- Merge conflict: two halves zipped badly together; split, each half alone.

const HALF = [-3, -80, -44, -74, -76, -40, -88, 6, -74, 52, -40, 82, -3, 88]
const TORN = [6, 80, -6, 64, 7, 46, -4, 30, 8, 12, -5, -6, 7, -24, -6, -44, 6, -64, -3, -80]
const conflictHalf = (c: Ctx, side: "ours" | "theirs", torn: boolean, color: string) => {
  c.save()
  if (side === "theirs") c.scale(-1, 1)
  const warm = side === "theirs" ? 0.3 : 0
  const pts = torn ? [...HALF, ...TORN] : [...HALF, -3, 88]
  plate(c, pts, linear(c, -40, -80, -20, 88, tinted(HULL, color, warm)), 9)
  facet(c, [-6, -76, -42, -70, -70, -40, -54, -36, -6, -48], linear(c, 0, -76, 0, -36, tinted(BEVEL, color, warm)))
  facet(c, [-84, 8, -70, 50, -40, 78, -42, 40, -66, 6], "#061530", 0.3)
  shine(c, [-40, -70, -70, -40, -82, 2], 3, 0.7)
  // A side plate with its branch node.
  plate(c, [-70, -12, -46, -16, -40, 40, -62, 44], linear(c, 0, -16, 0, 44, tinted(ARMOR, color, warm)), 5)
  rivets(c, [-56, -2, -52, 34])
  slits(c, -30, 50, 3, 16, side === "ours" ? 0.35 : 0.35)
  visor(c, -32, -30, 40, 24, 9)
  housing(c, -18, 18, 13)
  c.restore()
}
/** The branch prongs: a line with commit nodes, forking off the top. */
const branch = (c: Ctx, side: 1 | -1, f: Frame, nodeColor: string) => {
  const sway = Math.sin(f.t * 1.8 + side) * 0.06
  c.save()
  c.translate(side * 34, -70)
  c.rotate(side * (0.5 + sway))
  c.lineCap = "round"
  path(c, [0, 0, 0, -36], false)
  c.lineWidth = 12
  c.strokeStyle = NAVY
  c.stroke()
  c.lineWidth = 6
  c.strokeStyle = "#43b7dc"
  c.stroke()
  disc(c, 0, -20, 6, linear(c, 0, -26, 0, -14, ARMOR), 3)
  disc(c, 0, -40, 8, mix(nodeColor, "#ffffff", 0.25 * f.power), 4)
  glow(c, 0, -40, 18, nodeColor, 0.6 * f.power)
  c.restore()
}
const mergeConflict: Design = {
  variant: (boss) => boss.side ?? "whole",
  hull: (c, boss) => {
    if (boss.side === "ours") {
      c.translate(40, 0)
      conflictHalf(c, "ours", true, boss.color)
    } else if (boss.side === "theirs") {
      c.translate(-40, 0)
      conflictHalf(c, "theirs", true, boss.color)
    } else {
      conflictHalf(c, "ours", false, boss.color)
      conflictHalf(c, "theirs", false, boss.color)
    }
  },
  back: (c, f) => {
    const side = f.boss.side
    if (side === "ours") {
      c.save(); c.translate(40, 0); branch(c, -1, f, "#7ee787"); c.restore()
    } else if (side === "theirs") {
      c.save(); c.translate(-40, 0); branch(c, 1, f, "#ff7b72"); c.restore()
    } else {
      branch(c, -1, f, "#7ee787")
      branch(c, 1, f, "#ff7b72")
    }
  },
  body: (c, f, baked) => {
    if (f.boss.side) {
      stamp(c, baked.canvas)
      return
    }
    // Whole, the halves tug apart and snap back.
    const tug = Math.max(0, Math.sin(f.t * 2.2)) ** 3 * 4
    c.save()
    c.beginPath()
    c.rect(-EXTENT, -EXTENT, EXTENT, EXTENT * 2)
    c.clip()
    c.translate(-tug, 0)
    stamp(c, baked.canvas)
    c.restore()
    c.save()
    c.beginPath()
    c.rect(0, -EXTENT, EXTENT, EXTENT * 2)
    c.clip()
    c.translate(tug, 0)
    stamp(c, baked.canvas)
    c.restore()
    // The seam between them: ======= in light, and sparks.
    c.save()
    c.globalCompositeOperation = "lighter"
    for (let y = -74; y < 86; y += 10) {
      const on = Math.sin(f.t * 8 - y * 0.15) > 0
      c.fillStyle = rgba(f.color, (on ? 0.85 : 0.3) * f.power)
      c.fillRect(-tug - 2, y, 4 + tug * 2, 5)
    }
    c.restore()
  },
  front: (c, f) => {
    const sides: ReadonlyArray<{ dx: number; s: 1 | -1; color: string }> =
      f.boss.side === "ours" ? [{ dx: 40, s: -1, color: "#7ee787" }]
      : f.boss.side === "theirs" ? [{ dx: -40, s: 1, color: "#ff7b72" }]
      : [{ dx: 0, s: -1, color: "#7ee787" }, { dx: 0, s: 1, color: "#ff7b72" }]
    const tug = f.boss.side ? 0 : Math.max(0, Math.sin(f.t * 2.2)) ** 3 * 4
    for (const { dx, s, color } of sides) {
      const x = dx + s * tug
      // Each half glares across at the other.
      eye(c, x + s * 32, -30, 26, s * -0.32, f.color, blink(f.t, s), f.power)
      coreLight(c, x + s * 18, 18, 11, color, f.power * (0.75 + 0.25 * Math.sin(f.t * 4 + s)))
    }
  }
}

// ---- Race condition: a streamlined racer on twin thrusters, a stopwatch for a core.

const RACER = [0, -100, 36, -54, 58, 8, 50, 60, 22, 82, -22, 82, -50, 60, -58, 8, -36, -54]
const raceCondition: Design = {
  variant: (boss) => boss.thread ?? "one",
  hull: (c, boss) => {
    if (boss.thread === "worker") c.scale(-1, 1)
    // Swept fins.
    for (const s of [-1, 1] as const) {
      plate(c, [s * 46, -6, s * 100, 52, s * 96, 70, s * 50, 50], linear(c, s * 50, 0, s * 96, 70, LIMB), 6)
      shine(c, [s * 50, -2, s * 96, 54], 2.5, 0.6)
    }
    // Thruster nozzles.
    for (const s of [-1, 1] as const) {
      plate(c, [s * 12, 76, s * 34, 76, s * 32, 96, s * 14, 96], linear(c, 0, 76, 0, 96, ARMOR), 5)
      facet(c, [s * 16, 92, s * 30, 92, s * 29, 95, s * 17, 95], INK)
    }
    // The hull, lit on one flank, shadowed on the other.
    plate(c, RACER, vertical(c, -100, 82, HULL), 9)
    facet(c, [0, -96, -34, -52, -55, 8, -48, 58, -22, 78, 0, 78], linear(c, -40, -60, 0, 60, ARMOR), 0.9)
    facet(c, [0, -96, 34, -52, 55, 8, 48, 58, 22, 78, 0, 78], "#061530", 0.4)
    shine(c, [0, -94, -32, -52, -52, 6], 3, 0.85)
    // Racing stripes: one for the main thread, two for the worker.
    const stripes = boss.thread === "worker" ? [-8, 8] : boss.thread === "main" ? [0] : [-5, 5]
    for (const x of stripes) facet(c, [x - 3, -88, x + 3, -88, x + 4, 76, x - 4, 76], boss.color, 0.75)
    // Intakes.
    slits(c, -36, 34, 3, 12, 0.6)
    slits(c, 36, 34, 3, 12, -0.6)
    visor(c, 0, -38, 70, 22, 10)
    // The stopwatch.
    housing(c, 0, 24, 21)
    plate(c, [-5, -6, 5, -6, 5, -2, -5, -2], "#43b7dc", 3)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU
      path(c, [Math.cos(a) * 16, 24 + Math.sin(a) * 16, Math.cos(a) * 20, 24 + Math.sin(a) * 20], false)
      c.lineWidth = i % 3 === 0 ? 2.5 : 1.2
      c.strokeStyle = "#7debfa"
      c.stroke()
    }
  },
  back: (c, f) => {
    // Exhaust: two flames, out of step with each other — that is the race.
    for (const s of [-1, 1] as const) {
      const flick = 0.75 + 0.25 * Math.sin(f.t * (s > 0 ? 37 : 29) + s)
      const len = 18 * flick * (0.4 + 0.6 * f.power)
      const x = s * 23
      glow(c, x, 100, 22, f.color, 0.55 * flick)
      path(c, [x - 8, 94, x, 96 + len, x + 8, 94])
      c.fillStyle = rgba(f.color, 0.8)
      c.fill()
      path(c, [x - 4, 94, x, 94 + len * 0.6, x + 4, 94])
      c.fillStyle = "#ffffff"
      c.fill()
    }
    // Speed lines.
    c.save()
    c.globalCompositeOperation = "lighter"
    c.lineCap = "round"
    for (let i = 0; i < 4; i++) {
      const p = (f.t * 2.4 + i * 0.29) % 1
      const x = (i % 2 ? 1 : -1) * (62 + i * 8)
      c.beginPath()
      c.moveTo(x, -40 + p * 120)
      c.lineTo(x, -40 + p * 120 + 18)
      c.lineWidth = 2
      c.strokeStyle = rgba(f.color, 0.5 * (1 - p))
      c.stroke()
    }
    c.restore()
  },
  front: (c, f) => {
    const dir = f.boss.thread === "worker" ? -1 : 1
    pair(c, -38, 15, 22, f.color, f.t, f.power, 0.32)
    coreLight(c, 0, 24, 14, f.color, f.power * 0.85)
    // The hand, racing.
    const a = f.t * 6 * dir - Math.PI / 2
    c.lineCap = "round"
    path(c, [0, 24, Math.cos(a) * 15, 24 + Math.sin(a) * 15], false)
    c.lineWidth = 3
    c.strokeStyle = "#ffffff"
    c.stroke()
    disc(c, 0, 24, 3, "#ffffff")
  }
}

// ---- Infinite loop: a ring hull round an ∞ that never stops being traced.

const RING_SEGMENTS = 12
const lemniscate = (s: number, w = 30): [number, number] => {
  const d = 1 + Math.sin(s) ** 2
  return [(w * Math.cos(s)) / d, (w * Math.sin(s) * Math.cos(s)) / d]
}
const infiniteLoop: Design = {
  hull: (c) => {
    // The hole the loop runs in.
    const g = c.createRadialGradient(0, 4, 6, 0, 4, 48)
    g.addColorStop(0, "#0d1c2c")
    g.addColorStop(1, "#030914")
    disc(c, 0, 4, 48, g)
    // The ring, in facets.
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const a0 = (i / RING_SEGMENTS) * TAU
      const a1 = ((i + 1) / RING_SEGMENTS) * TAU
      const mid = (a0 + a1) / 2
      const l = Math.max(0, Math.cos(mid) * -0.55 + Math.sin(mid) * -0.83)
      const pts = [Math.cos(a0) * 46, 4 + Math.sin(a0) * 46, Math.cos(a0) * 90, 4 + Math.sin(a0) * 90, Math.cos(a1) * 90, 4 + Math.sin(a1) * 90, Math.cos(a1) * 46, 4 + Math.sin(a1) * 46]
      plate(c, pts, mix("#123f70", "#8df6ff", 0.15 + l * 0.75), 4)
      facet(c, [Math.cos(a0) * 80, 4 + Math.sin(a0) * 80, Math.cos(a0) * 90, 4 + Math.sin(a0) * 90, Math.cos(a1) * 90, 4 + Math.sin(a1) * 90, Math.cos(a1) * 80, 4 + Math.sin(a1) * 80], mix("#2792c5", "#f7ffff", l), 0.9)
    }
    c.beginPath()
    c.arc(0, 4, 90, 0, TAU)
    c.lineWidth = 8
    c.strokeStyle = NAVY
    c.stroke()
    c.beginPath()
    c.arc(0, 4, 46, 0, TAU)
    c.lineWidth = 6
    c.stroke()
    c.beginPath()
    c.arc(0, 4, 86, Math.PI * 1.05, Math.PI * 1.45)
    c.lineWidth = 3
    c.strokeStyle = rgba(WHITE, 0.8)
    c.stroke()
    // The ∞ etched into the dark.
    path(c, Array.from({ length: 65 }, (_, i) => lemniscate((i / 64) * TAU)).flatMap(([x, y]) => [x, y + 18]), true)
    c.lineWidth = 7
    c.strokeStyle = "#0b2a3a"
    c.stroke()
    visor(c, 0, -64, 76, 24, 10)
    rivets(c, [-68, 46, 68, 46, 0, 88])
  },
  back: (c, f) => {
    // Turbine blades turning round the rim.
    for (let i = 0; i < 3; i++) {
      const a = f.t * 0.9 + (i / 3) * TAU
      c.save()
      c.translate(0, 4)
      c.rotate(a)
      plate(c, [84, -12, 112, -4, 116, 6, 84, 14], linear(c, 84, -12, 112, 10, LIMB), 5)
      shine(c, [88, -9, 110, -3], 2, 0.6)
      c.restore()
    }
  },
  front: (c, f) => {
    // A light that runs the ∞ forever, with its trail.
    c.save()
    c.globalCompositeOperation = "lighter"
    c.lineCap = "round"
    const head = f.t * 2.6
    for (let k = 0; k < 14; k++) {
      const [x0, y0] = lemniscate(head - k * 0.12)
      const [x1, y1] = lemniscate(head - (k + 1) * 0.12)
      c.beginPath()
      c.moveTo(x0, y0 + 18)
      c.lineTo(x1, y1 + 18)
      c.lineWidth = 5 - k * 0.25
      c.strokeStyle = rgba(f.color, (1 - k / 14) * 0.85 * f.power)
      c.stroke()
    }
    c.restore()
    const [hx, hy] = lemniscate(head)
    glow(c, hx, hy + 18, 22, f.color, 0.8 * f.power)
    disc(c, hx, hy + 18, 3.5, "#ffffff")
    // Chevrons going round and round the ring.
    for (let i = 0; i < 6; i++) {
      const a = f.t * 1.2 + (i / 6) * TAU
      if (Math.sin(a) < -0.55) continue // under the visor
      c.save()
      c.translate(Math.cos(a) * 68, 4 + Math.sin(a) * 68)
      c.rotate(a + Math.PI)
      path(c, [-4, -6, 3, 0, -4, 6], false)
      c.lineWidth = 3
      c.strokeStyle = rgba(f.color, 0.75 * f.power)
      c.stroke()
      c.restore()
    }
    pair(c, -64, 16, 22, f.color, f.t, f.power)
  }
}

// ---- Stack overflow: a swaying tower of frames, spilling frames off the top.

const TIERS = [
  { y0: -84, y1: -44, w0: 64, w1: 92 },
  { y0: -44, y1: 2, w0: 110, w1: 120 },
  { y0: 2, y1: 44, w0: 132, w1: 142 },
  { y0: 44, y1: 86, w0: 156, w1: 164 }
] as const
const sway = (t: number, i: number) => Math.sin(t * 1.9 - i * 0.5) * (TIERS.length - 1 - i) * 2.2
const stackOverflow: Design = {
  hull: (c) => {
    for (let i = TIERS.length - 1; i >= 0; i--) {
      const { y0, y1, w0, w1 } = TIERS[i]!
      const lip = 9
      // Top face (lit), then front face.
      plate(c, [-w0 / 2, y0, w0 / 2, y0, w0 / 2 - 4, y0 + lip, -w0 / 2 + 4, y0 + lip], linear(c, 0, y0, 0, y0 + lip, BEVEL), 0)
      plate(c, [-w0 / 2, y0, w0 / 2, y0, w1 / 2, y1, -w1 / 2, y1], linear(c, 0, y0, 0, y1, i === 0 ? HULL : ARMOR), 7)
      facet(c, [-w0 / 2 + 3, y0 + 3, w0 / 2 - 3, y0 + 3, w0 / 2 - 6, y0 + lip, -w0 / 2 + 6, y0 + lip], linear(c, 0, y0, 0, y0 + lip, BEVEL))
      facet(c, [w0 / 2 - 18, y0 + lip, w0 / 2 - 2, y0 + lip, w1 / 2 - 3, y1 - 3, w1 / 2 - 20, y1 - 3], "#061530", 0.35)
      shine(c, [-w0 / 2 + 6, y0 + 2, w0 / 2 - 6, y0 + 2], 2.5, 0.8)
      if (i > 0) rivets(c, [-w1 / 2 + 12, (y0 + y1) / 2 + 4, w1 / 2 - 12, (y0 + y1) / 2 + 4], 2.2)
    }
    visor(c, 0, -62, 54, 20, 8)
    // The overflowing chute in the middle tier.
    c.beginPath()
    c.roundRect(-28, -34, 56, 30, 8)
    c.fillStyle = INK
    c.fill()
    c.lineWidth = 5
    c.strokeStyle = NAVY
    c.stroke()
    // Frame lamps along the bottom tier.
    for (let k = 0; k < 6; k++) {
      c.beginPath()
      c.roundRect(-52 + k * 18, 58, 14, 8, 3)
      c.fillStyle = "#071429"
      c.fill()
    }
    slits(c, -40, 14, 3, 16, 0)
    slits(c, 40, 14, 3, 16, 0)
  },
  back: (c, f) => {
    // Hydraulic arms bracing the tower.
    for (const s of [-1, 1] as const) {
      const pump = Math.sin(f.t * 3 + (s > 0 ? 0 : 1.6)) * 6
      c.lineCap = "round"
      path(c, [s * 60, 20, s * (96 + pump * 0.3), 48 + pump], false)
      c.lineWidth = 16
      c.strokeStyle = NAVY
      c.stroke()
      c.lineWidth = 8
      c.strokeStyle = linear(c, s * 60, 20, s * 96, 50, LIMB)
      c.stroke()
      path(c, [s * 72, 30, s * (86 + pump * 0.2), 40 + pump * 0.8], false)
      c.lineWidth = 3
      c.strokeStyle = "#c8f9ff"
      c.stroke()
      plate(c, [s * 88, 44 + pump, s * 108, 50 + pump, s * 104, 66 + pump, s * 86, 60 + pump], linear(c, 0, 44, 0, 66, ARMOR), 5)
    }
    // Frames popping off the top: the overflow.
    for (let k = 0; k < 3; k++) {
      const p = (f.t * 0.7 + k / 3) % 1
      const x = Math.sin(k * 2.4 + Math.floor(f.t * 0.7 + k / 3) * 1.7) * 30
      c.save()
      c.globalAlpha = Math.min(1, (1 - p) * 2) * 0.9
      c.translate(x * p, -84 - p * 30)
      c.rotate((k - 1) * p * 0.8)
      plate(c, [-9, -5, 9, -5, 9, 5, -9, 5], f.color, 3)
      c.restore()
    }
  },
  body: (c, f, baked) => {
    for (let i = TIERS.length - 1; i >= 0; i--) {
      const { y0, y1 } = TIERS[i]!
      band(c, baked, i === 0 ? -EXTENT : y0 - 4, i === TIERS.length - 1 ? EXTENT : y1 + 4, sway(f.t, i))
    }
  },
  front: (c, f) => {
    // The chute, up-arrows rising out of it.
    const dx = sway(f.t, 1)
    glow(c, dx, -19, 44, f.color, 0.45 * f.power)
    c.save()
    c.beginPath()
    c.roundRect(dx - 24, -31, 48, 24, 6)
    c.clip()
    c.lineWidth = 4
    c.lineJoin = "miter"
    for (let k = 0; k < 3; k++) {
      const y = -4 - (((f.t * 26 + k * 12) % 36))
      path(c, [dx - 12, y + 7, dx, y, dx + 12, y + 7], false)
      c.strokeStyle = mix(f.color, "#ffffff", 0.3 * f.power)
      c.stroke()
    }
    c.restore()
    // One lamp for each frame still on it.
    const frames = Math.max(0, Math.min(6, f.boss.frames))
    const lx = sway(f.t, 3)
    for (let k = 0; k < frames; k++) {
      c.beginPath()
      c.roundRect(lx - 50 + k * 18, 60, 10, 4, 2)
      c.fillStyle = mix(f.color, "#ffffff", 0.35)
      c.fill()
      glow(c, lx - 45 + k * 18, 62, 10, f.color, 0.5 * f.power)
    }
    pair(c, -62, 12, 18, f.color, f.t, f.power, 0.3)
  }
}

const designs: Record<Exclude<BossPattern, "dispenser">, Design> = {
  crash,
  twoFactor,
  undefined: undefinedDesign,
  mergeConflict,
  raceCondition,
  infiniteLoop,
  stackOverflow
}

// ---------------------------------------------------------------- damage and statuses

const CRACKS: ReadonlyArray<ReadonlyArray<number>> = [
  [-52, -20, -40, -6, -46, 8, -34, 18],
  [44, 30, 32, 40, 38, 54, 26, 62],
  [-20, 56, -10, 46, -14, 34]
]
const scars = (c: Ctx, worn: number) => {
  const n = worn > 0.75 ? 3 : worn > 0.5 ? 2 : 1
  c.lineJoin = "miter"
  for (const crack of CRACKS.slice(0, n)) {
    path(c, crack, false)
    c.lineWidth = 3.5
    c.strokeStyle = NAVY
    c.stroke()
    c.save()
    c.translate(1, 1)
    path(c, crack, false)
    c.lineWidth = 1.2
    c.strokeStyle = rgba(WHITE, 0.55)
    c.stroke()
    c.restore()
  }
}
const ice = (c: Ctx, baked: Baked, t: number) => {
  c.globalAlpha = 0.45
  stamp(c, tint(baked, "#bdf6ff"))
  c.globalAlpha = 1
  // Icicles under it and a glint crossing the glaze.
  for (const x of [-50, -22, 8, 34, 58]) {
    const h = 10 + ((x * 7) % 9)
    plate(c, [x - 5, 70, x + 5, 70, x, 70 + h], "#e4fcff", 2)
  }
  const g = ((t * 0.3) % 1) * 200 - 100
  c.save()
  c.beginPath()
  c.arc(0, 0, 80, 0, TAU)
  c.clip()
  c.globalCompositeOperation = "lighter"
  path(c, [g - 10, -90, g + 6, -90, g - 34, 90, g - 50, 90])
  c.fillStyle = rgba("#ffffff", 0.12)
  c.fill()
  c.restore()
}
const poison = (c: Ctx, baked: Baked, t: number) => {
  c.globalAlpha = 0.28
  stamp(c, tint(baked, "#7cff5a"))
  c.globalAlpha = 1
  for (let k = 0; k < 6; k++) {
    const p = (t * 0.6 + k / 6) % 1
    const x = Math.sin(k * 3.1) * 60
    disc(c, x, 60 - p * 140, 3 + (k % 3) * 1.5, rgba("#9dff6a", 0.7 * (1 - p)))
  }
}
const burn = (c: Ctx, baked: Baked, t: number) => {
  c.globalAlpha = 0.22 + 0.08 * Math.sin(t * 20)
  stamp(c, tint(baked, "#ff7a2a"))
  c.globalAlpha = 1
  c.save()
  c.globalCompositeOperation = "lighter"
  for (let k = 0; k < 5; k++) {
    const x = -48 + k * 24
    const h = 22 + Math.sin(t * 13 + k * 1.9) * 8
    const y = -70 + Math.abs(x) * 0.25
    path(c, [x - 8, y, x + Math.sin(t * 9 + k) * 4, y - h, x + 8, y])
    c.fillStyle = rgba("#ff9a3c", 0.55)
    c.fill()
    path(c, [x - 4, y, x, y - h * 0.55, x + 4, y])
    c.fillStyle = rgba("#ffe39a", 0.6)
    c.fill()
  }
  c.restore()
}

// ---------------------------------------------------------------- entry point

/**
 * Paints a glacier boss at the origin, which the caller has moved to the boss's
 * centre, in world units. Returns `false` for the dispenser, which has its own art.
 */
export function paintGlacierBoss(ctx: CanvasRenderingContext2D, boss: ViewBoss): boolean {
  if (boss.pattern === "dispenser") return false
  const design = designs[boss.pattern]
  const r = boss.radius
  const frozen = hasStatus(boss.statuses, "freeze")
  const t = frozen ? 0 : boss.age
  const f: Frame = { boss, t, color: boss.color, power: boss.shield > 0 ? 0.45 + 0.25 * Math.sin(boss.age * 5) : 1 }
  const variant = design.variant?.(boss) ?? ""
  const baked = bake(`${boss.pattern}|${variant}|${boss.color}|${Math.round(r)}`, r, (c) => design.hull(c, boss))
  const c: Ctx = ctx

  c.save()
  c.scale(r / 100, r / 100)
  // A slow hover, like the dispenser's.
  c.translate(0, Math.sin(t * 2.6) * 2.5)
  // Cold air under it.
  const halo = c.createRadialGradient(0, 8, 20, 0, 8, 118)
  halo.addColorStop(0, rgba("#00bcf4", 0.32))
  halo.addColorStop(1, rgba("#0097d3", 0))
  c.fillStyle = halo
  c.fillRect(-118, -110, 236, 236)

  design.back?.(c, f)
  if (design.body) design.body(c, f, baked)
  else stamp(c, baked.canvas)
  const worn = boss.maxHp > 0 ? 1 - boss.hp / boss.maxHp : 0
  if (worn > 0.5) scars(c, worn)
  design.front?.(c, f)

  if (frozen) ice(c, baked, boss.age)
  if (hasStatus(boss.statuses, "poison")) poison(c, baked, boss.age)
  if (hasStatus(boss.statuses, "burn")) burn(c, baked, boss.age)
  if (boss.hitFlash > 0) {
    c.globalAlpha = Math.min(1, boss.hitFlash / 0.15) * 0.75
    stamp(c, tint(baked, "#ffffff"))
    c.globalAlpha = 1
  }
  c.restore()
  return true
}
