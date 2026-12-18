import type { Group } from "three"
import type { View } from "../../sim/simulation.ts"

export type Boss = View["bosses"][number]

/** Model space is centered at the origin with a 50-unit hit radius and +Y up. */
export interface BossModel {
  group: Group
  /** Height of the hit centre used to compensate for the camera lean. */
  centerZ?: number
  update(boss: Boss, time: number): void
}
