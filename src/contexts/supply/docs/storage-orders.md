# Ordres de stockage d'un entrepôt

Vaut pour l'entrepôt, le grenier et l'entrepôt commercial. La règle est écrite une fois : `HubStorageOrdersPolicy.js` (navigateur) et `storage.rs` (serveur).

## La règle

- **Plafond** : la part de l'entrepôt qu'un bien peut remplir (30 % par défaut, de 10 à 100 %).
- **Priorité** : le joueur range des biens dans l'ordre. Chacun a sa place **gardée**, jusqu'à son plafond ou jusqu'à ce que laissent les précédents : trois biens à 40 % ont 40, 40 et 20 % ; un quatrième n'a rien.
- **Les autres biens** se partagent le reste : premier arrivé, premier servi.
- Changer l'ordre d'un entrepôt plein **ne jette rien**. C'est un but : l'écran dit combien de places un bien attend et qui les occupe.
- **Vider le surplus** : le joueur choisit les cases libres des autres entrepôts ; les biens partent au rythme de l'entrepôt (`emptyRate` par jour et par bien). Si la destination se remplit entre-temps, l'envoi attend et l'écran le dit.
- **Un envoi est une vente**, celui du joueur comme celui du mode « Vider » : deux entrepôts sont deux entreprises. Le prix est celui de tout entrepôt (son coût moyen, sa marge, moins cher si le bien est près de se gâter).
  - L'acheteur n'achète que ce que sa caisse et son crédit lui permettent ; sinon l'envoi attend (`unpaid`). L'entrepôt commercial achète sans cette limite, comme pour ses autres achats.
  - La livraison est notée `hub_to_hub`. Le règlement du mois écrit la vente (707) et l'achat (607), et ce que l'acheteur a payé entre dans son coût moyen : **il revend plus cher le mois suivant**.
  - Un accord n'a pas de prix : il change d'entrepôt pour rien.
- **La prévision** (`QuoteHubTransfer.js`) montre avant de confirmer ce que chacun paie ou gagne, et le prix de revente avec et sans l'achat. Elle est aux prix du jour : l'envoi dure plusieurs jours, et un prix peut changer avec le mois.
- Un **accord d'import** partage la ligne et le plafond de son bien. Il cède sa place de lui-même quand un bien rangé la demande : il n'a rien coûté.
- Un import respecte le plafond et le mode « Refuser ».

## Pourquoi

| Choix | Raison |
|---|---|
| Place gardée, même vide, et non prêtée | Une place prêtée serait à reprendre à un bien déjà là : la priorité ne tiendrait qu'une fois l'entrepôt vidé. |
| Seuls les biens rangés par le joueur ont une place gardée | Avec 30 % par défaut, les trois ou quatre premiers biens du catalogue prendraient tout, sans que le joueur ait rien demandé. |
| Une seule ligne par bien importé (accords et stock) | Ce sont les mêmes unités, avant et après leur arrivée : deux plafonds les compteraient deux fois. |
| Le joueur vide lui-même le surplus | Un départ automatique déplacerait des biens à chaque essai de classement. |
| Vendu avec la marge habituelle, pas à prix coûtant | Vider un entrepôt doit avoir une conséquence : chaque intermédiaire de plus rend le bien plus cher. À prix coûtant, le transfert serait presque anodin. |
| Pas de frais de transport | Aucun trajet dans la ville n'en a, et aucune entreprise ne les encaisserait. |
| Pas de date promise | Le départ dépend des ventes : l'écran montre les places qui manquent, pas un jour. |

## Où c'est rangé

Sur la ligne du bâtiment : `hubStorageOrders` (mode et plafond par bien), `hubStoragePriority` (les biens rangés, dans l'ordre), `hubTransfers` (les envois en cours). Le partage lui-même n'est jamais écrit : il est recalculé.
