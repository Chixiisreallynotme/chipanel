# Slash Command Recommendations

Commands are prompt templates the user starts explicitly with `/name`. Use them for repeated workflows with arguments or live shell context.

## File format

`.opencode/commands/verify.md`:

```md
---
description: Run the project's verification suite
agent: build
---

Verify the current changes:

!`git status --short`
!`git diff --stat`

Run the repo's documented checks, then report only failures and what changed since the baseline.
```

Only `.md` files are discovered. Nested paths become `/team/review`. Project commands override global ones with the same name.

| Field | Behavior |
| --- | --- |
| `description` | Shown in command lists |
| `agent` | Agent selected when the command runs, e.g. `plan`, `general`, `reviewer` |
| `model` | `provider/model` or `provider/model#variant` override |
| `subagent` | `true` runs in a background child session; `false` forces the current session |

The Markdown body supplies the template. Do not put `template` in frontmatter.

## Arguments

- `$ARGUMENTS` — the full argument string.
- `$1`, `$2`, ... — positional arguments; quotes group words.
- The highest numbered placeholder consumes the rest of the line.
- If no placeholder exists, arguments are appended after a blank line.
- Shell blocks use ``!`command` `` and are expanded **before** the prompt is submitted. Arguments are expanded inside them, so never place untrusted input in a shell block.
- `@path` is not expanded in stored command templates; attach files through the composer instead.

## When to recommend a command

| Codebase signal | Command |
| --- | --- |
| Documented build/test/check commands | `/verify` running those exact commands |
| PR or diff review habit | `/review` with the diff injected via a shell block |
| Repeated onboarding questions | `/setup` with a short prerequisite checklist |
| Releases from git history | `/release-notes` grouping commits since last tag |
| Domain workflow (API docs, migrations) | `/api-doc`, `/migration` with a template |

## Rules

- Keep 1-2 commands. A command should save typing, not duplicate a skill.
- Commands run in the current session by default; set `subagent: true` for long audits.
- Use shell blocks only with commands from the repo itself, and keep them read-only (`git status`, `git diff`, `git log`).
- For checks that must run automatically after every edit, use `formatter` or a plugin hook instead — see `hooks-patterns.md`.
- Docs: <https://opencode.ai/docs/commands>.
