# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

ChiPanel — homelab & Minecraft server management console. Rust/Axum backend + SvelteKit (Svelte 5) frontend, packaged into a single ~50MB distroless container and run via a rootless Podman Quadlet (`chipanel.container`) on the target host (user `chiserv`, UID 1000). There is no CI/registry — deployment is manual image build + transfer (see Commands).

## OpenCode agent configuration (project scope)

OpenCode configuration lives in `.opencode/` at the repo root. `.claude/` is gitignored and belongs to Claude Code; do not put project config there.

- `opencode.jsonc` — skill permission rules and secret/lockfile guards. The skill catalog is deliberately reduced to an allowlist matching this project; a newly added skill stays hidden from the model until it is added to that list.
- `skills/opencode-automation-recommender/` — adapted from Anthropic's `claude-code-setup` plugin to OpenCode. Read-only; use it when re-auditing which automations the repo needs.
- `agents/reviewer.md`, `agents/security-reviewer.md` — read-only subagents.
- `commands/verify.md` — `/verify` runs the documented Rust/frontend checks.
- `skills/chipanel-design/` — point d'entrée de l'audit UI/UX ; les sources et licences des skills design sont recensées dans `docs/design-skills-inventaire.md`. Certains skills tiers sont installés mais masqués par l'allowlist, et certains sont explicites uniquement (`disable-model-invocation`). Vérifier leurs scripts et prérequis avant exécution.
- Astryx est une bibliothèque React. Pour ChiPanel Svelte, `astryx-svelte` adapte uniquement ses principes et patterns ; il n'installe ni ne porte la bibliothèque. Le CLI disponible peut répondre avec une version globale hors projet : ne pas confondre sa version avec une dépendance du frontend.

Gotcha: a rule `{ "action": "skill", "resource": "*", "effect": "deny" }` hides every globally installed skill from the model; only the later `allow` rules remain visible. Last matching rule wins. Config reloads live — no restart needed.

## Commands

**Backend** (from `backend/`):
- `cargo run` — dev server, listens on `HOST:PORT` (defaults to `127.0.0.1:25500`); also `make dev-backend` from repo root
- `cargo build --release` — release binary; also `make build-backend`
- `cargo test` — run tests; `cargo test <name>` for a single test. Test modules currently live in `routes/players.rs`, `minecraft/inventory.rs`, `minecraft/effects.rs`, `minecraft/permissions.rs`
- If no local Rust toolchain is available, validate backend changes via `podman build -f Containerfile .` instead — it runs the same `cargo build --release` inside the `rust:slim` build stage and will surface compile errors

**Frontend** (from `frontend/`):
- `npm run dev` — Vite dev server on `:5173`; proxies `/api` and `/ws` to `http://localhost:25500` (see `vite.config.js`), so a backend must already be running there
- `npm run build` — static build to `frontend/build/` (`adapter-static`, SPA fallback to `index.html`)
- `npm run check` — `svelte-check`. This repo has a batch of pre-existing `any`-typed errors in the `players`/`worlds`/`plugins` routes; don't treat the total error count as a regression signal on unrelated changes — compare against a baseline run of the same command
- No test runner is configured for the frontend (no vitest/jest/playwright in `package.json`)

**Container & deployment** (from repo root):
- `make build-container` — `podman build -t chipanel:latest -f Containerfile .` (multi-stage: `node:22-alpine` frontend build → `rust:slim` backend build → `gcr.io/distroless/cc-debian12` runtime)
- `make deploy-quadlet` — copies `chipanel.container` to `~/.config/containers/systemd/` and runs `systemctl --user daemon-reload`
- Redeploying a running instance in practice: build locally → `podman save` → `scp` to the host → `podman load` → `systemctl --user restart chipanel` (a `podman load` alone does not restart the running container). **Rebuild with `podman build --no-cache`** when validating a fix meant to change behavior — Podman's layer cache has silently shipped a stale frontend build here even after source changes.
- Always build/tag as `localhost/chipanel:latest` — that's the exact reference `chipanel.container`'s `Image=` line expects.

## Local preview

To visually check changes before pushing to the host, run the built image locally instead of relying on `npm run dev` (which needs a live backend on `:25500` anyway):

```bash
podman build -t localhost/chipanel:latest -f Containerfile .
podman rm -f chipanel-local 2>/dev/null
podman run -d --name chipanel-local -p 127.0.0.1:25501:25500 \
  -e HOST=0.0.0.0 -e PORT=25500 \
  -e ADMIN_USERNAME=admin -e ADMIN_PASSWORD=preview \
  -e RUST_LOG=info \
  localhost/chipanel:latest
```

Then open **http://localhost:25501** (login `admin` / `preview`). Port `25501` on the host maps to `25500` inside the container. `HOST=0.0.0.0` is required inside the container or the port mapping silently can't reach it (the app's own default is `127.0.0.1`, only overridden to `0.0.0.0` in the real deployed quadlet). No Podman socket, RCON, or Minecraft data volumes are mounted, so container/player/telemetry data reads as disconnected/default — this is for reviewing UI, routing, and auth, not for exercising real server integration. Stop it with `podman rm -f chipanel-local`.

Two preview-only gotchas (the deployed quadlet mounts real host dirs, so it never hits these):
- `/app/data` is root-owned in the image and the runtime runs as `USER 1000` — without a writable `DATA_DIR` the boot dies with `Failed to create telemetry DB dir: Permission denied`. Always mount a volume on `/app/data` (or set `DATA_DIR` to a writable path).
- A fresh named volume is root-owned too — `chown -R 1000:1000` it once from a throwaway container before first run.
- Browser calls go to `:25501` but the default `ALLOWED_ORIGINS` only lists `:25500` — pass `-e ALLOWED_ORIGINS=*` for local preview or API calls get CORS-rejected.

### Local preview on Windows / Docker Desktop (no Podman, no local Rust toolchain)

On a Windows dev box the daemon is Docker Desktop (WSL2); `podman` and `cargo` are absent
on the host and in WSL. The recipe above translates 1:1, with these specifics:

```bash
docker build --no-cache -t localhost/chipanel:latest -f Containerfile .
docker rm -f chipanel-local 2>/dev/null
docker run -d --name chipanel-local -p 127.0.0.1:25500:25500 \
  -e HOST=0.0.0.0 -e PORT=25500 \
  -e ADMIN_USERNAME=admin -e ADMIN_PASSWORD=preview \
  -e DATA_DIR=/tmp/chipanel-data \
  -e RUST_LOG=info \
  localhost/chipanel:latest
```

- Map **25500 → 25500**, not 25501. The frontend calls relative `/api/*`, so same-origin
  means no CORS at all and the default `ALLOWED_ORIGINS` (`:25500`) already matches. The
  `ALLOWED_ORIGINS=*` gotcha above only applies when the host port differs from 25500.
  Binding `127.0.0.1:` keeps the preview on localhost only.
- `DATA_DIR=/tmp/chipanel-data` sidesteps the root-owned `/app/data` + `USER 1000` boot
  failure without mounting/chowning a volume: `/tmp` is mode 1777 in
  `debian:bookworm-slim`. Data is ephemeral, which is fine for a preview.
- There is no `.dockerignore` in this repo, so `frontend/node_modules` (~64 MB here) is
  shipped in the build context and copied into the frontend builder before `npm ci` wipes
  it. Harmless but wasteful; adding one is the obvious fix if build times matter.
- Verified end-to-end: `GET /` → 200, `GET /api/health` → `{"status":"ok"}`, and
  `POST /api/auth/login` with `admin` / `preview` → JWT. As above, no Podman socket,
  Minecraft volumes or RCON are mounted, so telemetry/players read as disconnected.
- Observed harness quirk: `docker build ... *>&1 | Tee-Object -FilePath ...` returned
  **exit code 1** in PowerShell even though the build completed and the image was created.
  Confirm with `docker images` and grep the log for `ERROR`; don't trust that exit code.

## Architecture

**One container serves both halves.** The Axum backend serves `/api/*` and the `/ws` WebSocket, and falls back to `ServeDir`/`ServeFile` of the SvelteKit static build for everything else (`main.rs`) — there's no separate web server or reverse proxy for the frontend in production. `vite.config.js`'s dev proxy is what lets `npm run dev` and `cargo run` work together locally.

**Auth.** JWT bearer tokens (`auth::jwt`), verified per request by the `AuthUser` Axum extractor (`auth/middleware.rs`, implements `FromRequestParts`) — protected handlers just take `_auth: AuthUser` as a parameter and rejection happens before the handler body runs. Exception: `/ws` accepts the token as a `?token=` query param (browsers can't set custom headers during the WS handshake); everywhere else it must be an `Authorization: Bearer` header. `AppConfig` is injected via `Extension<Arc<AppConfig>>`, not app state — extract it the same way in new handlers.

**Multi-Container Engine Layer (`src/container/`).**
- `ContainerEngine` trait defines container lifecycle and metrics collection across runtimes.
- `PodmanEngine` talks to rootless Podman socket over HTTP (`hyper` + `UnixStream`) and orchestrates user Quadlets via D-Bus (`zbus`).
- `DockerEngine` connects to standard Docker sockets (`/var/run/docker.sock`, `/run/user/<uid>/docker.sock`) with 8-byte frame header demultiplexing.
- `AutoDetector` inspects available sockets on startup (`CONTAINER_ENGINE=auto|podman|docker`).

**Modular Game Drivers Layer (`src/engine/`).**
- `GameDriver` trait standardizes server lifecycle, command dispatch, telemetry, and moderation across game titles.
- `MinecraftDriver` implements complete Java & Bedrock support (RCON actor, 11 loaders, NBT parsing, Modrinth addons, Chunky, LuckPerms, lazymc).
- `PalworldDriver` and `ValheimDriver` provide ready-to-use dedicated server support for modern survival games.
- `GameEngineRegistry` is the thread-safe dynamic registry holding active driver instances.

**Telemetry Hub & Fast-Path Log Watcher.**
- Polled every 2 seconds by `websocket::WsHub`'s background loop (`spawn_telemetry_loop`), broadcasting container CPU/RAM and RCON tps/players to WebSocket clients.
- `minecraft::metrics::start_telemetry_sampler` reads host `/proc/stat` + `/proc/meminfo` and feeds `/api/metrics/history` and Discord alert thresholds.
- `minecraft::command_queue` pairs with a live log watcher for <50ms instant execution of deferred moderation commands upon player join detection.

**Minecraft config file access is intentionally narrow.** `AppConfig.systemd_config_dir` is only ever joined with the literal filename `minecraft.container` (`routes/server.rs`, backing the engine/version switcher). The deployed quadlet bind-mounts that *single file* (`.../systemd/minecraft.container:/app/systemd-config/minecraft.container`), not the whole shared Podman Quadlet directory — ChiPanel has no visibility into any other service's config on the host. If a feature needs another host file, bind-mount that file specifically; don't widen this to a directory mount.

**The version catalog is live-fetched from Mojang, not hardcoded.** `routes/engine_catalog.rs::fetch_version_catalog` pulls the official version manifest (`piston-meta.mojang.com/mc/game/version_manifest_v2.json`) so every official release *and* snapshot is selectable in the engine switcher; it's cached in memory for 1h (5min on failure) and falls back to a built-in list of the 102 releases (no snapshots) when offline. Validation is charset-first (`is_version_charset_safe` — the quadlet-injection guard) then a case-insensitive lookup that resolves to Mojang's **canonical casing**: snapshot ids are case-sensitive (`24w14a`), which is why `update_engine_handler` must never uppercase `VERSION` the way it does `TYPE`.

**Version → protocol mapping lives in `minecraft/version_meta.rs`**, fetched from PrismarineJS `minecraft-data` (`protocolVersions.json`) with a 1h cache and a built-in fallback of the 102 release entries. `update_engine_handler` is the **single source of truth** for a version change: it resolves `LATEST`/`SNAPSHOT` to a concrete version, writes `minecraft.container` (TYPE/VERSION) **and** `lazymc.toml` (`public.version` + `public.protocol`) together — the proxy hint must never drift from the server version or wake-on-connect breaks. It also reads `world/level.dat` (via `minecraft/worlds.rs::read_world_data_version`) and returns a non-blocking `warning` on a data-version mismatch. Note the PrismarineJS JSON is camelCase (`dataVersion`) — a missing `#[serde(rename)]` silently zeroes the field and disables that warning.

**A background watcher detects newly released versions.** `minecraft/version_watch.rs::start_version_watch` (spawned from `main.rs`, like the telemetry sampler) polls the same Mojang manifest hourly (15min retry on failure), refreshing the shared catalog cache from the same fetch — the watcher and the HTTP layer never double-fetch. When `latest.release` / `latest.snapshot` *changes* vs. the persisted baseline (`DATA_DIR/version_watch.json`), it raises a `new_release` / `new_snapshot` alert that survives restarts and is served as `version_watch` on `GET /api/server/engine` (the engine page renders the "new version" banner from it). The very first successful check only records a silent baseline, so fresh installs don't alert on weeks-old versions.

**Frontend state is three Svelte 5 rune-based singleton stores**, not a framework store library: `lib/stores/auth.svelte.js` (JWT in `sessionStorage`, validated against `/api/auth/me` on boot), `lib/stores/websocket.svelte.js` (the `/ws` connection, exponential-backoff reconnect, throttled telemetry, bounded 500-entry log buffer), and `lib/stores/preferences.svelte.js` (Dual-Mode Novice/Expert toggle with host hardware detection). `routes/+layout.svelte` is the only place that should own their connect/disconnect lifecycle and the login redirect (`$effect` blocks keyed on `auth.isAuthenticated`).

`frontend/src/routes/+page.svelte` is a thin re-export of `routes/dashboard/+page.svelte` (so `/` and `/dashboard` render the same component) — edit the dashboard route, not the root page. Novice onboarding lives in `routes/setup/+page.svelte`.

## Environment variables (`backend/src/config.rs`)

| Variable | Default | Purpose |
|---|---|---|
| `HOST` / `PORT` | `127.0.0.1` / `25500` | bind address — the deployed quadlet overrides `HOST=0.0.0.0` |
| `JWT_SECRET` | random per boot | set explicitly in production or every restart invalidates sessions |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` (or `ADMIN_PASSWORD_HASH`) | `admin` / random-generated, logged once | login credentials |
| `CONTAINER_ENGINE` | `auto` | container engine to use: `podman`, `docker`, or `auto` |
| `CONTAINER_SOCKET` (or `PODMAN_SOCKET` / `DOCKER_SOCKET`) | auto-detected | path to rootless Podman or Docker daemon socket |
| `GAME_DRIVER` (or `GAME_ENGINE`) | `minecraft` | primary game driver: `minecraft`, `palworld`, `valheim` |
| `CONTAINER_NAME` (or `PODMAN_CONTAINER_NAME` / `MINECRAFT_CONTAINER_NAME`) | `minecraft-server` | container name target for status and metrics |
| `ALLOWED_ORIGINS` | `http://127.0.0.1:25500,http://localhost:25500` | CORS; `*` disables the allow-list |
| `RCON_HOST` / `RCON_PORT` / `RCON_PASSWORD` | `127.0.0.1` / `25575` / empty | must match the game server's RCON configuration |
| `DATA_DIR` / `MINECRAFT_DATA_DIR` / `SYSTEMD_CONFIG_DIR` | chiserv-specific host paths | ChiPanel's own data, game server data, and Quadlet config mount |
| `TOOLS_SYNC_INTERVAL_SECS` | `86400` (24h) | background re-sync interval for the spark/chunky auto-installer (see below) |


## Tools auto-sync (spark + chunky + LuckPerms)

`minecraft/tools.rs` keeps the three operational tools installed and up to date for
whatever engine/version the server runs, so profiling (`spark`), world
pre-generation (`chunky`) and permissions (`luckperms`) never break after an
engine switch:

- **Engine detection** (`detect_engine`): reads `TYPE`/`VERSION` from the
  `minecraft.container` quadlet, then the `engine_config.json` state file, then
  the itzg `.install-*.env` markers in the data dir — in that order.
- **Fetch strategy**: chunky, luckperms and spark-the-mod come from Modrinth
  (filtered by loader + game version). spark-the-*plugin* (Paper/Purpur/Spigot)
  is NOT on Modrinth — it is fetched from spark's official Jenkins CI
  (`ci.lucko.me/job/spark/lastSuccessfulBuild`). Fabric additionally gets
  `fabric-api` (a required dependency of chunky-fabric).
- **Triggers**: `POST /api/tools/sync` (admin, on demand), automatically after
  every engine change (`update_engine_handler`), and on a background loop
  (`start_tools_sync_loop`, interval `TOOLS_SYNC_INTERVAL_SECS`). `GET
  /api/tools/status` is the read-only snapshot.
- Idempotent: already-current files are skipped; stale versions of the same tool
  (`spark-*`, `Chunky-*`, `LuckPerms-*`, `fabric-api-*`) are removed before a
  fresh install.

## LuckPerms data migration across engine switches

LuckPerms stores its data in a *platform-specific* directory
(`mods/luckperms` on Fabric, `config/luckperms` on Forge/NeoForge,
`plugins/LuckPerms` on Paper/Purpur/Spigot/Folia), so switching engine would
silently orphan the permissions. `minecraft/luckperms.rs` handles this:

- On every engine change (`update_engine_handler`), the current data dir is
  **backed up** to `<DATA_DIR>/luckperms-backups/<timestamp>/` *before* the config
  is rewritten, then **restored** into the new engine's location *before* the
  server restarts (never clobbers a non-empty target).
- Manual control: `GET /api/tools/luckperms/backups` (list),
  `POST /api/tools/luckperms/backup`, `POST /api/tools/luckperms/restore`
  (body `{ "name": "<backup>" }`, latest when omitted).

## Notes from prior work in this repo

- The static prototype `bento_prototype.html` at the repo root, and the frontend route it inspired (`routes/bento/`), are a pre-production design exploration — not part of the shipped app. The real UI is `routes/dashboard` and its components, which already have WebSocket reconnect/error states, confirmation dialogs on destructive actions, and real alert thresholds the bento mockup never had. Nothing links to `routes/bento/`; it's safe to delete if it reappears.
- `RCON_PASSWORD` and `ADMIN_PASSWORD` are currently the same value in the deployed quadlet — a known credential-reuse issue across two different trust boundaries, not yet addressed.

## Svelte-check "Unused CSS selector" — faux positifs (ne PAS supprimer)

Depuis le Design Council IV, `npm run check` affiche ~58 warnings `Unused CSS selector` qui sont
des **faux positifs** : les règles sont utilisées à l'exécution mais svelte-check ne le voit pas.
Deux familles :

1. **Classe passée à un composant** (ex. `<Inbox class="empty-icon" />`, `<CheckCircle2 class="text-green" />`,
   `<MessageSquare class="icon-blue" />`) : la classe est transmise à la racine `<svg>` du composant,
   le CSS scopé s'applique (hash du composant parent), mais l'analyseur ne trace pas la forward.
2. **Classe passée via prop de composant** (ex. `<Modal class="modal world-modal" backdropClass="modal-backdrop--dim">`) :
   svelte-check ne peut pas statiquement voir la chaîne, donc flag la règle scopée correspondante.

Règle : supprimer UNIQUEMENT un sélecteur si `rg 'class=.*<sel>'` ne renvoie **aucun** usage dans le fichier.
Exemple réellement mort récemment supprimé : les 5 règles `.segmented-control`/`.segment-btn*` de
ModpackCatalogBrowser (UI segmented retirée depuis longtemps).

## Pattern A11y modale (contrat, Design Council IV)

`ui/Modal.svelte` est le shell canonique : `role="dialog"` + `aria-modal` + `aria-labelledby` +
`tabindex="-1"` sur le panneau, focus-in au premier focusable, focus-restore à la fermeture, ESC
via `svelte:window`, Tab trap, clic backdrop optionnel (`closeOnBackdrop`). Gardes busy dans
`onclose` (`submitting ? null : onClose()`). Pour une modale legacy non migrée : ajouter
`tabindex="-1"` au `role="dialog"` et `onkeydown stopPropagation` aux divs cliquables (backdrop/panneau)
silencie les warnings a11y sans changer le comportement ni le rendu.

## Initialiseur de $state depuis une prop — svelte-ignore

`let x = $state(initialProp)` (capture initiale volontaire, synchro par `$effect` si besoin) déclenche
`state_referenced_locally`. Comportement voulu → commenter la ligne avec
`// svelte-ignore state_referenced_locally` au lieu de "corriger" la réactivité.
Exemples : `formWorld` (ChunkyPanel), `filterTargetDir` (InstalledPluginsList), `selectedProjectType` (ModrinthCatalogBrowser).

## Design tokens & kit UI (Design Council V)

- **Source unique** : `frontend/src/lib/styles/tokens.css`. Aucun `:root` ni hex dans `app.css` ;
  aucun `var(--x)` non défini. Avant tout commit frontend : `cd frontend && npm run check:tokens`.
- **Shell** : toute route cockpit utilise `<div class="page-stack">` (max 1380px, gap 24px).
  Références : `/engine` et `/dashboard`. Pas de wrapper `.xxx-page` local.
- **Kit** : `PageHeader`, `KpiGrid`/`KpiCard`, `Callout`, `SearchBar`, `Modal`, `ConfirmDialog`,
  `EmptyState`, `Spinner`, `CategoryTabs`, `ChecklistCard`, `HeroBanner`.
- **Interdits** : `confirm()`/`alert()` natifs, toast local, `apiFetch` quand `apiGet/apiPost/apiDelete`
  suffit, hex dans un `<style>` (sauf `/* token-ok: raison */`).
- **Toast enfant** : passer `onToast={toast.forward}` (mappe `danger` → `error`).
- **Piège CRLF** : les scripts de remplacement doivent matcher `\r?\n` ; un regex en `\n` seule
  échoue silencieusement sur ces fichiers (c'est ce qui avait laissé des wrappers de page en place).

## Design Council VI — garde-fou anti-duplication (2026-11-23)

Voir `design.md` §17 et `docs/superpowers/specs/2026-11-23-ui-unification-design.md`.

- **Un seul `@keyframes spin`** : il vit dans `src/app.css`. Les 25 copies locales ont été supprimées.
  Piège Svelte vérifié en live : quand aucun `@keyframes` local n'est déclaré, le compilateur
  **ne renomme pas** `animation: spin …` ; la règle référence donc bien le keyframe global
  (`getComputedStyle(el).animationName === "spin"`). Ne pas réintroduire de keyframe local.
- **`npm run check:tokens` fait plus que les tokens** : il calcule les 89 sélecteurs canoniques
  depuis `app.css` + `tokens.css`, compare les redéfinitions locales à
  `frontend/scripts/ui-baseline.json`, impose le format `<title> … | ChiPanel</title>` sur toutes
  les routes et `lang="fr"` dans `app.html`. Pour autoriser une nouvelle variante locale, ajouter
  le chemin (relatif à `src/`) dans `ui-baseline.json` avec la raison, jamais en régénérant en silence.
- **Wrappers de page** : `.page-stack` partout ; `.page-stack--full` (dans `tokens.css`) **uniquement**
  pour `/console` et `/files`. Aucune classe `xxx-page` locale.
- **`.sr-only` et `.btn-md`** sont des primitives globales (`app.css`) ; ne pas les redéfinir.
- **Titres / langue** : un `<title>` par route, suffixe ` | ChiPanel`, aucun tiret cadratin (R-02),
  `lang="fr"`. `routes/+page.svelte` (ré-export du dashboard) a aussi son `<title>`.
- **`/setup`** : un seul `<main>` (celui de `+layout.svelte`), un `<h1 class="sr-only">` dans le
  wizard, une seule bascule de mode (header global). Le wizard ne monte plus `ModeSwitch`.
- **Mobile ≤ 640px** : les contrôles du header font au moins 44×44 (`+layout.svelte` +
  `ModeSwitch.svelte`, y compris la variante `.compact` qui sinon reste à 26px de haut).
- **Favicon** : `static/favicon.png` (32×32) est la seule icône, référencée dans `app.html` et
  `manifest.webmanifest` (`sizes: "32x32"`, `purpose: "any"`). `sizes: "any"` avec un PNG
  déclenche un warning Chrome « Resource size is not correct ».
- **Vérification live** : `:25500` sert l'image conteneur (potentiellement stale). Pour valider le
  source, lancer `npm run dev` (`:5173`, proxy `/api` → `:25500`) et naviguer **en SPA par clics**
  sur les liens de la sidebar : les `page.goto` répétés rejouent `auth.init()` et finissent par
  perdre le jeton `sessionStorage` sur le preview, ce qui renvoie vers `/login` et pollue la console
  de 401. À 390px la sidebar est hors écran : utiliser `page.evaluate` + `a.click()` plutôt qu'un
  clic Playwright (qui exige la visibilité).

## Design Council VII — grammaire Double-Bezel (2026-11-24)

Voir `design.md` §18. Le cadre de `/engine` est désormais **global**, pas recopié par page.

- **Sélecteurs canoniques ajoutés à `app.css`** : `.bezel-frame`, `.bezel-panel`, `.micro-label`,
  `.toolbar`, `.tag` + variantes `.tag-blue/green/purple/orange/danger`. Ne jamais les redéfinir
  dans un `<style>` scopé : `check-tokens.mjs` bloque (baseline `scripts/ui-baseline.json`).
- **`.card` / `.card-header`** : bordure `--border-subtle` + `var(--bevel-top)`. C'est le contrat
  unique de toutes les cartes, y compris `/engine` (revenu de 16px à `var(--radius-card)`).
- **`KpiGrid`** : `framed=true` par défaut → cadre `.bezel-frame` autour des `KpiCard`. Passer
  `framed={false}` uniquement si la grille est déjà dans un autre bezel.
- **`EmptyState`** : nouveau prop `framed` → `.bezel-panel` + médaillon d'icône. Utilisé sur les
  états vides de page (`/players`, `/worlds`, `/audit`, `/backups`, `/engine`).
- **`/engine` normalisé** : plus aucun `rgba(...)` littéral, gradient ou 16px ; `.config-alert` →
  `Callout`, `.tag`/`.toolbar` locaux supprimés. Les couleurs passent par `--accent-*-bg/border/text`.
- **`localizeServerError()`** (`src/lib/utils/apiMessages.js`) : point d'entrée unique pour traduire
  les messages d'erreur Rust affichés tels quels. Ajouter une entrée là, pas dans deux routes.
- **Garde-fou** : `check-tokens.mjs` n'analyse que le contenu `<style>` et ne matche que les
  sélecteurs **simples** (`.tag-meta` ≠ `.tag`, `.group-avatar.badge-danger` ≠ `.badge-danger`).
  Si un nouveau sélecteur canonique est ajouté à `app.css`, régénérer `ui-baseline.json` avec la
  même logique, sinon les variantes locales existantes échouent à tort.
- **Langue** : tout nouveau libellé est en français. Les tooltips anglais restants dans des
  composants secondaires sont une dette mineure, pas un motif de régression.
- **Preview** : après un changement frontend, `:25500` doit être reconstruit
  (`docker build --no-cache -t localhost/chipanel:latest -f Containerfile .`, puis
  `docker rm -f chipanel-local` + `docker run` avec `DATA_DIR=/tmp/chipanel-data`). Sans
  `--no-cache`, Podman/Docker sert l'ancien build. Vérifier ensuite `lang="fr"`, le titre et le
  favicon sur `:25500` pour confirmer que l'image est fraîche.
- **Piège conteneur après redémarrage du harness** : un redémarrage du serveur/agent peut tuer
  `chipanel-local` (`Exited (255)`) sans qu'il y ait de panic backend (les logs ne montrent que
  les WARN « fichier absent » du preview). `docker start chipanel-local` suffit à le relancer
  sur la même image : **ne pas reconstruire** inutilement. Toujours confirmer avec
  `docker ps --filter name=chipanel-local` avant de conclure qu'une vérification `:25500` est
  valide. Les 404 `/raclette-table.png`, `/src/App.jsx` et les `ws proxy ECONNREFUSED` vus dans
  les logs Vite viennent d'un autre onglet/projet et de la brève coupure du conteneur, pas de
  ChiPanel.
