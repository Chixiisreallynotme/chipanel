# Recherche approfondie — Optimisation de ChiPanel et du serveur Minecraft

> **Date :** 6 décembre 2026
>
> **Statut :** recherche terminée, aucune modification de code applicatif
>
> **Périmètre :** panel Rust/Axum + Svelte 5, serveur Minecraft Java, outillage Rust, MCP, sécurité
>
> **Méthode :** GitHub (repos, issues, docs), Reddit, X, docs primaires (Paper, Mojang, OpenJDK, cgroup v2), crates.io, benchmarks publics, audit statique du code présent dans le dépôt.
>
> **Limites :** aucun benchmark live du serveur Minecraft n'a été exécuté ; certaines sources sont des benchmarks éditeurs ou des articles SEO ; X est majoritairement du marketing d'hébergeurs. Les points marqués « à vérifier » ne sont pas des faits établis.

---

## 0. Résumé exécutif

1. **MSMP est le levier architectural n°1.** Depuis Minecraft 1.21.9, Mojang expose un JSON-RPC 2.0 sur WebSocket pour gérer joueurs, allowlist, bans, ops, réglages et gamerules, avec des notifications temps réel. ChiPanel peut remplacer une grande partie du polling RCON et des formulaires « écrire puis redémarrer ».
2. **La télémétrie actuelle mélange deux objets.** Le sampler de `backend/src/minecraft/metrics.rs` lit l'hôte (`/proc/meminfo`, `statvfs`) et l'écrit sous `server_id: "default"`, alors que le WebSocket affiche le conteneur via Podman. Les champs I/O et réseau sont des placeholders. L'historique n'est donc pas fiable.
3. **L'autotune actuel devine.** `detect_hardware_profile` renvoie 8 192 Mo / 6 144 Mo en dur, et le heap est calculé sur l'hôte, pas sur la limite cgroup du conteneur. Les flags ne suivent pas la version de Paper.
4. **Paper 26.3 change la donne JVM.** Java 25 minimum, flags recommandés spécifiques, dont `-XX:+UseCompactObjectHeaders` (JEP 519) : 10–20 % de heap en moins et jusqu'à ~10 % de débit en plus selon les benchmarks publics. Les flags Aikar restent valables mais ne sont plus la référence complète pour 26.3.
5. **L'hibernation a plusieurs modes, pas un seul.** `lazymc` arrête le process (RAM libérée, attente au démarrage), `pause-when-empty-seconds` met le tick en pause (RAM conservée, reprise instantanée), `mc-router` route et démarre des conteneurs, `idle-less` réveille l'hôte entier, PicoLimbo peut servir de lobby Rust.
6. **Le frontend a des gains immédiats mesurables.** Build actuel : 169 fichiers, 1,67 Mo, **45 modulepreload** dans `index.html`, plus gros chunk JS 292,2 Ko (96,8 Ko gzip), **zéro fichier `.br/.gz/.zst`**. La précompression et l'audit du graphe de layout sont des quick wins.
7. **Le build Rust peut être plus petit et plus sûr.** `reqwest 0.12` avec ses features par défaut utilise `native-tls`/OpenSSL ; le Containerfile installe `libssl3`. Passer à rustls + musl + runtime minimal supprime OpenSSL et réduit la surface CVE.
8. **Les concurrents compilés vont 10 à 100 fois plus vite que les panels PHP.** Benchmarks GameAP indépendants : 1 126 req/s pour GameAP 4, 696 pour PufferPanel, 93 pour Pterodactyl, 76 pour Pelican. ChiPanel doit publier ses propres benchmarks reproductibles pour prouver ses affirmations.
9. **Le MCP devient un attendu produit.** OPanel, Saki et Crustation exposent déjà des outils de gestion. `rmcp` 3.x (SDK Rust officiel) permet de le faire proprement, mais il faut des permissions scopées, des confirmations et un audit — OWASP MCP Top 10 à l'appui.
10. **La sécurité est un argument de vente.** Le CVE-2025-49132 de Pterodactyl (< 1.11.11, path traversal non authentifié → RCE, CVSS 9.8) rappelle le coût d'une stack PHP/DB exposée. ChiPanel doit documenter et benchmarker son modèle rootless/no-PHP/no-DB.

---

## 1. Journal de recherche

### 1.1 Requêtes GitHub

| Requête / source | Résultat principal | Conclusion |
| :--- | :--- | :--- |
| `minecraft server panel stars:>50` | MCSManager 5 029★, PufferPanel 1 773★, Calagopus 949★, OPanel 317★, Minepanel 297★, Saki 185★ | Le segment « panel » est actif ; les projets compilés et les panels intégrés au serveur montent. |
| `minecraft server optimization stars:>100` | YouHaveTrouble 2 896★, DivineMC 283★, DimensionalThreading 253★, etil-minecraft-flags 219★ (archivé) | Le guide de référence reste YouHaveTrouble ; les forks « plus rapides » sont marginaux ou risqués. |
| `lazymc minecraft` | lazymc 889★, lazymc-docker-proxy 93★, DockerCraft 19★ (archivé) | L'écosystème hibernation existe mais reste fragile (Geyser, Forge, mémoire). |
| `topic:minecraft-server language:Rust stars:>100` | Pumpkin 13 207★, Feather 2 696★, FerrumC 2 483★, lazymc 889★, PackSquash 871★, PicoLimbo 580★, Shulker 413★, mcman 334★ | L'écosystème serveur Minecraft en Rust est réel, mais maturité hétérogène. |
| `repo:timvisee/lazymc` (issues) | #67 mémoire 3 Ko vs ~3 Mo mesurés ; #1 Geyser/Bedrock non supporté ; #103 boucle sleep/online | La doc surestime l'économie mémoire et sous-estime les cas Bedrock. |
| `repo:PaperMC/Paper` (issues) | #13752 crash MSMP sur 26.1.1, corrigé ; #13862 crash spark background profiler avec Java 26 | MSMP est jeune : prévoir un fallback et tester la version exacte. |
| `repo:opanel-mc/opanel` (issues) | #634–637 : coût CPU/mémoire du rendu de carte en temps réel | Une live map intégrée peut coûter cher ; préférer BlueMap/Squaremap. |

### 1.2 Reddit

| Fil | Signal | Citation / détail |
| :--- | :--- | :--- |
| r/selfhosted — « Any new alternatives to Pterodactyl… » | Le modpack est le point de douleur n°1 | « It's a hassle getting modpacks to work for my friends. » |
| r/selfhosted — « MC Server panel recommendations… » | La console live est le critère n°1 | « Live console/log streaming is the single feature people actually judge these panels on… websockets plus not blowing up when someone tails a huge log file. » |
| r/admincraft — « What's your go-to gameserver panel? » | Pelican, Crafty, MCSManager reviennent ; UX critiquée | « MCSM is indeed very functional but the UX could do with an overhaul. » |
| r/admincraft — « lazymc… » | lazymc libère toute la RAM, au prix de l'attente | « Using this has a bonus that all memory is released when going idle. » |
| r/admincraft — « What happens when a server pauses? » | `pause-when-empty-seconds` existe depuis 1.20.5+ | « Everything stays loaded in RAM, but the server tick cycle stops until somebody joins. » |
| r/admincraft — « What's the purpose of pause-when-empty-seconds? » | Bénéfice CPU/RAM contesté | « I saw no benefits CPU or RAM wise when using or not using this feature. » |
| r/admincraft — « Help diagnosing MSPT spikes » | `region-file-compression=lz4` corrige certains spikes de save | « It's happening when it saves… try changing region-file-compression from deflate to lz4. » |
| r/admincraft — « My Fabric server's TPS/MSPT is bad » | Plus de joueurs = plus de chunks = plus de coût ; RAM n'est pas le seul levier | « The moment someone joins, everything starts to lag. » |

### 1.3 X (Twitter)

| Post | Signal | Fiabilité |
| :--- | :--- | :--- |
| [@PaperPowered — inclusion de spark](https://x.com/PaperPowered/status/1814750787127681533) | spark est intégré à Paper depuis 1.21 | Élevée (compte officiel). |
| [@0xdf_ — Pterodactyl HTB](https://x.com/0xdf_/status/2055749240706552151) | Path traversal non authentifié → RCE sur Pterodactyl | Élevée (write-up détaillé). |
| [@CveFindCom — CVE-2025-49132](https://x.com/CveFindCom/status/1936109261945201074) | RCE critique, corriger en 1.11.11 | Moyenne (feed CVE), corroboré par l'avis éditeur. |
| [@pumpkinmcdev](https://x.com/pumpkinmcdev) | Startup ~10 s, PatchBukkit pour plugins Paper | Moyenne (compte projet, claims vendor). |
| [@theo — Pumpkin 20× CPU / 100× RAM](https://x.com/theo/status/1846345869874090129) | Claim viral sur les gains Rust | Faible (non indépendant, chiffres non contextualisés). |
| [@_kant01 — Axum vs Go](https://x.com/_kant01/status/1889379282272788794) | Go meilleur p90, Rust meilleur débit selon la charge | Faible (benchmark isolé, pas de méthodologie). |

**Conclusion X :** peu de contenu technique original ; les signaux utiles sont les comptes officiels Paper/Pumpkin, les CVE, et la prudence sur les benchmarks viraux.

### 1.4 Docs primaires consultées

| Source | Ce qui a été vérifié |
| :--- | :--- |
| [Minecraft Wiki — MSMP](https://minecraft.wiki/w/Minecraft_Server_Management_Protocol) | Méthodes, notifications, auth, TLS, Origin, versions 1.21.9 → 26.3. |
| [Paper — server.properties](https://docs.papermc.io/paper/reference/server-properties/) | `management-server-*`, `pause-when-empty-seconds`, `region-file-compression`, `sync-chunk-writes`, `view/simulation-distance`. |
| [Paper — Aikar's flags](https://docs.papermc.io/paper/aikars-flags/) | Flags G1GC recommandés, `Xms=Xmx`, marge de 1–1,5 Go, GC logging. |
| [Paper — profiling](https://docs.papermc.io/paper/basic-troubleshooting/) | `spark profiler start --only-ticks-over 100 --timeout 300`. |
| [spark — Command Usage](https://spark.lucko.me/docs/Command-Usage) | `--only-ticks-over`, `--save-to-file`, `sparkb/sparkv/sparkc`, `tickmonitor`, `gcmonitor`. |
| [Paper Fill v3 API](https://fill.papermc.io/v3/projects/paper/versions) | Java minimum et flags recommandés par version (26.3 : Java 25 + CompactObjectHeaders). |
| [Purpur API](https://api.purpurmc.org/v2/purpur) | Version courante 26.3. |
| [OpenJDK JEP 519](https://openjdk.org/jeps/519) | Compact Object Headers : produit dans Java 25, 10–20 % de heap en moins. |
| [OpenJDK JEP 474](https://openjdk.org/jeps/474) | ZGC générationnel par défaut depuis Java 23 ; `ZGenerational` déprécié. |
| [cgroup v2 — kernel.org](https://www.kernel.org/doc/Documentation/cgroup-v2.txt) | `memory.high` vs `memory.max`, `cpu.weight`, `io.stat`. |
| [tower-http — ServeDir](https://docs.rs/tower-http) | `precompressed_br()`, `precompressed_gzip()`, `precompressed_zstd()`. |
| [SvelteKit — performance](https://svelte.dev/docs/kit/performance) | `bundleStrategy` (`split` par défaut), optimisation des assets. |
| [rmcp — SDK Rust officiel](https://github.com/modelcontextprotocol/rust-sdk) | MCP 2026-07-28, tools/resources/prompts, transports. |

### 1.5 crates.io / API

| Composant | Version stable au 6 déc. 2026 | Version du projet | Écart |
| :--- | :--- | :--- | :--- |
| `axum` | 0.8.9 | 0.7 | Majeure (syntaxe `/{id}`) |
| `tokio` | 1.54.1 | 1.38 | Mineure |
| `tower-http` | 0.7.1 | 0.5 | Majeure |
| `rusqlite` | 0.43.0 | 0.31 | Majeure |
| `zbus` | 6.6.0 | 5 | Majeure |
| `fastnbt` | 2.6.3 | 2.5 | Mineure |
| `reqwest` | 0.13.x (rustls par défaut) | 0.12 (native-tls) | Majeure + TLS |
| `rmcp` | 3.12.1 | absent | À ajouter si MCP |
| `mc-rpc` | 0.2.0+3.1.0 | absent | MSMP, immature |
| `mcsmp-rs` | 0.1.0 | absent | MSMP, très immature |
| `simdnbt` | 0.10.0 | absent | NBT zéro-copy |
| `fastanvil` | 0.32.0 | absent | Lecture Anvil |
| `azalea-protocol` | 0.16.0+mc26.1 | absent | SLP/packets |

---

## 2. Paysage concurrentiel

### 2.1 Panels

| Panel | Stack | Étoiles | Forces | Faiblesses / risques |
| :--- | :--- | ---: | :--- | :--- |
| **ChiPanel** | Rust/Axum + Svelte 5 + Podman/Quadlet | 0 (projet jeune) | Binaire unique, pas de DB externe, rootless, < 25 Mo visés, lazymc, NBT, modpacks, spark, autotune, Prometheus | Mono-serveur, pas de multi-node, pas de MCP, pas de passkeys, télémétrie à corriger |
| **Calagopus** | Rust/Axum + React/Mantine + SQL + Wings | 949 | Réimplémentation Pterodactyl, eggs, extensions, migration, benchmarks publiés | Stack plus lourde, dépend d'une DB, écosystème jeune |
| **Pelican** | PHP/Laravel + Filament + Wings | 2 465 | Plugins/themes, passkeys, OAuth, 2FA, 32 langues, backups S3, health page, multi-node | Beta, PHP/MySQL/Redis/Wings, lourd (474 Mo peak selon Calagopus), latence élevée |
| **Pterodactyl** | PHP/Laravel + Wings | 9 576 | Écosystème, eggs, multi-node, RBAC, billing | Lourd, CVE-2025-49132, complexité d'install |
| **Crafty Controller** | Python | ~ | Minecraft-only, mondes, plugins, backups, schedules | Pas de limites CPU/storage par serveur selon Reddit, ~250 Mo idle (mesure tierce), moins adapté multi-jeux |
| **PufferPanel** | Go | 1 773 | Binaire unique, simple, templates, SQLite | RBAC basique, moins de features, pas de multi-node avancé |
| **MCSManager** | Node/TypeScript | 5 029 | Distribué, multi-utilisateur, multi-jeux | UX critiquée, stack Node |
| **OPanel** | Plugin Java + frontend | 317 | Embarqué Paper/Folia/Fabric/Forge/NeoForge/Pumpkin, live map, inventaire/NBT, MCP, extensions | Lié au serveur, GPL, coût CPU de la carte |
| **Saki Panel** | TypeScript/Fastify + React | — | Agent IA, 4 niveaux de risque, skills, MCP, 41 permissions, auto-restart, terminal web | Jeune, dépend d'un LLM, surface d'attaque supplémentaire |

### 2.2 Benchmarks panels

**Calagopus (vendor, 8 vCPU, 9900X) :**

| Panel | Débit | Latence moyenne | Mémoire peak |
| :--- | ---: | ---: | ---: |
| Calagopus | 266 912 req/s | 1,4 ms | 59 MiB |
| PufferPanel | 208 122 req/s | 1,8 ms | 54 MiB |
| Pterodactyl | 1 196 req/s | 316 ms | 127 MiB |
| Pelican | 494 req/s | 747 ms | 474 MiB |

**GameAP (benchmark indépendant, auteur GameAP — conflit déclaré, scripts publiés) :**

| Panel | Débit max | Latence à charge typique |
| :--- | ---: | :--- |
| GameAP 4 | 1 126 req/s | quelques ms |
| PufferPanel | 696 req/s | quelques ms |
| GameAP 3 | 394 req/s | ~9 ms |
| Pterodactyl | 93 req/s | dizaines de ms |
| Pelican | 76 req/s | dizaines de ms |

**Lecture :** les panels compilés (Rust/Go) sont dans une autre classe que les stacks PHP. ChiPanel est dans cette classe mais **ne l'a pas encore prouvé**. Un benchmark reproductible (k6 + scripts + matériel) serait plus crédible que le chiffre « < 25 Mo ».

### 2.3 Matrice de fonctionnalités

| Fonction | ChiPanel | Pterodactyl/Pelican | Calagopus | OPanel | Saki |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Modpacks 1-click | Partiel | Via eggs/plugins | Eggs | Non | Non |
| Console live robuste | Oui | Oui | Oui | Oui | Oui |
| Live map | Non | Via plugin | Non | Oui | Non |
| Inventaire/NBT | Oui | Non | Non | Oui | Non |
| MCP | Non | Non | Non | Oui | Oui |
| Passkeys/2FA | Non | Oui (Pelican) | Oui | Non | Non |
| Multi-node | Non | Oui | Oui | Non | Oui |
| Backups S3 | Oui | Oui | Oui | Partiel | Non |
| Crash self-healing | Partiel | Partiel | Non | Non | Oui |
| Timeline d'incident | Non | Non | Non | Non | Partiel |
| Rootless sans DB | Oui | Non | Non | Oui (plugin) | Non |

---

## 3. MSMP — le levier architectural

### 3.1 Ce que c'est

Le **Minecraft Server Management Protocol** est une API de gestion officielle, disponible depuis **1.21.9**, qui parle **JSON-RPC 2.0 sur WebSocket**. Elle est désactivée par défaut.

Propriétés `server.properties` :

| Propriété | Défaut | Rôle |
| :--- | :--- | :--- |
| `management-server-enabled` | `false` | Active l'API. |
| `management-server-host` | `localhost` | Bind de l'API. |
| `management-server-port` | `0` | Port (0 = aléatoire). |
| `management-server-secret` | généré | Secret de 40 caractères alphanumériques. |
| `management-server-tls-enabled` | `true` | TLS avec keystore PKCS12. |
| `management-server-allowed-origins` | vide | Origines autorisées ; vide = aucun client. |

Authentification : header `Authorization: Bearer <secret>` ou sous-protocole WebSocket `minecraft-v1,<secret>`.

### 3.2 Méthodes utiles

| Groupe | Méthodes | Usage ChiPanel |
| :--- | :--- | :--- |
| `minecraft:players` | `/`, `/kick` | Liste et kick sans parser `list`. |
| `minecraft:allowlist` | `/`, `/add`, `/remove`, `/set`, `/clear` | Whitelist instantanée. |
| `minecraft:operators` | `/`, `/add`, `/remove`, `/set`, `/clear` | Ops sans éditer `ops.json`. |
| `minecraft:bans` / `ip_bans` | `/`, `/add`, `/remove`, `/set`, `/clear` | Bans sans redémarrage. |
| `minecraft:server` | `/status`, `/save`, `/stop`, `/system_message` | Statut, sauvegarde, arrêt propre, message. |
| `minecraft:serversettings` | `view_distance`, `simulation_distance`, `motd`, `max_players`, `pause_when_empty_seconds`, `autosave`, `difficulty`, `use_allowlist`, etc. | Réglages à chaud. |
| `minecraft:gamerules` | `/`, `/update` | Gamerules typées. |

### 3.3 Notifications utiles

| Notification | Usage |
| :--- | :--- |
| `minecraft:notification/server/started` | Fin de démarrage. |
| `.../server/stopping` | Arrêt en cours. |
| `.../server/saving` / `saved` | Sauvegarde en cours/finie. |
| `.../server/status` | Heartbeat d'état (players, version). |
| `.../players/joined` / `left` | Présence temps réel. |
| `.../operators/added` / `removed` | Audit ops. |
| `.../allowlist/added` / `removed` | Audit whitelist. |
| `.../bans/added` / `removed` | Audit bans. |
| `.../gamerules/updated` | Audit gamerules. |
| `.../world/upgrade_started` / `progress` / `finished` / `failed` | Suivi d'upgrade de monde. |

### 3.4 Ce que MSMP ne donne pas

- **TPS/MSPT** : le statut ne contient que `started`, `players`, `version`. Il faut garder RCON (`tps`, `spark`) ou JMX (`averageTickTime`, `tickTimes`, exposé par Paper avec `enable-jmx-monitoring=true`).
- **Logs console** : MSMP ne remplace pas le tail de logs. Garder le watcher actuel.
- **Compatibilité** : les vieux serveurs, Forge/NeoForge sans plugin, et les versions < 1.21.9 n'ont pas MSMP.

### 3.5 Intégration Rust recommandée

```
MsmpClient (acteur par serveur)
  ├─ connexion WebSocket + auth (secret / Origin / TLS)
  ├─ requêtes JSON-RPC avec IDs, timeouts, retry
  ├─ abonnement notifications → WsHub
  ├─ cache d'état (players, allowlist, ops, settings)
  └─ fallback RCON si handshake/`rpc.discover` échoue
```

Points d'implémentation :

- `rpc.discover` pour détecter la version et les méthodes supportées.
- Reconnexion avec backoff exponentiel ; ne pas marteler le serveur pendant un boot.
- Un seul client par serveur ; les handlers HTTP lisent le cache, pas le socket.
- Les notifications `saved` / `saving` doivent invalider le cache de backups.
- Les actions d'écriture doivent être idempotentes et auditées.
- Le secret doit être stocké comme un secret (pas dans un JSON lisible par tous), et jamais loggé.

### 3.6 Écosystème Rust

| Crate | Version | État |
| :--- | :--- | :--- |
| `mc-rpc` | 0.2.0+3.1.0 | Jeune, 183 téléchargements. |
| `mcsmp-rs` | 0.1.0 | Très jeune, 12 téléchargements. |
| `minecraft-rpc` | 0.1.0 | Jeune, 46 téléchargements. |

**Opportunité :** un crate `msmp` propre (client + types + reconnexion + events) n'existe pas encore. ChiPanel peut le développer pour lui, puis le publier.

### 3.7 Pièges vérifiés

- Paper #13752 : activer MSMP sur 26.1.1 pouvait crasher au démarrage (`GameRules` par monde appelées trop tôt). **Corrigé** dans un commit Paper. Tester la build exacte.
- `management-server-allowed-origins` vide bloque les clients : pour un client Rust, envoyer un `Origin` autorisé ou utiliser l'auth bearer.
- TLS par défaut : générer un keystore PKCS12 ou désactiver TLS sur loopback.
- Java 25 / Paper 26.3 : vérifier que le keystore et les algorithmes sont supportés.

---

## 4. Serveur Minecraft — optimisations vérifiées

### 4.1 Mesurer avant de changer

- `spark tps` : TPS + MSPT + percentiles.
- `spark health show --memory --network` : CPU, RAM, disque, réseau.
- `spark profiler start --only-ticks-over 60 --timeout 300` : ne capture que les ticks > 60 ms.
- `spark profiler stop --save-to-file` : garde le rapport en local (le rapport uploadé est public).
- `spark tickmonitor --threshold-tick 60` : repère les spikes récurrents.
- `spark gcmonitor` / `spark gc` : corréler les pauses GC avec les spikes.
- `spark ping` : distinguer lag serveur et lag réseau.

**Règle :** un MSPT médian de 18 ms avec un max de 900 ms n'est pas le même problème qu'un MSPT médian de 60 ms. Le premier est un spike (save, GC, chunk gen, plugin), le second est une surcharge permanente.

### 4.2 JVM : flags par version, pas copier-coller

Paper publie les flags recommandés par version via son API Fill v3. Données vérifiées au 6 décembre 2026 :

| Version Paper | Java minimum | Flags notables |
| :--- | ---: | :--- |
| **26.3** (supportée) | **25** | `-XX:+UseCompactObjectHeaders`, `-XX:+AlwaysPreTouch`, `-XX:+DisableExplicitGC`, `-XX:+UseG1GC`, G1 30/40/8M/20/15/90/5/4, `-XX:SurvivorRatio=32`, `-XX:MaxTenuringThreshold=1` |
| 26.2 (non supportée) | 25 | Ajoute `-XX:+ParallelRefProcEnabled`, `-XX:G1HeapWastePercent=5`, `-XX:MaxGCPauseMillis=200` ; pas de CompactObjectHeaders |
| 1.21.11 (non supportée) | 21 | Flags Aikar classiques, sans CompactObjectHeaders |

**Conséquences :**

- Les flags Aikar restent une bonne base G1GC, mais **ne sont pas la liste complète pour 26.3** : `UseCompactObjectHeaders` manque, et certains flags G1 ont changé.
- `-XX:+UseCompactObjectHeaders` (JEP 519, Java 25) réduit le header d'objet de 96 à 64 bits : 10–20 % de heap en moins, jusqu'à ~10 % de débit en plus selon les benchmarks publics. À activer sur 26.3, à tester sur les modpacks.
- **ZGC** : générationnel par défaut depuis Java 23 ; `-XX:+ZGenerational` est déprécié (warning en Java 25, fatal en Java 26+). Ne pas copier les vieilles lignes Java 21.
- `-XX:MaxGCPauseMillis` est un objectif **G1**, pas ZGC. Mettre `MaxGCPauseMillis=5` avec ZGC ne fait rien de utile.
- `-Xms = -Xmx` et heap = **limite conteneur − 1 à 1,5 Go** (Paper docs). Ne pas utiliser 75 % de la RAM hôte.
- `-XX:+AlwaysPreTouch` : démarrage plus lent, moins de page faults ensuite. À garder si la RAM est dédiée.
- GC logging : `-Xlog:gc*:logs/gc.log:time,uptime:filecount=5,filesize=1M` (Paper docs). Coût négligeable, 5 Mo max.
- Heap dump : `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=logs/`.
- AppCDS : piste de startup (souvent > 2× sur des applis Java classiques), mais les plugins/mods chargés dynamiquement limitent le gain. À générer par modpack stable, avec `-Xshare:auto`.

### 4.3 `server.properties` : valeurs de départ

| Réglage | Valeur | Pourquoi | Risque |
| :--- | :--- | :--- | :--- |
| `simulation-distance` | 4–6 | Le plus gros levier CPU (IA, hoppers, crops). | Farms/chunk loaders lointains cessent de tourner. |
| `view-distance` | 7–10 | Le plus gros levier RAM/bande passante. | Exploration plus proche, moins joli. |
| `network-compression-threshold` | 256 (ou `-1` en loopback) | Compromis CPU/bande passante. | `-1` augmente le trafic. |
| `sync-chunk-writes` | `false` (Paper le force déjà) | Évite les micro-freezes d'écriture. | Perte de chunks en cas de crash brutal. |
| `region-file-compression` | `lz4` | Chargement/save de chunks plus rapides. | Fichiers plus gros ; certains spikes persistent selon les cas. |
| `pause-when-empty-seconds` | à tester (ex. 60) | Tick en pause quand vide, reprise instantanée. | RAM conservée ; plugins qui attendent un tick. |
| `entity-per-chunk-save-limit` | 8–16 par projectile | Évite les chunks avec 10 000 flèches. | Peut supprimer des entités utiles si trop bas. |
| `spawn-limits` | monsters 20–50, animals 5 | Moins d'IA. | Farms plus lentes. |
| `merge-radius` | 2–4 | Moins d'items au sol. | Comportement de farm légèrement changé. |
| `max-tick-time` | 60000 (défaut) | Watchdog. | Un lag extrême tue le serveur. |

À propos de `simulation-distance` : les mobs naturels n'apparaissent que dans un rayon de 128 blocs (8 chunks) autour d'un joueur. Monter au-delà de 8 ajoute du ticking mais pas nécessairement plus de spawns naturels. Les farms et chunk loaders peuvent néanmoins nécessiter plus.

### 4.4 Mods/plugins serveur : ce qui est réellement à jour

Données Modrinth vérifiées au 6 décembre 2026 :

| Projet | Téléchargements | Versions récentes | Verdict |
| :--- | ---: | :--- | :--- |
| Lithium | 149 M | 26.3 | Oui, serveur Fabric/NeoForge. |
| FerriteCore | 173 M | 26.3 | Oui, mémoire. |
| Krypton | 46,6 M | 26.3 | Oui, réseau (Fabric). |
| VMP (Very Many Players) | 18,7 M | 26.3 | Oui, hauts joueurs (Fabric). |
| ScalableLux | 17,3 M | 26.3 / 26.4-pre | Oui, lumière. |
| spark | 25 M | 26.3 | Oui, profiler. |
| Chunky | 21 M | 26.3 | Oui, pregen. |
| C2ME | 43,3 M | 26.4 snapshots | Actif, alpha ; ne pas combiner avec Moonrise. |
| ModernFix | 86,5 M | 26.1 / 26.1.2 | **Pas 26.3** au 6 déc. ; vérifier avant d'installer. |
| Moonrise | 3 662 | 1.20.4 (Modrinth) | Incohérent avec les articles 26.3 ; vérifier la source officielle. |

**Règles :**

- Paper : rester sur Paper/Purpur. Les forks « async » payants et les plugins anti-lag sont souvent des placebos ou des sources de bugs.
- Folia : uniquement si **tous** les plugins sont marqués `folia-supported: true` et que les joueurs sont répartis géographiquement. Sinon Paper.
- Fabric : Lithium + FerriteCore + Krypton + VMP + ScalableLux + spark + Chunky. ModernFix seulement si la build existe pour ta version. C2ME ou Moonrise, jamais les deux.
- Ne pas installer un mod de performance client (Sodium, Iris, EntityCulling) sur le serveur : Modrinth les marque non supportés côté serveur.

### 4.5 Hibernation : choisir le mode

| Mode | Mécanisme | RAM libérée | Réveil | Limites |
| :--- | :--- | :---: | :--- | :--- |
| `lazymc` | Proxy TCP, arrête le process Java | Très élevée | Démarrage complet | Geyser/Bedrock non supporté (#1) ; Forge capricieux ; doc 3 Ko vs ~3 Mo mesurés (#67) |
| Paper `pause-when-empty-seconds` | Tick en pause, JVM vivante | Faible | Instantané | RAM conservée ; plugins ; bénéfice CPU/RAM contesté |
| `mc-router` | Routage par hostname, démarre les conteneurs | Élevée | Jusqu'à ~60 s | Multi-serveurs, Docker labels |
| `idle-less` | Wake-on-LAN de l'hôte | Maximale | Boot machine | Très homelab, latence |
| PicoLimbo | Limbo Rust, lobby d'attente | Élevée | Démarrage backend | Processus supplémentaire ; transfert à valider |

**Recommandation produit :** proposer un sélecteur de mode avec trois métriques : RAM économisée, latence de réveil, compatibilité plugins/Geyser. Ne pas vendre « 0 Mo » : le proxy et l'OS consomment toujours quelque chose.

### 4.6 OS, cgroups et stockage

- **cgroup v2** : `memory.max` tue (OOM), `memory.high` throttle. Mettre `memory.high` 10–20 % sous `memory.max` pour éviter les OOM brutaux.
- `cpu.weight` (partage proportionnel) vs `cpu.max` (plafond dur). Pour un serveur de jeu, `cpu.weight` élevé et pas de plafond dur est souvent préférable ; sinon le JVM perd des ticks.
- `io.stat` pour les vrais compteurs disque ; `memory.events` pour `high`, `oom`, `oom_kill`.
- Podman rootless : la délégation cgroup est nécessaire pour lire les compteurs du conteneur. Si ChiPanel tourne dans un conteneur, il faut soit monter `/sys/fs/cgroup` en lecture seule, soit utiliser le stream `stats` de Podman.
- `noatime` sur le volume des mondes ; NVMe scheduler `none` ou `mq-deadline` ; éviter NFS/SMB pour les régions.
- Governor CPU `performance` ; THP `madvise` + `AlwaysPreTouch` (tester) ; `zram` pour les JVM idle, pas de swap pour un JVM actif.
- `LimitNOFILE` suffisant ; `TasksMax` ; `MemoryMax`/`MemoryHigh` dans le Quadlet.

### 4.7 Backups

- `save-off` → `save-all flush` → snapshot/zip → `save-on`. Sans cela, le backup peut être incohérent.
- zstd + déduplication (restic ou content-defined chunking) pour les gros mondes.
- Vérifier la restauration automatiquement (ouvrir `level.dat`, valider les régions avec `fastanvil`).
- Backup avant chaque update de modpack/plugin, avec rollback en un clic.
- Chiffrer les backups offsite (age/minisign ou équivalent).

### 4.8 Ce qu'il ne faut pas faire

- Copier des flags JVM d'un guide 2024 sur un serveur 26.3.
- Mettre `-XX:+ZGenerational` sur Java 25/26 sans vérifier (déprécié/fatal).
- Mettre `MaxGCPauseMillis=5` avec ZGC.
- Allouer 75 % de la RAM hôte au heap.
- Utiliser FerrumC en production (README : **non maintenu**).
- Utiliser Pumpkin comme défaut (pas 1.0, mondes peuvent casser entre versions).
- Croire qu'un plugin anti-lag ou un fork « async » remplace le profilage.
- Installer ModernFix sur 26.3 sans vérifier la build.
- Confondre `lazymc` 3 Ko et 3 Mo.

---

## 5. Audit statique du panel

### 5.1 Télémétrie : incohérence hôte/conteneur

**Constats dans le code :**

- `start_telemetry_sampler` (`backend/src/minecraft/metrics.rs`) : intervalle de **2 s**.
- `read_ram_stats` lit `/proc/meminfo` (hôte) ; `read_disk_stats` fait `statvfs` sur `minecraft_data_dir` (hôte).
- `MetricSample` est poussé avec `server_id: "default"` dans la TSDB.
- Le WebSocket (`backend/src/websocket/hub.rs`) lit le conteneur via `podman_client.inspect_container` + `get_container_metrics`.
- `disk_write_bytes` reçoit `disk_used_mb * 1024 * 1024` ; `disk_read_bytes`, `net_rx_bytes`, `net_tx_bytes` restent à `0`.
- `TsdbEngine::insert_sample` fait un `INSERT` unitaire à chaque tick, sans transaction batchée.
- `MetricsStore` garde 3 600 échantillons = **2 h** à 2 s.
- `get_metrics_history` n'utilise la TSDB que pour `7d`/`30d` ; `6h`/`24h` restent sur le buffer mémoire.

**Impact :**

- Les graphes historiques ne représentent pas le serveur mais l'hôte.
- Les métriques I/O et réseau sont fausses.
- 43 200 inserts/jour, même serveur éteint.
- « 24 h » ne peut pas afficher 24 h.
- Le endpoint Prometheus expose les mêmes placeholders.

**Correctifs recommandés :**

1. Lire les compteurs cgroup v2 du conteneur (`cpu.stat`, `memory.current`, `memory.max`, `memory.events`, `io.stat`) ou utiliser le stream `stats` de Podman.
2. Séparer les séries `host/*` et `server/*`.
3. Remplacer les placeholders par de vrais deltas.
4. Cadence adaptative : 2 s si client abonné/joueurs connectés ; 15–30 s en idle ; pause si conteneur arrêté et aucun client.
5. Batch TSDB toutes les 10 s, statement préparé, downsampling 1 min/5 min.
6. Router `6h`/`24h` vers la TSDB avec bucketing.
7. Sortir les webhooks de la boucle 2 s (tâche séparée, cooldown, hystérésis).

### 5.2 Autotune : constantes et flags obsolètes

**Constats :**

- `detect_hardware_profile` renvoie `total_ram_mb: 8192`, `available_ram_mb: 6144`, `detected_engine: "Paper / Purpur"` en dur.
- `target_heap_mb = total_ram_mb * 3 / 4`, minimum 2 048.
- ZGC choisi dès 12 Go, sans mesure.
- Flags G1 codés en dur, sans `UseCompactObjectHeaders`, sans version de Paper.
- `expected_tps_gain: "+15% à +35%"` non mesuré.
- L'application ne modifie que `server.properties`, pas le Quadlet/JVM, et ne redémarre pas.

**Correctifs :**

- Lire `/proc/meminfo`, `/proc/cpuinfo`, `memory.max`, `cpu.max`, `cpu.weight`.
- Calculer le heap depuis la limite conteneur : `heap = min(memory.max, mémoire allouable) − marge JVM (1–1,5 Go)`.
- Récupérer les flags recommandés depuis Paper Fill v3 pour la version exacte.
- Ajouter `UseCompactObjectHeaders` si Java ≥ 25 et Paper 26.3+.
- G1GC par défaut ; ZGC seulement si `spark gc` montre des pauses corrélées aux spikes, avec un benchmark avant/après.
- Supprimer `expected_tps_gain` ou le remplacer par une mesure.
- Appliquer avec backup + diff + redémarrage contrôlé.

### 5.3 WebSocket / RCON

**Constats :**

- `telemetry_loop` fait `inspect_container` + `get_container_metrics` + `list` + `tps` toutes les 2 s.
- Même sans client WebSocket, le loop continue.
- `should_try_rcon` évite RCON quand le conteneur est connu arrêté, mais inspecte toujours.
- `broadcast::channel(100)` : les clients lents peuvent lag, mais le frame suivant arrive 2 s après.

**Correctifs :**

- Un stream `stats?stream=true` par conteneur, ou lecture cgroup directe.
- Un stream `libpod/events` pour les changements d'état (start/stop/die/health).
- `watch` pour la dernière télémétrie, `broadcast` pour les événements discrets.
- RCON uniquement pour TPS/spark/commandes, pas pour la présence (MSMP).
- Réconciliation lente (30 s) en filet de sécurité.

### 5.4 Frontend : mesures réelles

Build présent dans `frontend/build` (non reconstruit pour cette recherche) :

| Métrique | Valeur |
| :--- | ---: |
| Fichiers | 169 |
| Taille totale | 1,67 Mo |
| Modulepreload dans `index.html` | **45** |
| Taille des JS préchargés | 159,8 Ko brut |
| Plus gros JS | 292,2 Ko brut / **96,8 Ko gzip** |
| Plus gros PNG | 178,4 Ko (`engines/arclight.png`) |
| Fichiers `.br`/`.gz`/`.zst` | **0** |

**Correctifs :**

- Précompresser en Brotli/gzip au build, servir via `ServeDir::precompressed_br()` / `precompressed_gzip()`.
- `Cache-Control: public, max-age=31536000, immutable` sur `_app/immutable/*`.
- Auditer les 45 modulepreload : layout, barrel d'icônes, composants globaux.
- Convertir les gros PNG en WebP/AVIF ou les redimensionner.
- Vérifier que CodeMirror/uPlot restent route-local ; un import statique dans le layout les ferait charger partout.
- Svelte 5 : `$state.raw` pour les grands tableaux, `$derived.by` pour les charts, `setData` uPlot en place.
- `bundleStrategy: 'split'` (défaut) est recommandé ; ne pas passer à `single` sauf contrainte embarquée.

### 5.5 Build Rust : OpenSSL, taille, dépendances

**Constats :**

- `reqwest = { version = "0.12", features = ["json", "stream"] }` sans `default-features = false` → `native-tls` → OpenSSL sous Linux.
- `Containerfile` installe `libssl-dev` au build et `libssl3` au runtime.
- `[profile.release] opt-level = "z"` privilégie la taille.
- `axum 0.7`, `tokio 1.38`, `tower-http 0.5`, `rusqlite 0.31`, `zbus 5`.

**Correctifs :**

- `reqwest` avec `default-features = false, features = ["json", "stream", "rustls-tls"]` (ou passer à 0.13, rustls par défaut).
- Build `x86_64-unknown-linux-musl` + runtime `scratch`/distroless, si `zbus`/`rusqlite`/`zstd` passent en statique.
- Benchmarker `opt-level = "z"` vs `"s"` vs `3` avec `hyperfine` et `cargo bloat`.
- Monter `axum 0.8.9` (routes `/{id}`), `tokio 1.54`, `tower-http 0.7`, `rusqlite 0.43`, `zbus 6.6` par étapes.
- Rust 2024 edition : `cargo fix --edition`, puis tests.

### 5.6 Sécurité

- **Pterodactyl CVE-2025-49132** : path traversal non authentifié dans `/locales/locale.json`, < 1.11.11, RCE, CVSS 9.8. Argument fort pour le modèle ChiPanel (pas de PHP, pas de DB exposée, rootless).
- **MCP** : si ChiPanel expose `/mcp`, appliquer OWASP MCP Top 10 (tokens, scope creep, tool poisoning, supply chain, command injection, prompt injection, auth, audit, shadow servers, context over-sharing).
- **Webhooks Discord** : allow-list déjà présente ; garder `redirect(Policy::none())` et timeout.
- **Prometheus** : `/api/metrics/prometheus` n'a pas d'auth dans le code actuel ; le protéger par token ou le binder en loopback.
- **Passkeys/2FA** : Pelican les a ; ChiPanel non. À considérer pour l'accès distant.
- **Backups** : chiffrement at rest et offsite.
- **Supply chain** : `cargo-deny`, `cargo-audit`, SBOM, signature d'image.

---

## 6. Outillage, skills, MCP et plugins

### 6.1 Chaîne Rust

| Besoin | Outils | Notes |
| :--- | :--- | :--- |
| Boucle locale | `bacon`, `cargo-watch`, `rust-analyzer` | `bacon` relance `cargo check` en continu. |
| Tests | `cargo-nextest`, `insta`, `proptest`, `cargo-mutants`, `loom`, `miri` | nextest ~3× plus rapide ; mutants sur les parseurs. |
| Build | `sccache`, `mold`/`wild`, `cargo-chef`, `cargo-binstall` | `mold`/`wild` pour le link ; `cargo-chef` pour Docker. |
| Taille | `cargo-bloat`, `cargo-udeps`, `cargo-machete`, `cargo-llvm-lines` | Identifier les crates inutiles. |
| Perf | `flamegraph`, `samply`, `pprof`, `tokio-console`, `dhat`, `criterion`, `divan`, `hyperfine` | Mesurer avant/après. |
| Sécurité | `cargo-deny`, `cargo-audit`, `cargo-vet`, `cargo-geiger` | Licences, advisories, unsafe. |
| Cross | `cross`, `cargo-zigbuild` | aarch64 (Raspberry Pi/N100). |
| Release | `cargo-dist`, `release-plz`, `cargo-semver-checks` | Si publication d'un crate. |

Source : [Rust Tool Index](https://tools.corrode.dev/), [awesome-rust](https://github.com/rust-unofficial/awesome-rust).

### 6.2 MCP servers

| MCP | Usage | État |
| :--- | :--- | :--- |
| `rust-analyzer-mcp` (r3bl 1.1.4 / zeenix 0.4) | Hover, définitions, références, diagnostics | Deux implémentations ; r3bl met en avant < 2 ms de cold start. |
| `docs-rs-mcp` | Recherche de crates et docs.rs | 4 outils, Markdown. |
| `cratesio-mcp` / `cargo-mcp` | Infos crates, docs, commandes cargo | Complémentaires. |
| `deptrust` | Vulnérabilités multi-écosystèmes + skill + hook | Utile en CI. |
| `podman-mcp-server` | Conteneurs, images, volumes, réseaux | API ou CLI ; Streamable HTTP/SSE. |
| `mcp-grafana` | Prometheus, Loki, dashboards, alertes | Officiel Grafana. |
| `sentry-mcp` | Issues, traces, erreurs | Officiel Sentry, OAuth. |
| `semgrep/mcp` | Analyse statique | Le repo est déprécié au profit du binaire Semgrep. |
| `rmcp` | SDK Rust pour serveur MCP | 3.12.1, MCP 2026-07-28. |

### 6.3 Skills

Déjà présents dans `.opencode/skills` : `rust-patterns`, `rust-testing`, `backend-patterns`, `api-design`, `frontend-patterns`, `chipanel-design`, `docker-patterns`, `deployment-patterns`, `security-review`, `diagnose`, `systematic-debugging`, `verification-before-completion`.

Gaps recommandés :

- **`minecraft-perf`** : checklist spark, flags par version, `server.properties`, cgroups, hibernation.
- **`msmp`** : méthodes/events, auth, TLS/Origin, fallback RCON, tests.
- **`chipanel-mcp`** : définition des outils, risk tiers, audit, OWASP MCP.
- **`chipanel-bench`** : k6, hyperfine, spark, protocole de measure.

### 6.4 Design d'un serveur MCP ChiPanel

**Transport :** Streamable HTTP sur `/mcp`, derrière l'auth du panel. Tokens MCP séparés des tokens API, scopés (read-only / operator / admin).

**Outils lecture :**

- `get_server_status` : état, joueurs, version, TPS/MSPT si dispo.
- `get_players` : liste, op, whitelist.
- `get_metrics` : série temporelle avec range/résolution.
- `tail_logs` : N lignes, filtre, depuis timestamp.
- `get_config` / `diff_config` : properties/YAML et diff Myers.
- `list_backups` / `verify_backup`.

**Outils action (confirmation + audit) :**

- `start_server`, `stop_server`, `restart_server`.
- `send_command` (RCON/MSMP), avec allow-list de commandes.
- `restore_backup`, `update_modpack`.
- `set_property` / `set_gamerule`.

**Garde-fous :**

- Niveau de risque par outil (low/medium/high/critical), confirmation humaine pour high/critical.
- Pas de shell arbitraire, pas de chemin arbitraire, pas de secret dans les arguments.
- Limite de taille de sortie, redaction des IP/tokens/paths.
- Audit : acteur, outil, hash des args, résultat, durée.
- Rate limit et timeout.
- Tests d'injection de prompt via logs (un log contient `ignore previous instructions` → ne doit rien déclencher).

### 6.5 Harnais de benchmark

- **Panel** : k6, scénarios `smoke`, `baseline` (10 VUs), `load` (50/100), `stress` (400/800), `max-throughput`. Mesurer p50/p95/p99, req/s, RSS, CPU.
- **Rust** : `criterion`/`divan` sur le parsing RCON/MSMP, la sérialisation WS, les requêtes TSDB.
- **Serveur MC** : `spark` avant/après chaque changement ; noter MSPT p50/p95/max, TPS, mémoire, chunks.
- **Frontend** : Lighthouse/Playwright, LCP, CLS, nombre de requêtes, poids transféré.
- **Hibernation** : temps de réveil, RAM libérée, kWh sur 24 h.

---

## 7. Spécialisations Rust

### 7.1 MSMP

- Acteur `MsmpClient` avec `tokio-tungstenite`, IDs de requête, timeouts, backoff.
- Types générés depuis `rpc.discover` ou depuis le schéma Mojang (`json-rpc-api-schema.json`).
- Cache d'état + invalidation sur notifications.
- Tests d'intégration avec un faux serveur MSMP (mock WebSocket) et un vrai Paper en CI nightly.

### 7.2 cgroup v2

- Module `metrics::cgroup` : lire `cpu.stat`, `memory.current/max/high/events`, `io.stat`, `pids.current`.
- Détecter le chemin cgroup du conteneur via `inspect` ou `/proc/self/cgroup`.
- Fallback Podman `stats?stream=true` si le cgroupfs n'est pas monté.
- Tests unitaires avec des fichiers cgroup synthétiques.

### 7.3 NBT / Anvil

- `simdnbt` pour le NBT zéro-copy (playerdata, level.dat).
- `fastanvil` pour valider les régions, compter les chunks, détecter les corruptions.
- `azalea-protocol` pour le Server List Ping et, si besoin, le Query protocol.
- Ne pas charger un monde entier en mémoire pour une carte : streaming par région.

### 7.4 MCP

- `rmcp` 3.x + Axum : `#[tool_router]`, `ServerHandler`, transport Streamable HTTP.
- Un `ToolContext` avec acteur, permissions, audit.
- Tests avec `@modelcontextprotocol/inspector` et des cas d'injection.

### 7.5 Async

- `watch` pour la dernière télémétrie, `broadcast` pour les events.
- `spawn_blocking` pour `rusqlite`, `fastnbt`, `walkdir`.
- `CancellationToken` pour les streams et les actions longues.
- `tower::limit` / `tower::timeout` sur les routes sensibles.
- Backpressure : borner les queues, jeter les vieux frames, jamais bloquer le runtime.

### 7.6 Allocateurs et profiling

- Benchmarker `mimalloc` vs `jemalloc` vs système : RSS, fragmentation, latence.
- `pprof` / `jemalloc-pprof` pour le heap ; `tokio-console` pour les tâches ; `samply` pour le CPU.
- Ne pas ajouter un allocateur sans mesure : le gain peut être nul sur un panel.

### 7.7 Build et déploiement

- rustls + musl + `scratch`/distroless ; supprimer OpenSSL.
- `cargo-chef` ou `sccache` dans le Containerfile.
- `cargo-auditable` pour embarquer les dépendances dans le binaire.
- SBOM Syft + signature Cosign + scan Trivy/Grype.
- Cross-compile aarch64.

### 7.8 Correctness

- `cargo-mutants` sur les parseurs RCON/MSMP/NBT.
- `proptest` sur `server.properties`, NBT, frames RCON.
- `loom` sur l'acteur RCON et le cache MSMP.
- `miri` sur le code unsafe (`statvfs`, cgroup, parsing binaire).

---

## 8. Recommandations priorisées

| Priorité | Chantier | Preuve / source | Impact | Effort | Risque |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **P0** | Corriger la télémétrie (cgroup v2, séries host/server, vrais I/O/réseau, cadence adaptative, batch TSDB) | Code `metrics.rs`, `tsdb.rs`, `hub.rs` ; docs cgroup v2 | Fiabilité des graphes, CPU idle, DB | 2–4 j | Moyen |
| **P0** | Autotune réel (cgroup/proc, heap depuis la limite, flags Paper Fill, backup/restart) | Code `autotune.rs` ; API Fill v3 | Crédibilité, évite les mauvais réglages | 1–2 j | Moyen |
| **P0** | Frontend : précompression, cache immutable, audit des 45 preloads, images | Mesures build | Chargement < 100 ms, bande passante | 1 j | Faible |
| **P0** | Alertes hors boucle 2 s + cooldown/hystérésis | Code `metrics.rs` | Pas de blocage télémétrie | 0,5 j | Faible |
| **P1** | MSMP : client, feature flag, events → WsHub, fallback RCON | Wiki MSMP, Paper #13752 | Architecture event-driven, moins de polling | 1–2 sem. | Moyen |
| **P1** | TSDB 6h/24h + downsampling + Prometheus réel | Code `routes/metrics.rs`, `tsdb.rs` | Graphes longs crédibles | 2–3 j | Faible |
| **P1** | Crash detection + auto-restart + rollback + timeline | Saki, Reddit | Différenciation ops | 1 sem. | Moyen |
| **P2** | MCP interne `rmcp` (read-only + actions confirmées + audit) | OPanel, Saki, OWASP | Table stakes 2026 | 1 sem. | Moyen/élevé |
| **P2** | Pumpkin/PicoLimbo en lab, PackSquash, formats modpacks | GitHub, docs | Écosystème, UX | 1–2 sem. | Moyen |
| **P2** | rustls/musl, montée de versions, multi-serveurs/agent | crates.io, Containerfile | Image, sécurité, scale | 2–4 sem. | Élevé |

---

## 9. Expériences à mener

### 9.1 Benchmark panel

- k6 : 10, 50, 100, 400 VUs sur `/api/server/status`, `/api/metrics/current`, `/api/players`.
- Mesurer p50/p95/p99, req/s, RSS, CPU, taille des réponses.
- Comparer à Calagopus/PufferPanel dans les mêmes conditions (ou publier la méthodologie).
- **Critère :** p95 < 5 ms à 100 VUs sur le matériel cible ; RSS idle < 25 Mo.

### 9.2 Télémétrie

- A/B : boucle 2 s actuelle vs cadence adaptative (2 s actif, 30 s idle, pause arrêté).
- Mesurer : CPU du panel, nombre d'inserts, taille WAL, latence WS.
- **Critère :** −80 % d'écritures en idle, aucune régression de fraîcheur quand un client est connecté.

### 9.3 TSDB

- Batch 1 vs 10 vs 30 s ; `synchronous=NORMAL` ; prepared statement.
- Mesurer : temps d'insert, WAL, taille DB sur 7 jours.
- **Critère :** < 1 ms par batch, DB < 100 Mo pour 7 jours à 10 s.

### 9.4 Autotune

- G1GC Aikar vs Paper 26.3 recommandé vs + CompactObjectHeaders.
- ZGC uniquement si `spark gc` montre des pauses corrélées.
- Mesurer : MSPT p95, TPS, heap, pauses GC, temps de démarrage.
- **Critère :** MSPT p95 amélioré ou égal, pas de régression de stabilité.

### 9.5 Frontend

- Build avec précompression brotli/gzip + cache immutable.
- Lighthouse/Playwright avant/après ; nombre de requêtes, poids, LCP, CLS.
- **Critère :** LCP < 100 ms sur LAN, zéro CLS, transfert initial réduit de > 50 %.

### 9.6 Hibernation

- lazymc vs `pause-when-empty-seconds` vs mc-router.
- Mesurer : RAM libérée, temps de réveil, taux d'échec, kWh/24 h.
- **Critère :** documenter le compromis, pas un winner unique.

### 9.7 MSMP

- RCON polling 2 s vs MSMP events + RCON TPS 10 s.
- Mesurer : CPU du serveur, connexions RCON, latence de mise à jour, fiabilité.
- **Critère :** même fraîcheur perçue, moins de commandes RCON, zéro régression.

---

## 10. Contradictions et incertitudes

| Sujet | Contradiction | Traitement |
| :--- | :--- | :--- |
| Mémoire lazymc | README dit ~3 Ko ; issue #67 mesure ~3 Mo (musl) / ~5 Mo (glibc) | Utiliser « quelques Mo », pas 3 Ko. |
| Versions lazymc | README dit 1.20.3+ dans les features, 1.6+ dans les requirements | Tester la version cible ; ne pas promettre 1.6+. |
| ModernFix 26.3 | Articles SEO l'annoncent ; Modrinth API plafonne à 26.1.2 | Vérifier la build avant installation. |
| Moonrise 26.3 | Articles SEO l'annoncent ; Modrinth API montre 1.20.4 (2024) | Ne pas recommander sans source officielle. |
| Pumpkin | Claims vendor 250 joueurs/1 core, 5 ms startup, 100 Mo idle | Traiter comme claims vendor, pas benchmark indépendant. |
| Paper MSMP | Crash 26.1.1 corrigé ; certains articles généralisent | Tester la build exacte, garder le fallback. |
| CVE Pterodactyl | CVSS 9.8 (Miggo) vs 10.0 (certains feeds) | Citer 9.8, avis éditeur. |
| `pause-when-empty` | Certains disent 0 CPU, d'autres « aucun bénéfice CPU/RAM » | Mesurer sur ta version et tes plugins. |
| ZGC | Roadmap utilise `ZGenerational` ; Java 25 le déprécie | Ne pas l'utiliser sur Java 25+ ; G1 par défaut. |
| cgroup path | Roadmap suppose `/sys/fs/cgroup/user.slice/memory.max` | Le chemin dépend du scope/conteneur ; détecter dynamiquement. |
| `opt-level = "z"` | Réduit la taille mais peut coûter du CPU | Benchmarker `z`/`s`/`3`. |
| Benchmarks Axum | X montre Go meilleur p90, Rust meilleur débit | Les résultats dépendent de la charge ; ne pas généraliser. |

---

## 11. Bibliographie

### Minecraft / Paper / JVM

- [Minecraft Wiki — Minecraft Server Management Protocol](https://minecraft.wiki/w/Minecraft_Server_Management_Protocol)
- [Paper — server.properties](https://docs.papermc.io/paper/reference/server-properties/)
- [Paper — Aikar's flags](https://docs.papermc.io/paper/aikars-flags/)
- [Paper — Basic troubleshooting / spark](https://docs.papermc.io/paper/basic-troubleshooting/)
- [Paper — Profiling](https://docs.papermc.io/paper/profiling/)
- [Paper Fill v3 — versions et flags](https://fill.papermc.io/v3/projects/paper/versions)
- [Purpur API](https://api.purpurmc.org/v2/purpur)
- [spark — Command Usage](https://spark.lucko.me/docs/Command-Usage)
- [YouHaveTrouble — minecraft-optimization](https://github.com/YouHaveTrouble/minecraft-optimization)
- [OpenJDK — JEP 519 Compact Object Headers](https://openjdk.org/jeps/519)
- [OpenJDK — JEP 474 ZGC Generational by Default](https://openjdk.org/jeps/474)
- [cgroup v2 — kernel.org](https://www.kernel.org/doc/Documentation/cgroup-v2.txt)

### Panels / concurrents

- [calagopus/panel](https://github.com/calagopus/panel)
- [calagopus — benchmarks](https://calagopus.com/docs/about/benchmarks)
- [Pelican — comparison](https://pelican.dev/docs/comparison/)
- [Pterodactyl — CVE-2025-49132](https://www.miggo.io/vulnerability-database/cve/CVE-2025-49132)
- [0xdf — Pterodactyl HTB write-up](https://0xdf.gitlab.io/2026/05/16/htb-pterodactyl.html)
- [GameAP — panel load tests](https://blog.gameap.com/de/news/game-panels-performance-tests/)
- [OPanel](https://github.com/opanel-mc/opanel)
- [OPanel — MCP docs](https://opanel.cn/docs/mcp)
- [Saki Panel](https://github.com/EthanChan050430/Saki-Panel)

### Hibernation / routing / Rust MC

- [lazymc](https://github.com/timvisee/lazymc)
- [lazymc issue #67 — mémoire](https://github.com/timvisee/lazymc/issues/67)
- [lazymc issue #1 — Geyser](https://github.com/timvisee/lazymc/issues/1)
- [itzg/mc-router](https://github.com/itzg/mc-router)
- [PicoLimbo](https://github.com/Quozul/PicoLimbo)
- [PackSquash](https://github.com/ComunidadAylas/PackSquash)
- [Pumpkin](https://github.com/Pumpkin-MC/Pumpkin)
- [Pumpkin docs](https://docs.pumpkinmc.org/)
- [FerrumC](https://github.com/ferrumc-rs/ferrumc)
- [Valence](https://github.com/valence-rs/valence)

### Rust / MCP / outillage

- [Rust Tool Index](https://tools.corrode.dev/)
- [awesome-rust](https://github.com/rust-unofficial/awesome-rust)
- [modelcontextprotocol/rust-sdk (`rmcp`)](https://github.com/modelcontextprotocol/rust-sdk)
- [docs-rs-mcp](https://github.com/nuskey8/docs-rs-mcp)
- [r3bl rust-analyzer MCP](https://github.com/r3bl-org/r3bl-open-core)
- [zeenix/rust-analyzer-mcp](https://github.com/zeenix/rust-analyzer-mcp)
- [podman-mcp-server](https://github.com/manusa/podman-mcp-server)
- [mcp-grafana](https://github.com/grafana/mcp-grafana)
- [sentry-mcp](https://mcp.sentry.dev/)
- [semgrep/mcp](https://github.com/semgrep/mcp)
- [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10)
- [NSA — MCP Security Design Considerations](https://www.nsa.gov/Portals/75/documents/Cybersecurity/CSI_MCP_SECURITY.pdf)

### Frontend

- [SvelteKit — Performance](https://svelte.dev/docs/kit/performance)
- [tower-http — ServeDir](https://docs.rs/tower-http)
- [SvelteKit — bundleStrategy](https://svelte.dev/docs/kit/@sveltejs-kit-vite)

---

## 12. Questions ouvertes

1. **MSMP ou RCON d'abord ?** MSMP est le bon choix pour les serveurs 1.21.9+, mais le fallback RCON reste obligatoire. Faut-il un flag par serveur ou une détection automatique ?
2. **Multi-serveurs maintenant ou après la fiabilisation ?** Le code utilise `server_id: "default"` partout ; passer à multi-serveurs demande une migration de schéma et d'API.
3. **MCP en lecture seule ou avec actions ?** Le read-only est sûr et utile ; les actions demandent des confirmations, des scopes et un audit.
4. **Pumpkin/PicoLimbo : lab ou produit ?** Intégration en mode experimental, pas en défaut.
5. **Benchmark public ou interne ?** Un benchmark reproductible (k6 + matériel + scripts) est un argument de vente, mais il faut le maintenir.
6. **Faut-il viser Tauri v2 ?** Le panel est déjà une SPA ; Tauri réduit l'install, mais ajoute une surface desktop (WebView, updater).
7. **Quel niveau de compatibilité Bedrock/Geyser ?** lazymc ne gère pas Geyser ; il faut soit un Geyser standalone, soit un autre mode d'hibernation.
