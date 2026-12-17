import { dialRotation } from "../sheet-layout.ts"
import type { Artboard } from "@rive-app/canvas-advanced"
import type { View } from "../../sim/simulation.ts"

export async function loadRive(gl: boolean) {
  const init = gl ? (await import("@rive-app/webgl2-advanced")).default : (await import("@rive-app/canvas-advanced")).default
  const wasm = gl ? (await import("@rive-app/webgl2-advanced/rive.wasm?url")).default : (await import("@rive-app/canvas-advanced/rive.wasm?url")).default
  return init({ locateFile: () => wasm })
}

export function dispenserPose(board: Artboard) {
  const hourglass = board.node("Hourglass")
  return (view: View) => {
    const boss = view.bosses[0]!
    // Turn the glass during the last 400 ms. Horizontal during timeout, upright during flow.
    hourglass.rotation = dialRotation(boss)
  }
}
