---
name: conventional-comments
description: Format code review feedback and PR comments using the Conventional Comments specification. Use when reviewing code, diffs, pull requests, or drafting review feedback.
argument-hint: '[optional file, PR number, or focus area]'
allowed-tools: Bash(git diff *), Bash(gh pr view *), Bash(gh pr diff *), Read, Grep
---

# Conventional Comments for Claude Code

Review target or focus: `$ARGUMENTS`

## 1. Format Specification

Every review comment MUST start with:
`<label> [decorations]: <subject>`

Followed by an optional blank line and `[discussion]` explaining _why_ and offering a concrete fix.

## 2. Labels

- `praise:` Highlight something well-written or clean.
- `nitpick:` Trivial, preference-based, or style-only remark (always non-blocking).
- `suggestion:` Propose an explicit improvement or alternative implementation.
- `issue:` Highlight a bug, security flaw, performance problem, or broken requirement.
- `question:` Ask for clarification when intent or behavior is unclear.
- `thought:` Share an idea or future consideration with no action required now.
- `chore:` Request a routine task (e.g., adding a test, updating docs, removing debug logs).

## 3. Decorations (Optional)

Wrap in parentheses after the label—combine with commas if needed:

- `(blocking)` — Must be resolved before merge.
- `(non-blocking)` — Optional; should not block merge.
- `(if-minor)` — Address only if the change is trivial.
- `(security)`, `(performance)`, `(testing)` — Domain context.

## 4. Examples

- `issue (blocking, security): user input is interpolated directly into the SQL query`
- `suggestion (non-blocking): extract this validation into a shared helper`
- `nitpick (non-blocking): rename \`d\` to \`daysUntilExpiry\` for readability`
- `praise: clean separation between the parser and transport layers`

## 5. Review Workflow

- Inspect the diff (`git diff` or `gh pr diff`) before writing feedback.
- Group findings by file and line number, ordering `blocking` issues before `non-blocking` suggestions and nitpicks.
