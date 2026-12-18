import { Group } from "three"
import type { Object3D } from "three"
import { STACK } from "../../sim/constants.ts"
import type { Boss, BossModel } from "./boss-model.ts"
import { angryEyes, block, clamp01, dynamic, finalPalette, glow, place, slab, stud } from "./final-parts.ts"

/**
 * Production, the stack overflow: a stepped pyramid of chunky server racks
 * with a frame tower on top, one rack per stack frame still standing. Each
 * share of health lost pops the top frame off and the visor head drops onto
 * the next one; hydraulic arms pump at its sides.
 */

/** Model units: the boss is drawn at a 50-unit radius and scaled to its real one. */
const MODEL_RADIUS = 50
const TOWER_BASE = 40
const EXTRA = STACK.frames - 1
const POP = 0.45
const frameHeight = 12

/** Racks follow the simulation's pitch. The GLB uses one unit per ten model units. */
export function animateStack(frames: Object3D[], head: Object3D, unit = 1) {
  let id = -1
  let standing: number = STACK.frames
  let shownTop: number = STACK.frames
  const popped = Array.from({ length: EXTRA }, () => -1)
  let lastTime = Number.NaN

  return (boss: Boss, time: number) => {
    const reset = !Number.isFinite(lastTime) || time < lastTime || id !== boss.id
    id = boss.id
    const dt = reset ? 0 : Math.min(0.1, time - lastTime)
    lastTime = time
    const count = Math.max(1, Math.min(STACK.frames, boss.frames || 1))
    if (reset) {
      standing = shownTop = count
      popped.fill(-1)
    }
    // A frame popped: start its launch.
    if (count < standing) {
      for (let k = Math.max(1, count); k < standing; k++) popped[k - 1] = time
    } else if (count > standing) {
      for (let k = Math.max(1, standing); k < count; k++) popped[k - 1] = -1
    }
    standing = count
    shownTop += (count - shownTop) * (1 - Math.exp(-dt * 9))

    const worn = 1 - clamp01(boss.hp / Math.max(1, boss.maxHp))
    const rage = 1 + worn * 1.5 + (STACK.frames - count) * 0.12
    // Real frame pitch: the sim stacks frames STACK.frameHeight apart in world units.
    const pitch = (STACK.frameHeight * MODEL_RADIUS) / Math.max(1, boss.radius)
    const sy = pitch / frameHeight

    let swayX = 0
    for (let j = 0; j < EXTRA; j++) {
      const f = frames[j]!
      const sway = Math.sin(time * 1.9 * rage - j * 0.5) * (j + 1) * 0.55
      const baseY = TOWER_BASE + j * pitch
      const alive = j + 1 < count
      const t0 = popped[j]!
      if (alive) {
        f.visible = true
        f.position.set(sway / unit, baseY / unit, 0)
        f.rotation.z = -sway * 0.006
        f.scale.set(1, sy, 1)
        swayX = sway
      } else if (t0 >= 0 && time - t0 < POP) {
        // Launched off the top, spinning and shrinking away.
        const u = (time - t0) / POP
        f.visible = true
        f.position.set(sway + Math.sin(j * 2.3) * 14 * u, baseY + 30 * u, 6 * u).divideScalar(unit)
        f.rotation.z = Math.sin(j * 1.7 + 1) * 1.4 * u
        const s = 1 - u * 0.85
        f.scale.set(s, sy * s, s)
      } else f.visible = false
    }

    const topY = TOWER_BASE + (shownTop - 1) * pitch
    head.position.set(swayX * 1.1, topY + Math.max(0, Math.sin(time * 5)) * 0.6, 0).divideScalar(unit)
    head.rotation.z = Math.sin(time * 1.6) * 0.03
    return rage
  }
}

export function createBoss(): BossModel {
  const p = finalPalette()
  const amber = glow(0xffa53a)
  const ember = glow(0xff6a12)
  const chevronLow = glow(0xff8a1e)
  const chevronHigh = glow(0xff8a1e)
  const eyeMat = glow(0xffc45a)
  const topLeds = glow(0xffb347)

  const group = new Group()
  const body = place(group, new Group())
  const hull = place(body, new Group())

  // ---- Base rack: widest, on dark treads.
  for (const s of [-1, 1] as const) block(hull, p.ink, 30, 8, 14, s * 30, -50, 6, 2.4)
  block(hull, p.steel, 88, 4, 10, 0, -47, 7, 1.2)
  slab(hull, p.navy, [-54, -46, 54, -46, 48, -16, -48, -16], 24, 0, 1.6)
  slab(hull, p.armor, [-50, -43, 50, -43, 45, -19, -45, -19], 2, 24, 1)
  slab(hull, p.glint, [-44, -20.6, 44, -20.6, 43.5, -19.6, -43.5, -19.6], 0.8, 26, 0)
  block(hull, p.ink, 66, 10, 2, 0, -31, 26.2, 2.8)
  for (let k = 0; k < 5; k++) block(hull, amber, 8.5, 4, 1.4, -24 + k * 12, -31, 27.2, 1.6)
  block(hull, ember, 80, 1.4, 1, 0, -45.2, 25, 0.4)
  for (const s of [-1, 1] as const) {
    for (let k = 0; k < 3; k++) block(hull, p.ink, 1.4, 6, 1, s * (41 + k * 2.6), -31, 26.4, 0.3)
    stud(hull, p.steel, 1.6, 1.2, s * 46, -40, 26, 6)
    stud(hull, p.steel, 1.6, 1.2, s * 42, -22, 26, 6)
    block(hull, ember, 2, 12, 1, s * 50.5, -32, 20, 0.4)
  }

  // ---- Middle rack: vents and status strips.
  slab(hull, p.navy, [-45, -18, 45, -18, 40, 15, -40, 15], 30, 0, 1.6)
  slab(hull, p.armor, [-42, -15, 42, -15, 37.5, 12, -37.5, 12], 2, 30, 1)
  slab(hull, p.glint, [-36, 10.6, 36, 10.6, 35.5, 11.6, -35.5, 11.6], 0.8, 32, 0)
  for (const s of [-1, 1] as const) {
    for (let k = 0; k < 3; k++) block(hull, p.ink, 18, 2, 1.2, s * 20, -7 + k * 4.4, 32.2, 0.5)
    stud(hull, p.steel, 1.5, 1.2, s * 36, -11, 32, 6)
    stud(hull, p.steel, 1.5, 1.2, s * 34, 8, 32, 6)
  }
  block(hull, amber, 6, 2, 1, -3.5, -12, 32.4, 0.6)
  block(hull, amber, 6, 2, 1, 3.5, -12, 32.4, 0.6)
  block(hull, ember, 70, 1.2, 1, 0, -16.6, 31, 0.4)

  // ---- Upper rack: the chevron screen.
  slab(hull, p.navy, [-36, 13, 36, 13, 31, TOWER_BASE + 1, -31, TOWER_BASE + 1], 36, 0, 1.6)
  slab(hull, p.armor, [-33, 16, 33, 16, 28.5, TOWER_BASE - 2, -28.5, TOWER_BASE - 2], 2, 36, 1)
  block(hull, p.navy, 38, 20, 2, 0, 27, 38.4, 3)
  block(hull, p.ink, 34, 17, 2, 0, 27, 39.6, 2.6)
  for (const s of [-1, 1] as const) {
    for (let k = 0; k < 3; k++) block(hull, p.ink, 1.2, 9, 1, s * (23 + k * 2.2), 27, 38.4, 0.3)
    stud(hull, p.steel, 1.4, 1.1, s * 28, 19, 38, 6)
  }
  block(hull, ember, 56, 1.2, 1, 0, 14.4, 37, 0.4)
  const chevron = (mat: typeof amber, y: number) =>
    dynamic(slab(hull, mat, [-11, -3, 0, 4, 11, -3, 11, 1.4, 0, 8.4, -11, 1.4], 1.2, 41.4, 0.3, 0, y))
  chevron(chevronLow, 18.6)
  chevron(chevronHigh, 25)

  // ---- Hydraulic arms, pivoting at the middle rack's shoulders.
  const arms: Array<{ arm: Group; fist: Group; s: number }> = []
  for (const s of [-1, 1] as const) {
    const arm = place(body, new Group(), s * 40, 4, 20)
    // Shoulder joint and pipe running out and down.
    stud(arm, p.steel, 6, 8, 0, 0, 4, 12)
    stud(arm, p.ink, 2.6, 1, 0, 0, 12.2, 8)
    block(arm, p.navy, 18, 7, 9, s * 10, -1, 6, 2.6, s * -0.35)
    block(arm, p.steel, 4, 4, 6, s * 4, 6, 8, 1.2)
    block(arm, p.steel, 3, 14, 3, s * 17, 6, 9, 1.2, s * 0.25)
    block(arm, p.frost, 3.2, 14, 3.2, s * 19, -12, 9, 1.4)
    block(arm, p.steel, 5.4, 9, 5.4, s * 19, -4, 9, 1.6)
    const fist = place(arm, new Group(), s * 20, -20, 4)
    block(fist, p.navy, 15, 13, 11, 0, 0, 4, 3)
    block(fist, p.armor, 12.5, 10, 2, 0, 0.6, 9.6, 1.4)
    for (let k = 0; k < 3; k++) block(fist, p.steel, 3.2, 4, 3, -3.6 + k * 3.6, -6.4, 8, 1)
    block(fist, p.frost, 4, 6, 3, s * -7, 1, 7, 1.2)
    block(fist, ember, 1, 7, 1, s * 7.6, 0, 8, 0.3)
    arms.push({ arm, fist, s })
  }

  // ---- The tower: one rack per extra stack frame.
  const frames: Group[] = []
  for (let j = 0; j < EXTRA; j++) {
    const w = 56 - j * 4.5
    const d = 38 + j * 2.4
    const f = place(body, new Group())
    const h = frameHeight - 1.2
    // Casing, faceplate, LED row, rack ears.
    block(f, p.navy, w, h, d, 0, h / 2, d / 2, 2)
    block(f, p.armor, w - 5, h - 3.2, 2, 0, h / 2, d + 0.6, 1)
    block(f, p.ink, w - 18, h - 6.6, 1.4, -4, h / 2, d + 1.9, 1.2)
    for (let k = 0; k < 4; k++) block(f, (k + j) % 3 === 0 ? ember : amber, 3.6, 1.8, 1, -4 - (w - 24) / 2 + 3 + k * ((w - 24) / 4), h / 2, d + 2.4, 0.5)
    block(f, p.glint, w - 10, 0.8, 0.8, 0, h - 1.9, d + 1.8, 0)
    for (const s of [-1, 1] as const) {
      block(f, p.steel, 4, h - 1, 6, s * (w / 2 + 1.2), h / 2, d - 4, 1.2)
      stud(f, p.frost, 1.1, 1, s * (w / 2 - 5), h / 2, d + 1.4, 6)
    }
    block(f, ember, w - 6, 0.9, 1, 0, 0, d - 2, 0.3)
    frames.push(f)
  }

  // ---- Visor head, riding on top of the tower.
  const head = place(body, new Group())
  slab(head, p.navy, [-21, 0, 21, 0, 19, 18, 13, 21, -13, 21, -19, 18], 48, 4, 1.6)
  slab(head, p.armor, [-18, 2.5, 18, 2.5, 16, 16.5, 11, 18.8, -11, 18.8, -16, 16.5], 2, 52, 1)
  block(head, p.ink, 30, 9.5, 2, 0, 9.6, 54.2, 3.4)
  for (const e of angryEyes(head, eyeMat, 4.4, 7.6, 55.2, 9, 5, 1.8, 1.2)) dynamic(e)
  for (const s of [-1, 1] as const) {
    block(head, p.steel, 4, 9, 8, s * 21, 10, 48, 1.4)
    stud(head, p.frost, 1.3, 1, s * 15, 3.6, 54, 6)
  }
  block(head, p.glint, 16, 0.8, 0.8, -1, 17.6, 54.2, 0)
  // Antenna with an orange T-bar on top.
  const antenna = place(head, new Group(), 0, 21, 50)
  block(antenna, p.steel, 2.4, 8, 2.4, 0, 3.6, 0, 0.8)
  block(antenna, p.navy, 6, 2.6, 4, 0, 1, 0, 1)
  dynamic(block(antenna, topLeds, 10, 2.6, 3, 0, 8.6, 0, 0.9))
  dynamic(block(antenna, topLeds, 3, 4.6, 3, 0, 8.6, 0.6, 0.9))

  const tower = animateStack(frames, head)
  return {
    group,
    update(boss, time) {
      const rage = tower(boss, time)
      const worn = 1 - clamp01(boss.hp / Math.max(1, boss.maxHp))
      body.position.set(Math.sin(time * 6.1) * worn * 0.7, Math.abs(Math.sin(time * 2.4 * rage)) * 1.2, 0)
      body.rotation.z = Math.sin(time * 1.3) * 0.015

      // Arms pump in counter-phase, harder when cornered.
      for (const { arm, fist, s } of arms) {
        const ph = Math.sin(time * 3 * rage + (s > 0 ? 0 : 1.6))
        arm.rotation.z = s * (0.06 + ph * 0.12)
        fist.position.y = -20 + ph * 3.5
        fist.rotation.z = s * ph * 0.08
      }

      // Chevrons scroll upward; eyes and antenna throb.
      const beat = (time * 2.2 * rage) % 1
      const lo = beat < 0.5 ? 1 : 0.35
      const hi = beat < 0.5 ? 0.35 : 1
      chevronLow.color.setRGB(lo, 0.25 + lo * 0.4, 0.05 + lo * 0.08)
      chevronHigh.color.setRGB(hi, 0.25 + hi * 0.4, 0.05 + hi * 0.08)
      const glowPulse = 0.75 + 0.25 * Math.sin(time * 5 * rage)
      eyeMat.color.setRGB(1, 0.55 + glowPulse * 0.3, 0.15 + glowPulse * 0.25)
      const blink = (time * 1.4 * rage) % 1 < 0.5
      topLeds.color.setRGB(1, blink ? 0.78 : 0.42, blink ? 0.36 : 0.08)
    }
  }
}
