import { backlog } from "../content/backlog.ts"
import type { BodyFrame } from "./render-pixi.ts"
import { makeRenderer } from "./render.ts"
import type { Renderer } from "./render.ts"

const webgl = () => {
  const probe = document.createElement("canvas")
  return (probe.getContext("webgl2") ?? probe.getContext("webgl")) !== null
}

/** The foreground canvas owns input and is never handed to a WebGL context in Glacier. */
export const createRenderer = async (canvas: HTMLCanvasElement, tickets: readonly { key: string }[] = backlog): Promise<{ renderer: Renderer; canvas: HTMLCanvasElement }> => {
  const mode = new URLSearchParams(location.search).get("renderer")
  if (!mode || mode === "glacier") {
    const world = document.createElement("canvas")
    world.setAttribute("aria-hidden", "true")
    world.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none"
    canvas.style.position = "fixed"
    canvas.style.inset = "0"
    canvas.before(world)
    try {
      if (!document.createElement("canvas").getContext("webgl2")) throw new Error("WebGL2 unavailable")
      const { makeGlacier } = await import("./glacier.ts")
      const layer = await makeGlacier(world, tickets.length ? tickets : backlog)
      canvas.dataset.renderer = "glacier"
      return { canvas, renderer: makeRenderer(canvas, layer) }
    } catch (error) {
      world.remove()
      console.warn("Glacier unavailable, using the compatibility renderer", error)
    }
  }
  if (mode !== "canvas" && webgl()) {
    let frames: BodyFrame | undefined
    if (mode === "sheet" || mode === "sheet-boss") {
      try {
        frames = await (await import("./sheet.ts")).loadSheet(mode === "sheet-boss")
      } catch (error) {
        console.warn("Sprite sheet unavailable, using the original Pixi artwork", error)
      }
    }
    try {
      const { makePixiRenderer } = await import("./render-pixi.ts")
      const renderer = await makePixiRenderer(canvas, frames)
      if (frames) canvas.dataset.sheet = "loaded"
      canvas.dataset.renderer = "pixi"
      return { renderer, canvas }
    } catch (error) {
      console.warn("WebGL renderer unavailable, drawing with Canvas 2D", error)
      const fresh = canvas.cloneNode() as HTMLCanvasElement
      canvas.replaceWith(fresh)
      canvas = fresh
    }
  }
  canvas.dataset.renderer = "canvas"
  return { renderer: makeRenderer(canvas), canvas }
}
