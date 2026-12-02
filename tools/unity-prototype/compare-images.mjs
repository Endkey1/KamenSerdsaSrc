// Compare two PNG screenshots pixel by pixel. Usage:
//   node tools/unity-prototype/compare-images.mjs reference.png unity.png [--out report.json]
// Prints RMSE / mean / max deltas and the share of differing pixels. A size
// mismatch is an error (exit 2); pixel differences are data, not a failure.
import { loadPng } from './png.mjs';
import { writeFile } from 'node:fs/promises';

export function computeDiff(a, b, threshold = 8) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`Size mismatch: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  let sum = 0, sumSquares = 0, max = 0, over = 0;
  const n = a.width * a.height;
  for (let i = 0; i < n * 4; i++) {
    const d = Math.abs(a.rgba[i] - b.rgba[i]);
    sum += d; sumSquares += d * d;
    if (d > max) max = d;
    if (d > threshold) over++;
  }
  return {
    width: a.width, height: a.height, threshold,
    meanAbs: sum / (n * 4),
    rmse: Math.sqrt(sumSquares / (n * 4)),
    maxAbs: max,
    percentOver: (over * 100) / (n * 4),
  };
}

export function regionReport(a, b, columns = 4, rows = 4) {
  const regions = [];
  const cw = Math.ceil(a.width / columns), ch = Math.ceil(a.height / rows);
  for (let ry = 0; ry < rows; ry++) for (let rx = 0; rx < columns; rx++) {
    let sum = 0, count = 0;
    for (let y = ry * ch; y < Math.min((ry + 1) * ch, a.height); y += 2) {
      for (let x = rx * cw; x < Math.min((rx + 1) * cw, a.width); x += 2) {
        for (let c = 0; c < 4; c++) {
          sum += Math.abs(a.rgba[(y * a.width + x) * 4 + c] - b.rgba[(y * a.width + x) * 4 + c]);
          count++;
        }
      }
    }
    regions.push({ x: rx * cw, y: ry * ch, meanAbs: count ? sum / count : 0 });
  }
  return regions;
}

export function isMain() {
  return process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href;
}

if (isMain()) {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  let outFile = null;
  if (outIndex >= 0) { outFile = args[outIndex + 1]; args.splice(outIndex, 2); }
  if (args.length !== 2) {
    console.error('Usage: node tools/unity-prototype/compare-images.mjs reference.png unity.png [--out report.json]');
    process.exit(1);
  }
  let a, b;
  try { a = loadPng(args[0]); } catch (e) { console.error('Cannot read reference: ' + e.message); process.exit(2); }
  try { b = loadPng(args[1]); } catch (e) { console.error('Cannot read candidate: ' + e.message); process.exit(2); }
  try {
    const diff = computeDiff(a, b);
    const report = { reference: args[0], candidate: args[1], ...diff, worstRegions: regionReport(a, b).sort((p, q) => q.meanAbs - p.meanAbs).slice(0, 4) };
    console.log(JSON.stringify(report, null, 2));
    if (outFile) await writeFile(outFile, JSON.stringify(report, null, 2) + '\n');
  } catch (e) {
    console.error('Comparison failed: ' + e.message);
    process.exit(2);
  }
}
