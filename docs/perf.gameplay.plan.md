# Plan : la performance par le gameplay

Statut : **plan, rien n'est fait** (écrit le 2026-12-17). Les points marqués **À trancher** attendent une décision du joueur-concepteur.
Plan jumeau : `perf.language.plan.md` (le serveur en Rust). Les deux se complètent : celui-ci réduit le travail à faire, l'autre
le fait aller plus vite. **Celui-ci passe en premier**, parce qu'un travail évité coûte zéro dans n'importe quel langage.

Sources de mesure : `plan/upgrade_perf_oct25.md` (sections 2 bis à 2 octies), `plan/performance.plan.md` (§2, la pause de construction),
`architecture/RUST_WASM_ET_MODES_DE_JEU.md`.

## 1. Le problème, en chiffres déjà mesurés

Un jour de jeu coûte environ **1,7 s** sur la ville du prefab `anoria-tour-107` (mode dev, DevTools ouverts ; les proportions comptent plus que les
valeurs absolues) :

| Poste | Coût typique par jour | Nature |
|---|---|---|
| `scene.update` (deux appels) | 750 à 1 000 ms | présentation, relectures de la base |
| ECS (`supply.monthlyResourceCycle` ~177 ms, `housing.evolution` ~93 ms, `employment.redistribute` ~52 ms) | 400 à 550 ms | simulation |
| HUD | ~255 ms | présentation, recalculé même sans changement |
| Règlement de fin de mois (`budget`) | ~460 ms, une fois par mois | comptabilité |

Deux faits dominent :

1. **Le coût d'un jour double en une centaine de jours** (1,15 s à 2,28 s), pour une ville qui passe de 15 à 70 bâtiments. Il croît avec la
   ville et avec l'historique, pas avec le temps réel.
2. **Le calcul pur est petit ; le temps part en lectures et écritures de la base** (`DistributeCityWorkers` : 0,2 ms de calcul, ~50 ms d'I/O ;
   le cycle d'approvisionnement : ~700 opérations IndexedDB par jour avant l'unité de travail).

Conséquence pour ce plan : le levier du gameplay est de **faire moins de choses, moins souvent, pour moins d'entités**, et de ne montrer au joueur
que ce qu'il regarde. Chaque levier ci-dessous dit ce que le joueur voit changer.

## 2. Principe directeur : la fidélité économique passe avant le gain de calcul

**Décision du joueur-concepteur (2026-12-17) : le jeu sert à apprendre l'économie, il doit rester fidèle au réel.** Une optimisation n'est acceptée que si elle donne
**exactement les mêmes résultats** (mêmes flux, mêmes prix, mêmes écritures du journal) ; elle ne doit pas changer **quand** ni **à quel prix** les choses se passent.
La sonde de parité (`tests/helpers/supplyCadenceProbe.js`, voir L2) en est la garde : une optimisation de simulation passe si `describeDifferences(avant, après)` est vide.

Conséquence : les leviers qui **changent le rythme ou le résultat du jeu** pour gagner du calcul sont **écartés** (L2, L4, L7). Les leviers qui évitent un travail **sans rien
changer au résultat** sont gardés (L3, L5, L6). Le gros du gain à venir vient d'un moteur plus rapide qui fait le même calcul, pas d'un jeu qui calcule moins :
voir `perf.language.plan.md`, qui devient la voie principale.

Principe technique, pour les leviers gardés : **ce qui n'a pas changé ne coûte rien** (marquer ce qui est sale, ne recalculer que cela), et le tour n'exécute que ce
qui est dû ou sale, avec un résultat identique à un passage complet.

Cible proposée (celle déjà notée dans `upgrade_perf_oct25.md` §5, à confirmer) : **moins de 600 ms par jour en dev sur la ville du prefab, fin de
mois comprise, et un coût qui ne croît plus avec l'historique**. La mesure qui compte est la **pente** : coût du jour 100 divisé par coût du jour 10,
à nombre de bâtiments actifs égal.

## 3. Les leviers

Classés par gain attendu sur coût de mise en œuvre. Le gain est une **hypothèse** tant que l'étape 0 (§5) n'a pas mesuré.

### L1. Étendre la pause automatique à toute action coûteuse

Déjà fait : le mode construction met le jeu en pause et digère les changements à la sortie (`enterConstructionPause`, `leaveConstructionPause`,
`settlePendingChanges` dans `game.js`).

**Constat du 2026-12-17 : en grande partie déjà couvert.** La gomme (démolition) fait partie du mode construction, donc elle est déjà en pause. Ce qui reste
(politiques, aides, panneaux d'administration) ce sont de petites écritures qui ne créent aucun mesh : les mettre en pause changerait le gameplay sans gain prouvé.
**Non fait, à rouvrir seulement si une mesure en prod montre un pic à ces actions.** Le texte ci-dessous reste l'intention d'origine.

À faire : la même règle, une seule fois, pour les autres actions qui provoquent un recalcul massif : démolition, changement de politique (aide aux
entreprises, taux, salaires), injection d'aide (`InjectCompanyAid`), ouverture d'un panneau d'administration lourd.

- **Ce que le joueur voit** : un bandeau « jeu en pause » pendant l'action ; rien d'autre ne change. Le jeu reprend seulement s'il tournait avant.
- **Règle d'implémentation** : un seul mécanisme de pause avec compteur de raisons (construction, politique, panneau), au lieu d'un drapeau par
  cas ; le recalcul se fait **une fois** à la fin, jamais à chaque geste.
- **Risque** : un joueur qui oublie une fenêtre ouverte croit que le jeu est bloqué ; le bandeau nomme la raison.
- **Coût** : faible. **Gain** : supprime les pointes (1,5 à 2 s quand une maison est posée), pas le coût de fond.

### L2. Cadences déclarées au catalogue (le cycle « mensuel » ne tourne plus chaque jour) — **ÉCARTÉ pour fidélité économique**

> **Écarté le 2026-12-17.** La sonde de parité (ci-dessous) montre que faire tourner le cycle d'approvisionnement moins souvent change le jeu : les maisons ne se remplissent
> plus un mois à l'avance (un ménage réel garde des réserves) et les prix ne suivent plus le stock du jour (un marché réel réagit chaque jour). Le jeu doit rester fidèle
> au réel : le cycle reste quotidien. Le texte et les mesures restent pour mémoire ; le matériel de la sonde sert de garde à toute autre optimisation.

`supply.monthlyResourceCycle` s'exécute **chaque jour** (voir la mémoire « Tick = day, month = N ticks ») et pèse ~177 ms, le premier poste de l'ECS.
Tout ne demande pas un passage quotidien.

Proposition de trois cadences, déclarées par règle dans un catalogue (`CadenceCatalog`, à créer ; **à confirmer avant de créer le fichier**) :

| Cadence | Quoi | Exemples |
|---|---|---|
| quotidienne | ce que le joueur voit bouger chaque jour | mouvements, files d'attente, stocks périssables |
| hebdomadaire (N jours, N dérivé de `getDaysPerMonth()`, jamais écrit en dur) | production, livraisons de gros | cycle d'approvisionnement des chaînes longues |
| mensuelle | prix, marché, démographie, banque, état de la ville | `commerce.monthlyCityTrade`, `housing.evolution`, `SettleHouseholdSavings` |

- **Ce que le joueur voit** : des livraisons et des productions par paliers plutôt que lissées jour par jour ; les chiffres mensuels sont inchangés.
- **Calendrier** : jamais de `5` ni de `30` écrit dans le code ; `getDaysPerMonth()`, `turnsPerYear()` (règle du projet).
- **Risque** : une règle qui lisait un état « du jour » lit un état « de la semaine » ; chaque règle déplacée a besoin d'un test de parité des
  totaux mensuels avant et après (même ville, mêmes écritures du journal en fin de mois, à l'identique).
- **À trancher** : le cycle d'approvisionnement peut-il passer en hebdomadaire sans changer le sens du jeu ? C'est la décision de gameplay la plus
  lourde de ce plan.
- **Sonde de parité (2026-12-17)** : `tests/helpers/supplyCadenceProbe.js` joue une petite ville (une ferme, un moulin, un marché, trois maisons de 10, 8 et 6 habitants)
  avec le **vrai** cycle, mois de 5 jours, et réduit le résultat à des flux par mois (quantité et montant par type de transfert et par bien) et à l'état final de chaque
  bâtiment. Le calendrier de passages est le seul paramètre. Le test `cadenceParity.test.js` garde la condition de toute comparaison : deux passes identiques donnent
  le même résumé, au centime.
- **Ce que la sonde a montré** (3 ans, cycle joué chaque jour, ou une seule fois par mois, au premier ou au dernier jour) : **ce n'est pas une parité parfaite.**
  - Les **quantités** sont identiques presque tous les mois. Exception : en **décembre**, le calendrier quotidien livre **48 au lieu de 24** : il pré-remplit les maisons du
    mois suivant (elles finissent l'année avec 10, 8 et 6 de blé, contre rien en mensuel). Une livraison est aussi décalée d'un mois en année 2.
  - Les **montants** diffèrent presque tous les mois à quantité égale (13,44 contre 16,80 €) : le prix lu dépend du stock du jour du transfert, donc de la cadence.
  - **Personne n'est affamé** dans les deux cas (`unfed` à 0).
  - Lecture : passer à un cycle mensuel change **quand** les maisons se remplissent (juste à temps, au lieu d'un mois d'avance) et **à quel prix**, pas la quantité
    mangée. C'est une décision de gameplay, pas une optimisation neutre. Un calendrier hebdomadaire (entre les deux) reste à sonder avant de choisir.
  - Pour ajouter un calendrier candidat : `playCityYear({ runsOn: (jour, info) => … })`, puis `describeDifferences(quotidien, candidat)` ; le changement qui l'ajoute
    affirme que la liste est vide, ou explique chaque ligne.

### L3. Tick incrémental : ne recalculer que ce qui est sale

Un bâtiment dont rien n'a changé (stocks stables, effectif complet, aucun voisin modifié) ne devrait rien coûter.

- Marquer **sale** sur événement : pose, démolition, changement de stock au-delà d'un seuil, embauche, changement de prix, changement de politique.
- Le cycle n'itère que sur les sales, plus ceux dont la cadence est due.
- **Déjà fait dans cet esprit** : signature de disposition qui saute la passe de voisinage (`neighbors` 335 ms → 49 ms), fold du journal incrémental,
  `inUnitOfWork` qui regroupe les écritures.
- **Premier pas fait (2026-12-17) : la traçabilité d'état n'écrit plus que les changements.** `recordChainStates` et `recordPopulationStates`
  (`SupplyTraceability.js`) écrivaient chaque jour, par bâtiment, une ligne `chain_state` / `population_state`, alors que les lecteurs (`summarizeChain`,
  `SupplyTraceabilityPanel`) ne gardent que **la dernière ligne du mois**. Une ligne n'est maintenant écrite que si c'est la première du mois pour ce
  bâtiment ou si sa valeur diffère de la dernière écrite ; la dernière ligne d'un mois est donc identique à avant, et rien ne change à l'écran. Moins de lignes
  dans `supplyTraceability` (donc fin de mois, export et panneau plus légers). La mémoire des dernières valeurs repart de zéro si le tour recule (nouvelle partie
  dans la même session). Test : `runMonthlyResourceCycle.behavior.test.js`. **À mesurer en prod** : nombre de lignes de `supplyTraceability` après 100 jours
  (le prefab en avait 2 779 après compaction) et `supply.cycle … states=` dans `[tick-perf]`.
- **Fait (2026-12-17), 2e pas de L3 : `housing.evolution` lit les drapeaux de triche une fois par passe.** Pour chaque maison et chaque jour, la passe lisait
  deux fois les drapeaux de la partie (`levelsUnlockedCheck`, `populationOverrideCheck`), alors que la réponse est la même pour toute la passe. `EvolveHouseBuilding.readCheats()`
  les lit une fois (`EvolveAllHouseBuildings`) et `execute` les reçoit, **obligatoires** (une passe sans eux lève une erreur). La relecture de chaque maison (`findById`)
  est gardée : une maison démolie pendant la passe est ignorée (`house_not_found`), alors qu'écrire sur sa ligne lèverait.
  **Pas touché** : `activityAccess` (ne coûte que pour les maisons qui ont une recette de cycle) ; `GrowHousePopulation` lit le même drapeau par maison, mais une fois
  par mois (`housing.populationGrowth` ~5 ms).
- **Pourquoi plus de lectures à retirer dans le cycle d'approvisionnement** : l'unité de travail du 25 octobre y lit déjà chaque bâtiment une fois et la table une fois par
  cycle. Ce qui reste est du calcul quotidien, que seule L2 (cadences) fait baisser. C'est une décision de gameplay (des livraisons par paliers), pas une optimisation.
- **Reste de L3** : le cœur du cycle (producteurs, hubs, distributeurs, consommation) n'est pas encore incrémental ; il demande de marquer ce qui est sale et un
  test de parité avec le calcul complet. À faire avec une mesure en prod du poids de chaque étape (`aging`, `produce`, `hubCollection`, `marketCycle`, `consumption`).
- **Ce que le joueur voit** : rien, si le marquage est juste. C'est le levier le plus invisible et le plus risqué : un bâtiment oublié devient un bâtiment
  gelé. Chaque cause de « sale » est écrite dans le catalogue ou dans la politique qui la produit, et un test de parité compare le résultat avec un
  passage complet (déterministe) sur le prefab.
- **Gain attendu** : c'est lui qui change la pente (coût proportionnel à ce qui bouge, pas à ce qui existe).

### L4. Étaler le règlement de fin de mois (time-slicing) — **ÉCARTÉ pour fidélité économique**

> **Écarté le 2026-12-17.** Étaler le règlement change les dates des écritures du journal et la clé d'idempotence `type:hamletId:year:month`, au cœur de la comptabilité
> en partie double que le jeu enseigne. La fin de mois reste réglée d'un coup, comme une vraie clôture mensuelle. Le coût de cette pointe se réduit par le moteur
> (`perf.language.plan.md`) et par les correctifs déjà faits (index de traçabilité, unité de travail), pas en déplaçant les écritures.

La fin de mois coûte ~460 ms **d'un coup** (jusqu'à 1,5 s avant correctif), ce qui fait une saccade tous les N jours.

- Répartir le règlement sur les jours du mois : chaque jour, on règle la part des entreprises dont `hash(id) mod daysPerMonth` égale le jour.
  Réaliste (les paies et loyers ne tombent pas tous le même jour) et sans saccade.
- **Contrainte comptable à trancher** : la clé d'idempotence est `type:hamletId:year:month` (par hameau et par mois). Étaler demande une clé par
  entité (`type:hamletId:entityId:year:month`) ; ce changement touche le journal, les purges (`year_closing`) et les tests de non-régression de la
  comptabilité. Ne pas le faire sans décision explicite.
- **Ce que le joueur voit** : les écritures d'un mois sont datées sur plusieurs jours ; les totaux du mois sont inchangés.
- **Risque** : fort sur la comptabilité (règles du journal, du bilan dérivé, du grand livre). Le gain (lisser une pointe) est moindre que L2 et L3 :
  **à faire après eux**, et seulement si la saccade de fin de mois reste visible.

### L5. Présentation à la demande : scène et HUD

`scene.update` (750 à 1 000 ms par jour, deux fois) et le HUD (~255 ms) pèsent **plus que toute la simulation** et ne servent qu'à l'écran.

- **Scène** : ne reconstruire que les tuiles dont une ligne a changé (signature par tuile, comme pour les voisins) ; une seule passe par jour au lieu de deux
  quand rien ne s'est produit entre les deux. Le plan `plan/scene-update-incremental.plan.md` existe déjà : le reprendre avant d'écrire autre chose.
- **HUD** : ne recalculer un panneau que s'il est ouvert et que sa source a changé (un compteur de version par source, lu par le panneau). Un panneau
  fermé ne coûte rien.
- **Fait (2026-12-17)** : le `scene.update` d'**avant** la simulation est supprimé de `runGameTick` (`sceneBefore` n'existe plus) : un jour ne fait plus qu'un
  `scene.update` au lieu de deux. Raison : l'ECS ne lit pas la scène (les jours intermédiaires d'une avance rapide le prouvent), les poses et démolitions lancent leur
  propre mise à jour, et celle d'après la simulation dessine le même jour. **À mesurer en prod par le concepteur** : la ligne `[tick-perf]` n'a plus `sceneBefore`, et
  `sceneAfter` doit rester inchangé. Si un bâtiment apparaît avec un jour de retard après un événement hors pose, c'est ici qu'il faut regarder.
- **Fait (2026-12-17), 2e pas : plus de lecture de la vue d'approvisionnement par maison dans `scene.update`.** La boucle des tuiles lisait, pour chaque maison,
  `supply.getBuildingSupplyView` (`houseSupplyView`, ~2 ms l'appel d'après `plan/upgrade_perf_oct25.md`) pour copier ses stocks dans `mesh.userData.stocks`. Cette
  copie n'a aucun lecteur : seul `sceneNeighborhoodScan.js` la recopie, et son unique consommateur (les marcheurs) ne filtre que sur `isRoad`. Le bloc est retiré
  (`scene.js`) ; l'approvisionnement reste lu par les sprites de rôle et par le panneau d'un bâtiment, qui lisent la base eux-mêmes. **À mesurer en prod** : la
  ligne `tiles` de `[tick-perf]` (scène) doit baisser d'environ « nombre de maisons × 2 ms » à chaque passe.
- **Fait (2026-12-17), 3e pas : les sprites de rôle lisent une vue « activité ».** À chaque passe, les sprites de rôle appelaient `getBuildingSupplyView` pour chaque hub,
  distributeur et producteur. Cette vue calculait aussi `hasHousesNearby` (un balayage de **toute** la table des bâtiments par marché) et `hubLinks` (une lecture par lien,
  et **deux fois** : la clé était écrite en double dans l'objet). Aucun sprite ne lit ces deux champs. Nouvelle méthode `getBuildingActivityView` (`executeActivity`) :
  la même vue sans eux, absents et non remplacés par une valeur de substitution. `execute` ne résout plus `hubLinks` qu'une fois. Test :
  `getBuildingSupplyView.behavior.test.js` (la vue « activité » est la vue complète moins ces deux champs, sans balayage de table).
- **Déjà court-circuité** (rien à faire) : `syncRoadAccess` ne refait rien pour un mesh connu (l'événement Parcels tient l'icône à jour).
- **Reste** : le HUD est déjà découplé du tour (`HUD_REFRESH_MS`) ; la passe `sceneAfter` elle-même (tuiles, sprites de rôle) reste à rendre incrémentale :
  `plan/scene-update-incremental.plan.md` étape 2.
- **Ce que le joueur voit** : rien, sauf un panneau qui se met à jour à l'ouverture plutôt qu'en continu. Cela rejoint la règle « informations
  simultanées limitées » : des agrégats mensuels, calculés à la demande.
- **Coût** : moyen. **Gain** : probablement le plus grand gain immédiat, parce que ces deux postes ne dépendent pas de la simulation.

### L6. Avance rapide = mode lot, honnête

Le jeu a déjà des niveaux de vitesse 10 à 13 (plusieurs jours par tick) et un paramètre `silent` qui évite de rendre les jours intermédiaires.

- Vérifier que `silent` coupe **vraiment** la scène, le HUD, les toasts et les mises à jour de panneaux, et pas seulement l'affichage final (étape 0).
- **Audit fait (2026-12-17)** : `silent` coupe bien la scène, le HUD, le tutoriel, les dépêches et les toasts. Il restait un trou : `game.turnAdvanced` était publié à
  **chaque** jour d'un lot, et ses deux abonnés (`shelfLifeBars.js`, qui relit l'approvisionnement ; `initFinancesSection.js`, qui relit le journal quand le tableau est
  ouvert) se redessinaient pour un jour jamais affiché. **Corrigé** dans `game.js` : l'événement n'est publié que pour le jour présenté, ou pour le jour où le lot
  s'arrête (pause, fin de partie). **Reste** : `objectivesTracker.checkObjectives` tourne encore à chaque jour intermédiaire (une lecture de trésorerie, depuis le pli
  en mémoire) ; à laisser tant qu'on ne sait pas si l'objectif a besoin de chaque jour.
- En avance rapide : cadences au minimum utile (L2), aucun panneau recalculé, seul le dernier jour est présenté.
- **Ce que le joueur voit** : l'avance rapide devient vraiment rapide. C'est le sujet « Game speed fast-forward deferred » de la mémoire : ce plan en est
  la condition (le coût d'un jour doit baisser avant de pouvoir enchaîner plusieurs jours).

### L7. Agréger au lieu de simuler un par un — **ÉCARTÉ pour fidélité économique**

> **Écarté le 2026-12-17.** Un hameau simulé en agrégé ne produirait pas ce qu'un hameau simulé jour par jour aurait produit : deux vérités pour la même ville. Chaque
> hameau garde sa simulation complète ; à grande échelle, c'est le moteur (plusieurs cœurs, un travail par hameau) qui absorbe le coût (`perf.language.plan.md`, P6).
> Si un jour un hameau non joué est simulé autrement, l'écran doit le dire (« non simulé »), jamais le présenter comme simulé.

Simuler des **flux** (marchandises, travailleurs) plutôt que chaque unité, comme les jeux du genre.

- Un lot de marchandises ou un ménage type représente N unités ; le journal reste exact (mêmes écritures, mêmes montants en centimes).
- **Hameaux dormants** (déjà évoqués dans `RUST_WASM_ET_MODES_DE_JEU.md` §3) : un hameau hors écran, ou non joué, passe en simulation agrégée mensuelle et
  produit les **mêmes écritures** (une seule source de valeur). Seul le hameau actif est simulé jour par jour.
- **À trancher** : à partir de quelle taille d'écart (« le hameau dormant diffère-t-il de ce qu'il aurait été actif ? ») le joueur accepte-t-il l'agrégat ?
  L'agrégat doit être **déterministe et reproductible** (même résultat à chaque lecture), sinon deux écrans montrent deux vérités.
- **Gain** : c'est ce qui permet d'avoir **beaucoup** de hameaux sans que le coût croisse avec leur nombre. Coût élevé ; à réserver à la suite de L2 et L3.

### L8. Des plafonds de conception qui bornent la complexité

La complexité demandée au jeu (chaînes de production, informations) peut être bornée **par la conception**, sans la réduire en profondeur :

- chaînes de production à 3 ou 4 maillons au maximum ; ajouter de la profondeur par de nouveaux **hameaux** plutôt que de nouvelles couches dans un hameau ;
- nombre de bâtiments actifs par hameau plafonné (le hameau est déjà l'unité de scène et d'état) ;
- unités plus grosses (un atelier plus capable plutôt que dix petits) ;
- information au joueur : un chiffre mensuel plutôt qu'un flux continu.
- **À trancher** : les plafonds se choisissent après la mesure de la pente (§5), avec le coût marginal d'un bâtiment de plus. Ne pas inventer un chiffre d'avance.

## 4. Ordre proposé

| Rang | Levier | Pourquoi ici |
|---|---|---|
| 0 | Mesure (§5) | sans elle, tout le reste reste une hypothèse |
| 1 | L5 scène et HUD | plus gros poste, indépendant des règles, aucun changement de gameplay |
| 2 | L1 pause généralisée | faible coût, supprime les pointes |
| 3 | L6 avance rapide honnête | vérification courte, débloque la vitesse |
| 4 | L3 tick incrémental | change la pente ; demande des tests de parité |
| — | L2 cadences | **écarté** (fidélité économique : change le rythme et les prix) |
| — | L4 étalement de fin de mois | **écarté** (fidélité économique : change les dates du journal) |
| — | L7 agrégation, hameaux dormants | **écarté** (fidélité économique : deux vérités pour une ville) |
| 5 | L8 plafonds | une fois la pente connue ; borne le jeu, ne change pas ses règles |
| 6 | Moteur plus rapide | `perf.language.plan.md` : même calcul, plus vite ; c'est la voie principale pour la suite |

## 5. Étape 0 : mesurer avant de toucher

L'outillage existe (`[tick-perf]`, `pnpm console:tag tick-perf --follow`, vider le journal : `: > logs/dev-diagnostics.log`). Protocole :

1. Prefab `anoria-tour-107`, 100 jours consécutifs, **build de production** (`vite build` puis `preview`) en plus du mode dev (étape 2 de `upgrade_perf_oct25.md`
   n'a pas été faite) : on sait ainsi ce qui vient de Vite et de DevTools.
2. Relever par jour : `ecs` (par système), `sceneBefore`, `sceneAfter`, `hud`, `budget`, et le nombre d'opérations de base par poste (compter les appels est
   exact même sur le banc émulé ; le profil CPU de Node ne l'est pas).
3. Tracer la **pente** : coût du jour par tranche de 25 jours, et nombre de bâtiments actifs. Un coût qui croît plus vite que le nombre de bâtiments dit que
   l'historique pèse (hypothèse déjà étayée, à confirmer sur le build de production).
4. Mesurer ce que coûte `silent` : un jour d'avance rapide intermédiaire doit coûter de l'ordre de l'ECS seul.
5. Remesurer après chaque levier, **même ville, même protocole**, et noter le résultat dans `plan/upgrade_perf_oct25.md` (section suivante) : un levier dont
   le gain n'est pas mesuré n'est pas terminé.

## 6. Règles du projet à respecter

- **Fidélité d'abord** : toute optimisation de simulation passe la sonde de parité (`describeDifferences` vide sur la même ville) ; sinon elle est écartée ou son
  écart est expliqué ligne par ligne et validé par le joueur-concepteur.
- **Calendrier** : jamais de `5`, `30` ni `12 *` en dur ; `getDaysPerMonth()`, `turnsPerYear()`, `MONTHS_PER_YEAR`.
- **Une horloge : le tour** ; aucune copie du temps sur un bâtiment.
- **Le journal reste la seule trace de valeur** ; les clôtures mensuelles restent idempotentes par clé ; une fin de mois étalée change la clé (L4), donc
  se décide avant, jamais « en passant ».
- **Le prefab suit** : si un levier change un champ stocké (marque « sale », cadence), vérifier `src/shared/prefabs/anoria-tour-107/` et corriger le JSON
  directement (règle « catalogue ou défaut qui bouge un champ stocké »).
- **Aucune migration** de parties anciennes.
- **Peu de tests** : un test de parité par levier de simulation (L2, L3, L7) et un test de non-régression pour chaque bug corrigé ; pas de test par libellé.
- **Mobile d'abord** : tout indicateur ajouté (bandeau de pause, raison) doit fonctionner sur téléphone ; les mots viennent du catalogue.
- **Ne pas committer** sans demande.

## 7. Décisions à prendre (joueur-concepteur)

Tranché le 2026-12-17 (fidélité économique) : **L2, L4 et L7 sont écartés** ; le cycle d'approvisionnement reste quotidien, la fin de mois reste réglée d'un coup, chaque
hameau garde sa simulation complète.

1. Plafonds de conception (L8) : après la mesure de pente, lesquels ?
2. Le jeu se met-il en pause tout seul quand un jour échoue (reste ouvert dans `upgrade_perf_oct25.md` §2 ter) ?
3. Le serveur Rust (`perf.language.plan.md`) : voie principale pour la suite ; ses décisions sont dans §10 de ce plan-là.
