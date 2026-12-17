export interface Camera {
  x: number
  y: number
  scale: number
}

/** Follow a target moving linearly between samples. Integrating the exponential
 * response over the whole interval keeps the same path on short and long frames. */
export function followCamera(camera: Camera) {
  let lastX: number | undefined
  let lastY: number | undefined
  return (x: number, y: number, dt: number) => {
    const fromX = lastX ?? x
    const fromY = lastY ?? y
    lastX = x
    lastY = y
    if (dt <= 0) return
    const rate = 8 * dt
    const follow = -Math.expm1(-rate)
    const travel = 1 - follow / rate
    camera.x += (fromX - camera.x) * follow + (x - fromX) * travel
    camera.y += (fromY - camera.y) * follow + (y - fromY) * travel
  }
}
