# Plugin Recommendations

OpenCode plugins are npm packages (or local directories) that add tools, hooks, commands, agents, transforms and integrations. They are **not** Claude Code marketplace plugins: `/plugin install` and `claude plugin ...` do not apply here.

**Rule:** config (`formatter`, `permissions`, `agents`, `commands`, `mcp`, `lsp`) covers most needs. Recommend a plugin only for behavior config cannot express.

## Loading

Local plugin at `.opencode/plugins/<name>/index.ts` loads automatically:

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "project-policy",
  setup(ctx) {
    // hooks, tools, transforms
  },
})
```

Published packages and directories elsewhere go in `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "some-opencode-plugin@1.2.0",
    "@scope/opencode-plugin",
    "./plugins/local",
    { "package": "./plugins/company", "options": { "strict": true } }
  ]
}
```

- One entry loads every part of the package. TUI-only plugins belong in `cli.json`, not `opencode.json(c)`.
- A local directory without `package.json` exports uses root files named `server`/`index`, `tui`, `rpc`, `gui-experimental`.
- Options are read from `ctx.options` in `setup`.
- Project plugins are scoped to the location; global config affects every project. Check current config before recommending an addition.

## What plugins can do

| Capability | API |
| --- | --- |
| Hooks on prompts, model requests, tool calls | `ctx.<domain>.hook(...)` — see `/build/plugins/server#hooks` |
| Custom tools and namespaces | `ctx.tool.transform(...)` |
| Register agents, commands, skills | `ctx.agent.transform`, `ctx.command.transform`, `ctx.skill.transform` |
| Add / disable MCP servers | `ctx.mcp.transform` with `disabled: true` |
| Provider, model and websearch transforms | `ctx.provider.transform`, `ctx.model.transform`, `ctx.websearch.transform` |
| Local/Git references, worktree strategies | `ctx.reference.transform`, `ctx.worktree.transform` |
| Durable plugin-scoped JSON | `ctx.storage` |

## Detection → recommendation

| Codebase signal | Consider |
| --- | --- |
| Language server needed | use `lsp` in config first; a plugin only for custom LSP behavior |
| A rule must run on every prompt or tool call | local plugin with a verified hook |
| A custom tool is needed for project data | local plugin with `ctx.tool.transform` |
| Hide or override MCP servers per context | `ctx.mcp.transform` |
| Reusable instructions/workflows only | skill, not plugin |
| Repeated user-triggered prompt | command, not plugin |
| Skills from Claude Code marketplaces | those are discovered through `~/.claude/skills` compatibility — no OpenCode plugin needed |

## Discovery

- Docs: <https://opencode.ai/docs/plugins>, <https://opencode.ai/docs/build/plugins>, <https://opencode.ai/docs/build/plugins/server>.
- Use web search to find current OpenCode plugin packages; never guess a package name or version.
- Verify that a recommended package targets the OpenCode major version in use before suggesting it.
- No need to recommend a plugin just because a Claude Code plugin exists with a similar name.
