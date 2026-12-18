// The OS preference always wins. The additional switch follows the player across runs.
export const systemMotion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null
const read = (key: string) => {
  try { return typeof window !== "undefined" && window.localStorage.getItem("bugkiller:" + key) === "1" }
  catch { return false }
}
export const preferences = {
  reduce: read("reduce"),
  hideHints: read("hideHints"),
  hideTickets: read("hideTickets")
}

export const reducedMotion = {
  get matches() { return preferences.reduce || !!systemMotion?.matches }
}

function syncMotion() {
  document.documentElement.classList.toggle("calm", preferences.reduce)
}
if (typeof document !== "undefined") syncMotion()

export function setPreference(key: keyof typeof preferences, enabled: boolean) {
  preferences[key] = enabled
  try { localStorage.setItem("bugkiller:" + key, enabled ? "1" : "0") }
  catch { /* The preference still applies for this session. */ }
  if (key === "reduce") syncMotion()
}
