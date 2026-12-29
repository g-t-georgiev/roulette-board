---
name: conventional-branch
description: Create, rename, and validate Git branch names following the Conventional Branch specification. Use when creating a branch, starting a feature/bugfix, or validating branch names.
license: MIT
compatibility: Requires git CLI access
metadata:
  author: team
  version: '1.1'
---

# Conventional Branch

## 1. Check Existing Branch Conventions

1. Run `git branch -a` to see whether the repository prefers short (`feat/`, `fix/`) or long (`feature/`, `bugfix/`) prefixes.
2. Check `AGENTS.md` (or `CLAUDE.md`) and `.agents/rules/` for project-specific branch or ticket rules.

## 2. Format Rules

Use `<type>/<description>`:

- **Types:** `feat/` (or `feature/`), `fix/` (or `bugfix/`), `hotfix/`, `release/`, `chore/`.
- **AI Agent Prefixes:** Use `ai/<description>`, `claude/<description>`, `codex/<description>`, or `cursor/<description>` only when repo conventions require agent-isolated branches.
- **Formatting:**
  - Lowercase alphanumeric characters and single hyphens only (`[a-z0-9-]`).
  - No spaces, underscores, leading/trailing hyphens, or consecutive hyphens.
  - Optional ticket ID prefix in description: `feat/123-user-profile` or `fix/auth-45-token-refresh`.

## 3. Execution

- Verify working tree status (`git status --short`) before switching branches.
- Branch from an up-to-date `dev` when the repository has one, otherwise from the default branch.
- Create the branch with `git switch -c <type>/<description>`.
