import type { Level } from "../content/levels.ts"
import type { NetView } from "../net/protocol.ts"
import type { Vec } from "../sim/schema.ts"
import type { View } from "../sim/simulation.ts"

// Most entities keep their place in the inspector's arrays. Only build an index
// when a spawn, removal or reordering breaks that correspondence.
function blend<T extends { position: Vec }>(previous: T[], next: T[], key: (item: T) => number, k: number, snap = Infinity): T[] {
  if (!previous.length || !next.length || k === 1) return next
  let byId: Map<number, Vec> | undefined
  return next.map((item, i) => {
    const candidate = previous[i]
    let from: Vec | undefined
    if (candidate && key(candidate) === key(item)) from = candidate.position
    else {
      byId ??= new Map(previous.map(entity => [key(entity), entity.position]))
      from = byId.get(key(item))
    }
    const to = item.position
    if (!from || (from.x === to.x && from.y === to.y)) return item
    // A restart is a teleport. Even the fastest boss normally covers <24 units per network frame.
    if (snap !== Infinity && (to.x - from.x) ** 2 + (to.y - from.y) ** 2 > snap * snap) return item
    return { ...item, position: { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k } }
  })
}

/** Only interpolate positions. Aim, effects, damage and entity membership are current. */
export function interpolateView(previous: NetView, next: NetView, level: Level, slot: number, k: number): View {
  const players = blend(previous.players, next.players, p => p.slot, k)
  return {
    ...next,
    level,
    players,
    player: players.find(p => p.slot === slot) ?? null,
    bugs: blend(previous.bugs, next.bugs, e => e.id, k),
    bosses: blend(previous.bosses, next.bosses, e => e.id, k, 80),
    shots: blend(previous.shots, next.shots, e => e.id, k),
    hostile: blend(previous.hostile, next.hostile, e => e.id, k),
    pickups: blend(previous.pickups, next.pickups, e => e.id, k),
    rockets: blend(previous.rockets, next.rockets, e => e.id, k)
  }
}
