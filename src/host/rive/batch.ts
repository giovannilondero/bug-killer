import type { File, Renderer } from "@rive-app/canvas-advanced"
import type { View } from "../../sim/simulation.ts"
import { SpriteCommands } from "./commands.ts"
import { poses } from "./tiles.ts"

export function makeBatch(file: File, renderer: Renderer, tickets?: ReadonlyMap<string, number> | false) {
  const floor = file.artboardByName("FloorCache")
  floor.advance(0)
  const buffer = new SpriteCommands()
  const model = file.viewModelByName("Batch")
  // The renderer can defer submission until flush. Keep each layer's mesh alive.
  function layer() {
    const board = file.artboardByName("Swarm")
    const vm = model.defaultInstance()
    board.bindViewModelInstance(vm)
    const commands = vm.string("commands")
    const drawn = vm.number("drawn")
    return {
      draw() {
        const count = buffer.count
        if (!count) return
        commands.value = buffer.take()
        drawn.value = -1
        board.advance(0)
        board.draw(renderer)
        if (drawn.value !== count) throw new Error("Rive instance count mismatch: " + drawn.value + "/" + count)
      },
      delete() {
        board.delete()
        vm.unref()
      }
    }
  }
  const swarm = layer(), shots = layer(), sparks = layer(), map = layer()
  return {
    floor, buffer, swarm, shots, sparks, map,
    bug(bug: View["bugs"][number], angle: number, label = true, frozen = false) {
      const { x, y } = bug.position
      const r = bug.radius, size = r * 3.2
      buffer.add(bug.priority, x, y, size, size)
      buffer.add(frozen ? 0 : Math.round(bug.age * 24) % poses, x, y, size, size, angle)
      if (label && tickets !== false) {
        const slot = tickets?.get(bug.key)
        const cy = y - r - 19 + 4.375
        if (slot !== undefined) buffer.ticket(slot, bug.key.length, x, cy)
        else {
          // Unseen keys and long IDs still render correctly without rebuilding the atlas.
          let left = x - bug.key.length * 3.75
          for (const c of bug.key) {
            buffer.add(c, left + 3.75, cy, 7.5, 8.75)
            left += 7.5
          }
        }
      }
      if (bug.hp < bug.maxHp) {
        const width = 2 * r * bug.hp / bug.maxHp
        buffer.add("Track", x, y + r + 8, 2 * r, 4)
        buffer.add("Health", x - r + width / 2, y + r + 8, width, 4)
      }
    },
    delete() {
      for (const group of [swarm, shots, sparks, map]) group.delete()
      floor.delete()
      file.unref()
    }
  }
}
