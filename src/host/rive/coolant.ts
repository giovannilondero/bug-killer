import type { Artboard } from "@rive-app/canvas-advanced"
import type { View } from "../../sim/simulation.ts"
import { dialRotation } from "../sheet-layout.ts"
import type { loadRive } from "./runtime.ts"

/** One instance for the GLC-37 encounter. The session owns the board and graphics context. */
export function coolant(rive: Awaited<ReturnType<typeof loadRive>>, board: Artboard) {
  const machine = new rive.StateMachineInstance(board.stateMachineByName("Coolant"), board)
  const timeout = machine.input(0).asBool()
  if (timeout.name !== "Timeout") throw new Error("Missing Coolant.Timeout input")
  const hull = board.node("Hull")
  const glass = board.node("Hourglass")
  const damage = board.node("Damage")
  const hover = new rive.LinearAnimationInstance(board.animationByName("Hover"), board)
  let lastAge = -1
  return {
    // The exported file can include Rive's intro. The simulation starts when Hover starts.
    async start(paint: () => void) {
      const initialY = hull.y
      let last = performance.now()
      let activeSeconds = 0
      while (hull.y === initialY) {
        const now = await new Promise<number>(resolve => requestAnimationFrame(resolve))
        // A tab may be hidden mid-intro. A long suspended frame should not time it out.
        const dt = Math.min(0.25, Math.max(0, now - last) / 1000)
        if (!document.hidden) activeSeconds += dt
        machine.advanceAndApply(dt)
        last = now
        paint()
        if (activeSeconds > 15) throw new Error("Glacier did not start its Hover animation")
      }
    },
    update(boss: View["bosses"][number]) {
      const elapsed = boss.age - lastAge
      const seek = lastAge < 0 || elapsed < 0 || elapsed > 0.1
      lastAge = boss.age
      timeout.value = boss.volley % 2 !== 0
      machine.advanceAndApply(0)
      machine.advanceAndApply(seek ? 0.16 : elapsed)
      // Scrubbing back to a snapshot should also restore the pose of both claws.
      hover.time = boss.age % 1.2
      hover.advance(0)
      hover.apply(1)
      glass.rotation = dialRotation(boss)
      damage.scaleX = damage.scaleY = boss.hitFlash > 0 ? 1 : 0
      board.advance(0)
    },
    delete() {
      hover.delete()
      machine.delete()
    }
  }
}
