// Prepare only actual original audio assets; refuses to overwrite an existing folder.
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
const dest = process.argv[2];
if (!dest || process.argv.length !== 3) throw new Error('Usage: node tools/unity-prototype/copy-sounds.mjs <new-directory>');
await mkdir(resolve(dest), { recursive: false });
const files = {};
for (const name of ['music.mp3', 'tree_fall.wav']) {
  const source = resolve('public/assets/sounds', name), bytes = await readFile(source);
  await copyFile(source, join(dest, name));
  files[name] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}
await writeFile(join(dest, 'manifest.json'), JSON.stringify({ version: 1, files }, null, 2) + '\n', { flag: 'wx' });
console.log(`Copied original music and tree fall to ${dest}`);
