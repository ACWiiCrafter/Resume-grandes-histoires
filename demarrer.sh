#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Installe Node.js depuis https://nodejs.org puis relance."; exit 1; }
[ -d node_modules/discord.js ] || npm install || exit 1
node index.js
