import fs from 'fs';
// =====================================================================
//  Точка входа сервера: Express + Socket.IO + авторизация + игровой цикл
// =====================================================================
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import zlib from 'zlib';
import readline from 'readline';
import { Server } from 'socket.io';
import { createStore } from './server/db.js';
import { createBackupCodec } from './server/backup.js';
import { BanManager, normalizeIp } from './server/bans.js';
import { Game } from './server/game.js';
// firebase-config.js содержит ключи и не публикуется в репозитории (см. .gitignore);
// без него (свежий клон без tools/setup/extract-game.mjs) сервер стартует, вход через
// Google отключён: клиент получает firebaseEnabled=false и показывает подсказку.
let firebaseClientConfig = {};
try { ({ firebaseClientConfig } = await import('./firebase-config.js')); } catch { /* ключей нет — работаем без Google-входа */ }
import { FACTION_COLORS, FINAL } from './public/shared/data.js';

// fileURLToPath — корректно на Windows (буква диска, пробелы и кириллица в пути)
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3100;   // «Новая игра» — отдельный сервер, не мешает основному (3000)

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, credentials: true, allowedHeaders: ['tuna-skip-browser-warning', 'ngrok-skip-browser-warning', 'bypass-tunnel-reminder', 'tunnl-skip-browser-warning', 'content-type'] },
  allowEIO3: true,
  maxHttpBufferSize: 6e6,
  pingInterval: 10000,
  pingTimeout: 30000,
  connectTimeout: 60000,
  perMessageDeflate: { threshold: 1024 },
  connectionStateRecovery: { maxDisconnectionDuration: 120000, skipMiddlewares: true }
});

const PUB = path.join(ROOT, 'public');
const VENDOR_THREE = path.join(ROOT, 'node_modules/three');

function sendTextCompressed(req, res, type, buf, cacheControl, etag) {
  if (etag) {
    res.set('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      if (cacheControl) res.set('Cache-Control', cacheControl);
      return res.status(304).end();
    }
  }
  if (cacheControl) res.set('Cache-Control', cacheControl);
  res.type(type);
  const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const gz = raw.length >= 512 && /\bgzip\b/i.test(req.headers['accept-encoding'] || '');
  if (gz) {
    res.set('Vary', 'Accept-Encoding');
    res.set('Content-Encoding', 'gzip');
    const out = zlib.gzipSync(raw);
    res.set('Content-Length', String(out.length));
    return res.send(out);
  }
  res.set('Content-Length', String(raw.length));
  return res.send(raw);
}

const _assetCache = new Map();
let _verCache = null, _indexCache = null, _man = null;
function invalidatePubCaches() {
  _verCache = null;
  _indexCache = null;
  _man = null;
  _assetCache.clear();
}
try {
  let _watchT = null;
  fs.watch(PUB, { recursive: true }, () => {
    clearTimeout(_watchT);
    _watchT = setTimeout(invalidatePubCaches, 120);
  });
} catch { /* fallback TTL if fs.watch recursive unsupported */ }

function buildVersion() {
  if (_verCache && Date.now() - _verCache.at < 30000) return _verCache.v;
  let t = 0;
  for (const dir of ['public/js', 'public/shared', 'public/css']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      const st = fs.statSync(path.join(ROOT, dir, f));
      if (st.mtimeMs > t) t = st.mtimeMs;
    }
  }
  const v = Math.floor(t).toString(36);
  _verCache = { v, at: Date.now() };
  return v;
}
function versionedIndex() {
  const v = buildVersion();
  if (_indexCache && _indexCache.v === v) return _indexCache;
  let html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
  const map = {};
  for (const dir of ['js', 'shared']) {
    for (const f of fs.readdirSync(path.join(PUB, dir))) {
      if (f.endsWith('.js')) map['/' + dir + '/' + f] = '/' + dir + '/' + f + '?v=' + v;
    }
  }
  html = html.replace('"three/addons/": "/vendor/three/examples/jsm/"', '"three/addons/": "/vendor/three/examples/jsm/",\n    ' + Object.entries(map).map(([k, val]) => JSON.stringify(k) + ': ' + JSON.stringify(val)).join(',\n    '));
  html = html.replace('src="/js/main.js"', 'src="/js/main.js?v=' + v + '"').replace('href="/css/style.css"', 'href="/css/style.css?v=' + v + '"');
  const raw = Buffer.from(html, 'utf8');
  const gz = zlib.gzipSync(raw);
  const etag = '"' + v + '-idx"';
  _indexCache = { v, raw, gz, etag };
  return _indexCache;
}

const MIME_BY_EXT = { '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml' };
function serveCompressedFile(req, res, baseDir, relPath, immutable) {
  const abs = path.normalize(path.join(baseDir, relPath));
  if (!abs.startsWith(baseDir + path.sep)) return false;
  const ext = path.extname(abs).toLowerCase();
  const mime = MIME_BY_EXT[ext];
  if (!mime) return false;
  const now = Date.now();
  let c = _assetCache.get(abs);
  if (!c || now - c.at > 30000) {
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return false;
    const raw = fs.readFileSync(abs);
    const etag = '"' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16) + '"';
    const gz = raw.length >= 512 ? zlib.gzipSync(raw) : null;
    c = { raw, gz, etag, mime, at: now };
    _assetCache.set(abs, c);
  }
  const cc = immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate';
  res.set('ETag', c.etag);
  res.set('Cache-Control', cc);
  if (req.headers['if-none-match'] === c.etag) return res.status(304).end(), true;
  res.type(c.mime);
  if (c.gz && /\bgzip\b/i.test(req.headers['accept-encoding'] || '')) {
    res.set('Vary', 'Accept-Encoding');
    res.set('Content-Encoding', 'gzip');
    res.set('Content-Length', String(c.gz.length));
    res.send(c.gz);
  } else {
    res.set('Content-Length', String(c.raw.length));
    res.send(c.raw);
  }
  return true;
}

app.get('/firebase-config.js', (req, res) => {
  const enabled = !!(firebaseClientConfig.apiKey && firebaseClientConfig.authDomain && firebaseClientConfig.projectId);
  sendTextCompressed(req, res, 'application/javascript', `export const firebaseClientConfig = ${JSON.stringify(firebaseClientConfig)};\nexport const firebaseEnabled = ${enabled};\n`, 'no-cache');
});
app.get('/assets/sounds/manifest', (req, res) => {
  fs.readdir(path.join(ROOT, 'public/assets/sounds'), (e, files) => res.set('Cache-Control', 'no-cache').json(e ? [] : files.filter(f => /\.(mp3|ogg|wav)$/i.test(f))));
});
app.use('/vendor/three', (req, res, next) => {
  if (req.method === 'GET' && serveCompressedFile(req, res, VENDOR_THREE, req.path.replace(/^\/+/, ''), true)) return;
  next();
});
app.use('/vendor/three', express.static(VENDOR_THREE, { maxAge: '7d' }));

app.get(['/', '/index.html'], (req, res) => {
  const idx = versionedIndex();
  res.set('Cache-Control', 'no-cache, must-revalidate');
  res.set('ETag', idx.etag);
  if (req.headers['if-none-match'] === idx.etag) return res.status(304).end();
  res.type('html');
  if (/\bgzip\b/i.test(req.headers['accept-encoding'] || '')) {
    res.set('Vary', 'Accept-Encoding');
    res.set('Content-Encoding', 'gzip');
    res.set('Content-Length', String(idx.gz.length));
    return res.send(idx.gz);
  }
  res.set('Content-Length', String(idx.raw.length));
  res.send(idx.raw);
});
app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  const v = buildVersion();
  const imm = req.query && req.query.v === v;
  const rel = req.path.replace(/^\/+/, '');
  if (rel && !rel.startsWith('dev/') && serveCompressedFile(req, res, PUB, rel, imm)) return;
  next();
});
app.use(express.static(PUB, {
  etag: true, lastModified: true,
  setHeaders: (res, file) => {
    if (/\.(html|js|mjs|css|json)$/i.test(file)) res.set('Cache-Control', 'no-cache, must-revalidate');
    else res.set('Cache-Control', 'public, max-age=86400');
  }
}));
app.get('/healthz', (req, res) => res.json({ ok: true }));
const _hashCache = new Map();   // файл -> { k: размер:время, h }
function clientManifest() {
  const now = Date.now();
  if (_man && now - _man.at < 30000) return _man.data;
  const files = {};
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel + '/' + e.name;
      if (r === '/dev') continue;                 // dev-витрина в клиент не входит
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { walk(f, r); continue; }
      if (!e.isFile()) continue;
      const st = fs.statSync(f), k = st.size + ':' + st.mtimeMs;
      let c = _hashCache.get(f);
      if (!c || c.k !== k) { c = { k, h: crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex') }; _hashCache.set(f, c); }
      files[r] = [c.h, st.size];
    }
  };
  walk(PUB, '');
  const h = crypto.createHash('sha1').update(JSON.stringify(files)).digest('hex').slice(0, 16);
  const data = { v: 1, h, files };
  _man = { data, at: now, gzFull: zlib.gzipSync(Buffer.from(JSON.stringify(data))), gzH: zlib.gzipSync(Buffer.from(JSON.stringify({ h }))) };
  return data;
}
app.get('/__client/manifest', (req, res) => {
  try {
    const m = clientManifest();
    const body = req.query.h ? { h: m.h } : m;
    res.set('Cache-Control', 'no-cache');
    res.type('application/json');
    if (/\bgzip\b/i.test(req.headers['accept-encoding'] || '') && _man) {
      const gz = req.query.h ? _man.gzH : _man.gzFull;
      res.set('Vary', 'Accept-Encoding');
      res.set('Content-Encoding', 'gzip');
      res.set('Content-Length', String(gz.length));
      return res.send(gz);
    }
    res.json(body);
  } catch (e) { res.status(500).json({ err: e.message }); }
});
// исходный файл клиента (index.html — без подстановки версий, ровно как лежит в папке public)
app.get('/__client/file', (req, res) => {
  const rel = String(req.query.p || '');
  const f = path.normalize(path.join(PUB, rel));
  if (!f.startsWith(PUB + path.sep) || rel.startsWith('/dev/') || !fs.existsSync(f) || !fs.statSync(f).isFile()) return res.status(404).end();
  res.set('Cache-Control', 'no-store').type('application/octet-stream').sendFile(f);
});

// ------------------------------------------------------------ пароли
function hashPassword(pass, salt) {
  return new Promise((resolve, reject) => crypto.scrypt(pass, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? reject(e) : resolve(k.toString('hex'))));
}
const NAME_RE = /^[A-Za-zА-Яа-яЁё0-9_\-]{3,16}$/;
function validColor(c) { return FACTION_COLORS.indexOf(c) >= 0 ? c : FACTION_COLORS[0]; }
function newToken() { return crypto.randomBytes(24).toString('hex'); }
const SESSION_TTL = 30 * 24 * 3600 * 1000;

// ------------------------------------------------------------ резервные копии аккаунтов
// Сервер подписывает (HMAC-SHA256) копию аккаунта и прогресса и отправляет её игроку: браузер хранит
// её в localStorage, её можно скачать файлом. Если данные сервера пропали (новый деплой на диск без
// постоянного хранилища, перезапуск песочницы), при входе копия проверяется подписью и восстанавливается.
// Подделать копию нельзя без ключа: BACKUP_SECRET из окружения или файл backup-key.txt рядом с server.js.
function loadBackupKey() {
  if (process.env.BACKUP_SECRET) return process.env.BACKUP_SECRET;
  const f = process.env.BACKUP_KEY_FILE ? path.resolve(process.env.BACKUP_KEY_FILE) : path.join(ROOT, 'backup-key.txt');
  try { const k = fs.readFileSync(f, 'utf8').trim(); if (k.length >= 32) return k; } catch { /* создадим */ }
  const k = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, k + '\n');
  console.log('[backup] создан ключ подписи резервных копий:', f);
  return k;
}
const BACKUP_KEY = loadBackupKey();
const { makeBackup, readBackup } = createBackupCodec(BACKUP_KEY, FINAL.wipeN);

async function main() {
  const { store, verifyGoogle } = await createStore();
  const bans = new BanManager(store);
  await bans.load();
  const saved = await store.loadWorld();
  const game = new Game(io, store, saved);
  // только для локальных UI-тестов (DEV_HOOK=1): выполнить код на сервере с доступом к game
  if (process.env.DEV_HOOK === '1') app.post('/__dev', express.text({ type: '*/*' }), async (req, res) => { try { const r = await (new Function('game', 'return (async () => {' + req.body + '})()'))(game); res.json({ ok: true, r }); } catch (e) { res.json({ ok: false, err: String(e && e.stack || e) }); } });
  // смена цвета фракции в игре — запоминаем и в аккаунте
  game.onColor = (uid, color) => {
    const p = game.players.get(uid); if (!p) return;
    for (const s of io.sockets.sockets.values()) {
      if (s.data && s.data.uid === uid && s.data.acc) s.data.acc.color = color;
    }
    store.getAccount(String(p.name).toLowerCase()).then(acc => { if (acc && acc.uid === uid) { acc.color = color; return store.setAccount(acc.key, acc); } }).catch(e => console.error('[color]', e));
  };
  try { game.hall = (store.getMeta ? await store.getMeta('hall') : null) || {}; } catch (e) { console.error('[hall]', e.message); game.hall = {}; }
  const players = await store.loadPlayers();
  for (const d of players) { try { game.loadPlayer(d); } catch (e) { console.error('[load] игрок', d && d.uid, e.message); } }
  try { game.ensureExtraMines(); } catch (e) { console.error('[world] доп. шахты', e); }
  game.ejectAllFromMines();
  if (!saved) await store.saveWorld(game.serializeWorld());
  console.log(`[world] seed=${game.world.seed} ресурсов=${game.world.resources.length} шахт=${game.world.mines.length} мостов=${game.world.bridges.length} игроков=${game.players.size}`);

  const issueSession = async (socket, acc) => {
    const token = newToken();
    await store.setSession(token, { uid: acc.uid, key: acc.key, exp: Date.now() + SESSION_TTL });
    const p = game.ensurePlayer(acc.uid, acc.name, acc.color);
    socket.data.uid = acc.uid;
    socket.data.acc = acc;
    socket.emit('auth:ok', { token, uid: acc.uid, name: acc.name, color: p.color });
    game.attach(socket, acc.uid);
    // сразу записываем игрока на диск/в Firebase, не дожидаясь автосохранения
    store.savePlayer(p.uid, game.serializePlayer(p)).catch(e => console.error('[save] player', e.message));
    setTimeout(() => sendBackup(socket, true), 1500);
  };
  // отправка свежей копии игроку (только если значимый прогресс изменился; минутный тик survived не шлёт каждые 20 с)
  const sendBackup = (socket, force = false) => {
    const acc = socket.data.acc, p = acc && game.players.get(acc.uid);
    if (!p || !socket.connected || acc.provider !== 'password') return;
    const data = game.serializePlayer(p);
    const sigStats = Object.assign({}, data.stats || {}, { survived: Math.floor(((data.stats && data.stats.survived) || 0) / 600) });
    const sig = crypto.createHash('sha1').update(JSON.stringify(Object.assign({}, data, { lastSeen: 0, stats: sigStats }))).digest('hex');
    if (!force && socket.data.bkSig === sig) return;
    socket.data.bkSig = sig;
    socket.emit('backup', { key: acc.key, name: acc.name, blob: makeBackup(acc, data) });
  };
  setInterval(() => { for (const s of io.sockets.sockets.values()) sendBackup(s); }, 20000);

  const authLimits = new Map();
  const authLocks = new Set();
  const clientIp = (socket) => {
    const h = socket.handshake || {}, hd = h.headers || {};
    const direct = normalizeIp(h.address || 'unknown');
    if (process.env.TRUST_PROXY === '1' || direct === '127.0.0.1' || direct === '::1') {
      const fwd = hd['x-forwarded-for'] || hd['x-real-ip'];
      if (fwd) return normalizeIp(String(fwd).split(',')[0]);
    }
    return direct;
  };
  const allowAuth = (socket) => {
    const ip = clientIp(socket), now = Date.now();
    if (authLimits.size > 5000) for (const [k, v] of authLimits) if (now - v.t > 120000) authLimits.delete(k);
    let rec = authLimits.get(ip);
    if (!rec || now - rec.t > 60000) { rec = { t: now, n: 0 }; authLimits.set(ip, rec); }
    rec.n++;
    return rec.n <= 25;
  };

  io.on('connection', (socket) => {
    const rateLimited = (ack) => {
      if (typeof ack !== 'function') return true;
      if (!allowAuth(socket)) { ack({ ok: false, err: 'Слишком много попыток входа. Подождите минуту.' }); return true; }
      return false;
    };
    const checkBan = (keyOrName) => bans.checkAccess(keyOrName, clientIp(socket));
    socket.on('auth:register', async (d, ack) => {
      if (rateLimited(ack)) return;
      const name = String(d && d.name || '').trim(), pass = String(d && d.pass || '');
      const key = name.toLowerCase();
      if (authLocks.has(key)) return ack({ ok: false, err: 'Подождите, выполняется регистрация' });
      authLocks.add(key);
      try {
        const bc = checkBan(key);
        if (bc.banned) return ack({ ok: false, banned: true, err: bc.err });
        if (!NAME_RE.test(name)) return ack({ ok: false, err: 'Никнейм: 3–16 символов (буквы, цифры, _ и -)' });
        if (pass.length < 4 || pass.length > 64) return ack({ ok: false, err: 'Пароль: от 4 до 64 символов' });
        if (await store.getAccount(key)) return ack({ ok: false, taken: true, err: 'Никнейм уже занят' });
        const salt = crypto.randomBytes(16).toString('hex');
        const acc = { key, name, uid: 'u_' + crypto.randomBytes(8).toString('hex'), salt, hash: await hashPassword(pass, salt), color: validColor(d.color), provider: 'password', created: Date.now() };
        await store.setAccount(key, acc);
        bans.recordIp(acc.key, clientIp(socket));
        await issueSession(socket, acc);
        ack({ ok: true });
      } catch (e) { console.error('[auth]', e); ack({ ok: false, err: 'Ошибка сервера' }); }
      finally { authLocks.delete(key); }
    });
    socket.on('auth:login', async (d, ack) => {
      if (rateLimited(ack)) return;
      try {
        const key = String(d && d.name || '').trim().toLowerCase();
        const bc = checkBan(key);
        if (bc.banned) return ack({ ok: false, banned: true, err: bc.err });
        const acc = await store.getAccount(key);
        if (!acc) return ack({ ok: false, noacc: true, err: 'Неверный никнейм или пароль' });
        if (!acc.hash) return ack({ ok: false, err: 'Неверный никнейм или пароль' });
        const h = await hashPassword(String(d.pass || ''), acc.salt);
        if (!crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(acc.hash, 'hex'))) return ack({ ok: false, err: 'Неверный никнейм или пароль' });
        bans.recordIp(acc.key, clientIp(socket));
        await issueSession(socket, acc);
        ack({ ok: true });
      } catch (e) { console.error('[auth]', e); ack({ ok: false, err: 'Ошибка сервера' }); }
    });
    // восстановление аккаунта и прогресса из подписанной резервной копии
    socket.on('auth:restore', async (d, ack) => {
      if (rateLimited(ack)) return;
      let lockKey = null;
      try {
        const bk = readBackup(d && d.blob);
        if (!bk) return ack({ ok: false, err: 'Резервная копия повреждена или создана другим сервером' });
        if (bk.wrongWipe) return ack({ ok: false, err: 'Эта резервная копия от прошлого вайпа и не подходит для Вайпа ' + FINAL.wipeN });
        const a = bk.acc;
        if (a.provider !== 'password' || !a.hash || !a.salt || !NAME_RE.test(a.name || '')) return ack({ ok: false, err: 'Эту копию нельзя восстановить по паролю' });
        const bc = checkBan(a.key);
        if (bc.banned) return ack({ ok: false, banned: true, err: bc.err });
        const h = await hashPassword(String(d.pass || ''), a.salt);
        if (!crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(a.hash, 'hex'))) return ack({ ok: false, err: 'Пароль не совпадает с сохранённым аккаунтом «' + a.name + '»' });
        lockKey = String(a.key || '').toLowerCase();
        if (authLocks.has(lockKey)) return ack({ ok: false, err: 'Подождите, выполняется восстановление' });
        authLocks.add(lockKey);
        const existing = await store.getAccount(a.key);
        if (existing) {
          if (existing.uid !== a.uid) return ack({ ok: false, err: 'Никнейм «' + a.name + '» уже занят другим игроком' });
          bans.recordIp(existing.key, clientIp(socket));
          await issueSession(socket, existing);
          return ack({ ok: true, restored: false });
        }
        const acc = { key: a.key, name: a.name, uid: a.uid, salt: a.salt, hash: a.hash, color: validColor(a.color), provider: 'password', created: a.created || Date.now(), restored: Date.now() };
        await store.setAccount(acc.key, acc);
        let info = null;
        if (!game.players.has(acc.uid)) {
          const pd = Object.assign({}, bk.player, { uid: acc.uid, name: acc.name, color: acc.color });
          info = game.restorePlayer(pd);
          if (info) game.ejectAllFromMines();
          await game.saveAll(false);
        }
        console.log('[backup] восстановлен аккаунт', acc.name, info ? JSON.stringify(info) : '');
        bans.recordIp(acc.key, clientIp(socket));
        await issueSession(socket, acc);
        ack({ ok: true, restored: true, info });
      } catch (e) { console.error('[restore]', e); ack({ ok: false, err: 'Ошибка восстановления' }); }
      finally { if (lockKey) authLocks.delete(lockKey); }
    });
    socket.on('auth:google', async (d, ack) => {
      if (rateLimited(ack)) return;
      let lockKey = null;
      try {
        const bcIp = checkBan(null);
        if (bcIp.banned) return ack({ ok: false, banned: true, err: bcIp.err });
        let decoded;
        try { decoded = await verifyGoogle(String(d && d.idToken || '')); } catch (e) { return ack({ ok: false, err: 'Не удалось проверить вход Google: ' + e.message }); }
        const gid = decoded.uid;
        const key = await store.getGoogle(gid);
        if (key) {
          const bc = checkBan(key);
          if (bc.banned) return ack({ ok: false, banned: true, err: bc.err });
          const acc = await store.getAccount(key);
          if (acc) {
            bans.recordIp(acc.key, clientIp(socket));
            await issueSession(socket, acc);
            return ack({ ok: true });
          }
        }
        const name = String(d.name || '').trim();
        if (!name) return ack({ ok: false, needName: true, err: 'Придумайте никнейм для нового аккаунта' });
        if (!NAME_RE.test(name)) return ack({ ok: false, needName: true, err: 'Никнейм: 3–16 символов (буквы, цифры, _ и -)' });
        const k = name.toLowerCase();
        const bc = checkBan(k);
        if (bc.banned) return ack({ ok: false, banned: true, err: bc.err });
        if (authLocks.has(k)) return ack({ ok: false, needName: true, err: 'Подождите, выполняется регистрация' });
        lockKey = k;
        authLocks.add(lockKey);
        if (await store.getAccount(k)) return ack({ ok: false, needName: true, err: 'Никнейм уже занят' });
        const acc = { key: k, name, uid: 'g_' + crypto.createHash('sha1').update(gid).digest('hex').slice(0, 16), color: validColor(d.color), provider: 'google', gid, email: decoded.email || '', created: Date.now() };
        await store.setAccount(k, acc);
        await store.setGoogle(gid, k);
        bans.recordIp(acc.key, clientIp(socket));
        await issueSession(socket, acc);
        ack({ ok: true });
      } catch (e) { console.error('[auth]', e); ack({ ok: false, err: 'Ошибка сервера' }); }
      finally { if (lockKey) authLocks.delete(lockKey); }
    });
    socket.on('auth:token', async (d, ack) => {
      if (rateLimited(ack)) return;
      try {
        const s = await store.getSession(String(d && d.token || ''));
        if (!s || s.exp < Date.now()) return ack({ ok: false });
        const acc = await store.getAccount(s.key);
        if (!acc || acc.uid !== s.uid) return ack({ ok: false });
        const bc = checkBan(acc.key);
        if (bc.banned) return ack({ ok: false, banned: true, err: bc.err });
        bans.recordIp(acc.key, clientIp(socket));
        const p = game.ensurePlayer(acc.uid, acc.name, acc.color);
        socket.data.uid = acc.uid;
        socket.data.acc = acc;
        socket.emit('auth:ok', { token: d.token, uid: acc.uid, name: acc.name, color: p.color });
        game.attach(socket, acc.uid);
        ack({ ok: true });
        setTimeout(() => sendBackup(socket, true), 1500);
      } catch (e) { console.error('[auth]', e); ack({ ok: false }); }
    });
  });

  // игровой цикл 10 Гц
  let last = Date.now(), acc = 0, slowWarn = 0;
  setInterval(() => {
    const now = Date.now();
    acc += now - last; last = now;
    let n = 0;
    while (acc >= 100 && n < 3) {
      const t0 = Date.now();
      try { game.tick(); } catch (e) { console.error('[tick]', e); }
      const el = Date.now() - t0;
      if (el > 80 && now - slowWarn > 10000) { slowWarn = now; console.warn('[tick] медленный тик', el, 'мс'); }
      acc -= 100; n++;
    }
    if (acc > 1000) acc = 0;
  }, 25);
  setInterval(() => game.saveAll(false), 10000);   // автосохранение каждые 10 с (только изменившиеся игроки)
  setInterval(() => bans.prune(), 60000);

  const onlineList = () => {
    const out = [];
    for (const s of io.sockets.sockets.values()) {
      if (!s.data || !s.data.uid || !s.connected) continue;
      const p = game.players.get(s.data.uid);
      out.push({ name: p ? p.name : (s.data.acc && s.data.acc.name) || s.data.uid, uid: s.data.uid, ip: clientIp(s), lvl: p ? p.baseLevel : 1 });
    }
    return out;
  };
  const banCtx = {
    resolveIp: (name) => {
      const k = String(name || '').trim().toLowerCase();
      for (const s of io.sockets.sockets.values()) {
        if (s.data && s.data.acc && s.data.acc.key === k) return clientIp(s);
      }
      return null;
    },
    kickByName: (name, err) => {
      const k = String(name || '').trim().toLowerCase();
      for (const s of io.sockets.sockets.values()) {
        if (s.data && s.data.acc && s.data.acc.key === k) {
          s.emit('kicked', { err });
          s.disconnect(true);
        }
      }
    },
    kickByIp: (ip, err) => {
      const nip = normalizeIp(ip);
      for (const s of io.sockets.sockets.values()) {
        if (clientIp(s) === nip) {
          s.emit('kicked', { err });
          s.disconnect(true);
        }
      }
    },
    breakBase: (name) => game.wipePlayerBase(name),
    formatPlayers: () => {
      const on = onlineList();
      const lines = [`Онлайн (${on.length}):`];
      if (!on.length) lines.push('  (никого нет)');
      for (const o of on) lines.push(`  - ${o.name} | ур.${o.lvl} | IP: ${o.ip}`);
      lines.push(`Всего игроков: ${game.players.size} | Активных банов: акк=${Object.keys(bans.accounts).length}, IP=${Object.keys(bans.ips).length}`);
      return lines.join('\n');
    }
  };

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return; shuttingDown = true;
    console.log('[server] сохранение перед остановкой...');
    try { await game.saveAll(true); } catch (e) { console.error(e); }
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGHUP', shutdown);
  // десктопная версия (Electron) просит сервер сохраниться и выйти через IPC: на Windows сигналы не доходят
  process.on('message', (m) => { if (m && m.cmd === 'shutdown') shutdown(); });
  process.on('disconnect', () => { if (process.env.DESKTOP) shutdown(); });
  process.on('uncaughtException', (e) => { console.error('[fatal]', e); shutdown(); });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] http://0.0.0.0:${PORT}`);
    if (process.send) process.send({ ready: true, port: PORT });
    if (process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'cmd> ' });
      const printSafe = (text) => {
        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
        console.log(text);
        rl.prompt(true);
      };
      let lastSig = '';
      setInterval(() => {
        const on = onlineList();
        const sig = on.map(o => `${o.name}:${o.ip}:${o.lvl}`).sort().join('|');
        if (sig !== lastSig) {
          lastSig = sig;
          const summary = on.length ? on.map(o => `${o.name}(${o.ip})`).join(', ') : 'пусто';
          printSafe(`[игроки онлайн: ${on.length}] ${summary}`);
        }
      }, 3000);
      console.log('Консоль управления: ban <ник> [время], ban-ip <ник|ip> [время], unbanall [ник|ip|all], breakbase <ник>, players');
      rl.prompt();
      rl.on('line', async (line) => {
        const trimmed = line.trim();
        if (trimmed) {
          try { const out = await bans.runCommand(trimmed, banCtx); if (out) console.log(out); }
          catch (e) { console.error('[console]', e); }
        }
        rl.prompt();
      });
      rl.on('SIGINT', shutdown);
    }
  });
}

main().catch(e => { console.error(e); process.exit(1); });
