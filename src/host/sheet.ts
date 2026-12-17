import { Rectangle, Texture } from "pixi.js"
import type { BodyFrame } from "./render-pixi.ts"
import { cell, dialRotation, legPose } from "./sheet-layout.ts"
import url from "./bugs.png"

export async function loadSheet(bossOnly: boolean): Promise<BodyFrame> {
  const image = new Image()
  image.src = url
  await image.decode()
  const { source } = Texture.from(image)
  const frame = (kind: Parameters<typeof cell>[0], pose: number) => {
    const { x, y, size } = cell(kind, pose)
    const texture = new Texture({ source, frame: new Rectangle(x, y, size, size) })
    return { texture, radius: size * 50 / 160 }
  }
  const bosses = Array.from({ length: 5 }, (_, i) => frame("boss", i))
  const bugs = Array.from({ length: 5 }, (_, i) => frame("bug", i))
  const dial = frame("dial", 0).texture
  return (age, look, boss) => {
    if (look.boss) {
      if (boss?.pattern !== "dispenser") return
      return { ...bosses[legPose(age)]!, overlay: { texture: dial, offsetX: -18, rotation: dialRotation(boss) } }
    }
    // Preserve the eyes of reopened tickets, armour and icons for non-bug ticket types.
    if (bossOnly || look.reopened || look.trait === "armored" || look.type !== "bug") return
    return bugs[legPose(age)]
  }
}
