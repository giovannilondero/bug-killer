import { AnimationClip, AnimationMixer, Color, Group, Mesh, MeshStandardMaterial, OctahedronGeometry } from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import type { GLTF } from "three/addons/loaders/GLTFLoader.js"
import type { BossPattern } from "../../content/levels.ts"
import { RACE, STACK } from "../../sim/constants.ts"
import type { BossModel } from "./boss-model.ts"
import { steerRacer } from "./boss-raceCondition.ts"
import { animateStack } from "./boss-stackOverflow.ts"
import { rageOf } from "./twins.ts"

export function loadBaku(pattern: BossPattern) {
  const url = new URL(`./models/${pattern}.glb`, import.meta.url)
  return new GLTFLoader().loadAsync(url.href)
}

/** The two bodies of a split boss share vertex buffers but flash and move independently. */
export function createBaku(pattern: BossPattern, asset: GLTF): BossModel {
  const group = new Group()
  const body = asset.scene.clone()
  const tower = pattern === "stackOverflow"
  body.scale.setScalar(tower ? 10 : 8.5)
  // Clear the floor through the full bank of a racer and the sway of a tower.
  body.position.z = tower ? 10 : pattern === "mergeConflict" ? 32 : pattern === "raceCondition" ? 46 : 24
  group.add(body)
  const materials = new Map<string, MeshStandardMaterial>()
  body.traverse(node => {
    if (!(node instanceof Mesh)) return
    const source = node.material
    if (!(source instanceof MeshStandardMaterial)) throw new Error(`Invalid material in ${pattern}`)
    if (!materials.has(source.name)) materials.set(source.name, source.clone())
    node.material = materials.get(source.name)!
  })
  const light = (name: string) => {
    const m = materials.get(name)
    if (!m) throw new Error(`Missing ${name} material in ${pattern}`)
    return m
  }

  // Gameplay owns these joints. Keep the baked motion on everything else.
  const driven = new Set<string>()
  const joint = (name: string) => {
    const node = body.getObjectByName(name)
    if (!node) throw new Error(`Missing ${name} in ${pattern}`)
    driven.add(name)
    return node
  }
  const controls = (): BossModel["update"] => {
    switch (pattern) {
      case "dispenser": {
        const glass = joint("Glass")
        const lights = [light("Plasma"), light("Ignition")].map((m, i) => ({
          m, hot: m.color.clone(), cool: new Color(i ? 0x62ffbe : 0x2dffc4)
        }))
        // The spinning markers point down each live stream, including the third below half HP.
        const ring = new Group()
        const tip = new Mesh(new OctahedronGeometry(2.6), light("Ignition"))
        const opposite = tip.clone(), third = tip.clone()
        tip.position.x = 30
        opposite.position.x = -30
        third.position.y = -30
        ring.add(tip, opposite, third)
        ring.position.z = 51
        group.add(ring)
        return boss => {
          const rage = rageOf(boss.hp, boss.maxHp)
          const pouring = boss.volley % 2 === 0
          ring.visible = pouring
          ring.rotation.z = -boss.age * (1.6 + rage)
          third.visible = rage > .5
          const t = Math.max(0, Math.min(1, 1 - boss.timer / .4))
          glass.rotation.z = -(boss.volley + t * t * (3 - 2 * t)) * Math.PI / 2
          const rest = pouring ? 0 : Math.max(0, Math.min(1, boss.timer / .6, (1.6 - boss.timer) * 4))
          for (const { m, hot, cool } of lights) {
            m.color.lerpColors(hot, cool, rest)
            m.emissive.copy(m.color)
          }
        }
      }
      case "twoFactor": {
        const lock = joint("Shackle")
        const glow = light("Plasma")
        const base = glow.color.clone(), hot = new Color(0xff1266)
        const closed = lock.position.y
        return boss => {
          const open = boss.phase === 2 ? Math.min(1, (2.5 - boss.shield) * 3) : 0
          lock.position.y = closed + .385 * open
          lock.rotation.set(0, -.997 * open, .137 * open)
          glow.color.lerpColors(base, hot, open)
          glow.emissive.copy(glow.color)
        }
      }
      case "mergeConflict": {
        const slider = body.getObjectByName("Hull")
        const pull = body.getObjectByName("Pull")
        if (!(slider instanceof Mesh) || !pull) throw new Error("Missing zipper in mergeConflict")
        const halves = [joint("Branch_L"), joint("Branch_R")]
        return (boss, time) => {
          // Hull is the slider mesh and also parents both branches.
          slider.layers.set(boss.side ? 1 : 0)
          pull.visible = !boss.side
          for (const [i, half] of halves.entries()) {
            const sign = i ? 1 : -1
            half.visible = !boss.side || boss.side === (i ? "theirs" : "ours")
            const tug = Math.max(0, Math.sin(time * 2.6 + i * .5)) ** 3
            half.position.x = sign * (boss.side ? -2.35 : .6 * tug)
            half.rotation.set(0, boss.side ? sign * .24 : 0, sign * (boss.side ? .05 * Math.sin(time * 1.7) : .042 * tug))
          }
        }
      }
      case "raceCondition": {
        const steer = steerRacer(body)
        const hand = joint("Hand")
        const paint = [light("Plasma"), light("Arc"), light("Ignition")]
        const white = new Color(0xffffff)
        return (boss, time) => {
          steer(boss, time)
          const left = boss.revive / RACE.window
          hand.rotation.z = left > 0 ? -(1 - left) * 2 * Math.PI : -time * (2.2 + 3 * rageOf(boss.hp, boss.maxHp))
          const pulse = left > 0 ? .25 + .25 * Math.sin(time * 22) : 0
          for (const [i, m] of paint.entries()) {
            m.color.set(boss.color).lerp(white, pulse + i * .16)
            m.emissive.copy(m.color)
          }
        }
      }
      case "infiniteLoop": {
        const rotor = joint("Rotor")
        return (boss, time) => { rotor.rotation.z = -boss.course * 2.2 - time * .35 }
      }
      case "stackOverflow":
        return animateStack(Array.from({ length: STACK.frames - 1 }, (_, i) => joint(`Rack_${i + 1}`)), joint("Helm"), body.scale.x)
      case "crash":
      case "undefined":
        return () => {}
    }
  }
  const update = controls()
  const clip = asset.animations[0]!
  const tracks = clip.tracks.filter(track => !driven.has(track.name.split(".")[0]!))
  const mixer = new AnimationMixer(body)
  mixer.clipAction(new AnimationClip(clip.name, clip.duration, tracks)).play()
  return {
    group,
    centerZ: tower ? 28 : body.position.z,
    update(boss, time) {
      mixer.setTime(time)
      update(boss, time)
    }
  }
}
