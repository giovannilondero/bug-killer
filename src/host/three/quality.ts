const target = 1000 / 60
const floor = .625
const step = .125

/** The HUD always stays at the native (capped) pixel ratio. Learn the display
 * period without a game running, then try cheaper world resolutions when the
 * GPU appears to miss frames. Several cuts can be needed to cross a vsync. */
export function resolutionGovernor(displayPeriod = target) {
  const idle: number[] = []
  let period = displayPeriod
  let factor = 1, settled = 1, bestMean = Infinity, bestLate = 90
  let probing = false, recovering = false
  let samples = 0, total = 0, late = 0, busy = 0, skip = 0
  let healthy = 0, cooldown = 0, backoff = 6

  function select(next: number) {
    if (factor !== next) skip = 5 // ignore reallocating the drawing buffer
    factor = next
    healthy = 0
  }

  function reverse() {
    select(settled)
    probing = recovering = false
    cooldown = backoff
    backoff = Math.min(80, backoff * 2)
  }

  function assess(mean: number) {
    const slow = late >= 12
    if (recovering) {
      if (slow) return reverse()
      recovering = false
      settled = factor
    }
    if (cooldown > 0) {
      cooldown--
      return
    }
    if (busy >= 12) {
      // The update and draw submission alone consume the frame budget.
      if (probing) reverse()
      healthy = 0
      return
    }
    if (!slow) {
      settled = factor
      probing = false
      healthy = late < 2 ? healthy + 1 : 0
      if (healthy >= 6 && factor < 1) {
        recovering = true
        select(factor + step)
      }
      return
    }

    healthy = 0
    if (!probing || mean < bestMean * .94 || late < bestLate * .8) {
      settled = factor
      bestMean = mean
      bestLate = late
    }
    if (factor > floor) {
      probing = true
      select(factor - step)
    } else if (probing) {
      reverse()
    }
  }

  return {
    get factor() { return factor },
    get displayPeriod() { return period },
    idle(ms: number) {
      if (ms <= 0 || ms > 100) return
      idle.push(ms)
      if (idle.length === 21) {
        period = Math.max(target, idle.sort((a, b) => a - b)[10]!)
        idle.length = 0
      }
    },
    pause() {
      samples = total = late = busy = 0
      skip = 5
    },
    sample(ms: number, cpuMs: number) {
      if (ms <= 0 || ms > 100) return
      if (skip > 0) { skip--; return }
      total += ms
      if (ms > period * 1.28) late++
      if (cpuMs >= period) busy++
      if (++samples === 90) {
        assess(total / samples)
        samples = total = late = busy = 0
      }
    }
  }
}
