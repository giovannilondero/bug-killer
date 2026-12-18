import type { Level, LevelId } from "../../content/levels.ts"
import { palettes } from "../palette.ts"

/** What dresses the rim of a level, outside the playfield. */
export type PropKind = "ice" | "crystal" | "pipes" | "racks" | "pods"

export interface ArenaTheme {
  background: string
  grid: string
  /** Glowing seams and strips. */
  accent: string
  /** Hot accents: clamps, hazard chevrons, warning bands. */
  hot: string
  /** Brushed titanium of the frame. */
  metal: string
  /** Shadowy ink of recesses and the deep structure. */
  ink: string
  /** The color of ice and crystals. */
  frost: string
  props: PropKind
  frosty: boolean
  crt: boolean
}

const props: Record<LevelId, PropKind> = {
  glacier: "ice",
  sidequests: "crystal",
  keystone: "crystal",
  foundry: "pipes",
  monorepo: "racks",
  microservices: "pods",
  legacy: "racks",
  production: "pipes",
  endless: "crystal",
  hotdesk: "racks",
  cubicles: "ice"
}

const hot: Partial<Record<LevelId, string>> = {
  foundry: "#ffd23a",
  production: "#ffb02e",
  legacy: "#d8ff5a"
}

export const themeOf = (level: Level): ArenaTheme => {
  const deck = palettes[level.id].deck
  return {
    background: level.theme.background,
    grid: level.theme.grid,
    accent: level.theme.accent,
    hot: hot[level.id] ?? "#ff8a2a",
    metal: level.id === "glacier" ? "#9fc3d8" : "#8fa6b8",
    ink: "#0a1522",
    frost: level.id === "glacier" || level.id === "cubicles" ? "#d6f4ff" : deck,
    props: props[level.id],
    frosty: level.id === "glacier" || level.id === "cubicles",
    crt: level.theme.crt === true
  }
}
