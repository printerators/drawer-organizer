// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { playgroundUrl, codeFromPlaygroundUrl, PLAYGROUND } from './playground.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = () => execFileSync(path.join(root, 'Scripts', 'playground-source.sh'), { encoding: 'utf8' });

test('a playground link carries the code, and the code comes back unchanged', async () => {
  const code = 'import Cadova\n\nawait Model("Ünïcode ✓") {\n    Box(10)\n}\n';
  const url = await playgroundUrl(code);
  assert.ok(url.startsWith(PLAYGROUND + '#code='));
  assert.equal(await codeFromPlaygroundUrl(url), code);
});

test('the link is what the playground itself reads: URL-safe base64 of raw deflate', async () => {
  const code = 'x'.repeat(500) + '+/?=&';
  const encoded = new URLSearchParams((await playgroundUrl(code)).split('#')[1]).get('code');
  assert.ok(!/[+/=]/.test(encoded), 'no characters that need escaping in an address');
  const bytes = Buffer.from(encoded.replaceAll('-', '+').replaceAll('_', '/'), 'base64');
  assert.equal(zlib.inflateRawSync(bytes).toString(), code);   // decoded with Node's own zlib, not our code
});

test('the single file for the playground is made from the real sources', async () => {
  const text = source();
  assert.equal(text.match(/^import /gm).length, 1, 'one import, at the top');
  assert.ok(text.includes('import Cadova') && !text.includes('import Connectors'));
  for (const declaration of ['enum ConnectorType', 'struct ConnectorDimensions', 'struct Connector:', 'struct FitTest', 'await Project']) {
    assert.ok(text.includes(declaration), `contains ${declaration}`);
  }
  assert.ok(text.lastIndexOf('await Project') > text.indexOf('struct FitTest'), 'the top-level code comes after the types');
  // The playground's viewer reads 3MF. An STL option made it fail with "invalid zip data".
  assert.ok(!/format3D|\.stl\b/.test(text), 'no STL output option in the playground file');
  assert.ok(/^await Project \{$/m.test(text), 'the project uses the default format');
  for (const type of ['centre', 'centreThrough', 'edge', 'corner', 'straight', 'ongoing', 'end']) assert.ok(text.includes(`case ${type}`));
  // compressed into the link it stays a sensible length for an address
  const url = await playgroundUrl(text);
  assert.ok(url.length < 8000, `the link is ${url.length} characters`);
});
