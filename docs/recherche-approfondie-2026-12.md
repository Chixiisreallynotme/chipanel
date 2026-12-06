# Recherche approfondie — Rust, Minecraft, architecture, sécurité, frontend, outillage

> **Date :** 6 décembre 2026
> **Statut :** synthèse de 7 recherches parallèles, read-only ; aucun code applicatif modifié
> **Périmètres :** écosystème Rust Minecraft · internals Paper/JVM · architecture multi-engine · sécurité/MCP · frontend/observabilité · outillage/benchmarks · revue critique
> **Documents liés :** [`blueprint-panel-optimisation-minecraft.md`](blueprint-panel-optimisation-minecraft.md), [`recherche-optimisation-2026-12.md`](recherche-optimisation-2026-12.md), [`ROADMAP_STRATEGIQUE_CHIPANEL.md`](ROADMAP_STRATEGIQUE_CHIPANEL.md)
> **Limites :** audit statique, aucun benchmark live sur N100 ; certaines sources sont des benchmarks éditeurs ; les versions évoluent vite.

---

## 0. Verdict global

La boucle `mesurer → décider → appliquer → vérifier → rollback` reste la bonne. Mais les recherches parallèles convergent sur un point : **le plan initial était trop large et plusieurs chiffres étaient faux**.

Les 12 corrections qui changent le plan :

1. **La télémétrie doit être le premier gate bloquant**, pas une phase optionnelle. Le code mesure l'hôte, pas le conteneur, et ne stocke pas le MSPT.
2. **N100/8 Go : heap Paper 5 Go**, pas 5,5–6 Go. 6 Go est risqué avec panel + OS + overhead JVM.
3. **`chunk-system.io-threads: -1` = 1 thread**, pas « auto ». Sur N100 : `io-threads: 1`, `worker-threads: 2`.
4. **Paper 26.3 a des flags différents de 26.2** : pas de `ParallelRefProcEnabled`, `G1HeapWastePercent=5`, `MaxGCPauseMillis=200`.
5. **Paper inclut Moonrise** ; ne jamais installer le mod Moonrise sur Paper. ModernFix n'a **pas** de build 26.3.
6. **`spark` ne donne pas p99** : p50/p95 seulement. p99 via JMX `tickTimes` ou agent in-process.
7. **`simdnbt` et `azalea-protocol` sont nightly-only** ; incompatibles avec le build stable.
8. **`mcsmp-rs` est le seul client MSMP sérieux** ; `mc-rpc` dépend de `pale` (licence non-standard).
9. **Sécurité : 3 critiques et 9 élevés** — clés S3 lisibles par viewer, logs envoyés sans expurgation, socket Podman + D-Bus = contrôle utilisateur hôte.
10. **Le panel n'est pas encore un optimiseur** : `expected_tps_gain` est inventé, l'autotune est hardcodé, le backup/restore n'est pas transactionnel.
11. **Multi-engine = architecture, pas 8 moteurs certifiés** : Paper/Purpur certifiés ; Fabric/NeoForge launch + doctor read-only ; Folia/Pumpkin lab.
12. **MVP réaliste : 7–9 semaines** pour un walking skeleton mono-serveur Paper/Purpur, pas 3–4 semaines pour le moteur complet.

---

## 1. Écosystème Rust Minecraft

### 1.1 Matrice

| Projet | Version / activité | Licence | MC | Toolchain | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Pumpkin** | 0.2.2+26.3-26.60 ; push 06/12/2026 | GPL-3.0 | 26.3 | stable | **Lab only** ; pas 1.0 ; mondes peuvent casser. |
| **PatchBukkit** | push 05/12/2026 | GPL-3.0 | via Pumpkin | Java 25 + Rust | Shim Bukkit/Paper très jeune ; NMS/bytecode limité. |
| **FerrumC** | 2 482★ ; 1.21.8 | MIT | 1.21.8 | stable | **Non maintenu** ; rewrite en pause. |
| **Valence** | 0.2.0-alpha.1+mc.1.20.1 ; push 15/06/2026 | MIT | 1.20.1 | stable | **Inutilisable pour 26.3**. |
| **Azalea** | 0.16.0+mc26.1 (crates) ; main 26.3 | MIT | 26.1/26.3 | **nightly** | Bots/benchmark uniquement, binaire séparé. |
| **PicoLimbo** | push 06/12/2026 | MIT | 1.7.2–26.3 | stable | Lab/lobby ; transfert via Velocity/Bungee. |
| **MinedMap** | 2.9.0 ; push 12/11/2026 | MIT | 1.8–26.3 | stable | **Carte Rust mature** ; binaire externe. |
| **bluemap-rs** | 2★ ; beta | MIT | 1.13–26.x | stable | À surveiller ; pas défaut. |
| **PackSquash** | 871★ | AGPL-3.0 | resource packs | stable | Binaire externe uniquement. |
| **Shulker** | 413★ | AGPL-3.0 | K8s | — | Hors périmètre Podman. |
| **mcman** | 334★ | GPL-3.0 | install CLI | — | Référence fonctionnelle, pas dépendance. |

### 1.2 MSMP : `mcsmp-rs` vs `mc-rpc`

| Critère | `mcsmp-rs` 0.1.0 | `mc-rpc` 0.2.0 |
| :--- | :--- | :--- |
| Licence | Apache-2.0 | MIT sur crates.io, **aucun LICENSE** dans le repo |
| Transport | `tokio-tungstenite 0.30` | `pale` (licence non-standard, non testé) |
| Reconnexion | Never/Fixed/Exponential, **jamais de rejeu** | Non documenté |
| Origin | `.origin(...)` explicite | Dépend de `pale` |
| TLS | `wss://` strict, pas d'accept-any | Dépend de `pale` |
| Découverte | `rpc.discover` + Strict/Compatible/Permissive | Bindings générés |
| Verdict | **Recommandé** | **Rejeté** (risque juridique/technique) |

**Pièges MSMP vérifiés :**

- `management-server-allowed-origins` **vide = 401 pour tout le monde**, même un client natif.
- `management-server-port=0` = port aléatoire ; forcer un port fixe.
- TLS activé par défaut ; keystore PKCS12 obligatoire. `mcsmp-rs` refuse un certificat auto-signé → loopback + TLS off, ou certificat dans le trust store.
- Secret 40 alphanumériques ; le générer côté panel et le stocker via `secrecy`.
- **MSMP ne donne pas TPS/MSPT** : garder RCON/JMX.
- **MSMP ne donne pas les logs** : garder le tail.
- Paper #13752 : crash MSMP sur 26.1.1, corrigé ; tester la build exacte.

### 1.3 NBT / Anvil

| Crate | Version | Toolchain | LZ4 lecture | LZ4 écriture | Custom | Mémoire |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| `fastnbt` | 2.6.3 | stable | — | — | — | Serde, déjà utilisé |
| `simdnbt` | 0.10 | **nightly** | — | — | — | borrow rapide, non trié |
| `mca` | 2.1.2 | stable | ✅ | ✅ | ✅ | **charge le `.mca` entier** |
| `fastanvil` | 0.32 | stable | ✅ | ❌ (zlib) | ❌ | **streaming** |

**Décision :**

- `playerdata`, `level.dat` : garder `fastnbt` (2.6.3), pas `simdnbt`.
- Validation de monde : `fastanvil` streaming, une région à la fois, `spawn_blocking`.
- Stats/réécriture ciblée LZ4 : `mca`, `default-features = false` (sans `rayon`).
- **`chipanel-scan`** : sous-processus séparé pour les scans Anvil, à cause de `panic = "abort"`.

### 1.4 SLP / Query / bots

- **SLP** : `craftping 0.8` (stable, MIT) ; apporte MOTD, version, joueurs, favicon, latence sans RCON.
- **Query** : `mc-query 2.0.0` ; UDP, amplification, désactivé par défaut.
- **Bots** : Azalea nightly, binaire `chipanel-bench`, jamais dans le panel. Azalea 26.3 non publié sur crates.io ; épingler un commit git ou ViaProxy.
- **Cartes** : MinedMap (mature, incrémental, WebP) ; bluemap-rs beta.

---

## 2. Internals Minecraft 26.3

### 2.1 Threading

- Paper : **tick principal mono-thread**, 50 ms/tick. Le chunk system (Moonrise) parallélise chargement/génération/I/O ; **pas le tick des entités/blocs**.
- Moonrise est **inclus dans Paper** (PR #14367, 8 oct. 2026). Ne pas installer le mod Moonrise sur Paper.
- Folia : régions indépendantes, **FAQ officielle : 16+ cœurs**. Sur N100 4 cœurs, preview seulement ; beaucoup de commandes/plugins ne suivent pas.
- C2ME/Moonrise ne « parallélisent » pas le tick ; ils parallélisent les chunks.

### 2.2 Flags Paper 26.3

Liste exacte Fill v3 (Java 25) :

```text
-XX:+UseCompactObjectHeaders
-XX:+AlwaysPreTouch
-XX:+DisableExplicitGC
-XX:+PerfDisableSharedMem
-XX:+UnlockExperimentalVMOptions
-XX:+UseG1GC
-XX:G1HeapRegionSize=8M
-XX:G1MaxNewSizePercent=40
-XX:G1MixedGCCountTarget=4
-XX:G1MixedGCLiveThresholdPercent=90
-XX:G1NewSizePercent=30
-XX:G1RSetUpdatingPauseTimePercent=5
-XX:G1ReservePercent=20
-XX:InitiatingHeapOccupancyPercent=15
-XX:MaxTenuringThreshold=1
-XX:SurvivorRatio=32
```

**26.2 avait** `ParallelRefProcEnabled`, `G1HeapWastePercent=5`, `MaxGCPauseMillis=200` ; **26.3 ne les liste pas**. Ne pas les ajouter « pour compléter ».

- Compact Headers (JEP 519) : 96→64 bits, 22 % de heap et 8 % de CPU sur SPECjbb2015 ; **pas une mesure Minecraft**. Activer sur 26.3, tester sur modpack.
- ZGC : générationnel par défaut depuis Java 23 ; `ZGenerational` obsolète depuis Java 24, expiration future. Ne jamais l'utiliser.
- `MaxGCPauseMillis` est un objectif G1, ignoré par ZGC.
- `AlwaysPreTouch` commit tout le heap ; optionnel avec lazymc (réveil plus lent).
- Sur N100 4 cœurs, envisager `ParallelGCThreads=2/3`, `ConcGCThreads=1`, `CICompilerCount=2` ; à mesurer.

### 2.3 Budget N100 / 8 Go

| Poste | Fourchette |
| :--- | ---: |
| OS + systemd + runtime | 800–1 200 Mo |
| Panel Rust + SQLite + cache | 30–80 Mo |
| Overhead JVM non-heap | 700–1 100 Mo |
| Page cache / I/O | 300–800 Mo |
| Headroom | 300–500 Mo |
| **Heap recommandé** | **4 800–5 300 Mo** |

**Décision : 5 Go de heap**, `memory.max=7G`, `memory.high=6,5G`. 5,5 Go est le plafond si OS minimal ; **6 Go n'est pas sûr**.

**Panel :** `< 25 Mo` est un objectif **idle**, pas un plafond absolu. Argon2id coûte 64 Mo par hash ; le pic login peut dépasser 25 Mo. Mesurer idle et peak séparément ; `MemoryMax` 64–128 Mo après mesure, pas 150 Mo par défaut.

### 2.4 Preset N100 corrigé

```properties
view-distance=7
simulation-distance=4
network-compression-threshold=256
sync-chunk-writes=true
region-file-compression=lz4
pause-when-empty-seconds=-1
entity-broadcast-range-percentage=90
enable-query=false
enable-rcon=true
management-server-enabled=false
max-tick-time=60000
use-native-transport=true
online-mode=true
enforce-secure-profile=true
white-list=true
max-players=10
accepts-transfers=false
status-heartbeat-interval=0
```

```yaml
# paper-global.yml
chunk-system:
  io-threads: 1
  worker-threads: 2
chunk-loading-basic:
  player-max-chunk-load-rate: 75
  player-max-chunk-send-rate: 50
  player-max-chunk-generate-rate: 20.0
misc:
  catchup-ticks: 2
  max-joins-per-tick: 3
  region-file-cache-size: 256
```

```yaml
# paper-world-defaults.yml
chunks:
  max-auto-save-chunks-per-tick: 8
  delay-chunk-unloads-by: 10s
  prevent-moving-into-unloaded-chunks: true
entities:
  spawning:
    spawn-limits:
      monster: 50
      creature: 8
      ambient: 8
      water_creature: 3
      water_ambient: 10
      axolotls: 3
misc:
  update-pathfinding-on-block-update: true
  redstone-implementation: VANILLA
hopper:
  disable-move-event: false
  ignore-occluding-blocks: false
environment:
  optimize-explosions: true
anticheat:
  anti-xray:
    enabled: false
    engine-mode: 1
```

### 2.5 Mods 26.3

| Mod | 26.3 | Verdict |
| :--- | :--- | :--- |
| Moonrise | 1.2.2 | Recommandé Fabric/NeoForge ; **inclus dans Paper**. |
| Lithium | 0.26.5 | Recommandé. |
| FerriteCore | 9.0.0 | Recommandé. |
| Krypton | 0.3.2 | Optionnel réseau. |
| C2ME | 0.4.2-alpha | **Non certifié** ; incompatible Moonrise. |
| ScalableLux | 0.3.0-alpha | **Non certifié** ; incompatible Moonrise. |
| VMP | 0.2.0-beta | **Non certifié**, alpha. |
| ModernFix | max 26.1.2 | **Ne pas installer sur 26.3**. |

### 2.6 Hibernation

| Mode | RAM | Réveil | Limite |
| :--- | :--- | :--- | :--- |
| `lazymc` | Très élevée | 20–60 s | Geyser/Bedrock non supporté ; ~3–5 Mo, pas 3 Ko. |
| `pause-when-empty-seconds` | Faible | Instantané | JVM/plugins restent vivants ; plugins incompatibles. |
| `disable-world-ticking-when-empty` | Faible | Instantané | Non supporté ; par monde. |
| `mc-router` | Élevée | ~60 s | Multi-serveurs ; client Java timeout ~30 s. |
| PicoLimbo + Velocity | Élevée (backend) | Démarrage backend | Transfert via Velocity/Bungee ; Gate non documenté. |
| `idle-less` | Maximale | Boot | **Repo 404 ; proxy HTTP + WoL, pas Minecraft**. |

### 2.7 Corrections de faits

| Affirmation courante | Réalité |
| :--- | :--- |
| `io-threads: -1` = auto | **1 thread** |
| `merge-radius.item` défaut 2,5 | **0,5** ; exp **-1** |
| Paper force `sync-chunk-writes=false` | Paper **ignore** la clé ; async par défaut |
| `accept-transfers` | Le fichier 26.3 utilise **`accepts-transfers`** ; doc divergente |
| `white-list` défaut false | **true** en 26.3 ; ajouter l'owner avant d'ouvrir |
| spark donne p99 | **p50/p95 seulement** ; p99 via JMX/agent |
| Purpur plus rapide | Un bench 26.2 le mesure **plus lent** ; fonctionnalités, pas perf |
| `lazymc` 3 Ko | **~3–5 Mo** |

---

## 3. Architecture et audit du code

### 3.1 Dette critique

| # | Dette | Preuve | Impact |
| :-- | :--- | :--- | :--- |
| D1 | Deux boucles 2 s | `hub.rs:55,114` ; `metrics.rs:498` | Couplage, échantillon décalé, deux pannes. |
| D2 | Métriques hôte vs conteneur | `/proc` + `statvfs` vs Podman | Graphes faux, heap dimensionné sur l'hôte. |
| D3 | Placeholders I/O | `disk_read=0`, `net=0`, `disk_write=disk_used` | Compteurs faux. |
| D4 | TSDB non batchée | `INSERT` par tick, `Mutex<Connection>` | 43 200 inserts/jour, SQL bloquant. |
| D5 | 6 h/24 h impossibles | buffer 3 600×2 s = 2 h ; TSDB seulement 7d/30d | L'UI ment sur 24 h. |
| D6 | Autotune hardcodé | 8192/6144, 75 % hôte, ZGC ≥12 Go, gain inventé | Presets faux. |
| D7 | 15 `Extension` layers | `main.rs` ; 171 extracteurs | Ajout de service coûteux. |
| D8 | Podman : socket par appel | `client_helper.rs` | 2 sockets/2 s, pas de keep-alive. |
| D9 | Tail logs polling 50 ms | `log_watcher.rs` | CPU, rotation fragile. |
| D10 | RCON FIFO | un canal, `list`+`tps` | Commande lente bloque tout ; spark second client. |
| D11 | Backup/restore risqué | `save-off` tenu, `save-on` non garanti, restore sans arrêt | Corruption possible. |
| D12 | Prometheus sans auth | `routes/metrics.rs` | Fuite d'état. |
| D16 | MSPT/GC/PSI absents | `TsdbSample` | Pas de KPI principal. |
| D21 | Spark bloque 300 s | handler `await` | Requête HTTP bloquée, RCON dédié. |
| D22 | Retry RCON non idempotent | `client.rs` | `save-all`, `op`, `say` dupliqués. |

### 3.2 `EngineAdapter`

Placement : `backend/src/minecraft/engines/` (ne pas utiliser `crate::engine`, déjà pris par les GameDrivers).

```rust
pub trait EngineAdapter: Send + Sync {
    fn id(&self) -> EngineId;
    fn family(&self) -> EngineFamily;
    fn capabilities(&self) -> &'static EngineCapabilities;
    fn config_specs(&self) -> &'static [ConfigFileSpec];
    fn detect<'a>(&'a self, ctx: &'a DetectCtx) -> BoxFuture<'a, Result<Detection, EngineError>>;
    fn read_state<'a>(&'a self, ctx: &'a ReadCtx) -> BoxFuture<'a, Result<EngineState, EngineError>>;
    fn launch_plan<'a>(&'a self, input: &'a LaunchInput) -> BoxFuture<'a, Result<LaunchPlan, EngineError>>;
    fn validate<'a>(&'a self, plan: &'a LaunchPlan, budget: &'a MemoryBudget) -> BoxFuture<'a, Result<ValidationReport, EngineError>>;
    fn plan<'a>(&'a self, desired: &'a DesiredState, current: &'a EngineState) -> BoxFuture<'a, Result<ChangeSet, EngineError>>;
}
```

Adaptateurs :

- `PaperFamilyAdapter` : Paper/Purpur/Folia (Folia preview).
- `ModdedAdapter` : Fabric/NeoForge (launch + doctor read-only).
- `PumpkinAdapter` : lab, monitoring/start/stop, pas de tuning.

### 3.3 Niveaux de support

| Niveau | Engines | Support |
| :--- | :--- | :--- |
| **Certifié** | Paper, Purpur | Détection, version, Java, config, apply/rollback, doctor. |
| **Support de lancement** | Fabric, NeoForge | Détection, version, Java, lancement, `server.properties`, doctor mods read-only. |
| **Détection** | Vanilla, Spigot, Forge, Quilt, Mohist, Arclight | Détection + lecture + avertissements. |
| **Lab** | Folia, Pumpkin, PicoLimbo | Monitoring/démarrage ; aucun tuning par défaut. |

### 3.4 Apply transactionnel

```
planned → snapshotted → written → restarting → verifying
   → committed | rolled_back | failed_manual
```

- `apply_id`, clé d'idempotence, manifeste de snapshot (fichiers + SHA-256 + permissions), lock par serveur, timeouts, max rollbacks.
- Séparer **rollback de configuration** (automatique si health check échoue) et **restauration de monde** (destructive, confirmation manuelle).
- Journal persistant ; au démarrage, reprendre ou demander une intervention.
- `server_id` dès maintenant, même mono-serveur.

### 3.5 Refactor order

1. CI Linux + fixtures.
2. `chipanel-probe` (`/proc`, cgroup, PSI, budget).
3. `AppState` (supprimer les 15 `Extension`).
4. Télémétrie v2 + TSDB batchée + 6 h/24 h + MSPT/GC/PSI.
5. `EngineAdapter` + capabilities.
6. Règles + dry-run/apply/rollback.
7. Simulateur/A-B.
8. UI.
9. Pumpkin lab.

---

## 4. Sécurité et MCP

### 4.1 Findings critiques

| # | Finding | Impact | Correctif |
| :-- | :--- | :--- | :--- |
| **C-01** | Clés S3/MinIO lisibles par `viewer` (`GET /api/backups/settings`) | Accès/écrasement des backups | `RequireAdmin`, `SecretString`, `skip_serializing`, credential systemd. |
| **C-02** | Upload mclo.gs **sans expurgation**, UI/doc promettent l'inverse | IP, chemins, secrets publics | `redact_logs()` avant envoi, tests, ou supprimer la fonctionnalité. |
| **C-03** | Socket Podman + bus D-Bus + `systemd/private` | Contrôle de l'utilisateur hôte ; `:ro` ne protège pas un socket | Helper à verbes fixes ; retirer les mounts ; documenter le risque. |

### 4.2 Findings élevés

| # | Finding | Correctif |
| :-- | :--- | :--- |
| H-01 | Webhooks : secrets lisibles + SSRF sans allowlist | Admin-only, `SecretString`, URL https, DNS/IP privées refusées, no redirect. |
| H-02 | Path traversal export S3 / `scope` backup | Sanitize filename/scope, canonicalize, enum. |
| H-03 | Zip bombs / gzip bombs | `MAX_UNCOMPRESSED_BYTES`, `MAX_ENTRIES`, `take(limit)`, streaming. |
| H-04 | Symlinks/TOCTOU sandbox fichiers | `cap-std`/`openat2` `RESOLVE_BENEATH|NO_SYMLINKS`, `O_NOFOLLOW`. |
| H-05 | Plugin update : URL arbitraire, suppression arbitraire, pas de hash | Résolution serveur, SHA-512, sanitize old filename. |
| H-06 | Déploiement exposé sans TLS, CORS `*`, secrets en clair | Reverse proxy TLS, origines explicites, EnvironmentFile 0600. |
| H-07 | Mot de passe admin généré loggé | Fichier 0600 ou échec au démarrage. |
| H-08 | JWT non révocable | `token_version`/`jti`, vérifier l'utilisateur, logout réel. |
| H-09 | RBAC : viewer peut muter profils/audit, lire users/tokens/alertes | `RequireAdmin`/`RequireOperator`, matrice de tests. |
| H-10 | Login DoS : username 2 Mo, lockout admin | Bornes 32/256, clé hashée, sémaphore Argon2, rate limit par IP. |

### 4.3 MCP

**Décision : hors MVP.** Si activé plus tard :

- Transport Streamable HTTP sur `/mcp`, loopback/Tailscale, TLS.
- Tokens `chipanel_mcp_` séparés, `aud=mcp`, `exp ≤ 1 h`, scopes, `jti`.
- Outils T0 lecture, T1 écriture réversible, T2 confirmation, T3 confirmation + backup, T4 jamais via MCP.
- Confirmation hors bande (UI admin), `confirmation_id` HMAC lié aux args/session/nonce, usage unique.
- Registre statique, pas de discovery dynamique, pas de shell, pas de chemin arbitraire, UUID only.
- Audit hash-chained, redaction, rate limit, tests d'injection.
- OWASP MCP Top 10 appliqué.

### 4.4 Conteneur

- Retirer socket Podman/Docker, bus, `systemd/private` ; helper étroit.
- `NoNewPrivileges`, `DropCapability=ALL`, `ReadOnly`, `Tmpfs`, `PidsLimit`, `MemoryMax`, `TasksMax`.
- Image par digest + signature Cosign ; `cargo build --locked`.
- `reqwest` rustls + musl pour supprimer OpenSSL ; `panic=abort` à peser.

---

## 5. Frontend / observabilité

### 5.1 Mesures réelles

| Élément | Mesure |
| :--- | ---: |
| Build | 169 fichiers, 1,67 Mo |
| Initial | 206 Ko brut, **77,8 Ko gzip**, 68,8 Ko brotli |
| Modulepreload | 44–45, dont **29 chunks d'icônes < 1 Ko** |
| Plus gros JS | 292–299 Ko = **CodeMirror + YAML**, lazy |
| Précompression | **0** `.br/.gz/.zst` |
| Cache immutable | absent |
| Fonts | Google Fonts, 2 origines, render-blocking |

### 5.2 Contrat télémétrie minimum

- MSPT p50/p95/p99, TPS, PSI some/full, GC pause %, chunks, entités, sources, qualité.
- `spark` p50/p95 ; p99 via JMX/agent.
- `—` pour absent, jamais `0` ; `unknown` jamais vert.
- `expected_tps_gain` à supprimer.

### 5.3 UI

- Un seul espace **Optimiser** avec onglets Constats/Simulateur/Expériences/Chronologie ; Doctor séparé.
- Chaque constat : quoi, pourquoi, preuve, impact, risque, diff.
- Apply en 6 étapes : preflight → backup → diff → confirmation → apply → vérification.
- What-if : fourchettes, pas de valeur unique ; au MVP, calculateur de budget, pas de MSPT prédit.
- A/B : baseline 3–5 runs, warmup, même charge, ordre randomisé, `inconclusif` first-class.
- Accessibilité : `--text-muted` #848CA6 = 4,49:1 sur active (juste sous AA) → #8B94AE ; axe #7070A0 = 3,92 → #8A8AB5.
- Svelte 5 : `$state.raw` pour les grands tableaux, `$derived.by`, `setData` uPlot, pause onglet caché.
- Lazy-load uPlot/CodeMirror ; un seul `wsStore`.

### 5.4 Gates frontend

- JS initial ≤ 200 Ko gzip.
- LCP < 100 ms LAN, CLS 0, TBT < 200 ms.
- ≤ 20 modulepreload.
- 0 erreur console ; axe 0 critical/serious.
- Playwright : apply, rollback, conflit, verrou, source absente, clavier.

---

## 6. Outillage, MCP, benchmarks

### 6.1 Rust

| Besoin | Outil | Version |
| :--- | :--- | ---: |
| Tests | `cargo-nextest` | 0.9.152 |
| Snapshots | `insta` | 1.49.0 |
| Propriétés | `proptest` | 1.12.0 |
| Mutations | `cargo-mutants` | 27.1.0 |
| Concurrence | `loom` (primitifs maison seulement) | 0.7.3 |
| UB | `miri` | nightly |
| Fuzz | `cargo-fuzz` | 0.13.2 |
| Cache | `sccache` | 0.21.0 |
| Link | `mold` | 3.0.0 |
| Docker | `cargo-chef` | 0.1.78 |
| Taille | `cargo-bloat` | 0.12.1 |
| Dépendances | `cargo-machete`, `cargo-udeps` | 0.10.1, 0.1.61 |
| Supply chain | `cargo-deny`, `audit`, `vet`, `geiger` | 0.22.3, 0.23.0, 0.10.3, 0.14.0 |
| Cross | `cargo-zigbuild` | 0.24.1 |

**Pièges :**
- `loom` ne modélise pas Tokio ; ne pas prétendre couvrir `tokio::sync`.
- `miri` ne gère pas FFI (`statvfs`, `rusqlite`, cgroup).
- `cargo-udeps` nécessite nightly.
- `wild` est pré-1.0 ; local seulement.
- `panic=abort` interdit `catch_unwind` et certains outils.
- `cargo-deny` strict trop tôt = CI rouge ; baseline `warn`.

### 6.2 MCP

| MCP | Usage | Risque |
| :--- | :--- | :--- |
| `rust-analyzer-mcp` | Navigation Rust | Exécute build scripts/proc macros ; dépôt trusted. |
| `docs-rs-mcp` | Docs crates | Réseau/npm ; sortie non fiable. |
| `cratesio-mcp` | Versions/dépendances | Rate limit ; local, read-only. |
| `cargo-mcp` | Cargo commands | **Élevé** : `cargo_run`, build scripts, modifie le manifeste. |
| `podman-mcp-server` | Conteneurs | **Critique** : socket = contrôle total. |
| `mcp-grafana` | Dashboards/Prometheus | Service account Viewer, scopes. |
| `sentry-mcp` | Erreurs/traces | PII, OAuth, org/projet limité. |
| `semgrep` | Scan statique | Local, pas d'upload. |
| `rmcp` | Construire le MCP ChiPanel | Auth/audit à implémenter. |

### 6.3 CI

- Aucun workflow aujourd'hui. Créer CI Linux : fmt, clippy `-D warnings`, nextest, doctests, machete, deny, frontend check/build.
- `Cargo.lock` + `--locked` partout.
- `rust-toolchain.toml` épinglé 1.100.1.
- Containerfile : `cargo-chef`, `--locked`, images par digest, `.dockerignore`.
- Release : SBOM, Trivy, Cosign, attestation SLSA.
- Benchmarks publiés uniquement depuis un runner N100 dédié, jamais GitHub-hosted.

### 6.4 Harnais benchmark

- k6 : smoke 1 VU, baseline 10 VUs, load 100 VUs, stress 10→300 req/s, max, soak.
- Seuils : p95 < 5 ms, p99 < 20 ms, failed < 0.1 %, RSS < 25 Mo, CPU idle < 1 %.
- Serveur : Paper, monde pré-généré, seed fixe, mêmes bots, warmup 5 min, 3–5 runs, p50/p95 spark + p99 JMX.
- cgroup/PSI : `cpu.stat`, `memory.current/peak/max/events`, `io.stat`, `pids.current`, `*.pressure`.
- Azalea nightly, binaire séparé, serveur 26.1 ou commit 26.3.
- `mc-bench` : fake players in-process, utile pour la méthodologie tick (pas réseau).
- Ne pas mesurer sur le même CPU que le serveur ; `taskset`, machine séparée.

### 6.5 Skills à ajouter

- `minecraft-perf` : boucle mesure, flags 26.3, view/sim, cgroup/PSI, hibernation, anti-patterns.
- `msmp` : méthodes/notifications, auth/Origin/TLS, fallback, tests.
- `chipanel-bench` : k6, Azalea, cgroup, spark, seuils, artefacts.
- `chipanel-mcp` : outils, scopes, risk tiers, audit, OWASP.
- Ajouter les allowlist dans `.opencode/opencode.jsonc`.

---

## 7. Revue critique : ce qu'il faut couper

| Finding | Décision |
| :--- | :--- |
| Télémétrie non prérequis dur | **Gate bloquant** avant tout moteur. |
| Apply non transactionnel | Machine à états persistée, snapshot, lock, idempotence, rollback. |
| Budget N100 contradictoire | **5 Go heap**, 5,5 max, 6 Go interdit par défaut. |
| MVP trop large | **Mono-serveur Paper/Purpur**, 6–8 règles, manual apply. |
| Multi-engine certifié | Paper/Purpur certifiés ; Fabric/NeoForge launch+doctor read-only ; Folia/Pumpkin lab. |
| Solveur pseudo-math | Remplacer par règles déterministes + contraintes. |
| MSPT prédit sans modèle | Calculateur de budget au MVP ; pas de MSPT prédit. |
| A/B sous-dimensionné | Une expérience manuelle baseline vs changement ; 3–5 runs. |
| MCP haut risque | Hors MVP. |
| Sécurité déploiement absente | Runbook Quadlet, daemon-reload, tag, `--no-cache`, rollback image. |
| Data model/migrations absents | Soit mono-serveur assumé, soit tenancy + migrations maintenant. |
| Backup/restore non conçu | RPO/RTO, scopes, vérification, clé, restauration manuelle. |
| Frontend sans gates | Budget bundle, CLS, LCP, a11y, Playwright. |
| CI absente | CI Linux minimale avant moteur. |
| Autotune dangereux | Supprimer `ZGenerational`, 8192/6144, `expected_tps_gain` d'abord. |
| Règles comportementales classées low | Pathfinding/redstone/hoppers/spawn = high risk, opt-in. |
| Flags non dimensionnés 4C/8G | `ParallelGCThreads`, `ConcGCThreads`, `CICompilerCount`, AlwaysPreTouch off par défaut. |

---

## 8. Décisions révisées

| Sujet | Décision |
| :--- | :--- |
| Matériel | N100/8 Go, mais **5 Go heap** ; 16 Go recommandé pour modpacks. |
| Engine MVP | Paper + Purpur certifiés ; Fabric/NeoForge launch + doctor read-only ; Folia/Pumpkin lab. |
| Automatisation | Manuel + dry-run ; apply transactionnel, rollback config automatique, restauration monde manuelle. |
| Télémétrie | Gate P0 : cgroup v2 + PSI + MSPT p50/p95/p99 + GC + chunks/entités. |
| Sécurité | Corriger C-01/C-02/C-03 + H-01/H-03/H-04 avant tout moteur. |
| MCP | Hors MVP ; design documenté seulement. |
| Frontend | Un espace Optimiser à onglets ; pas 5 pages. |
| API | Rester `/api` pour le MVP ; `/api/v1` plus tard avec alias. |
| Multi-serveur | Mono-serveur assumé au MVP ; `ServerId` typé maintenant, tenancy plus tard. |
| Déploiement | Quadlet durci, helper étroit, `daemon-reload`, image digest, `--no-cache` si frontend. |

---

## 9. MVP révisé — 7 à 9 semaines

| Semaine | Livrable | Gate |
| :--- | :--- | :--- |
| 1 | CI Linux + fixtures + `rust-toolchain.toml` | PR verte < 20 min |
| 1–2 | `chipanel-probe` + budget mémoire N100 | Tests 4/8/16 Go ; heap ≤ 70 % `memory.max` |
| 2–3 | Télémétrie v2 (cgroup/PSI/MSPT/GC) + TSDB batchée | 24 h cohérentes, zéro placeholder |
| 3–4 | 6–8 règles Paper + preuves structurées | Round-trip, evidence datée |
| 4–5 | Snapshot + diff + dry-run | Aucun fichier modifié en dry-run |
| 5–6 | Apply + health + rollback + audit | 10 apply/rollback, crash recovery |
| 6–7 | UI dans `/diagnostics`, `/engine`, `/metrics` | Clavier, CLS 0, FR |
| 7–8 | Une expérience baseline vs changement | 3–5 runs, verdict |
| 8–9 | Durcissement CI/perf/sécurité/docs | RSS idle mesuré, p95 < 5 ms, image déployée |

**Hors MVP :** solveur, score, MSPT prédit, A/B automatisé, MCP actions, multi-engine certifié, multi-serveur, Tauri, `/api/v1`, migration Axum 0.8/Tokio 1.54 groupée.

---

## 10. Sources principales

- [Paper Fill v3](https://fill.papermc.io/v3/projects/paper/versions) · [Paper server.properties](https://docs.papermc.io/paper/reference/server-properties/) · [Paper world config](https://docs.papermc.io/paper/reference/world-configuration/) · [Paper global config](https://docs.papermc.io/paper/reference/global-configuration/) · [Paper Aikar](https://docs.papermc.io/paper/aikars-flags/) · [Folia FAQ](https://docs.papermc.io/folia/faq/)
- [Minecraft Wiki MSMP](https://minecraft.wiki/w/Minecraft_Server_Management_Protocol) · [Region format](https://minecraft.wiki/w/Region_file_format) · [Chunk format](https://minecraft.wiki/w/Chunk_format) · [RCON](https://minecraft.wiki/w/RCON) · [Query](https://minecraft.wiki/w/Query) · [SLP](https://minecraft.wiki/w/Java_Edition_protocol/Server_List_Ping)
- [JEP 519](https://openjdk.org/jeps/519) · [JEP 474](https://openjdk.org/jeps/474) · [JEP 490](https://openjdk.org/jeps/490) · [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) · [PSI](https://docs.kernel.org/accounting/psi.html)
- [Pumpkin](https://github.com/Pumpkin-MC/Pumpkin) · [PatchBukkit](https://github.com/Pumpkin-MC/PatchBukkit) · [FerrumC](https://github.com/ferrumc-rs/ferrumc) · [Valence](https://github.com/valence-rs/valence) · [Azalea](https://github.com/azalea-rs/azalea) · [PicoLimbo](https://github.com/Quozul/PicoLimbo) · [MinedMap](https://github.com/neocturne/MinedMap) · [Moonrise](https://github.com/Tuinity/Moonrise) · [C2ME](https://github.com/RelativityMC/C2ME-fabric) · [Lithium](https://github.com/CaffeineMC/lithium)
- [mcsmp-rs](https://github.com/Chiloven945/mcsmp-rs) · [mc-rpc](https://github.com/VilleOlof/mc-rpc) · [simdnbt](https://github.com/azalea-rs/simdnbt) · [fastnbt/fastanvil](https://github.com/owengage/fastnbt) · [mca](https://crates.io/crates/mca) · [craftping](https://github.com/kiwiyou/craftping)
- [rmcp](https://github.com/modelcontextprotocol/rust-sdk) · [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10) · [NSA MCP Security](https://www.nsa.gov/Portals/75/documents/Cybersecurity/CSI_MCP_SECURITY.pdf)
- [Rust Tool Index](https://tools.corrode.dev/) · [nextest](https://nexte.st/) · [cargo-mutants](https://mutants.rs/) · [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) · [cargo-zigbuild](https://github.com/rust-cross/cargo-zigbuild)
- [k6](https://grafana.com/docs/k6/latest/) · [spark](https://spark.lucko.me/docs) · [mc-bench](https://github.com/NONPLAYT/mc-bench) · [Prometheus](https://prometheus.io/docs/) · [Grafana](https://grafana.com/docs/)
- [calagopus/panel](https://github.com/calagopus/panel) · [Calagopus benchmarks](https://calagopus.com/docs/about/benchmarks) · [Pelican comparison](https://pelican.dev/docs/comparison/) · [Pterodactyl CVE-2025-49132](https://www.miggo.io/vulnerability-database/cve/CVE-2025-49132)

---

## 11. Questions ouvertes

1. Le panel sera-t-il exposé hors loopback/Tailscale ? Qui termine TLS ?
2. Le conteneur de jeu partage-t-il le volume `minecraft-data` avec le panel ? Cela conditionne les risques symlink/TOCTOU.
3. Les tokens API restent-ils admin-global ou deviennent-ils scopés ?
4. Un viewer doit-il voir les URLs/secrets de webhooks, les réglages S3, les logs bruts, les mondes ?
5. Peut-on retirer le socket Podman/bus/systemd du panel, ou faut-il un helper à verbes fixes ?
6. MCP : loopback, Tailscale ou OAuth distant ? Qui approuve les T3 ?
7. MSMP : TLS auto-signé ou CA ? Rotation du secret ? Fallback RCON ?
8. `panic=abort` est-il acceptable pour parser des archives/NBT non fiables ?
9. Quel RPO/RTO pour les backups, et où est la clé de chiffrement ?
10. Quelle gouvernance pour les rule packs : qui review, à quelle fréquence, comment retirer une règle périmée ?
