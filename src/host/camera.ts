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

/** In a duel, leave space above the boss for its status bar. Bias toward
 * the pair's centre for twins so the camera never picks a favourite. */
export function duelFocus(pilot: { x: number; y: number }, bosses: ReadonlyArray<{ position: { x: number; y: number } }>, height: number) {
  if (!bosses.length) return pilot
  const centre = bosses.reduce((sum, b) => sum + b.position.y, 0) / bosses.length
  const shift = (centre - pilot.y) * 0.42
  return { x: pilot.x, y: pilot.y + Math.max(-height * 0.19, Math.min(height * 0.14, shift)) }
}
