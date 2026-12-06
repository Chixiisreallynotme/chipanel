# 01 — Écosystème Rust Minecraft

> **Périmètre :** serveurs, frameworks, protocoles, NBT/Anvil, bots, outils, intégration ChiPanel.
> **Date des mesures :** 6 décembre 2026. **Méthode :** crates.io, GitHub, sources `.crate` publiées, wikitext Minecraft, README/benchmarks.
> **Légende :** ✅ vérifié · ⚠️ claim éditeur · ❓ non vérifiable.

---

## 0. Les faits qui changent le plan

1. **`simdnbt` est nightly-only** (`portable_simd`, `allocator_api`) ; idem `azalea-protocol` (`error_generic_member_access`). Le build ChiPanel est stable : ne pas les mettre dans le binaire.
2. **`mcsmp-rs` est le seul client MSMP sérieux** : Apache-2.0, `tokio-tungstenite`, `Origin`, TLS strict, backoff, **ne rejoue jamais** une requête en vol.
3. **`mc-rpc` dépend de `pale`**, licence non-standard, non testé ; à éviter.
4. **`Valence` cible Minecraft 1.20.1** ; 5 versions de retard, Bevy 0.14. Inutilisable pour 26.3.
5. **`FerrumC` est non maintenu**, bloqué en 1.21.8.
6. **`mca` charge la région entière en RAM** ; `fastanvil` streame. `mca` est le seul à écrire LZ4/custom.
7. **Pumpkin est lab only** : 26.3, MSMP/Query, mais pas 1.0 ; mondes peuvent casser.
8. **PatchBukkit** permet les plugins Bukkit/Paper sur Pumpkin via JVM/FFI, mais NMS/bytecode limité et très jeune.
9. **`craftping`** est le bon choix SLP stable ; `mc-query` pour Query.
10. **MinedMap** est la carte Rust mature ; **bluemap-rs** est beta (2★).

---

## 1. Matrice des projets

| Projet | Version / activité | ★ | Licence | MC | Toolchain | Verdict |
| :--- | :--- | ---: | :--- | :--- | :--- | :--- |
| **Pumpkin** | 0.2.2+26.3-26.60 ; push 06/12/2026 | 13 208 | GPL-3.0 | 26.3 | stable | **Lab only** ; pas 1.0. |
| **PatchBukkit** | push 05/12/2026 | 233 | GPL-3.0 | via Pumpkin | Java 25 + Rust | Shim Bukkit/Paper très jeune. |
| **FerrumC** | 2 482★ ; 1.21.8 | 2 482 | MIT | 1.21.8 | stable | **Non maintenu**. |
| **Valence** | 0.2.0-alpha.1+mc.1.20.1 ; push 15/06/2026 | 3 291 | MIT | 1.20.1 | stable | **Inutilisable pour 26.3**. |
| **Azalea** | 0.16.0+mc26.1 ; main 26.3 | 840 | MIT | 26.1/26.3 | **nightly** | Bots/benchmark, binaire séparé. |
| **PicoLimbo** | push 06/12/2026 | 580 | MIT | 1.7.2–26.3 | stable | Lab/lobby ; transfert via Velocity/Bungee. |
| **MinedMap** | 2.9.0 ; push 12/11/2026 | 159 | MIT | 1.8–26.3 | stable | Carte Rust mature. |
| **bluemap-rs** | beta ; push 03/12/2026 | 2 | MIT | 1.13–26.x | stable | À surveiller, pas défaut. |
| **PackSquash** | 871★ | 871 | AGPL-3.0 | packs | stable | Binaire externe. |
| **Shulker** | 413★ | 413 | AGPL-3.0 | K8s | — | Hors Podman. |
| **mcman** | 334★ | 334 | GPL-3.0 | install CLI | — | Référence, pas dépendance. |

---

## 2. MSMP

### 2.1 Comparatif

| Critère | `mcsmp-rs` 0.1.0 | `mc-rpc` 0.2.0 | `minecraft-rpc` 0.1.0 |
| :--- | :--- | :--- | :--- |
| Publication | 21/10/2026 | 29/07/2026 | 19/11/2025 |
| Licence crates | Apache-2.0 | MIT | non-standard |
| Licence repo | Apache-2.0 | **aucun LICENSE** | **aucun** |
| Transport | `tokio-tungstenite 0.30` | `pale` | `jsonrpsee 0.26` |
| Reconnexion | Never/Fixed/Exponential, **sans rejeu** | non documenté | non documenté |
| `Origin` | `.origin(...)` explicite | dépend de `pale` | dépend de `jsonrpsee` |
| TLS | `wss://` strict, pas d'accept-any | dépend de `pale` | dépend de `jsonrpsee` |
| Découverte | `rpc.discover` + policy | bindings | non précisé |
| MSRV | 1.99.1 | 2024 edition | — |
| Verdict | **Recommandé** | **Rejeté** | **Rejeté** |

### 2.2 Pièges vérifiés

1. `management-server-allowed-origins` **vide ⇒ 401 pour tout le monde**, même un client natif.
2. `management-server-port=0` ⇒ port aléatoire ; forcer un port fixe.
3. TLS activé par défaut, keystore PKCS12 obligatoire ; `mcsmp-rs` refuse un certificat auto-signé.
4. Secret 40 alphanumériques ; le générer et le stocker via `secrecy`.
5. **MSMP ne donne pas TPS/MSPT** ; garder RCON/JMX.
6. **MSMP ne donne pas les logs** ; garder `log_watcher`.
7. Paper #13752 : crash MSMP sur 26.1.1, corrigé ; tester la build exacte.
8. `status-heartbeat-interval=0` = pas de heartbeat ; 5–10 s seulement si consommé.

### 2.3 Architecture recommandée

```
backend/src/minecraft/
├── msmp/
│   ├── mod.rs          # MsmpHandle (mpsc + oneshot)
│   ├── actor.rs        # connexion, calls, events, backoff
│   ├── cache.rs        # players, allowlist, ops, bans, settings
│   ├── caps.rs         # capabilities / rpc.discover
│   └── fallback.rs     # RconBackend
├── admin.rs            # trait MinecraftAdmin
└── region.rs           # validation Anvil
```

Un seul client par serveur ; les handlers lisent le cache, jamais le socket.

---

## 3. NBT / Anvil

### 3.1 Benchmarks

| Benchmark | Auteur | Périmètre | Résultat | Fiabilité |
| :--- | :--- | :--- | :--- | :--- |
| simdnbt vs 9 libs | auteur simdnbt | un fichier `complex_player.dat` | borrow 4,3 Gio/s · owned 828 Mio/s · fastnbt 161 Mio/s | ⚠️ auto-publié, 1 fixture |
| mca vs 4 libs | auteur mca | une région zlib, Hetzner AX52 | mca 310,7 Mio/s · anvil-nbt 261 · mca-parser 87,7 | ⚠️ auto-publié ; fastanvil absent |
| fastanvil vs mca | personne | — | **aucune comparaison publique** | ❓ trou de connaissance |

### 3.2 Adéquation ChiPanel

| Cas | Volume | Contrainte | Choix |
| :--- | :--- | :--- | :--- |
| `playerdata/<uuid>.dat` | 5–80 Ko | latence, serde | **fastnbt** |
| `level.dat` | 20–200 Ko | robustesse | **fastnbt** |
| Validation de monde | 200–2 000 `.mca`, 5–60 Go | RAM pic | **fastanvil streaming** |
| Stats par région | 1 région | vitesse, LZ4 | **mca** |
| Réécriture région | rare | LZ4 | **mca** |

### 3.3 Support compression

| | LZ4 lecture | LZ4 écriture | Custom 127 | Gzip/Zlib/None |
| :--- | :---: | :---: | :---: | :---: |
| **mca 2.1.2** | ✅ | ✅ | ✅ | ✅ |
| **fastanvil 0.32** | ✅ | ❌ | ❌ | ✅ |

**Décision :** garder `fastnbt` 2.6.3 ; `fastanvil` pour le scan streaming ; `mca` avec `default-features=false` (sans `rayon`) pour LZ4 ciblé ; `chipanel-scan` en sous-processus à cause de `panic=abort`.

---

## 4. SLP / Query / bots

| Besoin | Outil | Notes |
| :--- | :--- | :--- |
| SLP | `craftping 0.8` | MOTD, version, joueurs, favicon, latence. |
| Query | `mc-query 2.0` | UDP, amplification, désactivé par défaut. |
| Bots | `azalea` nightly | Binaire `chipanel-bench` séparé. |
| Carte | MinedMap | Binaire externe, incrémental, WebP. |
| Packs | PackSquash | Binaire externe, AGPL. |

Azalea 26.3 n'est pas publié sur crates.io ; épingler un commit git ou ViaProxy. Les bots doivent être **immobiles** pour un benchmark reproductible, ou suivre un script contrôlé.

---

## 5. Plan d'intégration

| Phase | Action | Effort |
| :--- | :--- | ---: |
| A | Supprimer/bump `tokio-tungstenite` inutilisé ; bump `fastnbt` 2.6.3 ; ajouter `craftping` + `slp.rs`. | 2–3 j |
| B | `fastanvil` streaming pour `validate_world` ; `mca` pour `region_stats` ; brancher sur restore backup. | 2–3 j |
| C | `mcsmp-rs` derrière feature `msmp` ; acteur + cache + fallback RCON ; tests mock WS. | 4–5 j |
| D | Matrice de capacités Pumpkin/PicoLimbo ; adapters lab. | 3–4 j |
| E | Bench `criterion` fastnbt/fastanvil/mca ; binaire Azalea. | 2 j |

---

## 6. Contradictions et sources

| Affirmation | Réalité |
| :--- | :--- |
| `simdnbt` utilisable stable | **nightly** |
| `azalea-protocol` dans le panel | **nightly**, 20+ sous-crates |
| `Valence` pour 26.3 | **1.20.1** |
| `mc-rpc` sûr | dépend de `pale`, licence non-standard |
| `mca` pour tout | charge la région entière |
| `bluemap-rs` mature | beta, 2★ |
| Pumpkin production | lab only |

**Sources :** crates.io API, GitHub Releases, sources `.crate`, [Minecraft Wiki MSMP](https://minecraft.wiki/w/Minecraft_Server_Management_Protocol), [mcsmp-rs](https://github.com/Chiloven945/mcsmp-rs), [mc-rpc](https://github.com/VilleOlof/mc-rpc), [simdnbt](https://github.com/azalea-rs/simdnbt), [fastnbt](https://github.com/owengage/fastnbt), [mca](https://crates.io/crates/mca), [craftping](https://github.com/kiwiyou/craftping), [MinedMap](https://github.com/neocturne/MinedMap), [Pumpkin](https://github.com/Pumpkin-MC/Pumpkin), [PatchBukkit](https://github.com/Pumpkin-MC/PatchBukkit), [PicoLimbo](https://github.com/Quozul/PicoLimbo).

**Questions ouvertes :**

1. `mcsmp-rs` : dépendre ou vendoriser (1★, 1 mainteneur, 0.1) ?
2. `panic=abort` + parseurs : sous-processus `chipanel-scan` ou `unwind` ?
3. Budget mémoire des scans : 25 Mo idle ou plafond absolu ?
4. MSMP : TLS auto-signé ou loopback sans TLS ?
5. Pumpkin : RCON réellement supporté ? À vérifier sur la build cible.
