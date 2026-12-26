# Sommaire de la documentation

[← Retour au README](../README.md)

Chaque document est décrit en une ligne. Un document ajouté, renommé ou supprimé se reporte ici.

## Table des matières

1. [Je cherche…](#1-je-cherche)
2. [Le jeu](#2-le-jeu)
   - [Règles et contenu](#21-règles-et-contenu) · [Plans de gameplay](#22-plans-de-gameplay)
3. [Le code](#3-le-code)
   - [Vue d'ensemble](#31-vue-densemble) · [Noyaux partagés](#32-noyaux-partagés) · [Emploi](#33-emploi) · [Logement](#34-logement) · [Approvisionnement](#35-approvisionnement) · [Autres domaines](#36-autres-domaines) · [Plans d'architecture et d'interface](#37-plans-darchitecture-et-dinterface)
4. [Serveur et hébergement](#4-serveur-et-hébergement)
5. [Performance](#5-performance)
6. [Multijoueur](#6-multijoueur)
7. [Bugs et tests](#7-bugs-et-tests)
8. [Inspirations, sources, pages légales](#8-inspirations-sources-pages-légales)
9. [Archives](#9-archives)

## 1. Je cherche…

| Question | Document |
|---|---|
| Comment joue-t-on ? | [Manuel du joueur](gameplay/game_vision.md) |
| Comment lancer ou publier le serveur ? | [Le serveur](server/server.md#les-commandes-de-tous-les-jours) |
| Pourquoi ce choix de sécurité ? | [Les choix et leurs raisons](server/server.md#les-choix-et-leurs-raisons) |
| Que reste-t-il pour la mise en ligne ? | [Plan de mise en ligne](plan/server.plan.md) |
| Où est écrite telle donnée ? | [Source de vérité](plan/SOURCE_OF_TRUTH.md) |
| Quelles règles le code doit-il respecter ? | [Règles du projet](../CLAUDE.md) |

## 2. Le jeu

### 2.1 Règles et contenu

| Document | Ce qu'on y trouve |
|---|---|
| [Manuel du joueur](gameplay/game_vision.md) | Les règles, la boucle de jeu, les bâtiments et l'économie |
| [Catalogue des bâtiments](gameplay/buildings.md) | Notes de jeu sur les bâtiments et les assets |
| [Calendrier des cultures](gameplay/CALENDRIER_DES_CULTURES.md) | Ce qui doit rester concordant entre récoltes, achats et conservation |
| [Constellation de hameaux](gameplay/multiple_hamlet.md) | Le système à plusieurs hameaux |
| [Proposition sur les maisons](gameplay/proposal.md) | Une proposition : trois types de maisons sans hiérarchie |
| [Les employés](features/EMPLOYEES_FEATURE.md) | Les données d'emploi d'un bâtiment (en anglais) |
| [Le moulin à vent](features/WINDMILL_FEATURE.md) | La collecte des restes de récolte en décembre (en anglais) |

### 2.2 Plans de gameplay

L'état vient de l'en-tête du document ou de ce que décrivent les [règles du projet](../CLAUDE.md). Il n'a pas été vérifié dans le code.

| Plan | Sujet | État |
|---|---|---|
| [Chantiers, fondateurs et terre](gameplay/PLAN_CONSTRUCTION_SITES.md) | Construire avec des ouvriers et des biens, partir sans maison | rien de construit |
| [Relations commerciales](gameplay/PLAN_TRADE_RELATIONS.md) | Personnalités, satisfaction, contrats, embargos | en partie |
| [La monnaie et les banques](gameplay/PLAN_BANK_MONEY.md) | États, banque centrale fédérale, dépôts | construit |
| [Qui possède quoi](gameplay/PLAN_OWNERSHIP.md) | Actionnaires, prêteurs, patrimoine | état des lieux |
| [De la tente à la maison](gameplay/TENTS_AND_HOUSES.md) | Tentes, SCI, prêt immobilier, arrivants riches | construit, pas encore joué |
| [Solidité et effondrement](gameplay/PLAN_COLLAPSE.md) | Usure des bâtiments non entretenus | construit |
| [Les crises](gameplay/PLAN_CRISES.md) | Climat, offre et demande, cours mondiaux | fondations construites, pas les scénarios |
| [Imports, prix et capital](gameplay/PLAN_IMPORTS_PRICES_CAPITAL.md) | Chaîne des prix et fonds des entreprises | phases 1 à 3 construites, 4 en partie (en anglais) |
| [Niveaux, eau et énergie](gameplay/PLAN_LEVELS_WATER_ENERGY.md) | L'échelle des maisons et la barre d'outils | construit |
| [Les salaires](gameplay/PLAN_WAGES.md) | Paie, cotisations, déficit (en anglais) | construit |
| [Alignement de la comptabilité](gameplay/PLAN_ACCOUNTING_ALIGNMENT.md) | Suivre la vraie comptabilité : journal, bilan, résultat | en cours à l'écriture |
| [Dettes et faillite](gameplay/PLAN_BANKRUPTCY_PAYABLES.md) | Dettes d'exploitation puis liquidation | non indiqué |
| [Démolition et liquidation](gameplay/PLAN_DEMOLITION_LIQUIDATION.md) | Fermer les comptes d'un bâtiment démoli | première tranche construite |
| [Santé](plan/health.plan.md) | Maladie, mortalité, pollution | tranches et étape 2 faites |
| [Assurances et mutuelles](plan/assurances.plan.md) | Compagnies en concurrence | première tranche faite |
| [Passer par l'habitant](plan/passbycitizen.plan.md) | L'habitant devient un acteur du jeu | fait |
| [Prix du marché et péremption](plan/PLAN_MARCHE_PRIX_PEREMPTION.md) | Achats du marché et budget | étapes 1 et 2 |
| [Reprise de l'économie](plan/ECONOMIE_REPRISE.md) | Principes du règlement mensuel, des achats et de l'impôt | document de reprise |
| [Cartes stratégiques](gameplay/map_pages.plan.md) | Pages monde et hameaux en hexagones | premières étapes livrées |
| [Constellation de hameaux](gameplay/multiple_hamlet.plan.md) | Voyage et persistance entre hameaux | en cours à l'écriture |
| [Nouvelles et dépêches](../src/contexts/intelligence/docs/gameplay.plan.md) | Conception des dépêches | conception |

## 3. Le code

### 3.1 Vue d'ensemble

| Document | Ce qu'on y trouve |
|---|---|
| [Règles du projet](../CLAUDE.md) | Les règles impératives : comptabilité, calendrier, interface, sécurité |
| [Source de vérité](plan/SOURCE_OF_TRUTH.md) | Ce que le code fait et la cible, donnée par donnée |
| [L'organisation du code](../src/README.md) | Présentation de `src/` |
| [Le moteur](../src/engine/README.md) | La couche technique : entités et composants |
| [L'infrastructure](../src/infrastructure/README.md) | Le technique partagé entre domaines |
| [Styles des fenêtres](../src/presentation/dom/styles/modals/README.md) | L'organisation du CSS des fenêtres (en anglais) |

### 3.2 Noyaux partagés

| Document | Ce qu'on y trouve |
|---|---|
| [Catalogue des bâtiments](../src/shared/building-catalog/README.md) | La source des faits par type de bâtiment |
| [Identité des bâtiments](../src/shared/building-identity/README.md) | Les identifiants communs à tous les domaines |
| [Population](../src/shared/population/README.md) | Le vocabulaire du statut des citoyens (en anglais) |
| [Conception du noyau population](architecture/shared-kernel-population.md) | Pourquoi ce noyau a été créé |
| [Compétences, devoirs et droits](architecture/citizen-skills-duties-rights.md) | Le modèle du statut d'un citoyen |
| [Vocabulaire des compétences](architecture/skill-catalog-vocabulary.md) | Comment les catalogues se répondent sur les compétences |

### 3.3 Emploi

| Document | Ce qu'on y trouve |
|---|---|
| [Présentation du domaine](../src/contexts/employment/README.md) | La répartition des travailleurs (en anglais) |
| [Règles](../src/contexts/employment/docs/rules.md) | La règle détaillée : population, chômage, postes |
| [Vue d'ensemble de la règle](../src/contexts/employment/docs/univers.md) | La version courte de la règle |
| [Frontières](../src/contexts/employment/docs/boundaries.md) | Les liens avec le logement et l'approvisionnement (en anglais) |
| [Écran](../src/contexts/employment/docs/presentation.md) | Comment les chiffres d'emploi arrivent à l'écran |
| [Notes d'architecture](../src/contexts/employment/docs/refactor.md) | L'historique du découpage |

### 3.4 Logement

| Document | Ce qu'on y trouve |
|---|---|
| [Présentation du domaine](../src/contexts/housing/README.md) | Population, croissance, évolution des maisons (en anglais) |
| [Population de la ville](../src/contexts/housing/docs/city-population-summary.md) | Le nombre d'habitants (en anglais) |
| [Affamés](../src/contexts/housing/docs/famished-population.md) | Les habitants non nourris (en anglais) |
| [Réserves de vivres](../src/contexts/housing/docs/food-affluence.md) | Les vivres d'une maison face à ses besoins (en anglais) |
| [Couverture par les services](../src/contexts/housing/docs/service-coverage.md) | L'exigence de service, en partie remplacée (en anglais) |
| [Notes d'architecture](../src/contexts/housing/docs/refactor.md) | La vision et ce qui est fait (en anglais) |

### 3.5 Approvisionnement

| Document | Ce qu'on y trouve |
|---|---|
| [Présentation du domaine](../src/contexts/supply/README.md) | Stocks, flux et consommation (en anglais) |
| [Ordres de stockage](../src/contexts/supply/docs/storage-orders.md) | Priorités, plafonds et surplus d’un entrepôt, et pourquoi |
| [Souhaits](../src/contexts/supply/docs/wish.md) | La cible voulue pour la chaîne alimentaire |
| [Historique des bugs](../src/contexts/supply/docs/history.md) | Symptôme, cause et correctif (en anglais) |
| [Verrou de période](../src/contexts/supply/docs/period-lock-catalog-refactor.md) | La refonte qui a précédé la couverture par les services (en anglais) |
| [Notes d'architecture](../src/contexts/supply/docs/refactor.md) | La vision et ce qui est fait (en anglais) |

### 3.6 Autres domaines

| Document | Ce qu'on y trouve |
|---|---|
| [Comptabilité : contributions](../src/contexts/accounting/docs/contributions.md) | La charge qui paie une dépêche |
| [Parcelles](../src/contexts/parcels/README.md) | Occupation de la grille, routes et desserte |
| [Parcelles : identité](../src/contexts/parcels/docs/identity.md) | Renvoi vers le noyau d'identité |
| [Dépêches : présentation](../src/contexts/intelligence/README.md) | Le bulletin d'information de la ville |
| [Dépêches : frontières](../src/contexts/intelligence/docs/boundaries.md) | Les liens avec les autres domaines |
| [Tutoriel](../src/contexts/gameplay/docs/tutorial.md) | Le script du tutoriel et la règle qui l'avance (en anglais) |
| [Carte du monde](../src/contexts/geography/docs/world-map.md) | La carte indépendante du moteur de rendu (en anglais) |

### 3.7 Plans d'architecture et d'interface

| Plan | Sujet | État selon l'en-tête |
|---|---|---|
| [Clean Architecture](plan/plan_ca.md) | Sortir de la couche intermédiaire héritée | cap opérationnel |
| [Câblage par cas d'usage](architecture/plan_use_case_wiring.md) | La suite du précédent | non indiqué |
| [Refonte de l'interface](plan/refactor_ui.md) | Noms et découpage du code d'interface | non indiqué |
| [Terrain](plan/tarrain_plan.md) | Une seule tuile d'herbe pour commencer (en anglais) | non indiqué |
| [Éditeur de nature](editor/nature-editor-plan.md) | Le mode éditeur | en partie en place |
| [Accessibilité clavier](plan/accessibility.md) | Les comportements clavier attendus | référence |
| [Analyse des améliorations](plan/IMPROVEMENTS_ANALYSIS.md) | Idées tirées d'un autre projet (en anglais) | analyse |
| [À faire plus tard](plan/task_todo.md) | Petites tâches et points à surveiller (en anglais) | liste ouverte |

## 4. Serveur et hébergement

| Document | Ce qu'on y trouve |
|---|---|
| [Le serveur](server/server.md) | [Commandes](server/server.md#les-commandes-de-tous-les-jours) · [modes](server/server.md#changer-de-mode) · [différences avec un site classique](server/server.md#ce-qui-change-par-rapport-à-un-site-classique) · [installation sur un VPS](server/server.md#installer-le-serveur-sur-un-vps) · [sécurité](server/server.md#la-connexion-et-sa-sécurité) · [choix](server/server.md#les-choix-et-leurs-raisons) |
| [Plan de mise en ligne](plan/server.plan.md) | Où on en est et ce qu'il reste à faire |
| [Plan de l'application de bureau](plan/desktop.plan.md) | Jouer sans navigateur ni connexion : Linux, puis Windows et Steam. Rien de construit |
| [Plan de déploiement du jeu](deploy.plan.md) | La première mise en ligne sur un VPS OVHcloud, écrite avant le serveur |
| [Politique de sécurité](../SECURITY.md) | Signaler une faille (en anglais) |
| [Dépendances](security/dependencies.md) | Failles des paquets : marche à suivre, choix et failles acceptées |

## 5. Performance

| Document | Ce qu'on y trouve |
|---|---|
| [La simulation en Rust](plan/perf.language.plan.md) | Le plan de la migration et ses étapes |
| [La performance par le gameplay](plan/perf.gameplay.plan.md) | Réduire le travail à faire |
| [Performance du tick](plan/upgrade_perf_oct25.md) | Les mesures d'un jour de jeu |
| [Fluidité de l'affichage](plan/performance.plan.md) | Appels de rendu et bâtiments en retard |
| [Mise à jour incrémentale de la scène](plan/scene-update-incremental.plan.md) | Ne plus redessiner toute la ville à chaque pose |
| [Three.js et WebGL](optimization/OPTIMISATION_THREEJS_WEBGL.md) | Guide d'optimisation du rendu |
| [Accès routier](optimization/road_access.md) | Calculer la desserte d'un bâtiment |
| [Rust/WASM et modes de jeu](architecture/RUST_WASM_ET_MODES_DE_JEU.md) | La réflexion qui a précédé le serveur |

## 6. Multijoueur

Ces documents décrivent une **ancienne tentative**, sans rapport avec le serveur Rust.

| Document | Ce qu'on y trouve |
|---|---|
| [Architecture](architecture/MULTIPLAYER_ARCHITECTURE.md) | Pourquoi et comment un serveur à deux joueurs |
| [Intégration](architecture/INTEGRATION_MULTIPLAYER.md) | L'installation de ce serveur |
| [Tests](testing/TEST_MULTIPLAYER.md) | Essayer avec deux navigateurs |
| [Héberger le WebSocket](hosting/HOSTING_WEBSOCKET.md) | Les options d'hébergement |
| [Vercel et Ably](hosting/HOSTING_VERCEL_ABLY.md) | L'option par service de relais |

## 7. Bugs et tests

### 7.1 Bugs corrigés

| Document | Symptôme |
|---|---|
| [Achats des maisons](bugs/achats-des-maisons-vente-et-tva-jamais-ecrites.md) | Ni la vente du vendeur ni la TVA n'étaient écrites |
| [TVA à zéro](bugs/ecriture-de-zero-tva-bloque-le-mois.md) | Le règlement du mois bloquait |
| [Lignes sans identifiant](bugs/lot-du-mois-lignes-sans-identifiant.md) | La trésorerie refusait de se lire |
| [Migration UUID](bugs/uuid-snapshot-voisinage-acces-routier.md) | Voisinage et accès routier cassés |

### 7.2 Tests

| Document | Ce qu'on y trouve |
|---|---|
| [État des tests](../tests/README.md) | Ce qui fonctionne |
| [Tests à écrire](../tests/test.md) | Ce qui manque et les difficultés |
| [Complexité des services](../tests/SERVICES_COMPLEXITY.md) | Quoi tester en premier |
| [Performance](testing/TEST_PERFORMANCE.md) | Mesurer les gains |
| [Mode de test WebGL](testing/WEBGL_TEST_MODE.md) | Simuler une machine limitée |
| [Avertissements de la console](gameplay/console.warn.md) | Un relevé brut d'assets manquants |

## 8. Inspirations, sources, pages légales

| Document | Ce qu'on y trouve |
|---|---|
| [Caesar III](inspirations/caesar3.md) | Comparaison et feuille de route |
| [Kingdom and Castles](inspirations/kingdom_and_castles.md) | Les mécanismes intéressants |
| [Pharaoh](inspirations/pharaoh.md), [SimCity](inspirations/simcity.md), [Civilization V](inspirations/civ5.md) | Fichiers vides pour l'instant |
| [Sources des icônes](sources/sources.md) | Les attributions |
| [Crédits](../src/credits.md) | Les crédits du jeu |
| [Mentions légales](../src/mentions-legales.md) · [Confidentialité](../src/politique-de-confidentialite.md) · [Conditions d'utilisation](../src/conditions-generales-utilisation.md) | Les pages légales |

## 9. Archives

Ces documents **ne décrivent plus le code**.

| Document | Sujet |
|---|---|
| [Données financières](archive/docs_FINANCIAL_DATA_SOURCE_OF_TRUTH.md) | L'ancienne source de vérité financière |
| [JournalManager](archive/docs_JOURNAL_MANAGER_REFACTORING.md) | L'extraction d'une ancienne classe |
| [Flux net](archive/docs_NETFLOW_CALCULATION.md) | L'ancien calcul du flux net |
| [Architecture](archive/src_archi.md) · [autre version](archive/src_archi.claude.md) | L'ancien cap de refonte |
| [Session enregistrée](archive/src_archi2.md) | La copie d'une session de terminal |
| [Comptabilité](archive/src_contexts_accounting_README.md) · [notes](archive/src_contexts_accounting_docs_refactor.md) | La première spécification comptable |
