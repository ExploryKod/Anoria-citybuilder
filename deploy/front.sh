#!/usr/bin/env bash
# Builds the game here and publishes it to the VPS: a dated folder, then the `current` link is switched to it.
# Going back is one command: point `current` at an older folder of /var/www/anoria/releases.
# Usage (from the repository root): bash deploy/front.sh (deploy.sh runs it after the server's)
set -euo pipefail

HOST=anoria-deploy   # the Host alias of ~/.ssh/config: the deployment user (anideploy) and its own key
RELEASE=$(date +%Y-%m-%d-%H%M)
KEEP=2

# The security barrier, before anything is changed or built: no innerHTML given a value that was not escaped (eslint.config.js). A failure stops the publication here,
# before the version is bumped.
pnpm run lint:security

# The game's version is package.json's: one patch more at each publication, before the build so that the home page shows it (vite.config.js, {{APP_VERSION}}).
# For a bigger step, set it by hand beforehand (`npm version minor --no-git-tag-version`) and the script goes on from there.
VERSION=$(npm version patch --no-git-tag-version)

pnpm install --frozen-lockfile
pnpm run build

# --link-dest: a file that did not change since the live release is linked, not sent again nor stored twice (a release then costs only what changed).
# The kits' source archives (*.zip) are never loaded by the game: they are not published.
rsync -az --delete --exclude='*.zip' --link-dest=/var/www/anoria/current/ dist/ "$HOST:/var/www/anoria/releases/$RELEASE/"
ssh "$HOST" "ln -sfn /var/www/anoria/releases/$RELEASE /var/www/anoria/current && ls -1dt /var/www/anoria/releases/* | tail -n +$((KEEP + 1)) | xargs -r rm -rf"

echo "Published $VERSION ($RELEASE)"

# A new page needs its route in nginx, which this script may not touch: say it rather than let the page be "not found" online.
ROUTES=anoria-site.conf
if ! ssh "$HOST" "cat /etc/nginx/snippets/$ROUTES" 2>/dev/null | cmp -s - "deploy/nginx/$ROUTES"; then
  echo "WARNING: the routes of the VPS are not those of deploy/nginx/$ROUTES. To send them: bash deploy/nginx.sh"
fi
