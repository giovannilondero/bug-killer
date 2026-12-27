import type { ArenaId } from "./content/arenas.ts"
import { bonusLevels, endlessArenas, levelIds, levels } from "./content/levels.ts"
import type { Level, LevelId } from "./content/levels.ts"

/**
 * What this browser has achieved: sprints unlocked, best scores and hardcore badges.
 * Pure data: the host reads and writes it to local storage as JSON.
 */
export interface Progress {
  /** How many sprints can be played, counting from the first: one more than the sprints cleared. */
  readonly unlocked: number
  /** Best solo score per level. */
  readonly best: Readonly<Partial<Record<string, number>>>
  /** Levels cleared in hardcore at least once: a badge on their card. */
  readonly badges: ReadonlyArray<LevelId>
}

export const emptyProgress: Progress = { unlocked: 1, best: {}, badges: [] }

const isLevelId = (id: unknown): id is LevelId => (levelIds as ReadonlyArray<unknown>).includes(id)

const isScore = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0

/** Reads saved progress; anything missing or malformed falls back to a fresh start, and a badge for an unknown level is dropped. */
export const loadProgress = (saved: string | null): Progress => {
  let raw: unknown
  try {
    raw = JSON.parse(saved ?? "null")
  } catch {
    return emptyProgress
  }
  if (typeof raw !== "object" || raw === null) return emptyProgress
  const { unlocked, best, badges } = raw as { unlocked?: unknown; best?: unknown; badges?: unknown }
  return {
    unlocked: typeof unlocked === "number" && Number.isInteger(unlocked) && unlocked >= 1 ? unlocked : 1,
    best: typeof best === "object" && best !== null
      ? Object.fromEntries(Object.entries(best).filter(([, score]) => isScore(score)))
      : {},
    badges: Array.isArray(badges) ? badges.filter(isLevelId) : []
  }
}

/** The JSON the host stores: the same shape older versions wrote, so they keep loading it; badges only once there are some. */
export const saveProgress = (progress: Progress): string => {
  const { badges, ...rest } = progress
  return JSON.stringify(badges.length > 0 ? progress : rest)
}

export const sprintUnlocked = (progress: Progress, index: number): boolean => index < progress.unlocked

export const sprintsCleared = (progress: Progress): number => Math.min(levels.length, progress.unlocked - 1)

export const bestScore = (progress: Progress, level: LevelId): number | undefined => progress.best[level]

export const hardcoreBadge = (progress: Progress, level: LevelId): boolean => progress.badges.includes(level)

/** Which Endless a record belongs to: each combination keeps its own. */
export interface EndlessMode {
  readonly hardcore: boolean
  /** The normal arena when left out. */
  readonly arena?: ArenaId
}

/**
 * Where an Endless record is kept in `best`: plain `endless` for the normal
 * arena without hardcore, as older versions saved it; `endless/small/hardcore` and so on otherwise.
 */
const endlessKey = (mode: EndlessMode): string =>
  ["endless", ...(mode.arena === undefined || mode.arena === "normal" ? [] : [mode.arena]), ...(mode.hardcore ? ["hardcore"] : [])].join("/")

export const endlessBest = (progress: Progress, mode: EndlessMode): number | undefined => progress.best[endlessKey(mode)]

/** How a run ended, as far as progress cares. Only solo runs set records; hardcore is off unless said. */
export interface RunResult {
  readonly score: number
  readonly solo: boolean
  readonly hardcore?: boolean
  /** The arena an Endless run was played in; the normal one unless said. */
  readonly arena?: ArenaId
}

const withBest = (progress: Progress, key: string, score: number): Progress =>
  score > (progress.best[key] ?? 0) ? { ...progress, best: { ...progress.best, [key]: score } } : progress

const withBadge = (progress: Progress, level: LevelId): Progress =>
  progress.badges.includes(level) ? progress : { ...progress, badges: [...progress.badges, level] }

/**
 * Clearing sprint `index` unlocks the next one, solo or together; a solo clear may set the sprint's best score.
 * A hardcore clear also earns the sprint's badge, and unlocks nothing more.
 */
export const clearSprint = (progress: Progress, index: number, run: RunResult): Progress => {
  const unlocked = { ...progress, unlocked: Math.max(progress.unlocked, index + 2) }
  const level = levels[index]
  if (!level) return unlocked
  const badged = run.hardcore === true ? withBadge(unlocked, level.id) : unlocked
  return run.solo ? withBest(badged, level.id, run.score) : badged
}

/** A bonus level opens once the sprint it follows is cleared; it is never needed to go on. */
export const bonusUnlocked = (progress: Progress, level: Level): boolean =>
  level.bonus !== undefined && sprintsCleared(progress) >= level.bonus.after

/** An Endless arena can be picked once the bonus level that opens it is unlocked; the normal one always. */
export const endlessArenaUnlocked = (progress: Progress, arena: ArenaId): boolean => {
  const entry = endlessArenas.find((candidate) => candidate.id === arena)
  if (!entry) return false
  const bonus = bonusLevels.find((level) => level.id === entry.unlockedBy)
  return entry.unlockedBy === undefined || (bonus !== undefined && bonusUnlocked(progress, bonus))
}

/** Clearing a bonus level unlocks nothing: a hardcore clear earns its badge, a solo clear may set its best score. */
export const clearBonus = (progress: Progress, level: Level, run: RunResult): Progress => {
  const badged = run.hardcore === true ? withBadge(progress, level.id) : progress
  return run.solo ? withBest(badged, level.id, run.score) : badged
}

/** An Endless run only ends in defeat: a solo run that beats the best score of its mode is a new record. */
export const endEndless = (progress: Progress, run: RunResult): { readonly progress: Progress; readonly record: boolean } => {
  const key = endlessKey({ hardcore: run.hardcore === true, ...(run.arena === undefined ? {} : { arena: run.arena }) })
  const record = run.solo && run.score > (progress.best[key] ?? 0)
  return { progress: record ? withBest(progress, key, run.score) : progress, record }
}

/**
 * What two records of the same browser hold between them: the furthest sprint, the best of every
 * score and every badge. Each tab keeps its own copy, so the host merges what is stored with what
 * it has before writing; `stored` comes first, and its badges keep their order.
 */
export const mergeProgress = (stored: Progress, mine: Progress): Progress => {
  const best: Record<string, number> = {}
  for (const [key, score] of [...Object.entries(stored.best), ...Object.entries(mine.best)]) {
    if (score !== undefined && score > (best[key] ?? 0)) best[key] = score
  }
  return {
    unlocked: Math.max(stored.unlocked, mine.unlocked),
    best,
    badges: [...stored.badges, ...mine.badges.filter((level) => !stored.badges.includes(level))]
  }
}

/** Every sprint playable, scores untouched: the `?tutti` shortcut for demos and playtests. For deciding what can be played, never for saving. */
export const unlockEverySprint = (progress: Progress): Progress => ({ ...progress, unlocked: Math.max(progress.unlocked, levels.length) })
