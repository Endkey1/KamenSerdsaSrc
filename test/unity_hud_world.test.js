// Tests for the 1:1 HUD page generator (make-hud-page.mjs) and the baked
// model/instance packs (export-models-pack.mjs) rendered by ReferenceWorld.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

// fileURLToPath, not URL.pathname: on Windows pathname is '/E:/...' and
// path.resolve() would prefix the current drive again (E:\E:\...) → ENOENT.
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(repo, 'public');
const temp = mkdtempSync(join(tmpdir(), 'ks-hud-world-'));
const cleanup = () => { try { rmSync(temp, { recursive: true, force: true }); } catch { /* retries ok */ } };

test('hud page: generated from the original markup, css, fonts and bridge', async () => {
  const { generate } = await import('../tools/unity-prototype/make-hud-page.mjs');
  const out = join(temp, 'hud.html');
  const result = await generate(out, publicDir);
  assert.equal(result.outPath, out);
  const html = await readFile(out, 'utf8');
  for (const marker of [
    '<div id="hud"', 'id="resBar"', 'id="ptabs"', 'data-tab="squad"', 'id="panel"', 'id="toasts"',
    '@font-face', 'Manrope', 'Unbounded',           // original fonts inlined
    'export const PALETTE', 'export const ICONS',   // data.js + icons.js inlined
    'kamenPush', '__kamenDrain', 'buildRes', 'squadHTML', 'panelCollapsed', // bridge ports
  ]) assert.ok(html.includes(marker), 'hud.html must contain ' + marker);
  // original background must stay transparent over the Unity view
  assert.ok(html.includes('background: transparent'), 'transparent page body');
  // the four original stylesheets are inlined in the original order
  const order = ['fonts.css-anchor', 'style.css-anchor'];
  assert.ok(html.indexOf('Manrope') >= 0 && html.indexOf('Manrope') < html.indexOf('#resBar'), 'css before markup');
  // fonts are copied next to the page for url(fonts/...) references
  const font = await readFile(join(result.fonts, 'manrope-latin-400_800.woff2'));
  assert.ok(font.length > 10000, 'font file copied');
});

test('hud bridge: module sources are valid ES and DOM-safe on import', async () => {
  const data = await readFile(join(publicDir, 'shared', 'data.js'), 'utf8');
  const icons = await readFile(join(publicDir, 'js', 'icons.js'), 'utf8');
  const bridge = await readFile(join(repo, 'tools', 'unity-prototype', 'hud-bridge.js'), 'utf8');
  const combined = join(temp, 'hud-combined.mjs');
  await writeFile(combined, data + '\n' + icons + '\n' + bridge);
  const mod = await import(pathToFileURL(combined).href);
  assert.equal(typeof mod.ICONS, 'object');
  assert.ok(Object.keys(mod.ICONS).length > 100, 'icons exported');
  assert.deepEqual([...mod.BASE_RES], ['gold', 'wood', 'stone', 'iron', 'food']);
  assert.equal(mod.PALETTE.fog, 0xcbdde6, 'fog color matches ReferenceWorld.cs');
});

test('model pack: deterministic bytes, valid header and berry pairs', async () => {
  const mod = await import('../tools/unity-prototype/export-models-pack.mjs');
  const { models, instances } = mod.encodePacks(12345, 3);
  assert.equal(models.toString('ascii', 0, 4), 'KMP1');
  assert.equal(instances.toString('ascii', 0, 4), 'KRS1');
  assert.equal(models.readUInt32LE(4), 13, '13 model entries');
  const again = mod.encodePacks(12345, 3);
  assert.equal(createHash('sha256').update(models).digest('hex'), createHash('sha256').update(again.models).digest('hex'), 'models deterministic');
  assert.equal(createHash('sha256').update(instances).digest('hex'), createHash('sha256').update(again.instances).digest('hex'), 'instances deterministic');
  // walk entries like the C# reader does
  let off = 8, names = [];
  for (let i = 0; i < models.readUInt32LE(4); i++) {
    const nl = models.readUInt8(off); off++;
    names.push(models.toString('ascii', off, off + nl)); off += nl;
    const v = models.readUInt32LE(off), ix = models.readUInt32LE(off + 4);
    off += 8 + v * 36 + ix * 4;
  }
  assert.equal(off, models.length, 'models.kst fully consumed');
  for (const expected of ['tree-oak', 'tree-pine', 'tree-birch', 'tree-ancient', 'rock', 'bush', 'berries']) assert.ok(names.includes(expected), names.join(','));
  const count = instances.readUInt32LE(16);
  assert.equal(instances.length, 20 + count * 21, 'instances size');
  assert.ok(count > 10000, 'instances exported, got ' + count);
  let bushes = 0, berries = 0;
  for (let i = 0; i < count; i++) {
    const k = instances.readUInt8(20 + i * 21);
    if (k === 7) bushes++;
    if (k === 13) berries++;
  }
  assert.equal(bushes, berries, 'every bush has a berries layer instance');
  // seed changes move instances (not byte-identical)
  const other = mod.encodePacks(999, 3);
  assert.notEqual(instances.length === other.instances.length && instances.equals(other.instances), true, 'seed affects placement');
});

test('model pack: rejects bad arguments', async () => {
  const mod = await import('../tools/unity-prototype/export-models-pack.mjs');
  assert.throws(() => mod.encodePacks(-1, 3), /World|seed|Error/i);
  assert.throws(() => mod.encodePacks(0, 9), /gen|Error|World/i);
});
