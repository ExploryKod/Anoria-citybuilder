# Ordres de stockage d'un entrepôt

Vaut pour l'entrepôt, le grenier et l'entrepôt commercial. La règle est écrite une fois : `HubStorageOrdersPolicy.js` (navigateur) et `storage.rs` (serveur).

## La règle

- **Plafond** : la part de l'entrepôt qu'un bien peut remplir (30 % par défaut, de 10 à 100 %).
- **Priorité** : le joueur range des biens dans l'ordre. Chacun a sa place **gardée**, jusqu'à son plafond ou jusqu'à ce que laissent les précédents : trois biens à 40 % ont 40, 40 et 20 % ; un quatrième n'a rien.
- **Les autres biens** se partagent le reste : premier arrivé, premier servi.
- Changer l'ordre d'un entrepôt plein **ne jette rien**. C'est un but : l'écran dit combien de places un bien attend et qui les occupe.
- **Vider le surplus** : le joueur choisit les cases libres des autres entrepôts ; les biens partent au rythme de l'entrepôt (`emptyRate` par jour et par bien). Si la destination se remplit entre-temps, l'envoi attend et l'écran le dit.
- Un **accord d'import** partage la ligne et le plafond de son bien. Il cède sa place de lui-même quand un bien rangé la demande : il n'a rien coûté.
- Un import respecte le plafond et le mode « Refuser ».

## Pourquoi

| Choix | Raison |
|---|---|
| Place gardée, même vide, et non prêtée | Une place prêtée serait à reprendre à un bien déjà là : la priorité ne tiendrait qu'une fois l'entrepôt vidé. |
| Seuls les biens rangés par le joueur ont une place gardée | Avec 30 % par défaut, les trois ou quatre premiers biens du catalogue prendraient tout, sans que le joueur ait rien demandé. |
| Une seule ligne par bien importé (accords et stock) | Ce sont les mêmes unités, avant et après leur arrivée : deux plafonds les compteraient deux fois. |
| Le joueur vide lui-même le surplus | Un départ automatique déplacerait des biens à chaque essai de classement. |
| Pas de date promise | Le départ dépend des ventes : l'écran montre les places qui manquent, pas un jour. |

## Où c'est rangé

Sur la ligne du bâtiment : `hubStorageOrders` (mode et plafond par bien), `hubStoragePriority` (les biens rangés, dans l'ordre), `hubTransfers` (les envois en cours). Le partage lui-même n'est jamais écrit : il est recalculé.
