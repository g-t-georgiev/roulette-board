---
name: conventional-comments
description: Format code review feedback and Pull Request comments using the Conventional Comments specification. Use when reviewing diffs, auditing code, or writing PR review feedback.
license: MIT
compatibility: Works with any code review or diff inspection workflow
metadata:
  author: team
  version: '1.0'
---

# Conventional Comments

## 1. Comment Structure

Format every review comment as:

```text
<label> [decorations]: <subject>

[optional discussion / suggested code]
```

## 2. Standard Labels

- `praise`: Positive feedback on well-crafted code.
- `nitpick`: Minor, subjective, or stylistic remark (non-blocking by nature).
- `suggestion`: Actionable proposal for a better approach.
- `issue`: Concrete defect, bug, edge-case failure, or requirement violation.
- `question`: Request for clarification on intent or design.
- `thought`: Non-actionable observation or future idea.
- `chore`: Small housekeeping task (e.g., missing test, typo in docs).

## 3. Decorations

Optional parenthetical tags placed between `<label>` and `:`:

- `(blocking)`: Must be fixed before merging.
- `(non-blocking)`: Optional; author may merge without addressing.
- `(if-minor)`: Fix only if effort is minimal.
- Context tags: `(security)`, `(performance)`, `(ux)`, `(testing)`.

## 4. Output Guidelines

- Lead with a clear, actionable `<subject>` in one sentence.
- Use the `[discussion]` body to explain _why_ the change matters and provide a concrete code snippet when suggesting a fix.
- Prioritize `issue (blocking)` items first, followed by `suggestion`, `question`, `nitpick`, and `praise`.
