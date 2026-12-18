import { Group, Mesh, MeshStandardMaterial, MeshPhongMaterial } from "three"
import type { Scene, Vector3, WebGLRenderer } from "three"
import { createBossShadows } from "./boss-shadows.ts"
import type { BossPattern } from "../../content/levels.ts"
import type { BossModel } from "./boss-model.ts"
import type { WorldFrame } from "./frame.ts"
import { LEAN } from "./projection.ts"
import { createBaku, loadBaku } from "./baku.ts"
import { batchParts } from "./kit.ts"
import { createBoss as dispenser } from "./boss-dispenser.ts"
import { createBoss as crash } from "./boss-crash.ts"
import { createBoss as twoFactor } from "./boss-twoFactor.ts"
import { createBoss as undefinedBoss } from "./boss-undefined.ts"
import { createBoss as mergeConflict } from "./boss-mergeConflict.ts"
import { createBoss as raceCondition } from "./boss-raceCondition.ts"
import { createBoss as infiniteLoop } from "./boss-infiniteLoop.ts"
import { createBoss as stackOverflow } from "./boss-stackOverflow.ts"

export const factories = {
  dispenser, crash, twoFactor, undefined: undefinedBoss, mergeConflict, raceCondition, infiniteLoop, stackOverflow
} satisfies Record<BossPattern, () => BossModel>

function build(pattern: BossPattern, baku?: BossModel) {
  const model = baku ?? factories[pattern]()
  if (!baku) batchParts(model.group)
  const root = new Group()
  // Flash the alloy itself. Eyes and other emissive combat tells stay legible.
  const metal = new Set<MeshStandardMaterial | MeshPhongMaterial>()
  model.group.traverse(part => {
    if (part instanceof Mesh && (part.material instanceof MeshStandardMaterial || part.material instanceof MeshPhongMaterial)
        && part.material.emissive.getHex() === 0) metal.add(part.material)
  })
  root.add(model.group)
  return { root, model, metal, variant: baku ? "baku" : "classic" }
}

export function createBosses(scene: Scene, useBaku: boolean, renderer: WebGLRenderer, key: Vector3) {
  const shadows = createBossShadows(scene, renderer, key)
  type Pool = ReturnType<typeof build>[]
  const pools = new Map<BossPattern, Pool>()
  const pending = new Map<BossPattern, Promise<void>>()
  let disposed = false

  // Build both bodies before the split. A partially loaded rig never enters the scene.
  function install(pattern: BossPattern, asset?: Awaited<ReturnType<typeof loadBaku>>) {
    const count = pattern === "mergeConflict" || pattern === "raceCondition" ? 2 : 1
    const pool = Array.from({ length: count }, () => build(pattern, asset && createBaku(pattern, asset)))
    for (const { root } of pool) {
      root.visible = false
      scene.add(root)
    }
    pools.set(pattern, pool)
    return pool
  }

  function preload(pattern: BossPattern) {
    if (pending.has(pattern)) return pending.get(pattern)
    if (pools.has(pattern)) return
    if (!useBaku) {
      install(pattern)
      return
    }
    const loading = loadBaku(pattern).then(asset => {
      if (!disposed) install(pattern, asset)
    }).catch(error => {
      console.warn(`Cannot load ${pattern}, using classic model`, error)
      if (!disposed && !pools.has(pattern)) install(pattern)
    }).finally(() => pending.delete(pattern))
    pending.set(pattern, loading)
    return loading
  }

  // A late join can see the boss before the download completes. Keep that
  // encounter on the original rig, then use the loaded pool on subsequent runs.
  let active: Pool | undefined
  let current: BossPattern | undefined
  function prepare(pattern: BossPattern) {
    return (pools.get(pattern) ?? install(pattern))[0]!
  }
  function update(frame: WorldFrame) {
    const { view, time } = frame
    shadows.begin()
    if (active) for (const { root } of active) root.visible = false
    const pattern = view.bosses[0]?.pattern
    if (pattern !== current) {
      current = pattern
      active = undefined
      if (pattern) {
        preload(pattern)
        active = pools.get(pattern) ?? install(pattern)
      }
    }
    if (!active) return
    for (const [i, boss] of view.bosses.entries()) {
      const { model, metal, root } = active[i]!
      root.visible = true
      root.position.set(boss.position.x, -boss.position.y - LEAN * (3 + (model.centerZ ?? 22) * boss.radius / 50), 3)
      root.scale.setScalar(boss.radius / 50)
      for (const m of metal) m.emissive.setScalar(Math.min(.14, Math.max(0, boss.hitFlash) * 1.9))
      model.update(boss, time)
      shadows.cast(root, frame)
    }
  }
  return {
    update, prepare, preload,
    warmShadow: (pattern: BossPattern) => shadows.warm(prepare(pattern).model.group),
    get variant() { return active?.[0]?.variant },
    dispose() {
      disposed = true
      shadows.dispose()
    }
  }
}
