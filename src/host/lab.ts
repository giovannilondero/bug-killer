import type { Level } from "../content/levels.ts"
import type { RunValue } from "../sim/schema.ts"
import type { View } from "../sim/simulation.ts"
import { read, write } from "./storage.ts"

// Simulation time, rounded to centiseconds. Freeze at the result tick,
// excluding the time spent watching the victory or burnout effects.
export function labTime(run: Pick<RunValue, "phase" | "time" | "phaseTime">) {
  const over = run.phase === "cleared" || run.phase === "dead"
  return Math.round((run.time - (over ? run.phaseTime : 0)) * 100)
}

export function stopwatch(ticks: number) {
  const pair = (n: number) => String(n).padStart(2, "0")
  return `${pair(Math.floor(ticks / 6000))}:${pair(Math.floor(ticks / 100) % 60)}.${pair(ticks % 100)}`
}

// Measure the whole encounter, including an unspent second life and any
// defeated twin. Each surviving twin still represents just half the fight.
export function remainingHealth(pieces: View["bosses"]) {
  const fraction = pieces.reduce((total, b) => {
    const left = b.hp / b.maxHp
    if (b.pattern === "twoFactor") return total + (left + (b.phase === 1 ? 1 : 0)) / 2
    if (b.thread) return total + left / 2
    // Merge spends half of its original HP before spawning two half-size pools.
    if (b.pattern === "mergeConflict") return total + (b.side ? left / 3 : (left + 0.5) / 1.5)
    return total + left
  }, 0)
  return Math.min(100, Math.ceil(fraction * 100 - 1e-9))
}

const key = (level: Level, hardcore: boolean) => `bugkiller:lab:${level.boss.pattern}:${hardcore ? "hardcore" : "normal"}`

export function labBest(level: Level, hardcore: boolean): number | null {
  const best = Number(read(key(level, hardcore)))
  return Number.isSafeInteger(best) && best > 0 ? best : null
}

export function finishLab(v: View) {
  const previous = labBest(v.level, v.hardcore)
  const time = labTime(v.run)
  const record = v.level.practice && v.run.phase === "cleared" && time > 0 && (previous === null || time < previous)
  if (record) write(key(v.level, v.hardcore), String(time))
  return { time, record, best: record ? time : previous }
}
