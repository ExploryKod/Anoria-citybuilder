# Plan : mettre le serveur en ligne

Ce fichier est un plan : ce qui est fait et ce qui reste à faire. Le fonctionnement, les choix et leurs raisons sont dans [server.md](server.md).

Le but : jouer en ligne sur [urbanicompta.fr](https://www.urbanicompta.fr/), depuis un PC ou un téléphone, avec les jours calculés par le serveur.

## Où on en est (21 décembre 2026)

| Sujet | Ce qui est en place dans le code |
|---|---|
| Reconnexion | le jeu attend, se reconnecte, renvoie la partie et rejoue le jour |
| Mode serveur par défaut | `VITE_SIMULATION_MODE=server` |
| Comptes | `deploy/account.sh`, compte `demo` |
| Sécurité | cookie de session, expiration, déconnexion, origines autorisées |
| Déploiement | `deploy/server.sh`, service systemd, configuration nginx |
| Limite des essais de connexion | dans nginx et dans le serveur (`tower_governor`), essayée sur un serveur temporaire |
| Limites du compte `demo` | sauvegardes, tailles, parties ouvertes, essayées sur un serveur temporaire ; mémoire du service plafonnée (pas encore essayé sur le VPS) |
| Mots de passe | 20 caractères au moins, quatre types |

Les tests passent, mais **rien n'a encore été essayé dans un navigateur ni sur le VPS**.

## Reste à faire, dans l'ordre

1. **Essayer en local** (`cargo play` et `pnpm dev`) : connexion, quelques mois sur une partie existante et sur une partie neuve, coupure du serveur puis reprise, sauvegarde, chargement, déconnexion.
2. **Mettre en ligne** : suivre [la première installation](server.md#la-première-fois). Avant, mettre à l'abri les parties de `demo` à garder.
3. **Vérifier en ligne**, sur PC et sur téléphone : connexion, reprise après mise en veille, durée du début de mois et données consommées (ni l'une ni l'autre n'est mesurée).
4. **Sauvegarder la base automatiquement** : aujourd'hui la copie est manuelle.
