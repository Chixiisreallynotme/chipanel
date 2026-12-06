# Blueprint — Panel de configuration et d'optimisation Minecraft

> **Date :** 6 décembre 2026
> **Statut :** spécification d'ingénierie, aucune modification de code applicatif
> **Périmètre :** ChiPanel (Rust/Axum + Svelte 5), serveur Minecraft Java, moteur d'optimisation, mesure, sécurité, UI, outillage
> **Documents liés :** [`recherche-optimisation-2026-12.md`](recherche-optimisation-2026-12.md), [`ROADMAP_STRATEGIQUE_CHIPANEL.md`](ROADMAP_STRATEGIQUE_CHIPANEL.md), [`design.md`](../design.md)
> **Objectif :** construire le panel qui configure le serveur Minecraft le plus **adapté** à un matériel et à une charge donnés — pas un preset magique universel.

> **Corrections critiques (6 décembre 2026)** — voir [`recherche-approfondie-2026-12.md`](recherche-approfondie-2026-12.md) :
> - N100/8 Go : **heap Paper 5 Go** (5,5 Go max), pas 5,5–6 Go ; `worker-threads=2`, `io-threads=1`, `max-auto-save-chunks-per-tick=8`.
> - Paper 26.3 : flags Fill v3 exacts, **pas** `ParallelRefProcEnabled`, `G1HeapWastePercent=5`, `MaxGCPauseMillis=200` (flags 26.2).
> - `chunk-system.io-threads: -1` = **1 thread**, pas « auto ».
> - `sync-chunk-writes` est **ignoré** par Paper ; `merge-radius.item` défaut **0,5** (exp **-1**).
> - Paper inclut **Moonrise** ; ModernFix n'a **pas** de build 26.3.
> - `spark` donne p50/p95, **pas p99** ; p99 via JMX/agent.
> - `simdnbt` et `azalea-protocol` sont **nightly-only** ; `mcsmp-rs` est le client MSMP retenu.
> - La télémétrie et la sécurité sont des **gates bloquants**, pas des phases optionnelles.

---

## 0. Cadrage : « le plus optimisé » n'est pas un état, c'est une boucle

Un serveur Minecraft ne s'optimise pas avec une liste de flags copiée d'un forum. Il s'optimise avec :

```
mesurer → comprendre → proposer → simuler → appliquer → vérifier → comparer → garder ou rollback
```

Le panel doit donc être un **système de mesure et de décision**, pas un formulaire de configuration.

### 0.1 Définition des objectifs

| Objectif | Métrique | Cible réaliste |
| :--- | :--- | :--- |
| Fluidité | MSPT p95 / p99 | p95 < 40 ms, p99 < 50 ms sur la charge cible |
| Stabilité | TPS | 20.0 soutenu, sans spike > 100 ms |
| Capacité | joueurs simultanés | Déterminée par benchmark, pas par une formule |
| Mémoire | RSS serveur + panel | Respect du budget cgroup ; panel < 25 Mo |
| Démarrage | temps jusqu'à `Done` | < 30 s pour Paper, < 2 min pour un gros modpack |
| Réveil | temps de `lazymc`/pause | < 10 s si pause, < 60 s si arrêt |
| Énergie | kWh/24 h | Mesuré, pas estimé |
| Compatibilité | plugins/mods | Aucun mod/plugin critique cassé |
| Sécurité | surface exposée | RCON/MSMP/Query non exposés publiquement |

### 0.2 Les trois profils de décision

Le panel doit toujours raisonner sur trois profils :

1. **Matériel** : CPU (single-thread surtout), RAM, disque, réseau, limites cgroup.
2. **Charge** : survie, modpack, redstone/technique, minigame, créatif/carte, public SMP.
3. **Contraintes** : RAM, bruit, énergie, compatibilité, niveau de risque accepté.

Le même serveur 8 Go n'a pas la même configuration selon qu'il héberge 5 amis en survie ou un modpack ATM10 avec 300 chunks chargés.

### 0.3 Ce que le panel ne doit pas promettre

- « +50 % de TPS » sans mesure avant/après.
- « 0 Mo de RAM » : le proxy, l'OS et le panel consomment toujours quelque chose.
- « Le meilleur preset » : il dépend du matériel et de la charge.
- « Plus de RAM = plus rapide » : faux au-delà d'un certain point.
- « Plus de cœurs = plus rapide » sur Paper : le tick est mono-thread.
- « ZGC est toujours meilleur » : dépend du heap, de la version Java et des pauses mesurées.
- « Un plugin anti-lag corrige un mauvais profil » : souvent un placebo.

---

## 1. Architecture du panel

### 1.1 Vue d'ensemble

```
┌─────────────────────────────────────────────────────────────────────┐
│ SvelteKit SPA (Svelte 5 Runes)                                      │
│ Dashboard · Optimize · Doctor · Experiments · Config Diff · Backups │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ REST + WebSocket
┌───────────────────────────────▼─────────────────────────────────────┐
│ Axum 0.8 / Tokio 1.54                                               │
│ AppState · Auth · Audit · Rate limit · Compression · Static assets  │
├─────────────────────────────────────────────────────────────────────┤
│ Optimization Engine                                                 │
│ Probe → Rules → Constraint solver → Simulator → Experiment → Apply  │
├─────────────────────────────────────────────────────────────────────┤
│ Server Inspector          Telemetry Service          Safety Service │
│ engine/version/loader     RCON/MSMP/SLP/Query         preflight      │
│ Java/mods/plugins         cgroup/PSI                  backup         │
│ world/config/launch       logs/GC/spark               lock/audit     │
├─────────────────────────────────────────────────────────────────────┤
│ Container Engine (Podman/Docker) · systemd/Quadlet · lazymc/PicoLimbo│
└─────────────────────────────────────────────────────────────────────┘
```

### 1.2 Modules Rust recommandés

| Crate / module | Rôle |
| :--- | :--- |
| `chipanel-core` | Types métier, `ServerId`, `Recommendation`, `Change`, `Evidence`, erreurs. |
| `chipanel-probe` | `/proc`, `/sys/fs/cgroup`, CPUID, disque, réseau, PSI. |
| `chipanel-minecraft` | Détection engine/version, RCON/MSMP/SLP/Query, NBT/Anvil, configs. |
| `chipanel-optimizer` | Règles, contraintes, simulateur, presets, scoring. |
| `chipanel-telemetry` | Échantillonnage, TSDB, downsampling, Prometheus. |
| `chipanel-safety` | Preflight, backups, locks, apply/rollback, audit. |
| `chipanel-server` | Axum, auth, API, WebSocket, MCP. |
| `chipanel-agent` | Futur agent distant (mTLS, sans root). |

### 1.3 Décisions structurantes

- **`AppState` unique** au lieu de 15 `Extension` layers : `Router::with_state`, extracteurs `State<AppState>`, sous-états via `FromRef`. Moins de couches Tower par requête, plus de sécurité de type.
- **Un seul `TelemetryService`** au lieu de deux boucles 2 s (`WsHub` + `metrics.rs`) qui se dupliquent.
- **Un seul client Podman** avec pooling de connexions Unix (ou `reqwest::ClientBuilder::unix_socket`) au lieu d'ouvrir un socket par appel.
- **Un client MSMP par serveur** avec cache d'état et fallback RCON.
- **`watch`** pour la dernière télémétrie (coalescence), **`broadcast`** pour les événements discrets (join/leave/save).
- **`server_id`** partout dès le départ, même si le MVP est mono-serveur.

---

## 2. Sonde matérielle et profil de charge

### 2.1 `HardwareProbe`

| Donnée | Source | Usage |
| :--- | :--- | :--- |
| CPU modèle, cœurs/threads, cache | `/proc/cpuinfo`, CPUID | Capacité, single-thread |
| Fréquence, governor, turbo | `/sys/devices/system/cpu/*` | Performance réelle |
| RAM totale/disponible | `/proc/meminfo` | Budget |
| Limite cgroup | `memory.max`, `cpu.max` | Budget conteneur |
| Pression CPU/RAM/IO | `cpu.pressure`, `memory.pressure`, `io.pressure` | Diagnostic |
| Disque | `statvfs`, `/sys/block/*/queue`, type NVMe/SATA | Chunks, backups |
| Réseau | interfaces, vitesse, latence | Joueurs, proxy |
| Java | `java -version`, vendor, container support | Flags |
| Noyau, THP, zram, swap | `/proc`, `/sys` | Tuning OS |

**Important :** lire `/proc/meminfo` ne suffit pas. Sur un conteneur, `memory.max` est la vraie limite. Le heap JVM doit être calculé depuis cette limite, pas depuis l'hôte.

### 2.2 `WorkloadProfile`

Questions guidées (novice) ou formulaire (expert) :

- Type : survie, modpack, redstone/technique, minigame, créatif/carte, public SMP.
- Joueurs simultanés max et moyenne.
- Farms/chunk loaders/redstone complexes : oui/non.
- Distance de vue souhaitée.
- Plugins/mods critiques.
- Tolérance aux redémarrages.
- Budget RAM/énergie.
- Priorité : fluidité, capacité, mémoire, énergie.

### 2.3 Budgets

```
M_budget = min(memory.max, RAM_hôte) - OS - panel - page_cache
M_heap   = M_budget - off_heap_JVM - code_natif - threads - marge
Marge    = 1 Go (Paper) à 2–3 Go (gros modpack)
```

Pour le CPU :

```
Threads utiles = worker_threads + io_threads + GC + Netty + OS
Ne pas dépasser les cœurs réels ; le tick principal reste mono-thread.
```

---

## 3. Moteur d'optimisation

### 3.1 Catalogue de règles

Chaque règle est une donnée, pas du code en dur :

```toml
[[rule]]
id = "paper.view-distance"
scope = "server.properties"
path = "view-distance"
type = "int"
range = [3, 32]
impact = "ram_network"
risk = "low"
requires_restart = true
recommended = { low_ram = 7, balanced = 8, high = 10 }
depends_on = ["engine:paper"]
evidence = ["paper-server-properties", "youhaveatrouble-guide"]
```

Champs obligatoires :

| Champ | Rôle |
| :--- | :--- |
| `id` | Identifiant stable. |
| `scope` / `path` | Fichier et clé. |
| `type` / `range` | Validation. |
| `impact` | `cpu`, `ram`, `disk`, `network`, `latency`, `energy`, `compat`. |
| `risk` | `low`, `medium`, `high`, `critical`. |
| `requires_restart` | Redémarrage nécessaire. |
| `depends_on` | Engine, version, mods, plugins. |
| `conflicts` | Règles incompatibles. |
| `evidence` | Sources et benchmarks. |
| `confidence` | `measured`, `documented`, `heuristic`. |

### 3.2 Contraintes

Le solveur doit respecter :

- **Mémoire** : heap + off-heap + panel + OS ≤ limite.
- **CPU** : tick + GC + chunks + réseau ≤ cœurs disponibles.
- **Disque** : compression/rétention ≤ espace libre, IOPS soutenables.
- **Compatibilité** : pas de réglage qui casse un plugin/mod critique.
- **Expérience** : view/sim distance minimales selon le profil.
- **Sécurité** : pas de RCON/Query/MSMP exposé publiquement.
- **Réversibilité** : backup + rollback disponibles.

### 3.3 Fonction objectif

Exemple de score à maximiser, avec pénalités :

```
score =
  w_tps    * f(MSPT_p95)
+ w_cap    * capacity
+ w_ram    * (1 - RSS/budget)
+ w_energy * (1 - kWh/kWh_ref)
- w_risk   * risk_penalty
- w_compat * compat_penalty
```

Sous contraintes : `MSPT_p95 ≤ 45 ms`, `RSS ≤ budget`, `compat_penalty = 0` pour les mods critiques.

### 3.4 Presets

| Preset | Cible | Vue | Sim | GC | Hibernation | Notes |
| :--- | :--- | ---: | ---: | :--- | :--- | :--- |
| **Low RAM** | 4–8 Go | 6–8 | 3–4 | G1GC | lazymc | Heap serré, pas d'anti-xray lourd. |
| **Balanced** | 8–16 Go | 8–10 | 5–6 | G1GC | lazymc ou pause | Défaut survie. |
| **High performance** | 32 Go+ | 10–12 | 6–8 | G1GC (+ Compact Headers) | aucune | Tester ZGC seulement si mesuré. |
| **Modded** | 16–32 Go | 8–10 | 5–6 | G1GC | lazymc | Lithium/FerriteCore/Krypton/C2ME. |
| **Technical/redstone** | 16 Go+ | 10 | 8 | G1GC | pause | Ne pas désactiver le pathfinding. |
| **Public SMP** | 16 Go+ | 10 | 6 | G1GC | lazymc | Anti-xray mode 1, backups, MSMP. |
| **Minigame** | 8–16 Go | 8 | 4 | G1GC | aucune | Folia/Pumpkin en lab. |
| **Creative/map** | 16 Go+ | 12 | 4 | G1GC | aucune | Pregen + MinedMap. |

**Ce sont des points de départ, pas des vérités.** Chaque preset doit être validé par un benchmark sur le matériel cible.

### 3.5 Simulateur « what-if »

Avant d'appliquer :

- Sliders : view, simulation, joueurs, heap, compression, mods.
- Sorties : RAM estimée, chunks chargés, MSPT prédit (fourchette), risque, compatibilité.
- Avertissements : « simulation > view », « heap > limite cgroup », « plugin incompatible Folia », « ZGC sur Java 25 », etc.
- Confiance affichée : `mesuré sur ce serveur`, `documenté`, `heuristique`.

### 3.6 Boucle d'expérimentation

1. **Baseline** : 10 min, charge contrôlée, 3 runs.
2. **Un seul changement**.
3. **Même charge** : 10 min, 3 runs.
4. **Comparaison** : médiane, p50/p95/p99, bootstrap CI.
5. **Verdict** : garder si p95 s'améliore de > 5 % sans régression > 2 % ailleurs.
6. **Rollback** sinon.

Ne jamais appliquer 10 changements d'un coup : impossible d'attribuer le gain ou la régression.

---

## 4. Catalogue de configuration

### 4.1 JVM

| Élément | Recommandation | Pourquoi / risque |
| :--- | :--- | :--- |
| Heap | `Xms = Xmx`, limite conteneur − 1 à 1,5 Go | Paper docs ; plus pour un gros modpack. |
| GC | G1GC par défaut | ZGC seulement si pauses GC corrélées aux spikes. |
| Flags Paper 26.3 | Liste officielle Fill v3, dont `-XX:+UseCompactObjectHeaders` | Java 25 ; 10–20 % de heap en moins selon benchmarks. |
| Flags Paper 26.2 | Liste Fill v3, sans Compact Headers | Ne pas mélanger. |
| Java 21 | Anciennes versions 1.20.5–1.21.11 | `ZGenerational` possible sur Java 21 uniquement. |
| `ZGenerational` | Ne pas utiliser sur Java 25+ | Déprécié ; fatal sur Java 26+. |
| `MaxGCPauseMillis` | G1 uniquement | Ignoré par ZGC. |
| `AlwaysPreTouch` | Oui si RAM dédiée | Commit tout le heap : RSS élevé au démarrage. |
| GC logging | `-Xlog:gc*:logs/gc.log:time,uptime:filecount=5,filesize=1M` | Coût négligeable. |
| Heap dump | `-XX:+HeapDumpOnOutOfMemoryError` | Diagnostic OOM. |
| AppCDS | Après stabilisation du modpack | Gain de startup variable. |

**Liste Paper 26.3 (API Fill v3) :**

```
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

### 4.2 `server.properties`

| Clé | Défaut | Plage recommandée | Impact | Risque |
| :--- | :--- | :--- | :--- | :--- |
| `view-distance` | 10 | 7–10 | RAM, réseau | Faible |
| `simulation-distance` | 10 | 4–6 | CPU (IA, hoppers, farms) | Farms lointaines |
| `network-compression-threshold` | 256 | 256, ou `-1` en loopback | CPU/réseau | Bande passante |
| `sync-chunk-writes` | true | **laisser true** (Paper ignore la clé) | Aucun effet sur Paper | Croire à un gain inexistant |
| `region-file-compression` | deflate | `lz4` | CPU de save/load | Disque plus gros |
| `pause-when-empty-seconds` | -1 | 60 si plugins compatibles | CPU idle | RAM conservée |
| `entity-broadcast-range-percentage` | 100 | 80–100 | Réseau/CPU | Entités moins visibles |
| `enable-query` | false | true si besoin | Stats joueurs | Amplification UDP |
| `enable-rcon` | false | true, loopback | Commandes | Non chiffré |
| `management-server-enabled` | false | true (1.21.9+) | MSMP | Secret/TLS/Origin |
| `max-tick-time` | 60000 | 60000 | Watchdog | -1 masque les crashes |
| `use-native-transport` | true | true | Réseau Linux | Faible |
| `online-mode` | true | true, sauf proxy | Sécurité | Cracked/Geyser |
| `enforce-secure-profile` | true | false seulement si Geyser/proxy | Compatibilité | Sécurité chat |
| `white-list` | **true** (26.3) | true + owner ajouté avant ouverture | Accès | Serveur neuf = personne ne peut joindre |
| `accepts-transfers` | false | false (true si PicoLimbo) | Transferts | Ouvre les transferts entrants |
| `status-heartbeat-interval` | 0 | 5–10 avec MSMP | Fraîcheur état | Trafic |

### 4.3 `paper-global.yml`

| Clé | Défaut | Recommandation | Pourquoi |
| :--- | :--- | :--- | :--- |
| `chunk-system.io-threads` | -1 | **1** sur N100 (`-1` = 1 thread, pas auto) | I/O chunks. |
| `chunk-system.worker-threads` | -1 | **2** sur N100 (auto = moitié des cœurs physiques) | Génération parallèle. |
| `chunk-loading-basic.player-max-chunk-load-rate` | 100 | 100–200 | Éviter les rafales. |
| `chunk-loading-basic.player-max-chunk-send-rate` | 75 | 75–150 | Réseau. |
| `misc.catchup-ticks` | default (5) | 0–2 | Moins de rattrapage après spike. |
| `misc.region-file-cache-size` | 256 | 256–512 | I/O région. |
| `misc.max-joins-per-tick` | 5 | 5–10 | Éviter les joins en rafale. |
| `misc.compression-level` | default | default | Ne pas micro-tuner sans mesure. |
| `packet-limiter` | actif | garder | Anti-DoS. |
| `spark.enabled` | true | true | Profiling. |

### 4.4 `paper-world-defaults.yml`

| Clé | Défaut | Recommandation | Pourquoi / risque |
| :--- | :--- | :--- | :--- |
| `chunks.max-auto-save-chunks-per-tick` | 24 | 8–24 | Moins de spike de save, sauvegarde plus longue. |
| `chunks.delay-chunk-unloads-by` | 10s | 10s | Éviter le thrash load/unload. |
| `chunks.prevent-moving-into-unloaded-chunks` | false | true | Évite les sync loads. |
| `chunks.entity-per-chunk-save-limit` | -1 | 8–16 par projectile | Chunks surchargés. |
| `entities.spawning.spawn-limits` | -1 | monsters 20–50, animals 5 | Moins d'IA. |
| `tick-rates.mob-spawner` | 1 | 1–2 | Moins de spawns. |
| `tick-rates.sensor.villager.secondarypoisensor` | 40 | 40–80 | Villagers. |
| `misc.update-pathfinding-on-block-update` | true | false si beaucoup d'entités/redstone | Gain important, test requis. |
| `misc.redstone-implementation` | VANILLA | ALTERNATE_CURRENT si compatible | Performance redstone. |
| `hopper.disable-move-event` | false | true si aucun plugin de protection | Peut casser les protections. |
| `hopper.ignore-occluding-blocks` | false | true | Hoppers plus rapides. |
| `anticheat.anti-xray.enabled` | false | true sur public | CPU supplémentaire. |
| `anticheat.anti-xray.engine-mode` | 1 | 1 sur petit hôte | Mode 2 plus coûteux. |
| `unsupported-settings.disable-world-ticking-when-empty` | false | true si plugins compatibles | Pause du monde. |
| `entities.armor-stands.tick` | true | false si nombreux | Armor stands. |
| `entities.markers.tick` | true | false | Markers. |
| `environment.optimize-explosions` | false | true | Explosions. |

### 4.5 `bukkit.yml` / `spigot.yml`

| Clé | Défaut | Recommandation | Risque |
| :--- | :--- | :--- | :--- |
| `spawn-limits.monsters` | 70 | 20–50 | Farms plus lentes. |
| `spawn-limits.animals` | 10 | 5 | Élevage. |
| `ticks-per-spawn.monsters` | 1 | 1–2 | Moins de tentatives. |
| `entity-activation-range.animals` | 32 | 16–24 | Farms lointaines. |
| `entity-activation-range.monsters` | 32 | 24–32 | IA. |
| `entity-activation-range.misc` | 16 | 8–12 | Divers. |
| `merge-radius.item` | **0.5** | 0.5 par défaut ; 2–4 seulement si items lag | Visuel/farms. |
| `merge-radius.exp` | **-1** | -1 par défaut ; 2–6 seulement si orbes lag | XP farms. |
| `max-entity-collisions` | 8 | 4–8 | Comportement. |
| `item-despawn-rate` | 6000 | 3000–6000 | Farms. |
| `arrow-despawn-rate` | 1200 | 600–1200 | Projectiles. |

### 4.6 `purpur.yml`

| Clé | Recommandation | Pourquoi |
| :--- | :--- | :--- |
| `mobs.villager.lobotomize.enabled` | true si hall de trade | Pathfinding des villagers immobiles. |
| `use-alternate-keepalive` | true | Joueurs avec mauvaise connexion. |

### 4.7 Cgroups et OS

| Réglage | Recommandation |
| :--- | :--- |
| `memory.max` | heap + 1–1,5 Go (Paper), +2–3 Go (modpack) |
| `memory.high` | 90–95 % de `memory.max` |
| `cpu.weight` | élevé pour le serveur de jeu |
| `cpu.max` | pas de plafond dur si le tick en dépend |
| `io.weight` | serveur de jeu prioritaire |
| `pids.max` | 4096 |
| THP | `madvise` + `AlwaysPreTouch`, tester |
| Governor | `performance` |
| zram | pour les JVM idle, pas pour un JVM actif |
| swap | désactivé pour le serveur actif |
| `noatime` | volume des mondes |
| NVMe scheduler | `none` ou `mq-deadline` |
| PSI | surveiller `cpu.pressure`, `memory.pressure`, `io.pressure` |

**PSI** est un signal supérieur au CPU% pour diagnostiquer un serveur qui « rame » : il mesure le temps où les tâches sont bloquées sur une ressource.

### 4.8 Mods

| Mod | 26.3 | Rôle | Risque |
| :--- | :---: | :--- | :--- |
| Lithium | Oui | AI, collisions, ticking | Faible |
| FerriteCore | Oui | Mémoire | Faible |
| Krypton | Oui | Réseau | Faible |
| VMP | Alpha | Hauts joueurs | **Non certifié** |
| Moonrise | 1.2.2 | Chunks/entités | **Inclus dans Paper** ; Fabric/NeoForge. |
| C2ME | Alpha | Chunks parallèles | Alpha, incompatible Moonrise |
| ScalableLux | Alpha | Lumière | Alpha, incompatible Moonrise |
| ModernFix | **Non** (max 26.1.2) | Startup/mémoire | **Ne pas installer sur 26.3** |
| Spark | Oui | Profiler | Faible |
| Chunky | Oui | Pregen | Faible |

**Paper a intégré/synchronisé le chunk system Moonrise** (PR #14367). Ne pas installer le mod Moonrise sur Paper. Sur Fabric/NeoForge, Moonrise XOR C2ME ; ScalableLux est incompatible avec Moonrise.

### 4.9 Hibernation

| Mode | RAM | Réveil | Limite |
| :--- | :--- | :--- | :--- |
| `lazymc` | Très élevée | 20–60 s | Geyser/Bedrock non supporté ; ~3–5 Mo, pas 3 Ko |
| `pause-when-empty-seconds` | Faible | Instantané | JVM/plugins restent vivants |
| `disable-world-ticking-when-empty` | Faible | Instantané | Non supporté ; par monde |
| `mc-router` | Élevée | ~60 s | Multi-serveurs ; client Java timeout ~30 s |
| PicoLimbo + Velocity | Élevée | Démarrage backend | Transfert via **Velocity/Bungee** ; Gate non documenté |
| `idle-less` | Maximale | Boot machine | **Repo 404 ; proxy HTTP + WoL, pas Minecraft** |

---

## 5. Mesure et télémétrie

### 5.1 Sources

| Source | Données | Cadence |
| :--- | :--- | :--- |
| RCON | `tps`, `list`, `spark`, commandes | Adaptative 2–10 s |
| MSMP | Joueurs, settings, events | Push |
| SLP | Statut public, MOTD, version | 5–30 s |
| Query | Joueurs, map | 5–30 s |
| cgroup v2 | CPU, RAM, IO, PIDs, PSI | 2 s actif / 30 s idle |
| JMX | `averageTickTime`, `tickTimes` | 5–10 s |
| Logs | GC, crash, join, erreurs | Tail |
| Spark | Flamegraph, allocations | À la demande |

### 5.2 Métriques dérivées

- MSPT p50/p95/p99, TPS.
- CPU par joueur, RAM par chunk, chunks chargés, entités.
- GC pause %, allocation rate, heap occupancy.
- PSI `some`/`full` CPU/RAM/IO.
- IOPS, latence disque, débit réseau.
- Startup time, wake time, kWh/24 h.
- Nombre de commandes RCON, latence RCON.

### 5.3 Qualité des données

- Jamais de `0` fabriqué pour une mesure absente : `null` + `source`.
- Gaps visibles dans les graphes.
- Provenance : `rcon`, `msmp`, `cgroup`, `slp`, `query`, `log`.
- Confiance : `measured`, `derived`, `estimated`.

### 5.4 Spark

| But | Commande |
| :--- | :--- |
| TPS/MSPT | `/spark tps` |
| Santé | `/spark health show --memory --network` |
| Spike | `/spark profiler start --only-ticks-over 60 --timeout 300` |
| Tous threads | `/spark profiler start --thread * --ignore-sleeping` |
| Allocations | `/spark profiler start --alloc` |
| GC | `/spark gc`, `/spark gcmonitor` |
| Tick monitor | `/spark tickmonitor --threshold-tick 60` |
| Confidentialité | `/spark profiler stop --save-to-file` |

Le panel doit lancer Spark en tâche de fond, suivre le statut, stocker le lien et **ne pas bloquer une requête HTTP pendant 300 s**.

**Attention :** spark fournit p50/p95, **pas p99**. Le p99 doit venir de JMX `tickTimes`, de JFR ou d'un agent in-process ; ne pas déduire un p99 d'une moyenne 2 s.

---

## 6. Application, vérification et rollback

### 6.1 Preflight

- Java compatible avec la version MC.
- Heap < limite cgroup.
- Flags cohérents avec la version.
- `view >= simulation`.
- Monde non verrouillé (`session.lock`).
- Disque libre suffisant.
- Backup récent.
- Configs parsables.
- Mods/plugins compatibles.
- Ports libres.
- EULA acceptée.
- RCON/MSMP/Query non exposés.

### 6.2 Backup

```
save-off → save-all flush → attendre saved → snapshot/zip → save-on
```

- zstd + vérification d'intégrité.
- Restauration testée automatiquement.
- Rétention GFS.
- Chiffrement offsite.

### 6.3 Apply

- Écriture atomique (temp + fsync + rename).
- Diff avant/après.
- Permissions préservées.
- Audit : acteur, règle, ancienne/nouvelle valeur, raison, evidence.
- Redémarrage si nécessaire.
- Health check : process, port, SLP, RCON/MSMP, MSPT, crash logs.
- Rollback automatique si health check échoue.

### 6.4 Ce qui nécessite un redémarrage

- La plupart des `server.properties`.
- `paper-global.yml` / `paper-world-defaults.yml`.
- Flags JVM.
- Mods/plugins.
- `pumpkin.toml`, `velocity.toml`.

MSMP permet de changer **certains** réglages à chaud (`view-distance`, `simulation-distance`, `motd`, `max-players`, `pause-when-empty`, gamerules). Le panel doit distinguer `live` et `restart_required`.

---

## 7. UI/UX

### 7.1 Pages

| Page | Contenu |
| :--- | :--- |
| **Onboarding** | Scan matériel, profil de charge, preset, review. |
| **Dashboard** | TPS/MSPT p95, RAM, CPU, PSI, joueurs, chunks, entités, GC, disque. |
| **Optimize** | Findings, severity, impact, confidence, risk, evidence, apply/dry-run. |
| **What-if** | Sliders, prédictions, warnings, diff. |
| **Experiments** | Baseline, A/B, résultats, keep/rollback. |
| **Doctor** | Preflight, santé, checks, correctifs sûrs. |
| **Timeline** | Métriques + événements (backup, GC, join, update, crash). |
| **Config** | CodeMirror, diff Myers, commentaires préservés. |
| **Backups** | Santé, restauration test, rétention, S3. |
| **Wake** | Mode d'hibernation, RAM/énergie/latence. |

**Navigation recommandée :** ne pas créer 5 entrées top-level. Regrouper **Optimize / What-if / Experiments / Timeline** dans un seul espace « Optimiser » à onglets ; **Doctor** reste une page de santé séparée. Une question par page, URLs profondes partageables.

### 7.2 Dual mode

- **Novice** : 3 presets, explications courtes, un bouton « Optimiser », zéro YAML.
- **Expert** : tous les knobs, config brute, API, MCP, spark, flags.
- Bascule `Alt+M`.

### 7.3 Règles d'UI

- Chaque recommandation affiche : quoi, pourquoi, impact, risque, source, confiance.
- Aucune valeur modifiée sans diff.
- Aucune action risquée sans confirmation.
- Pas de graphique sans p50/p95/p99.
- Pas de skeleton qui bouge (CLS 0).
- `tabular-nums` partout.
- Accessibilité clavier/focus/contraste.
- Desktop d'abord (priorité actuelle).

---

## 8. API

| Méthode | Route | Rôle |
| :--- | :--- | :--- |
| GET | `/api/v1/probe` | Profil matériel. |
| POST | `/api/v1/optimize/analyze` | Analyse + recommandations. |
| POST | `/api/v1/optimize/simulate` | What-if. |
| POST | `/api/v1/optimize/apply` | Apply avec idempotency key. |
| GET | `/api/v1/optimize/experiments/:id` | Résultat A/B. |
| GET | `/api/v1/doctor` | Preflight + findings. |
| GET | `/api/v1/metrics` | Séries. |
| GET | `/api/v1/events` | Timeline. |
| GET/PUT | `/api/v1/config` | Config + diff. |
| POST | `/api/v1/backups` | Backup. |
| POST | `/api/v1/benchmarks` | Lancer un benchmark. |
| POST | `/mcp` | MCP Streamable HTTP. |

Erreurs typées, `request_id`, audit, rate limit, body limit.

---

## 9. Rust : outils et patterns

### 9.1 Crates

| Besoin | Crate | Version |
| :--- | :--- | :--- |
| Web | `axum` | 0.8.9 |
| Runtime | `tokio` | 1.54.1 |
| HTTP | `hyper`, `hyper-util`, `http-body-util` | 1.13, 0.1.21, 0.1.5 |
| Middleware | `tower-http` | 0.7.1 |
| WebSocket | `tokio-tungstenite` | 0.30 |
| TLS | `rustls` | dernière |
| MSMP | `mcsmp-rs` (stable, Apache-2.0) | 0.1 |
| NBT | `fastnbt` (déjà utilisé) | 2.6.3 |
| Anvil | `mca` (LZ4/écriture), `fastanvil` (streaming) | 2.1.2, 0.32 |
| SLP | `craftping` | 0.8 |
| Bots | `azalea` (nightly, **binaire de bench séparé**) | 0.16 |
| SQLite | `rusqlite` | 0.43 |
| Config | `toml_edit`, `yaml_edit`, `serde_yml` | dernières |
| Système | `rustix` | 1.1.6 |
| Secrets | `secrecy`, `zeroize`, `subtle` | dernières |
| Sandbox | `cap-std` | 4.0 |
| MCP | `rmcp` | 3.12.1 |
| Schémas | `schemars` | 1.2 |
| Types TS | `ts-rs` | 12 |
| Logs | `tracing`, `tracing-appender` | dernières |
| Profiling | `pprof`, `console-subscriber` | 0.15, 0.5 |
| Watch | `notify` | 9.0 |
| Tests | `cargo-nextest`, `insta`, `proptest`, `cargo-mutants` | dernières |

> **Contrainte vérifiée (6 déc. 2026) :** `simdnbt` et `azalea-protocol` sont **nightly-only** (`#![feature(portable_simd)]`, `#![feature(error_generic_member_access)]`). Le build ChiPanel utilise `rust:bookworm` stable : ne pas les mettre dans le binaire du panel. `azalea` doit vivre dans un binaire `chipanel-bench` séparé, en nightly. `mc-rpc` dépend de `pale` (licence non-standard, non testé) : éviter.

### 9.2 Patterns

- `AppState` + `State` extractors ; `FromRef` pour les sous-états.
- `watch` pour la dernière télémétrie ; `broadcast` pour les events.
- `spawn_blocking` pour SQLite/NBT/zip ; jamais de blocage dans le runtime.
- `TaskTracker` + `CancellationToken` pour les jobs longs.
- `priority` RCON : commandes utilisateur > TPS > list.
- `notify` pour le tail de logs au lieu de polling 50 ms.
- `sqlite` : writer thread, `prepare_cached`, batch 10 s, WAL, downsampling.
- `cgroup` : `cpu.stat`, `memory.current/max/high/events/peak`, `io.stat`, `pids.current`, PSI.
- `rustix::fs::statvfs` au lieu de `libc` unsafe.
- `cap-std` pour le sandbox fichiers.
- `secrecy` pour RCON/MSMP/JWT/S3/webhooks.
- `ts-rs` pour générer les types TypeScript depuis les DTOs.

### 9.3 Build

- `rustls` + `musl` + `jemalloc` (le malloc musl est lent ; benchmark public : jusqu'à 7× plus lent).
- `cargo-chef` ou `sccache` pour Docker.
- `mold`/`wild` pour le link.
- `cargo bloat --release --crates`, `cargo udeps`, `cargo machete`.
- `opt-level = "z"` vs `"s"` vs `3` : mesurer, ne pas supposer.
- `panic = "abort"` : plus petit, mais un panic tue le process ; à peser.
- `target-cpu=x86-64-v2` pour la compatibilité ; `native` seulement en build local.
- `cargo-deny`, `cargo-audit`, `cargo-vet`, `cargo-geiger`, SBOM, Cosign.

### 9.4 Tests

- `cargo-nextest` (2–3× plus rapide).
- `insta` snapshots API/config.
- `proptest` properties/NBT/RCON.
- `cargo-mutants` parseurs.
- `loom` acteurs/concurrence.
- `miri` code unsafe pur.
- `wiremock` Modrinth/CurseForge/Discord.
- `tokio-tungstenite` mock MSMP.
- `UnixListener` mock Podman.
- `azalea` bots pour la charge.
- `k6` pour l'API panel.

---

## 10. Frontend

- Svelte 5 Runes, SvelteKit statique.
- `$state.raw` pour les grands tableaux de métriques ; `$derived.by` ; `setData` uPlot.
- Ne pas recreer uPlot à chaque frame.
- Pause des mises à jour de chart quand l'onglet est caché.
- Lazy-load CodeMirror/uPlot.
- Précompression Brotli/gzip + `ServeDir::precompressed_br()`.
- Cache immutable sur `_app/immutable`.
- Auditer les 45 modulepreload actuels.
- Self-host Inter/JetBrains Mono (pas de Google Fonts).
- Convertir les gros PNG en WebP/AVIF.
- CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- Accessibilité : focus, clavier, contraste, `prefers-reduced-motion`.

---

## 11. Sécurité

### 11.0 Findings bloquants (audit 6 déc. 2026)

| # | Finding | Correctif |
| :-- | :--- | :--- |
| **C-01** | Clés S3/MinIO lisibles par un `viewer` (`GET /api/backups/settings`) | `RequireAdmin`, `SecretString`, `skip_serializing`, credential systemd. |
| **C-02** | Upload mclo.gs **sans expurgation** alors que l'UI/la doc promettent l'inverse | `redact_logs()` avant envoi, tests, ou retirer la fonctionnalité. |
| **C-03** | Socket Podman + bus D-Bus + `systemd/private` = contrôle utilisateur hôte ; `:ro` ne protège pas un socket | Helper à verbes fixes, retirer les mounts, documenter le risque. |
| **H-01** | Webhooks : secrets lisibles + SSRF | Admin-only, HTTPS, refus loopback/privé/link-local, no redirect. |
| **H-03/H-04** | Zip bombs, symlinks/TOCTOU | `MAX_UNCOMPRESSED_BYTES`, `cap-std`/`openat2`, `O_NOFOLLOW`. |

Détail complet : [`recherche-approfondie-2026-12.md`](recherche-approfondie-2026-12.md) §4.

### 11.1 Surface

- Auth Argon2id + JWT HS256 + rate limit.
- Cookies HttpOnly/Secure/SameSite si cookies.
- CSRF pour les mutations.
- CSP stricte.
- Body limit + upload streamé.
- Sandbox fichiers `cap-std`.
- Secrets `secrecy`/`zeroize`.
- RCON/MSMP/Query bind loopback.
- MSMP TLS ou loopback + secret.
- Webhooks allow-list + no redirects.
- MCP scopes + audit + confirmations.
- Supply chain : `cargo-deny`, `audit`, `vet`, `geiger`, SBOM, signature.
- Container : rootless, `no-new-privileges`, `cap-drop=ALL`, `read-only`, `pids-limit`, `memory.max`.

### 11.2 MCP

OWASP MCP Top 10 :

1. Token mismanagement.
2. Privilege escalation.
3. Tool poisoning.
4. Supply chain.
5. Command injection.
6. Prompt injection via context.
7. Auth/authz insuffisants.
8. Audit/telemetry absents.
9. Shadow MCP servers.
10. Context over-sharing.

Le panel doit exposer des outils **scopés**, **audités**, avec **confirmation** pour les actions risquées, et **jamais** de shell arbitraire.

---

## 12. Budget de performance du panel

| Métrique | Cible |
| :--- | :--- |
| RSS idle | < 25 Mo (mesuré) |
| RSS peak (login Argon2, upload, diff) | documenté séparément ; Argon2 = 64 Mo/hash |
| CPU idle | < 1 % |
| API p95 | < 5 ms à 100 VUs |
| WebSocket | 2 s actif, 30 s idle |
| Startup | < 1 s |
| Binaire | < 20 Mo si possible |
| Frontend initial | < 200 Ko gzip |
| LCP LAN | < 100 ms |
| CLS | 0 |
| TSDB | < 100 Mo pour 7 jours à 10 s |

---

## 13. Roadmap

### Phase 0 — Fiabiliser (1–2 semaines)

- Télémétrie cgroup v2 + PSI.
- Séparer host/serveur.
- Autotune réel.
- Batch TSDB.
- Precompression frontend.

**Gate :** aucune métrique placeholder ; idle CPU < 1 % ; 24 h de données cohérentes.

### Phase 1 — Moteur de règles (3–4 semaines)

- Probe + WorkloadProfile.
- Catalogue de règles.
- Presets.
- Doctor.
- Config engine + diff + apply/rollback.

**Gate :** Paper/Purpur supportés ; apply/rollback testés ; aucun changement sans backup.

### Phase 2 — Mesure et expériences (3–4 semaines)

- Baseline/A-B.
- Spark integration.
- Timeline.
- What-if.
- UI Optimize/Experiments.

**Gate :** un changement peut être mesuré et rollbacké ; p95 affiché.

### Phase 3 — Protocoles et Rust MC (3–4 semaines)

- MSMP via `mcsmp-rs`.
- Fallback RCON.
- SLP/Query.
- Pumpkin/PicoLimbo en lab.
- MCP.

**Gate :** events MSMP, pas de flood RCON, MCP read-only + actions confirmées.

### Phase 4 — Scale (continu)

- Multi-serveurs.
- Agent distant.
- Benchmarks publics.
- Tauri desktop.

---

## 14. Ce qu'il faut éviter

- Appliquer 10 changements d'un coup.
- Copier des flags JVM d'une autre version.
- Utiliser `ZGenerational` sur Java 25+.
- Installer Moonrise sur Paper.
- Utiliser FerrumC en production.
- Utiliser Pumpkin comme défaut avant 1.0.
- Utiliser PicoLimbo seul pour un transfert automatique.
- Croire aux plugins anti-lag.
- Mettre `view-distance` et `simulation-distance` à 10 partout.
- Mettre 75 % de la RAM hôte en heap.
- Désactiver le pathfinding sur un serveur technique/redstone.
- Exposer RCON/Query/MSMP.
- Faire confiance à un modpack sans vérifier les hashes.

---

## 15. Sources et outils

### Docs primaires

- [Paper — server.properties](https://docs.papermc.io/paper/reference/server-properties/)
- [Paper — world configuration](https://docs.papermc.io/paper/reference/world-configuration/)
- [Paper — global configuration](https://docs.papermc.io/paper/reference/global-configuration/)
- [Paper — Aikar's flags](https://docs.papermc.io/paper/aikars-flags/)
- [Paper Fill v3 — flags par version](https://fill.papermc.io/v3/projects/paper/versions)
- [Purpur API](https://api.purpurmc.org/v2/purpur)
- [spark — Command Usage](https://spark.lucko.me/docs/Command-Usage)
- [Minecraft Wiki — MSMP](https://minecraft.wiki/w/Minecraft_Server_Management_Protocol)
- [Minecraft Wiki — Region file format](https://minecraft.wiki/w/Region_file_format)
- [Minecraft Wiki — Chunk format](https://minecraft.wiki/w/Chunk_format)
- [Minecraft Wiki — RCON](https://minecraft.wiki/w/RCON)
- [Minecraft Wiki — Query](https://minecraft.wiki/w/Query)
- [Minecraft Wiki — SLP](https://minecraft.wiki/w/Java_Edition_protocol/Server_List_Ping)
- [OpenJDK — JEP 519](https://openjdk.org/jeps/519)
- [OpenJDK — JEP 474](https://openjdk.org/jeps/474)
- [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [PSI](https://docs.kernel.org/accounting/psi.html)

### Rust Minecraft

- [Pumpkin](https://github.com/Pumpkin-MC/Pumpkin) et [benchmarks](https://docs.pumpkinmc.org/about/benchmarks)
- [PatchBukkit](https://github.com/Pumpkin-MC/PatchBukkit)
- [FerrumC](https://github.com/ferrumc-rs/ferrumc)
- [Valence](https://github.com/valence-rs/valence)
- [Azalea](https://github.com/azalea-rs/azalea)
- [PicoLimbo](https://github.com/Quozul/PicoLimbo)
- [MinedMap](https://github.com/neocturne/MinedMap)
- [bluemap-rs](https://github.com/Hexay/bluemap-rs) — **beta, 2 ★** : à surveiller, pas à retenir par défaut.
- [simdnbt](https://github.com/azalea-rs/simdnbt)
- [fastanvil](https://github.com/owengage/fastnbt)
- [mca](https://crates.io/crates/mca)
- [mcsmp-rs](https://github.com/Chiloven945/mcsmp-rs)
- [mc-rpc](https://github.com/VilleOlof/mc-rpc)

### Rust outillage

- [Rust Tool Index](https://tools.corrode.dev/)
- [rmcp](https://github.com/modelcontextprotocol/rust-sdk)
- [docs-rs-mcp](https://github.com/nuskey8/docs-rs-mcp)
- [podman-mcp-server](https://github.com/manusa/podman-mcp-server)
- [mcp-grafana](https://github.com/grafana/mcp-grafana)
- [sentry-mcp](https://mcp.sentry.dev/)
- [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10)
- [NSA MCP Security](https://www.nsa.gov/Portals/75/documents/Cybersecurity/CSI_MCP_SECURITY.pdf)
- [cargo-nextest benchmarks](https://nexte.st/docs/benchmarks/)
- [musl allocator performance](https://nickb.dev/blog/default-musl-allocator-considered-harmful-to-performance/)

---

## 16. Décisions verrouillées (6 décembre 2026)

| Décision | Choix | Conséquence |
| :--- | :--- | :--- |
| Matériel cible | **N100 / 8 Go** | Budget mémoire serré, G1GC, view 7–8 / sim 4–5, lazymc, pas de ZGC. |
| Engine | **Multi-engine dès le départ** | Architecture `EngineAdapter` + capability matrix ; pas 8 implémentations complètes. |
| Automatisation | **Manuel + dry-run** | Chaque changement est prévisualisé, backupé, appliqué, vérifié, rollbackable. |

### 16.1 Ce que « multi-engine » veut dire concrètement

Le MVP doit être **multi-engine par l'architecture**, pas par la promesse marketing.

| Niveau | Engines | Support |
| :--- | :--- | :--- |
| **Certifié** | **Paper, Purpur** | Détection, version, Java, config, apply/rollback, doctor. |
| **Support de lancement** | Fabric, NeoForge | Détection, version, Java, lancement, `server.properties`, doctor mods **read-only** ; pas d'apply de config moddée. |
| **Détection** | Folia, Vanilla, Spigot, Quilt, Forge, Mohist, Arclight | Détection + lecture + avertissements ; pas de promesse d'optimisation. |
| **Lab** | Pumpkin, PicoLimbo | Monitoring, RCON/MSMP, démarrage ; pas de tuning par défaut. |

Paper et Purpur partagent le même adaptateur `PaperFamilyAdapter`. Fabric et NeoForge partagent la détection de mods mais pas les launch scripts. Folia est un cas séparé (threading régional, plugins compatibles). Pumpkin est un cas séparé (pas de JVM, WASM, MSMP).

### 16.2 Ce que N100 / 8 Go impose

- **Budget** : 8 Go - OS/panel/overhead JVM/page cache → heap Paper **5 Go** (5,5 Go max) ; modpack **4,5-5 Go**. 6 Go n'est pas sûr par défaut.
- **GC** : G1GC uniquement ; pas de ZGC.
- **Vue/sim** : 7–8 / 4–5 en survie ; 6–7 / 3–4 en low-ram.
- **Chunks** : `max-auto-save-chunks-per-tick` **8** ; `region-file-compression=lz4`.
- **Anti-xray** : mode 1 uniquement, ou désactivé.
- **Threads** : `worker-threads: 2`, `io-threads: 1` (`-1` = 1 thread I/O, pas auto).
- **Hibernation** : lazymc ou `pause-when-empty` ; PicoLimbo + Velocity seulement si lobby nécessaire.
- **Panel** : RSS < 25 Mo, pas de dépendance lourde, SQLite batché, télémétrie adaptative.
- **CPU** : le single-thread N100 est le facteur limitant ; Folia/Pumpkin ne compensent pas toujours.

**Faits N100 à afficher dans le doctor :**

| Fait | Conséquence |
| :--- | :--- |
| 4 cœurs / 4 threads, 6 W TDP, Gracemont | Pas d'hyperthreading ; le tick principal est le plafond. |
| Single-channel, 38,4 Go/s max, DDR5-4800 | La bande mémoire est un goulot ; DDR4-3200 est plus limitant. |
| 16 Go max officiel | 8 Go est le minimum viable ; 16 Go est le meilleur upgrade pour les modpacks. |
| AVX2 / FMA / BMI2, x86-64-v3 | Build official `v2` ; variante `v3` possible. |
| PassMark ~5 300 multi / ~1 880 single | Paper 19–20 TPS avec 8–10 joueurs ; 4–6 joueurs avec 100–150 mods. |
| PL1/PL2 souvent 6–10 W sur mini-PC | Vérifier le BIOS/refroidissement ; sinon throttling. |
| NVMe recommandé | Les saves/chunk loads sur SATA/HDD se sentent. |

**Hardware honesty :** si l'utilisateur est limité par 8 Go ou par le single-thread, le panel doit le dire et proposer un upgrade (16 Go, NVMe, CPU plus rapide) au lieu de promettre qu'un flag va compenser.

### 16.3 Ce que le dry-run impose

- Chaque règle a un `risk` et un `requires_restart`.
- `apply` exige : preflight, backup, diff, confirmation, health check.
- `rollback` automatique si le health check échoue.
- Audit de chaque changement : acteur, règle, avant/après, raison, evidence.
- Aucune règle `high`/`critical` sans confirmation explicite.

### 16.4 Première tranche technique

1. **Environnement Linux** : le backend compile sur Linux, pas sur Windows (`std::os::unix`, `UnixStream`, `statvfs`). Développer dans WSL/Podman ou une VM Linux.
2. **`chipanel-probe`** : `/proc`, cgroup v2, PSI, CPU, disque ; tests avec fixtures.
3. **Autotune réel** : heap depuis `memory.max`, réserves, presets N100.
4. **`EngineAdapter`** : trait + Paper/Purpur certifiés + Fabric/NeoForge launch/doctor read-only + capability matrix.
5. **Rule catalog** : schéma TOML/JSON + règles Paper/Fabric.
6. **Dry-run/apply/rollback** : config diff, backup, health check.

Critère de sortie : sur un N100/8 Go, le panel propose un preset Paper, montre le diff, applique avec backup, vérifie le serveur, et rollback si le health check échoue.

### 16.5 Corrections vérifiées — écosystème Rust (6 déc. 2026)

| Affirmation initiale | Réalité | Décision |
| :--- | :--- | :--- |
| `simdnbt` pour le NBT | **nightly-only** (`portable_simd`) | Garder `fastnbt` stable. |
| `azalea-protocol` pour le SLP | **nightly-only** + 20 sous-crates | Binaire de bench séparé, jamais dans le panel. |
| `Valence` pour 26.3 | Cible **1.20.1**, push juin 2026 | Ne pas l'utiliser. |
| `FerrumC` | **non maintenu**, 1.21.8 | Ne pas l'utiliser. |
| `mc-rpc` pour MSMP | dépend de `pale`, licence non-standard, non testé | Utiliser `mcsmp-rs` 0.1. |
| `mca` pour tout Anvil | charge le `.mca` entier en RAM | `fastanvil` streaming pour la validation ; `mca` pour LZ4/écriture ciblée. |
| `mca` par défaut | active `rayon` | `default-features = false`. |
| `tokio-tungstenite` | déclaré mais **inutilisé** | Supprimer ou bump vers 0.30. |
| `panic = "abort"` + parseurs | un panic sur une région corrompue tue le panel | Jobs de scan dans un sous-processus `chipanel-scan` ou passer à `unwind`. |
| `bluemap-rs` | beta, 2 ★ | Ne pas retenir ; MinedMap. |
| `Pumpkin` sans RCON | RCON existe en docs mais pas listé README | Détecter les capacités, ne pas supposer. |
| Aikar partout | Paper’s script generator dit « no flags first » | Mesurer GC ; flags Fill v3 pour 26.3, Aikar si GC problems. |
