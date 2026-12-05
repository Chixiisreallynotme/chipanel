---
name: OpenCode Automation Recommender
description: Analyze a codebase and recommend the OpenCode automations that actually fit it — skills, agents, slash commands, plugins, MCP servers, permissions and formatters. Use when the user asks which OpenCode features to use for a project, wants to optimize or trim their OpenCode setup, or asks for automation recommendations.
metadata:
  opencode/autoinvoke: false
---

# OpenCode Automation Recommender

Analyze the repository and recommend the smallest set of OpenCode automations that pays off for it. Prefer what is already installed and configured over adding new tooling.

**This skill is read-only.** It analyzes and reports. It does not create or modify files; the user applies recommendations in a separate step.

## Output rules

- Recommend at most 1-2 items per category. Skip categories that are not relevant.
- Every recommendation must name a concrete signal found in the repo (file path, dependency, config key).
- Check what OpenCode already loads before recommending: `opencode mcp list`, global/project `opencode.json(c)`, `.opencode/`, `AGENTS.md`, `CLAUDE.md`, `docs/`.
- Never recommend a Claude Code mechanism that OpenCode does not have (no `.claude/settings.json` hooks, no `/plugin install`, no `allowed-tools`, no `$ARGUMENTS` in skills). See the reference files for the OpenCode equivalents.
- End by telling the user they can ask for more options in any one category.

## Workflow

### 1. Inventory the codebase

```bash
# Manifests and toolchain
ls -la package.json pnpm-lock.yaml Cargo.toml go.mod pyproject.toml 2>/dev/null
cat package.json 2>/dev/null | head -50

# Structure
ls -la src app lib tests components docs 2>/dev/null

# Existing instructions and OpenCode config
ls -la AGENTS.md CLAUDE.md design.md opencode.json opencode.jsonc .opencode .mcp.json 2>/dev/null
```

Then run `opencode mcp list` and read the project's instruction files. Key signals:

| Signal | Informs |
| --- | --- |
| Rust `Cargo.toml`, Svelte/React `package.json` | skills, formatter, agents |
| Tests present (`cargo test`, vitest, pytest) | verification command, reviewer agent |
| Auth, JWT, secrets, env files | permissions, security reviewer |
| Containerfile / compose / JSON config | permissions, container skills |
| Existing MCP servers connected | skip redundant MCP recommendations |
| Existing `.opencode/skills`, `agents`, `commands` | avoid duplicate IDs |
| Detailed docs (`design.md`, `docs/`) | reference them instead of inventing conventions |

### 2. Generate recommendations

Read the relevant reference files before writing:

| File | Use for |
| --- | --- |
| `references/mcp-servers.md` | MCP servers and connection methods |
| `references/skills-reference.md` | project skills, IDs, discovery, frontmatter |
| `references/hooks-patterns.md` | permissions, formatter, plugin hooks |
| `references/subagent-templates.md` | `.opencode/agents/*.md` |
| `references/commands-reference.md` | `.opencode/commands/*.md` |
| `references/plugins-reference.md` | OpenCode plugins |

Use web search when a recommendation needs an MCP server or plugin not covered by the reference files, and verify the package against current OpenCode docs at <https://opencode.ai/docs/>.

### 3. Report

```markdown
## OpenCode Automation Recommendations

Analyzed <project>. Top 1-2 recommendations per relevant category.

### Codebase profile
- Type / runtime:
- Frameworks:
- Key libraries:
- Already configured: (MCP servers, skills, agents, commands, plugins)

### MCP servers
#### <name>
**Signal**: <file or dependency>
**Why**: ...
**Add**: `opencode mcp add <name> ...` (omit `--global` for project scope)

### Skills
#### <skill-id>
**Signal**: <file or dependency>
**Where**: `.opencode/skills/<skill-id>/SKILL.md`
**Invocation**: model + user / user-only (see frontmatter reference)

### Agents
#### <agent-id>
**Signal**: ...
**Where**: `.opencode/agents/<agent-id>.md`
**Mode**: subagent | primary | all

### Slash commands
#### /<command>
**Signal**: ...
**Where**: `.opencode/commands/<command>.md`

### Guardrails (permissions + formatter)
#### <rule>
**Signal**: ...
**Where**: `opencode.jsonc` or `.opencode/opencode.jsonc`

### Plugins
#### <plugin>
**Signal**: ...
**Where**: `plugins` array in `opencode.jsonc`

Want more options for any category? Ask. Want help implementing one? Ask separately.
```

## Decision framework

- **MCP server** — an external service or live documentation is needed and no connected server covers it.
- **Skill** — a repeatable workflow or packaged knowledge should be available to the model; use user-only invocation for side effects.
- **Agent** — a focused review or investigation should run in a child session with its own permissions.
- **Command** — a prompt the user types often, with arguments and optional shell context.
- **Permissions** — a repetitive guardrail (block secret edits, require approval for risky shell commands).
- **Formatter** — the project already has a formatter configured for its languages.
- **Plugin** — a cross-cutting behavior needs hooks, tools, or transforms that config alone cannot express.

## Configuration notes

- Project config goes in `opencode.jsonc` or `.opencode/opencode.jsonc`; `.opencode/*` definitions are discovered from the current directory upward and override global ones.
- Skill/agent/command IDs come from file paths, not frontmatter `name`.
- Skill permission rules use `action: "skill"`; `deny` hides a skill from the model, `allow` exposes it.
- Config and definition files reload live; no restart needed, but use `/reload` to force a full reload.
- Docs: <https://opencode.ai/docs/skills>, <https://opencode.ai/docs/agents>, <https://opencode.ai/docs/commands>, <https://opencode.ai/docs/mcp-servers>.
