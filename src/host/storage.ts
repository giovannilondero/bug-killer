/**
 * What this browser remembers between visits, wherever it can. Storage may be
 * blocked (private windows, embedded frames, some policies) or full: the game
 * plays on, and what could not be saved lasts until the tab closes.
 */
import { browserStorage } from "./audio-mix.ts"
import type { LevelStorage } from "./audio-mix.ts"

/** `open` hands over the storage each time it is needed: `localStorage`, or a stand-in in tests. It may throw. */
export const makeStore = (open: () => LevelStorage | null) => {
  /** The values that did not reach storage, until a later write of the same key does. */
  const unsaved = new Map<string, string>()
  let failing = false

  /** What storage itself holds, another tab's writes included: `null` when it is blocked or unreadable. */
  const readStored = (key: string): string | null => {
    try {
      return open()?.getItem(key) ?? null
    } catch {
      return null
    }
  }
  return {
    readStored,
    /** The last value written here if it could not be saved, what storage holds otherwise. */
    read: (key: string): string | null => unsaved.get(key) ?? readStored(key),
    write: (key: string, value: string): void => {
      try {
        const storage = open()
        if (!storage) throw new Error("no storage")
        storage.setItem(key, value)
        unsaved.delete(key)
        failing = false
      } catch {
        unsaved.set(key, value)
        failing = true
      }
    },
    /** Whether the last write failed to reach storage: what is won now would be lost with the tab. */
    savingFails: (): boolean => failing
  }
}

export const { read, readStored, write, savingFails } = makeStore(browserStorage)
