# Polices du titre URBANICOMPTA

Ces polices ne servent qu'au nom du jeu sur la page d'accueil. Le reste du site garde sa police habituelle.

**Police retenue : Quango** (choisie le 25 décembre 2026).

## RGPD : tout est servi par le site

Les fichiers sont dans `public/fonts` et déclarés avec `@font-face` dans `src/presentation/pages/site/title-fonts.css`.
Aucune requête ne part vers un tiers (Google Fonts ou autre). Le navigateur ne télécharge une police que si le titre l'utilise.

## Licences

Chaque dossier a un `info.txt`, qui donne la licence annoncée par FontSpace. **Il peut être faux** : le fichier de la police
contient souvent sa propre mention, et c'est elle qu'il faut suivre en cas de désaccord (c'est arrivé avec Leaves of Nature).

| Police | Licence annoncée (`info.txt`) | Ce que dit le fichier de la police | Usage |
|---|---|---|---|
| **Quango** (retenue) | Freeware | © 2015 NimaVisual, « free for personal and commercial use » | libre, commercial compris |
| Moonhouse | Freeware | © 2013 NimaVisual, usage personnel et commercial libre ; ne pas modifier le fichier sans accord | libre, commercial compris |
| Public Pixel | Domaine public | GGBotNet, CC0 1.0 | libre |
| Evil Empire | Creative Commons BY | Tup Wanders, SIL Open Font License 1.1 ; ne pas vendre la police seule | libre, citer l'auteur dans les crédits |
| Leaves of Nature | Domaine public | © 2026 Pluma 530688, « Free for personal use. For commercial use please contact the author. » | **personnel seulement** : accord de l'auteur pour un usage commercial |
| Belmein Rippled | Postcardware | © 2026 Craft Supply Co, « All rights reserved », version de démonstration | **à éviter** sans l'accord de l'auteur |
| Super Mario Bros | Freeware | aucune mention ; son `readme.txt` autorise la redistribution avec ce readme | **à éviter** pour le nom du jeu : lettres imitées de celles de Nintendo |

Ce tableau résume ce que disent les fichiers, ce n'est pas un avis juridique.

Les trois dernières ne sont plus dans `public/` ni dans la barre de test : elles sont dans `fonts-a-trier/accord_necessaire`, à la racine du projet.

### Ce qui va dans Git

Le `.gitignore` ignore toutes les polices, sauf celles qui y sont nommées : Quango, Moonhouse, Public Pixel et Evil Empire (libres pour un usage
personnel **et** commercial), et ce README. Le dossier `fonts-a-trier/` est ignoré en entier : il reste sur la machine.

### Avant une mise en ligne

Tout ce qui est dans `public/` est publié avec le site, même ce qui n'est pas utilisé (ce README compris).

- Ignorer un dossier dans Git ne l'empêche pas d'être publié : `deploy/deploy.sh` envoie ce que le build prend sur la machine (sauf les `.zip`).
- Une police sans droit d'usage commercial n'a donc rien à faire dans `public/` : sa place est dans `fonts-a-trier/`, jamais publié :
  - `accord_necessaire` : Leaves of Nature, Belmein Rippled et Super Mario Bros, à ne pas mettre en ligne sans accord ;
  - `personal_use_free` : six polices à usage personnel, encore en zip.

## Tester les polices

1. Lancer `pnpm dev` et ouvrir l'accueil.
2. La barre en haut à gauche (`‹ Quango (3/5) ›`) fait défiler les polices sur le titre. « Police de la page » est la police habituelle du site.
3. Le choix reste dans l'adresse, pour recharger ou comparer deux onglets : `/?titre=quango`, `/?titre=page`.

Valeurs possibles de `titre` : `page`, `public-pixel`, `quango`, `moonhouse`, `evil-empire`.
Une valeur inconnue lève une erreur.

La barre n'existe qu'en développement : elle est absente du build.

## Où ça se règle

| Quoi | Où |
|---|---|
| Police affichée par défaut | `data-title-font` sur le `<h1>` de `index.html` |
| Chargement anticipé de cette police | `<link rel="preload">` dans `index.html` |
| Déclaration et taille de chaque police | `src/presentation/pages/site/title-fonts.css` |
| Liste de la barre de test | `src/presentation/pages/landing/titleFontPicker.js` |
| Crédits des polices | `credits.html`, section « Polices et bibliothèques » |

**Changer la police du titre :** modifier `data-title-font` et le `preload` (chemin et type) dans `index.html`, puis le crédit dans `credits.html`.

**Ajouter une police :**

1. Lire sa licence, dans `info.txt` et dans le fichier lui-même : elle doit être libre pour un usage personnel et commercial.
2. Mettre son dossier dans `public/fonts/personal_and_commercial_use_free`.
3. Ajouter dans `title-fonts.css` son `@font-face` et son bloc `[data-title-font='…']`. Les polices n'ont pas toutes la même largeur :
   `--title-size` se règle pour que le titre remplisse environ 88 % du panneau, sans dépasser.
4. L'ajouter à la liste `FONTS` de `titleFontPicker.js`, avec le même identifiant.
5. Compléter le tableau des licences ci-dessus.
6. Nommer son dossier dans `.gitignore` (`!/public/fonts/…`) et l'ajouter à `credits.html`.

**Retirer une police :** supprimer son dossier, ses deux blocs dans `title-fonts.css`, sa ligne dans `FONTS`, dans `.gitignore` et dans `credits.html`.
