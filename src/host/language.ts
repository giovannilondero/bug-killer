import { defaultLocale, isLocale, text } from "../content/i18n.ts"
import type { Locale, Strings } from "../content/i18n.ts"
import { read, write } from "./storage.ts"

const STORAGE_KEY = "bugkiller:lang"

/** `?lang=it` wins, then the last choice, then English. */
const initial = (): Locale => {
  const fromUrl = new URLSearchParams(location.search).get("lang")
  if (isLocale(fromUrl)) return fromUrl
  const saved = read(STORAGE_KEY)
  return isLocale(saved) ? saved : defaultLocale
}

let choice = initial()
let run: Locale | null = null
document.documentElement.lang = choice

export const locale = (): Locale => run ?? choice

/** The strings for the current language: read it at draw time, not once. */
export const t = (): Strings => text[locale()]

export const setLocale = (next: Locale) => {
  choice = next
  document.documentElement.lang = locale()
  write(STORAGE_KEY, next)
}

/** The team's language lasts through the results. Only the player's own choice is saved. */
export const setRunLocale = (next: Locale | null) => {
  run = next
  document.documentElement.lang = locale()
}

export const formatNumber = (n: number): string => n.toLocaleString(t().tag)
