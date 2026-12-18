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

export async function makeGlacier(surface: HTMLCanvasElement, context: WebGL2RenderingContext, checkpoint: () => Promise<void>) {
  const renderer = new WebGLRenderer({ canvas: surface, context, antialias: true, alpha: true })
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
  const bosses = createBosses(scene)
  const parts: { update(frame: WorldFrame): void; dispose?(): void }[] = [createArena(scene)]
  await checkpoint()
  parts.push(createSwarm(layer(10)), bosses)
  await checkpoint()
  const pilots = createPilots(layer(50))
  parts.push(pilots)
  await checkpoint()
  parts.push(createShots(layer(105), pilots.muzzle), createLabels(layer(115)))
  const showcase = createShowcase(renderer, bosses, scene)
  const adaptive = !location.pathname.startsWith("/bench/") && !new URLSearchParams(location.search).has("fixedDpr")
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
  const stats = { worldMs: 0, calls: 0, triangles: 0, geometries: 0, textures: 0 }
  if (import.meta.env.DEV) Object.assign(window, { __glacierStats: stats })
  let lost = false
  const onLoss = () => { lost = true }
  surface.addEventListener("webglcontextlost", onLoss)

  function upload() {
    pending = false
    const id = generation
    warmBuffers(renderer, scene, camera)
    void uploadsComplete(context).then(() => { if (id === generation) warming = false })
  }
  // Compile once for each encounter. The preview simulation never ticks.
  function prepare(level: Level, loop = 0, current?: View) {
    const rotation = level.endless?.bosses
    const pattern = (rotation?.[loop % rotation.length] ?? level.boss).pattern
    if (lost || prepared.has(pattern)) return
    const first = !prepared.size
    prepared.add(pattern)
    const rig = bosses.prepare(pattern)
    if (pattern === "mergeConflict" || pattern === "raceCondition") bosses.prepare(pattern, 1)
    if (first && !current) {
      const idle = createSimulation({ level, seed: 1, presentation: { fx: () => {}, chat: () => {} } })
      if (!idle.ok) throw new Error("Cannot prepare the arena")
      const frame = { view: idle.value.view(), time: 0, chip: null, left: 0, right: 1800, top: 0, bottom: 1200, scale: 1, pixelRatio: 1 }
      for (const part of parts) part.update(frame)
      projectArena(camera, 0, 0, 1800, 1200)
    }
    if (document.body.dataset.mode !== "intro" && document.body.dataset.mode !== "menu") return
    const id = ++generation
    warming = true
    pending = false
    const compile = async () => {
      // Split building the preview, linking programs and uploading buffers
      // across paints. The dialog shares the context and owns it while open.
      if (!current) await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
      if (lost || id !== generation) return
      await renderer.compileAsync(first ? scene : rig.root, camera, scene)
      if (!lost && id === generation) pending = true
    }
    void compile().catch(onLoss)
  }

  function draw(view: View, follow: Camera, sx: number, sy: number, canvas: HTMLCanvasElement,
                chip: WorldFrame["chip"], time: number) {
    if (lost || context.isContextLost()) throw new Error("WebGL context lost")
    const start = import.meta.env.DEV ? performance.now() : 0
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
    for (const part of parts) part.update(frame)
    prepare(view.level, view.run.loop, view)
    if (pending && !document.querySelector("dialog[open]")) upload()
    renderer.render(scene, camera)
    if (import.meta.env.DEV) {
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
