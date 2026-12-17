import { test } from "node:test"
import assert from "node:assert/strict"
import { OrthographicCamera, Vector3 } from "three"
import { LEAN, projectArena } from "../src/host/three/projection.ts"

test("the 3D floor, shot tips and screen shake track HUD coordinates at every zoom", () => {
  const camera = new OrthographicCamera()
  for (const [width, height, scale] of [[844, 390, .5], [1279, 721, .95], [2560, 1440, 1.2]] as const) {
    const left = 271.4 + 8.44 / scale
    const top = -144.3 - 10.71 / scale
    projectArena(camera, left, top, width / scale, height / scale)
    camera.updateMatrixWorld()
    for (const z of [0, 105, 115]) {
      const point = new Vector3(950, -412 - z * LEAN, z)
      const pixel = point.clone().project(camera)
      assert.ok(Math.abs((pixel.x + 1) * width / 2 - (950 - left) * scale) < 1e-8)
      assert.ok(Math.abs((1 - pixel.y) * height / 2 - (412 - top) * scale) < 1e-8)
      assert.ok(pixel.unproject(camera).distanceTo(point) < 1e-8)
    }
  }
})
