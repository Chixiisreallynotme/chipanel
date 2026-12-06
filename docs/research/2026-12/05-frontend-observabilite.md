# 05 — Frontend, UX et observabilité

> **Périmètre :** écrans Optimize/Doctor/Experiments/Timeline/What-if, télémétrie, Svelte 5, bundle, accessibilité, contrats API.
> **Statut :** read-only, mesures sur `frontend/build`.

---

## 0. Résumé

1. Le poids initial est bon : **77,8 Ko gzip / 68,8 Ko brotli**, 206 Ko brut.
2. Le problème est le **nombre de requêtes** : 44–45 modulepreload, dont **29 chunks d'icônes < 1 Ko**.
3. Le gros chunk 292–299 Ko est **CodeMirror + YAML**, lazy sur `/files`.
4. **Aucun asset précompressé, aucun cache immutable.**
5. Google Fonts = 2 origines render-blocking, 9 graisses.
6. Le contrat télémétrie actuel ne permet pas l'UI : pas de MSPT, PSI, GC, chunks, entités.
7. `expected_tps_gain` (`+15% – +35%`) est inventé ; à supprimer.
8. Contrastes : `--text-muted` #848CA6 = **4,49:1** sur active (juste sous AA) ; axe #7070A0 = **3,92:1**.
9. Ne pas ajouter 5 entrées de navigation : un seul espace **Optimiser** à onglets.
10. Aucune valeur inventée, aucune prévision sans fourchette, aucun vert sans source.

---

## 1. Mesures build

| Élément | Mesure |
| :--- | ---: |
| Fichiers | 169 |
| Total | 1 676 805 octets |
| JS | 124 fichiers, 1 138 157 octets |
| CSS | 30 fichiers, 296 888 octets |
| PNG | 7 fichiers, 215 325 octets |
| Preload | 44–45 modulepreload + 2 CSS |
| Initial | 206 251 octets brut / **77 786 gzip** / 68 845 brotli |
| Précompression | 0 `.br`, 0 `.gz`, 0 `.zst` |
| Cache immutable | absent |

Le chunk `yygb5yam.js` (292,2 Ko brut, 96,8 Ko gzip) est CodeMirror + YAML, chargé sur `/files`. Ne pas l'importer statiquement.

---

## 2. Navigation

```
Sidebar
├─ Vue d'ensemble
├─ Optimiser
│   ├─ Constats      /optimize
│   ├─ Simulateur    /what-if
│   ├─ Expériences   /experiments
│   └─ Chronologie   /timeline
├─ Doctor
├─ Console / Joueurs / Fichiers / Addons / Monde
├─ Sauvegardes
├─ Réveil & énergie
└─ Réglages / Audit / Comptes
```

Un espace, quatre onglets, URLs profondes. `Doctor` reste séparé. Ne pas garder `/diagnostics` et `/doctor` en double.

---

## 3. Écran Optimize

### Hiérarchie

1. Verdict de contexte : dernière analyse, fraîcheur, sources.
2. Liste de constats : scanable, filtrable.
3. Inspecteur : quoi, pourquoi, preuve, effet, risque, diff.
4. Plan tray : changements, redémarrages, risque max.
5. Apply : preflight → backup → diff → confirmation → apply → vérification.

### Anatomie d'un constat

| Élément | Règle |
| :--- | :--- |
| Sévérité | Icône + texte : Bloquant/Élevé/Moyen/Faible. |
| Titre | Verbe + objet + valeur : « Réduire view-distance 10 → 8 ». |
| Sous-titre | Effet concret, pas de marketing. |
| Chips | Max 3 : qualité de preuve, risque, redémarrage. |
| Conflits | Apply désactivé avec raison. |
| Tri | Bloquants → impact → confiance → risque. |

### États

`idle`, `loading`, `partial`, `stale`, `error`, `locked`, `conflict`, `empty`.

### Apply

| Risque | Confirmation |
| :--- | :--- |
| Faible, sans restart | Modale + diff. |
| Moyen/restart | Checkbox backup + downtime. |
| Élevé/critique | Saisie du nom + checkbox + résumé. |
| Rollback | Liste + saisie `ROLLBACK` si perte de données. |

Après timeout réseau, ne pas rejouer : interroger par clé d'idempotence.

---

## 4. What-if

- Toujours une **fourchette**, jamais une valeur unique.
- Confiance par ligne : RAM mesurée, MSPT heuristique.
- Hypothèses visibles : baseline, joueurs, version, GC, mods.
- Warnings bloquants : `sim > view`, heap > cgroup, GC incompatible, plugin Folia, disque.
- Sliders natifs + champ numérique, debounce 250 ms, annulation de la requête précédente.
- Pendant le calcul : anciens résultats conservés, spinner, zéro CLS.

Au MVP : **calculateur de budget**, pas de MSPT prédit sans modèle calibré.

---

## 5. Experiments

- Un seul changement par expérience.
- Baseline 3 × 10 min, candidate 3 × 10 min, même charge.
- Warmup, ordre randomisé, mêmes bots/monde/seed.
- Confondants affichés : join/leave, backup, GC, update, restart, save.
- Verdict : garder si p95 −5 % et aucune régression > 2 % ; sinon `inconclusif`.
- Rollback : snapshot, confirmation, health check.
- États : scheduled, warmup, running, analyzing, kept, rolled_back, inconclusive, failed, aborted, locked.

---

## 6. Doctor

- Ne note pas l'optimisation ; valide des invariants.
- Statut global : Prêt/Attention/Bloqué/Inconnu.
- **`unknown` n'est jamais `pass`.**
- Chaque check : id, sévérité, statut, explication, preuve (source + date), action, restart.
- Corrections sûres uniquement : GC log, EULA, backup, `view < sim`.
- Pas de « tout corriger » en v1.

Checks : Java vs MC, heap vs cgroup, threads, GC, crash, parse configs, `view >= sim`, clés inconnues, `online-mode`, EULA, disque, `session.lock`, taille monde, backup, sha256, engine/version, mods/plugins, Folia, RCON/MSMP/Query bind, secret MSMP, TLS, ports, RCON/cgroup/PSI/GC/spark/JMX.

---

## 7. Timeline

- Max 4 séries par graphe ; onglets Performance/Ressources/Monde.
- Curseur synchronisé, zoom brush.
- Marqueurs sur canvas, clusters agrégés serveur ; rail + table accessibles.
- Trous visibles, pas d'interpolation.
- URL state `?from=&to=&types=&live=1`.
- Live en pause à la première interaction.
- Clic apply → stats avant/après + plan ; clic crash → rapport.

---

## 8. Tableau de vérité des métriques

| Métrique | Source | Titre | Si absent | Interdit |
| :--- | :--- | :--- | :--- | :--- |
| MSPT p50/p95/p99 | JMX/spark | p95 | « MSPT indisponible » | Dériver d'une moyenne 2 s |
| TPS | RCON | 1 min | `—` | `20.0` par défaut |
| PSI | cgroup v2 | some | « PSI indisponible » | Confondre avec CPU % |
| GC | GC log/JMX | pause % | « GC log désactivé » | Nombre de GC seul |
| Chunks | RCON/scan | total | « scan en cours » | Estimer sans label |
| Entités | RCON/scan | total | « non collecté » | Additionner sans contexte |
| Événements | audit/logs/WS | titre | rail vide | Déduire d'une courbe |
| Preuve | rule catalog | Mesuré/Documenté/Heuristique | « preuve manquante » | Badge sans texte |

**Règles :**

- p95 est le titre ; p50 contexte ; p99/max spikes.
- Toujours fenêtre + nombre d'échantillons.
- spark p50/p95 ; p99 via JMX/agent.
- `—` pour absent, jamais `0`.
- `unknown` jamais vert.

### Seuils indicatifs

| Métrique | Vert | Ambre | Rouge |
| :--- | ---: | ---: | ---: |
| MSPT p95 | < 40 ms | 40–50 | > 50 |
| MSPT p99 | < 50 ms | 50–100 | > 100 |
| TPS 1m | ≥ 19,9 | 19,0–19,9 | < 19,0 |
| PSI some | < 10 % | 10–25 | > 25 |
| PSI full | < 2 % | 2–5 | > 5 |
| GC pause | < 3 % | 3–8 | > 8 |

---

## 9. Svelte 5

- `$state.raw` pour les grands tableaux de télémétrie ; réassigner l'objet complet.
- `$derived.by` pour les calculs, pas de fetch/effet dedans.
- uPlot : créer une fois, `setData` ensuite ; `ResizeObserver` → `requestAnimationFrame`.
- `destroy()` dans le cleanup.
- Pause des charts quand l'onglet est caché ; un seul `setData` au retour.
- `{#each ... (id)}` clés stables.
- `$state.snapshot` avant `fetch`.
- `AbortController` + request id.
- Un seul `wsStore` ; les jobs sont des types de message, pas un second socket.

### Pièges

| Piège | Correctif |
| :--- | :--- |
| `$state` sur 40k points | `$state.raw` + downsampling serveur |
| `$derived` qui trie 500 constats par frame | dépendre de `findings`/filtres |
| `$effect` lecture+écriture | `untrack`, séparer |
| Recréer uPlot | créer par type, `setData` |
| `setData` avec tableau identique | comparer identité/version |
| `content-visibility` sur canvas | réserver la hauteur |

---

## 10. Accessibilité

| Combinaison | Ratio | Verdict |
| :--- | ---: | :--- |
| `--text-primary` #F1F3F9 sur surface | 16,43 | AAA |
| `--text-secondary` #9DA4B9 | 7,33 | AAA |
| `--text-muted` #848CA6 sur active | **4,49** | juste sous AA |
| Axe #7070A0 sur surface | **3,92** | échec AA |

**Corrections :** `--text-muted: #8B94AE` (4,96 sur active), axe `#8A8AB5` (5,54). Vérifier les légendes 11 px.

- Skip link, `aria-current`, focus visible.
- Roving tabindex sur la liste de constats.
- Apply dialog : focus trap, `aria-modal`, Esc interdit pendant apply.
- Graphes : bouton « Tableau » accessible.
- Sliders : flèches/Home/End/PageUp/PageDown, `aria-valuetext`.
- `prefers-reduced-motion` respecté.
- CLS 0 ; polices avec `size-adjust` ; temps relatifs en largeur fixe.

---

## 11. API

Types générés par `ts-rs` :

```rust
#[derive(TS)]
#[ts(export, export_to = "../../frontend/src/lib/api/generated/")]
pub struct Finding { /* ... */ }
```

- `cargo test export_bindings` ; CI `git diff --exit-code`.
- Erreurs RFC 9457 `application/problem+json` : `type`, `title`, `status`, `code`, `detail`, `request_id`, `retryable`, `details`.
- `Idempotency-Key` par intention d'apply ; `If-Match` sur la révision ; `423` si verrou.
- `server_id` dans toutes les URLs/DTOs.
- Backend actuel Axum 0.7 (`:id`) ; ne pas mélanger avec 0.8 (`{id}`).

### Endpoints

`/api/v1/telemetry/current`, `/metrics/query`, `/optimize/analyze`, `/optimize/simulate`, `/optimize/plans`, `/plans/:id/apply`, `/plans/:id/rollback`, `/doctor`, `/experiments`, `/timeline`, `/config`, `/config/diff`.

---

## 12. Tests et budgets

| Type | Outil | Gate |
| :--- | :--- | :--- |
| Unitaires | node:test | 100 % fonctions pures |
| Contrat | ts-rs + fixtures | diff vide |
| Playwright | 5 pages × 9 états | 0 erreur console |
| Clavier | Playwright | apply complet sans souris |
| A11y | axe-core | 0 critical/serious |
| Visuel | screenshots 1440/1280/200 % | 0,1 % |
| Chaos | 500/409/423/429/offline/WS drop | états corrects |
| Perf | PerformanceObserver | 0 long task > 50 ms |
| Bundle | script | ≤ 20 preloads, ≤ 200 Ko gzip |
| Lighthouse | LHCI | LCP < 1,5 s, CLS 0, TBT < 200 ms |

---

## 13. Priorités

**P0 :**

1. Contrat télémétrie (MSPT/PSI/GC/chunks/entités).
2. Machine à états apply/rollback + idempotence + verrous + audit.
3. Doctor avec `unknown`.
4. Supprimer `expected_tps_gain`.
5. Contrastes + tableaux accessibles.

**P1 :** Optimize, Experiments, Timeline, What-if, Dashboard.

**P2 :** icônes regroupées, fonts self-host, images, précompression/cache, lazy-load Timeline/uPlot.

---

## 14. Sources

- `design.md`, blueprint, `frontend/src`, `frontend/build`.
- Svelte 5 `$state.raw`, `$derived.by` (Context7).
- SvelteKit `adapter-static`, preload (Context7).
- uPlot `setData`/`setSize`/`destroy` (Context7).
- ts-rs `#[ts(export)]`, `TS_RS_EXPORT_DIR`, `TS_RS_LARGE_INT`.
- Calagopus, OPanel, Pelican, Crafty, Saki (docs publiques).
