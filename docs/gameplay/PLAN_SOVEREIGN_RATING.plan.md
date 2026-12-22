# Note de crédit et emprunt d'un État

Statut (2026-12-22) : **étapes 1 à 3 codées** (mesures, note et affichage, taux, durée et accès ; plafond et pénalités retirés), pas encore essayées dans le navigateur. **Restent les étapes 4 (obligations) et 5 (défaut et prêteur en dernier recours).**

Choix faits en codant :
- la revue annuelle lit les comptes de la dernière année pleine ; la première année, seuls les impayés déplacent la note ;
- le montant maximal d'une ville partenaire porte sur tout ce que la ville lui doit, plus sur un seul prêt (sans plafond d'endettement, rien ne limitait le nombre de prêts) ;
- la banque de la ville prête jusqu'à CCC, le prêt commercial jusqu'à B.

Pas encore pris en compte par la note : la taille et la variété de l'économie au-delà du PIB, les défauts passés une fois remboursés (étape 5), les avoirs en devises.

## L'idée

Une ville du jeu est un État. Un État endetté trouve encore des prêteurs : ce qui change, c'est **le prix**, **la durée** et **qui accepte**. Une grosse dette n'est pas en soi
une mauvaise dette : Singapour a une dette brute de plus de 150 % de son PIB et la meilleure note, parce qu'elle détient plus qu'elle ne doit et n'emprunte pas pour ses
dépenses courantes.

## La note

Échelle : AAA, AA, A, BBB, BB, B, CCC, et D (défaut). BBB et au-dessus : « investissement » ; en dessous : « spéculatif ».

Elle est calculée à partir du journal, jamais saisie. Les critères, tous lisibles dans ce que le jeu enregistre déjà :

| Critère | Ce qu'on lit | Ce qu'il distingue |
|---|---|---|
| Poids de la dette | dette **nette** / PIB | un créancier net d'un débiteur net |
| Charge de la dette | intérêts et capital dus dans l'année / recettes | une dette longue et bon marché d'un mur d'échéances |
| Liquidité | trésorerie et avoirs en devises | la capacité à tenir un mauvais trimestre |
| Détenteurs | part de la dette due dans la ville, part due à l'étranger | une dette qui reste dans l'économie d'une dette qui en sort |
| Usage | emprunts face aux investissements (constructions, participations) | bâtir d'un combler un déficit |
| Équilibre | solde courant sur plusieurs années | une tendance d'un accident |
| Économie | taille du PIB, nombre et variété des entreprises | la résistance à une crise |
| Paiements | impayés en cours, défauts passés (ils pèsent des années) | la parole tenue |

La monnaie compte aussi : les hameaux partagent celle de la fédération et aucun n'en crée seul. Comme dans la zone euro, un État ne peut pas rembourser en imprimant.

La note est revue chaque année, et aussitôt en cas d'impayé. Un changement fait l'objet d'une dépêche qui dit **quels critères** l'ont causé : le joueur doit savoir quoi corriger.

## Ce que la note change

- **Le taux** : taux directeur + une prime selon la note (presque rien en AAA, très cher en CCC). Elle remplace les pénalités de « santé financière ».
- **La durée** : les longues durées se ferment quand la note baisse.
- **Les prêteurs** : chacun a sa note minimale.
- **Le plafond d'endettement disparaît** : le marché ferme par le prix, pas par une règle à 60 % du PIB.
- **Un impayé** ne bloque pas tout emprunt ; il dégrade la note.

## Qui prête à un État

| Prêteur | Forme | Exigence |
|---|---|---|
| Banques de la ville | prêt à échéances constantes (existant) | réserves et fonds propres de la banque |
| Marché obligataire | **obligations** : intérêts réguliers, capital rendu d'un bloc à la fin | la note fixe le taux ; en spéculatif, peu d'acheteurs |
| Villes partenaires | prêt (existant) | relation commerciale, note minimale propre à chaque ville |
| Prêteur en dernier recours | prêt sous conditions (hausses d'impôts, dépenses réduites) | quand plus personne ne prête |

Les obligations sont la façon dont un État emprunte réellement : on rembourse une émission avec la suivante, et le risque est de ne plus trouver preneur à l'échéance. Les
ménages, les entreprises et les banques de la ville peuvent en acheter : la dette reste alors dans l'économie.

## Ordre de construction

1. Les mesures manquantes (charge de la dette, usage des emprunts, historique des impayés).
2. La note, sa grille et son affichage avec le détail des critères.
3. Le taux, la durée et l'accès selon la note ; retrait du plafond et des pénalités de santé financière.
4. Les obligations (émission, souscription, coupons, remboursement), navigateur et serveur.
5. Le défaut et le prêteur en dernier recours.

Tous les seuils seront des premières valeurs, dans un catalogue, à régler en jouant.

## Décidé (2026-12-22)

1. **Les obligations** font partie du chantier : c'est ainsi qu'un État emprunte.
2. **Après un défaut**, un prêteur en dernier recours impose ses conditions : la ville n'est pas seulement privée de crédit.
3. **Une ville neuve part en BBB**, faute d'histoire.
