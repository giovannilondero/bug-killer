import { arenaOf } from "../content/arenas.ts"
import type { View } from "../sim/simulation.ts"
import { hasStatus } from "../sim/statuses.ts"
import type { Camera } from "./camera.ts"
import { makeBatch } from "./rive/batch.ts"
import { coolant } from "./rive/coolant.ts"
import { armorTile, reviewTile } from "./rive/markers.ts"
import { bindPalette } from "./rive/palette.ts"
import { loadRive } from "./rive/runtime.ts"
import { loadSwarm } from "./rive/tickets.ts"

// Keep projection, input, and shake in one place. Both layers receive the same camera.
export async function makeGlacier(surface: HTMLCanvasElement, keys: readonly { key: string }[]) {
  const rive = await loadRive(true)
  const [crew, atlas] = await Promise.all([
    fetch(new URL("../../bench/rive/glacier.riv", import.meta.url)).then(async response =>
      rive.load(new Uint8Array(await response.arrayBuffer()))),
    loadSwarm(rive, keys)
  ])
  const renderer = rive.makeRenderer(surface, false)
  const batch = makeBatch(atlas.file, renderer, atlas.slots)
  const player = crew.artboardByName("Player")
  const palette = bindPalette(crew, player)
  player.advance(0)
  const boss = crew.artboardByName("Dispenser")
  const machine = coolant(rive, boss)
  const matrix = new rive.Mat2D()
  function transform(x: number, y: number, sx: number, sy = sx, radians = 0, origin = 0) {
    const c = Math.cos(radians), s = Math.sin(radians)
    matrix.xx = c * sx
    matrix.xy = s * sx
    matrix.yx = -s * sy
    matrix.yy = c * sy
    matrix.tx = x - (matrix.xx + matrix.yx) * origin
    matrix.ty = y - (matrix.xy + matrix.yy) * origin
    renderer.transform(matrix)
  }
  function finish() {
    renderer.restore()
    renderer.flush()
    rive.resolveAnimationFrame()
  }
  function resize(w: number, h: number) {
    if (surface.width !== w) surface.width = w
    if (surface.height !== h) surface.height = h
  }
  const start = performance.now()
  await machine.start(() => {
    const dpr = Math.min(devicePixelRatio, 2)
    resize(Math.round(surface.clientWidth * dpr), Math.round(surface.clientHeight * dpr))
    renderer.clear()
    renderer.save()
    const size = Math.min(surface.width, surface.height) / 360
    transform(surface.width / 2, surface.height / 2, size, size, 0, 180)
    boss.draw(renderer)
    finish()
  })
  const introMs = performance.now() - start

  // The first flush of an instanced layer can compile shaders and upload the
  // atlas. Exercise both meshes now, before the menu accepts input. Cover this
  // tiny warm-up pass with the real floor in the same frame.
  renderer.clear()
  renderer.save()
  batch.buffer.add(0, 40, 40, 48, 48)
  batch.swarm.draw()
  batch.buffer.add("Shot", 80, 40, 24, 12)
  batch.shots.draw()
  player.draw(renderer)
  palette.deck.advance(0)
  palette.deck.draw(renderer)
  transform(0, 0, surface.width / 1800, surface.height / 1200)
  batch.floor.draw(renderer)
  finish()

  function draw(view: View, camera: Camera, sx: number, sy: number, canvas: HTMLCanvasElement,
                chip: View["bugs"][number] | null, time: number) {
    resize(canvas.width, canvas.height)
    const dpr = canvas.width / Math.max(1, canvas.clientWidth)
    const arena = arenaOf(view.level)
    palette.select(view.level)
    renderer.clear()
    renderer.save()
    transform((sx - camera.x * camera.scale) * dpr, (sy - camera.y * camera.scale) * dpr, camera.scale * dpr)
    renderer.save()
    transform(0, 0, arena.width / 1800, arena.height / 1200)
    batch.floor.draw(renderer)
    if (view.level.id !== "glacier") palette.deck.draw(renderer)
    renderer.restore()
    for (const shot of view.hostile) {
      if (shot.text === "💧") batch.buffer.add("Drop", shot.position.x, shot.position.y, 27, 27)
    }
    const p = view.player
    for (const bug of view.bugs) {
      const { x, y } = bug.position
      const angle = p ? Math.atan2(p.position.y - y, p.position.x - x) : 0
      batch.bug(bug, angle, bug !== chip, hasStatus(bug.statuses, "freeze"))
      const size = bug.radius * 3.2
      if (bug.trait === "armored") batch.buffer.add(armorTile, x, y, size, size)
      if (bug.trait === "reopens") batch.buffer.add(reviewTile, x, y, size, size, bug.age * 2)
    }
    batch.swarm.draw()
    for (const b of view.bosses) {
      if (b.pattern !== "dispenser") continue
      machine.update(b)
      const scale = b.radius / 108
      renderer.save()
      transform(b.position.x, b.position.y, scale, scale, Math.sin(b.age * 2) * 0.06, 180)
      boss.draw(renderer)
      renderer.restore()
    }
    for (const b of view.shots) {
      batch.buffer.add("Shot", b.position.x, b.position.y, 24, 12, Math.atan2(b.velocity.y, b.velocity.x))
    }
    batch.shots.draw()
    function pilot(actor: View["players"][number]) {
      if (actor.hp <= 0 && view.players.length > 1) return
      if (actor.invulnerable > 0 && actor.buffs.unitTest <= 0 && Math.floor(time * 20) % 2 === 0) return
      const { x, y } = actor.position
      renderer.save()
      transform(x, y, .46, .46, Math.atan2(actor.aim.y - y, actor.aim.x - x), 80)
      player.draw(renderer)
      renderer.restore()
    }
    for (const other of view.players) if (other.slot !== p?.slot) pilot(other)
    if (p) pilot(p)
    finish()
  }
  function dispose() {
    renderer.bindContext?.()
    batch.delete()
    machine.delete()
    player.delete()
    palette.delete()
    boss.delete()
    matrix.delete()
    renderer.delete()
    crew.unref()
    surface.remove()
  }
  return { draw, dispose, introMs }
}

export type Glacier = Awaited<ReturnType<typeof makeGlacier>>
