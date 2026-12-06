# 02 — Internals Minecraft Java 26.3

> **Périmètre :** Paper/Purpur/Folia 26.3, Java 25, mods Fabric/NeoForge, N100/8 Go.
> **Statut :** recherche read-only, aucun benchmark live. Les chiffres N100 sont des heuristiques d'ingénierie.

---

## 0. Verdicts

1. **Paper 26.3 + Java 25 + G1GC + `UseCompactObjectHeaders`** est la référence.
2. Les flags 26.3 sont **différents** de 26.2 : ne pas réintroduire `ParallelRefProcEnabled`, `G1HeapWastePercent=5`, `MaxGCPauseMillis=200`.
3. **Paper contient Moonrise** (PR #14367) ; ne pas installer le mod Moonrise sur Paper.
4. **ModernFix n'a pas de build 26.3** ; C2ME/ScalableLux/VMP sont alpha.
5. **Folia n'est pas adapté au N100** : FAQ 16+ cœurs.
6. **N100/8 Go : 5 Go heap**, view 7, sim 4, worker 2, io 1, save 8.
7. **spark donne p50/p95, pas p99** ; p99 via JMX/agent.
8. Plusieurs chiffres du blueprint étaient faux : `io-threads`, `merge-radius`, `sync-chunk-writes`, `accepts-transfers`.

---

## 1. Tick loop et threading

- Paper : tick principal **mono-thread**, 50 ms/tick.
- Paper peut rattraper `misc.catchup-ticks` ticks (défaut 5) après un spike.
- Le chunk system (Moonrise) parallélise chargement/génération/I/O/save ; **pas le tick des entités/blocs**.
- Moonrise optimise collisions, physique, tracking, chunks, random ticks, block/entity retrieval.
- Folia : régions indépendantes, chacune avec son tick loop ; **global region** pour temps/météo/console/gamerules.
- Folia exige `folia-supported: true` et des schedulers régionaux ; beaucoup de commandes désactivées.
- **Folia N100 : preview, pas défaut.**

---

## 2. Flags Paper 26.3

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

- 26.2 avait `ParallelRefProcEnabled`, `G1HeapWastePercent=5`, `MaxGCPauseMillis=200` ; **26.3 ne les liste pas**.
- Compact Headers : 96→64 bits ; JEP 519 : 22 % heap / 8 % CPU sur SPECjbb2015, **pas Minecraft**.
- ZGC : générationnel par défaut depuis Java 23 ; `ZGenerational` obsolète depuis Java 24.
- `MaxGCPauseMillis` : objectif G1, ignoré par ZGC.
- `AlwaysPreTouch` : commit tout le heap ; optionnel avec lazymc.
- Sur N100 4 cœurs : envisager `ParallelGCThreads=2/3`, `ConcGCThreads=1`, `CICompilerCount=2` ; mesurer.

---

## 3. Budget N100 / 8 Go

| Poste | Fourchette |
| :--- | ---: |
| OS + systemd + runtime | 800–1 200 Mo |
| Panel Rust + SQLite + cache | 30–80 Mo |
| Overhead JVM non-heap | 700–1 100 Mo |
| Page cache / I/O | 300–800 Mo |
| Headroom | 300–500 Mo |
| **Heap recommandé** | **4 800–5 300 Mo** |

**Décision : 5 Go heap**, `memory.max=7G`, `memory.high=6,5G`. 5,5 Go = plafond ; **6 Go n'est pas sûr**.

`< 25 Mo` pour le panel est un objectif **idle**. Argon2id = 64 Mo par hash ; le pic login dépasse 25 Mo.

---

## 4. Preset N100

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

---

## 5. Catalogue de configuration

### 5.1 `server.properties` (extrait)

| Clé | Défaut | N100 | Impact | Risque |
| :--- | ---: | ---: | :--- | :--- |
| `view-distance` | 10 | 7 | RAM/réseau | Pop-in |
| `simulation-distance` | 10 | 4 | CPU/IA/farms | Farms lointaines |
| `network-compression-threshold` | 256 | 256 | CPU/réseau | Bande passante |
| `sync-chunk-writes` | true | **true** (ignoré Paper) | Aucun | Croire à un gain |
| `region-file-compression` | deflate | lz4 | Save/load | Disque |
| `pause-when-empty-seconds` | -1 | -1 si lazymc | CPU idle | RAM conservée |
| `entity-broadcast-range-percentage` | 100 | 90 | Réseau | Entités moins visibles |
| `enable-query` | false | false | Stats | Amplification UDP |
| `enable-rcon` | false | true loopback | Commandes | Non chiffré |
| `management-server-enabled` | false | false/true | MSMP | TLS/Origin |
| `white-list` | **true** | true + owner | Accès | Serveur neuf fermé |
| `max-players` | 20 | 10 | Charge | MSPT |
| `accepts-transfers` | false | false | Transferts | Ouvre les transferts |

### 5.2 `paper-global.yml`

| Clé | Défaut | N100 | Note |
| :--- | ---: | ---: | :--- |
| `chunk-system.worker-threads` | -1 | 2 | Auto = moitié des cœurs physiques |
| `chunk-system.io-threads` | -1 | 1 | **-1 = 1 thread**, pas auto |
| `player-max-chunk-load-rate` | 100 | 75 | Chunks/s/joueur |
| `player-max-chunk-send-rate` | 75 | 50 | Envoi |
| `player-max-chunk-generate-rate` | -1 | 20 | Génération |
| `misc.catchup-ticks` | 5 | 2 | Rattrapage |
| `misc.max-joins-per-tick` | 5 | 3 | Joins lissés |
| `misc.region-file-cache-size` | 256 | 256 | Cache |

### 5.3 `paper-world-defaults.yml`

| Clé | Défaut | N100 | Risque |
| :--- | ---: | ---: | :--- |
| `max-auto-save-chunks-per-tick` | 24 | 8 | Saves plus longues |
| `prevent-moving-into-unloaded-chunks` | false | true | Rubber-banding |
| `entity-per-chunk-save-limit` | -1 | -1 privé / 32 public | Suppression d'entités |
| `spawn-limits.monster` | -1 (bukkit 70) | 50 | Farms |
| `spawn-limits.creature` | -1 (bukkit 10) | 8 | Élevage |
| `update-pathfinding-on-block-update` | true | **true** | Mobs bloqués si false |
| `redstone-implementation` | VANILLA | **VANILLA** | Change la mécanique |
| `hopper.disable-move-event` | false | false | Casse les protections |
| `hopper.ignore-occluding-blocks` | false | false | Comportement |
| `optimize-explosions` | false | true | Faible |
| `anti-xray.enabled` | false | false privé / true public | CPU |
| `disable-world-ticking-when-empty` | false | false | Non supporté |

### 5.4 `bukkit.yml` / `spigot.yml`

| Clé | Défaut | N100 |
| :--- | ---: | ---: |
| `spawn-limits.monsters` | 70 | 50 |
| `spawn-limits.animals` | 10 | 8 |
| `ticks-per.monster-spawns` | 1 | 1 |
| `ticks-per.autosave` | 6000 | 6000 |
| `merge-radius.item` | **0.5** | 0.5 (2–4 si items lag) |
| `merge-radius.exp` | **-1** | -1 (2–6 si orbes lag) |
| `item-despawn-rate` | 6000 | 6000 |
| `arrow-despawn-rate` | 1200 | 1200 |
| `entity-activation-range.animals` | 32 | 32 (24 si lag) |
| `entity-activation-range.monsters` | 32 | 32 (28 si lag) |
| `max-tnt-per-tick` | 100 | 100 (50 si TNT lag) |

### 5.5 `purpur.yml`

| Clé | Recommandation | Risque |
| :--- | :--- | :--- |
| `use-alternate-keepalive` | false par défaut ; true si connexions instables | Plus de paquets |
| `tps-catchup` | false si on veut éviter les bursts | TPS moyen plus bas |
| `villager.lobotomize.enabled` | true seulement si villagers lag | IA des villageois |
| `villager.lobotomize.wait-until-trade-locked` | true si hall de trade | — |

**Purpur n'est pas automatiquement plus rapide que Paper.** Un bench 26.2 le mesure 8,7 % plus lent en p50. L'utiliser pour ses fonctionnalités, pas pour un gain supposé.

---

## 6. Mods 26.3

| Mod | 26.3 | Verdict |
| :--- | :--- | :--- |
| Moonrise | 1.2.2 | Recommandé Fabric/NeoForge ; **inclus dans Paper**. |
| Lithium | 0.26.5 | Recommandé. |
| FerriteCore | 9.0.0 | Recommandé. |
| Krypton | 0.3.2 | Optionnel réseau. |
| C2ME | 0.4.2-alpha | **Non certifié** ; incompatible Moonrise. |
| ScalableLux | 0.3.0-alpha | **Non certifié** ; incompatible Moonrise. |
| VMP | 0.2.0-beta | **Non certifié**. |
| ModernFix | max 26.1.2 | **Ne pas installer sur 26.3**. |

Paper ne charge pas les mods Fabric/NeoForge ; Fabric/NeoForge ne chargent pas les plugins Bukkit.

---

## 7. Entités, IA, redstone, hoppers, farms

| Système | Coût | Leviers | Ce qui casse |
| :--- | :--- | :--- | :--- |
| Entités/IA | goals, sensors, mouvement, collisions | spawn limits, activation range, goal throttle | Farms, densité |
| Pathfinding | A* sur block poses | `update-pathfinding-on-block-update=false`, `stuck-poi-retry-delay` | Mobs bloqués, iron farms |
| Villageois | POI sensors, pathfinding, trades | lobotomize, acquire-poi, bed sensor | Trades, reproduction |
| Redstone | shape/neighbor updates | `ALTERNATE_CURRENT`, `max-chained-neighbor-updates` | Contraptions |
| Hoppers | check/tick, transfer, events | hopper-transfer/check, disable-move-event | Protections, débit |
| Farms | entités + hoppers + random ticks | sim distance, activation range, merge radius | Rendements |
| Chunk gen | bruit, biomes, surface, structures | Moonrise/C2ME, workers, pregen | Seed/structures |
| Save | NBT, compression, I/O | save chunks/tick, lz4 | Spikes |

**Règle :** `update-pathfinding-on-block-update=false` et `hopper.disable-move-event=true` sont **high risk**, pas low. Ne jamais les mettre dans un preset novice.

---

## 8. Hibernation

| Mode | RAM | Réveil | Limite |
| :--- | :--- | :--- | :--- |
| `lazymc` | Très élevée | 20–60 s | Geyser/Bedrock non supporté ; ~3–5 Mo. |
| `pause-when-empty-seconds` | Faible | Instantané | JVM/plugins vivants. |
| `disable-world-ticking-when-empty` | Faible | Instantané | Non supporté, par monde. |
| `mc-router` | Élevée | ~60 s | Multi-serveurs ; timeout client ~30 s. |
| PicoLimbo + Velocity | Élevée | Démarrage backend | Transfert via Velocity/Bungee ; Gate non documenté. |
| `idle-less` | Maximale | Boot | **Repo 404 ; proxy HTTP + WoL, pas Minecraft**. |

**Arbre :**

1. Java-only, RAM prioritaire, réveil 20–60 s → `lazymc`.
2. Réveil instantané, plugins compatibles → `pause-when-empty`.
3. Multi-serveurs → `mc-router`.
4. Lobby/AFK → PicoLimbo + Velocity.
5. Bedrock/Geyser : `lazymc` seul ne voit pas l'UDP ; utiliser pause ou Geyser standalone.

---

## 9. Benchmark

- `spark tps` : p50/p95, **pas p99**.
- p99 via JMX `tickTimes` ou agent in-process.
- `spark profiler start --only-ticks-over 60 --timeout 300`.
- `--save-to-file` pour éviter l'upload public.
- Charge contrôlée : monde pré-généré, seed fixe, mêmes bots, warmup 5 min, 3–5 runs.
- Bots 26.3 : Azalea pas publié ; utiliser ViaProxy, commit git ou serveur 26.1.
- `mc-bench` : fake players in-process, utile pour le tick, pas le réseau.
- Ne pas mesurer sur le même CPU que le serveur ; `taskset`, machine séparée.

**Seuils N100 indicatifs :** p50 < 20 ms, p95 < 35 ms, p99 < 50 ms, TPS ≥ 19,5, RSS < `memory.max` − 300 Mo, PSI full proche de 0.

---

## 10. Corrections de faits

| Affirmation | Réalité |
| :--- | :--- |
| `io-threads: -1` = auto | **1 thread** |
| `merge-radius.item` défaut 2,5 | **0,5** ; exp **-1** |
| Paper force `sync-chunk-writes=false` | Paper **ignore** la clé |
| `accept-transfers` | Le fichier 26.3 utilise **`accepts-transfers`** |
| `white-list` défaut false | **true** en 26.3 |
| spark donne p99 | **p50/p95 seulement** |
| Purpur plus rapide | Un bench le mesure **plus lent** |
| `lazymc` 3 Ko | **~3–5 Mo** |
| Folia sur N100 | **16+ cœurs recommandés** |

---

## 11. Sources

- [Paper Fill v3](https://fill.papermc.io/v3/projects/paper/versions) · [server.properties](https://docs.papermc.io/paper/reference/server-properties/) · [world config](https://docs.papermc.io/paper/reference/world-configuration/) · [global config](https://docs.papermc.io/paper/reference/global-configuration/) · [Aikar](https://docs.papermc.io/paper/aikars-flags/) · [Folia FAQ](https://docs.papermc.io/folia/faq/)
- [JEP 519](https://openjdk.org/jeps/519) · [JEP 474](https://openjdk.org/jeps/474) · [JEP 490](https://openjdk.org/jeps/490)
- [Moonrise](https://github.com/Tuinity/Moonrise) · [C2ME](https://github.com/RelativityMC/C2ME-fabric) · [Lithium](https://github.com/CaffeineMC/lithium) · [Purpur config](https://purpurmc.org/docs/purpur/configuration)
- [spark](https://spark.lucko.me/docs) · [mc-bench](https://github.com/NONPLAYT/mc-bench) · [lazymc](https://github.com/timvisee/lazymc) · [mc-router](https://github.com/itzg/mc-router) · [PicoLimbo](https://github.com/Quozul/PicoLimbo)
