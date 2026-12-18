import { DataTexture, LinearFilter, MeshBasicMaterial } from "three"

// One soft footprint for an entire instanced swarm or pilot pool. The centre
// anchors the feet while the outer lobe fades smoothly to a transparent edge.
export function contactShadow(opacity: number) {
  const size = 64
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + .5) * 2 / size - 1
      const dy = (y + .5) * 2 / size - 1
      const t = Math.max(0, 1 - dx * dx - dy * dy)
      const i = (y * size + x) * 4
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255
      pixels[i + 3] = Math.round(255 * t * t * (.66 + .34 * t ** 5))
    }
  }
  const map = new DataTexture(pixels, size, size)
  map.minFilter = map.magFilter = LinearFilter
  map.needsUpdate = true
  return new MeshBasicMaterial({ color: 0x01030a, map, transparent: true, opacity, depthWrite: false })
}
