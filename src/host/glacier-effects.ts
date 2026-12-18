import { reducedMotion } from "./preferences.ts"
import { ticketColors } from "../content/bugs.ts"
import { clients } from "../content/clients.ts"
import { DEPLOY } from "../sim/constants.ts"
import { hasStatus } from "../sim/statuses.ts"
import type { View } from "../sim/simulation.ts"
import { fuseBlink, fuseProgress, paintBugStatuses, paintFuseRing } from "./paint.ts"

type Bug = View["bugs"][number]
type Boss = View["bosses"][number]

export function drawStatuses(ctx: CanvasRenderingContext2D, b: Bug | Boss) {
  if (!b.statuses.length) return
  ctx.save()
  ctx.translate(b.position.x, b.position.y)
  paintBugStatuses(ctx, b.radius, {
    trait: "plain", flash: 0, reopened: false,
    frozen: hasStatus(b.statuses, "freeze"),
    poisoned: hasStatus(b.statuses, "poison"),
    burning: hasStatus(b.statuses, "burn")
  })
  ctx.restore()
}

// Dense, common traits live in the 3D swarm. Only exceptional states need this overlay.
export function drawGlacierEffects(ctx: CanvasRenderingContext2D, bug: Bug) {
  const { x, y } = bug.position
  const r = bug.radius
  const lit = fuseProgress(bug.fuse)
  if (lit !== null) {
    ctx.save()
    ctx.translate(x, y)
    ctx.globalAlpha = .45 + lit * .5
    paintFuseRing(ctx, DEPLOY.radius)
    ctx.scale(1 - lit, 1 - lit)
    paintFuseRing(ctx, DEPLOY.radius)
    ctx.restore()
  }
  if (lit !== null && !reducedMotion.matches && fuseBlink(lit, bug.age)) {
    ctx.fillStyle = "rgba(255,255,255,.82)"
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
  }
  if (bug.trait === "jittery") {
    const shift = Math.sin(bug.age * 40) * 5
    ctx.fillStyle = "#ff477c"; ctx.fillRect(x - r + shift, y - 4, r + 5, 3)
    ctx.fillStyle = "#31faff"; ctx.fillRect(x - shift, y + 4, r + 5, 3)
  }
  if (bug.resurrectedBy || bug.reopened) {
    ctx.strokeStyle = bug.resurrectedBy ? clients[bug.resurrectedBy].color : "#ff466d"
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.arc(x, y, r * 1.44, bug.age * 3, bug.age * 3 + 5.2); ctx.stroke()
    ctx.fillStyle = bug.resurrectedBy ? "#9dff6b" : "#ff466d"
    ctx.fillRect(x + r, y - r, 6, 6)
  }
  if (bug.type !== "bug" || bug.trait === "deploying") {
    ctx.save()
    ctx.translate(x - r * .8, y + r * .6)
    ctx.fillStyle = bug.type === "bug" ? "#ff752e" : ticketColors[bug.type]
    ctx.strokeStyle = "#06101c"
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.font = "bold 12px monospace"
    ctx.textAlign = "center"
    ctx.fillStyle = "#ffffff"
    ctx.fillText(bug.type === "epic" ? "ϟ" : bug.type === "story" ? "S" : bug.type === "subtask" ? "⊞" : "↑", 0, 4)
    ctx.restore()
  }
  drawStatuses(ctx, bug)
}
