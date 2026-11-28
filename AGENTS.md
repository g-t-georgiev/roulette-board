# Roulette Table Game — Agent Instructions

## Architecture

- `src/engine/rouletteEngine.ts`: Pure, framework-agnostic Roulette rules, topology, CSPRNG, multiplayer turns, and settlement engine (zero DOM/UI dependencies).
- `src/engine/rouletteEngine.test.ts`: Comprehensive Vitest suite locking down wheel sequences, pocket colors, grid adjacencies, 0/00 losses, La Partage, and round state machine transitions.
- `src/canvas/`: HTML5 Canvas 2D table, wheel/ball physics, interactive inside/outside hotspot geometry, clay chips, and dolly animations.
- `src/audio/`: Synthesized Web Audio API feedback (chip clink, wheel ticks, win chime).
- `src/ui/`: Minimal HUD controls, player seat bar, table configuration drawer, and round history.

## Domain Rules

Follow `.claude/skills/roulette-game-rules/SKILL.md` as the single source of truth for wheel sequences, pocket colors, 3x12 grid topology, payouts, multiplayer turn flow, and round lifecycle.

## Commands

- `npm test` — Run Vitest unit tests
- `npm run build` — Typecheck and bundle production build
- `npm run dev` — Start Vite dev server on `0.0.0.0:3000`
