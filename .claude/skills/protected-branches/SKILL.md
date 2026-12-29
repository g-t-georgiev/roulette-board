---
name: protected-branches
description: Set up and respect the protected main and dev branches with GitHub rulesets and a required status check. Use when creating a repository, configuring branch protection, rulesets, or required checks, or when a push or merge is blocked by branch rules.
argument-hint: '[optional repository or status check name]'
allowed-tools: Bash(git branch -a), Bash(gh ruleset list *), Bash(gh ruleset view *), Bash(gh ruleset check *), Read, Grep
---

# Protected Branches for Claude Code

Repository or check name: `$ARGUMENTS`

## 1. Branch Model

- `main` holds the stable version. It only takes pull requests from `dev`, merged with a merge commit.
- `dev` holds the latest work. It takes pull requests from feature branches, squashed.
- Both are permanent. Never delete them, force-push to them, rewrite their history, or push to them directly.

## 2. Rulesets

The templates are in this skill's `assets/` folder: `ruleset-dev.json` and `ruleset-main.json`. Both:

- block deletion and force pushes
- require a pull request with resolved review threads (no approvals needed)
- require a passing status check
- let deploy keys bypass the rules, for release and sync workflows

They differ only in the merge method: `squash` for `dev`, `merge` for `main`.

## 3. Status Check

Every protected branch needs at least one required check. The templates use `CI result`, but the name differs between projects.

1. Find the real name. It is the job name, not the workflow name:

   ```bash
   gh api "repos/{owner}/{repo}/commits/<branch>/check-runs" --jq ".check_runs[].name"
   ```

2. Put it in `context`, spelled exactly the same. A name that never reports blocks every merge.
3. Keep `integration_id` at `15368` for GitHub Actions. Change it if another app reports the check.
4. The check must run on every pull request into the branch. A workflow skipped by a path filter leaves it pending.

If CI has several jobs, add one final job that sums them up and require only that one:

```yaml
ci-result:
  name: CI result
  if: always()
  needs: [lint, test, build]
  runs-on: ubuntu-latest
  steps:
    - if: contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')
      run: exit 1
```

If the project has no CI, say so and suggest adding a check first. Do not invent a check name.

## 4. Apply

1. List what is already there: `gh ruleset list`.
2. Copy the templates outside the skill folder and set the check name in the copies.
3. Make sure both branches exist on the remote.
4. Show the user the repository, the check name, and the changes, then wait for confirmation.
5. Create each ruleset, or update the existing one instead of adding a duplicate:

   ```bash
   gh api "repos/{owner}/{repo}/rulesets" --method POST --input ruleset-dev.json
   gh api "repos/{owner}/{repo}/rulesets/<id>" --method PUT --input ruleset-dev.json
   ```

6. Offer to make GitHub fill in merge commits with the PR title and an empty body:

   ```bash
   gh api "repos/{owner}/{repo}" --method PATCH -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=BLANK -f merge_commit_title=PR_TITLE -f merge_commit_message=BLANK
   ```

7. Check the result with `gh ruleset check dev` and `gh ruleset check main`.

If GitHub refuses the request, report the error. Rulesets on private repositories need a paid plan.

## 5. Safety

- Never disable, loosen, or bypass a ruleset to get a change merged. Fix the failing check or ask the user.
- Keep stricter rules that a repository already has.
