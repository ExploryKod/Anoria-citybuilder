#!/usr/bin/env bash
# Runs the Rust server on the VPS, for one player: nothing is exposed to the internet, the game reaches it through SSH.
# Builds it here, sends it with the catalogs, starts it, and opens the tunnel to it.
# Ctrl+C stops the server. The saves are on the VPS (anoria-server/saves/anoria.db).
# Usage (from the repository root, after `pnpm catalog:export`): bash deploy/server.sh
set -euo pipefail

HOST=anoria-deploy   # the Host alias of ~/.ssh/config, as in deploy.sh
DIR=anoria-server    # in the deployment user's home

FILES=(catalogs/anoria-catalogs.json)

cargo build --release --manifest-path anoria-rs/Cargo.toml -p anoria-server

# --relative keeps each file under its own folders.
rsync -az --relative "${FILES[@]}" "$HOST:$DIR/"
rsync -az anoria-rs/target/release/anoria-server "$HOST:$DIR/"


echo "Once it says it is listening, play from \`pnpm dev\` here (Paramètres → serveur Rust)."
ssh -t -L 3000:127.0.0.1:3000 "$HOST" "cd $DIR && ./anoria-server ${FILES[0]} --db saves/anoria.db"
