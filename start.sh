#!/usr/bin/env bash
# One-command local launcher for AHM3NIX OSINT.
#
# Finds Node 24.14+ (or 26.x), offers to download the official Node 24 build
# into .runtime/node when none is found, installs dependencies when they are
# missing or stale, picks a free port and starts the dev server on localhost.
# See docs/LOCAL-LAUNCHER.md.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

RUNTIME_DIR="${GEV_RUNTIME_DIR:-$PWD/.runtime}"
DIST_URL="${GEV_NODE_DIST_URL:-https://nodejs.org/dist/latest-v24.x}"
PORT=4173
ASSUME_YES=0
OPEN_BROWSER=1
CHECK_ONLY=0
DEV=0

usage() {
  cat <<'EOF'
Usage: ./start.sh [--yes] [--port N] [--no-open] [--dev] [--check] [--help]

Starts AHM3NIX OSINT on http://localhost:<port>/ (local machine only).

  --yes       Download Node 24 without asking, if no suitable Node is found.
  --port N    First port to try (default 4173). A busy port moves to the
              next free one, up to 20 tries. No process is ever stopped.
  --no-open   Do not open a browser once the server answers.
  --dev       Run the development server instead of the built app. It uses
              far more memory; needed only to save provider keys in the app
              (POWER UP) or to work on the code.
  --check     Print what would be used (node, deps, port, host) and exit.
  --help      Show this help.

The app is built once (about a minute) and again only after its files change.

Node: uses `node` on PATH when it is 24.14+ or 26.x, else .runtime/node.
If neither is suitable, the official Node 24 build (about 60 MB) is
downloaded from nodejs.org into .runtime/node and checked against
SHASUMS256.txt. The checksum comes from the same host as the download, so it
catches a corrupted download, not a compromised host.

The server listens on localhost only. HOST set to anything other than
localhost, 127.0.0.1 or ::1 is refused (see README "Sharing an instance").
EOF
}

die() {
  local code="$1"
  shift
  printf 'start.sh: %s\n' "$*" >&2
  exit "$code"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --yes | -y) ASSUME_YES=1 ;;
    --no-open) OPEN_BROWSER=0 ;;
    --dev) DEV=1 ;;
    --check) CHECK_ONLY=1 ;;
    --help | -h)
      usage
      exit 0
      ;;
    --port)
      [ $# -ge 2 ] || die 1 '--port needs a number'
      PORT="$2"
      shift
      ;;
    --port=*) PORT="${1#--port=}" ;;
    *) die 1 "unknown option: $1 (try --help)" ;;
  esac
  shift
done

case "$PORT" in
  '' | *[!0-9]*) die 1 "--port must be a number, got '$PORT'" ;;
esac
if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  die 1 "--port must be between 1 and 65535"
fi

# 2. Local only.
if [ -n "${HOST:-}" ]; then
  case "$HOST" in
    localhost | 127.0.0.1 | ::1) ;;
    *)
      echo 'start.sh is local-only; unset HOST (see README "Sharing an instance")' >&2
      exit 2
      ;;
  esac
fi

# 3. Find Node.
node_ok() {
  local candidate="$1" version major minor
  version="$("$candidate" --version 2>/dev/null)" || return 1
  [[ "$version" =~ ^v([0-9]+)\.([0-9]+)\.([0-9]+)$ ]] || return 1
  major="${BASH_REMATCH[1]}"
  minor="${BASH_REMATCH[2]}"
  if [ "$major" -eq 24 ] && [ "$minor" -ge 14 ]; then return 0; fi
  [ "$major" -eq 26 ]
}

NODE_BIN=''
for candidate in "$(command -v node 2>/dev/null || true)" "$RUNTIME_DIR/node/bin/node"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ] && node_ok "$candidate"; then
    NODE_BIN="$candidate"
    break
  fi
done

sha256_check() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c -
  else
    shasum -a 256 -c -
  fi
}

download() {
  # curl handles both https:// and file:// URLs; a redirect must stay on https.
  curl -fsSL --proto '=https,file' --proto-redir '=https' --connect-timeout 20 -o "$2" "$1"
}

install_node() {
  local os arch file tmp
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) die 3 "unsupported platform $(uname -s); install Node 24 yourself" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) die 3 "unsupported CPU $(uname -m); install Node 24 yourself" ;;
  esac

  echo "No Node 24.14+ or 26.x found."
  echo "start.sh can download the official Node 24 build (about 60 MB)"
  echo "from $DIST_URL into $RUNTIME_DIR/node."
  if [ "$ASSUME_YES" -ne 1 ]; then
    local answer=''
    read -r -p 'Proceed? [y/N] ' answer || true
    case "$answer" in
      y | Y | yes | YES) ;;
      *) die 1 'no Node available; install Node 24 or rerun with --yes' ;;
    esac
  fi

  tmp="$RUNTIME_DIR/tmp"
  rm -rf "$tmp" "$RUNTIME_DIR/node.partial"
  mkdir -p "$tmp"
  trap 'rm -rf "$tmp" "$RUNTIME_DIR/node.partial"' EXIT

  download "$DIST_URL/SHASUMS256.txt" "$tmp/SHASUMS256.txt" ||
    die 1 "could not download $DIST_URL/SHASUMS256.txt"
  file="$(grep -oE "node-v24\.[0-9]+\.[0-9]+-$os-$arch\.tar\.gz" "$tmp/SHASUMS256.txt" | head -1 || true)"
  [ -n "$file" ] || die 1 "no node-v24 $os-$arch build listed in SHASUMS256.txt"
  echo "Downloading $file ..."
  download "$DIST_URL/$file" "$tmp/$file" || die 1 "could not download $DIST_URL/$file"
  if ! (cd "$tmp" && grep " $file\$" SHASUMS256.txt | sha256_check >/dev/null 2>&1); then
    die 4 "checksum mismatch for $file; nothing was installed"
  fi
  mkdir -p "$RUNTIME_DIR/node.partial"
  tar -xzf "$tmp/$file" -C "$RUNTIME_DIR/node.partial" --strip-components=1 ||
    die 1 "could not extract $file"
  rm -rf "$RUNTIME_DIR/node"
  mv "$RUNTIME_DIR/node.partial" "$RUNTIME_DIR/node"
  rm -rf "$tmp"
  trap - EXIT
  NODE_BIN="$RUNTIME_DIR/node/bin/node"
  node_ok "$NODE_BIN" || die 1 "downloaded Node did not run"
}

if [ -z "$NODE_BIN" ] && [ "$CHECK_ONLY" -ne 1 ]; then
  install_node
fi

# 6. Put the accepted Node first on PATH.
if [ -n "$NODE_BIN" ]; then
  NODE_BIN="$(cd "$(dirname "$NODE_BIN")" && pwd)/$(basename "$NODE_BIN")"
  PATH="$(dirname "$NODE_BIN"):$PATH"
  export PATH
fi

# 7. Dependencies.
deps_ok() {
  [ -f node_modules/.package-lock.json ] && ! [ node_modules/.package-lock.json -ot package-lock.json ]
}

# 8. Port: the first one nothing listens on. Never stops a process.
port_busy() {
  (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
}
FIRST_PORT="$PORT"
tries=0
while port_busy "$PORT"; do
  tries=$((tries + 1))
  [ "$tries" -lt 20 ] || die 1 "ports $FIRST_PORT-$PORT are all busy; pass --port"
  PORT=$((PORT + 1))
done

if [ "$CHECK_ONLY" -eq 1 ]; then
  if [ -n "$NODE_BIN" ]; then
    echo "node: ok $NODE_BIN $("$NODE_BIN" --version)"
  else
    echo 'node: missing (need 24.14+ or 26.x)'
  fi
  if deps_ok; then echo 'deps: ok'; else echo 'deps: install needed'; fi
  echo "port: $PORT"
  echo 'host: localhost'
  exit 0
fi

if ! deps_ok; then
  echo 'Installing dependencies (npm ci) ...'
  PUPPETEER_SKIP_DOWNLOAD=1 npm ci
fi

# 8b. Build the app when there is no build, or a source file is newer than it.
build_stale() {
  [ -f dist/index.html ] || return 0
  local inputs=(src server build config public index.html style.css vite.config.js package-lock.json)
  if [ -f .env ]; then inputs+=(.env); fi
  [ -n "$(find "${inputs[@]}" -type f -newer dist/index.html -print -quit)" ]
}
if [ "$DEV" -eq 0 ] && build_stale; then
  echo 'Building the app (about a minute; only after a change) ...'
  # A build empties dist/, the globe panel for AI chats included.
  had_panel=0
  if [ -d dist/panel ]; then had_panel=1; fi
  NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}" npm run build -- --logLevel warn
  if [ "$had_panel" -eq 1 ]; then
    NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}" npm run build:panel -- --logLevel warn
  fi
fi

URL="http://localhost:$PORT/"
echo "Starting AHM3NIX OSINT at $URL (Ctrl+C to stop)"

# 9. Open a browser once the server answers.
if [ "$OPEN_BROWSER" -eq 1 ]; then
  opener=''
  if command -v xdg-open >/dev/null 2>&1; then
    opener=xdg-open
  elif command -v open >/dev/null 2>&1; then
    opener=open
  fi
  if [ -n "$opener" ]; then
    (
      for _ in $(seq 1 90); do
        if curl -fs -o /dev/null "$URL" 2>/dev/null; then
          "$opener" "$URL" >/dev/null 2>&1 || true
          exit 0
        fi
        sleep 1
      done
    ) &
  fi
fi

# 10. Hand over to Vite: the built app, or the development server.
if [ "$DEV" -eq 1 ]; then
  exec npm run dev -- --host localhost --port "$PORT"
fi
exec npm run preview -- --host localhost --port "$PORT" --strictPort
