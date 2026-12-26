# Règle métier (Employment bounded context)

À chaque tour de redistribution (chaque jour), le bounded context **Employment** remplit les bâtiments qui peuvent employer des travailleurs à partir de la main-d'œuvre disponible dans les maisons.

---

## 1. Population : citoyens, élites, total

### 1.1 Persistance (`pop` en base)

- **`pop`** = population **totale** d’une maison = **citoyens + élites**.
- Les **élites mangent** : la consommation alimentaire s’applique à `pop` entier (élites incluses).
- Seules les maisons avec **`roadCount > 0`** contribuent aux agrégats ville (pool, barre d’état).

### 1.2 Maisons ordinaires

- Toute la `pop` est **citoyenne** (ouvriers éligibles).
- Capacité : **6** citoyens max (`pop` max = 6).
- Élites : **0**.

### 1.4 Affichage barre d’état

Deux barres :

**Barre principale** — pop totale + affamés :
- 👥 **`totalPopulation`** (active + chômeurs)

**Barre détail** (sous la principale) — pop active + emploi :
- **👷** `activePopulationCount` · *écart* · 🔨 citoyens · 👑 élites · 🏛 fonctionnaires
- **Chômeurs** `unemployed (%)` — hors fonctionnaires
- **⚠️** postes non pourvus (`lack`)

```
total = population active + chômeurs
```

Exemple : barre 1 → **`21`** · barre 2 → 👷 **`6`** · 🔨`5` 👑`0` 🏛`1` · chômage **`15 (75 %)`** · ⚠️`0`

---

## 2. Pool ouvrier vs pool élite

| Métrique | Définition | Utilisation |
|---|---|---|
| **`workerPool`** | Σ citoyens des maisons avec route | Redistribution `employees.worker`, chômage ouvrier |
| **`elitePool`** | Σ élites des palais avec route | Affichage ; futur chômage élite *(à faire)* |
| **`totalPopulation`** | `workerPool + elitePool` | Affichage total |

Règles strictes :

- Les **élites ne prennent pas** les postes `worker` (`workerNeed` / `employees.worker`).
- Les **élites ne sont pas comptées** dans le pool ouvrier ni dans le chômage classique.
- La redistribution mensuelle (`DistributeCityWorkers`) ne consomme que le **`workerPool`**.

---

## 3. Postes à pourvoir

- Un **poste ouvrier** est un bâtiment **non-maison**, **non-route**, avec `workerNeed > 0`.
- **Fermes** (`Farm-*`) : éligibles **sans route** — embauche et agrégats (manque, no-work) dès la pose.
- **Autres postes** (marché, moulin, usine…) : `roadCount > 0` requis.

### 3.1 Les postes ouverts changent dans l'année (`openPosts.js`, `posts.rs`)

`workerNeed` est le nombre de postes au plus. Un métier qui déclare `permanentPosts` n'ouvre que ceux-là toute l'année :

- **un champ** : 1 fermier toute l'année, 3 le mois de sa récolte. La récolte dépend des bras présents **sur tout le mois** ;
- **le grenier et le marché** : 1 poste, puis un de plus à chaque tranche d'habitants (`inhabitantsPerPost`) ;
- **le dépôt de chantier** : 1 organisateur sans chantier, 2 avec, et autant de bâtisseurs que ses chantiers peuvent en occuper.

Pourquoi : une ferme payait 3 ouvriers 12 mois sur 12 pour une seule vente par an, et n'y gagnait rien.

### 3 bis. Éligibilité route

- Maisons : seules celles avec route contribuent au pool ouvrier.
- Fermes : exemptées (pas de route requise pour emploi).
- Autres postes sans route : ignorés pour manque, chômage-allocation et icônes `no-work`.

---

## 4. Répartition : le plan d'embauche

Le joueur règle, par **type de bâtiment** et par hameau (`StaffingPlanPolicy.js`, panneau Travail) :

- la **case de priorité**, de 1 (servie en premier) à 5 ; 3 par défaut ;
- le nombre de **postes ouverts** pour tout le type (`null` : tous, ceux des bâtiments à venir compris). Un poste fermé est un choix du joueur : personne n'y est
  embauché, et ce n'est **pas un poste vide** (ni dans le manque, ni dans les salaires, ni dans les plaintes du bâtiment).

La répartition (`DistributeCityWorkers`, `WorkerAllocationPolicy.js`) repart de zéro chaque jour :

1. Les cases sont servies dans l'ordre.
2. Dans une case, chaque type embauche un travailleur à tour de rôle ; un type remplit ses bâtiments l'un après l'autre (par id).
3. Un poste prend son travailleur dans la maison **du plus bas niveau** qui peut le pourvoir.

Pourquoi :

- **Le type, pas la compétence** : on classait les compétences, donc deux fermes différentes ne pouvaient pas être départagées.
- **La maison la plus basse d'abord** : une ferme servie en premier prenait les habitants de niveau 2, et l'atelier qu'eux seuls peuvent tenir restait vide à côté
  de fermiers sans emploi.

### 4.1 Les activités libres

Celui qui n'a pas d'emploi payé **cueille**, **bâtit en amateur** ou **part en explorateur** (`FreeTimePolicy.js`, §7.1), dans l'ordre que le joueur règle par catégorie sociale. Les emplois payés passent toujours avant. Une activité
libre n'est pas un emploi : elle ne compte ni dans le chômage évité, ni pour garder une maison habitée.

Le serveur Rust fait la même chose (`anoria-core/src/employment.rs`) ; les deux sont comparés par `tests/parity/town.test.js`.

---

## 5. Chômage ouvrier vs manque global

Deux métriques **indépendantes** — ne pas les confondre.

### 5.1 Chômage classique (surplus de main-d’œuvre)

Mesure les **citoyens ouvriers non assignés**, hors fonctionnaires et hors élites.

```
civilServantCount = floor(totalPopulation / 12)
laborPool         = max(0, workerPool − civilServantCount)
totalAssigned     = Σ employees.worker   (postes éligibles, avec route)
unemployed        = max(0, laborPool − totalAssigned)
unemploymentPercentage = round(unemployed / laborPool × 100)   si laborPool > 0, sinon 0
```

- **Numérateur** : citoyens sans emploi ouvrier, **sans compter les fonctionnaires**.
- **Dénominateur** : **`laborPool`** — pool ouvrier après réservation des fonctionnaires ; les élites sont **exclues**.
- Affichage barre : **`unemployed (unemploymentPercentage %)`** — ex. `4 (9 %)`.

### 5.2 Manque global (déficit sur les postes)

Mesure les **postes ouvriers non pourvus** (y compris sous-effectif partiel) sur les bâtiments éligibles.

```
lack = Σ max(0, postes ouverts − employees.worker)   (postes éligibles, avec route ; un poste fermé par le joueur ne compte pas, voir §4)
```

- Affichage : chiffre rouge seul (ex. `5`), sans icône dédiée dans la barre.
- **Ne pas confondre avec les icônes `no-work`** : voir §5.4.

### 5.3 Après redistribution gloutonne

| Situation | Chômage | Manque | Exemple |
|---|---|---|---|
| Plus d’ouvriers que de postes | > 0 | 0 | 18 citoyens, 14 emplois pourvus → `4 (22 %)`, manque `0` |
| Plus de postes que d’ouvriers | 0 | > 0 | 10 citoyens, 15 postes → chômage `0`, manque `5` |

Chômage > 0 et manque > 0 **en même temps** n’existe pas après une redistribution complète : si des citoyens restent sans emploi, tous les postes éligibles sont déjà pourvus (`lack = 0`).

### 5.4 Icônes `no-work` (présentation 3D)

Condition (`computeCityEmploymentSummary` → `understaffedBuildingIds`) :

```
worker === 0  AND  workerNeed > 0  AND  isEligibleWorkplace(building)
```

(`isEligibleWorkplace` = ferme sans route OK ; autres postes → `roadCount > 0`.)

- Affichées **uniquement** par `scene.refreshEmploymentPresentation` (pas par `scene.update`).
- Un poste à **1/3 ouvriers** contribue au **manque** (`lack`) mais **n’a pas** d’icône `no-work`.
- Clé bâtiment : `instanceId` (UUID).

Flux et entry points : [`presentation.md`](presentation.md).

### 5.5 Exemple vérifié (partie réelle)

Capture du modèle en jeu — barre d’état et détail d’un palais (`pop = 7`) :

<figure>
  <a href="assets/employment_model.png" title="Ouvrir la capture en pleine résolution (1920×1080)">
    <img
      src="assets/employment_model.preview.png"
      alt="Capture Graanurbs — barre d'état 21 (18, 3), chômage 4 (22 %), manque 0 ; panel palais pop 7"
      width="720"
    />
  </a>
  <figcaption>
    <strong>Barre d'état</strong> : population <code>21 (18, 3)</code> · chômage ouvrier <code>4 (22 %)</code> · manque <code>0</code>.
    <strong>Panel</strong> : palais sélectionné, <code>pop = 7</code> (6 citoyens + 1 élite).
    · <a href="assets/employment_model.png">Agrandir la capture</a> (1920×1080)
  </figcaption>
</figure>

3 palais (`pop = 7` chacun) + 4 fermes (`workerNeed = 3`) + 1 marché (`workerNeed = 2`), tout routé :

| Métrique | Calcul | Valeur |
|---|---|---|
| Citoyens (`workerPool`) | 3 × 6 | **18** |
| Élites (`elitePool`) | 3 × 1 | **3** |
| Total | 18 + 3 | **21** → affichage `21 (18, 3)` |
| Emplois pourvus (`totalAssigned`) | 4×3 + 1×2 | **14** |
| Chômeurs (`unemployed`) | 18 − 14 | **4** |
| Taux chômage | round(4 / 18 × 100) | **22 %** → affichage `4 (22 %)` |
| Manque (`lack`) | tous postes pourvus | **0** |

### 5.6 Une compétence appartient à une seule catégorie sociale (éviter les postes partagés)

Le panneau « Emploi » lit, **par catégorie**, qui est au chômage et quels postes restent vides (grille 🎓 🪑 🛣️ 🧩 🧍 sous chaque taux). Un poste vide
est rattaché à une catégorie par **la compétence qu'il demande** (`groupsForSkill`), jamais par un secteur : les secteurs servent à d'autres leviers,
pas au chômage.

- **Une compétence, une catégorie :** le rattachement est exact. Les postes vides de la compétence vont à cette catégorie.
- **Une compétence accordée par plusieurs catégories :** on ne peut plus dire à qui appartient un poste vide. Le code les répartit à parts égales
  (`vacanciesShareOf`, `src/composition/hudPopulationAggregates.js`) : la somme des catégories reste exacte, mais **pas** la part de chacune. Une catégorie
  affiche moins de postes qu'elle n'en prendrait, ses chômeurs paraissent « sans poste » alors qu'ils sont à une embauche près ; une autre en affiche trop.
  Le joueur est trompé là où l'écran doit l'éclairer.
- **Le correctif honnête** (répartir au prorata de ceux qui occupent déjà les postes de cette compétence, via `workerSources`) n'a rien à lire avant la
  première embauche : il faudrait une règle « personne encore » (un repli, ou « … »). Plus de mécanique pour réparer ce qu'on peut éviter.
- Un poste partagé brouille aussi les raisons de sous-effectif d'un bâtiment (« qui détient la compétence demandée ») et les onglets de priorité (`shared`).

### 5.7 Les hameaux : un seul est vivant à la fois

La répartition des travailleurs ne tourne que pour **le hameau affiché** (`isActiveHamletRow`, `DexieEmploymentBuildingRepository`) : un hameau non visité est **gelé** et garde les travailleurs de sa dernière visite. C'est voulu (une scène à la fois).

- Le panneau d'admin « Travail » règle le plan d'embauche **du hameau où l'on est** (rangé sur la ligne du hameau, `employmentStaffing`) ; pour un autre hameau, il faut s'y rendre. Une bannière nomme le hameau.
- La vue « pays » du panneau Emploi additionne tous les hameaux : ceux qui ne sont pas visités y figurent **avec leurs chiffres gelés**, ce qui reste utile à lire. Ne pas la lire comme un état courant.

**Règle :** ne pas créer de compétence accordée par deux catégories. Si un besoin de design l'exige vraiment, décider d'abord comment ses postes sont
attribués, avant de toucher au catalogue. Aucune compétence n'est partagée aujourd'hui.

---

## 6. Chômage élite *(à faire)*

- Métrique **distincte** du chômage ouvrier.
- Basée sur `elitePool` et les postes `elite_need` / `employees.elite`.
- N’entre **pas** dans `unemploymentPercentage` ni dans le garde-fou immigration §7.2.

---

## 7. Immigration

Construit : les habitants arrivent et partent par groupe de 6 (`src/contexts/housing/README.md`). Une maison où personne n'a d'emploi payé pendant 15 jours se vide, et reste vide 15 jours. Qui vient, et
pourquoi : [`IMMIGRATION_AND_PRESTIGE.md`](../../../../docs/gameplay/IMMIGRATION_AND_PRESTIGE.md).

### 7.1 L'explorateur et le prestige

- Un fondateur (son poste) ou un citoyen sans emploi (activité libre) part chercher des habitants, payé par la ville. Pendant le voyage il ne tient aucun poste, et compte dans la limite d'explorateurs
  demandée par le joueur.
- Le prestige fait venir des groupes tout seuls dès le niveau 1. À partir du niveau 4 il dépend aussi des atouts de la ville, dont la part de ses citoyens qui ont un emploi.

### 7.2 Blocage si chômage ouvrier > 10 % *(à faire)*

- Si `unemploymentPercentage` **> 10 %**, l’immigration **cesse**.
- Tant que chômage ouvrier **≤ 10 %**, immigration possible selon attractivité et autres contraintes (logements, capacité maisons, etc.).

---

## Référence technique

Read model : `GetCityEmploymentSummary` → voir §5.4 et [`presentation.md`](presentation.md).

Policy population : `LaborPoolPolicy` (`citizenPopFromHouse`, `elitePopFromHouse`, `workerPopFromHouse`).
