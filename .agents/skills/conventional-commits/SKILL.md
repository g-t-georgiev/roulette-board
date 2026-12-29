---
name: conventional-commits
description: Draft, validate, and execute Git commits following the Conventional Commits 1.0.0 specification. Use when staging changes, splitting commits, or writing commit messages.
license: MIT
compatibility: Requires git CLI access
metadata:
  author: team
  version: '1.1'
---

# Conventional Commits

## 1. Inspect Changes

1. Run `git status --short` and `git diff --staged` (fall back to `git diff` if nothing is staged).
2. Run `git log -n 8 --oneline` to match existing scope naming and conventions in the repository.
3. Check `AGENTS.md` (or `CLAUDE.md`) and `.agents/rules/` for project-specific commit rules.

## 2. Stage Atomic Commits

- Separate unrelated changes (e.g., `feat` vs. `refactor`, tests vs. production code) into distinct commits.
- Stage specific files or hunks (`git add <path>`). Never stage `.env`, secrets, or build artifacts.

## 3. Format Commit Message

Use `<type>[optional (scope)][optional !]: <description>`:

- **Types:** `feat` (MINOR), `fix` (PATCH), `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- **Subject rules:** Imperative, present tense ("add", not "added"), lowercase first letter, no trailing period, max 72 characters.
- **Breaking changes:** Append `!` before `:` (e.g., `feat(api)!: drop v1 endpoints`). Add a `BREAKING CHANGE: <explanation>` footer only if the header does not make the impact clear or the release tooling needs it.
- **Body:** leave it out. Add one only when:
  - The commit combines several changes. Put the one with the biggest version impact in the header and list the others in the body, one Conventional Commits header per line.
  - The reason is important and cannot be understood from the header and the diff. Keep it to a sentence or two.

```text
feat(auth): add password reset

fix(auth): keep email after failed login
test(auth): cover expired reset links
```

For squash and merge commits, follow the `pull-requests` skill.

## 4. Safety & Confirmation

- Display the proposed commit message(s) and staged files for user confirmation before running `git commit`, unless explicitly told to commit immediately.
- Never use `--no-verify` or `--amend` unless explicitly instructed.
