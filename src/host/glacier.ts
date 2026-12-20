import { DirectionalLight, Group, HemisphereLight, InstancedMesh, Mesh, OrthographicCamera, Scene, Texture, WebGLRenderer } from "three"
import type { Camera } from "./camera.ts"
import { createSimulation } from "../sim/simulation.ts"
import type { View } from "../sim/simulation.ts"
import type { Level } from "../content/levels.ts"
import { createArena } from "./three/arena.ts"
import { createBosses } from "./three/bosses.ts"
import { createLabels } from "./three/labels.ts"
import { createPilots } from "./three/pilots.ts"
import { createShots } from "./three/shots.ts"
import { createSwarm } from "./three/swarm.ts"
import { LEAN, projectArena } from "./three/projection.ts"
import { resolutionGovernor } from "./three/quality.ts"
import { warmBuffers, uploadsComplete } from "./three/warmup.ts"
import { createShowcase } from "./three/showcase.ts"
import type { WorldFrame } from "./three/frame.ts"

export async function makeGlacier(surface: HTMLCanvasElement, context: WebGL2RenderingContext, checkpoint: () => Promise<void>, benchmark = false) {
  const renderer = new WebGLRenderer({ canvas: surface, context, antialias: true, alpha: true })
  renderer.debug.checkShaderErrors = import.meta.env.DEV
  renderer.setClearColor(0x040a14)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 1500)
  const scene = new Scene()
  const key = new DirectionalLight(0xfff6e8, 2.15)
  key.position.set(-350, 450, 650)
  const rim = new DirectionalLight(0x63dfff, 1.15)
  rim.position.set(400, -200, 250)
  scene.add(new HemisphereLight(0xe6f8ff, 0x647294, 1.65), key, rim)

  // Tall actors use depth for separation. Offset their local origin so the
  // center of each model (and especially the tip of a bolt) stays on target.
  function layer(z: number) {
    const group = new Group()
    group.position.y = -z * LEAN
    scene.add(group)
    return group
  }
  const bosses = createBosses(scene, new URLSearchParams(location.search).get("bosses") !== "classic", renderer, key.position)
  const arena = createArena(scene)
  const parts: { update(frame: WorldFrame): void; dispose?(): void }[] = [arena]
  await checkpoint()
  parts.push(await createSwarm(layer(10), checkpoint), bosses)
  await checkpoint()
  const pilots = await createPilots(layer(50), checkpoint)
  parts.push(pilots)
  await checkpoint()
  parts.push(createShots(layer(105), pilots.muzzle), createLabels(layer(115)))
  const showcase = createShowcase(renderer, bosses, scene)
  const adaptive = !benchmark && !new URLSearchParams(location.search).has("fixedDpr")
  let resolution = resolutionGovernor()
  let bufferWidth = 0, bufferHeight = 0
  let pending = false, warming = false
  let generation = 0
  const prepared = new Set<Level["boss"]["pattern"]>()
  function timing(ms: number, cpuMs: number, width: number, height: number) {
    if (!adaptive && !pending) return
    if (width !== bufferWidth || height !== bufferHeight) {
      bufferWidth = width
      bufferHeight = height
      resolution = resolutionGovernor(resolution.displayPeriod)
      resolution.pause()
    }
    if (document.hidden || warming || document.body.dataset.mode !== "playing") {
      resolution.pause()
      if (!document.hidden && document.body.dataset.mode === "menu" && !document.querySelector("dialog[open]")) {
        if (pending && !lost) {
          surface.style.visibility = "hidden"
          upload()
        } else if (!warming) resolution.idle(ms)
      }
    } else resolution.sample(ms, cpuMs)
  }
  const collectStats = import.meta.env.DEV || benchmark
  const stats = { bossModel: bosses.variant, worldMs: 0, calls: 0, triangles: 0, geometries: 0, textures: 0 }
  // Include offscreen shadow passes in the benchmark counters.
  if (collectStats) {
    renderer.info.autoReset = false
    Object.assign(window, { __glacierStats: stats })
  }
  let lost = false
  const onLoss = () => { lost = true }
  surface.addEventListener("webglcontextlost", onLoss)

  function upload() {
    pending = false
    const id = generation
    warmBuffers(renderer, scene, camera)
    void uploadsComplete(context).then(() => {
      if (lost || id !== generation) return
      warming = false
      performance.mark("glacier:warm")
    })
  }
  // Compile once for each encounter. The preview simulation never ticks.
  function prepare(level: Level, loop = 0, current?: View) {
    const rotation = level.endless?.bosses
    const pattern = (rotation?.[loop % rotation.length] ?? level.boss).pattern
    if (lost) return
    // A duel can start while the menu's prefetch is still in flight.
    if (prepared.has(pattern)) return level.practice && !current ? bosses.preload(pattern) : undefined
    const first = !prepared.size
    prepared.add(pattern)
    const loading = bosses.preload(pattern)
    if (document.body.dataset.mode !== "intro" && document.body.dataset.mode !== "menu") return loading
    const id = ++generation
    warming = true
    pending = false
    const compile = async () => {
      // Post-attachment work must never park the renderer on Canvas. If
      // Play wins this race the real frame already supplies the scene.
      const afterPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
      if (first && !current) {
        const idle = createSimulation({ level, seed: 1, presentation: { fx: () => {}, chat: () => {} } })
        if (!idle.ok) throw new Error("Cannot prepare the arena")
        const frame = { view: idle.value.view(), time: 0, chip: null, left: 0, right: 1800, top: 0, bottom: 1200, scale: 1, pixelRatio: 1 }
        await afterPaint()
        if (lost || id !== generation) return
        if (document.body.dataset.mode === "menu") {
          for (const part of parts) part.update(frame)
          projectArena(camera, 0, 0, 1800, 1200)
        }
      }
      if (!current) await afterPaint()
      if (lost || id !== generation) return
      // Start the large floor upload before first use of the shaders.
      if (first && arena.floorTexture) renderer.initTexture(arena.floorTexture)
      await loading
      if (lost || id !== generation) return
      if (first) bosses.warmShadow(pattern)
      await renderer.compileAsync(first ? scene : bosses.prepare(pattern).root, camera, scene)
      if (!lost && id === generation) pending = true
    }
    void compile().catch(onLoss)
    return loading
  }

  function draw(view: View, follow: Camera, sx: number, sy: number, canvas: HTMLCanvasElement,
                chip: WorldFrame["chip"], time: number) {
    if (lost || context.isContextLost()) throw new Error("WebGL context lost")
    const start = collectStats ? performance.now() : 0
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    if (surface.style.visibility) surface.style.visibility = ""
    const factor = resolution.factor
    const w = Math.round(canvas.width * factor), h = Math.round(canvas.height * factor)
    if (surface.width !== w || surface.height !== h) renderer.setSize(w, h, false)
    const scale = follow.scale
    const left = follow.x - sx / scale
    const top = follow.y - sy / scale
    projectArena(camera, left, top, width / scale, height / scale)
    const frame = { view, time, chip, left, top, right: left + width / scale, bottom: top + height / scale, scale, pixelRatio: w / width }
    if (collectStats) renderer.info.reset()
    for (const part of parts) part.update(frame)
    prepare(view.level, view.run.loop, view)
    if (pending && !document.querySelector("dialog[open]")) upload()
    renderer.render(scene, camera)
    if (collectStats) {
      stats.bossModel = bosses.variant
      stats.worldMs = performance.now() - start
      stats.calls = renderer.info.render.calls
      stats.triangles = renderer.info.render.triangles
      stats.geometries = renderer.info.memory.geometries
      stats.textures = renderer.info.memory.textures
    }
  }

  function dispose() {
    lost = true
    surface.removeEventListener("webglcontextlost", onLoss)
    surface.remove()
    for (const part of parts) part.dispose?.()
    const resources = new Set<{ dispose(): void }>()
    scene.traverse(node => {
      if (!(node instanceof Mesh)) return
      if (node instanceof InstancedMesh) resources.add(node)
      resources.add(node.geometry)
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        resources.add(material)
        for (const value of Object.values(material)) if (value instanceof Texture) resources.add(value)
      }
    })
    for (const resource of resources) resource.dispose()
    renderer.dispose()
  }
  function drawModel(...args: Parameters<typeof showcase>) {
    return !lost && !context.isContextLost() && showcase(...args)
  }
  return { draw, drawModel, dispose, prepare, timing }
}

export type Glacier = Awaited<ReturnType<typeof makeGlacier>>
