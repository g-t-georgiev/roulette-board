# Git Workflow

These are the repository's own rules. Where a skill says something else, this file wins.

## Branches

- `dev` is the default branch and holds the latest work. `main` holds the stable version and only takes pull requests from `dev`.
- Every change, including docs, config, and agent instructions, starts on a new feature branch created from an up-to-date `dev`: `git switch dev`, `git pull --ff-only`, `git switch -c type/short-desc`. Never branch from `main` or from another feature branch.
- Open the pull request into `dev`. Do not commit or push straight to `dev` or `main`.
- Name branches `type/short-desc`, e.g. `feat/intermission-tune` or `fix/replay-maze`. The type is one of the commit types below; use the short forms `feat/` and `fix/`.
- Never use an agent prefix (`claude/`, `ai/`, `codex/`, `cursor/`) or a generated name. If you were started on such a branch, create a properly named one before the first push.
- `dev` and `main` are protected by rulesets and need the `CI result` check to pass before a merge. See the `protected-branches` skill.
- Never delete `dev` or `main`, rewrite their history, or bypass their rules.

## Commits

- Follow Conventional Commits. The types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` and `revert`. The commit-msg hook rejects anything else, and CI checks the pull request title the same way.
- `vp install` sets up the hooks in `.vite-hooks/`. Before a commit, `vp staged` formats and lints the staged files. Before a push, `vp check` covers the whole project. Never skip them with `--no-verify`.
- On your own feature branch, commit finished, tested work without asking for confirmation first.
- Write only the header. Add a body only when it is really needed, or when the commit combines several changes. In that case, list the other changes as Conventional Commits headers, one per line.

## Pull requests

Follow the `pull-requests` skill.

- Titles follow Conventional Commits, because the title becomes the merge commit message.
- Descriptions are short and plain: what was added, what changed, what problem it solves. Write like a person, and skip what the title or diff already says.
- Squash pull requests into `dev`. A merge commit is fine only if no release or versioning tool reads the commits, all of them follow Conventional Commits, and the ruleset allows it.
- Always merge `dev` into `main` with a merge commit. The Sync dev workflow then brings `dev` up to `main`.
- Leave the body of squash and merge commits empty, with the same exception as for commits.

## Reviews

Write review comments as Conventional Comments, e.g. `issue (blocking): ...` or `suggestion: ...`.
