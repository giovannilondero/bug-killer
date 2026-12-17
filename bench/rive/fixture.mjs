// Minimal binary primitives used by the local, script-free RIVE v7 fixtures.
// https://github.com/rive-app/rive-runtime/tree/fd92e66463450d45bc924dd215b9b0df0023ad4b/include/rive
export const bytes = []
export function beginFile() {
  bytes.length = 0
  bytes.push(...Buffer.from("RIVE"), 7, 0, 0, 0)
}
beginFile()
export const float = (n) => {
  const b = Buffer.alloc(4)
  b.writeFloatLE(n)
  return [...b]
}
const uint = (n) => n < 128 ? [n] : [(n & 127) | 128, ...uint(n >>> 7)]
export const record = (type, props) => {
  bytes.push(...uint(type))
  for (const [key, v] of Object.entries(props)) {
    const data = typeof v === "string" ? [v.length, ...Buffer.from(v)] : typeof v === "number" ? uint(v) : v
    bytes.push(...uint(Number(key)), ...data)
  }
  bytes.push(0)
}
