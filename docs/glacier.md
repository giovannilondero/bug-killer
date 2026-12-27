# Glacier renderer and checks

The simulation advances at 60 Hz. Both solo and network play interpolate positions by entity ID. Membership, aim and combat state come from the newest tick. Large boss jumps snap to the destination so Crash never appears in the middle of a teleport.

The orthographic camera projects the floor onto the same coordinates used for aiming, the Canvas overlay and the minimap. Height shifts the tops of meshes upward by 0.22 world units per unit of height. The actor layers offset their origins to keep shot tips and body centres aligned with the simulated positions.

The menu loads Three.js asynchronously. A late download waits until the next safe screen transition. The boss archive borrows the same models and WebGL context. It displays the original portraits on Canvas. The reduced-motion setting disables automatic rotation, camera shake, entrance zoom and the impact scale animation.

Both renderers share the static floor art in `src/host/arena/`. The light under the local pilot follows the aim direction in Three.js. The solid core of a hostile shot uses the collision radius. Its trail appears after the first observed movement. The HUD fades panels individually when they would obscure an actor or a projectile.

## Costs to watch

- Each visible boss projects its opaque moving parts along the key light into a reusable 128 × 128 mask. The two channels separate low and high parts so the shadow softens with height. A split boss uses a second mask. The benchmark counts both the mask and world passes. Pilots and swarms use soft contact textures. Canvas uses a radial gradient.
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

The Ritmo 0.30 baseline includes safe boss entrances, Crash’s marked restart, shield deflections, target selection and pickups left at full capacity. It covers the eight campaign sprints, both bonus levels and a three-player run. The script replays each case twice with seed 7 for up to 240 seconds of simulated play. Each second's hash includes the previous hash, every step's view, effects and chat. The main hash retains the original Ritmo 0.14 shape of the hurt event. A separate `impacts` hash covers the tick, event index, recipient and incoming direction of each hit. Investigate the first differing second before replacing any reference data. World snapshots are outside the game's save format. Local storage contains progress and records.

Run `pnpm dev` and leave it running for the browser checks. Set `CHROMIUM_PATH` to a Chromium executable if Playwright's browser is unavailable. Use `BASE_URL` for the game root and `BENCH_URL` for its `/bench/` page when testing a different port.

```sh
node bench/qa/check-game.ts
RENDERER=canvas node bench/qa/check-game.ts
node bench/qa/check-motion.ts
node bench/qa/comfort.ts
RENDERER=canvas node bench/qa/comfort.ts
node bench/qa/audio.ts
node bench/qa/archive.ts
RENDERER=canvas node bench/qa/archive.ts
node bench/qa/lab.ts
RENDERER=canvas node bench/qa/lab.ts
node bench/qa/late-load.ts
node bench/qa/context.ts
node bench/qa/behaviour.ts
node bench/qa/soak.ts
```

The behaviour check proves what a player keeps whatever the screen was doing. Most cases play the run server themselves, so a clear takes a message, not a sprint. A sprint cleared together is kept by a guest on any screen. A solo result is settled on the tick the run ends, even when the player pauses and leaves before the results. Two tabs of one browser do not overwrite each other's progress. Blocked or full storage does not stop the game. `?tutti` saves nothing it unlocked. Keys pressed on a briefing or a pause are not the run's first moves, and inputs of a finished run are not sent. A guest whose connection drops gets back into the run by themselves. The cases in `rejoin-real.ts` repeat the reconnection with two browsers and the dev server's own run server. Two of them wait for a hardcore run to be lost, so they take about fifteen seconds each. `node bench/qa/behaviour.ts` uses the game at `BASE_URL`. `pnpm qa:behaviour` needs nothing running: it adds `--serve`, which starts a dev server on a free port and closes it at the end. CI runs it after `pnpm check`, headless and with Canvas (`HEADLESS=1 RENDERER=canvas QA_PATIENCE=3 pnpm qa:behaviour`). `QA_PATIENCE` multiplies every limit on a wait, for a machine that draws several times slower than a desk: a hosted runner takes nine to thirteen minutes for what takes two or three locally.

The cases live in `bench/qa/behaviour/`, one file per subject. Words after the command run only the files and cases whose name contains one of them: `pnpm qa:behaviour presses` runs one file, `pnpm qa:behaviour "paused all through"` one case. A case fails if its page logs an error, or if it takes more than a minute (times `QA_PATIENCE`). A case that causes an error on purpose declares it by pattern: `prove(name, body, { expects: [/WebSocket connection .* failed/] })`. Any other error still fails it. Cases wait for what the page shows, such as a phase, the run's clock or a stored value, and never for a fixed time.

The comfort check exercises double clicks and taps, keyboard focus, saved settings and touch inventory. The audio check uses Chromium’s offline audio context at 48 kHz to measure a boss encounter with overlapping weapons, explosions and damage. It checks for silence and clipping. Listen on speakers and headphones to evaluate the balance.

The game check launches each level, exercises touch and a two-browser room and captures the saved scenes. `node bench/fixtures.ts` regenerates those scenes from the autopilot. Compare screenshots against a previous run of the same renderer with `node bench/shots.ts /tmp/new three /tmp/reference`.

## Boss models

The WebGL renderer preloads the upcoming boss from `src/host/three/models/`. The archive and the arena reuse the same rigs. The animation mixer plays the idle clip while combat controls joints such as the lock, clock, zipper and stack. The original procedural model covers a failed asset load or a late join before the download completes. Use `?bosses=classic` to force the original models for an entire session. Canvas uses its existing sprites.

Compare the same encounter after starting the development server. The benchmark waits for the selected boss, includes loading in setup time and reports the model it actually drew. The command-line runner rejects an unexpected fallback.

```sh
node bench/run.ts --workload=combat --boss=stackOverflow --bosses=classic --cpu=1 --bugs=300
node bench/run.ts --workload=combat --boss=stackOverflow --bosses=baku --cpu=1 --bugs=300
```

The same options work at `/bench/?workload=combat&boss=stackOverflow&bosses=classic&bugs=300`. Choose `dispenser`, `crash`, `twoFactor`, `undefined`, `mergeConflict`, `raceCondition`, `infiniteLoop` or `stackOverflow`. The synthetic scene includes both racing threads, a full stack and an intact merge conflict. It measures sustained drawing with scripted hits. It excludes simulation, networking and the cost of the transition into a split.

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

## Cold startup and combat

The menu yields between batches of model construction once a slice reaches 8 ms. The same check runs during the intro. Mesh construction pauses during live play if the 3D download arrived late. On the first menu preview the floor texture starts uploading before shader warm-up. The local `glacier:warm` performance mark records the end of the warm-up pass after its GPU fence signals. The game sends no measurements.

Run `pnpm build` and `pnpm preview`, then point the startup check at that preview. Each sample starts a new Chromium process, opens the menu, waits for warm-up and enters the first sprint with movement and firing. Times are milliseconds. The blocking figure sums only the portion of each menu task beyond 50 ms.

```sh
BASE_URL=http://localhost:4173/ REPEAT=5 node bench/qa/startup.ts
```

On the Linux desktop above, five cold launches with 4× CPU throttling gave median menu blocking of 174 ms on `a4dd7aa` and 82 ms after splitting startup. The median time from navigation to the GPU fence went from 782 to 749 ms. The earlier build was timed by observing the fence from the test harness. Process startup and GPU driver caches can affect individual runs.

The pilot's aim, recoil and dash use the same local prediction as the bullets. A one-tick correction in the fire cooldown cannot trigger a second flash. Impact sparks estimate incoming direction from the nearest approaching bolt in the last rendered view. Hits without a nearby bolt use a radial burst. Particle capacity is fixed and drag uses elapsed seconds. With reduced motion, impact rings fade in place, dash trails disappear and screen flashes are dimmed.

## On-device renderer measurements

A separate build adds a results panel for testing on Safari, Chrome and mobile devices. The default game build excludes this page. Start the optional preview from the repository root.

```sh
pnpm exec vite build --mode bench --outDir .wrangler/bench
pnpm exec vite preview --outDir .wrangler/bench --port 4173
```

Open [the combat benchmark](http://localhost:4173/bench/?workload=combat&bugs=300) on the device running the preview, or use the equivalent path on a hosted benchmark build. Leave the tab in front at a fixed size. After 120 warm-up frames and 600 measured frames the page displays the result. Use the controls to repeat at 60, 300, 1,000 or 3,000 enemies. Crowd keeps the original workload. Combat adds the selected boss (Dispenser by default), recoil and hits. A backgrounded tab or a resized viewport invalidates a run. Copy summary includes the browser user agent. The page never transmits the results.

Compare runs at the same canvas size and display cadence. The GPU name is browser-reported and may be generic. A missing GPU timer is normal on some browsers. The CPU mean can be more useful than an individual frame time on coarse clocks. Verify Three.js was actually selected. On an M1, test both Safari and Chromium on the same display and include a cold start in the actual game.

```sh
BASE_URL=http://localhost:4173/ node bench/qa/panel.ts
BENCH_URL=http://localhost:4173/bench/ node bench/run.ts --workload=combat --bugs=300,3000 --cpu=1,4 --repeat=1 --warmup=90 --frames=240
```

In this combat test on the Radeon system, no measured frame exceeded 25 ms across 960 frames. At 3,000 enemies and 4× CPU throttling the 95th percentiles were 16.8 ms between frames, 8.5 ms for CPU drawing and 2.49 ms for GPU work. A separate WebKitGTK smoke test exercised the panel on Linux. These tests do not establish M1 or Safari performance.
