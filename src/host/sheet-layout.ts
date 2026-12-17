// The last 320px cell holds five small bugs and the dial. Coordinates are atlas pixels.
export const cell = (kind: "boss" | "bug" | "dial", pose = 0) => {
  const size = kind === "boss" ? 320 : 100
  const i = kind === "dial" ? 5 : pose
  const x = (size === 320 ? 0 : 640) + (i % 3) * size
  const y = (size === 320 ? 0 : 320) + Math.floor(i / 3) * size
  return { x, y, size }
}

// Tick swings out and back three times a second. Only the outbound poses need storing.
const cycle = [0, 1, 2, 3, 4, 3, 2, 1]
export const legPose = (age: number) => cycle[Math.round(Math.abs(age) * 24) % cycle.length]!

export const dialRotation = (boss: { timer: number; volley: number }) => {
  const t = Math.min(1, Math.max(0, 1 - boss.timer / 0.4))
  return (boss.volley + t * t * (3 - 2 * t)) * Math.PI / 2
}
