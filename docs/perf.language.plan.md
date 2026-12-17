# Plan : la performance par un serveur de simulation en Rust

Statut : **plan, rien n'est fait** (écrit le 2026-12-17). Les points marqués **À trancher** attendent une décision du joueur-concepteur.
Plan jumeau : `perf.gameplay.plan.md` (éviter le travail inutile, sans changer le résultat). Celui-ci (faire le même travail plus vite, et au bon endroit) est
**la voie principale pour la suite** depuis la décision du 2026-12-17 : le jeu enseigne l'économie, il doit rester fidèle au réel, donc les leviers qui changent le
rythme ou les prix (cycle moins fréquent, règlement étalé, hameaux agrégés) sont écartés. Un moteur plus rapide ne change rien au jeu : la sonde de parité
(`tests/helpers/supplyCadenceProbe.js`) en est la garde, et le contrat de parité de ce plan (§7) la prolonge.

Sources : `plan/upgrade_perf_oct25.md` (mesures), `architecture/RUST_WASM_ET_MODES_DE_JEU.md` (analyse et décision du 2026-10-25),
`architecture/MULTIPLAYER_ARCHITECTURE.md` et `hosting/HOSTING_WEBSOCKET.md` (ancienne tentative de multijoueur, dossier `server/`).

## 1. Ce qu'un serveur Rust règle, et ce qu'il ne règle pas

### 1.1 Le constat qui commande tout le plan

Un jour de jeu coûte ~1,7 s sur le prefab `anoria-tour-107` et **double en une centaine de jours** (`upgrade_perf_oct25.md` §2 quater). Mais :

- **Le calcul pur est petit.** `DistributeCityWorkers` : 0,2 ms de calcul pour ~50 ms de lectures et d'écritures. Avant correctif, le cycle d'approvisionnement
  faisait ~700 opérations IndexedDB par jour.
- **L'I/O de la base domine** (aller-retours, transactions, relectures de tables entières), et la présentation (scène 750 à 1 000 ms, HUD ~255 ms) pèse plus
  que toute la simulation.

Conséquence : **réécrire le même programme en Rust, avec les mêmes allers-retours vers une base, ne gagnerait presque rien.** Le gain d'un serveur Rust vient
d'un changement de modèle, pas de langage :

| Ce qui change | Effet |
|---|---|
| L'état du hameau **vit en mémoire** dans le processus (tableaux denses, identifiants entiers) | disparition des aller-retours : le coût d'un jour devient du vrai calcul |
| La base ne sert qu'à **persister** (journal ajouté, instantanés mensuels), hors du chemin chaud | l'écriture est asynchrone et groupée |
| Le calcul tourne sur **plusieurs cœurs**, un travail par hameau | le coût de N hameaux se répartit |
| La simulation sort du fil du navigateur | la scène et le HUD ne se disputent plus le fil avec le tour |

### 1.2 Ce qu'il ne règle pas

- **La présentation** : `scene.update` et le HUD restent au client. Les réduire est le levier L5 de `perf.gameplay.plan.md`, valable avec ou sans serveur.
- **Un algorithme coûteux porté tel quel** : une relecture quadratique (déjà vue : `recordEconomyMovement`, 103,7 s → 11,4 s sur le banc après deux index) reste
  quadratique en Rust. Les correctifs algorithmiques d'abord, en JS, sont aussi la spécification de ce qu'on portera.

### 1.3 Ce plan rouvre une décision

`architecture/RUST_WASM_ET_MODES_DE_JEU.md` §10 bis (2026-10-25) a **écarté** le serveur autoritaire : un serveur qui simule toutes les parties coûterait « de l'ordre
de 200 €/mois (bare metal) », hors budget d'un projet de loisir ; décision : client autoritaire, VPS léger sans simulation.

Ce plan la **rouvre**, et il faut le dire sans détour. Deux nuances à vérifier avant de la refermer ou de la confirmer :

- L'estimation de l'époque supposait la simulation JS liée à IndexedDB. Un noyau Rust avec l'état en mémoire peut coûter nettement moins de CPU par hameau-jour ;
  **de combien, personne ne le sait** : il faut un banc (§9) avant de recalculer le coût.
- Le noyau peut aussi être compilé en **WebAssembly chez le joueur** (le « modèle C » de la note existante) : même code des deux côtés, le serveur devient un
  choix d'hébergement et non une obligation. Cela garde le mode hors-ligne et le budget à zéro pour les parties solo.

**À trancher** : le serveur est-il (a) obligatoire pour jouer, (b) une option payante ou limitée en nombre de hameaux, ou (c) un hébergement du même noyau
que celui qui tourne en WASM chez le joueur ?

## 2. Architecture cible

Un workspace Cargo, un noyau pur, des enveloppes :

```
anoria-rs/
  anoria-core/    simulation pure : aucune I/O, aucune horloge système, aucun aléa non gradué
  anoria-server/  tokio, WebSocket, persistance, ordonnancement des hameaux
  anoria-cli/     rejeu d'un journal, banc de mesure, test de parité avec le JS
  anoria-wasm/    (option, §6 P7) le même noyau compilé pour un Web Worker
```

Règles du noyau :

- **Déterministe** : mêmes entrées, mêmes écritures, sur toute machine. Pas de `HashMap` itéré (ordre fixe), pas d'heure système, tirages à graine explicite.
- **Montants en centimes entiers** (déjà la règle du journal) ; les prix indexés (rareté, climat, marché mondial) en arithmétique à ordre d'opérations fixé,
  ou en virgule fixe. **À trancher** au pilote (§6 P2) : virgule fixe partout ou `f64` aux seuls endroits où le JS en utilise.
- **Données denses** : bâtiments, maisons, stocks en tableaux (structure de tableaux), identifiants chaînes internés en entiers à l'entrée. **À trancher** : un ECS
  existant (`hecs`) ou des tableaux écrits à la main ; la frontière reste la même.
- **Grain grossier** : le serveur expose des commandes et des instantanés, jamais une règle fine à travers le réseau.

## 3. Les règles du projet traversent la frontière

Ce que le noyau Rust doit tenir, tel quel, de `CLAUDE.md` :

- **Le journal est la seule trace de valeur**, en partie double : une écriture a un code de journal (`BQ`, `VT`, `AC`, `PA`, `OD`, `AN`), une date (le tour, avec l'année et le
  mois figés à l'écriture), un compte et au moins deux jambes `{ compte, débit, crédit }` qui s'équilibrent ; une écriture déséquilibrée est **refusée en la nommant**.
  La trésorerie, le bilan, le grand livre sont des sommes de jambes, jamais stockées.
- **Un seul pli** (fold) du journal, tenu à jour en n'ajoutant que les nouvelles écritures, reconstruit au chargement et après une purge, jamais dans le chemin chaud
  d'un tour. En mémoire côté serveur, il devient naturel.
- **Clés d'idempotence** des clôtures mensuelles : `type:hamletId:year:month` ; une seconde clôture de la même clé est refusée, pas recalculée.
- **La purge** ferme une année par une écriture d'à-nouveaux (`AN`), sans toucher à la trésorerie.
- **Un tour est un jour**, une horloge unique (`game.time`) ; `daysPerMonth` figé à la création de la partie ; jamais de longueur de mois écrite en dur.
- **Aucun repli silencieux** : une donnée de catalogue absente est une erreur qui nomme ce qui manque (§4).
- **Aucune sauvegarde ancienne à migrer** : l'archive est versionnée, une version inconnue est **refusée**, jamais réparée.
- **Le vocabulaire destiné au joueur reste dans le catalogue** et au client (`CatalogVocabulary`) ; le serveur n'envoie que des identifiants et des montants.

## 4. Une seule source pour les catalogues

Les règles du jeu sont des **données** dans `src/shared/` (≈ 19 000 lignes) : catalogues de bâtiments, de biens, de compétences, de banque, de prix, de climat.
Deux copies écrites à la main dans deux langages divergeraient.

- **Source unique** : les catalogues restent écrits en JavaScript (c'est là que le concepteur travaille), et un script (`pnpm catalog:export`, à créer) les exporte
  en JSON versionné que le noyau Rust charge au démarrage. Le noyau refuse un catalogue incomplet en nommant la clé manquante.
- **À trancher** : si le JSON devient lui-même la source (le JS le lit aussi), ce qui supprime l'écart au prix d'un format de saisie moins souple. Décision à prendre
  avant P2.
- **Le prefab** `src/shared/prefabs/anoria-tour-107/` est lu par les deux côtés et sert de référence de parité (§7) ; toute modification de champ stocké se corrige dans le
  JSON du prefab directement (règle du projet).

## 5. Persistance, protocole, vues dérivées

### 5.1 Persistance côté serveur

- Le **journal** est un journal d'événements en ajout seul : il se persiste tel quel (une ligne par écriture, jambes comprises), par lots.
- Un **instantané mensuel** (état des bâtiments, des hameaux, des stocks, horloge) permet de redémarrer sans rejouer toute l'histoire.
- Stockage : **SQLite** pour commencer (un fichier par partie ou par monde, simple à sauvegarder), PostgreSQL si plusieurs hameaux partagent une base. **À trancher.**
- **Archive portable** versionnée (§10 de la note existante) : journal, prêts, horloge (`daysPerMonth` figé), état des bâtiments et des hameaux ; elle permet de passer
  du mode serveur au mode hors-ligne.

### 5.2 Protocole client ↔ serveur

- Le client envoie des **commandes** (poser, démolir, changer une politique, injecter une aide, avancer, mettre en pause) et reçoit des **diffs** ou des instantanés.
  Un tour est un jour : pas de contrainte de temps réel, pas de prédiction côté client à écrire.
- Encodage binaire (MessagePack ou bincode) ; un numéro de version du protocole refusé s'il est inconnu.
- Une commande que le serveur refuse revient avec une **raison** (`insufficient_funds`, `treasury_insufficient`…) que le client traduit en phrase à partir du catalogue.
- Le dossier `server/` existant (Node, WebSocket, salles) est un point de départ pour le déploiement (nginx, Docker, PM2) ; sa conception « plusieurs joueurs dans
  le même hameau » n'est **pas** reprise.

### 5.3 Le point dur : les vues dérivées de l'interface

Beaucoup d'écrans lisent aujourd'hui des figures **calculées côté client à partir de la base locale** (bilan d'une entreprise, registre de propriété, grand livre de la
ville, statut de capital d'une banque). Avec un serveur autoritaire, ces lectures doivent venir du serveur (une requête par écran) ou d'un noyau WASM côté client qui lit
les instantanés. Sans cela, le client garderait une seconde copie des règles. **À trancher** : requêtes serveur uniquement, ou noyau WASM de lecture dès P5.

## 6. Ordre de portage

Une règle : **chaque phase se termine par un test de parité** (§7) et par une mesure ; une phase sans mesure n'est pas terminée.

| Phase | Contenu | Pourquoi ici |
|---|---|---|
| P0 | Prérequis : étape 0 du plan gameplay (mesure, build de production) ; correctifs JS de pente ; installer la chaîne Rust (`cargo` et `rustc` sont absents de la machine actuelle) ; décision de coût (§1.3) | sans mesure, on porterait un coût qui n'est pas là |
| P1 | Inventaire des règles et **journal de référence** : faire tourner le JS sur le prefab 100 jours, exporter les écritures du journal et l'état par tour comme vérité de parité | le contrat existe avant le code |
| P2 | **Pilote : la comptabilité** (journal, validation d'équilibre, pli, trésorerie, clôture mensuelle idempotente, purge) | la plus autonome, règles écrites dans `CLAUDE.md`, tests de non-régression déjà là (`yearClosing.regression`, `balanceSheet`) ; 14 341 lignes JS |
| P3 | **Approvisionnement** (`supply`, 9 203 lignes, premier poste de l'ECS), puis emploi (1 655) et logement (2 697) | c'est le poste qui pèse ; l'état en mémoire en change le coût |
| P4 | **Coque serveur** : tokio, protocole, persistance, cadence des tours par hameau | avant la bascule, pour mesurer le coût réel d'un hameau-jour |
| P5 | **Bascule du client** (commandes et diffs) ; le JS de simulation est retiré, pas gardé en double | une seule vérité |
| P6 | **Ordonnancement multi-hameaux** : un travail par hameau, pool de threads ; **chaque hameau garde sa simulation complète** (l'agrégation L7 du plan gameplay est écartée pour fidélité économique) | le coût de N hameaux se répartit |
| P7 | **WASM hors-ligne** (option) : le même noyau dans un Web Worker, tableaux typés partagés | garde le solo sans serveur |

Le reste du dépôt (≈ 36 000 lignes de `contexts/`, dont 14 341 en comptabilité, 9 203 en `supply`, 2 842 en géographie, 2 108 en `gameplay`, 1 186 en `intelligence`,
1 171 en construction, 776 en parcelles, 412 en `world-layout`) ne passe pas entier en Rust : **la géographie, la construction, les parcelles et la présentation**
sont à décider cas par cas (ce qui touche le terrain et le rendu peut rester au client).

## 7. Parité et déterminisme

C'est le risque principal : deux implémentations d'une comptabilité en partie double qui divergent d'un centime détruisent la confiance dans le journal.

- **Contrat** : sur le prefab, N jours, le noyau Rust produit **exactement** les mêmes écritures (mêmes jambes, mêmes montants en centimes, même ordre) que le JS
  de référence. Le test de parité compare jour par jour et **signale le premier écart** avec son jour et sa clé d'écriture.
- **Déterminisme** : ordre d'itération fixe (jamais l'ordre d'une table de hachage), un seul tirage par année pour le climat, conservé (« drawn once and kept »), graine
  explicite.
- **Flottants** : prix de rareté, indice mondial, rendements climatiques. Soit virgule fixe, soit ordre d'opérations identique au JS (même arrondi, même moment) ; à fixer au
  pilote P2 par un test sur les chiffres réels, pas par principe.
- **Peu de tests** (règle du projet) : un test de parité par phase, les tests de non-régression de la comptabilité portés, et rien de plus par libellé.

## 8. Risques

| Risque | Parade |
|---|---|
| Deux implémentations qui divergent pendant la transition | parité à chaque phase ; le JS de simulation est **retiré** à P5, pas conservé |
| Projet individuel : ≈ 36 000 lignes de règles à porter, dont 23 500 en comptabilité et approvisionnement | pilote d'abord (P2), arrêt possible après P2 si le banc ne montre aucun gain |
| Gain nul si l'I/O reste dans le chemin chaud | état en mémoire dès P2 ; mesure à chaque phase |
| Catalogues dans deux langages | source unique et export (§4) |
| Coût d'hébergement (§1.3) | banc de P2/P3 avant tout engagement ; modèle C pour garder le solo sans serveur |
| Vues dérivées de l'interface (§5.3) | décision avant P5 |
| Éditeur de cartes et outils (`editor.html`, `assets.html`, `placement.html`) liés à la base locale | lister ce qui lit la base avant P5 ; ils peuvent rester côté client |
| Rust absent de la machine, outillage Vite/WASM à monter | P0 |

## 9. Modèle de coût et critères de réussite

Aucun chiffre n'est inventé ici : le banc des phases P2 et P3 remplit les cases.

```
cœurs nécessaires = (hameaux simultanés × ms par hameau-jour × jours par seconde de jeu) ÷ 1000 ÷ taux d'occupation visé
mémoire           = hameaux simultanés × octets par hameau (état + pli du journal)
```

| Mesure | Valeur à relever |
|---|---|
| ms par hameau-jour, jour 10 et jour 100 (la pente) | à mesurer au banc, sur le prefab |
| ms par hameau-jour en fin de mois | à mesurer |
| octets par hameau en mémoire | à mesurer |
| parité sur 100 jours | 100 % exigé |
| fluidité du client : durée de la boucle de rendu pendant un tour | à comparer avec aujourd'hui |

Critères de réussite : (1) parité exacte sur 100 jours ; (2) un jour de jeu **sans croissance avec l'historique** (pente plate) ; (3) la boucle de rendu du client
n'est plus ralentie par un tour ; (4) un coût d'hébergement chiffré à partir de ces mesures et accepté par le concepteur.

## 10. Décisions à prendre (joueur-concepteur)

1. **Rouvrir la décision du 2026-10-25** (§1.3) : le serveur est-il obligatoire, optionnel, ou un simple hébergement du noyau WASM ?
2. Garder le **mode hors-ligne** (donc P7, le noyau en WASM chez le joueur) ?
3. **SQLite ou PostgreSQL** pour la persistance côté serveur ?
4. **ECS existant** (`hecs`) ou tableaux écrits à la main ?
5. **Catalogues** : exportés du JS vers le JSON, ou le JSON devient la source (§4) ?
6. **Virgule fixe ou `f64`** pour les prix indexés (§7) ?
7. **Vues dérivées** : requêtes au serveur, ou noyau WASM de lecture dans le client (§5.3) ?
8. **Arrêt possible après P2** : accepter de s'arrêter au pilote si le banc ne montre pas de gain.

## 11. Règles du projet à respecter pendant le travail

- Aucun repli silencieux ; une donnée manquante lève une erreur qui la nomme.
- Le journal reste la seule trace de valeur ; aucune valeur dérivée n'est stockée ; la trésorerie et le bilan se lisent du pli.
- Aucune migration de sauvegardes anciennes ; archive versionnée, version inconnue refusée.
- Le calendrier : `daysPerMonth` figé à la création, jamais une longueur de mois en dur.
- Le vocabulaire pour le joueur vient du catalogue, côté client.
- Peu de tests : parité par phase et non-régression des bugs corrigés.
- Ne pas committer sans demande ; changer les fichiers avec les outils d'édition, une commande simple à la fois.
