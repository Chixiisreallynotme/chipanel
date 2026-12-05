# Agent Recommendations

Agents are reusable assistant profiles. A `subagent` runs in its own child session with fresh context and its own permissions; the parent gets a report when it finishes.

**Rule:** OpenCode already ships `build`, `plan`, `general` and `explore`. Recommend a custom agent only when the work needs a distinct system prompt or permission boundary.

## File format

`.opencode/agents/<id>.md`:

```md
---
description: Review changes for correctness and regressions
mode: subagent
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: deny
---

Review the current changes. List findings in severity order with file and line references.
```

The Markdown body becomes the agent's system prompt. A string `name` in frontmatter overrides the path-derived ID; nested paths become `team/reviewer`.

| Field | Use |
| --- | --- |
| `description` | Needed so the model knows when to launch it |
| `mode` | `subagent` (child only), `primary`, or `all` |
| `model` | `provider/model` with optional `#variant`; omit to inherit the parent session model |
| `permissions` | Ordered rules; last match wins |
| `steps` | Max model steps before it must summarize |
| `hidden` | Remove from listings and subagent catalog |
| `color` | Six-digit hex UI color |

Parent agents can be limited with `subagent` permission rules:

```jsonc
{
  "agents": {
    "build": {
      "permissions": [
        { "action": "subagent", "resource": "*", "effect": "deny" },
        { "action": "subagent", "resource": "reviewer", "effect": "allow" }
      ]
    }
  }
}
```

## Agent ideas by signal

### reviewer — large or frequently changed codebase

Read-only review agent. Permissions: deny `edit`, `shell`. System prompt: "Review the current diff. Report findings by severity with file and line references. Focus on regressions, error handling and violations of the repo's documented conventions." Point it at `AGENTS.md`, `CLAUDE.md`, `design.md`, `docs/`.

### security-reviewer — auth, secrets, user data

**Signals:** JWT/session code, login routes, plaintext credentials, `.env` files, RCON, remote APIs.
Permissions: deny `edit`, `shell`, `webfetch`. Ask it to check authorization boundaries, secret exposure, injection and SSRF, and to cite exact lines.

### performance-reviewer — hot paths and tight budgets

**Signals:** telemetry loops, per-request work, explicit RAM/CPU budgets (for ChiPanel: `<25 Mo` backend, latency `<5 ms`).
Permissions: read-only. Ask for allocation hotspots, blocking calls on async paths, and missing bounds.

### test-writer — tests exist but coverage is thin

**Signals:** test modules in source files, no frontend test runner, explicit verification commands.
Permissions: allow `edit`, deny `shell`. Ask it to follow existing test style and add a regression test first.

### api-documenter — many routes and a docs file

**Signals:** route handlers, `docs/api-reference.md`, OpenAPI files.
Permissions: allow `edit`. Ask it to update the existing doc rather than creating a parallel one.

## Quick reference

| Signal | Agent |
| --- | --- |
| Large codebase / frequent changes | `reviewer` |
| Auth, payments, secrets | `security-reviewer` |
| Performance budget or hot loop | `performance-reviewer` |
| Few tests vs source | `test-writer` |
| Routes without docs | `api-documenter` |
| Exploratory question only | built-in `explore` |
| Planning without edits | built-in `plan` |

Keep 1-2 agents. Prefer read-only permissions for reviewers. Do not set an explicit model unless the provider is known to support it; inherited models keep the setup portable.
