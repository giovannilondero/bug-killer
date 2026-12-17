import type { FileAsset, ImageAsset } from "@rive-app/canvas-advanced"
import type { loadRive } from "./runtime.ts"
import { paintMarkers } from "./markers.ts"
import { tileId } from "./tiles.ts"

// Reserve the original 1024² sheet at the top left. The script addresses
// 128 × 16 cells below it, each with a 4 px horizontal and 1 px vertical gutter.
export function ticketLayout(bugs: readonly { key: string }[]) {
  const slots = new Map<string, number>()
  for (const { key } of bugs) {
    if (slots.size >= 6144) break // 32 columns × 192 rows at 4096²
    if (key.length > 0 && key.length <= 10 && !slots.has(key)) slots.set(key, slots.size)
  }
  const columns = Math.max(8, Math.ceil(slots.size / 192))
  const width = columns * 128
  const height = 1024 + Math.ceil(slots.size / columns) * 16
  return { slots, columns, width, height }
}

type Rive = Awaited<ReturnType<typeof loadRive>>

async function extend(rive: Rive, asset: ImageAsset, bytes: Uint8Array, layout: ReturnType<typeof ticketLayout>) {
  const { slots, columns, width, height } = layout
  const tiles = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }))
  const sheet = new OffscreenCanvas(width, height)
  const g = sheet.getContext("2d")!
  try {
    g.drawImage(tiles, 0, 0)
    paintMarkers(g)
    // Sample the original 6 × 7 pixel font at exactly two texels per pixel.
    g.imageSmoothingEnabled = false
    for (const [key, slot] of slots) {
      let x = slot % columns * 128 + 4
      const y = 1025 + Math.floor(slot / columns) * 16
      for (const c of key) {
        const id = tileId.get(c)
        if (id === undefined) throw new Error("Missing ticket glyph " + c)
        g.drawImage(tiles, id % 8 * 128 + 4, Math.floor(id / 8) * 128 + 4, 120, 120, x, y, 12, 14)
        x += 12
      }
    }
  } finally {
    tiles.close()
  }
  const png = new Uint8Array(await (await sheet.convertToBlob()).arrayBuffer())
  sheet.width = sheet.height = 1
  await new Promise<void>((resolve, reject) => {
    rive.decodeImage(png, image => {
      asset.setRenderImage(image)
      image.unref()
    }, null, ok => ok ? resolve() : reject(new Error("Cannot decode ticket atlas")))
  })
}

export async function loadSwarm(rive: Rive, keys?: readonly { key: string }[]) {
  const bytes = new Uint8Array(await (await fetch(new URL("../../../bench/rive/swarm.riv", import.meta.url))).arrayBuffer())
  if (!keys?.length) return { file: await rive.load(bytes), slots: undefined }
  const layout = ticketLayout(keys)
  let pending: Promise<void> | undefined
  const loader = new rive.CustomFileAssetLoader({
    loadContents(asset: FileAsset, data: Uint8Array) {
      if (!asset.isImage || asset.name !== "tiles") return false
      pending = extend(rive, asset as ImageAsset, data, layout)
      return true
    }
  })
  const file = await rive.load(bytes, loader)
  try {
    if (!pending) throw new Error("Missing sprite sheet in swarm.riv")
    await pending
    return { file, slots: layout.slots }
  } catch (error) {
    file.unref()
    throw error
  }
}
