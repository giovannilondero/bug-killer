import { tileId } from "./tiles.ts"

// sprites.luau reads ten ASCII bytes per quad. Base 96 keeps every byte in
// 32..127, including across the JS → UTF-8 → Luau string boundary.
const stride = 10
export class SpriteCommands {
  private bytes = new Uint8Array(4096 * stride)
  private decoder = new TextDecoder()
  count = 0

  private pair(offset: number, value: number) {
    const n = Math.min(9215, Math.max(0, Math.round(value)))
    this.bytes[offset] = 32 + Math.floor(n / 96)
    this.bytes[offset + 1] = 32 + n % 96
  }

  private start(x: number, y: number) {
    const offset = this.count * stride
    if (offset === this.bytes.length) {
      const larger = new Uint8Array(offset * 2)
      larger.set(this.bytes)
      this.bytes = larger
    }
    this.pair(offset, (x + 128) * 4)
    this.pair(offset + 2, (y + 128) * 4)
    this.count++
    return offset
  }

  ticket(slot: number, length: number, x: number, y: number) {
    if (slot < 0 || slot >= 9216 || length < 1 || length > 10) throw new Error("Invalid ticket record")
    const offset = this.start(x, y)
    this.pair(offset + 4, slot)
    this.pair(offset + 6, length)
    this.bytes[offset + 8] = 32
    this.bytes[offset + 9] = 32 + 64
  }

  add(tile: number | string, x: number, y: number, w: number, h: number, angle = 0) {
    const id = typeof tile === "number" ? tile : tileId.get(tile)
    if (id === undefined || id < 0 || id >= 64) throw new Error("Missing atlas tile " + tile)
    const offset = this.start(x, y)
    this.pair(offset + 4, w * 32)
    this.pair(offset + 6, h * 32)
    this.bytes[offset + 8] = 32 + (Math.round(angle * 48 / Math.PI) % 96 + 96) % 96
    this.bytes[offset + 9] = 32 + id
  }

  take() {
    const data = this.decoder.decode(this.bytes.subarray(0, this.count * stride))
    this.count = 0
    return data
  }
}
