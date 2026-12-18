import { HOSTILE_SHOT } from "../sim/constants.ts"

// The shot keeps its text after the shooter splits, dies or leaves the arena.
// Pick the art from that stable identifier, including in Endless and bonus rooms.
const designs = [
  { text: "💧", shape: "ice", tint: "#709bff", aim: true },
  { text: "SIGABRT", shape: "crash", tint: "#d1ff57" },
  { text: "401", shape: "lock", tint: "#db89ff" },
  { text: "undefined", shape: "void", tint: "#ff532a" },
  { text: "=======", shape: "merge", tint: "#ffca45" },
  { text: "<<<<<<<", shape: "ours", tint: "#7ee787" },
  { text: ">>>>>>>", shape: "theirs", tint: "#ff7b72" },
  { text: "409", shape: "main", tint: "#3ee6c4", aim: true },
  { text: "412", shape: "worker", tint: "#ff9bd2", aim: true },
  { text: "GOTO", shape: "loop", tint: "#55ff88" },
  { text: "f()", shape: "stack", tint: "#ff5745" },
  { text: "", shape: "orb", tint: "#ff4f86" }
] as const

export const projectiles = designs.map((design, index) => ({
  ...design, index, aim: "aim" in design && design.aim
}))
export type Projectile = (typeof projectiles)[number]
const byText = new Map<string, Projectile>(projectiles.map(p => [p.text, p]))
export const projectileFor = (text: string): Projectile => byText.get(text) ?? byText.get("")!

// Four columns of padded tiles. A solid body spans the collision diameter,
// leaving room for the ink outline and a transparent mipmap gutter.
export const TILE = 96
export const COLUMNS = 4
export const ROWS = Math.ceil(projectiles.length / COLUMNS)
export const HALF_TILE = HOSTILE_SHOT.radius * 4 / 3

/** Paint once at four pixels per world unit. All silhouettes share the same ink
 * edge and specular lip so they stay distinct from pickups and friendly bolts. */
function paint(ctx: CanvasRenderingContext2D, shot: Projectile) {
  const ink = "#090b23"
  const white = "#f4feff"
  const fill = (path: string, color: string) => {
    ctx.fillStyle = color
    ctx.fill(new Path2D(path))
  }
  const shell = (path: string, shadow: string) => {
    const body = new Path2D(path)
    ctx.lineJoin = "round"
    ctx.strokeStyle = ink
    ctx.lineWidth = 4
    ctx.stroke(body)
    const light = ctx.createLinearGradient(-3, -9, 3, 9)
    light.addColorStop(0, white)
    light.addColorStop(.24, shot.tint)
    light.addColorStop(.58, shot.tint)
    light.addColorStop(1, shadow)
    ctx.fillStyle = light
    ctx.fill(body)
    ctx.strokeStyle = "#ffffffa8"
    ctx.lineWidth = 1
    ctx.stroke(body)
  }
  switch (shot.shape) {
    case "orb":
      shell("M9 0A9 9 0 1 1 -9 0A9 9 0 1 1 9 0", "#aa003b")
      break
    case "ice":
      // A double-ended shard with its point on +X and a bright, off-axis ridge.
      shell("M10 0L1 -8H-2L-10 0L-2 8H1Z", "#3755f0")
      fill("M-10 0L-2 -8H1L-3 -2Z", "#8cefff")
      fill("M-10 0L-3 -2L-2 8Z", "#5868fa")
      fill("M-2 8L-3 -2L10 0L1 8Z", "#389fff")
      fill("M-2 8L10 0L1 8Z", "#3546da")
      fill("M1 -8L10 0L-3 -2Z", white)
      fill("M-10 0L-3 -2L10 0L-3 1Z", "#d9ffff")
      fill("M-2 -8H1L-3 -2Z", "#5296ff")
      fill("M1 -8L4 -1L0 -2Z", "#b3f1ff")
      fill("M-2 8L-3 1L0 .6Z", "#94f4ff")
      break
    case "crash":
      // The lime fracture across Crash's breastplate.
      shell("M-4 -8H4L8 -4V4L4 8H-4L-8 4V-4Z", "#64831f")
      fill("M0 -8H5L0 -1H5L-4 8L-1 2H-6Z", ink)
      break
    case "lock":
      shell("M0 -9L8 -5V5L0 9L-8 5V-5Z", "#792ad9")
      fill("M-1.6 .1A3.3 3.3 0 1 1 1.6 .1L2.6 5H-2.6Z", "#310858")
      break
    case "void":
      shell("M-4 -8H4L8 -4V4L4 8H-4L-8 4V-4Z", "#ac1835")
      fill("M-5 -3L-2 -6H3L6 -2L3 4L-2 6L-6 2Z", "#430b28")
      fill("M-4 -8H3L-1 -5L-7 -1ZM8 0V4L4 8H-1L4 5Z", "#ffed8e")
      break
    case "merge":
    case "ours":
    case "theirs":
      shell("M-9 0L-5 -8H5L9 0L5 8H-5Z", "#872e44")
      if (shot.shape === "merge") fill("M-5 -4H5V-1H-5ZM-5 1H5V4H-5Z", ink)
      else {
        if (shot.shape === "theirs") ctx.scale(-1, 1)
        fill("M4 -6L-1 0L4 6H0L-6 0L0 -6Z", ink)
      }
      break
    case "main":
    case "worker":
      // Race Condition's delta wings carry one or two racing stripes.
      shell("M10 0L-7 -8L-5 0L-7 8Z", shot.shape === "main" ? "#006c79" : "#b81373")
      fill("M-5 0L10 0L-7 8Z", "#23045555")
      fill("M0 -4.7L2.5 -3.4V3.4L0 4.7Z", ink)
      if (shot.shape === "worker") fill("M-4.5 -6.8L-2.2 -5.7V5.7L-4.5 6.8Z", ink)
      break
    case "loop":
      shell("M9 0A9 9 0 1 1 -9 0A9 9 0 1 1 9 0", "#008d68")
      fill("M5 0A5 5 0 1 1 -5 0A5 5 0 1 1 5 0", ink)
      fill("M0 -9A9 9 0 0 1 9 0H5A5 5 0 0 0 0 -5Z", white)
      break
    case "stack":
      shell("M-8 -5L0 -9L8 -5V5L0 9L-8 5Z", "#a71349")
      fill("M-8 -4L0 0L8 -4V-1L0 3L-8 -1ZM-8 1L0 5L8 1V4L0 8L-8 4Z", ink)
      fill("M-7 -5L0 -8L7 -5L0 -2Z", "#ffe29a")
      break
  }
}

let sheet: HTMLCanvasElement | undefined
export function projectileSheet(): HTMLCanvasElement {
  if (sheet) return sheet
  const canvas = document.createElement("canvas")
  canvas.width = TILE * COLUMNS
  canvas.height = TILE * ROWS
  const ctx = canvas.getContext("2d")!
  for (const shot of projectiles) {
    ctx.save()
    ctx.translate((shot.index % COLUMNS + .5) * TILE, (Math.floor(shot.index / COLUMNS) + .5) * TILE)
    ctx.scale(TILE / 24, TILE / 24)
    paint(ctx, shot)
    ctx.restore()
  }
  sheet = canvas
  return canvas
}

export function stampProjectile(ctx: CanvasRenderingContext2D, atlas: HTMLCanvasElement, shot: Projectile, half: number) {
  ctx.drawImage(atlas, shot.index % COLUMNS * TILE, Math.floor(shot.index / COLUMNS) * TILE, TILE, TILE,
    -half, -half, half * 2, half * 2)
}
