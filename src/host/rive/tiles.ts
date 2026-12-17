// One 8 × 8 grid with gutters. The first 12 tiles are samples of the 0.5 s Scuttle cycle.
export const poses = 12
export const symbols = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-./"
export const tiles = ["Lowest", "Low", "Medium", "High", "Highest", "Track", "Health", "Shot", "Drop", "Me", "Dot", ...symbols]
export const tileId = new Map(tiles.map((name, i) => [name, poses + i]))
