import type { View } from "../../sim/simulation.ts"

/** Visible limits use simulation coordinates (Y down). Scene positions are (x, -y, z). */
export interface WorldFrame {
  view: View
  time: number
  chip: View["bugs"][number] | null
  left: number
  top: number
  right: number
  bottom: number
  scale: number
  pixelRatio: number
}
