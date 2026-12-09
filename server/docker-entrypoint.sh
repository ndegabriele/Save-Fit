#!/bin/sh
set -e
# Fly mounts the volume owned by root; the server itself runs as "node".
mkdir -p "${DATA_DIR:-/data}"
chown -R node:node "${DATA_DIR:-/data}"
exec setpriv --reuid=node --regid=node --init-groups "$@"
