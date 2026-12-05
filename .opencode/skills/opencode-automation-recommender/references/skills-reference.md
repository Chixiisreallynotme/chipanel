# Skills Recommendations

Skills are reusable instructions loaded on demand by the model or explicitly by the user. They live in `.opencode/skills/<skill-id>/SKILL.md` for project scope.

**Rule:** many skills are already discovered through compatibility paths (`~/.claude/skills`, `~/.agents/skills`, `.claude/skills`, `.agents/skills`). Check the available list and recommend a new local skill only when nothing existing covers the workflow.

## Discovery and IDs

| Scope | Sources (low to high precedence) |
| --- | --- |
| Built-in | bundled skills |
| Global compatibility | `~/.claude/skills`, `~/.agents/skills` |
| Project compatibility | `.claude/skills`, `.agents/skills` from the root down |
| Global OpenCode | `~/.config/opencode/skills` |
| Project OpenCode | `.opencode/skills` from the root down |
| Explicit config | `skills` array in any `opencode.json(c)` |

- A directory containing `SKILL.md` is one skill; OpenCode does not search inside it for more skills.
- A flat `<id>.md` at the source root is also a skill.
- The ID comes from the path, not frontmatter: `.opencode/skills/api-doc/SKILL.md` → `api-doc`; `.opencode/skills/teams/release/SKILL.md` → `release`.
- Use lowercase kebab-case IDs aligned with the directory name.
- Add more sources with `"skills": ["./team-skills", "https://example.com/skills/"]`.

## Frontmatter

```yaml
---
name: API Doc                      # display label only
description: Generate OpenAPI docs for an endpoint. Use when documenting API routes.
metadata:
  opencode/autoinvoke: false       # hide from the model's automatic list
disable-model-invocation: true     # equivalent; opencode/autoinvoke wins if both set
---
```

| Field | Behavior |
| --- | --- |
| `name` | Display name; ID is still path-derived |
| `description` | Required in practice for discovery; without it the skill is not advertised |
| `metadata.opencode/autoinvoke: false` | Hidden from the model, still loadable by ID / `@id` |
| `disable-model-invocation: true` | Same effect; use for side-effect skills (deploy, commit, send) |
| `license`, `compatibility` | Accepted for portability, not interpreted by OpenCode |

OpenCode does **not** use Claude Code's `allowed-tools`, `context: fork`, `agent:`, `user-invocable`, `$ARGUMENTS` or `!`command`` in skills. Put arguments and shell blocks in **commands** instead (`references/commands-reference.md`).

## Loading

- At each step the model sees only ID, name and description of skills that are permitted and have a description.
- The model loads one with the `skill` tool using its exact ID. The user can force one with `@skill-id`.
- Supporting files are not loaded automatically; the skill body should point to them explicitly.
- Directory skills get a sample of up to ten supporting file paths.

## Permissions

```jsonc
{
  "permissions": [
    { "action": "skill", "resource": "*", "effect": "allow" },
    { "action": "skill", "resource": "internal-*", "effect": "deny" }
  ]
}
```

Last matching rule wins. `deny` hides the skill and rejects loading; `ask` advertises it and asks first. Project rules can narrow the large global catalog to the few skills a project actually uses.

## Custom skill patterns

### Project conventions (model-only background knowledge)

`.opencode/skills/project-conventions/SKILL.md`:

```yaml
---
name: Project Conventions
description: Code style and patterns for this project. Apply when writing or reviewing code.
metadata:
  opencode/autoinvoke: false
---
```

Body: naming rules, forbidden patterns, and architecture invariants. Keep it short and point to the real source of truth (`AGENTS.md`, `design.md`, `docs/`) instead of duplicating it.

### API documentation with a template

```
.opencode/skills/api-doc/
├── SKILL.md
└── openapi-template.yaml
```

`SKILL.md` tells the model to read the endpoint code, extract path/method/schemas, fill the bundled template and output YAML. The user supplies the endpoint in the prompt.

### Verified workflow (user-only)

For side effects such as deploy or release, set `disable-model-invocation: true` and have the skill describe the exact commands, preconditions and verification steps. Keep the actual triggering to the user.

## What to recommend

| Codebase signal | Skill idea |
| --- | --- |
| Many API routes and no consistent docs | `api-doc` with an OpenAPI template |
| Explicit conventions in `AGENTS.md` / `design.md` | `project-conventions` pointing at those files |
| Repeating verification steps | a skill listing the exact commands and expected output |
| Domain-specific analysis (binary format, RCON, NBT) | a skill bundling the parsing references |
| Frequent user-triggered workflows | prefer a slash command (see commands reference) |

Prefer a skill over a command when the model should decide when to apply it; prefer a command when the user starts it with arguments.
