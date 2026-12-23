# Dépendances : failles et mises à jour

Comment traiter une alerte de sécurité sur un paquet, et pourquoi on s'y prend ainsi. Pour signaler une faille du jeu : [SECURITY.md](../../SECURITY.md).

## La marche à suivre

À faire avant une publication, et quand GitHub (Dependabot) envoie une alerte.

1. **Lister** : `pnpm audit`. Seules les failles élevées et critiques s'affichent (`audit.level` dans `pnpm-workspace.yaml`) ; pour tout voir : `pnpm audit --audit-level low`.
2. **Trier** : le paquet va-t-il en ligne, ou reste-t-il sur l'ordinateur ?

   | Où est le paquet | Ce qu'il touche | Urgence |
   |---|---|---|
   | `dependencies` (three, dexie, gsap...) | Le jeu, chez les joueurs | Tout de suite |
   | Vite | L'ordinateur de développement, surtout avec `pnpm dev --host` | Rapidement |
   | ESLint, Jest et ce qu'ils amènent | Les vérifications et les tests | À la prochaine occasion |

   `pnpm why <paquet>` dit qui l'amène. L'alerte dit aussi le système touché : une faille propre à Windows ne concerne pas un poste sous Linux.
3. **Mettre à jour**, y compris un paquet amené par un autre : `pnpm update --depth Infinity <paquets>`.
4. **Vérifier** : `pnpm test`, `pnpm lint:security`, `pnpm build`, puis `pnpm audit`.
5. **Commiter ensemble** `package.json` et `pnpm-lock.yaml`, avec les paquets nommés dans le message. Git garde la trace des failles corrigées : elles ne sont pas listées ici.

Les paquets du serveur Rust (`anoria-rs/Cargo.lock`) ne sont pas vus par `pnpm audit`.

## Les choix et leurs raisons

| Choix | Raison |
|---|---|
| Une version doit avoir 7 jours avant d'être acceptée (`minimumReleaseAge`) | Un paquet piraté est le plus souvent repéré et retiré dans les premiers jours. Si pnpm refuse un correctif trop récent, on attend, sans contourner la règle. |
| Pas de version majeure forcée sur un paquet amené par un autre | Celui qui l'amène n'est pas prévu pour elle : on risque de casser l'outil pour une faille qui ne nous touche pas. |
| `pnpm dev --host` seulement sur un réseau de confiance, Vite à jour | Le serveur de développement devient joignable par tout le réseau. Avec un Vite antérieur à 6.4.6, une faille y permet d'exécuter du code sur l'ordinateur ([GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)). |

## Les failles acceptées pour l'instant

À relire à chaque `pnpm audit`, et à retirer d'ici une fois corrigées.

| Paquet | Depuis | Pourquoi on l'accepte | Ce qui la débloquera |
|---|---|---|---|
| parse5 7.3.0 ([GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84), élevée : blocage par un texte piégé) | 24 décembre 2026 | Ne sert qu'aux tests (`jest-environment-jsdom`), qui ne lisent que nos propres pages. Le correctif demande la version 8, jsdom 26 utilise la 7. | Un `jest-environment-jsdom` dont le jsdom utilise parse5 8.1.1 ou plus |
| minimatch 9.0.9 et 10.2.6 ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), moyennes) | 24 décembre 2026 | Ne sert qu'à Jest et à ESLint, sur nos propres noms de fichiers. Le correctif est dans une version majeure qu'ils n'utilisent pas. | Un Jest et un ESLint qui utilisent minimatch 11.0.8 ou plus |
| glob 10.5.0 et 13.0.6 ([GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c), moyennes) | 24 décembre 2026 | Ne sert qu'à Jest, sur nos propres fichiers. Même raison. | Un Jest qui utilise glob 14.0.6 ou plus |
