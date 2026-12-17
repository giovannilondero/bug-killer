# Glacier renderer and checks

The simulation advances at 60 Hz. Both solo and network play interpolate positions by entity ID. Membership, aim and combat state come from the newest tick. Large boss jumps snap to the destination so Crash never appears in the middle of a teleport.

The orthographic camera projects the floor onto the same coordinates used for aiming, the Canvas overlay and the minimap. Height shifts the tops of meshes upward by 0.22 world units per unit of height. The actor layers offset their origins to keep shot tips and body centres aligned with the simulated positions.

The menu loads Three.js asynchronously. A late download waits until the next safe screen transition. The boss archive borrows the same models and WebGL context. It displays the original portraits on Canvas. The reduced-motion setting disables automatic rotation, camera shake, entrance zoom and the impact scale animation.

## Costs to watch

- The floor texture is baked when the arena changes. Instanced geometry covers the swarm and volleys. Nameplates and health bars use a shared glyph atlas and two draws. Dense crowds switch to simpler geometry. The case with the most enemies may have fewer draw calls.
- The world and HUD start at device pixel ratio capped at 2. Only the world can reduce resolution. The governor samples idle display cadence, skips CPU-heavy windows and tests whether reducing pixels helps. It returns to the best measured setting when further reductions fail. Use `?fixedDpr` to disable these adjustments. The benchmark always uses a fixed resolution.
- Shader compilation and initial GPU uploads can make startup slower than steady play. Include a cold load, a boss entrance, a screen resize and a second run in hardware tests. The synthetic crowd benchmark measures drawing, excluding simulation and networking.

## Repeatable checks

Use Node 26 and pnpm 12. After a frozen install, run the following in the project root.

```sh
pnpm check
node bench/determinism.ts --compare bench/determinism.baseline.json
pnpm build
pnpm exec wrangler deploy --dry-run --outdir .wrangler/dry-run
```

The baseline comes from the original Ritmo 0.14 simulation. It covers the eight campaign sprints, both bonus levels and a three-player run. The script replays each case twice with seed 7 for up to 240 seconds of simulated play. Each second's hash includes the previous hash, every step's view, effects and chat. Investigate the first differing second before replacing any reference data. World snapshots are outside the game's save format. Local storage contains progress and records.

Run `pnpm dev` and leave it running for the browser checks. Set `CHROMIUM_PATH` to a Chromium executable if Playwright's browser is unavailable. Use `BASE_URL` for the game root and `BENCH_URL` for its `/bench/` page when testing a different port.

```sh
node bench/qa/check-game.ts
RENDERER=canvas node bench/qa/check-game.ts
node bench/qa/check-motion.ts
node bench/qa/archive.ts
RENDERER=canvas node bench/qa/archive.ts
node bench/qa/late-load.ts
node bench/qa/context.ts
node bench/qa/soak.ts
```

The game check launches each level, exercises touch and a two-browser room and captures the saved scenes. `node bench/fixtures.ts` regenerates those scenes from the autopilot. Compare screenshots against a previous run of the same renderer with `node bench/shots.ts /tmp/new three /tmp/reference`.

## Hardware measurements

```sh
node bench/run.ts --cpu=1 --repeat=2 --warmup=90 --frames=240 --json=/tmp/glacier.json
node bench/run.ts --cpu=4 --repeat=1 --warmup=90 --frames=180 --json=/tmp/glacier-slow.json
```

Use a hardware-accelerated browser and check the printed GPU name. The first command measures 60, 300, 1,000 and 3,000 enemies at 1280 × 720 CSS pixels and DPR 2. The second slows the browser CPU while keeping the same GPU. The QA scripts accept `HEADLESS=1` and the benchmark accepts `--headless` for software-rendering smoke tests.

Record cold setup and first draw separately. For a 60 Hz target, inspect the 95th percentile frame interval, frames over 25 ms and the CPU and GPU timings. GPU timer availability depends on the browser. The soak test tracks geometry and texture counts over one minute. For Apple Silicon, repeat on the actual device in both Chromium and Safari, using the browser's own performance tools for Safari.

## Local reference run

On Linux with hardware-accelerated Chromium, ANGLE and a Radeon RX 9070 XT, the first command above produced 1,920 measured frames. All four crowds reached the 60 Hz cap. No measured interval exceeded 25 ms. With 3,000 enemies, the 95th percentile was 16.7 ms between frames, 3.8 ms for CPU drawing and 2.36 ms for GPU work. Those timings overlap. A separate one-minute soak held at 28 geometries, 6 textures and 30 draws per frame.

The production build also ran through a short movement and firing sequence on Glacier. The longest interval after the start was 16.8 ms. Loading still had long tasks in the menu, up to 114 ms with fourfold CPU throttling. These figures describe a single desktop configuration. Apple M1 and physical mobile devices remain unmeasured.
