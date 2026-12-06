# 06 — Outillage Rust, MCP, benchmarks, CI

> **Périmètre :** chaîne Rust, serveurs MCP, skills, harnais benchmark, CI, debug/profiling.
> **Versions vérifiées :** 6 décembre 2026 (crates.io, GitHub Releases).

---

## 0. Constats dépôt

| Constat | Preuve | Conséquence |
| :--- | :--- | :--- |
| Aucun workflow CI | `.github/` absent | Tout est à créer. |
| Un seul crate binaire | `backend/Cargo.toml` | Benches/fuzz = cibles séparées. |
| `Cargo.lock` présent | `backend/Cargo.lock` | `--locked` partout. |
| Pas de toolchain épinglée | pas de `rust-toolchain.toml` | Dérive local/CI/image. |
| Profil release agressif | `opt-level="z"`, `lto`, `panic=abort` | CPU non mesuré ; `abort` interdit `catch_unwind`. |
| Containerfile non reproductible | `rust:bookworm` non digesté, `cargo build` sans `--locked` | Builds divergents. |
| Prometheus non auth + placeholders | `routes/metrics.rs` | Gate P0. |
| Tokens API admin-équivalents | `auth/middleware.rs` | Token k6/MCP dédié obligatoire. |
| Skills en allowlist | `.opencode/opencode.jsonc` | Ajouter les 4 nouveaux skills. |
| Azalea 26.3 non publié | crates.io max 26.1 | Commit git ou ViaProxy. |

---

## 1. Chaîne Rust

| Outil | Version | Rôle | CI |
| :--- | ---: | :--- | :--- |
| `cargo-nextest` | 0.9.152 | Tests parallèles | PR |
| `insta` | 1.49.0 | Snapshots | PR |
| `proptest` | 1.12.0 | Propriétés | PR |
| `cargo-mutants` | 27.1.0 | Mutations | PR ciblé + nightly |
| `loom` | 0.7.3 | Concurrence bas niveau | Nightly |
| `miri` | nightly | UB | Weekly |
| `cargo-fuzz` | 0.13.2 | Fuzzing | Nightly |
| `sccache` | 0.21.0 | Cache | Build CI |
| `mold` | 3.0.0 | Linker | Local/release |
| `wild` | 0.11.0 | Linker pré-1.0 | Local |
| `cargo-chef` | 0.1.78 | Docker cache | Containerfile |
| `cargo-bloat` | 0.12.1 | Taille | Weekly |
| `cargo-udeps` | 0.1.61 | Dépendances inutiles | Nightly |
| `cargo-machete` | 0.10.1 | Dépendances inutiles rapide | PR |
| `cargo-deny` | 0.22.3 | Advisories/licences | PR |
| `cargo-audit` | 0.23.0 | RustSec | Release |
| `cargo-vet` | 0.10.3 | Supply chain | Weekly/release |
| `cargo-geiger` | 0.14.0 | unsafe | Weekly |
| `cargo-zigbuild` | 0.24.1 | Cross glibc/musl | Release |

### Config nextest

```toml
[profile.ci]
fail-fast = false
retries = 0
slow-timeout = { period = "120s", terminate-after = 2, grace-period = "10s" }

[profile.ci.junit]
path = "junit.xml"
```

Commandes :

```bash
cd backend
cargo nextest run --profile ci --lib --bins --tests
cargo test --doc
INSTA_UPDATE=no cargo nextest run --profile ci
```

### Mutants

```toml
exclude_globs = ["src/main.rs"]
exclude_re = ["impl (Debug|Display|Default)"]
timeout = 120
```

```bash
git diff origin/main...HEAD > git.diff
cargo mutants --in-diff git.diff --no-shuffle --jobs 2 --timeout 120
```

### Miri / loom / fuzz

- Miri ne gère pas FFI (`statvfs`, `rusqlite`, cgroup) : parser purs uniquement.
- Loom ne modélise pas Tokio : uniquement primitifs maison.
- Fuzz : `rcon_frame`, `server_properties`, JSON-RPC MSMP, NBT.

```bash
MIRIFLAGS="-Zmiri-strict-provenance" cargo +nightly miri test --lib
cargo +nightly fuzz run rcon_frame -- -max_total_time=60 -rss_limit_mb=2048
```

### Build/taille

```bash
RUSTC_WRAPPER=sccache cargo build --release --locked
RUSTFLAGS="-C link-arg=-fuse-ld=mold" cargo build --release --locked
cargo bloat --release --crates -n 25
cargo machete
cargo +nightly udeps --all-targets --all-features
```

`opt-level="z"` peut coûter du CPU ; mesurer `z` vs `s` vs `3` avec hyperfine/k6.

### cargo-chef

```dockerfile
FROM rust:1.100.1-bookworm AS chef
RUN cargo install cargo-chef --locked --version 0.1.78
WORKDIR /app

FROM chef AS planner
COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/src ./src
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS builder
COPY --from=planner /app/recipe.json .
RUN cargo chef cook --release --locked --recipe-path recipe.json
COPY backend/src ./src
RUN cargo build --release --locked --bin chipanel
```

### Supply chain

```toml
[graph]
targets = ["x86_64-unknown-linux-gnu", "aarch64-unknown-linux-gnu"]
all-features = true

[advisories]
ignore = []

[bans]
multiple-versions = "warn"
wildcards = "deny"

[sources]
unknown-registry = "deny"
unknown-git = "deny"

[licenses]
confidence-threshold = 0.93
allow = ["Apache-2.0", "MIT", "BSD-3-Clause", "ISC", "Unicode-3.0", "Zlib", "MPL-2.0"]
```

Ne pas bannir `openssl` avant la migration rustls.

### Cross

```bash
cargo zigbuild --release --target aarch64-unknown-linux-gnu.2.36 --locked
cargo zigbuild --release --target x86_64-unknown-linux-musl --locked
CROSS_CONTAINER_ENGINE=podman cross build --release --target aarch64-unknown-linux-gnu
```

---

## 2. Serveurs MCP

| MCP | Version | Usage | Risque |
| :--- | ---: | :--- | :--- |
| `rust-analyzer-mcp` | 0.4.0 | Navigation Rust | Exécute build scripts/proc macros ; dépôt trusted. |
| `r3bl` | 1.1.4 | Alternative | Même classe. |
| `docs-rs-mcp` | 1.0.1 | Docs crates | Réseau/npm ; sortie non fiable. |
| `cratesio-mcp` | 0.7.0 | Versions/dépendances | Rate limit ; local read-only. |
| `cargo-mcp` | 0.2.0 | Cargo commands | **Élevé** : `cargo_run`, build scripts, manifeste. |
| `podman-mcp-server` | 0.0.15 | Conteneurs | **Critique** : socket = contrôle total. |
| `mcp-grafana` | 2.5.0 | Dashboards/Prometheus | Service account Viewer, scopes. |
| `sentry-mcp` | 4.6.0 | Erreurs/traces | PII, OAuth, org/projet limité. |
| `semgrep` | 1.188.0 | Scan statique | Local, pas d'upload. |
| `rmcp` | 3.12.1 | Construire le MCP ChiPanel | Auth/audit à implémenter. |

Configuration OpenCode : `mcp.servers`, tout `enabled: false` par défaut, tokens via `{env:...}`. Podman MCP et cargo MCP en session jetable uniquement.

---

## 3. Skills

Emplacement : `.opencode/skills/<slug>/SKILL.md`. Ajouter les allowlist dans `.opencode/opencode.jsonc`.

| Skill | Contenu | Gate |
| :--- | :--- | :--- |
| `minecraft-perf` | Boucle mesure, flags 26.3, view/sim, cgroup/PSI, hibernation, anti-patterns. | Baseline + 3 runs + p50/p95/p99. |
| `msmp` | Méthodes/notifications, auth/Origin/TLS, fallback, tests. | Mock WS + Paper nightly. |
| `chipanel-bench` | k6, Azalea, cgroup, spark, seuils, artefacts. | 3 runs, CV < 5 %, runner N100. |
| `chipanel-mcp` | Outils, scopes, risk tiers, audit, OWASP. | Tests escalade/replay. |

---

## 4. Harnais benchmark

### Architecture

```
[Hôte load generator]                         [N100]
  k6 (API panel)  ───────── HTTP ───────────▶  ChiPanel :25500
  Azalea bots     ───────── MC ─────────────▶  Paper :25565
                                                │
  Prometheus ◀── /api/metrics/prometheus ───────┘
      ├── node_exporter (CPU/RAM/PSI/RAPL)
      └── sampler cgroup
  Grafana
```

Le générateur ne doit pas partager le CPU du serveur. Pour publier : runner N100 dédié, jamais GitHub-hosted.

### k6

| Scénario | Charge | Durée |
| :--- | :--- | ---: |
| smoke | 1 VU | 30 s |
| baseline | 10 VUs | 5 min |
| load | 100 VUs | 10 min |
| stress | 10→300 req/s | 10 min |
| max | 50→2000 req/s | 5 min |
| soak | 50 VUs | 2 h |

Seuils : failed < 0,1 %, p95 < 5 ms, p99 < 20 ms, RSS < 25 Mo, CPU idle < 1 %, startup < 1 s.

Utiliser `handleSummary` (pas `--summary-export`). Token dédié via header `X-API-Key`, jamais en query string.

### Serveur Minecraft

| Scénario | Charge | Mesures |
| :--- | :--- | :--- |
| Idle | 0 joueur | CPU/RAM, GC, TPS |
| Join ramp | 1 bot/s → N | joins, chunks, MSPT |
| Steady idle | N bots immobiles | chunks/entités, RAM/joueur |
| Exploration | bots qui marchent | chunk gen/load |
| Redstone/farms | monde test | MSPT, hoppers, pathfinding |
| Save/backup | `save-all flush` + backup | spike I/O |
| Hibernation | 2 cycles | RAM, réveil |
| Modpack | pack épinglé | startup, heap, GC |

Monde pré-généré, seed fixe, `online-mode=false` sur réseau isolé, même snapshot entre runs.

### Azalea

Azalea 0.16+mc26.1 ; HEAD 26.3 non publié. Épingler commit git ou ViaProxy. Binaire `bench/azalea`, jamais dans le backend. Bots immobiles pour la reproductibilité.

### cgroup/PSI

| Fichier | Champs |
| :--- | :--- |
| `cpu.stat` | `usage_usec`, `nr_throttled`, `throttled_usec` |
| `memory.current/peak/max/high` | octets |
| `memory.events` | `high`, `max`, `oom`, `oom_kill` |
| `io.stat` | `rbytes`, `wbytes`, `rios`, `wios` |
| `pids.current` | threads/process |
| `*.pressure` | `some`/`full`, avg10/60/300 |

Chemin : `/sys/fs/cgroup$(awk -F: '$1==0 {print $3}' /proc/$pid/cgroup)`. Fallback `podman stats`.

### Prometheus/Grafana

Prometheus 3.16, Grafana 13.3, node_exporter 1.13. Optionnel : 200–400 Mo sur N100. Lancer sur hôte séparé ou pendant les campagnes.

**Gate :** l'endpoint Prometheus actuel est non auth et contient des placeholders. Ne pas construire de dashboards dessus avant correction.

### hyperfine / criterion / divan

```bash
hyperfine --warmup 3 --runs 20 --export-json bench/out/startup.json \
  './target/release/chipanel --help'
cargo bench --bench parsing -- --save-baseline main
```

Choisir **un seul** framework de bench suivi en CI (criterion pour l'historique, divan pour l'itération).

---

## 5. CI GitHub Actions

### PR minimale

```yaml
name: ci
on: [pull_request, push]
permissions: { contents: read }
jobs:
  rust:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7.0.1
      - uses: dtolnay/rust-toolchain@master
        with: { toolchain: "1.100.1", components: rustfmt, clippy }
      - uses: Swatinem/rust-cache@v2.9.3
        with: { workspaces: "backend -> target" }
      - uses: taiki-e/install-action@v2.90.16
        with: { tool: cargo-nextest,cargo-deny,cargo-machete }
      - run: cargo fmt --all -- --check
        working-directory: backend
      - run: cargo clippy --all-targets --all-features -- -D warnings
        working-directory: backend
      - run: cargo nextest run --profile ci --lib --bins --tests
        working-directory: backend
      - run: cargo test --doc
        working-directory: backend
      - run: cargo machete
        working-directory: backend
      - run: cargo deny check
        working-directory: backend
  frontend:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7.0.1
      - uses: actions/setup-node@v7.2.0
        with: { node-version: 22, cache: npm, cache-dependency-path: frontend/package-lock.json }
      - run: npm ci
        working-directory: frontend
      - run: npm run check
        working-directory: frontend
      - run: npm run build
        working-directory: frontend
```

### Gates

| Gate | Seuil |
| :--- | :--- |
| PR | fmt, clippy, nextest, doctests, machete, deny, frontend |
| Durée | < 20 min |
| Nightly | fuzz 10 min, mutants ciblés, miri modules purs |
| Release | SBOM + signature + attestation |
| Bench | p95 < 5 ms, RSS < 25 Mo, MSPT p95 < 40–45 ms |

### Release

- docker buildx (cache GHA, provenance, SBOM) ; Podman rootless en job séparé.
- Trivy HIGH/CRITICAL, Syft, Cosign sign/attest, SLSA.
- Images par digest, `cosign verify`.
- Benchmarks publiés depuis runner N100 self-hosted, jamais PR fork.

---

## 6. Debug/profiling

| Outil | Usage | Limite |
| :--- | :--- | :--- |
| `tokio-console` | Tâches async | `tokio_unstable`, localhost, jamais prod |
| `pprof` | CPU in-process | feature-gated, admin/loopback |
| `samply` | CPU sampling | Linux/macOS, perf permissions |
| `dhat` | Heap | overhead, incompatible jemalloc |
| `cargo-flamegraph` | Flamegraph | Linux, perf |
| `perf` | CPU/off-CPU | kernel version |
| `heaptrack` | Heap | Linux, pas musl statique |

Ne pas exposer un endpoint de profiling en release publique. Mesurer le RSS sans instrumentation.

---

## 7. Plan 30/60/90

### 0–30 jours

- `rust-toolchain.toml`, nextest/deny/mutants config.
- CI PR Linux.
- k6 smoke/baseline sur N100.
- Sampler cgroup minimal.
- Corriger Prometheus (auth + vrais compteurs).

**Gates :** CI < 20 min ; p95 < 5 ms à 10 VUs ; RSS idle < 25 Mo ; zéro placeholder.

### 31–60 jours

- Nightly mutants/fuzz/miri/geiger/vet/udeps.
- Harnais `bench/` k6 + cgroup + metadata.
- Azalea bots hôte séparé ; scénarios Paper ; spark.
- Cross-build aarch64/musl.

**Gates :** fuzz 1 h sans crash ; mutation ≥ 70 % ; CV < 5 % ; MSPT p95 < 40–45 ms.

### 61–90 jours

- MCP dev read-only ; skills ; MCP ChiPanel read-only avec `rmcp`.
- Release multi-arch, SBOM, cosign, attestation.
- Publication benchmarks.

**Gates :** OWASP MCP checklist ; tokens scopés ; image signée ; benchmarks avec metadata.

---

## 8. Risques

| Risque | Parade |
| :--- | :--- |
| Profiling gonfle le RSS | feature-gated, build séparé |
| Podman MCP = contrôle total | socket rootless dédié, jamais TCP, session jetable |
| `cargo-mcp` exécute du code | ne pas activer, pas de `cargo_run` |
| Supply chain npm/PyPI | versions exactes, binaires, checksums |
| Azalea 26.3 non publié | commit git/ViaProxy, serveur 26.1 |
| Runner self-hosted exposé | pas de PR fork, éphémère, réseau isolé |
| Benchmarks GitHub-hosted | publier uniquement N100 |
| `miri` sur FFI / `loom` sur Tokio | périmètre explicite |
| `wild` pré-1.0 | local seulement |
| `cargo-deny` trop strict | baseline warn, durcir |
| `panic=abort` + profiling | profil séparé |
| Prometheus public | auth + loopback |
| Profil spark uploadé | `--save-to-file`, redaction |
| Token en query | header `X-API-Key` |

---

## 9. Sources

- crates.io API (versions 6 déc. 2026), [nextest](https://nexte.st/), [cargo-mutants](https://mutants.rs/), [loom](https://github.com/tokio-rs/loom), [miri](https://github.com/rust-lang/miri), [cargo-fuzz](https://github.com/rust-fuzz/cargo-fuzz), [sccache](https://github.com/mozilla/sccache), [mold](https://github.com/rui314/mold), [wild](https://github.com/wild-linker/wild), [cargo-chef](https://github.com/LukeMathWalker/cargo-chef), [cargo-deny](https://github.com/EmbarkStudios/cargo-deny), [cargo-vet](https://mozilla.github.io/cargo-vet/), [cargo-geiger](https://github.com/geiger-rs/cargo-geiger), [cargo-zigbuild](https://github.com/rust-cross/cargo-zigbuild).
- [rmcp](https://github.com/modelcontextprotocol/rust-sdk), [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28), [rust-analyzer-mcp](https://github.com/zeenix/rust-analyzer-mcp), [docs-rs-mcp](https://github.com/nuskey8/docs-rs-mcp), [cratesio-mcp](https://github.com/joshrotenberg/cratesio-mcp), [cargo-mcp](https://github.com/jbr/cargo-mcp), [podman-mcp-server](https://github.com/manusa/podman-mcp-server), [mcp-grafana](https://github.com/grafana/mcp-grafana), [Sentry MCP](https://mcp.sentry.dev/), [Semgrep](https://github.com/semgrep/semgrep), [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10), [NSA MCP](https://www.nsa.gov/Portals/75/documents/Cybersecurity/CSI_MCP_SECURITY.pdf).
- [k6](https://grafana.com/docs/k6/latest/), [Azalea](https://github.com/azalea-rs/azalea), [spark](https://spark.lucko.me/docs), [Prometheus](https://prometheus.io/docs/), [Grafana](https://grafana.com/docs/), [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html), [PSI](https://docs.kernel.org/accounting/psi.html), [hyperfine](https://github.com/sharkdp/hyperfine), [criterion](https://github.com/bheisler/criterion.rs), [divan](https://github.com/nvzqz/divan).
- [tokio-console](https://github.com/tokio-rs/console), [pprof-rs](https://github.com/tikv/pprof-rs), [samply](https://github.com/mstange/samply), [dhat](https://github.com/nnethercote/dhat-rs), [flamegraph](https://github.com/flamegraph-rs/flamegraph), [heaptrack](https://invent.kde.org/sdk/heaptrack).
