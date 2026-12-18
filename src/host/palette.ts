import type { LevelId } from "../content/levels.ts"

// The deck sets the scene. The parka contrasts with it so the pilot stays
// easy to locate in a swarm. Rotation is for the blue key art in the menu.
export const palettes = {
  glacier:       { deck: "#7fdcff", jacket: "#ff9a3c", rotation: 0 },
  sidequests:    { deck: "#46ec98", jacket: "#ff7fa7", rotation: -55 },
  keystone:      { deck: "#b47bff", jacket: "#9cec36", rotation: 70 },
  foundry:       { deck: "#ff6d26", jacket: "#51efff", rotation: 173 },
  monorepo:      { deck: "#e3b341", jacket: "#729fff", rotation: -152 },
  microservices: { deck: "#19dbca", jacket: "#ff6371", rotation: -21 },
  legacy:        { deck: "#54ff24", jacket: "#ff82e8", rotation: -93 },
  production:    { deck: "#ff254d", jacket: "#5affdc", rotation: 147 },
  endless:       { deck: "#eb65ff", jacket: "#50f97b", rotation: 103 },
  hotdesk:       { deck: "#ff9d42", jacket: "#5ac0ff", rotation: -169 },
  cubicles:      { deck: "#85a7cf", jacket: "#ffbb38", rotation: 23 }
} as const satisfies Record<LevelId, { deck: string; jacket: string; rotation: number }>
