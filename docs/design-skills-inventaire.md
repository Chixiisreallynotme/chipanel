# Inventaire des compétences design pour ChiPanel

Cet inventaire porte sur les skills design identifiés dans le catalogue OpenCode et sur les dépôts explicitement demandés. Les notes sont des jugements de pertinence pour ChiPanel, pas des mesures de qualité intrinsèque. Les descriptions des skills sont une première source de tri : elles ne constituent pas une lecture approfondie de chaque référence ou script.

## Sélection pour le workflow

| Skill | Pertinence / 5 | Usage dans le prompt |
|---|---:|---|
| `chipanel-design` | 5 | Oui, point d'entrée qui charge les autres selon les besoins |
| `brainstorming` | 5 | Oui, direction et validation utilisateur |
| `adhd` | 5 | Oui, exploration divergente réellement isolée puis critique |
| `antialgorithm` | 5 | Oui, originalité ancrée dans le produit |
| `antislop` | 5 | Oui, filtre pendant le travail et revue |
| `antislop-ui` | 5 | Oui, qualité de l'interface |
| `antislop-human` | 5 | Oui, accessibilité et interactions |
| `antislop-layoutmobile` | 5 | Oui, adaptation aux écrans |
| `antislop-copywriting` | 4 | Conditionnel, libellés et messages |
| `unslop` | 5 | Oui, analyse d'une interface existante et passes ciblées |
| `hallmark` | 3 | Conditionnel, audit/redesign explicitement nommé ; attention aux règles orientées landing pages |
| `astryx-svelte` | 4 | Oui, principes et patterns adaptés sans React |
| `astryx` | 2 | Référence seulement : composants React incompatibles directement avec Svelte |
| `visual-qa` | 4 | Conditionnel, mesures et inspection visuelle si les outils fonctionnent |
| `design-taste-frontend` | 3 | Référence conditionnelle : davantage orienté sites vitrines que console d'administration |
| `redesign-existing-projects` | 3 | Non par défaut, recouvrement avec unslop |
| `make-interfaces-feel-better` | 4 | Optionnel, finition des contrôles |
| `high-end-visual-design` | 2 | Non par défaut, règles esthétiques imposées en tension avec la DA à créer |
| `minimalist-ui` | 2 | Non par défaut, esthétique prédéfinie |
| `industrial-brutalist-ui` | 1 | Non, direction esthétique non demandée |
| `awesome-design-md` | 2 | Non par défaut, éviter de copier une marque |
| `stitch-design-taste` | 2 | Non par défaut, outil et motion non nécessaires |
| `gpt-taste` | 1 | Non, conventions de landing page et animations imposées |
| `image-to-code` | 2 | Non par défaut, ne pas inventer une référence graphique sans accord |
| `imagegen-frontend-mobile` | 2 | Optionnel si l'utilisateur demande explicitement des maquettes générées |
| `imagegen-frontend-web` | 1 | Non, orienté sections de landing page |
| `landing-page-design` | 1 | Non, ChiPanel est une application et non une landing page |
| `landing-page-optimization` | 1 | Non, conversion marketing hors périmètre |
| `game-ui-design` | 2 | Référence ponctuelle pour la lisibilité, ChiPanel n'est pas un HUD de jeu |
| `game-ui-ux` | 2 | Référence ponctuelle, mêmes limites |
| `animation-micro-interaction-pack` | 3 | Optionnel, doublon partiel des skills Emil |
| `motion-ui` | 1 | Non, orienté React/Next plutôt que Svelte |
| `micro-interactions` | 3 | Optionnel, doublon partiel de `emil-design-eng` |
| `apple-design` | 2 | Optionnel, ne pas imposer une esthétique Apple |

## Collection Emil Kowalski : installation locale complète

La collection a été copiée dans `.opencode/skills/` depuis le commit indiqué ci-dessous. « Oui » signifie utile au prompt, « conditionnel » signifie à charger seulement si le cas apparaît.

| Skill | / 5 | Prompt |
|---|---:|---|
| `emil-design-eng` | 5 | Oui, interactions et finitions |
| `animate` | 5 | Oui, animation justifiée |
| `animation-performance` | 5 | Oui, coût et fluidité |
| `review-animations` | 5 | Oui, revue des animations |
| `improve-animations` | 4 | Conditionnel, audit motion global en lecture seule |
| `find-animation-opportunities` | 4 | Oui, mouvement utile et exclusions |
| `remove-animations` | 4 | Conditionnel, suppression de mouvement nuisible |
| `choreograph` | 4 | Conditionnel, transitions multiéléments |
| `fix-layout-shift` | 5 | Oui si des déplacements sont observés |
| `break-ui` | 5 | Oui, données et états limites |
| `mobile-native` | 4 | Oui pour la navigation tactile |
| `gestures` | 3 | Conditionnel, uniquement si un geste est réellement nécessaire |
| `animation-vocabulary` | 3 | Conditionnel, préciser un mouvement |
| `prototype` | 4 | Conditionnel, comparaison de pistes avec accord |
| `learn-taste` | 3 | Conditionnel, consigner les décisions validées sans créer une seconde charte |
| `ask-emil` | 3 | Optionnel, aiguillage |
| `pick-ui-library` | 2 | Non par défaut, bibliothèque supplémentaire soumise à accord |
| `apple-design` | 2 | Non par défaut, esthétique spécifique |
| `animate-expo` | 1 | Non, React Native/Expo hors périmètre |
| `ask-sonner` | 1 | Non, bibliothèque React non présente |
| `write-swift` | 1 | Non, Swift hors périmètre actuel |

Les éléments non retenus restent installés ; l'allowlist détermine leur visibilité dans ChiPanel. Les installations globales ne sont pas modifiées.

## Provenance et limites

| Source | Révision installée | Licence |
|---|---|---|
| https://github.com/emilkowalski/skills | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT, voir `.opencode/skills/EMIL-LICENSE.txt` |
| https://github.com/Nutlope/hallmark | `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` | MIT, voir le dossier du skill |
| https://github.com/heydamir/unslop | `8091f22aaf303843caf45528541f746b4767e3de` | CC BY 4.0, crédit Damir Sokolovsky et lien au dépôt conservés dans le skill |
| https://github.com/mankidev/antialgorithm | `573a3f0d07f40d5ed36ca72d6e36a3149e4edd59` | MIT, voir le dossier du skill |
| https://github.com/UditAkhourii/adhd | `2323530f91cf9e2a490ba6c77bf6c34fbdb402dc` | MIT, voir le dossier du skill |
| https://github.com/meta/astryx | Documentation publique consultée | MIT ; `astryx-svelte` est une adaptation de principes, pas un port du code |

Les scripts et services optionnels de ces projets n'ont pas été audités de manière exhaustive ni exécutés. ADHD nécessite réellement plusieurs agents isolés ; son package Node et ses éventuelles dépendances ne sont pas installés. Les règles marketing de certains skills ne doivent pas être appliquées mécaniquement à une console opérationnelle.
