---
name: Astryx pour Svelte
description: Adapte les principes de design et les patterns d'Astryx aux composants Svelte de ChiPanel, sans installer React ni prétendre porter sa bibliothèque.
---

# Astryx pour Svelte

Astryx de Meta est un design system React, pas une bibliothèque Svelte. Ici, s'en servir comme référence de conception et non comme dépendance ou portage officiel.

1. Lire `AGENTS.md`, `PRODUCT.md`, `design.md`, et les primitives existantes dans `frontend/src/lib/components/ui/`.
2. Identifier le besoin utilisateur, l'état réel et les interactions avant de choisir un pattern : navigation, formulaire, assistant, liste, tableau ou détail.
3. Consulter au besoin la documentation officielle d'Astryx : https://astryx.atmeta.com/ et https://github.com/meta/astryx. Vérifier le pattern précis avant d'en attribuer le comportement à Astryx.
4. Appliquer les principes documentés : fondations partagées, composition, conventions compréhensibles, personnalisation par tokens et validation par mesure. Privilégier les composants Svelte déjà présents.
5. Vérifier interactions, états de chargement, erreur, vide, focus et clavier. Utiliser les tokens du projet et préserver les contrats fonctionnels existants.
6. Documenter les divergences et ne jamais importer des composants React, installer des dépendances ou exécuter `astryx init` sans demande et validation explicites.

Ce guide est une adaptation indépendante pour ChiPanel, pas un port officiel ni une implémentation complète d'Astryx. Les futures modifications visuelles attendent une direction validée et le traitement des contradictions avec `design.md`.
