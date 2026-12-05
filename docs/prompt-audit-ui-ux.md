# Prompt OpenCode : audit et refonte UI/UX de ChiPanel

À lancer depuis la racine du dépôt, dans une nouvelle session OpenCode.

```text
Tu es responsable de l'audit et de l'amélioration de l'interface de ChiPanel. Utilise @chipanel-design comme point d'entrée ; charge les skills appropriés à chaque étape et suis leurs procédures, en tenant compte de leurs limites et des éventuels conflits entre eux.

## Mission

Audite l'ensemble de l'expérience sur deux axes complémentaires :

1. UI : direction artistique, hiérarchie, couleurs, lisibilité, cohérence, composants, états, responsive, accessibilité, mouvement et performance.
2. UX : compréhension, navigation, charge cognitive, parcours, feedback, erreurs, autonomie et efficacité des utilisateurs novices comme experts.

Ensuite, corrige les problèmes constatés et vérifiables, en préservant les fonctionnalités réelles. Appuie tes décisions sur l'observation du produit et sur les skills, pas sur une liste esthétique imposée d'avance.

## Contexte produit et intention

ChiPanel est un panneau de gestion de serveurs de jeux, notamment Minecraft, construit en SvelteKit/Svelte 5 avec un backend Rust. Il doit rester léger et utile aussi bien à une personne qui découvre l'hébergement qu'à une personne experte qui veut tout configurer efficacement.

La nouvelle direction souhaitée est professionnelle, colorée mais confortable pour les yeux, vivante et presque organique, sans animation décorative permanente ni surcharge. Explorer un hybride de deux idées : rendre lisibles les cycles réels du serveur et organiser les parcours autour des intentions de l'utilisateur. Une chronologie est une piste secondaire uniquement si les données nécessaires existent réellement.

Cette intention est un point de départ, pas une palette ni une maquette imposée. L'utilisateur veut pouvoir explorer une nouvelle DA, y compris au-delà du dark actuel, tout en préservant l'accessibilité et les contraintes de performance.

Commence par lire `AGENTS.md`, `PRODUCT.md`, `design.md`, `CLAUDE.md`, les documents utiles de `docs/`, `docs/design-skills-inventaire.md` et le frontend existant. Identifie les écarts entre la nouvelle intention et les règles visuelles en vigueur. `design.md`, `PRODUCT.md` et `AGENTS.md` contiennent actuellement des prescriptions sombres et Double-Bezel : ne les ignore pas silencieusement et ne modifie aucun contrat normatif sans accord explicite.

## Déroulement et garde-fous

- Utilise `brainstorming`, `antialgorithm` et `adhd` pour explorer plusieurs directions réellement distinctes ; ADHD nécessite de vraies branches isolées si elles sont autorisées et disponibles. Ne simule pas leur exécution. Présente les compromis et fais valider la direction avant les modifications visuelles. Si les agents sont indisponibles, dis-le et propose un autre processus au lieu de prétendre avoir exécuté ADHD.
- Applique `antislop` pendant la conception et la réalisation, puis en revue. Utilise `unslop`, `hallmark` en mode audit ou redesign explicitement demandé, les compétences d'Emil et `astryx-svelte` quand elles sont pertinentes. Ces compétences sont des instruments, pas une obligation d'appliquer des règles de landing page à un panneau d'administration. Résous leurs contradictions avec l'utilisateur.
- Audite les parcours existants et leurs états réels : chargement, vide, déconnexion, veille, incident et erreurs. Distingue données observées, déductions et inconnues. N'invente ni métrique, ni action, ni état serveur, ni lien de causalité.
- Préserve les contrats backend, la sécurité, les commandes et raccourcis utiles, la télémétrie réelle et l'accès expert. Respecte les permissions du workspace ; ne révèle aucun secret. Pas d'installation de dépendance, de service externe, d'asset généré, ni de suppression majeure sans validation préalable.
- Pour la réalisation, privilégie Svelte, les primitives et les tokens existants ; Astryx est une référence de patterns, pas un port React. Préserve l'accessibilité clavier et tactile, le contraste, le zoom et `prefers-reduced-motion`. Toute animation doit avoir une raison et un coût mesurable.
- Établis une référence avant changements : état Git, commandes de vérification appropriées, captures et mesures réelles quand l'environnement le permet. Exerce les parcours aux tailles desktop et mobile et dans les deux modes utilisateur ; teste aussi les états limites pertinents. Ne prétends pas avoir vérifié ce qui est inaccessible.
- Hiérarchise les problèmes par sévérité et impact, puis corrige-les par ensembles cohérents après validation de la DA. Compare avant/après, relance les vérifications pertinentes, et signale précisément tout échec, blocage ou dette restante. N'utilise pas une baseline historique comme preuve d'un état actuel : mesure-la.
- Si une action présente un risque de perte de données, un changement d'API, un déploiement, un coût externe ou une contradiction de règles, arrête-toi et demande une décision via l'outil de questions.

## Résultat attendu

Présente d'abord les constats UI et UX avec preuves et priorités, les pistes de DA et leurs compromis, puis attends la validation de la direction et du plan. Après validation, réalise les corrections et fournis un bilan des changements, preuves de vérification, problèmes restants et limites. Ne déclare pas « terminé » si une partie demandée ne peut pas être vérifiée ou réalisée.
```

Ce prompt donne accès à un agent capable de modifier le dépôt. Vérifier la portée et les arrêts prévus avant de le lancer.
