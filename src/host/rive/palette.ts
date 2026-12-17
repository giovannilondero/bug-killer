import type { Artboard, File } from "@rive-app/webgl2-advanced"
import type { Level } from "../../content/levels.ts"
import { palettes } from "../palette.ts"

// Mix the jacket with a highlight or a shadow without changing its hue.
function tint(hex: string, light = 0, alpha = 255) {
  const rgb = parseInt(hex.slice(1), 16)
  const channel = (shift: number) => Math.round(((rgb >> shift) & 255) * (1 - Math.abs(light)) + 255 * Math.max(0, light))
  return ((alpha << 24) | (channel(16) << 16) | (channel(8) << 8) | channel(0)) >>> 0
}

export function bindPalette(file: File, player: Artboard) {
  const deck = file.artboardByName("DeckLight")
  const vm = file.viewModelByName("Palette").defaultInstance()
  player.bindViewModelInstance(vm)
  deck.bindViewModelInstance(vm)
  let active: Level["id"] | undefined
  return {
    deck,
    select(level: Level) {
      if (active === level.id) return
      const { jacket, deck: hue } = palettes[level.id]
      vm.color("light").value = tint(jacket, .4)
      vm.color("jacket").value = tint(jacket)
      vm.color("fold").value = tint(jacket, -.23)
      vm.color("shadow").value = tint(jacket, -.52)
      vm.color("seam").value = tint(jacket, -.62, 165)
      vm.color("glow").value = tint(level.theme.accent)
      vm.color("deck").value = tint(hue)
      player.advance(0)
      deck.advance(0)
      active = level.id
    },
    delete() {
      deck.delete()
      vm.unref()
    }
  }
}
