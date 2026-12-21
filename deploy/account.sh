#!/usr/bin/env bash
# Makes an account on the VPS, or changes its password (there is no sign-up). The password is typed here and never on a command line.
# Usage (from the repository root): bash deploy/account.sh <pseudo>
set -euo pipefail

HOST=anoria-deploy
DIR=anoria-server

[[ $# -eq 1 ]] || { echo "usage: bash deploy/account.sh <pseudo>" >&2; exit 1; }

IFS= read -r -s -p "Mot de passe de $1 (20 caractères au moins, minuscules, majuscules, chiffres et symboles) : " PASSWORD
echo
printf '%s\n' "$PASSWORD" | ssh "$HOST" "cd $DIR && ./anoria-server account $(printf %q "$1") --db saves/anoria.db"
