# Plan : premiers habitants, nourriture, aides et entretien

Statut (2026-12-25) : **accepté par le joueur, construit le 2026-12-26, pas encore joué.** Tout se construit d'un seul tenant, côté JS et côté serveur Rust.

- **[décidé]** : le joueur l'a demandé ou accepté.
- **[proposé]** : chiffre ou règle avancé par Claude, à confirmer en relisant.

## L'idée

Au départ, la ville porte tout : les entreprises, les maisons, les loyers. Le premier défi est de nourrir les arrivants, le deuxième de libérer des bras pour lever
l'impôt, le troisième de retirer les aides avant que le trésor soit vide.

## 1. L'arrivée et le départ

- **[décidé]** Une maison se remplit **par groupe de 6, d'un coup**, jamais habitant par habitant.
- **[décidé]** Les arrivants se voient marcher jusqu'à leur maison, puis en sortir pour travailler.
- **[proposé]** Le groupe arrive 3 jours après la fin de la maison. L'absence de chemin ne bloque pas l'arrivée.
- **[proposé]** Le passage au niveau 2 (12 places) fait venir un second groupe de 6.
- **[décidé]** Un groupe repart si ses conditions restent mauvaises trop longtemps :

| Cause | Délai [proposé] |
|---|---|
| Personne dans la maison n'a d'emploi payé | 15 jours |
| Aucun repas | 10 jours |
| Part du loyer à la charge du ménage impayée | 2 mois, comme aujourd'hui, mais tout le groupe part |

- **[décidé]** Cueillir ou bâtir gratuitement **ne compte pas comme un emploi** : le chômage fait partir quand même.
- **[proposé]** Un avertissement précède chaque départ. Les fondateurs ne partent pas : ils gardent leur règle actuelle (30 jours sans manger).

## 2. La cueillette et la chasse

- **[décidé]** Tout le monde peut cueillir. C'est une activité libre, sans poste ni compétence : ceux qui l'exercent restent comptés parmi les chômeurs.
- **[décidé]** Un cueilleur rapporte **1,5 repas par jour** (4,4 aujourd'hui), fondateurs compris. Il faut donc 4 cueilleurs pour nourrir une maison de 6.
- **[décidé]** Une personne sans emploi cueille par défaut. L'écran Travail permet de régler l'ordre **par catégorie sociale**, activités libres comprises (cueillir,
  bâtir en amateur).
- **[décidé]** Chaque maison garde ce qu'elle cueille, et cette nourriture se perd très vite.

| Aliment | Se garde [proposé] |
|---|---|
| Baies, poisson | 2 jours |
| Fruits, gibier | 4 jours |

- **[proposé]** La faim ne fait jamais descendre la cueillette sous 75 % (soit 1,1 repas par jour). À 25 %, une maison affamée ne pourrait plus jamais se relever.
- Les durées sauvages se comptent en jours, celles des récoltes en mois : la table de conservation doit dire l'unité.

Conséquence technique : toutes les maisons mangent au jour le jour, comme les fondateurs, et non plus une fois par mois. C'est le plus gros changement du plan : il touche
le niveau des maisons, la santé, la famine, les messages et l'export du serveur.

## 3. Le percepteur

- **[décidé]** Sans fondateur au poste de percepteur : ni impôts (déjà le cas), **ni cotisations**, **ni allocations chômage**.
- **[proposé]** Les indemnités maladie de la sécurité sociale suivent la même règle, puisqu'elles viennent des mêmes cotisations.
- Un percepteur ne cueille pas : d'autres doivent le nourrir. C'est ce qui rend les fermes nécessaires.

## 4. L'aide au logement

- **[décidé]** La ville paie une part du loyer, réglable de 0 à 100 %, à **100 % au départ**.
- **[décidé]** Même taux pour tous, versée au propriétaire (la société des fondateurs). Le ménage ne doit que le reste.
- **[décidé]** Trésor vide : l'aide devient une dette de la ville. Le ménage n'est ni endetté ni chassé pour cette part.
- **[décidé]** Une dépêche invite à baisser l'aide quand les salaires suffisent.
- **[proposé]** Elle part quand 3 maisons sur 4 pourraient payer tout leur loyer deux mois de suite, dépenses courantes déduites. Le réglage affiche le même calcul :
  « À 50 %, 1 maison ne pourrait plus payer. »

## 5. Le résumé « Aides de la ville »

**[décidé]** Un tableau, lu dans le journal comptable, jamais stocké : coût mensuel de chaque aide (logement, entretien des maisons, services, entreprises, chômage), total,
recettes de la ville, et nombre de mois que le trésor peut encore tenir à ce rythme.

## 6. L'entretien et l'usure

Aujourd'hui, toute dette d'une entreprise compte comme un entretien impayé : une ferme qui doit un salaire s'use, même si elle peut payer ses 2 €.

- **[décidé]** Seul l'entretien impayé use le bâtiment. L'entreprise le paie avant ses autres charges.
- **[décidé]** Un entretien payé répare 2 points par mois.
- **[décidé]** L'usure dépend du bâtiment :

| Bâtiments | Usure par mois sans entretien | Avant le premier risque |
|---|---|---|
| Champs, premier dépôt de chantier | 1 | 85 mois |
| Maisons | 2 | 43 mois |
| Ateliers et services | 4 | 22 mois |
| Centrale nucléaire | 6 | 15 mois |

- **[proposé]** Les bâtiments absents de ce tableau (entrepôts, grenier, banques, autres centrales) restent à 4.

**À trancher.** Les ateliers, l'école, les soins, les pompiers, la police, les loisirs et le champ d'oliviers ont un entretien de **0 €**. Avec la nouvelle règle ils ne
s'useraient donc jamais. Proposition : 2 € par mois chacun, et rien pour la maison des fondateurs et le chemin de terre.

## 7. Pourquoi une ferme ne paie pas ses salaires

Chiffres du catalogue (salaire 8 €, cotisations 25 %), calculés et non joués.

**La cause.** Une ferme paie 3 ouvriers 12 mois sur 12 (384 € par an, entretien compris) alors que seule la récolte d'automne dépend d'eux. Elle vend une fois par an, à
un prix calculé pour couvrir une récolte pleine. Or le climat donne en moyenne 93 % d'une récolte pleine : le blé rapporte alors 387 €, soit rien de plus que ses charges.

**Le reste de la chaîne perd davantage.** Résultat par an, avec tous les postes ouverts (4 au grenier, 2 au marché) :

| Habitants nourris | Fermes | Grenier | Marché |
|---|---|---|---|
| 24 | 1 | −445 € | −202 € |
| 72 | 3 | −280 € | −78 € |
| 144 | 6 | −32 € | +108 € |

Un grenier à sec n'achète plus la récolte, et la ferme tombe avec lui. Pourtant le grenier et le marché fonctionnent déjà avec un seul salarié.

**Ce qui change [décidé].**

1. **Des saisonniers** : 1 fermier toute l'année, 3 le mois de la récolte.
2. **Le grain se vend au prix du marché mondial** (1,50 € le panier aujourd'hui), et non plus à un prix tiré des coûts de la ferme. Ce prix doit être une donnée du marché : il est
   aujourd'hui calculé sur les mêmes charges de ferme et baisserait avec elles.
3. **Des équipes à la taille de la ville** : 1 salarié au grenier et 1 au marché au départ, les autres postes s'ouvrent quand la population grandit. Équilibre vers 50 habitants.

**Les saisonniers sur les chantiers.**

- **[décidé]** Hors récolte, ils renforcent la construction. Le mois de la récolte, c'est l'ordre de priorité du joueur qui les ramène aux champs.
- **[décidé]** Une dépêche prévient un peu avant qu'il faut revoir cet ordre.
- **[proposé]** Elle part un mois avant, ouvre l'écran Travail, dit combien de bras manqueront, et ne part pas si l'ordre actuel suffit déjà.
- **[décidé]** Le dépôt de chantier **recrute autant que ses chantiers le demandent** : plus de nombre de postes fixe (2 aujourd'hui).
- **[proposé]** Les postes ouverts sont la somme des équipes que ses chantiers peuvent occuper, déjà au catalogue (`maxBuilders` : 6 pour une maison d'artisans, 4 pour un
  bâtiment simple). Un chantier arrêté faute de matériaux ou d'argent n'en ouvre pas. S'y ajoutent les organisateurs
  à demeure : un seul poste sans chantier, deux dès qu'il y en a un. Plusieurs dépôts se partagent les postes.
- Le joueur garde la main : il peut toujours limiter les postes ouverts et leur priorité dans l'écran Travail.
- La ville paie le travail fait, pas le nombre d'ouvriers : plus de bras finissent plus vite, au même prix. L'entreprise facture 14 € par ouvrier et par mois, qui lui en coûte 10.
- **[proposé]** Le capital de départ du dépôt, calculé sur ses postes, se calcule sur une équipe de 4.
- **[proposé]** La récolte dépend des bras présents **sur tout le mois**. Aujourd'hui elle se joue le premier jour travaillé de l'automne : un ordre changé un jour trop tard
  coûterait les deux tiers de l'année.

**Des récoltes étalées dans l'année.**

- **[décidé]** Les fermes ne récoltent pas toutes au même moment, et de nouvelles denrées complètent le calendrier : la même équipe passe d'un champ à l'autre.
- **[proposé]** Le calendrier, proche du réel ; chaque récolte se vend le mois suivant :

| Mois | Récolte | Conservation hors grenier |
|---|---|---|
| Mai | Navets (nouveau) | 3 mois |
| Juillet | Blé | 6 mois |
| Août | Melons (nouveau) | 1 mois |
| Septembre | Carottes | 3 mois |
| Octobre | Courges (nouveau) | 6 mois |
| Novembre | Olives | 1 mois |
| Décembre | Choux d'hiver | 2 mois |

- De janvier à avril, aucune récolte : c'est la saison des chantiers.
- Les modèles 3D des trois nouvelles cultures sont déjà dans le kit Kenney (`crop_turnip`, `crop_melon`, `crop_pumpkin`). **[décidé]** Icônes : des emojis (melon 🍈, courge 🎃, navet 🌱).
- **[proposé]** Un champ doit être en place 3 mois avant sa récolte, sinon il attend l'année suivante : sans cela, un champ posé la veille donnerait une récolte entière.
  La fiche de construction annonce la première récolte.
- Les postes de saisonniers ne s'ouvrent que le mois de la récolte. Si le joueur place les fermes avant les chantiers, les bras y vont et reviennent seuls : la dépêche
  ne part que si l'ordre en place laisserait des champs sans bras.
- La variété de nourriture compte toujours 5 aliments au plus pour la santé.

Résultat attendu d'une ferme de blé, récolte entièrement vendue, charges de 164 € par an au lieu de 384 € :

| Année | Reste |
|---|---|
| Ordinaire | +268 € |
| Moyenne sur le long terme | +240 € |
| Mauvaise | +182 € |
| Désastreuse | +74 € |

- **[décidé]** Le capital de départ mène la ferme jusqu'à sa première vente (164 € au plus au lieu de 384 €).
- **[décidé]** Pas de prime aux salariés : une entreprise saine paie des salaires, cela suffit.

**L'élevage.**

- **[décidé]** On ajoute l'élevage, nourri en partie au blé (le fourrage), avec les animaux du kit Kenney.
- **[proposé]** Deux élevages pour commencer, un éleveur chacun toute l'année (compétence de fermier) :

| | Poulailler | Étable à vaches |
|---|---|---|
| Donne chaque mois | 8 paniers d'œufs | 8 paniers de lait |
| Fourrage | 4 paniers de blé par mois | 4 par mois de novembre à mars, l'herbe le reste de l'année |
| Prix de vente du panier | 2,80 € | 2,50 € |
| Reste par an | +38 € | +60 € |
| Nourrit | 8 personnes | 8 personnes |

- Charges comptées : 12 € par mois (salaire, cotisations, entretien) et le blé à 1,80 € au grenier.
- **[proposé]** Le blé va d'abord aux habitants, puis aux élevages, puis aux coopératives, puis à l'export.
- **[proposé]** Sans fourrage, l'élevage ne produit plus ; les animaux ne meurent pas.
- **[décidé]** Les animaux se voient et bougent dans un enclos clôturé.
- **[proposé]** Œufs et lait se gardent 1 mois hors grenier.
- Modèles : vache et poussin sont dans l'archive Kenney fournie par le joueur, à extraire. **[décidé]** Icônes : des emojis (œufs 🥚, lait 🥛, poulailler 🐔, étable 🐄).

## 7 bis. La ville lance, puis se retire

- **[décidé]** La ville subventionne beaucoup au départ. Si le joueur le choisit, elle prend des parts en échange, touche les dividendes, puis revend ses parts.
- Prise de parts, dividendes de janvier et vente à la société des fondateurs existent déjà.
- **[décidé]** Les parts se vendent **à leur valeur du moment** (et non plus au prix coûtant), à la société des fondateurs et aux ménages qui ont de l'épargne. La ville
  enregistre le gain ou la perte.
- **[décidé]** C'est le noyau d'un **chantier à part** : le financement des ménages et de la ville par le capital. Ici on ne construit que la vente et les dividendes.

## 7 ter. Le commerce avec les autres villes

- **[décidé]** Le prix étranger n'est pas relevé : il reste celui du marché.
- Au prix du marché, 10 paniers de blé coûtent 18 € au grenier et se vendent 20 à 22 € : l'export reste possible, avec une petite marge.
- **[écarté]** Aucune baisse des commandes quand nous n'achetons rien à une ville : la réciprocité n'entre pas dans ce plan.

## 8. Ordre du travail

1. Usure et entretien ; saisonniers, prix du grain, équipes du grenier et du marché.
2. Cotisations et allocations liées au percepteur.
3. Repas quotidiens et réserve périssable dans chaque maison.
4. Activités libres et ordre de travail par catégorie.
5. Arrivées et départs par groupe, marcheurs ; nouvelles cultures, puis élevage.
6. Aide au logement, dépêche, résumé des aides, vente des parts de la ville.
7. Ville de départ (JSON corrigé directement), règles écrites (`CLAUDE.md`, `src/contexts/employment/docs/rules.md`), scénarios de parité.

Les longues simulations de la ville de départ seront à réenregistrer à la fin, avec l'accord du joueur.

Le navet a son propre emoji (🫜), mais il est trop récent : beaucoup de téléphones afficheraient un carré vide. D'où 🌱.

## 9. À confirmer

1. Un entretien de 2 € pour les bâtiments qui n'en ont pas.
2. Les autres chiffres et règles marqués **[proposé]**.
