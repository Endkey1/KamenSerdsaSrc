// Tests for the dependency-free PNG codec and the pixel-diff math used for the
// Unity/browser graphics comparison.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodePng, decodePng } from '../tools/unity-prototype/png.mjs';
import { computeDiff, regionReport } from '../tools/unity-prototype/compare-images.mjs';

test('unity png: encode/decode roundtrip', () => {
  const width = 24, height = 16;
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = i & 0xFF; rgba[i * 4 + 1] = (i * 7) & 0xFF; rgba[i * 4 + 2] = (i * 13) & 0xFF; rgba[i * 4 + 3] = 255;
  }
  const png = encodePng({ width, height, rgba });
  assert.equal(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), true, 'PNG signature');
  const decoded = decodePng(png);
  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  assert.equal(decoded.rgba.equals(rgba), true, 'decoded pixels must be byte-identical');
});

test('unity png: decode rejects non-png and truncated data', () => {
  assert.throws(() => decodePng(Buffer.from('not a png at all')), /Not a PNG/);
  const width = 4, height = 4;
  const png = encodePng({ width, height, rgba: Buffer.alloc(width * height * 4, 128) });
  assert.throws(() => decodePng(png.subarray(0, 12)), /Not a PNG|missing IHDR|data size/i);
});

test('unity compare: identical images have zero diff', () => {
  const rgba = Buffer.alloc(8 * 8 * 4, 77);
  const image = { width: 8, height: 8, rgba };
  const diff = computeDiff(image, image);
  assert.equal(diff.meanAbs, 0);
  assert.equal(diff.rmse, 0);
  assert.equal(diff.maxAbs, 0);
  assert.equal(diff.percentOver, 0);
});

test('unity compare: known differences produce exact metrics', () => {
  const width = 10, height = 10;
  const a = Buffer.alloc(width * height * 4, 100);
  const b = Buffer.alloc(width * height * 4, 100);
  // Two full pixels (4 channels each) differ by 10: values 100 -> 110.
  for (const pixel of [0, 23]) for (let c = 0; c < 4; c++) b[pixel * 4 + c] += 10;
  const diff = computeDiff({ width, height, rgba: a }, { width, height, rgba: b }, 8);
  const channels = width * height * 4;
  assert.ok(Math.abs(diff.meanAbs - 80 / channels) < 1e-9, 'mean');
  assert.ok(Math.abs(diff.rmse - Math.sqrt(800 / channels)) < 1e-9, 'rmse');
  assert.equal(diff.maxAbs, 10);
  assert.equal(diff.percentOver, (8 * 100) / channels);
  const regions = regionReport({ width, height, rgba: a }, { width, height, rgba: b });
  assert.equal(regions.length, 16);
  const hottest = regions.reduce((p, q) => (q.meanAbs > p.meanAbs ? q : p));
  assert.ok(hottest.meanAbs > 0, 'changed pixel must heat its region');
});

test('unity compare: size mismatch is an error, threshold respected', () => {
  assert.throws(() => computeDiff({ width: 4, height: 4, rgba: Buffer.alloc(64) }, { width: 5, height: 4, rgba: Buffer.alloc(80) }), /Size mismatch/);
  const a = { width: 2, height: 1, rgba: Buffer.from([0, 0, 0, 255, 0, 0, 0, 255]) };
  const b = { width: 2, height: 1, rgba: Buffer.from([5, 0, 0, 255, 20, 0, 0, 255]) };
  assert.equal(computeDiff(a, b, 8).percentOver, 100 / 8); // only the second pixel exceeds 8
  assert.equal(computeDiff(a, b, 30).percentOver, 0);
});
