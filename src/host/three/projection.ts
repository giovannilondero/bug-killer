import type { OrthographicCamera } from "three"

// Lean the upper parts of the models towards the top edge of the screen.
// Projection on the playfield stays exactly 1:1 with the HUD and hit tests.
export const LEAN = .22
export const FLOOR_Z = -1

export function projectArena(camera: OrthographicCamera, left: number, top: number, width: number, height: number) {
  camera.position.set(left + width / 2, -top - height / 2, 600)
  camera.left = -width / 2
  camera.right = width / 2
  camera.top = height / 2
  camera.bottom = -height / 2
  camera.updateProjectionMatrix()
  const e = camera.projectionMatrix.elements
  e[9] = e[5] * LEAN
  e[13] = e[9] * camera.position.z
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
