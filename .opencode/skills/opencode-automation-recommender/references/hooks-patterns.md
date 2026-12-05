# Guardrail Recommendations (OpenCode)

OpenCode has no `.claude/settings.json` hooks. Automatic behavior comes from three places:

1. **`formatter`** in `opencode.jsonc` — format files after `write`, `edit` or `patch`.
2. **`permissions`** in `opencode.jsonc` — ordered `allow` / `ask` / `deny` rules before a tool runs.
3. **Plugins** (`@opencode/plugin`) — behavioral hooks, tools and transforms when config is not enough.

**Rule:** recommend the simplest mechanism that works. Config before plugin.

## Formatter

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "formatter": true
}
```

Enables the available built-in formatters for the project's languages. Check <https://opencode.ai/docs/formatters> for the current list and for custom formatter configuration before claiming a specific tool (rustfmt, prettier, ruff, gofmt) is supported.

**Recommend when:** a formatter is configured in the repo (`.prettierrc`, `rustfmt.toml`, `ruff.toml`, `go.mod`, `tsconfig.json`) and edits should stay formatted without thinking.

## Permissions

```jsonc
{
  "permissions": [
    { "action": "edit", "resource": ".env", "effect": "deny" },
    { "action": "edit", "resource": ".env.*", "effect": "deny" },
    { "action": "edit", "resource": "*.pem", "effect": "deny" },
    { "action": "edit", "resource": "Cargo.lock", "effect": "deny" },
    { "action": "shell", "resource": "git push *", "effect": "ask" }
  ]
}
```

- Rules run in order; **the last matching rule wins**. Put broad rules first, exceptions last.
- Common actions: `shell`, `edit`, `read`, `glob`, `grep`, `webfetch`, `websearch`, `skill`, `subagent`, `external_directory`.
- `read` / `edit` resources expand `~` and `$HOME`; shell resources are raw command text.
- Use `ask` for risky but legitimate actions, `deny` for paths that must never be touched.
- `agents.<id>.permissions` narrows rules to one agent; global rules apply before agent rules.

### Detection → rule

| Signal | Rule |
| --- | --- |
| `.env`, `.env.*`, `credentials.json`, `secrets.yaml` | `edit` deny |
| `chipanel.container` or other files holding plaintext credentials | `edit` ask or deny (see repo security docs) |
| `Cargo.lock`, `package-lock.json`, `pnpm-lock.yaml` | `edit` deny — only package managers change these |
| `.git/` internals | `edit` deny |
| Deploy / push / destructive shell | `shell` ask |
| A large global skill catalog | `skill` deny-all + allowlist of project skills |

## Plugin hooks

When config cannot express the behavior, recommend a local plugin in `.opencode/plugins/<name>/index.ts` loaded automatically, or a package listed in `plugins`:

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "project-policy",
  setup(ctx) {
    ctx.session.hook("prompt", (event) => {
      // inspect or rewrite the incoming prompt before it is admitted
    })
  },
})
```

Other hook domains and transforms are documented at <https://opencode.ai/docs/build/plugins/server#hooks>. Do not invent hook names; verify them against the current docs before writing an example. Plugins can also register tools, commands, agents, MCP transforms and skill transforms.

**Recommend a plugin when:** a repeated safety check must run automatically on every prompt or tool call, or a custom tool/integration is required. Otherwise prefer permissions or a skill.

## Verification instead of hooks

For checks that should run at a human-chosen moment (tests, type checks, builds), recommend a slash command — see `commands-reference.md`. This avoids slowing every edit with a full build.

## Quick reference

| If you see | Recommend |
| --- | --- |
| Formatter config present | `formatter: true` |
| `.env` / secrets in tree | `edit` deny on those paths |
| Lock files | `edit` deny |
| Risky deploy commands | `shell` ask |
| Too many skills advertised | `skill` deny-all + project allowlist |
| Repetitive automatic policy | local plugin with a verified hook |
| Test/build commands | slash command, not an edit hook |
