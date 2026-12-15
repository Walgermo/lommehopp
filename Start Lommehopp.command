#!/bin/zsh
cd "${0:A:h}" || exit 1
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
if ! command -v node >/dev/null; then
  echo 'Installer Node.js 24.20 eller nyere for å kjøre Lommehopp.'
  exit 1
fi
url=http://127.0.0.1:4173
if curl -fsS "$url/" 2>/dev/null | grep -q '<title>Lommehopp'; then
  open "$url/"
  exit 0
fi
if [[ ! -f dist/index.html ]]; then
  npm ci && npm run build || exit 1
fi
( for n in {1..50}; do
    if curl -fsS "$url/" 2>/dev/null | grep -q '<title>Lommehopp'; then
      open "$url/"
      break
    fi
    sleep .2
  done ) &
echo 'Stopp Lommehopp med Ctrl+C i dette vinduet.'
HOST=127.0.0.1 PORT=4173 exec node server.mjs
