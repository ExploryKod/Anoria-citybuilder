#!/usr/bin/env bash
# Sends the nginx files of deploy/nginx to the VPS, checks them there and reloads nginx (deploy/nginx/install.sh, which puts everything back if nginx refuses them).
# Usage (from the repository root): bash deploy/nginx.sh          after any change in deploy/nginx
#                                   bash deploy/nginx.sh --first  the very first time (docs/server/server.md)
set -euo pipefail

HOST=anoria   # the Host alias of ~/.ssh/config of a user who may use sudo: the deployment user of front.sh may not touch nginx
DIR=anoria-nginx    # in that user's home

rsync -az --delete deploy/nginx/ "$HOST:$DIR/"
# -t: sudo asks for its password in this terminal.
ssh -t "$HOST" "sudo bash $DIR/install.sh ${1:-}"
