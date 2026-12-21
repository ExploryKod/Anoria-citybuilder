#!/usr/bin/env bash
# Publishes the Rust server to the VPS: builds it here, sends it with the catalogs and restarts its service (deploy/anoria-server.service).
# The saves stay on the VPS (anoria-server/saves/anoria.db). The game itself is published by deploy.sh.
# Once on the VPS: `sudo loginctl enable-linger <deployment user>`, and the nginx lines of deploy/nginx (see anoria.conf).
# Usage (from the repository root): bash deploy/server.sh
set -euo pipefail

HOST=anoria-deploy   # the Host alias of ~/.ssh/config, as in deploy.sh
DIR=anoria-server    # in the deployment user's home

FILES=(catalogs/anoria-catalogs.json)

pnpm run catalog:export
cargo build --release --manifest-path anoria-rs/Cargo.toml -p anoria-server

ssh "$HOST" "mkdir -p $DIR/saves .config/systemd/user"
# --relative keeps each file under its own folders.
rsync -az --relative "${FILES[@]}" "$HOST:$DIR/"
rsync -az anoria-rs/target/release/anoria-server "$HOST:$DIR/"
rsync -az deploy/anoria-server.service "$HOST:.config/systemd/user/"

ssh "$HOST" "systemctl --user daemon-reload && systemctl --user enable anoria-server && systemctl --user restart anoria-server && sleep 2 && systemctl --user --no-pager status anoria-server"

echo "Logs: ssh $HOST journalctl --user -u anoria-server -f"
echo "To play from \`pnpm dev\` against this server: ssh -N -L 3000:127.0.0.1:3000 $HOST"
