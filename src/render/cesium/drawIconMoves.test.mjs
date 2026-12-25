import assert from 'node:assert/strict';
import inspector from 'node:inspector/promises';
import * as Cesium from 'cesium';
import test from 'node:test';
import { createCesiumDraw } from './draw.js';
import { fakeDrawScene } from '../../testSupport/fakeDrawScene.mjs';

// Alone in its file, so the engine has seen only these icons when it
// measures what an upsert allocates (`draw.test.mjs` covers what it draws).

test('icons moved every frame are moved without lists made for the move', async () => {
  const scene = fakeDrawScene({ mode: Cesium.SceneMode.SCENE3D, events: true });
  const part = createCesiumDraw({
    scene,
    report: (error) => assert.fail(error),
  });
  const set = part.port.icons({ id: 'icons:moved-fleet' });
  const items = Array.from({ length: 500 }, (_, i) => ({
    id: `v${i}`,
    pos: { ...Cesium.Cartesian3.fromDegrees(i / 100, 10) },
    image: 'a.png',
    size: [20, 20],
    color: '#33ccff',
    rotationMode: 'screen',
    rotation: 0,
    disableDepthTest: Infinity,
    meta: { i },
  }));
  set.set(items);
  const frame = () => {
    for (const item of items) item.pos.x += 0.5;
    set.upsert(items);
  };
  for (let i = 0; i < 300; i++) frame();
  const session = new inspector.Session();
  session.connect();
  const frames = 100;
  const measure = async () => {
    await session.post('HeapProfiler.startSampling', {
      samplingInterval: 32,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    for (let i = 0; i < frames; i++) frame();
    const { profile } = await session.post('HeapProfiler.stopSampling');
    // What the upsert's own patch pass allocates, built-ins it calls included.
    let bytes = 0;
    (function visit(node, inPatch) {
      const patch =
        inPatch || node.callFrame.functionName === 'patchDrawnIcons';
      const ownFile =
        /\/render\/cesium\/draw\.js$/.test(node.callFrame.url) ||
        !node.callFrame.url;
      if (patch && ownFile) bytes += node.selfSize;
      for (const child of node.children) visit(child, patch);
    })(profile.head, false);
    return bytes / frames;
  };
  // Until the engine has optimized the pass, it boxes two numbers for each
  // icon (32 B an icon), and on some machines it never does so here. Lists
  // made for the move would show in every round, so the lowest round decides.
  const boxed = 32 * items.length;
  let lowest = Infinity;
  for (let round = 0; round < 8 && lowest > 256; round++)
    lowest = Math.min(lowest, await measure());
  session.disconnect();
  // Nothing, or the boxed numbers alone. Two lists of 500 add at least 7 KB
  // to either, which fits neither.
  assert.ok(
    lowest <= 256 || Math.abs(lowest - boxed) <= 1500,
    `${lowest} B per upsert`,
  );
  set.dispose();
});
