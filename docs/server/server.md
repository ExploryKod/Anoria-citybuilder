# Le serveur d'Anoria

Le serveur est écrit en Rust (`anoria-rs/`). Il garde les comptes et les parties sauvegardées dans un fichier SQLite, et calcule les jours de la partie ouverte.

- [Les commandes de tous les jours](#les-commandes-de-tous-les-jours)
- [Changer de mode](#changer-de-mode)
- [Ce qui change par rapport à un site classique](#ce-qui-change-par-rapport-à-un-site-classique)
- [Installer le serveur sur un VPS](#installer-le-serveur-sur-un-vps)
- [La connexion et sa sécurité](#la-connexion-et-sa-sécurité)
- [Les choix et leurs raisons](#les-choix-et-leurs-raisons)
- [Le plan en cours](#le-plan-en-cours)

## Les commandes de tous les jours

Toutes se lancent depuis la racine du dépôt, sauf mention contraire.

### En local

| Pour | Commande |
|---|---|
| Exporter les catalogues (avant le serveur, et après chaque changement de catalogue) | `pnpm catalog:export` |
| Lancer le serveur, optimisé (pour jouer) | `cargo play` (depuis `anoria-rs/`) |
| Lancer le serveur, pour déboguer | `cargo ville` (depuis `anoria-rs/`) |
| Lancer le jeu | `pnpm dev`, puis ouvrir `http://localhost:5173` |
| Tester le serveur | `cargo test --manifest-path anoria-rs/Cargo.toml -p anoria-server` |

Si le terminal ne trouve pas `cargo` : `source "$HOME/.cargo/env"`.

En local, les sauvegardes sont dans `saves/anoria.db`.

Le serveur n'accepte que les pages dont l'adresse lui est donnée (`--origin`). `cargo play` et `cargo ville` autorisent `http://localhost:5173` (`anoria-rs/.cargo/config.toml`). Pour jouer depuis un téléphone sur le même réseau, lancer `pnpm dev --host` (seulement sur un réseau de confiance, avec Vite à jour : [pourquoi](../security/dependencies.md#les-choix-et-leurs-raisons)) et ajouter l'adresse du PC :

```bash
cargo play --origin http://192.168.1.20:5173
```

### En ligne

| Pour | Commande |
|---|---|
| Tout publier (le serveur, puis le jeu) | `bash deploy/deploy.sh` |
| Publier le jeu seul | `bash deploy/front.sh` |
| Publier le serveur seul (et les catalogues) | `bash deploy/server.sh` |
| Créer un compte, ou changer son mot de passe | `bash deploy/account.sh <pseudo>` |
| Voir les journaux du serveur | `ssh anoria-deploy journalctl --user -u anoria-server -f` |
| Voir son état | `ssh anoria-deploy systemctl --user status anoria-server` |
| Le redémarrer | `ssh anoria-deploy systemctl --user restart anoria-server` |
| Jouer depuis `pnpm dev` sur le serveur du VPS | `ssh -N -L 3000:127.0.0.1:3000 anoria-deploy` |

**Après un changement de règle ou de catalogue, publier le serveur et le jeu**, sinon les deux ne calculent plus la même chose.

### Les comptes

Il n'y a pas d'inscription : les comptes se créent avec `deploy/account.sh`. Le mot de passe fait au moins 20 caractères et mêle minuscules, majuscules, chiffres et symboles : le tirer dans un gestionnaire de mots de passe (Proton Pass, par exemple) et le coller à l'invite, où il ne s'affiche pas. Le compte `demo`, public, fait exception. Sans adresse courriel, un mot de passe oublié ne se récupère pas, mais on peut en donner un nouveau avec la même commande.

Le compte de démonstration est ouvert à tous :

- pseudo `demo`, mot de passe `demonstration@1234` ;
- **ses parties et ses profils sont partagés** : chacun peut les écraser ou les supprimer.

Chaque compte garde au plus 20 parties.

### Sauvegarder la base

Rien ne la copie automatiquement. Avec `sqlite3` installé sur le VPS :

```bash
ssh anoria-deploy 'sqlite3 anoria-server/saves/anoria.db ".backup anoria-server/saves/copie.db"'
scp anoria-deploy:anoria-server/saves/copie.db ./anoria-$(date +%F).db
```

Ne pas copier `anoria.db` avec `cp` pendant que le serveur tourne : les dernières écritures sont dans un fichier à côté (`anoria.db-wal`).

## Changer de mode

Deux modes calculent les jours de jeu :

| Mode | Qui calcule | Quand l'utiliser |
|---|---|---|
| `server` (par défaut) | le serveur Rust | le VPS fait tourner le serveur |
| `js` | le navigateur | hébergement qui ne sert que des fichiers (Vercel, Netlify…) |

**Le mode publié** se règle dans `.env` (modèle : `.env.example`), puis demande une nouvelle publication :

```bash
VITE_SIMULATION_MODE=server   # ou js
```

La valeur est obligatoire. Sur Vercel ou Netlify, la déclarer dans les variables d'environnement du projet.

**Le joueur** peut aussi changer de mode dans les paramètres de l'accueil, avant d'ouvrir une partie. Son choix est gardé dans son navigateur et passe avant le mode publié.

En mode `server` :

- il faut être connecté pour jouer ;
- si la connexion tombe, le jeu attend, se reconnecte et reprend ; il ne bascule pas seul en `js`.

Sur un hébergement sans serveur, il n'y a ni comptes ni sauvegardes en ligne.

## Ce qui change par rapport à un site classique

Le montage est le même qu'avec un backend Node ou Go. Rust joue le rôle du backend, et SQLite remplace le serveur de base de données par un simple fichier.

```
Téléphone / PC (navigateur)
        │ https + wss
        ▼
      nginx (certificat Certbot)
        ├── /              → fichiers du jeu (/var/www/anoria/current)
        ├── /anoria-api/   → 127.0.0.1:3000   (REST : connexion, sauvegardes)
        └── /anoria-ws     → 127.0.0.1:3000   (WebSocket : calcul des jours)
                                   │
                           anoria-server (Rust)
                                   │
                           saves/anoria.db (SQLite)
```

| D'habitude | Ici |
|---|---|
| Build React ou Next servi par nginx | Build Vite (JavaScript sans framework, Three.js) servi par nginx |
| Express, Nest, Gin ou Laravel | Axum, une bibliothèque web Rust |
| Un binaire Go, géré par systemd | Un binaire Rust, géré par systemd |
| MySQL ou Postgres | Un fichier SQLite, sans service à installer |

Comme en Go, on compile sur son PC et on envoie le binaire : **rien de Rust à installer sur le VPS**.

### La différence principale

D'habitude, la base du serveur est la référence et le front l'affiche. Ici, **la partie en cours vit dans le navigateur** (IndexedDB). Le serveur a deux rôles distincts :

1. **Les sauvegardes**, dans les deux modes : un instantané de la partie, rangé dans SQLite. C'est ce qui permet de sauvegarder sur un PC et de reprendre sur un téléphone.
2. **Le calcul des jours**, en mode `server` : le serveur garde une copie de la partie en mémoire, avance d'un jour et renvoie les changements. Les actions du joueur, comme construire, restent traitées en JavaScript.

### Pourquoi un WebSocket

En HTTP classique, chaque question ouvre un échange que le serveur oublie ensuite. Le WebSocket est une connexion qui reste ouverte : le jeu envoie la partie une fois, puis demande seulement « avance d'un jour ». La partie est renvoyée quand le joueur la modifie et au début de chaque mois, ce qui consomme des données sur mobile.

## Installer le serveur sur un VPS

### Ce qu'il faut

**Sur son PC**

- `pnpm`, Rust (`cargo`), `rsync`, `ssh` ;
- dans `~/.ssh/config`, un alias `anoria-deploy` vers l'utilisateur de déploiement :

```
Host anoria-deploy
  HostName <adresse du VPS>
  User <utilisateur de déploiement>
  IdentityFile ~/.ssh/<sa clé>
```

**Sur le VPS**

- un Linux de même architecture que le PC, avec une bibliothèque C (glibc) au moins aussi récente ;
- `nginx`, `certbot`, `rsync`, et `sqlite3` pour les sauvegardes de la base ;
- le dossier `/var/www/anoria/releases`, accessible en écriture à l'utilisateur de déploiement ;
- un nom de domaine qui pointe vers le VPS.

### La première fois

Ces étapes ajoutent le serveur à un site **déjà publié en HTTPS** (nginx, certificat, `/var/www/anoria`, `snippets/anoria-security.conf`). Pour monter ce site : [deploy.plan.md](../deploy.plan.md).

Avant de commencer, regarder la place libre du VPS (`df -h`) : les sauvegardes peuvent prendre jusqu'à 2 Go, et chaque copie de la base autant (voir [le plafond global](#les-limites-par-compte)).

1. **Laisser le service tourner une fois déconnecté** (sur le VPS) :

   ```bash
   sudo loginctl enable-linger <utilisateur de déploiement>
   ```

2. **Installer les fichiers nginx**, depuis le PC. Il faut un second alias dans `~/.ssh/config`, `anoria`, vers un utilisateur du VPS qui a droit à `sudo` :

   ```bash
   bash deploy/nginx.sh --first
   ```

   Le fichier du site (`/etc/nginx/sites-enabled/anoria`) garde son domaine et les lignes HTTPS de Certbot ; ses routes passent dans `snippets/anoria-site.conf`, qui vient du dépôt. Si nginx refuse, tout est remis comme avant. **Ne jamais remplacer ce fichier** par `deploy/nginx/anoria.conf`.

3. **Publier**, depuis le PC :

   ```bash
   bash deploy/deploy.sh
   ```

   Il publie le serveur (`server.sh`), puis le jeu (`front.sh`), et augmente le numéro de version dans `package.json` à chaque publication.

4. **Créer son compte** : `bash deploy/account.sh <pseudo>`. Le compte `demo` se crée tout seul au démarrage du serveur.

5. **Vérifier** : ouvrir le site, se connecter, ouvrir une partie, la sauvegarder puis la charger.

### Mettre à jour un serveur déjà installé

| Ce qui a changé | À faire |
|---|---|
| le jeu (`src/`, les pages) | `bash deploy/front.sh` |
| le serveur, les règles, un catalogue, `anoria-server.service` | `bash deploy/deploy.sh` |
| un fichier de `deploy/nginx/` (une nouvelle page, un en-tête, une limite) | `bash deploy/nginx.sh` |

`nginx.sh` envoie les fichiers, les contrôle (`nginx -t`) et recharge nginx ; s'ils sont refusés, il remet les anciens. Il est à part parce qu'il demande le mot de passe `sudo`. `front.sh` prévient quand les routes du VPS ne sont plus celles du dépôt. Les versions d'avant restent sur le VPS dans `/var/backups/anoria-nginx/`.

La règle des mots de passe s'applique à la création d'un compte ou au changement de mot de passe : un compte plus ancien garde le sien tant qu'on ne relance pas `deploy/account.sh`.

Pour un autre nom de domaine, changer les `--origin` dans `deploy/anoria-server.service` et le `server_name` de nginx.

### Les fichiers

| Fichier | Rôle |
|---|---|
| `deploy/deploy.sh` | met tout en ligne : `server.sh`, puis `front.sh` |
| `deploy/front.sh` | construit et publie le jeu |
| `deploy/server.sh` | compile, envoie et redémarre le serveur |
| `deploy/anoria-server.service` | le service systemd |
| `deploy/account.sh` | crée un compte sur le VPS |
| `deploy/nginx.sh` | envoie les fichiers nginx et recharge nginx |
| `deploy/nginx/install.sh` | la partie de `nginx.sh` qui tourne sur le VPS : copie, contrôle, retour en arrière |
| `deploy/nginx/anoria-site.conf` | les routes du site et le cache |
| `deploy/nginx/anoria-security.conf` | les en-têtes de sécurité |
| `deploy/nginx/anoria.conf` | modèle du fichier du site (domaine) pour un nouveau VPS, jamais envoyé |
| `deploy/nginx/anoria-server.conf` | le relais vers le serveur |
| `deploy/nginx/anoria-limits.conf` | les limites par visiteur |

Sur le VPS, tout le serveur tient dans `~/anoria-server/` : le binaire, `catalogs/` et `saves/anoria.db`.

### En cas de problème

| Symptôme | Cause probable |
|---|---|
| « connexion perdue, reconnexion… » qui dure | serveur arrêté (voir son état et ses journaux), ou bloc `/anoria-ws` absent de nginx |
| Connexion refusée en WebSocket (403) | l'adresse de la page n'est pas dans les `--origin` |
| « Le serveur de sauvegarde est injoignable » | serveur arrêté, ou blocs `/anoria-api` absents |
| Le serveur ne démarre pas | catalogues absents, ou aucun `--origin` : lire les journaux |
| « the proxy gives no X-Real-IP, the login is refused » | la ligne `proxy_set_header X-Real-IP $remote_addr;` manque dans le bloc `/anoria-api/session` de nginx |

## La connexion et sa sécurité

- Les mots de passe sont hachés avec `argon2` ; un pseudo inconnu répond dans le même temps qu'un mauvais mot de passe.
- La session est un cookie `HttpOnly`, `SameSite=Strict`, et `Secure` sur le site publié : la page ne peut pas le lire.
- Une session inutilisée 30 jours est fermée. « Déconnexion » la ferme sur le serveur.
- Un visiteur sans session ne peut envoyer que 4 Ko sur le WebSocket.
- Les essais de connexion sont limités par adresse, deux fois : par nginx (`deploy/nginx/anoria-limits.conf`) et par le serveur lui-même (`tower_governor` : 5 d'affilée, puis un toutes les 6 secondes, réponse 429). Seule la connexion est comptée.
- Le serveur connaît l'adresse du visiteur par l'en-tête `X-Real-IP`, que posent nginx et le serveur de développement. **Sans lui, toute connexion est refusée** (erreur 500). Il n'est cru que parce que le serveur n'écoute que sa propre machine.
- La limite est par adresse, pas par compte : des essais venant de nombreuses adresses passent. La force des mots de passe (20 caractères au moins, tirés au hasard) reste la protection.

### Les limites par compte

Le compte `demo` est public : n'importe qui l'utilise. Il est donc tenu serré, pour que le VPS ne puisse pas être vidé de ses ressources. Les valeurs sont dans `limits_of` (`store.rs`), sauf le nombre de parties `demo` ouvertes (`main.rs`).

| Limite | `demo` | Autres comptes |
|---|---|---|
| Sauvegardes | 3 | 20 |
| Taille d'une sauvegarde | 16 Mo | 64 Mo |
| Noms de joueurs | 5 | 20 |
| Parties ouvertes en même temps, pour tous | 3 | sans limite |
| Taille d'une partie envoyée au serveur | 32 Mo | 256 Mo |
| Partie ouverte sans activité | fermée après 10 minutes, le jeu se reconnecte au jour suivant | gardée |

Pour situer : la ville de départ, au bout de 107 jours, pèse environ 4 Mo.

Le service lui-même est plafonné à 60 % de la mémoire du VPS et passe après le reste (`MemoryMax`, `Nice` dans `anoria-server.service`). nginx limite aussi la cadence des appels et le nombre de connexions par adresse. Un visiteur sans session est refusé avant que ce qu'il envoie soit lu.

**Plafond global** : toutes les sauvegardes réunies ne dépassent pas 2 Go (`TOTAL_SAVE_BYTES`, `store.rs`). Au-delà, le serveur refuse d'en écrire (507). Le fichier SQLite est un peu plus gros, et chaque copie de la base en prend autant : choisir la valeur d'après le disque libre du VPS. La fenêtre des sauvegardes montre la place prise par une barre.

**Ce que voit le joueur** :

- la fenêtre des sauvegardes affiche le nombre gardé, le maximum et la taille permise, et dit quand la limite est atteinte ou la partie trop lourde ;
- le panneau des profils affiche le maximum et retire le formulaire quand il est atteint ;
- si le serveur refuse de calculer (places de démonstration prises, partie trop lourde, connexion annulée), le jeu se met en pause avec une fenêtre qui dit pourquoi et quoi faire ;
- à partir de 80 % de la taille permise, le bandeau du serveur l'indique.

Ces valeurs viennent du serveur (`GET /api/session`, message `ready`) : elles ne sont pas recopiées dans le jeu.

Restent possibles : un visiteur peut occuper les 3 places de démonstration, ou effacer les sauvegardes `demo` des autres. Le VPS n'en souffre pas.

## Les choix et leurs raisons

| Choix | Raison | Écarté |
|---|---|---|
| Serveur en Rust | la migration de la simulation vers Rust est décidée, au-delà du seul gain de vitesse | un backend Node ou Go à côté de la simulation |
| SQLite | un seul fichier, sans service à installer ni à surveiller, assez pour quelques joueurs | PostgreSQL, MySQL |
| La partie en cours reste dans le navigateur | la sauvegarde y est complète, et une coupure ne perd pas de jour | le serveur comme seule référence |
| Le serveur n'écrit une partie sur disque que sous un nom donné par le joueur | quitter le jeu ne doit rien laisser d'autre que les sauvegardes voulues ; la partie ouverte ne vit qu'en mémoire, le temps de la connexion | une sauvegarde automatique, une reprise de partie côté serveur |
| WebSocket pour les jours, HTTP pour les comptes et sauvegardes | la partie reste en mémoire côté serveur entre deux jours | renvoyer la partie à chaque jour |
| Mode serveur par défaut, `js` sur hébergement statique | le jeu doit rester publiable sans serveur | basculer seul en `js` quand le serveur ne répond pas : cela cacherait la panne |
| Pas d'inscription | peu de joueurs, connus ; ni courriel ni données personnelles à gérer | formulaire d'inscription |
| Un compte `demo` public | chacun peut essayer une partie | un compte par testeur |
| Session en cookie `HttpOnly` | un script de la page ne peut pas la lire | jeton dans `localStorage` |
| Origines déclarées au lancement | une page d'un autre site ne peut pas ouvrir de partie | accepter toute origine, ou seulement `localhost` |
| Le serveur n'écoute que sa propre machine | seul nginx, qui porte le HTTPS et les limites, l'atteint | l'exposer directement |

## Le plan en cours

La mise en ligne et ce qu'il reste à faire : [server.plan.md](../plan/server.plan.md). La migration vers Rust : [perf.language.plan.md](../plan/perf.language.plan.md).
