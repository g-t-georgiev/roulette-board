---
name: deslop-ui
description: Remove AI-generated UI clutter and enforce concise copy, minimal borders, proximity spacing, predictable interaction, and component consistency. Based on Gokhan Egri and Grant Evans's "How to unslop your UI" principles.
---

# Deslop UI

"Simplicity comes down to stripping away noise so what actually matters can breathe."

Use this skill when creating, editing, or reviewing UI components, layouts, tables, forms, modals, or dashboards.

## Core Principles

### 1. Write less

- Delete anything the user can act without.
- Move secondary explanations into tooltips.
- Use straightforward, literal language; prefer a single word to describe a concept.
- Never use cute headers, zero-padded numbers (e.g., `"01"`, `"02"`), or word separators (e.g., `word · word`).
- Name buttons after the explicit action (e.g., `"Create X"` instead of `"Submit"`).
- Never leak internal terminology or technical jargon into the UI.

### 2. Design less

- Remove decoration: no glowing borders, gradients, pulsing dots, or decorative tiles for unimportant KPIs.
- Use minimal borders; never nest bordered/card containers unnecessarily.
- Avoid colored borders on the left edge of cards or rows.
- Restrict colors and badges to real meaning or exceptions worth highlighting—never use them for default states (if every row has a green badge, nobody reads them).

### 3. Space matters

- Apply the proximity principle: group related items closely and leave clear spacing between groups.
- Place controls directly next to the elements they control.
- Keep each view focused on one key element.
- Use at most one primary button per view, and make it filled.

### 4. Make it easy to use

- Make full rows clickable, and signal that affordance before hover (not only on hover).
- Cap long lists with a `"Show more."` control.
- Persist tabs and filters in the URL so views are shareable.
- Do not nest modals.
- Prevent layout shifts on hover.

### 5. Be consistent

- Reuse existing components across sibling views.
- Reserve monospace strictly for machine-readable text such as code and IDs.

## Review Pass (Before Finishing)

1. Audit every label, badge, and border against the five sections above.
2. Cut decorative chrome and AI clichés (e.g., all-caps eyebrows, sparkles icons, redundant button sublabels).
3. Verify keyboard/URL shareability and hover stability.
