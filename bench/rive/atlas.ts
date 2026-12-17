import { loadRive } from "../../src/host/rive/runtime.ts"
import type { View } from "../../src/sim/simulation.ts"
import type { Artboard, CanvasRendererProxy } from "@rive-app/canvas-advanced"
import { CanvasSource, Rectangle, Texture } from "pixi.js"
import { makePixiRenderer } from "../../src/host/render-pixi.ts"
import type { Renderer } from "../../src/host/render.ts"

const poses = 24
type BossPose = (board: Artboard) => (view: View) => void

/** One off-screen surface, one Pixi upload. The fixture has one boss and N ordinary bodies. */
export async function makeRiveBench(canvas: HTMLCanvasElement, mode: string, count: number, pose?: BossPose): Promise<Renderer> {
  const bossOnly = mode.endsWith("-boss")
  const cached = mode.startsWith("rive-cache")
  const gl = mode.startsWith("rive-gl")
  const size = bossOnly ? 320 : 128
  const cells = cached ? poses : bossOnly ? 1 : count
  const columns = Math.ceil(Math.sqrt(cells))
  const sheet = document.createElement("canvas")
  sheet.width = columns * size
  sheet.height = Math.ceil(cells / columns) * size
  const source = new CanvasSource({ resource: sheet })
  const textures = Array.from({ length: cells }, (_, i) =>
    new Texture({ source, frame: new Rectangle(i % columns * size, Math.floor(i / columns) * size, size, size) })
  )

  const rive = await loadRive(gl)
  const file = await rive.load(new Uint8Array(await (await fetch(new URL("./timeout.riv", import.meta.url))).arrayBuffer()))
  const renderer = rive.makeRenderer(sheet, false)
  const matrix = new rive.Mat2D()
  matrix.xx = matrix.yy = size / 160
  const actors = textures.map(() => {
    const board = file.artboardByName("Timeout")
    const tick = new rive.LinearAnimationInstance(board.animationByName("Tick"), board)
    return { board, tick }
  })
  const updateBoss = pose?.(actors[0]!.board)
  function render(ages: number[], view?: View) {
    if (ages.length !== cells) throw new Error("Unexpected body count for Rive fixture")
    renderer.clear() // beginFrame is missing on the WebGL2 renderer in 2.60.0.
    for (const [i, age] of ages.entries()) {
      const { board, tick } = actors[i]!
      tick.time = age % 1
      tick.advance(0)
      tick.apply(1)
      if (updateBoss && view) updateBoss(view)
      board.advance(0)
      renderer.save()
      matrix.tx = textures[i]!.frame.x
      matrix.ty = textures[i]!.frame.y
      // The Canvas proxy takes six Canvas2D numbers. WebGL takes a Mat2D.
      if (gl) renderer.transform(matrix)
      else (renderer as CanvasRendererProxy).transform(size / 160, 0, 0, size / 160, matrix.tx, matrix.ty)
      board.draw(renderer)
      renderer.restore()
    }
    renderer.flush()
    rive.resolveAnimationFrame()
    source.update()
  }
  if (cached) render(textures.map((_, i) => i / poses))
  const frames = textures.map(texture => ({ texture, radius: size * 50 / 160 }))
  let index = 0
  const pixi = await makePixiRenderer(canvas, (age, look) => {
    if (bossOnly && !look.boss) return undefined
    return frames[cached ? Math.floor(age % 1 * poses) : index++]
  })
  window.addEventListener("pagehide", event => {
    if (event.persisted) return
    for (const { board, tick } of actors) {
      tick.delete()
      board.delete()
    }
    matrix.delete()
    renderer.delete()
    file.unref()
    for (const texture of textures) texture.destroy()
    source.destroy()
  })
  return {
    ...pixi,
    draw(view, cursor, dt) {
      index = 0
      if (!cached) {
        const bodies = bossOnly ? view.bosses : [...view.bugs, ...view.bosses]
        render(bodies.map(b => b.age), view)
      }
      pixi.draw(view, cursor, dt)
      if (!cached && index !== cells) throw new Error("Unexpected number of body sprites")
    }
  }
}
