#!/usr/bin/env bash
# Runs the Rust server on the VPS, for one player: nothing is exposed to the internet, the game reaches it through SSH.
# Builds it here, sends it with the files it starts from, starts it, and opens the tunnel to it.
# Ctrl+C stops the server. The game is saved on the VPS (anoria-server/saves/anoria.db): a restart resumes it.
# Usage (from the repository root, after `pnpm catalog:export` and the two recorded files): bash deploy/server.sh
set -euo pipefail

HOST=anoria-deploy   # the Host alias of ~/.ssh/config, as in deploy.sh
DIR=anoria-server    # in the deployment user's home
PREFAB=src/shared/prefabs/anoria-tour-107
STAMP=2026-10-25-132501

FILES=(
  catalogs/anoria-catalogs.json
  "$PREFAB/city-$STAMP.json"
  "$PREFAB/transactions-$STAMP.json"
  tests/parity/reference/prefab-day.json
  "$PREFAB/journal-$STAMP.json"
  "$PREFAB/flux-prives-$STAMP.json"
  tests/parity/reference/prefab-month.json
)

cargo build --release --manifest-path anoria-rs/Cargo.toml -p anoria-server

# --relative keeps each file under its own folders.
rsync -az --relative "${FILES[@]}" "$HOST:$DIR/"
rsync -az anoria-rs/target/release/anoria-server "$HOST:$DIR/"

# The server takes the files in this order; the month's choices are the last one.
ARGS="${FILES[*]:0:6} --choices ${FILES[6]} --db saves/anoria.db"

echo "Once it says it is listening, play from \`pnpm dev\` here (Paramètres → serveur Rust, then Prefab)."
ssh -t -L 3000:127.0.0.1:3000 "$HOST" "cd $DIR && ./anoria-server $ARGS"
