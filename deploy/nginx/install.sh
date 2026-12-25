#!/usr/bin/env bash
# Puts the nginx files that stand beside this script in place, checks the whole configuration, then reloads nginx. If nginx refuses them, everything is put back as it was
# and nginx goes on with what it had. Runs ON THE VPS, as root; `bash deploy/nginx.sh` sends it there and runs it.
#   install.sh           the files of the repository (routes, relay, headers, limits)
#   install.sh --first   once: the site's own file gives its routes up to anoria-site.conf, and keeps its domain and its certificate
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
NGINX=/etc/nginx
SITE=$(readlink -f "$NGINX/sites-enabled/anoria")
SNIPPETS=(anoria-site.conf anoria-server.conf anoria-security.conf)
BACKUP=/var/backups/anoria-nginx/$(date +%Y-%m-%d-%H%M%S)
MODE=${1:-}

[[ $EUID -eq 0 ]] || { echo "This must run as root (sudo)." >&2; exit 1; }
[[ -f $SITE ]] || { echo "The site's file is missing: $NGINX/sites-enabled/anoria" >&2; exit 1; }
[[ -z $MODE || $MODE == --first ]] || { echo "Unknown option: $MODE" >&2; exit 1; }

taken_in() { grep -qE '^\s*include\s+snippets/anoria-site\.conf;' "$SITE"; }
if [[ $MODE == --first ]] && taken_in; then echo "Already done: $SITE takes anoria-site.conf in. Run it without --first." >&2; exit 1; fi
if [[ -z $MODE ]] && ! taken_in; then echo "$SITE still holds its own routes: run once with --first." >&2; exit 1; fi

TARGETS=("$NGINX/conf.d/anoria-limits.conf" "$SITE")
for name in "${SNIPPETS[@]}"; do TARGETS+=("$NGINX/snippets/$name"); done

mkdir -p "$BACKUP"
for target in "${TARGETS[@]}"; do
  if [[ -f $target ]]; then cp -p "$target" "$BACKUP/$(basename "$target")"; fi
done

put_back() {
  trap - ERR
  echo "Refused: the files are put back as they were, nginx was not reloaded." >&2
  for target in "${TARGETS[@]}"; do
    if [[ -f $BACKUP/$(basename "$target") ]]; then cp -p "$BACKUP/$(basename "$target")" "$target"; else rm -f "$target"; fi
  done
  exit 1
}
trap put_back ERR

install -m 644 "$HERE/anoria-limits.conf" "$NGINX/conf.d/anoria-limits.conf"
for name in "${SNIPPETS[@]}"; do install -m 644 "$HERE/$name" "$NGINX/snippets/$name"; done

if [[ $MODE == --first ]]; then
  # From `root ...;` to the end of the `location / {` block: what anoria-site.conf now says. Anything of Certbot's in there, or no such block, stops it all.
  awk '
    !cutting && !done && /^[ \t]*root[ \t]+\/var\/www\/anoria\/current;/ { print "    include snippets/anoria-site.conf;"; cutting = 1; next }
    cutting && /managed by Certbot/ { exit 1 }
    cutting && /^[ \t]*location[ \t]+\/[ \t]*\{/ { last = 1 }
    cutting { if (last && /^[ \t]*\}/) { cutting = 0; done = 1 } next }
    { print }
    END { if (!done) exit 1 }
  ' "$BACKUP/$(basename "$SITE")" > "$BACKUP/site.new"
  cat "$BACKUP/site.new" > "$SITE"
  echo "What is left in $SITE:"
  cat "$SITE"
fi

nginx -t
systemctl reload nginx
trap - ERR
echo "nginx reloaded. The files it had before: $BACKUP"
