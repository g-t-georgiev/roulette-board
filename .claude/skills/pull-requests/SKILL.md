---
name: pull-requests
description: Write pull request titles and descriptions, choose the merge method, and write squash or merge commit messages. Use when opening, editing, or merging a pull request, or when merging dev into main.
argument-hint: '[optional PR number, base branch, or hint]'
allowed-tools: Bash(git status *), Bash(git diff *), Bash(git log *), Bash(gh pr view *), Bash(gh pr diff *), Bash(gh pr list *), Bash(gh pr checks *), Read, Grep
---

# Pull Requests for Claude Code

PR or hint: `$ARGUMENTS`

## 1. Inspect Context

1. Run `git log --oneline <base>..HEAD` and `git diff <base>...HEAD` to see everything the PR brings, not only the last commit.
2. Read `CLAUDE.md` and `.claude/rules/` if present, and use the repository's PR template if it has one.
3. Pick the base branch: feature branches go into `dev`, and only `dev` goes into `main`. If the repository has no `dev`, use its default branch.

## 2. Title

Use the Conventional Commits format, with the same rules as a commit header: `feat(auth): add password reset`.

- The title becomes the merge commit message, so describe the PR as a whole.
- If the PR holds several changes, use the type with the biggest version impact (breaking, then `feat`, then `fix`).
- For `dev` into `main`, use a type that does not trigger a release by itself, e.g. `chore: merge dev into main`. The commits it brings decide the version.

## 3. Description

Say what was added, what changed, and what problem it solves. Write it the way a developer would write to a teammate.

- Keep it to a few plain sentences or a short bullet list. Leave it empty if the title says it all.
- Mention anything the reviewer must know or do, such as a migration, a new env variable, or a breaking change.
- Link the issue if there is one: `Closes #12`.
- Leave out file-by-file summaries, obvious details, sales language, emojis, and headings on a short description.
- Only claim tests or checks that were actually run.

Good:

```text
Users can now reset their password by email. Links expire after one hour.

Also fixes the login form losing the email after a failed attempt.

Closes #12
```

Bad:

```text
## Summary
This PR introduces a comprehensive and robust password reset solution that
significantly enhances the user experience.

## Changes
- Updated `reset.ts` to add a `resetPassword` function
- Updated `login.tsx` to import the new function
```

## 4. Merge Method

| PR                      | Method               |
| ----------------------- | -------------------- |
| feature branch to `dev` | Squash and merge     |
| `dev` to `main`         | Merge commit, always |

A feature PR may use a merge commit only when both are true:

- No release, versioning, or changelog tool reads the commits. With a merge commit, such a tool can count both the PR title and the commits under it. Look for release-please, semantic-release, git-cliff, or similar in the config files and `.github/workflows/`.
- Every commit in the PR follows Conventional Commits, and the branch ruleset allows merge commits.

If unsure, squash. Never loosen a ruleset to get a different merge method.

## 5. Merge Commit Message

This applies to squash and merge commits, from the CLI or the GitHub UI.

- **Header:** the PR title followed by the PR number, e.g. `feat(auth): add password reset (#12)`.
- **Body:** empty by default. Clear the commit list or PR description that GitHub may fill in.
- **Squashing several distinct changes:** list the ones the title does not cover, one Conventional Commits header per line. Skip fixups and review changes.

```bash
gh pr merge <number> --squash --subject "<PR title> (#<number>)" --body ""
gh pr merge <number> --merge --subject "<PR title> (#<number>)" --body ""
```

## 6. Safety

- Show the title and description before opening the PR, unless told to open it directly.
- Merge only when the user asks for it, the required checks pass, and review threads are resolved.
- Never bypass the rules with `--admin`.
- Never delete `dev` or `main` after a merge. Do not pass `--delete-branch` on a `dev` to `main` PR.
