import { CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, MeshPhongMaterial } from "three"
import type { Scene } from "three"
import type { BossPattern } from "../../content/levels.ts"
import type { BossModel } from "./boss-model.ts"
import type { WorldFrame } from "./frame.ts"
import { LEAN } from "./projection.ts"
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

function build(pattern: BossPattern) {
  const model = factories[pattern]()
  batchParts(model.group)
  const root = new Group()
  const shadow = new Mesh(new CircleGeometry(1, 32), new MeshBasicMaterial({
    color: 0x020610, transparent: true, opacity: .58, depthWrite: false
  }))
  shadow.scale.set(53, 47, 1)
  shadow.position.set(2, -6, .1)
  // Flash the alloy itself. Eyes and other emissive combat tells stay legible.
  const metal = new Set<MeshStandardMaterial | MeshPhongMaterial>()
  model.group.traverse(part => {
    if (part instanceof Mesh && (part.material instanceof MeshStandardMaterial || part.material instanceof MeshPhongMaterial)
        && part.material.emissive.getHex() === 0) metal.add(part.material)
  })
  root.add(shadow, model.group)
  return { root, model, metal }
}

export function createBosses(scene: Scene) {
  // At most two bodies (a split boss) per pattern. Reuse across Endless laps.
  const pools = new Map<BossPattern, ReturnType<typeof build>[]>()
  function prepare(pattern: BossPattern, index = 0) {
    let pool = pools.get(pattern)
    if (!pool) {
      pool = []
      pools.set(pattern, pool)
    }
    if (!pool[index]) {
      const rig = build(pattern)
      rig.root.visible = false
      scene.add(rig.root)
      pool[index] = rig
    }
    return pool[index]!
  }
  function update({ view, time }: WorldFrame) {
    for (const pool of pools.values()) for (const { root } of pool) root.visible = false
    for (const boss of view.bosses) {
      const idx = pools.get(boss.pattern)?.[0]?.root.visible ? 1 : 0
      const { model, metal, root } = prepare(boss.pattern, idx)
      root.visible = true
      root.position.set(boss.position.x, -boss.position.y - LEAN * (3 + 22 * boss.radius / 50), 3)
      root.scale.setScalar(boss.radius / 50)
      for (const m of metal) m.emissive.setScalar(Math.min(.14, Math.max(0, boss.hitFlash) * 1.9))
      model.update(boss, time)
    }
  }
  return { update, prepare }
}
