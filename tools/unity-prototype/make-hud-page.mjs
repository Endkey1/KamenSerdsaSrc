// Assembles unity-client/Assets/StreamingAssets/Ultralight/hud.html from the
// actual browser client sources so the Ultralight HUD is 1:1 with the original:
// the #hud markup verbatim from public/index.html, the four original
// stylesheets inlined in the original order, Manrope/Unbounded fonts copied
// next to the page, and data.js + icons.js + hud-bridge.js inlined as one ES
// module (the bridge drives the HUD from kamenPush state sent by Unity).
// Usage: node tools/unity-prototype/make-hud-page.mjs [outFile] [publicDir]
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const toolDir = dirname(fileURLToPath(import.meta.url));
const repo = resolve(toolDir, '..', '..');

export async function buildPage({ indexHtml, fontsCss, styleCss, remasterCss, newgameCss, dataJs, iconsJs, bridgeJs }) {
  const start = indexHtml.indexOf('<!-- ======================= HUD ======================= -->');
  const end = indexHtml.indexOf('<script type="module" src="/js/main.js">');
  if (start < 0 || end < 0 || end <= start) throw new Error('HUD block not found in index.html');
  const hudMarkup = indexHtml.slice(start, end);
  const style = (css) => '<style>\n' + css.trim() + '\n</style>\n';
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Камень сердца — HUD (Ultralight)</title>
${style(fontsCss)}${style(styleCss)}${style(remasterCss)}${style(newgameCss)}<style>
  /* Generated page: the game world is rendered by Unity behind a transparent
     Ultralight surface, so the page body must stay transparent. */
  html, body { background: transparent !important; }
  body { -webkit-user-select: none; user-select: none; overflow: hidden; }
</style>
</head>
<body>
${hudMarkup.trim()}
<script type="module">
${dataJs.trim()}
${iconsJs.trim()}
${bridgeJs.trim()}
</script>
</body>
</html>
`;
}

export async function generate(outPath = join(repo, 'unity-client', 'Assets', 'StreamingAssets', 'Ultralight', 'hud.html'), publicDir = join(repo, 'public')) {
  const read = (p) => readFile(p, 'utf8');
  const page = await buildPage({
    indexHtml: await read(join(publicDir, 'index.html')),
    fontsCss: await read(join(publicDir, 'css', 'fonts.css')),
    styleCss: await read(join(publicDir, 'css', 'style.css')),
    remasterCss: await read(join(publicDir, 'css', 'remaster.css')),
    newgameCss: await read(join(publicDir, 'css', 'newgame.css')),
    dataJs: await read(join(publicDir, 'shared', 'data.js')),
    iconsJs: await read(join(publicDir, 'js', 'icons.js')),
    bridgeJs: await read(join(toolDir, 'hud-bridge.js')),
  });
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, page);
  const fontsOut = join(dirname(outPath), 'fonts');
  await mkdir(fontsOut, { recursive: true });
  const fontsDir = join(publicDir, 'css', 'fonts');
  for (const font of existsSync(fontsDir) ? await readdir(fontsDir) : [])
    if (font.endsWith('.woff2')) await copyFile(join(fontsDir, font), join(fontsOut, font));
  return { outPath, fonts: join(fontsOut) };
}

async function main() {
  const [out, pub] = process.argv.slice(2);
  const result = await generate(out ? resolve(out) : undefined, pub ? resolve(pub) : undefined);
  console.log('HUD страница собрана: ' + result.outPath + ' (шрифты: ' + result.fonts + ')');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
