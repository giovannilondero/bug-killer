import type { Audio } from "./audio.ts"
import { t } from "./language.ts"
import { preferences, setPreference, systemMotion } from "./preferences.ts"
import "../settings.css"

export const settingsButton = () => `
  <button type="button" class="settings-toggle" data-settings aria-haspopup="dialog" aria-label="${t().settings.title}" title="${t().settings.title}">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
      <path d="M3 6h3m6 0h9M3 18h9m6 0h3"/><circle cx="9" cy="6" r="3"/><circle cx="15" cy="18" r="3"/>
    </svg>
    <span>${t().settings.title}</span>
  </button>`

// Keep the dialog inside the current screen so a server transition also dismisses it.
export function bindSettings(root: HTMLElement, audio: Audio, toggleMute: () => void) {
  const button = root.querySelector<HTMLButtonElement>("[data-settings]")
  if (!button) return
  button.onclick = () => {
    const s = t().settings
    const dialog = document.createElement("dialog")
    dialog.className = "settings"
    dialog.setAttribute("aria-labelledby", "settings-title")
    const toggle = (id: string, label: string, checked: boolean) =>
      `<label class="option">${label}<input type="checkbox" role="switch" name="${id}" ${checked ? "checked" : ""}></label>`
    const volume = (id: string, label: string, value: number) =>
      `<div class="volume"><label for="${id}">${label}</label><input id="${id}" type="range" min="0" max="100" value="${Math.round(value * 100)}"><output for="${id}">${Math.round(value * 100)}%</output></div>`
    dialog.innerHTML = `
      <header><h2 id="settings-title">${s.title}</h2><button autofocus type="button" aria-label="${t().archive.close}">×</button></header>
      <section>
        ${toggle("sound", s.sound, !audio.isMuted())}
        ${volume("music", s.music, audio.musicVolume())}
        ${volume("effects", s.effects, audio.effectsVolume())}
      </section>
      <section>
        ${toggle("reduce", s.reduce, preferences.reduce)}
        ${toggle("hideHints", s.hideHints, preferences.hideHints)}
        ${toggle("hideTickets", s.hideTickets, preferences.hideTickets)}
      </section>`
    dialog.querySelector("button")!.onclick = () => dialog.close()
    const motion = dialog.querySelector<HTMLInputElement>("[name=reduce]")!
    const syncMotion = () => {
      motion.disabled = !!systemMotion?.matches
      motion.checked = motion.disabled || preferences.reduce
    }
    syncMotion()
    systemMotion?.addEventListener("change", syncMotion)
    dialog.onclose = () => {
      systemMotion?.removeEventListener("change", syncMotion)
      dialog.remove()
    }
    dialog.onkeydown = event => event.stopPropagation()
    const sound = dialog.querySelector<HTMLInputElement>("[name=sound]")!
    sound.onchange = () => { if (sound.checked === audio.isMuted()) toggleMute() }
    for (const id of ["reduce", "hideHints", "hideTickets"] as const) {
      const field = dialog.querySelector<HTMLInputElement>(`[name=${id}]`)!
      field.onchange = () => setPreference(id, field.checked)
    }
    for (const id of ["music", "effects"] as const) {
      const slider = dialog.querySelector<HTMLInputElement>("#" + id)!
      const output = dialog.querySelector<HTMLOutputElement>(`output[for=${id}]`)!
      slider.oninput = () => {
        output.value = slider.value + "%"
        if (id === "music") audio.setMusicVolume(slider.valueAsNumber / 100)
        else audio.setEffectsVolume(slider.valueAsNumber / 100)
      }
      if (id === "effects") slider.onchange = () => audio.pickup()
    }
    root.append(dialog)
    dialog.showModal()
  }
}
