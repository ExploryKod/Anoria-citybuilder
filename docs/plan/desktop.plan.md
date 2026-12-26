# Plan : Anoria en application de bureau

[← Sommaire de la documentation](../README.md)

État : **plan seul, rien n'est construit** (26 décembre 2026).

But : télécharger Anoria, cliquer sur son icône et jouer, comme un jeu Steam. Pas de navigateur, pas de terminal, pas d'adresse `localhost`, pas de connexion internet ; tout est gardé sur l'ordinateur.

- [1. Ce qu'on construit](#1-ce-quon-construit)
- [2. Les choix et leurs raisons](#2-les-choix-et-leurs-raisons)
- [3. Ce qui existe déjà](#3-ce-qui-existe-déjà)
- [4. Les étapes](#4-les-étapes)
- [5. Où sont les données](#5-où-sont-les-données)
- [6. La carte Nvidia](#6-la-carte-nvidia)
- [7. Plus tard : Windows et Steam](#7-plus-tard--windows-et-steam)
- [8. Risques](#8-risques)
- [9. À décider](#9-à-décider)
- [10. Sources](#10-sources)

## 1. Ce qu'on construit

```
Anoria (une icône, une fenêtre)
 ├── Electron : la fenêtre et la carte graphique
 │     └── les pages du jeu, lues sur le disque (app://anoria/…)
 │            │  messages internes, aucun port réseau
 │            ▼
 └── anoria-local : le programme Rust, lancé et fermé avec la fenêtre
        ├── calcule les jours (le même code que le serveur en ligne)
        └── sauvegardes : ~/.local/share/anoria/anoria.db
```

La version en ligne reste, avec le même code de jeu. Seule la façon de parler à Rust change.

## 2. Les choix et leurs raisons

| Choix | Pourquoi | Écarté |
|---|---|---|
| **Electron** | il embarque Chromium, le moteur sur lequel le jeu est joué aujourd'hui : même rendu partout | **Tauri** : plus léger, mais il utilise le WebKit du système sous Linux, plus risqué pour la 3D avec Nvidia. **Godot, Unity, Rust natif** : tout l'affichage serait à réécrire |
| **Aucun port réseau** : le jeu et Rust se parlent par l'entrée et la sortie du programme | pas de conflit de port, pas de pare-feu, aucun autre programme ne peut s'y connecter ; pareil sous Windows | **un serveur caché sur `127.0.0.1`** : moins de code, mais c'est `localhost` sous un autre nom, et le port 3000 peut être pris |
| **Les pages servies par `app://anoria/`** | une vraie origine, stable : la base du jeu et les réglages sont retrouvés à chaque lancement | **`file://`** : les chemins `/game` et `/icons` ne marchent pas |
| **Pas de compte sur l'ordinateur** | on est chez soi, un mot de passe n'y protège rien | garder l'écran de connexion |
| **Rust calcule, comme en ligne** | un seul mode à vérifier, et c'est le mode par défaut | le mode `js` seul : il n'a pas de sauvegardes |

## 3. Ce qui existe déjà

| Élément | État |
|---|---|
| Calcul des jours (`protocol.rs`) | ne connaît pas le réseau : un message reçu, une réponse. **Réutilisable tel quel** |
| Sauvegardes (`store.rs`, SQLite) | réutilisable ; les limites (20 parties, 64 Mo chacune) sont faites pour le VPS |
| Build du jeu (`dist/`) | 98 Mo, dont 23 Mo d'archives `.zip` à exclure, comme `deploy/front.sh` |
| Polices et images | déjà dans le build, rien à télécharger |

Quatre endroits du code supposent un navigateur et un site :

| Où | Aujourd'hui | Sur l'ordinateur |
|---|---|---|
| `composition/remoteSimulation.js`, `three/serverMode.js` | ouvre un `WebSocket` sur l'adresse de la page | reçoit son moyen de communiquer de l'extérieur |
| `composition/savesApi.js`, `loginDialog.js`, `landing/account.js` | compte, cookie, « Se connecter », interrupteur du serveur | un joueur local, rien de tout cela à l'écran |
| `BrowserJournalPdfExporter.js` | charge `jspdf` depuis un site externe | le fichier est livré avec le jeu, sinon l'export PDF échoue hors ligne |
| textes « Votre partie reste dans ce navigateur » | faux sur l'ordinateur | dits selon la version |

## 4. Les étapes

Dans l'ordre des dépendances. L'étape 0 peut faire changer le plan ; les autres se suivent.

### Étape 0 : vérifier avant de bâtir

- [ ] Ouvrir le build actuel dans une fenêtre Electron vide et vérifier : la 3D, `IndexedDB` et `localStorage` retrouvés après un redémarrage, la navigation accueil → partie → accueil.

**Fini quand** la ville s'affiche dans la fenêtre, sur l'une ou l'autre carte.

### Étape 1 : Rust sans réseau

- [ ] Un second programme, `anoria-local`, à côté du serveur : une ligne JSON reçue, une ligne répondue. Il appelle les mêmes fonctions (`open`, `answer`, `snapshot`, `Store`).
- [ ] Deux canaux dans les messages : la partie (`open`, `advance`) et les sauvegardes (lister, créer, lire, écraser, renommer, supprimer), avec un numéro pour associer chaque réponse à sa question.
- [ ] Un joueur local sans mot de passe, et pas de compte `demo` dans cette base.
- [ ] Les limites de taille et de nombre du VPS ne s'appliquent pas ; un disque plein donne un message clair.
- [ ] Les erreurs techniques vont dans un journal, jamais sur la sortie qui sert à répondre.
- [ ] Quand la fenêtre disparaît, même par plantage, le programme s'arrête seul.

**Fini quand** une partie du scénario `turn` donne les mêmes jours par ce programme que par le serveur.

### Étape 2 : le jeu sait où il tourne

- [ ] Un réglage de build obligatoire, `VITE_APP_SHELL=web` ou `desktop` : absent ou inconnu, erreur (pas de valeur devinée).
- [ ] `createRemoteSimulation` reçoit une connexion au lieu d'une adresse : le `WebSocket` en ligne, le pont interne sur l'ordinateur.
- [ ] Même chose pour `savesApi.js` : mêmes fonctions, deux façons de les porter.
- [ ] Sur l'ordinateur, retirer la connexion, l'interrupteur du serveur, le voyant du HUD, le bandeau de cookies. Les profils restent.
- [ ] `jspdf` livré avec le jeu (dépendance à installer par toi), pour les deux versions.

**Fini quand** la version en ligne marche exactement comme avant.

### Étape 3 : la fenêtre

- [ ] Un dossier `desktop/` : le programme principal, et un pont (`preload`) qui n'expose que « envoyer à la partie » et « sauvegardes ».
- [ ] Les adresses propres (`/game/<id>`, `/missions`…) servies comme par `deploy/nginx/anoria-site.conf`. Une seule liste, lue par Vite et par Electron.
- [ ] Sécurité : page isolée de Node, bac à sable actif, politique de contenu stricte, navigation limitée à `app://anoria/`. Un lien externe (crédits, mentions) s'ouvre dans le vrai navigateur.
- [ ] Plein écran au premier lancement, `F11` pour changer, choix et taille retenus. `Échap` reste le menu du jeu.
- [ ] Une seule fenêtre à la fois : relancer l'icône ramène celle qui est ouverte (deux jeux sur la même base l'abîmeraient).
- [ ] Le réglage « Carte graphique » ([section 6](#6-la-carte-nvidia)).
- [ ] Un bouton « Quitter le jeu » à l'accueil. Fermer la fenêtre pendant une partie ouvre le menu existant (sauvegarder, quitter sans sauvegarder, annuler).
- [ ] Si `anoria-local` s'arrête : jeu en pause, message clair, relance ; la partie en cours est dans la base du jeu, donc renvoyée.

**Fini quand** on joue une journée, sauvegarde, ferme, rouvre et recharge, réseau coupé.

### Étape 4 : le paquet Linux

- [ ] Une commande, `pnpm desktop:build` : catalogues, build du jeu, build Rust, paquet. Tout vient du même commit, sinon le jeu et Rust ne calculent plus la même chose.
- [ ] Un fichier **`.deb`**, le format de Pop!_OS : il installe l'icône dans le menu et règle le bac à sable. L'AppImage, qui se lance sans installation, est bloquée par la sécurité d'Ubuntu 24.04, dont Pop!_OS est dérivé, à moins de couper ce bac à sable : à éviter.
- [ ] `anoria-local` et les catalogues livrés à côté du jeu, hors de l'archive compressée (un programme ne se lance pas depuis l'intérieur).
- [ ] Version du paquet = version de `package.json`.
- [ ] Une page dans la doc : installer, mettre à jour, retrouver ses sauvegardes, désinstaller sans les perdre.

**Fini quand** le paquet s'installe et que l'icône lance le jeu, sans terminal ni dépôt de code.

### Ce que tu auras à installer

`electron` et `electron-builder` (développement), et `jspdf`. Je donnerai les commandes exactes à l'étape concernée. `pnpm-workspace.yaml` bloque les scripts d'installation et les versions de moins de 7 jours : il faudra y autoriser `electron`, qui télécharge son moteur ainsi.

### Ce qu'on vérifiera

- Tests automatiques : un aller-retour partie et sauvegarde par `anoria-local`, le même jour que par le serveur, et le refus d'un réglage `VITE_APP_SHELL` absent.
- À la main, avec toi : la fenêtre, la 3D, la fermeture en cours de partie.

## 5. Où sont les données

| Quoi | Où |
|---|---|
| Parties sauvegardées | `~/.local/share/anoria/anoria.db` |
| Copies de secours | `~/.local/share/anoria/copies/`, une par lancement, les 5 dernières |
| Partie en cours, réglages, réglages de la fenêtre | `~/.config/anoria/` (géré par Electron) |
| Journal des erreurs | `~/.local/state/anoria/` |

- La règle « rien d'une partie ne lui survit, sauf une sauvegarde nommée » ne change pas.
- La copie passe par la fonction de copie de SQLite, jamais par une simple copie du fichier ouvert.
- Un bouton « Ouvrir le dossier des sauvegardes » dans les paramètres.
- Pour emporter ses parties : fermer le jeu, copier `anoria.db`.

## 6. La carte Nvidia

Le PC a une puce **Intel UHD** et une **RTX 2050**, sous **Wayland**. Des joueurs dans ce cas signalent que Chrome prend toujours l'Intel, et que la méthode Nvidia habituelle marche surtout en passant par X11 (XWayland). Le résultat dépend du pilote.

**Décidé (26 décembre 2026)** : le jeu marche sur l'Intel, constaté dans Chrome ; le pilote Nvidia (580.196.11) répond. La carte ne bloque donc rien : l'application prévoit **les deux**, et le joueur choisit. L'essai ci-dessous est facultatif.

**1. Le pilote répond-il ?** Dans un terminal :

```bash
nvidia-smi
```

**2. Quelle carte dessine le jeu ?** Ouvrir `chrome://gpu` et lire la ligne `GL_RENDERER`.

**3. Essayer la Nvidia.** Fermer toutes les fenêtres de Chrome, puis (selon l'installation, la commande est `google-chrome` ou `chromium`) :

```bash
__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia google-chrome --ozone-platform=x11
```

Relire `chrome://gpu`, puis comparer les images par seconde dans la même ville.

**Dans l'application** :

- [ ] un réglage « Carte graphique : automatique / performante » (automatique au départ : le système choisit), appliqué au redémarrage, car ces variables se donnent avant l'ouverture de la fenêtre ;
- [ ] les paramètres affichent la carte **réellement** utilisée, lue dans le jeu, jamais supposée ;
- [ ] WebGL2 reste le mode par défaut. WebGPU arrive sur Nvidia et Wayland dans Chrome depuis 2026 : à réessayer, pas à supposer.

**Ce que la carte ne fait pas** : elle accélère l'image, pas le calcul des journées, qui dépend du processeur. Une ville lente en avance rapide ne le sera pas moins grâce à elle.

## 7. Plus tard : Windows et Steam

**Windows**
- Le même code : l'échange par entrée et sortie marche aussi.
- Il faut compiler `anoria-local` pour Windows et tester sur une vraie machine.
- Sans certificat de signature, Windows affiche un avertissement au premier lancement.

**Steam**
- **100 $ par jeu**, non remboursables, récupérés une fois 1 000 $ de ventes atteints.
- On envoie le dossier du jeu, pas le `.deb` ; Steam installe et met à jour. Sous Linux, il lance les jeux dans son propre environnement (« Steam Linux Runtime 3.0 ») : le bac à sable d'Electron y est à tester.
- Sauvegardes en ligne : à étudier. Une copie faite pendant que le jeu écrit serait inutilisable ; un fichier par sauvegarde serait alors plus sûr qu'une base unique.
- **Contenu créé par IA** : Steam demande de déclarer celui que le joueur voit ou entend. Les icônes créées par IA sont concernées (`credits.html` en tient la liste) ; les outils d'aide au code, non.
- Droits : relire les licences des modèles, polices, sons et images pour un usage commercial. Les crédits CC BY restent obligatoires.
- Le jeu en ligne gratuit et le jeu vendu : décider ce qui les distingue.

## 8. Risques

| Risque | Réponse |
|---|---|
| La Nvidia reste inutilisable sous Wayland | le jeu tourne sur l'Intel comme aujourd'hui |
| Deux versions du jeu à entretenir | une seule base de code ; la différence tient en deux connexions et un réglage |
| Failles de Chromium | mettre Electron à jour ; peu exposé, car le jeu n'affiche aucun site |
| Paquet lourd (environ 200 Mo, à mesurer) | normal pour un jeu ; exclure les archives `.zip` |
| Parties très grosses envoyées d'un bloc entre la page et Rust | mesurer sur une grande ville à l'étape 1 |

## 9. À décider

1. **Le nom affiché** : « Anoria », ou « Urbanicompta » comme dans `capacitor.config.json` ? *Conseil : Anoria.*
2. **Le multijoueur** : absent de la première application ? *Conseil : oui, il suppose un serveur en ligne.*
3. **Reprendre une partie en ligne sur l'ordinateur** (et l'inverse) : utile ? *Conseil : pas maintenant ; un export et un import de fichier suffiraient.*

## 10. Sources

- Electron, adresses internes : [protocol](https://electronjs.org/docs/latest/api/protocol)
- Bac à sable et AppImage : [AppImage](https://docs.appimage.org/user-guide/troubleshooting/electron-sandboxing.html), [Chromium et AppArmor](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)
- Deux cartes graphiques : [Nvidia, PRIME](https://download.nvidia.com/XFree86/Linux-x86_64/535.98/README/primerenderoffload.html), [Chrome reste sur l'Intel sous Wayland](https://forums.developer.nvidia.com/t/chrome-on-wayland-always-uses-intel-igpu-instead-of-nvidia-dgpu-on-optimus-rtx-3050-ti-driver-610/378230)
- WebGPU sous Linux : [Chrome 147-148](https://developer.chrome.com/blog/new-in-webgpu-147-148.md)
- Steam : [frais](https://partner.steamgames.com/doc/gettingstarted/appfee), [Linux](https://partner.steamgames.com/doc/store/application/platforms/linux), [déclaration de l'IA](https://www.pcgamer.com/software/ai/steam-updates-ai-disclosure-form-to-specify-that-its-focused-on-ai-generated-content-that-is-consumed-by-players-not-efficiency-tools-used-behind-the-scenes/)

Ces points viennent de résultats de recherche, pas encore d'essais sur ce PC : l'étape 0 les confirme ou les corrige.
