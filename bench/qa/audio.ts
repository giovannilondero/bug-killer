// Render a dense boss fight through Chromium's real Web Audio nodes on the dev server.
import assert from "node:assert/strict"
import { base, errors, launch, watch } from "./browser.ts"

const browser = await launch()
try {
  const page = watch(await browser.newPage(), "audio")
  await page.goto(base)
  const result = await page.evaluate(async () => {
    const modulePath = "/src/host/audio.ts"
    const { makeAudio } = await import(modulePath) as typeof import("../../src/host/audio.ts")
    const ctx = new OfflineAudioContext(2, 48000 * 4, 48000)
    const resume = ctx.resume.bind(ctx)
    // Browser unlock requests must not accidentally advance the offline clock.
    Object.defineProperty(ctx, "resume", { value: async () => {} })
    Object.defineProperty(window, "AudioContext", { value: function () { return ctx } })
    // Advance the sequencer at audio time rather than waiting on a wall clock.
    let schedule: () => void = () => {}
    Object.defineProperty(window, "setInterval", { value: (callback: () => void) => {
      schedule = callback
      return 0
    } })
    const audio = makeAudio()
    audio.setMusicVolume(1)
    audio.setEffectsVolume(1)
    audio.music("boss")
    audio.unlock()
    const stops = Array.from({ length: 79 }, (_, i) => ctx.suspend((i + 1) / 20))
    const rendered = ctx.startRendering()
    for (const [i, stop] of stops.entries()) {
      await stop
      schedule()
      if (i >= 10 && i < 60) {
        audio.shoot("flameWar")
        audio.shoot("pairProgramming")
        audio.shoot("pushForce")
        for (let n = 0; n < 50; n++) audio.hit()
        audio.kill(i)
        if (i === 40) {
          audio.bomb()
          audio.hurt()
          audio.explosion()
          audio.bossDown()
        }
      }
      await resume()
    }
    const buffer = await rendered
    audio.music(null)
    return [0, 1].map(channel => {
      const samples = buffer.getChannelData(channel)
      let peak = 0, music = 0, fight = 0
      for (const [i, sample] of samples.entries()) {
        peak = Math.max(peak, Math.abs(sample))
        if (i < 24000) music += sample * sample
        else if (i < 144000) fight += sample * sample
      }
      return { peak, musicRms: Math.sqrt(music / 24000), fightRms: Math.sqrt(fight / 120000) }
    })
  })
  console.table(result)
  assert.deepEqual(errors, [])
  for (const { peak, musicRms, fightRms } of result) {
    assert.ok(peak < 1 && musicRms > 0.001 && fightRms > 0.001)
  }
} finally {
  await browser.close()
}
