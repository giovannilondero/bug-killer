import { BoxGeometry, CircleGeometry, Color, CylinderGeometry, Group, IcosahedronGeometry, SphereGeometry, TorusGeometry } from "three"
import type { MeshBasicMaterial } from "three"
import type { Boss, BossModel } from "./boss-model.ts"
import type { Placement } from "./twins.ts"
import { faceted, flatten, fuse, glow, group, put, rageOf, rounded, standard, TWIN_PALETTE as P } from "./twins.ts"

/**
 * Merge Conflict: a round armored head split down the middle by a gold zipper,
 * "ours" (green core and LED) on the left, "theirs" (red) on the right. Whole,
 * the halves tug at the zipper; split, each boss shows only its own half with
 * a torn, sparking seam turned toward the viewer.
 */

const R = 46
const SQUASH_Y = 0.92
const SQUASH_Z = 0.62
const CENTER_Z = 28

/** Height of the shell's front surface above (x, y). */
const surf = (x: number, y: number): number => CENTER_Z + SQUASH_Z * Math.sqrt(Math.max(0, R * R - x * x - (y / SQUASH_Y) ** 2))

const SIDE_COLOR = { ours: 0x7ee787, theirs: 0xff7b72 } as const

interface Half {
  root: Group
  eye: Group
  torn: Group
  sparks: Group
  light: MeshBasicMaterial
  halo: MeshBasicMaterial
  base: Color
}

const buildHalf = (parent: Group, s: -1 | 1): Half => {
  const root = group(parent)
  const titanium = standard(P.titanium, 0.5, 0.32)
  const ice = standard(P.ice, 0.6, 0.3)
  const steel = standard(P.steel, 0.7, 0.35)
  const ink = standard(P.ink, 0.3, 0.6)
  const gold = standard(P.gold, 0.9, 0.25)
  const goldDark = standard(P.goldDark, 0.8, 0.4)
  const orange = glow(P.orange)
  const rivet = new IcosahedronGeometry(1.5, 0)

  // The faceted shell: half a squashed sphere, open at the seam.
  const phiStart = s < 0 ? -Math.PI / 2 : Math.PI / 2
  put(root, faceted(new SphereGeometry(R, 12, 9, phiStart, Math.PI)), titanium, { z: CENTER_Z, sy: SQUASH_Y, sz: SQUASH_Z })
  // The inner wall, seen only once the halves come apart.
  put(root, new CylinderGeometry(R - 1, R - 1, 2, 18), ink, { x: s * 1, z: CENTER_Z, rz: Math.PI / 2, sx: SQUASH_Y, sz: SQUASH_Z })

  // Zipper: tape and interlocking teeth, alternating between the halves.
  for (let i = 0; i < 15; i++) {
    const y = -38 + i * 5.6
    const z = surf(3, y)
    put(root, new BoxGeometry(4.5, 5.8, 2), goldDark, { x: s * 4.5, y, z: z - 0.4 })
    if (i % 2 === (s < 0 ? 0 : 1)) put(root, rounded(7, 3.6, 3.2, 0.9), gold, { x: s * -1.2, y, z: surf(0, y) + 0.6 })
  }

  // Brow and visor with the angry eye slot.
  const slant = s * 0.22
  put(root, rounded(34, 8, 6, 2), steel, { x: s * 19, y: 24, z: surf(19, 24) + 1, rz: slant })
  put(root, rounded(30, 13, 5, 2), ink, { x: s * 19, y: 13, z: surf(19, 13) - 0.5, rz: slant })
  const eye = group(root, s * 19, 13, surf(19, 13) + 2)
  eye.rotation.z = slant
  put(eye, rounded(22, 6, 2, 0.9), glow(0xffd23a))
  put(eye, new BoxGeometry(6, 1.6, 0.6), glow(P.white), { x: s * -6, y: 1.2, z: 1.1 })

  // The power core: a steel ring round a side-colored light.
  const base = new Color(s < 0 ? SIDE_COLOR.ours : SIDE_COLOR.theirs)
  const light = glow(base.clone())
  const halo = glow(base.clone(), 0.35, true)
  const coreZ = surf(17, -8)
  put(root, new CylinderGeometry(11.5, 11.5, 4, 18), ink, { x: s * 17, y: -8, z: coreZ - 2.5, rx: Math.PI / 2 })
  put(root, new TorusGeometry(10, 3.2, 8, 20), ice, { x: s * 17, y: -8, z: coreZ })
  put(root, new SphereGeometry(1.8, 6, 4), glow(P.white), { x: s * 17 - 3, y: -5, z: coreZ + 1.6 })
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    put(root, rivet, steel, { x: s * 17 + Math.cos(a) * 10, y: -8 + Math.sin(a) * 10, z: coreZ + 3 })
  }

  // Cheek armor with vent slits.
  const cheek = group(root, s * 36, -6, surf(36, -6) - 2)
  cheek.rotation.y = s * 0.55
  put(cheek, rounded(18, 30, 8, 2.5), ice)
  for (let i = 0; i < 3; i++) put(cheek, new BoxGeometry(11, 2.2, 1), ink, { y: -2 - i * 5, z: 4.1 })
  put(cheek, rivet, steel, { x: s * -5, y: 10, z: 4.2 })

  // Jaw plates glowing warm through their vents.
  const jaw = group(root, s * 18, -30, surf(18, -30) - 1.5)
  jaw.rotation.set(0.5, s * 0.25, 0)
  put(jaw, rounded(30, 16, 6, 2.2), titanium)
  for (let i = 0; i < 3; i++) put(jaw, new BoxGeometry(16, 1.8, 1), orange, { x: s * 2, y: 4 - i * 4, z: 3.1 })
  put(jaw, new BoxGeometry(30, 1.6, 2), orange, { y: -8, z: 1.5 })

  // Crown plate.
  const crown = group(root, s * 20, 32, surf(20, 32) - 2)
  crown.rotation.set(-0.55, s * 0.2, s * -0.15)
  put(crown, rounded(28, 14, 6, 2.2), ice)
  put(crown, rivet, steel, { x: -8, z: 3.3 })
  put(crown, rivet, steel, { x: 8, z: 3.3 })

  // Shoulder armor on the outer flank.
  const shoulder = group(root, s * 46, 2, 24)
  shoulder.rotation.y = s * 1.05
  put(shoulder, rounded(16, 40, 10, 3), steel)
  put(shoulder, new BoxGeometry(14, 2, 1), orange, { y: -18, z: 5.1 })
  put(shoulder, rounded(10, 6, 4, 1.5), standard(P.gunmetal, 0.6, 0.4), { y: 8, z: 5 })

  // Antenna with a side-colored LED.
  const tilt = s * 0.45
  put(root, rounded(10, 7, 6, 1.6), steel, { x: s * 24, y: 36, z: surf(24, 36) + 1, rz: -tilt })
  put(root, new CylinderGeometry(2.2, 2.6, 26, 8), standard(P.gunmetal, 0.8, 0.3), { x: s * 29.7, y: 47.7, z: 32, rz: -tilt })
  put(root, new CylinderGeometry(3.6, 3.6, 3, 8), steel, { x: s * 27.3, y: 42.6, z: 32, rz: -tilt })
  put(root, new CylinderGeometry(3.2, 3.2, 3, 8), steel, { x: s * 32.4, y: 53.2, z: 32, rz: -tilt })
  // Core light and LED share one material, and one draw.
  put(
    root,
    fuse([
      [new CircleGeometry(7.6, 20), { x: s * 17, y: -8, z: coreZ + 0.6 }],
      [new SphereGeometry(5.5, 12, 8), { x: s * 36.5, y: 62, z: 33 }]
    ]),
    light,
    { dynamic: true }
  )
  put(root, new SphereGeometry(10, 12, 8), halo, { x: s * 36.5, y: 62, z: 33, dynamic: true })

  for (const assembly of [cheek, jaw, crown, shoulder]) flatten(root, assembly)

  // The torn seam, shown only once the conflict splits.
  const torn = group(root)
  const shards: Array<readonly [BoxGeometry, Placement]> = [[new BoxGeometry(1.2, 76, 1.5), { x: -s * 0.8, z: CENTER_Z + 6 }]]
  for (let i = 0; i < 9; i++) {
    const y = -36 + i * 9
    shards.push([new BoxGeometry(2.4, 10, 2), { x: -s * (0.8 + (i % 2) * 1.4), y, z: surf(0, y) - 3, rz: (i % 2 ? 1 : -1) * 0.5 }])
  }
  put(torn, fuse(shards), glow(P.orange), { dynamic: true })
  const sparks = group(torn)
  const bits = [0, 1, 2].map((i) => [new BoxGeometry(2.4, 2.4, 2.4), { x: -s * i * 4, y: i * 7 - 6, z: i * 2, rz: i }] as const)
  put(sparks, fuse(bits), glow(0xfff1c0), { dynamic: true })
  torn.visible = false

  return { root, eye, torn, sparks, light, halo, base }
}

export function createBoss(): BossModel {
  const group0 = new Group()
  const body = group(group0)
  const halves = { ours: buildHalf(body, -1), theirs: buildHalf(body, 1) }

  // The zipper slider and its pull tab, riding the seam while whole.
  const slider = group(body, 0, 38, surf(0, 38) + 1)
  const gold = standard(P.gold, 0.9, 0.22)
  put(slider, rounded(11, 9, 5, 1.8), gold)
  put(slider, new BoxGeometry(5, 3, 1.4), standard(P.goldDark, 0.8, 0.4), { y: 1, z: 2.7 })
  const tab = group(slider, 0, -3, 3)
  put(tab, rounded(6, 14, 2.2, 0.9), gold, { y: -7 })
  put(tab, new BoxGeometry(2.6, 6, 1), standard(P.ink, 0.3, 0.6), { y: -9, z: 1 })

  const white = new Color(P.white)
  let shape: "whole" | "ours" | "theirs" | "" = ""

  const update = (boss: Boss, time: number): void => {
    const rage = rageOf(boss.hp, boss.maxHp)
    const next = boss.side ?? "whole"
    if (next !== shape) {
      shape = next
      halves.ours.root.visible = shape !== "theirs"
      halves.theirs.root.visible = shape !== "ours"
      slider.visible = shape === "whole"
      for (const half of [halves.ours, halves.theirs]) {
        half.torn.visible = shape !== "whole"
        half.root.rotation.set(0, 0, 0)
      }
    }

    body.position.y = Math.sin(time * 2.1) * 1.6
    body.position.z = 2 + Math.sin(time * 2.1 + 0.8) * 1.2

    for (const [side, half] of [["ours", halves.ours], ["theirs", halves.theirs]] as const) {
      const s = side === "ours" ? -1 : 1
      const phase = time + (s < 0 ? 0 : 1.7)
      if (shape === "whole") {
        // The two sides tug at the zipper and snap back, harder as it weakens.
        const tug = Math.max(0, Math.sin(time * 2.6 + (s < 0 ? 0 : 0.5))) ** 3
        half.root.position.set(s * (0.6 + tug * (2 + rage * 4)), 0, 0)
        half.root.rotation.z = s * tug * 0.03
      } else {
        // Alone, the half sits centered and turns its torn edge to the viewer.
        const sway = Math.sin(time * 1.7) * 0.05
        half.root.position.set(-s * 21, 0, 9)
        half.root.rotation.set(0, s * 0.24, s * sway)
        // A burst of sparks off the torn seam, somewhere new each time.
        const k = (time * 1.8 + (s < 0 ? 0 : 0.5)) % 1
        const y = -30 + ((Math.floor(time * 1.8 + (s < 0 ? 0 : 0.5)) * 37) % 60)
        half.sparks.position.set(-s * (2 + k * 16), y - k * 12, surf(0, y) + k * 8)
        half.sparks.scale.setScalar(Math.max(0.01, 1 - k))
      }
      // LED and core breathe out of step with the other side.
      const pulse = 0.5 + 0.5 * Math.sin(phase * 4 + rage * time * 6)
      half.light.color.copy(half.base).lerp(white, pulse * 0.35)
      half.halo.opacity = 0.18 + pulse * 0.32
      // A blink every few seconds.
      const blink = (phase * 0.35) % 1 > 0.96 ? 0.15 : 1
      half.eye.scale.set(1, blink, 1)
    }

    tab.rotation.z = Math.sin(time * 3.2) * 0.35
    slider.position.y = 38 - Math.max(0, Math.sin(time * 0.9)) * 3
  }

  return { group: group0, update }
}
