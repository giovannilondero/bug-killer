import { Group, OrthographicCamera, PointLight, Scene } from "three"
import type { WebGLRenderer } from "three"
import { levels } from "../../content/levels.ts"
import { STACK } from "../../sim/constants.ts"
import type { Boss } from "./boss-model.ts"
import type { createBosses } from "./bosses.ts"

/** Borrow the real rig and the game's GL context while the menu is idle. */
export function createShowcase(renderer: WebGLRenderer, bosses: ReturnType<typeof createBosses>, lights: Scene) {
  const camera = new OrthographicCamera(-100, 100, 100, -100, 1, 900)
  camera.position.z = 400
  const scene = new Scene()
  const pivot = new Group()
  const stage = new Group()
  pivot.add(stage)
  scene.add(pivot)
  for (const light of lights.children) if ("isLight" in light) scene.add(light.clone())

  // Narrow studio lights bring out bevels without lighting the game world.
  const icy = new PointLight(0x54dfff, 5500, 170)
  const kick = new PointLight(0xff8334, 4200, 145)
  kick.position.set(65, -44, 43)
  scene.add(icy, kick)

  return (target: HTMLCanvasElement, index: number, time: number, yaw: number, pitch: number, redraw?: () => void) => {
    const level = levels[index]
    const ctx = target.getContext("2d")
    if (!level || !ctx || !target.clientWidth || !target.clientHeight) return false
    const ratio = Math.min(devicePixelRatio, 2)
    const w = Math.round(target.clientWidth * ratio), h = Math.round(target.clientHeight * ratio)
    if (target.width !== w || target.height !== h) {
      target.width = w
      target.height = h
    }
    const { pattern } = level.boss
    const loading = bosses.preload(pattern)
    if (loading) {
      if (redraw) void loading.then(redraw)
      return false
    }
    const rig = bosses.prepare(pattern)
    if (target.dataset.model !== rig.variant) target.dataset.model = rig.variant
    for (const material of rig.metal) material.emissive.setScalar(0)
    const portion = time % 4.8
    const state: Boss = {
      ...level.boss, id: 0, position: { x: 0, y: 0 }, maxHp: level.boss.hp,
      phase: time % 6 < 3 ? 1 : 2, shield: 0, age: time, hitFlash: 0, statuses: [],
      timer: portion < 3.2 ? 3.2 - portion : 4.8 - portion,
      volley: Math.floor(time / 4.8) * 2 + Number(portion >= 3.2),
      side: null, thread: null, revive: 0, course: time * .24,
      frames: pattern === "stackOverflow" ? STACK.frames : 0
    }
    rig.model.update(state, time)
    // The rack stands taller than the other machines.
    const tall = pattern === "stackOverflow"
    const extent = Math.max(tall ? 114 : 86, 94 * h / w)
    camera.left = -extent * w / h
    camera.right = -camera.left
    camera.top = extent
    camera.bottom = -extent
    camera.updateProjectionMatrix()
    icy.position.set(-61 + 20 * Math.sin(time * .65), 66, 58)
    pivot.rotation.set(pitch - .1, yaw + .17 * Math.sin(time * .67), 0)
    stage.position.set(0, tall ? -42 : -4, -(rig.model.centerZ ?? 24))
    stage.add(rig.model.group)
    try {
      renderer.domElement.style.visibility = "hidden"
      if (renderer.domElement.width !== w || renderer.domElement.height !== h) renderer.setSize(w, h, false)
      renderer.setClearColor(0, 0)
      renderer.render(scene, camera)
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(renderer.domElement, 0, 0)
    } finally {
      rig.root.add(rig.model.group)
      renderer.setClearColor(0x040a14, 1)
    }
    return true
  }
}
