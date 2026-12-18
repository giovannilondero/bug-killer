// `drawGlacierPickup` paints a power-up centred on the origin from a cached sprite (per kind,
// language and pixel density): a faceted ice hexagon, a vector icon and the localized name.
import type { PickupKind } from "../sim/schema.ts"
import { isWeapon } from "../sim/weapons.ts"
import { locale } from "./language.ts"
import { MONO, pickupInfo, roundRect, shade } from "./paint.ts"

/** `#rrggbb` at an alpha, as `rgba()`. */
const rgba = (hex: string, alpha: number): string => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

const hexPath = (path: Path2D | CanvasRenderingContext2D, cx: number, cy: number, r: number, flat = false) => {
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + (flat ? 0 : -Math.PI / 2)
    const px = cx + Math.cos(a) * r
    const py = cy + Math.sin(a) * r
    if (i === 0) path.moveTo(px, py)
    else path.lineTo(px, py)
  }
  path.closePath()
}

// ─── Pickups ────────────────────────────────────────────────────────────────

const pickupColors = {
  hotfix: "#ff9440",
  refactor: "#c79bff",
  coffee: "#e3b341",
  unitTest: "#7ee787",
  revert: "#7fdcff",
  pizza: "#ff6b8a",
  tools: "#3ee6c4",
  ai: "#ff6bd5",
  pairProgramming: "#6fa8ff",
  codeFreeze: "#bfefff",
  memoryLeak: "#8cff6a",
  pushForce: "#ff5a4f",
  flameWar: "#ff7a2d",
  breakpoint: "#ff4d5e"
} as const satisfies Record<PickupKind, string>

/** Each kind's icon, in a ±10 box, white line art over its colour. */
const icons: Record<PickupKind, (g: CanvasRenderingContext2D, color: string) => void> = {
  hotfix: (g, color) => {
    g.beginPath()
    g.moveTo(0, 10)
    g.bezierCurveTo(-7, 10, -9, 2, -4, -4)
    g.quadraticCurveTo(-3, 0, 0, 0)
    g.quadraticCurveTo(-1, -6, 2, -10)
    g.bezierCurveTo(9, -4, 9, 10, 0, 10)
    g.closePath()
    g.fillStyle = color; g.fill(); g.stroke()
    g.fillStyle = "#fff6c8"
    g.beginPath(); g.ellipse(0.5, 5.5, 2.6, 3.6, 0, 0, Math.PI * 2); g.fill()
  },
  refactor: (g) => {
    g.beginPath()
    for (const [x, y] of [[8, -7], [9, 0], [8, 7]] as const) {
      g.moveTo(-8, 0); g.lineTo(x, y)
      const a = Math.atan2(y, x + 8)
      g.moveTo(x, y); g.lineTo(x - Math.cos(a - 0.5) * 4, y - Math.sin(a - 0.5) * 4)
      g.moveTo(x, y); g.lineTo(x - Math.cos(a + 0.5) * 4, y - Math.sin(a + 0.5) * 4)
    }
    g.stroke()
    g.beginPath(); g.arc(-8, 0, 2, 0, Math.PI * 2); g.fill()
  },
  coffee: (g, color) => {
    g.fillStyle = color
    roundRect(g, -7, -2, 11, 11, 2); g.fill(); g.stroke()
    g.beginPath(); g.arc(4.5, 3.5, 3.2, -Math.PI / 2, Math.PI / 2); g.stroke()
    g.beginPath()
    g.moveTo(-4, -4); g.quadraticCurveTo(-6, -7, -4, -10)
    g.moveTo(0, -4); g.quadraticCurveTo(-2, -7, 0, -10)
    g.stroke()
  },
  unitTest: (g, color) => {
    g.beginPath()
    g.moveTo(0, -10); g.lineTo(8, -7); g.lineTo(8, 0); g.quadraticCurveTo(8, 7, 0, 10); g.quadraticCurveTo(-8, 7, -8, 0); g.lineTo(-8, -7)
    g.closePath()
    g.fillStyle = rgba(color, 0.45); g.fill(); g.stroke()
    g.beginPath(); g.moveTo(-4, 0); g.lineTo(-1, 3.5); g.lineTo(4.5, -3.5); g.lineWidth = 2.4; g.stroke()
  },
  revert: (g) => {
    g.beginPath(); g.arc(0, 1, 7, -Math.PI * 0.25, Math.PI * 1.05); g.stroke()
    g.beginPath(); g.moveTo(-6.9, -5); g.lineTo(-10.5, 1); g.lineTo(-3.3, 1); g.closePath(); g.fill()
    g.beginPath(); g.arc(0, 1, 1.8, 0, Math.PI * 2); g.fill()
  },
  pizza: (g) => {
    g.beginPath(); g.moveTo(-8, -6); g.lineTo(8, -6); g.lineTo(0, 10); g.closePath()
    g.fillStyle = "#ffd27a"; g.fill(); g.stroke()
    g.strokeStyle = "#c97a2b"
    g.lineWidth = 3
    g.beginPath(); g.moveTo(-8.5, -7.5); g.lineTo(8.5, -7.5); g.stroke()
    g.fillStyle = "#e5484d"
    for (const [x, y] of [[-3, -2], [3, -2.5], [0, 3]] as const) { g.beginPath(); g.arc(x, y, 1.8, 0, Math.PI * 2); g.fill() }
  },
  tools: (g) => {
    g.lineWidth = 3.4
    g.beginPath(); g.moveTo(-7, 7); g.lineTo(1, -1); g.stroke()
    g.lineWidth = 2.6
    const a = -Math.PI / 4
    g.beginPath(); g.arc(4, -4, 4.2, a + 0.8, a - 0.8 + Math.PI * 2); g.stroke()
  },
  ai: (g, color) => {
    g.fillStyle = rgba(color, 0.5)
    roundRect(g, -6.5, -6.5, 13, 13, 2); g.fill(); g.stroke()
    g.beginPath()
    for (const o of [-3.5, 0, 3.5]) {
      g.moveTo(o, -6.5); g.lineTo(o, -10); g.moveTo(o, 6.5); g.lineTo(o, 10)
      g.moveTo(-6.5, o); g.lineTo(-10, o); g.moveTo(6.5, o); g.lineTo(10, o)
    }
    g.lineWidth = 1.3; g.stroke()
    g.fillStyle = "#ffffff"
    g.font = `bold 7px ${MONO}`
    g.textAlign = "center"; g.textBaseline = "middle"
    g.fillText("AI", 0, 0.5)
  },
  pairProgramming: (g, color) => {
    g.fillStyle = color
    for (const x of [-4.5, 4.5]) {
      g.beginPath(); g.arc(x, -3.5, 3.2, 0, Math.PI * 2); g.fill(); g.stroke()
      g.beginPath(); g.arc(x, 9, 6, Math.PI * 1.08, Math.PI * 1.92); g.stroke()
    }
  },
  codeFreeze: (g) => {
    g.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2
      const c = Math.cos(a), s = Math.sin(a)
      g.moveTo(0, 0); g.lineTo(c * 10, s * 10)
      for (const side of [-1, 1]) {
        const b = a + side * 0.75
        g.moveTo(c * 5.5, s * 5.5); g.lineTo(c * 5.5 + Math.cos(b) * 3.5, s * 5.5 + Math.sin(b) * 3.5)
      }
    }
    g.stroke()
  },
  memoryLeak: (g, color) => {
    g.fillStyle = color
    g.beginPath(); g.moveTo(-5.2, 2); g.lineTo(5.2, 2); g.lineTo(7.6, 7.2); g.lineTo(6, 9); g.lineTo(-6, 9); g.lineTo(-7.6, 7.2); g.closePath(); g.fill()
    g.beginPath()
    g.moveTo(-3, -9); g.lineTo(-3, -3); g.lineTo(-8, 7); g.quadraticCurveTo(-9, 9.5, -6, 9.5); g.lineTo(6, 9.5); g.quadraticCurveTo(9, 9.5, 8, 7); g.lineTo(3, -3); g.lineTo(3, -9)
    g.moveTo(-5, -9); g.lineTo(5, -9)
    g.stroke()
    g.fillStyle = "#eaffe0"
    for (const [x, y, r] of [[1, -1, 1.3], [-1, -5, 1], [2, 5, 1.2]] as const) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill() }
  },
  pushForce: (g, color) => {
    g.save()
    g.rotate(Math.PI / 4)
    g.fillStyle = "#ffd84a"
    g.beginPath(); g.moveTo(-2.5, 6); g.lineTo(0, 11); g.lineTo(2.5, 6); g.closePath(); g.fill()
    g.fillStyle = color
    g.beginPath(); g.moveTo(-3.5, 2); g.lineTo(-7, 7); g.lineTo(-3.5, 6); g.closePath(); g.fill()
    g.beginPath(); g.moveTo(3.5, 2); g.lineTo(7, 7); g.lineTo(3.5, 6); g.closePath(); g.fill()
    g.fillStyle = "#e8ecf4"
    g.beginPath(); g.moveTo(0, -10); g.quadraticCurveTo(4.5, -5, 3.5, 6); g.lineTo(-3.5, 6); g.quadraticCurveTo(-4.5, -5, 0, -10); g.closePath()
    g.fill(); g.stroke()
    g.fillStyle = color
    g.beginPath(); g.arc(0, -2, 1.8, 0, Math.PI * 2); g.fill()
    g.restore()
  },
  flameWar: (g, color) => {
    g.fillStyle = rgba(color, 0.55)
    roundRect(g, -10, -9, 20, 13, 3); g.fill(); g.stroke()
    g.beginPath(); g.moveTo(-5, 4); g.lineTo(-7, 9.5); g.lineTo(0, 4); g.stroke()
    g.fillStyle = "#ffffff"
    g.font = `bold 8px ${MONO}`
    g.textAlign = "center"; g.textBaseline = "middle"
    g.fillText("#@!", 0, -2.2)
  },
  breakpoint: (g, color) => {
    g.strokeStyle = color
    g.beginPath(); g.arc(0, 0, 8.5, 0, Math.PI * 2); g.stroke()
    g.strokeStyle = "#ffffff"
    g.fillStyle = "#e5484d"
    g.beginPath(); g.arc(0, 0, 4.8, 0, Math.PI * 2); g.fill(); g.stroke()
  }
}

interface PickupSprite { canvas: HTMLCanvasElement; w: number; h: number; cx: number; cy: number }

const pickupSprites = new Map<string, PickupSprite>()
if (typeof document !== "undefined") document.fonts?.addEventListener?.("loadingdone", () => pickupSprites.clear())

const HEX = 19
const LABEL_FONT = `bold 9.5px ${MONO}`

/** A pickup's sprite: hex crystal case on (cx, cy), the label's pill underneath, at the screen's density. */
const pickupSprite = (kind: PickupKind): PickupSprite => {
  const scale = Math.max(2, Math.ceil(globalThis.devicePixelRatio || 1))
  const key = `${kind}:${locale()}:${scale}`
  const cached = pickupSprites.get(key)
  if (cached) return cached
  const color = pickupColors[kind]
  const label = pickupInfo(kind).label
  const measure = document.createElement("canvas").getContext("2d")!
  measure.font = LABEL_FONT
  const labelW = Math.ceil(measure.measureText(label).width) + 14
  const w = Math.max(76, labelW + 12)
  const h = 92
  const cx = w / 2
  const cy = 36
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  const g = canvas.getContext("2d")!
  g.scale(scale, scale)
  g.translate(cx, cy)
  g.lineJoin = "round"
  g.lineCap = "round"

  const weapon = isWeapon(kind)
  // Halo and outer shell.
  g.shadowColor = color
  g.shadowBlur = 16
  g.fillStyle = rgba(color, 0.2)
  g.strokeStyle = color
  g.lineWidth = 2
  g.beginPath(); hexPath(g, 0, 0, HEX); g.fill(); g.stroke()
  g.shadowBlur = 0
  // Weapons get an outer frame with corner brackets.
  if (weapon) {
    g.lineWidth = 1.6
    g.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2
      const r = HEX + 6
      const px = Math.cos(a) * r, py = Math.sin(a) * r
      for (const side of [-1, 1]) {
        const b = a + side * (Math.PI / 3)
        const qx = Math.cos(b) * r, qy = Math.sin(b) * r
        g.moveTo(px, py); g.lineTo(px + (qx - px) * 0.22, py + (qy - py) * 0.22)
      }
    }
    g.stroke()
  }
  // Ice crystal body: cold light from the top-left into a deep tinted core.
  const body = g.createLinearGradient(-HEX, -HEX, HEX, HEX)
  body.addColorStop(0, "rgba(230,250,255,0.42)")
  body.addColorStop(0.45, rgba(color, 0.28))
  body.addColorStop(1, "rgba(6,16,30,0.82)")
  g.fillStyle = body
  g.beginPath(); hexPath(g, 0, 0, HEX - 2); g.fill()
  // Facets: spokes to each vertex and a bright upper-left plane.
  g.strokeStyle = "rgba(255,255,255,0.14)"
  g.lineWidth = 1
  g.beginPath()
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2
    g.moveTo(0, 0); g.lineTo(Math.cos(a) * (HEX - 2), Math.sin(a) * (HEX - 2))
  }
  g.stroke()
  g.fillStyle = "rgba(255,255,255,0.12)"
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(Math.cos(-Math.PI / 2) * (HEX - 2), Math.sin(-Math.PI / 2) * (HEX - 2))
  g.lineTo(Math.cos(-Math.PI * 5 / 6) * (HEX - 2), Math.sin(-Math.PI * 5 / 6) * (HEX - 2))
  g.closePath(); g.fill()
  g.strokeStyle = "rgba(225,248,255,0.55)"
  g.beginPath(); hexPath(g, 0, 0, HEX - 4.5); g.stroke()
  // A glint on the top-left edge.
  g.strokeStyle = "rgba(255,255,255,0.9)"
  g.lineWidth = 1.6
  g.beginPath()
  g.moveTo(Math.cos(-Math.PI * 5 / 6) * (HEX - 1) * 0.85, Math.sin(-Math.PI * 5 / 6) * (HEX - 1) * 0.85 + 1)
  g.lineTo(Math.cos(-Math.PI * 0.62) * (HEX - 1), Math.sin(-Math.PI * 0.62) * (HEX - 1))
  g.stroke()

  // The icon.
  g.save()
  g.shadowColor = color
  g.shadowBlur = 6
  g.strokeStyle = "#f4fbff"
  g.fillStyle = "#f4fbff"
  g.lineWidth = 1.8
  icons[kind](g, color)
  g.restore()

  // The localized name on a dark pill with two LED ticks.
  const pillY = HEX + 12
  g.fillStyle = "rgba(6,14,24,0.8)"
  g.strokeStyle = rgba(color, 0.65)
  g.lineWidth = 1
  roundRect(g, -labelW / 2, pillY, labelW, 15, 4)
  g.fill(); g.stroke()
  g.fillStyle = color
  g.fillRect(-labelW / 2 + 3, pillY + 5, 2, 5)
  g.fillRect(labelW / 2 - 5, pillY + 5, 2, 5)
  g.font = LABEL_FONT
  g.textAlign = "center"
  g.textBaseline = "middle"
  g.fillStyle = shade(color, 0.6)
  g.fillText(label, 0, pillY + 8)

  const sprite = { canvas, w, h, cx, cy }
  pickupSprites.set(key, sprite)
  return sprite
}

/** A power-up centred on the origin: an ice hexagon with its icon, its name underneath. */
export function drawGlacierPickup(ctx: CanvasRenderingContext2D, kind: PickupKind): void {
  const sprite = pickupSprite(kind)
  ctx.drawImage(sprite.canvas, -sprite.cx, -sprite.cy, sprite.w, sprite.h)
}
