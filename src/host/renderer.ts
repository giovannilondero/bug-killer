import { makeRenderer } from "./render.ts"

/** Install controls immediately. The menu does not wait on WebGL or the Three bundle. */
export function createRenderer(canvas: HTMLCanvasElement, benchmark = false) {
  const renderer = makeRenderer(canvas)
  let resume: (() => void) | undefined
  function betweenRuns() {
    resume?.()
    resume = undefined
  }
  const afterPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
  // Yield to input without waiting for the next refresh on browsers that
  // can schedule a continuation. A frame boundary also works on Safari.
  const scheduler = (window as Window & { scheduler?: { yield?(): Promise<void> } }).scheduler
  let slice = performance.now()
  async function checkpoint() {
    // Let clicks and the cover paint between the most expensive constructors.
    if (!benchmark && performance.now() - slice >= 8) {
      await (scheduler?.yield?.() ?? afterPaint())
      slice = performance.now()
    }
    // A slow connection can finish the download during combat. Finish that run
    // on Canvas and resume building the scene at a safe transition.
    if (document.body.dataset.mode === "playing" || document.body.dataset.mode === "paused") {
      canvas.dataset.renderer = "canvas"
      await new Promise<void>(resolve => { resume = resolve })
    }
  }
  async function load() {
    if (new URLSearchParams(location.search).get("renderer") !== "canvas") {
      // Let the browser paint the menu before allocating a GPU context.
      if (!benchmark) {
        await afterPaint()
      }
      const world = document.createElement("canvas")
      world.dataset.world = "three"
      world.setAttribute("aria-hidden", "true")
      world.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none"
      try {
        const context = world.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "high-performance" })
        if (context) {
          const { makeGlacier } = await import("./glacier.ts")
          await checkpoint()
          const layer = await makeGlacier(world, context, checkpoint, benchmark)
          await checkpoint()
          canvas.before(world)
          renderer.attachWorld(layer)
          return
        }
      } catch (error) {
        world.remove()
        console.warn("3D renderer unavailable, using Canvas 2D", error)
      }
    }
    canvas.dataset.renderer = "canvas"
  }
  return { renderer, canvas, ready: load(), betweenRuns }
}
