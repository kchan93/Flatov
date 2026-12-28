# Flatov

**Flatov** is a deterministic, turn-based tactical extraction game combining XCOM-style 4-operator squad tactics with an Escape from Tarkov-style loot, armor/limb trauma, ammo economy, and persistent hideout loop.

## Architecture

The repository is structured as a strict two-package pnpm workspace:

- **`packages/sim` (`@flatov/sim`)** — Zero-DOM, pure ES2022 deterministic simulation engine:
  - `rng.ts`: FNV-1a seed hashing, `splitmix32` expansion, and `xoshiro128**` PRNG (no `Math.random`, `Date.now`, or `performance.now`).
  - `types/`: Frozen discriminated-union contracts for `common`, `items`, `map`, `unit`, `campaign`, `raid`, and `replay`.
  - `data/`: 40 catalog items (4 weapons, 8 FMJ/AP ammo types, 4 magazines, 4 Hideout-only mods, 3 armor vests + 3 helmets Classes 2–4, 4 meds, 10 valuables including the contract Intel Folder), 4 operator roles (`Pointman`, `Rifleman`, `Marksman`, `Medic`), XP thresholds (Lv 1–5), and 6 enemy templates.
  - `map/`: `24×24×2` deterministic 3×3 chunk stitcher (3 central 2-story landmarks + 8 rotatable perimeter POIs) with mirrored edge symmetry, exact integer 3D supercover line of sight, directional cover + high-ground downgrade, 3-state Fog of War, and 3D A* / Dijkstra pathfinding.
  - `combat/`: Cover-weighted 4-zone limb ballistics (`HEAD`, `THORAX`, `ARMS`, `LEGS`), armor penetration curve & durability wear, blacked-limb overflow, dual reload modes (`pool` vs `magazines`), 90° integer Overwatch cones, sound propagation, and medical care / bleed ticks / analgesia.
  - `campaign/`: Persistent hideout state, lossless `'pool' ↔ 'magazines'` sync + auto-pack, Hideout-only weapon modding, trader buy/sell, field clinic, active Intel contract, soft-lock Emergency Grant, and `applyRaidResult` recovery.
  - `ai/planner.ts`: Utility-scored deterministic AI (action-capped per turn) for Scav patrols/investigation/combat and 2F Boss + Raider choke-point Overwatch and bleed bandaging.
  - `raid/`: Initial raid factory, read-only preview helpers, immutable `stepRaid` reducer covering all 18 `RaidCommand` variants, canonical FNV-1a state hashing, and full replay verification.
- **`packages/web` (`@flatov/web`)** — React 18 + TypeScript + PixiJS v8 + Vite client:
  - `engine/`: Pure isometric projection & depth sorting, procedural PixiJS v8 textures/props, `FlatovRenderer` (floor slicing, front-wall cutaway, FoW, cover shields, previews, drag/pinch/wheel camera), and sequential `RaidAnimator`.
  - `audio/`: Procedural Web Audio foley synthesizer (`AudioSynth`) unlocked lazily on first user gesture.
  - `persistence/`: `PersistenceAdapter` abstraction with IndexedDB primary storage and `localStorage` fallback for Ironman mid-raid auto-save & resume.
  - `ui/`: Pure props-driven Hideout, Raid HUD (landscape-first + mobile portrait collapsible 3-tab drawer), and Post-Raid Debrief views.
  - `hooks/useGameController.ts` & `App.tsx`: Screen state machine, tap-to-preview/tap-again-to-confirm controls, atomic auto-saves, and desktop keyboard shortcuts.

## Key Gameplay Features

- **Dual Reload Modes (Toggleable in Hideout & Tracked in Summaries)**:
  - **`pool`**: Simplified ammo-grade pool drawing compatible rounds directly from carried stacks.
  - **`magazines`**: Physical rig magazines with tactical partial-mag swaps, ground-dropping fast reloads, and in-raid magazine packing (max 10 rounds, no mixed grades).
- **2-Story Tactical Map**: `24×24×2` deterministically stitched 3×3 chunk layouts verified reachable via 3D BFS (spawns, stairs, 2F Intel Desk, Power Switch ≥8 tiles from Conditional Extract, and both extraction zones).
- **4-Zone Limb Trauma & Ballistics**: `HEAD`, `THORAX`, `ARMS`, and `LEGS` with bleeding (`-4 HP/turn`), fractures, blacked-limb overflow, painkiller analgesia, armor Classes 2–4, and Hideout-only muzzle/optic mods (`Suppressor`, `Compensator`, `Red Dot`, `ACOG 4x`).
- **Individual Hold-to-Extract & 24-Turn Timer**: Stand in an `OPEN` extract zone for 2 consecutive world ticks to extract individually with equipped gear, carried `squadLoot`, and full XP. Remaining operators after Turn 24 go MIA (retaining 25% combat XP, no permadeath).
- **Ironman Auto-Save**: Every committed Hideout and Raid command saves atomically before animations finish so refreshing mid-turn or mid-raid resumes seamlessly.

## Keyboard Shortcuts (Raid)

| Key | Action |
| --- | --- |
| `WASD` / Arrow Keys | Pan camera aligned to current rotation |
| `Q` / `E` | Rotate camera CCW / CW (90° steps) |
| `1` – `4` | Select operator (Pointman, Rifleman, Marksman, Medic) |
| `Tab` | Cycle floor slice (`F1` → `F2` → `AUTO`) |
| `Space` | Fast-forward animations, or end turn (2-tap confirm when AP remains) |
| `Escape` | Cancel move/shot/overwatch preview or close Loot drawer |

## Running Locally

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm dev
```

## Offline Node v22 Verification Commands

When running without `node_modules` installed, the simulation boundary checker and unit/integration test suites run directly on Node.js 22 via `--experimental-strip-types`:

```bash
node packages/sim/scripts/check-sim-boundaries.mjs
node packages/sim/scripts/run-tests-node.mjs
node packages/sim/scripts/run-tests-node.mjs packages/web/tests/projection.test.ts
```

## Future Packaging (Capacitor & Tauri)

- **Mobile (Capacitor)**: The UI already uses `38px–44px` minimum touch targets, CSS safe-area insets (`env(safe-area-inset-*)`), responsive landscape/portrait layouts, and a `PersistenceAdapter` interface so a native SQLite/Preferences adapter can drop in without touching `packages/sim` or `packages/web/src/ui/`.
- **Desktop (Tauri)**: `packages/web` builds to static assets via Vite (`pnpm build`) with zero backend server requirements, allowing direct wrapping in a Tauri shell with filesystem-backed Ironman saves and replay export.
