import type { Phase } from "../sim/schema.ts"

/** A run is over once it is cleared or lost: the simulation never leaves either phase. */
const over = (phase: Phase): boolean => phase === "cleared" || phase === "dead"

/**
 * How a run played alone ended. The world goes on for a moment after the end, while the effects play:
 * bugs still burn, and the score with them. What counts is the first tick the run was over.
 * `decide` says what that tick won, and is asked once per run.
 */
export const makeOutcome = <V extends { readonly run: { readonly phase: Phase } }, D>(decide: (view: V) => D) => {
  let ended: { readonly view: V; readonly decided: D } | null = null
  return {
    /** Shows it every simulation tick, in order. */
    see: (view: V): void => {
      if (!ended && over(view.run.phase)) ended = { view, decided: decide(view) }
    },
    /** The run as it ended and what that won; `null` while it is still being played. */
    ended: () => ended,
    /** Another run begins: nothing of it has been decided. */
    reset: (): void => {
      ended = null
    }
  }
}
