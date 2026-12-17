import * as Random from "@typeonce/ritmo/Random"

import { arenaOf } from "../../content/arenas.ts"
import type { Arena } from "../../content/arenas.ts"
import { DEPLOY, DT, HOMING, PLAYER } from "../constants.ts"
import { centreOf, clampToArena, distanceSquared, nearest, normalize } from "../math.ts"
import { BossRead, BugRead, BugWrite, HostileShotWrite, Moving, PickupWrite, PlayerRead, ShotWrite, standing } from "../queries.ts"
import { Body, Fx, Game, HostileShot, LevelSpec, Pickup, Position, Rng, Rocket, Run, Shot, Velocity, type Vec } from "../schema.ts"
import { speedFactor } from "../statuses.ts"
import { detour } from "../walls.ts"
import { Command, Ops } from "@typeonce/ritmo"
import { matches } from "../matches.ts"

/** Bugs crawl toward the nearest developer still standing; each workflow status moves differently. */
export const BugBrainSystem = Game.System(
  "BugKiller/BugBrain",
  {
    queries: { player: PlayerRead, bugs: BugWrite },
    resources: {
      rng: Game.System.writeResource(Rng),
      run: Game.System.readResource(Run),
      level: Game.System.readResource(LevelSpec)
    },
    events: { fx: Game.System.writeEvent(Fx) }
  },
  ({ queries, resources, events }) => {
    const team = standing(matches(queries.player, PlayerRead))
    const arena = arenaOf(resources.level.get())
    const centre = centreOf(arena)
    const dead = resources.run.get().phase === "dead"
    const random = Random.draw(resources.rng)
    const bugs = matches(queries.bugs, BugWrite)
    const positions = bugs.map((match) => match.data.position.get())

    bugs.forEach((match, index) => {
      const bug = match.data.bug.get()
      const position = positions[index]!
      const age = bug.age + DT
      const target = nearest(position, team) ?? centre

      if (bug.trait === "deploying") {
        // Next to a developer it stops and lights the fuse; once lit, nothing calls it off.
        let fuse = bug.fuse
        const reach = match.data.body.get().radius + PLAYER.radius + DEPLOY.reach
        if (fuse === null && !dead && team.length > 0 && distanceSquared(position, target) < reach ** 2) {
          fuse = DEPLOY.fuse
          events.fx.emit({ type: "fuse", x: position.x, y: position.y })
        }
        if (fuse !== null) {
          match.data.velocity.set({ x: 0, y: 0 })
          match.data.bug.set({ ...bug, age, hitFlash: Math.max(0, bug.hitFlash - DT), fuse: Math.max(0, fuse - DT) })
          return
        }
      }
      // Round the corner of whatever wall stands in the way.
      const goal = detour(arena, position, target, match.data.body.get().radius)
      const toPlayer = normalize({ x: goal.x - position.x, y: goal.y - position.y })
      // Once the developer is gone the bugs wander off: nobody is fixing them anyway.
      const heading = dead ? { x: -toPlayer.x, y: -toPlayer.y } : toPlayer
      const side = { x: -heading.y, y: heading.x }
      const wobble = Ops.sin(age * 5 + index) * 0.35
      let vx = heading.x + side.x * wobble
      let vy = heading.y + side.y * wobble

      if (bug.trait === "jittery" && Math.floor(age * 3) !== Math.floor(bug.age * 3)) {
        const jump = random.range(-1, 1) * 2.4
        vx += side.x * jump
        vy += side.y * jump
      }

      // Keep a little distance from neighbours so a swarm reads as individual tickets.
      const radius = match.data.body.get().radius
      for (let j = 0; j < positions.length; j++) {
        if (j === index) continue
        const other = positions[j]!
        const dx = position.x - other.x
        const dy = position.y - other.y
        const d2 = dx * dx + dy * dy
        const min = radius * 2.1
        if (d2 > 0 && d2 < min * min) {
          const d = Math.sqrt(d2)
          vx += (dx / d) * 0.8
          vy += (dy / d) * 0.8
        }
      }

      const direction = normalize({ x: vx, y: vy })
      const spawnIn = Math.min(1, age / 0.6)
      // Code freeze and friends: a frozen bug does not move at all.
      const speed = bug.speed * spawnIn * speedFactor(bug.statuses, false)
      match.data.velocity.set({ x: direction.x * speed, y: direction.y * speed })
      match.data.bug.set({ ...bug, age, hitFlash: Math.max(0, bug.hitFlash - DT) })
    })
  }
)

/** Integrates every moving thing and keeps bodies inside the arena. */
export const IntegrateSystem = Game.System(
  "BugKiller/Integrate",
  {
    queries: {
      moving: Moving,
      contained: Game.Query({
        selection: { position: Game.Query.write(Position), body: Game.Query.read(Body) },
        without: [Shot, HostileShot, Pickup, Rocket]
      })
    },
    resources: { level: Game.System.readResource(LevelSpec) }
  },
  ({ queries, resources }) => {
    const arena = arenaOf(resources.level.get())
    // Each body moves on its own: batch order does not change the outcome.
    for (const { count, position, velocity } of queries.moving.each()) {
      for (let i = 0; i < count; i++) {
        const p = position[i]!
        const v = velocity[i]!
        position[i] = { x: p.x + v.x * DT, y: p.y + v.y * DT }
      }
    }
    // A developer's step here is `glide` in `motion.ts`, which a browser predicting them replays.
    for (const { count, position, body } of queries.contained.each()) {
      for (let i = 0; i < count; i++) position[i] = clampToArena(position[i]!, body[i]!.radius, arena)
    }
  }
)

const outside = (p: { x: number; y: number }, arena: Arena): boolean =>
  p.x < -40 || p.y < -40 || p.x > arena.width + 40 || p.y > arena.height + 40

/** Shots and pickups expire. */
export const LifetimeSystem = Game.System(
  "BugKiller/Lifetime",
  {
    queries: { shots: ShotWrite, hostile: HostileShotWrite, pickups: PickupWrite },
    resources: { level: Game.System.readResource(LevelSpec) },
    commands: Command.allow(Command.despawns(Shot, HostileShot, Pickup))
  },
  ({ queries, resources, commands }) => {
    const arena = arenaOf(resources.level.get())
    queries.shots.eachById((batch, i) => {
      const shot = batch.shot[i]!
      if (shot.life - DT <= 0 || outside(batch.position[i]!, arena)) {
        commands.despawn(batch.entities[i]!)
      } else {
        batch.shot[i] = { ...shot, life: shot.life - DT }
      }
    })
    queries.hostile.eachById((batch, i) => {
      const shot = batch.shot[i]!
      if (shot.life - DT <= 0 || outside(batch.position[i]!, arena)) {
        commands.despawn(batch.entities[i]!)
      } else {
        batch.shot[i] = { ...shot, life: shot.life - DT }
      }
    })
    queries.pickups.eachById((batch, i) => {
      const pickup = batch.pickup[i]!
      if (pickup.life - DT <= 0) {
        commands.despawn(batch.entities[i]!)
      } else {
        batch.pickup[i] = { ...pickup, life: pickup.life - DT }
      }
    })
  }
)


/** Shots fired with the _strumenti_ bend toward the nearest bug in range. */
export const HomingSystem = Game.System(
  "BugKiller/Homing",
  {
    queries: {
      shots: Game.Query({
        selection: { position: Game.Query.read(Position), velocity: Game.Query.write(Velocity), shot: Game.Query.read(Shot) }
      }),
      bugs: BugRead,
      bosses: BossRead
    }
  },
  ({ queries }) => {
    // Bugs then bosses, each in id order: the first of two equally near targets wins.
    const targets: Array<Vec> = []
    queries.bugs.eachById((batch, i) => {
      targets.push(batch.position[i]!)
    })
    queries.bosses.eachById((batch, i) => {
      targets.push(batch.position[i]!)
    })
    if (targets.length === 0) {
      return
    }
    // Each shot turns on its own: batch order does not change the outcome.
    for (const { count, position, velocity: velocities, shot } of queries.shots.each()) {
      for (let i = 0; i < count; i++) {
        if (!shot[i]!.homing) continue
        const at = position[i]!
        let nearest: { x: number; y: number } | null = null
        let best = HOMING.range ** 2
        for (const target of targets) {
          const d = (target.x - at.x) ** 2 + (target.y - at.y) ** 2
          if (d < best) {
            best = d
            nearest = target
          }
        }
        if (!nearest) continue
        const velocity = velocities[i]!
        const speed = Ops.hypot(velocity.x, velocity.y)
        const heading = Ops.atan2(velocity.y, velocity.x)
        let turn = Ops.atan2(nearest.y - at.y, nearest.x - at.x) - heading
        while (turn > Math.PI) turn -= Math.PI * 2
        while (turn < -Math.PI) turn += Math.PI * 2
        const max = HOMING.turnRate * DT
        const next = heading + Math.max(-max, Math.min(max, turn))
        velocities[i] = { x: Ops.cos(next) * speed, y: Ops.sin(next) * speed }
      }
    }
  }
)
