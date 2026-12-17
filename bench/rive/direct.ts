// Direct-to-screen Rive renderer for the Glacier boss and stress scene. No Pixi imports.
import type { Artboard, CanvasRendererProxy } from "@rive-app/canvas-advanced"
import { PLAYER } from "../../src/sim/constants.ts"
import type { FxValue, Vec } from "../../src/sim/schema.ts"
import type { View } from "../../src/sim/simulation.ts"
import { loadSwarm } from "../../src/host/rive/tickets.ts"
import { makeBatch } from "../../src/host/rive/batch.ts"
import { coolant } from "../../src/host/rive/coolant.ts"
import { duelFrame } from "./framing.ts"
import { dispenserPose, loadRive } from "../../src/host/rive/runtime.ts"

export async function makeDirect(canvas: HTMLCanvasElement, mode = "direct-gl", bugs: readonly { key: string }[] = []) {
  const shared = mode === "direct-cli-shared"
  const instanced = mode === "direct-instanced" || mode === "direct-tickets" || mode === "direct-no-tickets"
  const cli = mode === "direct-cli" || shared || instanced
  const gl = mode !== "direct-2d"
  const mini = mode === "direct-gl-mini" || mode === "direct-gl-keys"
  const rive = await loadRive(gl)
  const load = async (url: URL) => rive.load(new Uint8Array(await (await fetch(url)).arrayBuffer()))
  const arenaFile = load(cli ? new URL("./glacier.riv", import.meta.url) : new URL("./arena.riv", import.meta.url))
  const [arena, labels, actors, swarm] = await Promise.all([
    arenaFile, load(new URL("./labels.riv", import.meta.url)), cli ? arenaFile : load(new URL("./actors.riv", import.meta.url)),
    instanced ? loadSwarm(rive, mode === "direct-tickets" ? bugs : undefined) : null
  ])
  if (!arena || !labels || !actors || (instanced && !swarm?.file)) throw new Error("Missing Glacier artboards")
  const renderer = rive.makeRenderer(canvas, false)
  const batch = swarm ? makeBatch(swarm.file, renderer, mode === "direct-no-tickets" ? false : swarm.slots) : null
  const matrix = new rive.Mat2D()
  const camera = { x: 0, y: 0, scale: 1 }
  const toScreen = (p: Vec) => ({ x: (p.x - camera.x) * camera.scale, y: (p.y - camera.y) * camera.scale })
  const toWorld = (p: Vec) => ({ x: p.x / camera.scale + camera.x, y: p.y / camera.scale + camera.y })
  const boards = new Map<string, Artboard>()
  for (const file of [arena, labels]) {
    for (let i = 0; i < file.artboardCount(); i++) {
      const board = file.artboardByIndex(i)
      board.advance(0)
      boards.set(board.name, board)
    }
  }

  const dispenser = cli ? coolant(rive, boards.get("Dispenser")!) : null
  let introMs = 0
  if (dispenser) {
    const start = performance.now()
    const dpr = Math.min(devicePixelRatio, 2)
    canvas.width = Math.round(canvas.clientWidth * dpr)
    canvas.height = Math.round(canvas.clientHeight * dpr)
    const scale = Math.min(canvas.width, canvas.height) / 360
    await dispenser.start(() => {
      renderer.clear()
      place("Dispenser", canvas.width / 2, canvas.height / 2, scale, scale, 0, 180, 180)
      renderer.flush()
      rive.resolveAnimationFrame()
    })
    introMs = performance.now() - start
  }

  const createActor = (name: string) => {
    const board = actors.artboardByName(name)
    const tick = new rive.LinearAnimationInstance(board.animationByName(cli ? "Scuttle" : "Tick"), board)
    const update = name === "Ice" || name === "Flash" ? dispenserPose(board) : null
    return { board, tick, update }
  }
  const pools = new Map<string, { used: number; actors: ReturnType<typeof createActor>[] }>()
  // Scuttle loops every 0.5s. Twelve immutable artboards give 24 poses/s, shared by every bug.
  // The draw is still vector WebGL2. There is no texture upload or extra canvas.
  const gait = shared ? Array.from({ length: 12 }, (_, i) => {
    const { board, tick } = createActor("Bug")
    tick.time = i / 24
    tick.advance(0)
    tick.apply(1)
    board.advance(0)
    tick.delete()
    return board
  }) : null
  const particles: { x: number; y: number; life: number; angle: number }[] = []
  function fx(event: FxValue) {
    if (event.type !== "kill" && event.type !== "hit" && event.type !== "hurt") return
    const n = event.type === "kill" ? 28 : 5
    for (let i = 0; i < n; i++) particles.push({ x: event.x, y: event.y, life: 0.32, angle: i * 2.4 })
  }

  // The Rive renderer owns the only canvas and all transforms, including the camera.
  function transform(x: number, y: number, sx: number, sy: number, angle = 0, cx = 0, cy = 0) {
    const c = Math.cos(angle), s = Math.sin(angle)
    matrix.xx = c * sx
    matrix.xy = s * sx
    matrix.yx = -s * sy
    matrix.yy = c * sy
    matrix.tx = x - matrix.xx * cx - matrix.yx * cy
    matrix.ty = y - matrix.xy * cx - matrix.yy * cy
    if (gl) renderer.transform(matrix)
    else (renderer as CanvasRendererProxy).transform(matrix.xx, matrix.xy, matrix.yx, matrix.yy, matrix.tx, matrix.ty)
  }
  function place(name: string, x: number, y: number, sx = 1, sy = sx, angle = 0, cx = 0, cy = 0) {
    const board = boards.get(name)
    if (!board) throw new Error("Missing artboard " + name)
    renderer.save()
    transform(x, y, sx, sy, angle, cx, cy)
    board.draw(renderer)
    renderer.restore()
  }
  function glyphs(text: string, x: number, y: number, scale: number) {
    for (const c of text) {
      place(c, x, y, scale)
      x += scale * 6
    }
  }
  function body(name: string, b: View["bosses"][number] | View["bugs"][number], angle: number, view: View) {
    let pool = pools.get(name)
    if (!pool) {
      pool = { used: 0, actors: [] }
      pools.set(name, pool)
    }
    const { board, tick, update } = pool.actors[pool.used++] ??= createActor(name)
    tick.time = b.age % (cli ? 0.5 : 1)
    tick.advance(0)
    tick.apply(1)
    update?.(view)
    board.advance(0)
    renderer.save()
    transform(b.position.x, b.position.y, b.radius / 50, b.radius / 50, angle, 80, 80)
    board.draw(renderer)
    renderer.restore()
  }

  function draw(view: View, cursor: Vec, dt: number, state?: "PLAY" | "START" | "PAUSA") {
    const p = view.player!
    const boss = view.bosses[0]
    const w = canvas.clientWidth, h = canvas.clientHeight
    const dpr = Math.min(devicePixelRatio, 2)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    const frame = state && duelFrame(view, w, h)
    const focus = frame?.focus ?? p.position
    const baseZoom = Math.max(0.5, Math.min(1.2, w / 1150, h / 760))
    const zoom = camera.scale = frame ? Math.min(baseZoom, frame.maxZoom) : baseZoom
    function axis(focus: number, size: number, span: number) {
      return size > span ? (span - size) / 2 : Math.max(0, Math.min(span - size, focus - size / 2))
    }
    camera.x = axis(focus.x, w / zoom, 1800)
    camera.y = axis(focus.y, h / zoom, 1200)
    for (const pool of pools.values()) pool.used = 0
    renderer.clear()
    renderer.save()
    transform(-camera.x * zoom * dpr, -camera.y * zoom * dpr, zoom * dpr, zoom * dpr)
    if (batch) batch.floor.draw(renderer)
    else place("Floor", 0, 0)
    if (cli) {
      for (const pickup of view.pickups) {
        const { x, y } = pickup.position
        const title = pickup.kind.toUpperCase()
        place("Pause", x - 12, y - 10, .24, 2.5)
        place("Track", x - 9, y - 7, .18, 1.75)
        place("Me", x - 4, y - 4)
        glyphs(title, x - title.length * 3, y + 15, 1)
      }
      // The drop emerges from behind the chassis, leaving the phase indicator visible.
      for (const b of view.hostile) {
        if (batch) batch.buffer.add("Drop", b.position.x, b.position.y, 64 * .42, 64 * .42)
        else place("Drop", b.position.x, b.position.y, .42, .42, 0, 32, 32)
      }
    }
    for (const bug of view.bugs) {
      const { x, y } = bug.position
      const angle = Math.atan2(p.position.y - y, p.position.x - x)
      if (batch) { batch.bug(bug, angle); continue }
      const scale = bug.radius / 50
      if (cli) place(bug.priority, x, y, scale, scale, 0, 80, 80)
      if (gait) {
        renderer.save()
        transform(x, y, scale, scale, angle, 80, 80)
        gait[Math.round(bug.age * 24) % gait.length]!.draw(renderer)
        renderer.restore()
      } else body(cli ? "Bug" : (mini ? "Mini" : "") + bug.priority, bug, angle, view)
      if (cli || mode === "direct-gl-keys") glyphs(bug.key, x - bug.key.length * 3.75, y - bug.radius - 19, 1.25)
      if (bug.hp < bug.maxHp) {
        place("Track", x - bug.radius, y + bug.radius + 6, bug.radius / 50, 0.5)
        place("Health", x - bug.radius, y + bug.radius + 6, bug.radius / 50 * bug.hp / bug.maxHp, 0.5)
      }
    }
    batch?.swarm.draw()
    if (boss) {
      if (dispenser) {
        dispenser.update(boss)
        const scale = boss.radius / 108
        place("Dispenser", boss.position.x, boss.position.y, scale, scale, Math.sin(boss.age * 2) * 0.06, 180, 180)
        if (boss.shield > 0) place("Shield", boss.position.x, boss.position.y, scale * 1.76, scale * 1.76, boss.age, 100, 100)
      } else body(boss.hitFlash > 0 ? "Flash" : "Ice", boss, Math.PI + Math.sin(boss.age) * 0.2, view)
      if (!cli) place("GLC-37", boss.position.x - 36, boss.position.y - boss.radius - 32, 2)
    }
    for (const b of view.shots) {
      const angle = Math.atan2(b.velocity.y, b.velocity.x)
      if (batch) batch.buffer.add("Shot", b.position.x, b.position.y, 24, 12, angle)
      else place("Shot", b.position.x, b.position.y, 1, 1, angle, 12, 6)
    }
    batch?.shots.draw()
    if (!cli) for (const b of view.hostile) place("Drop", b.position.x - 12, b.position.y - 12)
    const playerScale = cli ? 0.46 : 0.78
    const origin = cli ? 80 : 32
    function player(actor: typeof p) {
      const { x, y } = actor.position
      place("Player", x, y, playerScale, playerScale, Math.atan2(actor.aim.y - y, actor.aim.x - x), origin, origin)
    }
    for (const other of view.players) if (other.slot !== p.slot) player(other)
    if (p.invulnerable > 0) {
      if (cli) place("Shield", p.position.x, p.position.y, 0.33, 0.33, 0, 100, 100)
      else place("Dot", p.position.x - 24, p.position.y - 24, 6)
    }
    player(p)
    for (let i = particles.length - 1; i >= 0; i--) {
      const bit = particles[i]!
      bit.life -= dt
      if (bit.life <= 0) { particles.splice(i, 1); continue }
      const r = (0.32 - bit.life) * (120 + i % 7 * 18)
      const x = bit.x + Math.cos(bit.angle) * r, y = bit.y + Math.sin(bit.angle) * r
      if (batch) batch.buffer.add("Me", x + bit.life * 8, y + bit.life * 8, bit.life * 16, bit.life * 16)
      else place("Me", x, y, bit.life * 2)
    }
    batch?.sparks.draw()
    renderer.restore()

    renderer.save()
    const ui = Math.min(1, w / 820, h / 490)
    transform(0, 0, dpr * ui, dpr * ui)
    const width = w / ui, height = h / ui
    const cx = width / 2
    if (cli) {
      place("Panel", 10, 12, .51, 1.2)
      place("Panel", width - 122, 12, .31, 1)
    }
    place("SPRINT 1", 22, 23, 1.5)
    place("GLACIER", 104, 23, 1.5)
    for (let i = 0; i < p.hp; i++) place("Heart", 22 + i * 24, 45)
    place("DASH", 22, 78, 1.25)
    place("Track", 62, 78)
    if (p.dashCooldown < PLAYER.dashCooldown) place("Pause", 62, 78, 1 - p.dashCooldown / PLAYER.dashCooldown, 1)
    place("PUNTI", width - 81, 23, 2)
    const score = String(view.run.score)
    glyphs(score, width - 21 - score.length * 18, 46, 3)
    if (boss) {
      const pouring = boss.volley % 2 === 0
      place("Panel", cx - 180, 14)
      place("GLC-37", cx - 162, 28, 2.5)
      place(boss.shield > 0 ? "BOOT" : pouring ? "FLUSSO" : "TIMEOUT", cx + 16, 29, 1.8)
      glyphs((boss.shield > 0 ? boss.shield : boss.timer).toFixed(1) + "s", cx + 111, 29, 1.8)
      place("Track", cx - 162, 58, 3.24, 1)
      if (boss.hp > 0) place(pouring ? "Health" : "Pause", cx - 162, 58, 3.24 * boss.hp / boss.maxHp, 1)
    }
    if (cli && !boss && view.run.phase === "waves") {
      const remaining = view.level.bugs.length - view.run.nextBug + view.bugs.length
      place("Panel", cx - 90, 14, .5, .76)
      place("BUG", cx - 66, 32, 2)
      glyphs(String(remaining) + "/" + String(view.level.bugs.length), cx - 6, 32, 2)
    }
    const mx = cx - 77, my = height - 117
    place("Map", mx, my)
    function dot(b: { position: Vec }, name: string, scale: number) {
      place(name, mx + 5 + b.position.x * 0.08 - scale * 4, my + 3 + b.position.y * 0.08 - scale * 4, scale)
    }
    if (batch) {
      renderer.save()
      transform(mx + 5, my + 3, 1, 1)
      for (const { position } of view.bugs) batch.buffer.add("Dot", position.x * .08, position.y * .08, 6.8, 6.8)
      batch.map.draw()
      renderer.restore()
    } else for (const bug of view.bugs) dot(bug, "Dot", cli ? 0.85 : 0.4)
    if (boss) dot(boss, "Dot", 1.3)
    dot(p, "Me", 1)
    for (const sign of [-1, 1]) {
      place("Me", cursor.x / ui + sign * 11 - 1.5, cursor.y / ui - 1.5, 0.4)
      place("Me", cursor.x / ui - 1.5, cursor.y / ui + sign * 11 - 1.5, 0.4)
    }
    const title = view.run.phase === "dead" ? "KO" : view.run.phase === "cleared" ? "RISOLTO" : state
    if (title && title !== "PLAY") {
      const cy = height / 2
      const touch = matchMedia("(pointer: coarse)").matches
      const hint = touch ? "TRASCINA PER MUOVERTI" : title === "START" || title === "PAUSA" ? "INVIO O CLIC" : "RIPROVA"
      place("Panel", cx - 180, cy - 55, 1, 1.6)
      place(title, cx - title.length * 10.5, cy - 38, 3.5)
      place(hint, cx - hint.length * 6, cy + 2, 2)
      if (!touch) place("WASD / MOUSE / SPAZIO", cx - 94.5, cy + 30, 1.5)
    }
    renderer.restore()
    renderer.flush()
    rive.resolveAnimationFrame()
  }

  window.addEventListener("pagehide", event => {
    if (event.persisted) return
    renderer.bindContext?.()
    for (const pool of pools.values()) for (const { board, tick } of pool.actors) {
      tick.delete()
      board.delete()
    }
    if (gait) for (const board of gait) board.delete()
    batch?.delete()
    dispenser?.delete()
    for (const board of boards.values()) board.delete()
    matrix.delete()
    renderer.delete()
    for (const file of new Set([actors, arena, labels])) file.unref()
  })
  return { draw, fx, toScreen, toWorld, introMs }
}
