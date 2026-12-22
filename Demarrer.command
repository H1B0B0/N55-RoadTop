#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1 ||
   ! python3 -B -c 'import sys; sys.exit(sys.version_info < (3, 9))'; then
    echo "Python 3.9 ou plus récent est nécessaire. Voir https://www.python.org/downloads/macos/"
    echo "Appuie sur Entrée pour quitter."
    read -r answer || true
    exit 1
fi
exec python3 -B server.py "$@"
