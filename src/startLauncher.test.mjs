import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'start.sh');

/** A temp `PATH` dir holding a stub `node` that reports `version`. */
function stubPath(version) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gev-stub-'));
  const node = path.join(dir, 'node');
  writeFileSync(node, `#!/bin/sh\necho ${version}\n`);
  chmodSync(node, 0o755);
  return `${dir}:/usr/bin:/bin`;
}

/** Runs `start.sh --check` with a stub Node and an empty runtime dir. */
function runCheck({ nodeVersion, args = [], env = {} }) {
  const runtimeDir = mkdtempSync(path.join(tmpdir(), 'gev-rt-'));
  const out = spawnSync('bash', [SCRIPT, '--check', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { PATH: stubPath(nodeVersion), GEV_RUNTIME_DIR: runtimeDir, ...env },
  });
  return {
    status: out.status,
    stdout: out.stdout,
    stderr: out.stderr,
    runtimeDir,
  };
}

/** A `node:net` server listening on a free 127.0.0.1 port. */
function listenOnFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('syntax is valid', () => {
  assert.equal(spawnSync('bash', ['-n', SCRIPT]).status, 0);
});

for (const [version, ok] of [
  ['v20.20.2', false],
  ['v24.13.9', false],
  ['v24.14.0', true],
  ['v24.22.3', true],
  ['v25.1.0', false],
  ['v26.0.0', true],
]) {
  test(`--check reports Node ${version} as ${ok ? 'ok' : 'missing'}`, () => {
    const out = runCheck({ nodeVersion: version });
    assert.equal(out.status, 0, out.stderr);
    assert.match(
      out.stdout,
      ok
        ? /^node: ok .+ v\d+\.\d+\.\d+$/m
        : /^node: missing \(need 24\.14\+ or 26\.x\)$/m,
    );
    assert.match(out.stdout, /^deps: (ok|install needed)$/m);
    assert.match(out.stdout, /^port: \d+$/m);
    assert.match(out.stdout, /^host: localhost$/m);
  });
}

test('a non-loopback HOST is refused', () => {
  const out = runCheck({ nodeVersion: 'v24.22.3', env: { HOST: '0.0.0.0' } });
  assert.equal(out.status, 2);
  assert.match(out.stderr, /local-only/);
});

test('a loopback HOST is accepted', () => {
  const out = runCheck({ nodeVersion: 'v24.22.3', env: { HOST: '127.0.0.1' } });
  assert.equal(out.status, 0, out.stderr);
});

test('a busy port moves to the next free one', async () => {
  const server = await listenOnFreePort();
  try {
    const busy = server.address().port;
    const out = runCheck({
      nodeVersion: 'v24.22.3',
      args: ['--port', String(busy)],
    });
    assert.equal(out.status, 0, out.stderr);
    const chosen = Number(/^port: (\d+)$/m.exec(out.stdout)[1]);
    assert.ok(
      chosen > busy && chosen <= busy + 20,
      `chose ${chosen} after ${busy}`,
    );
  } finally {
    server.close();
  }
});

test('a checksum mismatch stops with exit 4 and leaves no runtime', () => {
  const os = { linux: 'linux', darwin: 'darwin' }[process.platform];
  const arch = { x64: 'x64', arm64: 'arm64' }[process.arch];
  if (!os || !arch) return;
  const distDir = mkdtempSync(path.join(tmpdir(), 'gev-dist-'));
  const runtimeDir = mkdtempSync(path.join(tmpdir(), 'gev-rt-'));
  const file = `node-v24.99.0-${os}-${arch}.tar.gz`;
  writeFileSync(path.join(distDir, file), 'not really a tarball');
  writeFileSync(
    path.join(distDir, 'SHASUMS256.txt'),
    `${'0'.repeat(64)}  ${file}\n`,
  );
  const out = spawnSync('bash', [SCRIPT, '--yes', '--no-open'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      PATH: stubPath('v20.20.2'),
      GEV_RUNTIME_DIR: runtimeDir,
      GEV_NODE_DIST_URL: `file://${distDir}`,
    },
  });
  assert.equal(out.status, 4, out.stderr);
  assert.match(out.stderr, /checksum/i);
  assert.equal(existsSync(path.join(runtimeDir, 'node')), false);
  assert.equal(existsSync(path.join(runtimeDir, 'node.partial')), false);
  assert.equal(existsSync(path.join(runtimeDir, 'tmp')), false);
});

test('--check starts nothing and downloads nothing', () => {
  const out = runCheck({ nodeVersion: 'v20.20.2' });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(existsSync(path.join(out.runtimeDir, 'node')), false);
  assert.equal(existsSync(path.join(out.runtimeDir, 'tmp')), false);
});

test('--help documents --yes and the checksum limit', () => {
  const out = spawnSync('bash', [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(out.status, 0);
  assert.match(out.stdout, /--yes/);
  assert.match(out.stdout, /same host/);
});

test('an unknown flag fails with exit 1', () => {
  const out = runCheck({ nodeVersion: 'v24.22.3', args: ['--bogus'] });
  assert.equal(out.status, 1);
});
