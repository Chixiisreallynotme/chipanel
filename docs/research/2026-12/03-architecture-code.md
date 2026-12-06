# 03 — Architecture et audit du code

> **Périmètre :** audit read-only de `backend/src/`, design multi-engine, probe, règles, apply/rollback, plan de migration.
> **Contrainte :** build Windows cassé par les APIs Unix ; non corrigé ici. CI Linux obligatoire.

---

## 0. Verdict

1. ChiPanel est une **bonne console de conteneur**, pas encore un système d'optimisation : il mesure l'hôte, pas le serveur, et ne collecte pas le MSPT.
2. Le multi-engine actuel est un **multi-image** : le changement de moteur réécrit des variables d'environnement dans le Quadlet ; pas d'adaptateur ni de matrice de capacités.
3. Le gate Phase 0 du blueprint n'est pas franchi : placeholders I/O, TSDB non batchée, 24 h impossible, autotune en constantes.
4. La boucle est inversée : `apply_autotune_tweaks` écrit `server.properties` sans diff, backup, redémarrage ni health check.
5. Le chemin critique est : **télémétrie vraie → probe → adaptateurs → règles → apply/rollback → simulateur**.

---

## 1. Dette

| # | Sév. | Dette | Preuve | Conséquence |
| :-- | :-- | :--- | :--- | :--- |
| D1 | P1 | Deux boucles 2 s | `hub.rs:55,114` ; `metrics.rs:498` | Couplage, échantillon décalé, deux pannes. |
| D2 | P0 | Métriques hôte vs conteneur | `/proc` + `statvfs` vs Podman | Graphes faux ; heap basé sur l'hôte. |
| D3 | P0 | Placeholders I/O | `disk_read=0`, `net=0`, `disk_write=disk_used` | Compteurs faux. |
| D4 | P0 | TSDB non batchée | `INSERT` par tick, `Mutex<Connection>` | 43 200 inserts/jour, SQL bloquant. |
| D5 | P0 | 6 h/24 h impossibles | buffer 3 600×2 s = 2 h ; TSDB 7d/30d | L'UI ment sur 24 h. |
| D6 | P0 | Autotune hardcodé | 8192/6144, 75 % hôte, ZGC ≥12 Go, gain inventé | Presets faux. |
| D7 | P1 | 15 `Extension` layers | `main.rs` ; 171 extracteurs | Ajout de service coûteux. |
| D8 | P1 | Podman : socket par appel | `client_helper.rs` | 2 sockets/2 s, pas de keep-alive. |
| D9 | P1 | Tail logs polling 50 ms | `log_watcher.rs` | CPU, rotation fragile. |
| D10 | P1 | RCON FIFO | un canal `mpsc(128)`, `list`+`tps` | Commande lente bloque tout ; spark second client. |
| D11 | P0 | Backup/restore risqué | `save-off` tenu, `save-on` non garanti, restore sans arrêt | Corruption possible. |
| D12 | P1 | Prometheus sans auth | `routes/metrics.rs` | Fuite d'état. |
| D16 | P0 | MSPT/GC/PSI absents | `TsdbSample` | Pas de KPI principal. |
| D17 | P2 | Écrivain `.properties` lossy | `server_properties.rs` | Pas de fsync, trim, `\n`. |
| D18 | P2 | Pas d'arrêt gracieux | `main.rs` | Perte des dernières secondes TSDB. |
| D21 | P1 | Spark bloque 300 s | handler `await` | Requête HTTP bloquée, RCON dédié. |
| D22 | P1 | Retry RCON non idempotent | `client.rs` | `save-all`, `op`, `say` dupliqués. |

### Ce qui est sain

- `NULL` plutôt que `0` dans le WS et `MetricSample`.
- Allow-list Discord + refus des redirects.
- Écriture atomique temp+rename (mais sans fsync).
- SHA-256 des backups à la création.
- Acteur RCON persistant.
- Parseurs purs testés.
- Catalogue de versions moteur.

---

## 2. `EngineAdapter`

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

### Niveaux de support

| Niveau | Engines | Support |
| :--- | :--- | :--- |
| **Certifié** | Paper, Purpur | Détection, version, Java, config, apply/rollback, doctor. |
| **Support de lancement** | Fabric, NeoForge | Détection, version, Java, lancement, `server.properties`, doctor mods read-only. |
| **Détection** | Vanilla, Spigot, Forge, Quilt, Mohist, Arclight | Détection + lecture + avertissements. |
| **Lab** | Folia, Pumpkin, PicoLimbo | Monitoring/démarrage ; aucun tuning par défaut. |

### Capacités

- Paper/Purpur : `server.properties`, `bukkit.yml`, `spigot.yml`, `paper-global.yml`, `paper-world-defaults.yml`, `purpur.yml`.
- Fabric/NeoForge : `server.properties`, launch scripts, `config/**` read-only, mods read-only.
- Folia : Paper family mais threading régional, plugins compatibles.
- Pumpkin : `pumpkin.toml`, natif, MSMP, pas de JVM.

---

## 3. `chipanel-probe`

### Sources

| Donnée | Source | Usage |
| :--- | :--- | :--- |
| CPU | `/proc/stat`, `/proc/cpuinfo` | Usage, modèle, cœurs. |
| RAM | `/proc/meminfo`, `memory.max` | Budget. |
| Cgroup | `cpu.stat`, `memory.current/max/high/events/peak`, `io.stat`, `pids.current` | Métriques conteneur. |
| PSI | `cpu.pressure`, `memory.pressure`, `io.pressure` | Contention. |
| Disque | `rustix::fs::statvfs`, `/proc/diskstats`, `/sys/block` | Espace, IOPS, type. |
| Java | `java -version`, image tag | Flags. |

**Règles :**

- Ne jamais fabriquer un `0` ; `None` + `source`.
- Trois sources cgroup : `HostMount`, `PodmanStats`, `Unavailable`.
- Parseurs purs testables sur Windows ; I/O `#[cfg(target_os = "linux")]`.
- < 1 % CPU et < 1 Mo RSS.

### Budget

```
M_host      = min(MemTotal, memory.max du panel)
M_os_panel  = clamp(0.12 × M_host, 768 MiB, 1536 MiB)
M_page      = clamp(0.05 × M_host, 256 MiB, 768 MiB)
M_raw_game  = M_host − M_os_panel − M_page
off_heap    = palier(heap) + (modded ? 512 MiB : 0)
safety      = clamp(0.04 × M_host, 256 MiB, 512 MiB)
heap        = arrondi_bas_256(M_raw_game − off_heap − safety)
heap        = clamp(heap, 1024, 0.80 × M_host)
cgroup      = heap + off_heap + M_page + safety
```

Vérification N100/8 Go :

```
M_host = 8192
M_os_panel = 983
M_page = 410
M_raw_game = 6799
off_heap = 768
safety = 328
heap = 5703 → 5632
cgroup = 5632 + 768 + 512 + 328 = 7240 → 7168
```

→ **heap 5632 Mo, MemoryMax 7168 Mo**. Le reviewer recommande 4,5–5 Go par prudence ; retenir **5 Go** comme défaut, 5,5 Go comme plafond.

### Cadence

| Contexte | Cadence |
| :--- | :--- |
| Actif | 2 s |
| Idle | 10–30 s |
| Arrêté | 30 s (état seul) |
| Hôte `/proc` | 10 s |
| RCON `tps` | 10 s |
| RCON `list` | 30 s ou événement |
| TSDB flush | 10 s |

---

## 4. Rule catalog

### Schéma

| Champ | Rôle |
| :--- | :--- |
| `id` | Stable, `engine.file.key`. |
| `scope` | Fichier + clé/chemin. |
| `value` | Type, min/max, enum, unité. |
| `applies` | Engine, version, Java, loader, workload, host class. |
| `impact` | CPU, RAM, disque, réseau, latence, énergie, compat. |
| `risk` | low/medium/high/critical + facteurs. |
| `restart` | no/required/unknown. |
| `live` | confirmed/unknown + méthode. |
| `presets` | low_ram/balanced/high/modded. |
| `depends_on`, `conflicts` | Graphe. |
| `evidence` | URL, date, applies_to, méthode, confidence. |
| `verify` | Métrique, fenêtre, seuil. |

### Résolution

```
1. Filtrer les règles applicables.
2. Trier par depends_on ; cycle → rejet.
3. Évaluer les formules (budget, cœurs, joueurs, host class).
4. Produire un Candidate par (fichier, chemin).
5. Collision : specificity > confidence > risk > id.
6. Vérifier les hard conflicts.
7. Appliquer les contraintes inter-clés.
8. Clamp + warning.
9. Retourner findings/changes/rejected/warnings/trace.
```

Pas de solveur pseudo-mathématique : **règles déterministes + validateur de contraintes**.

---

## 5. Apply / rollback

```
planned → snapshotted → written → restarting → verifying
   → committed | rolled_back | failed_manual
```

- `apply_id`, idempotency key, lock par serveur, manifeste snapshot (fichiers + SHA-256 + permissions), timeouts, max rollbacks.
- Rollback config automatique si health check échoue.
- Restauration monde = destructive, confirmation manuelle.
- Journal persistant ; au démarrage, reprendre ou demander une intervention.
- `server_id` partout dès maintenant.

### Health check

- Process vivant, port ouvert, SLP, RCON/MSMP, MSPT, crash logs.
- Seuils : TPS ≥ 18 pendant > 60 s, p95 < 50 ms, 0 OOM, 0 crash, marge cgroup ≥ 5 %.
- Rollback si garde-fou dur ; `inconclusif` sinon.

---

## 6. Refactor order

1. CI Linux + fixtures + `rust-toolchain.toml`.
2. `chipanel-probe`.
3. `AppState` (supprimer les 15 `Extension`).
4. Télémétrie v2 + TSDB batchée + 6 h/24 h + MSPT/GC/PSI.
5. `EngineAdapter` + capabilities.
6. Règles + dry-run/apply/rollback.
7. Simulateur/A-B.
8. UI.
9. Pumpkin lab.

---

## 7. Incohérences avec le blueprint

| Sujet | Blueprint/roadmap | Code | Arbitrage |
| :--- | :--- | :--- | :--- |
| Découpage | 8 crates | un seul crate | Modules pour le MVP. |
| Namespace `engine` | `EngineAdapter` | `GameDriver` | `minecraft::engines`. |
| GC | G1 only N100 | ZGC ≥12 Go | Blueprint gagne. |
| Budget | 5,5–6 Go | 75 % hôte | **5 Go**. |
| TSDB | <100 Mo/7j | 30j à 2s, pas de rollup | 2s 48h + 1m 30j + 5m 90j. |
| API | `/api/v1` | `/api` | Rester `/api` au MVP. |
| Multi-serveur | `server_id` | `"default"` | Mono-serveur assumé, `ServerId` typé. |
| Phase 0 | gate | non franchie | Refaire avant les règles. |

---

## 8. Risques

| Risque | Impact | Mitigation |
| :--- | :--- | :--- |
| OOM au démarrage (`AlwaysPreTouch`) | Critique | `E_HEAP_OVER_CGROUP` bloquant ; 5 Go. |
| cgroup illisible rootless | Moyen | Fallback Podman stats, `source`. |
| YAML/TOML réécrit cassé | Critique | `yaml_edit`/`toml_edit`, diff, snapshot. |
| Règle fausse sur modpack | Élevé | Pas de tuning mods, evidence, A/B. |
| Rollback échoue | Critique | Journal, fail-safe stop, alerte. |
| Expérience non concluante | Faible | `inconclusive` first-class. |
| Dev Windows | Élevé | CI Linux, parseurs purs. |
| Rétrofit multi-serveur | Élevé | `ServerId` maintenant. |
| Pumpkin instable | Faible | Lab only. |
