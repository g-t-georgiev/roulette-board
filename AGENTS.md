# Roulette Table Game

A canvas roulette table in TypeScript: European and American wheels, 1 to 4 seats, human or bot.

## Rules

The repository's own rules are in `.agents/rules/`. They always apply, so read them before you start. Where a skill says something else, the rule wins.

- [git-workflow](.agents/rules/git-workflow.md): the `main` and `dev` branches, branch names, commits, pull requests, merge methods, and review comments. Feature branches are always created from `dev`.

## Skills

Step-by-step guides are in `.agents/skills/`. Read the matching one before you start the task.

Project:

- [roulette-game-rules](.agents/skills/roulette-game-rules/SKILL.md): wheel sequences, table layout, bets and payouts, turn flow, and round states. Read it before changing game logic or the table.
- [agent-directory-structure](.agents/skills/agent-directory-structure/SKILL.md): where instructions, rules, and skills live. Read it before changing any of them.

Workflow:

- [conventional-branch](.agents/skills/conventional-branch/SKILL.md): name and create branches.
- [conventional-commits](.agents/skills/conventional-commits/SKILL.md): split changes into commits and write header-only messages.
- [pull-requests](.agents/skills/pull-requests/SKILL.md): write titles and short descriptions, choose the merge method, and write merge commits.
- [protected-branches](.agents/skills/protected-branches/SKILL.md): protect `main` and `dev` with rulesets and a required status check.
- [conventional-comments](.agents/skills/conventional-comments/SKILL.md): write code review comments.
- [deslop-ui](.agents/skills/deslop-ui/SKILL.md): keep interfaces simple and free of clutter. Use it for all UI work. The look of the canvas table itself follows `roulette-game-rules`.

## Architecture

- `src/engine/`: rules, bets, turns, and settlement. Keep it free of DOM and UI dependencies.
- `src/canvas/`: table drawing, chip stacks, the rake and payouts after a round, wheel and ball animation, and bet hotspot geometry.
- `src/wheel/`: physics of the ball and the wheel head. The engine draws the number first, then a throw that lands on it is searched for.
- `src/audio/`: synthesized sound effects.
- `src/game/`: round flow with its timers, bots, challenges and the tournament, result texts, statistics, settings, and saved tables and bets. It reports to the screen through callbacks and never touches the DOM.
- `src/ui/`: the HUD around the table, the racetrack, and the dialogs. The markup is in `index.html`.
- `src/online/`: the browser side of online tables, and the messages that both sides use.
- `server/`: the table server for Cloudflare. `room.ts` holds the rules of an online table and knows nothing about Cloudflare, `worker.ts` connects it to sockets and storage. It draws the numbers and owns the balances, so never trust anything a browser sends.
- `src/app.ts`: connects all of the above.
- `src/integration/`, `src/e2e/`: tests of the mounted app. Unit, golden, and regression tests sit next to the code they cover.
- `scripts/`: builds the GitHub Pages site with one build per branch.

## Vite+

This project uses Vite+, a single CLI (`vp`) for the runtime, packages, dev server, builds, checks, and tests. Read [vite-plus](.agents/skills/vite-plus/SKILL.md) before running any of these.

- Run `vp install` after pulling changes, and `vp check` and `vp test` before finishing. Every change must pass both.
- To try online tables, run `vp run dev:tables` next to the dev server. A build shows online play only when `VITE_ONLINE_URL` is set.
- To let friends join from anywhere, run `vp run share`. One server on this computer then has the game and the tables, behind a temporary public Cloudflare address. Anyone with the address can open it until the command is stopped.
- Run project scripts with `vp run <name>` and TypeScript or JavaScript files with `vpx <file>`.
