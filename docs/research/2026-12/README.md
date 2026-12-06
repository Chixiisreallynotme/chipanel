# Recherches parallèles — décembre 2026

Ce dossier conserve les **7 périmètres de recherche** lancés en parallèle le 6 décembre 2026. Chaque fichier est une version consolidée et éditable du rapport du subagent : findings, tableaux, chiffres, commandes et sources sont conservés ; les répétitions et artefacts de conversation ont été retirés.

| # | Fichier | Périmètre |
| :--- | :--- | :--- |
| 1 | [`01-rust-minecraft.md`](01-rust-minecraft.md) | Écosystème Rust Minecraft, MSMP, NBT/Anvil, SLP/bots, intégration. |
| 2 | [`02-minecraft-internals.md`](02-minecraft-internals.md) | Paper/Purpur/Folia 26.3, JVM, chunks, mods, config, hibernation, N100. |
| 3 | [`03-architecture-code.md`](03-architecture-code.md) | Audit du code, `EngineAdapter`, probe, règles, apply/rollback, refactor. |
| 4 | [`04-security-mcp.md`](04-security-mcp.md) | Threat model, findings C/H/M/L, MCP, conteneur, tests. |
| 5 | [`05-frontend-observabilite.md`](05-frontend-observabilite.md) | UI Optimize/Doctor/Experiments, télémétrie, Svelte 5, bundle, a11y. |
| 6 | [`06-outillage-benchmarks.md`](06-outillage-benchmarks.md) | Rust toolchain, MCP servers, skills, k6/Azalea/spark, CI, profiling. |
| 7 | [`07-review-critique.md`](07-review-critique.md) | Revue critique du blueprint, MVP simplifié, risques, questions. |

## Documents de synthèse

- [`../../recherche-approfondie-2026-12.md`](../../recherche-approfondie-2026-12.md) — synthèse transversale et décisions révisées.
- [`../../recherche-optimisation-2026-12.md`](../../recherche-optimisation-2026-12.md) — première recherche (GitHub, Reddit, X, docs, code).
- [`../../blueprint-panel-optimisation-minecraft.md`](../../blueprint-panel-optimisation-minecraft.md) — blueprint d'ingénierie corrigé.

## Limites

- Aucun benchmark live sur N100 n'a été exécuté.
- Les audits de sécurité et d'architecture sont statiques.
- Certains chiffres sont des claims éditeurs (Pumpkin, C2ME/Moonrise, PicoLimbo, bluemap-rs) ; ils sont signalés comme tels.
- Les versions évoluent vite : revérifier les crates, Paper et les mods avant implémentation.
