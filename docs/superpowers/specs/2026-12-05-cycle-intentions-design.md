# ChiPanel : cycles et intentions

## Décision

Présenter d'abord la situation réelle du serveur, puis les actions disponibles pour
la tâche de l'utilisateur. La couleur et les formes peuvent évoluer au-delà de
la charte sombre Double-Bezel actuelle, avec une identité professionnelle,
colorée et confortable. Les informations de statut restent lisibles sans couleur
et aucune animation décorative permanente n'est ajoutée.

La direction et l'adaptation ciblée des prescriptions visuelles de `design.md`,
`PRODUCT.md` et `AGENTS.md` ont été autorisées. Les contraintes de sécurité,
d'accessibilité, de performance, les raccourcis et les contrats API restent en
vigueur. Les modifications précises des documents suivront les décisions visuelles
effectivement mises en œuvre ; cette note ne modifie pas elle-même ces contrats.

## Observations de référence

- Dans un aperçu isolé sans socket de jeu, le tableau de bord affiche
  simultanément « En veille », « Hors ligne », « Arrêté » et « état inconnu ».
- L'assistant redirige après des échecs des requêtes moteur, mode et démarrage.
  Les choix de jeu et de mémoire ne sont pas transmis par ce parcours.
- Le menu mobile fermé conserve des liens dans l'ordre de tabulation ; le bouton
  d'affichage du mot de passe mesure 32 × 32 px à 390 px de largeur.
- Les exports mclo.gs n'appliquent pas le caviardage promis par le HUD.
- La référence frontend mesurée avant intervention donne 0 erreur et
  75 avertissements à `npm run check` ; `npm run build` réussit.

Ces observations ne prouvent pas le comportement d'un serveur réel ni la
conformité globale de l'interface.

## Réalisation

1. **Fiabilité et sécurité.** Arrêter l'assistant lorsqu'une opération requise
   échoue ; ne pas présenter comme appliquées des options que le backend ne prend
   pas en charge. Identifier explicitement les changements potentiellement
   dangereux pour un monde existant. Ne pas promettre l'anonymisation d'un export
   tant qu'elle n'est pas vérifiée. Toute garantie de sauvegarde ou modification
   de contrat backend demande une décision distincte.
2. **États et accès.** Distinguer mode demandé, état observé et indisponibilité ;
   ne pas déduire une veille ou un arrêt à partir d'une donnée absente. Réparer
   les obstacles clavier et tactiles confirmés, sans retirer les raccourcis.
3. **Interface.** Recomposer le tableau de bord autour de la situation actuelle
   et des intentions possibles. Les détails experts restent accessibles. Utiliser
   les composants et tokens Svelte existants ; aucune bibliothèque, aucun asset
   généré et aucune métrique fictive ne sont ajoutés. Une chronologie n'est
   envisagée que si les événements nécessaires existent et sont fiables.
4. **Propagation.** Adapter les composants communs et les parcours affectés par
   les défauts constatés, sans retirer d'actions réelles. Toute évolution des
   prescriptions normatives sera limitée aux décisions visuelles réellement
   retenues et restera cohérente entre les trois documents.

## Vérification

Comparer les captures avant et après sur desktop et mobile, dans les deux modes,
et exercer les états d'erreur, de chargement, de vide et de déconnexion
accessibles. Vérifier clavier, tailles tactiles, contraste et mouvement réduit.
Répéter `npm run check` et `npm run build`, ajouter des tests de régression pour
les comportements modifiés et distinguer les défauts préexistants. Un aperçu
isolé ne suffit pas à valider le cycle réel d'un serveur ou les sauvegardes ;
ces limites restent explicitement signalées.
