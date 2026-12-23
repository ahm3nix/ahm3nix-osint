# Local launcher (`./start.sh`)

`./start.sh` starts God's Eye View on this machine with one command, on Linux
or macOS, even when Node is not installed.

```bash
./start.sh            # find or fetch Node, install deps if needed, start, open the browser
./start.sh --check    # say what it would use, start nothing
```

## What it does

1. Refuses to run when `HOST` is set to anything other than `localhost`,
   `127.0.0.1` or `::1` (exit 2). The launcher is local-only; to share an
   instance, follow README "Sharing an instance" instead.
2. Looks for Node `24.14+` or `26.x`: first `node` on `PATH`, then
   `.runtime/node/bin/node`. Node 25 and anything older than 24.14 are
   skipped.
3. If none is found, explains that it will download the official Node 24
   build (about 60 MB) from `nodejs.org` into `.runtime/node`, and asks
   before doing so (skip the question with `--yes`). The archive is checked
   against `SHASUMS256.txt` and extracted into `.runtime/node.partial`, then
   moved into place, so an interrupted run never leaves half a runtime. The
   system Node is never touched and nothing needs `sudo`.
4. Runs `npm ci` when `node_modules` is missing or older than
   `package-lock.json` (Puppeteer's browser download is skipped).
5. Picks the first free port from `--port` (default 4173), trying up to 20.
   It never stops another process.
6. Builds the app into `dist/` when there is no build or a source file (or
   `.env`) is newer than it. `--dev` skips this.
7. Opens the browser once the server answers (skip with `--no-open`), then
   serves the build with `npm run preview`, which uses far less memory than
   the development server. With `--dev` it runs `npm run dev` instead.

`.runtime/` is git-ignored.

## Flags

| Flag | Meaning |
|---|---|
| `--yes` | Download Node without asking when none is suitable. |
| `--port N` | First port to try (default 4173). |
| `--no-open` | Do not open a browser. |
| `--dev` | Run the development server. Needed to save provider keys in the app (POWER UP) or to work on the code. |
| `--check` | Print four lines (`node:`, `deps:`, `port:`, `host:`) and exit. Downloads and starts nothing. |
| `--help` | Usage. |

Exit codes: `0` success, `1` general failure, `2` non-loopback `HOST`
refused, `3` unsupported platform, `4` checksum mismatch.

For tests, `GEV_RUNTIME_DIR` overrides the runtime folder and
`GEV_NODE_DIST_URL` the download base (a `file://` URL works).

## Limits

- **The checksum comes from the same host as the download.** It catches a
  corrupted or truncated download, not a compromised host.
- Linux and macOS on x64 or arm64 only (exit 3 otherwise). On Windows use
  `npm ci && npm run dev`, Docker or Pinokio.
- Provider keys cannot be saved from the app in the default mode; use
  `--dev`, or edit `.env` and start again.
