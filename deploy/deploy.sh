#!/usr/bin/env bash
# Puts everything online: the Rust server with its catalogs (server.sh), then the game (front.sh). The server goes first: the pages may ask it for what is new.
# It stops at the first failure: the game is not published on a server that did not start. nginx has its own script, nginx.sh, which asks for the
# password of sudo; front.sh says when it is needed.
# Usage (from the repository root): bash deploy/deploy.sh
set -euo pipefail

DEPLOY=$(dirname "$0")

# The security barrier of front.sh, asked for here too: were it to fail only there, the server would be online without the game that goes with it.
pnpm run lint:security

bash "$DEPLOY/server.sh"
bash "$DEPLOY/front.sh"
