---
name: agent-directory-structure
description: Reference guide for structuring project directories with agent instruction files and skill definitions. Use when setting up, reviewing, or organizing project folder layouts with AGENTS.md, CLAUDE.md, .claude/skills, or skill specification files, or when asked how to structure repository instructions and skills for AI coding agents.
---

# Agent Directory Structure

## Summary

Provide a clear directory reference for organizing AI coding agent instruction files and skill specifications inside a project repository. Use this layout so universal agents, Claude Code, and dedicated skill files stay cleanly separated without duplicating domain rules.

## When to Use

* Setting up a new project directory that uses agent instruction files and skills
* Reviewing or refactoring an existing repository layout for AI coding agents
* Answering questions about where entry-point instruction files and skill specifications belong
* Generating README directory diagrams showing agent instructions and skills

## Steps

1. Place universal project-level instructions in `AGENTS.md` at the repository root so cross-tool agents such as Gemini CLI and Cursor can read them immediately.
2. Place tool-specific entry instructions in `CLAUDE.md` at the repository root, keeping them focused on pointing to or routing into dedicated skill files rather than repeating full specifications.
3. Store modular, domain-specific skills under `.claude/skills/<skill-name>/SKILL.md` so each skill remains self-contained and easy to maintain.
4. Keep application source code in its own top-level directory (such as `src/`) separate from agent instructions and skill definitions.
5. Include a Markdown directory tree diagram in documentation when illustrating the layout for contributors or other agents.

```text
your-roulette-game/
├── AGENTS.md           <-- Universal entry point (read by Gemini CLI, Cursor, etc.)
├── CLAUDE.md           <-- Claude Code entry point (simply points to SKILL.md)
├── .claude/
│   └── skills/
│       ├── agent-directory-structure/
│       │   └── SKILL.md              <-- Repository & skill layout rules
│       └── roulette-game-rules/
│           └── SKILL.md              <-- Master Roulette specification
└── src/
    └── ...
```

## Gotchas

* Avoid duplicating long domain rules across `AGENTS.md`, `CLAUDE.md`, and `SKILL.md`; keep `SKILL.md` as the single source of truth for that skill.
* Keep entry-point files concise so agents do not spend context wading through unrelated rules before starting a task.
* Rename example project and skill folders (such as `your-roulette-game/` or `roulette-rules/`) to match the target repository and domain.