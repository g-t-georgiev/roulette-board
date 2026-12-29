---
name: agent-directory-structure
description: Reference guide for structuring project directories with agent instruction files and skill definitions. Use when setting up, reviewing, or organizing project folder layouts with AGENTS.md, CLAUDE.md, .agents, .claude/rules, .claude/skills, or skill specification files, or when asked how to structure repository instructions and skills for AI coding agents.
---

# Agent Directory Structure

Entry files stay short and route to rules and skills. Rules always apply. Skills are read when a task needs them.

## Layout

```text
roulette-board/
├── AGENTS.md              <-- Entry point for Codex, Gemini CLI, Cursor, and others
├── CLAUDE.md              <-- Entry point for Claude Code
├── .agents/
│   ├── rules/             <-- Same rules as .claude/rules/
│   └── skills/            <-- Workflow skills, plus pointers to the project skills
├── .claude/
│   ├── launch.json        <-- Dev server for the Claude Code preview
│   ├── rules/             <-- Repository rules, always apply
│   └── skills/
│       ├── roulette-game-rules/        <-- Project skill, the only full copy
│       ├── agent-directory-structure/  <-- Project skill, the only full copy
│       └── ...                         <-- Workflow and tool skills
└── src/                   <-- Application code, no agent files
```

## Where Things Go

1. **Entry files:** `AGENTS.md` and `CLAUDE.md` have the same content and differ only in the folder they link to. Change both together.
2. **Rules:** short, repository-specific, and always true. Keep `.agents/rules/` and `.claude/rules/` identical.
3. **Workflow and tool skills:** shared between projects, such as `pull-requests` and `vite-plus`. Each tool has its own version with its own frontmatter, so apply a change to both.
4. **Project skills:** the full text lives only in `.claude/skills/`. The file in `.agents/skills/` is a pointer, so the specification cannot drift.

## Gotchas

- Do not repeat skill content in the entry files. Link to it.
- When you add, rename, or remove a skill, update both entry files and both skill folders.
- Repository-specific exceptions to a shared skill go into a rule, not into the skill. Rules win.
- Agent files do not belong in `public/`, because everything there is published with the site.
