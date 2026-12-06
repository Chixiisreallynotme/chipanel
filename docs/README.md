# Documentation ChiPanel

Bienvenue dans la documentation officielle de **ChiPanel**, la console de gestion de serveurs de jeux vidéo et d'infrastructure homelab de nouvelle génération.

---

## 🗺️ Feuilles de Route Stratégiques & Matrices Produit

- [**Feuille de Route Stratégique & Matrice Produit (Français)**](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/ROADMAP_STRATEGIQUE_CHIPANEL.md) : Spécification d'ingénierie exhaustive, MoSCoW, 6 blocs thématiques, 14 fiches techniques (Phases 1 à 4), moteur d'auto-tuning matériel et audit mémoire < 25 Mo.
- [**Strategic Product Matrix & Technical Engineering Roadmap (English)**](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/CHIPANEL_STRATEGIC_ROADMAP.md) : Full unabridged technical engineering roadmap and competitive strategy.

---

## 🔎 Recherche & Benchmark

- [`recherche-optimisation-2026-12.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/recherche-optimisation-2026-12.md) : dossier de recherche approfondi (GitHub, Reddit, X, docs Paper/Mojang/OpenJDK, crates.io), audit statique de la télémétrie et de l'autotune, benchmarks panels, MSMP, JVM 26.3, cgroups v2, MCP et spécialisations Rust.
- [`blueprint-panel-optimisation-minecraft.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/blueprint-panel-optimisation-minecraft.md) : blueprint d'ingénierie pour le panel d'optimisation Minecraft (architecture, moteur de règles, catalogue de configuration, mesure, apply/rollback, UI, sécurité, outillage Rust et roadmap).
- [`recherche-approfondie-2026-12.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/recherche-approfondie-2026-12.md) : synthèse des 7 recherches parallèles (Rust Minecraft, internals Paper 26.3, architecture, sécurité/MCP, frontend, outillage/benchmarks, revue critique) avec corrections et décisions révisées.
- [`research/2026-12/`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/research/2026-12/README.md) : les 7 rapports détaillés par périmètre (Rust/Minecraft, internals, architecture, sécurité/MCP, frontend, outillage, revue).

---

## 📚 Guides & Spécifications Techniques

- [`onboarding-spec.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/onboarding-spec.md) : Spécification détaillée de l'onboarding 1-Click débutant, jauge RAM assistée, Dual-Mode UX (`Alt+M`) et architecture desktop.
- [`architecture.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/architecture.md) : Architecture interne approfondie, multi-runtimes (Podman/Docker), Game Drivers unifiés, runtime Tokio, acteur RCON et cycle de vie `lazymc`.
- [`api-reference.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/api-reference.md) : Référence exhaustive des 77 endpoints REST et des événements WebSocket.
- [`modules-guide.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/modules-guide.md) : Guide exhaustif des modules métier (NBT, diff Myers, backups S3, audit log, runtime container engines, game drivers).
- [`deployment-and-operations.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/deployment-and-operations.md) : Guide de déploiement conteneurisé (Quadlets Podman et Docker), variables d'environnement, preview locale et runbook d'exploitation.
- [`security.md`](file:///home/chixi/Documents/Projects%20/chiserv/chipanel/docs/security.md) : Modèle de sécurité, RBAC, hash Argon2id, mitigation SSRF et isolation rootless multi-runtimes.

