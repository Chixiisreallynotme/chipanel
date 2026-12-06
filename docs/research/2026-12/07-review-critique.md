# 07 — Revue critique du blueprint

> **Périmètre :** critique du plan, pas revue de code ligne par ligne.
> **Verdict :** la boucle est bonne, mais le plan empile solveur, simulateur, A/B, MCP, multi-engine, multi-serveur et Tauri avant d'avoir prouvé **une mesure fiable et un rollback sûr** sur N100/8 Go.

---

## 1. Findings critiques

### C1 — La télémétrie n'est pas un prérequis dur

La Phase 0 répare la télémétrie, mais la première tranche commence par la sonde, l'autotune, l'EngineAdapter, les règles et le dry-run. Rien n'empêche de livrer le moteur au-dessus des métriques actuelles, host-level, `server_id="default"`, avec des zéros pour disque/réseau et un autotune 8192/6144 en dur.

**Action :** faire de la télémétrie le **premier gate bloquant**. Lire cgroup/container, séparer host/server, supprimer les placeholders, batch TSDB, cadence adaptative, test cgroup vs `podman stats`, `null` plutôt que `0`.

### C2 — Apply/rollback n'est pas une transaction

Le blueprint décrit preflight, backup, écriture atomique, health check, rollback, mais pas l'état de la transaction. Crash après écriture avant redémarrage ? Redémarrage qui échoue deux fois ? Backup corrompu ? Health check vert pendant le chargement du monde ?

**Action :** machine à états persistée `planned → snapshotted → written → restarting → verifying → committed | rolled_back | failed_manual`. `apply_id`, idempotence, manifeste snapshot (SHA-256, permissions), lock serveur, timeouts, max rollbacks. Séparer **rollback config** (automatique) et **restauration monde** (manuelle).

### C3 — Budget N100 contradictoire, `< 25 Mo` non prouvé

Le blueprint dit `M_budget = min(memory.max, RAM) − OS − panel − page_cache`, puis `heap 5,5–6 Go`. Les deux ne peuvent pas être vrais : si la marge JVM est déjà dans les 1,5–2 Go, il ne reste pas 5,5–6 Go. La page cache est récupérable ; la soustraire double-compte.

Le panel `< 25 Mo` est posé, alors que le déploiement autorise `MemoryMax=150M`, qu'Argon2 coûte 64 Mo/hash, et que la roadmap prétend 21,8 Mo avec TSDB et MCP.

**Action :** tableau mesuré idle/peak. Départ défendable : **heap Paper 4,5–5 Go**, `AlwaysPreTouch` off tant que non mesuré, `memory.max` = heap + overhead mesuré + 256–512 Mo, `memory.high` 80–85 %. Mesurer 24 h avec `smem`/`/proc/<pid>/status`, `podman stats`, `memory.events`. Ne publier `< 25 Mo` qu'après une mesure idle d'une heure, et distinguer le pic Argon2/upload/diff.

### C4 — Le MVP est un programme de plusieurs mois

Le MVP inclut multi-engine certifié, règles, solveur, simulateur, A/B, MSMP, MCP, timeline, what-if, Doctor, backups, apply/rollback, multi-serveur, Tauri. Il n'y a ni CI, ni tests d'intégration, ni serveur de test.

**Action :** couper à **un serveur, Paper/Purpur, une charge, N100/8 Go, apply manuel**. Le reste devient post-MVP. Critère : mesure, diff, backup, apply, vérifie, rollback, mesure avant/après.

### C5 — « Multi-engine certifié » n'est pas défini

Fabric/NeoForge n'optimisent pas via `server.properties` mais via les mods et leurs `config/*.toml`, avec des schémas par mod/version. Le blueprint ne définit ni matrice de compatibilité, ni règles versionnées, ni `user_jvm_args.txt`, ni scripts de lancement.

**Action :** **Paper + Purpur certifiés** au MVP. Fabric/NeoForge = **support de lancement + doctor read-only**, pas certification d'optimisation. Folia/Pumpkin = lab.

---

## 2. Findings élevés

| # | Finding | Action |
| :-- | :--- | :--- |
| H1 | Schéma de règles sans version, preuve structurée, `apply_mode` | Schéma v1 : engine/version, java, scope enum, apply_mode, risk, preconditions, conflicts, evidence structurée, rule pack versionné. |
| H2 | Solveur et score pseudo-mathématiques | Règles déterministes + validateur de contraintes ; pas de score opaque. |
| H3 | MSPT prédit sans modèle | Calculateur de budget au MVP ; pas de MSPT prédit. |
| H4 | A/B sous-dimensionné | Warmup 5 min, 20–30 min, 3–5 runs, même monde/bots, ordre randomisé, bootstrap. |
| H5 | MCP haut risque sans modèle d'autorisation | Hors MVP ; tokens séparés, scopes, confirmation hors bande, audit. |
| H6 | Sécurité de déploiement absente | Runbook Quadlet, `daemon-reload`, tag, `--no-cache`, rollback image. |
| H7 | Pas de data model/migrations/tenancy | Mono-serveur assumé ou `servers`/snapshots/changes/experiments/runs/audit/locks + migrations. |
| H8 | Backup/restore promis, pas conçu | RPO/RTO, scopes, vérification, clé, espace, `session.lock`, restauration manuelle. |
| H9 | Frontend sans gates, lazy-load non acquis | Budget bundle, CLS, LCP, a11y, Playwright ; `$state.raw` à la source ; un seul `wsStore`. |
| H10 | Pas de CI/tests d'intégration | CI Linux minimale avant moteur ; round-trip configs, mock RCON/MSMP, apply/rollback tempdir. |
| H11 | Autotune actuel dangereux | Supprimer `expected_tps_gain`, `ZGenerational`, 8192/6144 avant tout. |
| H12 | Surface sécurité non couverte | Prometheus auth, headers, body limits, WS ticket, RBAC. |
| H13 | Règles comportementales classées low | Pathfinding/redstone/hoppers/spawn = high, opt-in, jamais novice. |
| H14 | Flags non dimensionnés 4C/8G | `ParallelGCThreads`, `ConcGCThreads`, `CICompilerCount`, AlwaysPreTouch off par défaut. |

---

## 3. Findings moyens

| # | Finding | Action |
| :-- | :--- | :--- |
| M1 | `/api/v1` contredit l'API actuelle | Rester `/api` au MVP, ou alias. |
| M2 | 10 pages dupliquent l'existant | Intégrer Optimize/Doctor dans `/diagnostics`, What-if/Experiments dans `/metrics`/`/engine`. |
| M3 | `view >= sim` et `session.lock` mal modélisés | Warnings, pas hard-fail ; définir si apply exige l'arrêt. |
| M4 | `memory.high` 90–95 % risqué | 80–85 %, garder un petit swap d'urgence. |
| M5 | Promesses « 0 Mo »/« 0 % CPU » | Une seule source : « RSS libéré », « < 0,1 % d'un cœur », « 5–30 s pause / 30–90 s arrêt ». |
| M6 | Choix lazymc/pause non arborescent | Arbre RAM/Bedrock/plugins ; afficher RAM/réveil/compat. |
| M7 | Dépendances redondantes | `mcsmp-rs` + `tokio-tungstenite`, un seul Anvil, un seul générateur de types ; feature-gate MCP/pprof. |
| M8 | `< 5 ms` appliqué à analyze/apply/spark | Read sync < 5 ms ; analyse < 50 ms ou 202 ; apply/benchmark 202 + job. |
| M9 | Desktop/Tauri vs Linux-only | Tauri hors périmètre ou abstraction plateforme. |
| M10 | i18n/a11y sous-spécifiés | Codes d'erreur stables, clavier, `aria-live`, tableaux, `prefers-reduced-motion`. |
| M11 | Pas de mode offline | Cache local des catalogues/règles/preuves. |
| M12 | Gros travaux volent CPU/IO | `nice`/`ionice`, hors mesure, pause si TPS dégradé. |
| M13 | Pas d'observabilité du panel | `/api/self/metrics` : RSS, CPU, lag, queues, jobs. |
| M14 | Pas de gouvernance des rule packs | Packs versionnés/signés, review, evidence datée, rollback. |
| M15 | Valeurs effectives ignorées | Lire MSMP/RCON + fichier, afficher les deux, ne pas proposer un no-op. |
| M16 | Pas de capteur thermique/énergie | `thermal_zone`, `cpufreq`, throttling ; RAPL ou prise ; sinon retirer kWh. |

---

## 4. MVP simplifié

**Périmètre :** un serveur, Paper/Purpur, survie 5 joueurs, N100/8 Go, apply manuel + dry-run. Pas de solveur, pas de MSPT prédit, pas d'A/B automatisé, pas de MCP, pas de multi-serveur, pas de Folia/Pumpkin, pas de Tauri, pas de `/api/v1`.

**Livrable :** 6–8 règles Paper à haute confiance, calculateur de budget, diff, snapshot/backup, apply transactionnel, health check, rollback, audit, **une** mesure avant/après.

| Semaine | Livrable | Gate |
| :--- | :--- | :--- |
| 1 | Télémétrie vraie (cgroup/container, split host/server, batch TSDB, spark async) | 24 h cohérentes, zéro placeholder |
| 2 | Sonde + budget | Tests 4/8/16 Go, heap ≤ 70 % `memory.max` |
| 3 | 6 règles Paper + preuves | Schéma validé, round-trip, evidence datée |
| 4 | Snapshot + diff + dry-run | Aucun fichier modifié en dry-run |
| 5–6 | Apply + health + rollback + audit | 10 apply/rollback, crash recovery |
| 7 | UI dans l'existant | Clavier, CLS 0, FR |
| 8 | Une expérience | 3–5 runs, verdict |
| 9 | Durcissement | RSS idle mesuré, p95 < 5 ms, image déployée |

**Refuser au MVP :** solveur, score, MSPT prédit, A/B automatisé, MCP actions, multi-engine certifié, multi-serveur, nouvelles pages top-level, `/api/v1`, migration Axum 0.8/Tokio 1.54 groupée.

---

## 5. Risques

| Catégorie | Risque | Mitigation |
| :--- | :--- | :--- |
| Correctness | Métriques host-level, valeurs effectives, apply partiel, health faux positif, rollback en boucle | Télémétrie d'abord, transactions, tests crash, seuils, séparer config/world. |
| Sécurité | MCP injection/tool poisoning, secrets logs/audit, path traversal, Prometheus ouvert, WS token query, headers absents | Threat model, scopes, confirmation, allowlist, redaction, `cap-std`, headers, tests. |
| Performance | 2 s loops, TSDB sync, 6 Go heap + PreTouch, GC threads sur 4 cœurs, backup/scan qui volent CPU | Mesures, budgets, flags N100, `spawn_blocking`, `nice`/`ionice`. |
| Scope | Multi-engine, solveur, simulateur, A/B, MCP, multi-serveur, Tauri, 10 pages | Couper, dire non, gates. |
| Maintenance | Règles par version/engine/Java, preuves qui vieillissent, migrations, deps majeures, docs divergentes | Rule packs versionnés/signés, evidence datée, matrix, migrations, source unique. |

---

## 6. Questions ouvertes

1. MVP mono-serveur ou multi-serveur ?
2. Charge cible exacte N100/8 Go : 5 amis, 20 joueurs, modpack, Geyser ?
3. Quels engines « certifiés » et quelle matrice de versions ?
4. MCP dans le MVP ? Qui émet les tokens, quels scopes, qui approuve ?
5. Tauri dans ce plan ? Comment le backend Linux-only tourne sur Windows/macOS ?
6. Downtime acceptable pour apply/restart ? Deux redémarrages pour rollback ?
7. RPO/RTO backups, clé de chiffrement, qui teste la restauration ?
8. Gouvernance des règles/preuves : qui review, à quelle fréquence, comment retirer une règle périmée ?
9. Budget peak du panel : 25 Mo idle ou plafond absolu, sachant Argon2 64 Mo ?
10. `/api` ou `/api/v1`, quelle compatibilité ?
11. `AlwaysPreTouch` et Compact Headers : défaut ou après mesure ?
12. `pause-when-empty` ou `lazymc` par défaut sur 8 Go ? Geyser cible ?
13. Seuil de santé exact : startup, SLP, RCON, MSPT, logs ?
14. Réutiliser `/diagnostics`, `/metrics`, `/engine` ou créer de nouvelles pages ?
15. Rule packs bundled, signés ou téléchargés ? Comment empêcher un pack malveillant d'écrire hors serveur ?
