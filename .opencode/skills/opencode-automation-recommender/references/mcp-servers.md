# MCP Server Recommendations

MCP servers give OpenCode tools for external services, live documentation and browser automation.

**Rule:** check `opencode mcp list` first. Never recommend a server that is already connected and covering the need. Use web search for servers specific to the codebase's services.

## Setup in OpenCode

```bash
opencode mcp add context7 --url https://mcp.context7.com/mcp      # project scope
opencode mcp add context7 --global --url https://mcp.context7.com/mcp  # all projects
opencode mcp list
```

Prefer the CLI so unrelated config is preserved. Project config lives in `opencode.jsonc` / `.opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "docs": { "type": "remote", "url": "https://mcp.example.com/mcp" },
      "local": {
        "type": "local",
        "command": ["npx", "-y", "some-mcp"],
        "environment": { "API_KEY": "{env:MY_API_KEY}" },
        "disabled": false
      }
    }
  }
}
```

- Use `{env:VAR}`, never inline secrets. Missing variables become empty strings.
- Remote servers use OAuth by default. If `mcp list` says "needs authentication", tell the user to run `/mcps`, select the server and sign in. Do not run interactive auth through a non-interactive shell.
- Commit project config to share the same servers with the team; keep credentials in environment variables.
- Diagnostics: `~/.local/share/opencode/log/opencode.log` with `OPENCODE_LOG_LEVEL=DEBUG`. There is no `claude --mcp-debug` equivalent.

## Documentation & knowledge

### context7
**Recommend when:** the project uses popular libraries/SDKs and the agent needs current API signatures instead of training-data guesses.
**Signals:** React, Vue, Svelte, Axum, Express, FastAPI, Django, Prisma, Drizzle, cloud SDKs, LLM SDKs.
**Value:** live documentation lookups, fewer hallucinated APIs.

### Exa
**Recommend when:** research, current information, examples outside the repository.

## Browser & frontend

### Playwright MCP
**Recommend when:** UI work, component testing, screenshot review, form flows, visual debugging.
**Signals:** frontend framework in `package.json`, `playwright.config.*`, component directories.
**Value:** the agent can drive the running app, capture screenshots and verify behavior.

### browse / browser tools
**Recommend when:** the user's real browser session, tabs or local files need to be shown. These are harness tools, not always plain MCP servers — check what is already available before adding anything.

## Databases

| Server | Recommend when |
| --- | --- |
| Supabase MCP | `@supabase/supabase-js` or Supabase project detected |
| Convex MCP | `convex` dependency, `convex/`, `convex.json`; run via `npx convex mcp start` |
| PostgreSQL MCP | raw SQL / PostgreSQL without an ORM |
| Neon MCP | Neon serverless Postgres |
| Turso MCP | Turso / libSQL |

## Version control & DevOps

| Server | Recommend when |
| --- | --- |
| GitHub MCP | GitHub remote, PR/issue workflow, Actions |
| GitLab MCP | GitLab remote |
| Linear MCP | `ABC-123`-style issue references, sprint workflow |

## Cloud, monitoring, communication

| Server | Recommend when |
| --- | --- |
| AWS MCP | `@aws-sdk/*`, Terraform, CDK, Lambda |
| Cloudflare MCP | Workers, Pages, R2, D1 |
| Vercel MCP | Vercel deployment and configuration |
| Sentry MCP | `@sentry/*`, production error triage |
| Datadog MCP | APM, logs, metrics |
| Slack MCP | deployment notifications, incident updates |
| Notion MCP | docs and knowledge base |

## Containers

| Server | Recommend when |
| --- | --- |
| Docker MCP | `Dockerfile`, `docker-compose.yml`, container log inspection |
| MCP_DOCKER / docker mcp gateway | Docker Desktop environments |
| Kubernetes MCP | manifests, Helm charts, cluster debugging |

## Quick detection table

| Look for | Suggests |
| --- | --- |
| Popular npm/crate libraries | context7 |
| Frontend + no browser tooling | Playwright MCP |
| `@supabase/supabase-js` | Supabase MCP |
| `convex` / `convex.json` | Convex MCP |
| `pg`, `postgres`, SQL migrations | PostgreSQL MCP |
| GitHub remote | GitHub MCP |
| Linear refs | Linear MCP |
| `@aws-sdk/*` | AWS MCP |
| `@sentry/*` | Sentry MCP |
| `docker-compose.yml` | Docker MCP |
| `@anthropic-ai/sdk` | context7 for Anthropic docs |
