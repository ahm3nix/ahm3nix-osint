import assert from 'node:assert/strict';
import test from 'node:test';
import { requestGuardPlugin } from './request-guard.js';

/** Install the guard, mount `handler` after it, and return what the router got. */
function mounted(route, handler, hook = 'configureServer') {
  const stack = [];
  const middlewares = { use: (...args) => stack.push(args) };
  requestGuardPlugin()[hook]({ middlewares });
  middlewares.use(route, handler);
  return { gate: stack[0][1], route: stack[1][0], guarded: stack[1][1] };
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    headersSent: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
      this.headersSent = true;
    },
    destroy() {
      this.destroyed = true;
    },
  };
}

test('a target that is not a URL is answered 400 before the handler', async () => {
  for (const hook of ['configureServer', 'configurePreviewServer']) {
    let ran = false;
    const { guarded } = mounted('/api/x', async () => (ran = true), hook);
    const res = response();
    await guarded({ url: '//' }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(ran, false);
  }
});

test('a handler that rejects or throws is answered 500, never left unhandled', async (t) => {
  t.mock.method(console, 'error', () => {});
  const fail = () => {
    throw new TypeError('secret detail');
  };
  for (const handler of [async () => fail(), fail]) {
    const res = response();
    await mounted('/api/x', handler).guarded({ url: '/' }, res);
    assert.equal(res.statusCode, 500);
    assert.doesNotMatch(res.body, /secret/);
  }
});

test('a handler that fails mid-answer has its response closed', async (t) => {
  t.mock.method(console, 'error', () => {});
  const res = response();
  const { guarded } = mounted('/mcp', async (_req, out) => {
    out.end('partial');
    throw new Error('late');
  });
  await guarded({ url: '/' }, res);
  assert.equal(res.destroyed, true);
  assert.equal(res.body, 'partial');
});

test('a working handler keeps its arguments and answer', async () => {
  const req = { url: '/a?b=1' };
  const res = response();
  const next = () => {};
  let seen;
  const { guarded } = mounted('/api/x', async (...args) => (seen = args));
  await guarded(req, res, next);
  assert.deepEqual(seen, [req, res, next]);
  assert.equal(res.statusCode, 200);
});

test("other websites' requests are refused and the app's own pass", () => {
  const { gate } = mounted('/api/x', () => {});
  const visit = (headers) => {
    const res = response();
    let passed = false;
    gate(
      { headers: { host: 'localhost:4173', ...headers }, socket: {} },
      res,
      () => (passed = true),
    );
    return passed || res.statusCode;
  };
  assert.equal(visit({ 'sec-fetch-site': 'cross-site' }), 403);
  assert.equal(visit({ origin: 'https://evil.example' }), 403);
  assert.equal(visit({ 'sec-fetch-site': 'same-origin' }), true);
  assert.equal(visit({ origin: 'http://localhost:4173' }), true);
  assert.equal(visit({}), true); // command-line tools and the MCP server
});

test('routes outside /api and /mcp are not wrapped', () => {
  const handler = () => {};
  assert.equal(mounted('/panel', handler).guarded, handler);
  assert.equal(mounted('/apix', handler).guarded, handler);
});
