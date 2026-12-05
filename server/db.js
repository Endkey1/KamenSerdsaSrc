// =====================================================================
//  Слой хранения: Firebase (Firestore / Realtime Database) или локальные
//  JSON-файлы, если ключи сервисного аккаунта не заданы.
// =====================================================================
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
// firebase-config.js содержит ключи и не публикуется в репозитории (см. .gitignore);
// без него createStore() уходит в LocalStore (каталог ./data создаётся автоматически).
let firebaseAdmin = { serviceAccountPath: '' }, firebaseClientConfig = {};
try { ({ firebaseAdmin, firebaseClientConfig } = await import('../firebase-config.js')); } catch { /* ключей нет — локальное хранилище */ }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadServiceAccount() {
  if (firebaseAdmin.serviceAccountJSON) {
    try { return JSON.parse(firebaseAdmin.serviceAccountJSON); } catch (e) { console.error('[db] FIREBASE_SERVICE_ACCOUNT содержит некорректный JSON'); }
  }
  if (!firebaseAdmin.serviceAccountPath) return null;   // файла ключей нет — сразу локальное хранилище
  const p = path.resolve(ROOT, firebaseAdmin.serviceAccountPath);
  if (fs.existsSync(p)) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { console.error('[db] Не удалось прочитать', p); }
  }
  return null;
}

export class LocalStore {
  constructor() {
    this.dir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(ROOT, 'data');
    fs.mkdirSync(path.join(this.dir, 'players'), { recursive: true });
    this.kind = 'local';
  }
  _file(name) { return path.join(this.dir, name); }
  _read(name, def) {
    const f = this._file(name);
    if (!fs.existsSync(f)) return def;
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch {
      // повреждённый файл не затираем: откладываем его в сторону и берём предыдущую копию (.bak)
      try { fs.copyFileSync(f, f + '.corrupt-' + Date.now()); } catch { /* ignore */ }
      try { const d = JSON.parse(fs.readFileSync(f + '.bak', 'utf8')); console.warn('[db] файл повреждён, восстановлен из копии:', name); return d; } catch { return def; }
    }
  }
  _write(name, data) {
    return this._writeAsync(name, data, !name.startsWith('players') && name !== 'world.json');
  }
  // Асинхронная атомарная запись без блокировки цикла событий
  _writeAsync(name, data, keepBak = false) {
    const f = this._file(name), tmp = f + '.tmp';
    const json = JSON.stringify(data);
    this._q = this._q || new Map();
    const prev = this._q.get(f) || Promise.resolve();
    const job = prev.then(async () => {
      await fs.promises.writeFile(tmp, json);
      if (keepBak && fs.existsSync(f)) {
        try { await fs.promises.copyFile(f, f + '.bak'); } catch { /* копия необязательна */ }
      }
      for (let i = 0; i < 6; i++) {
        try { await fs.promises.rename(tmp, f); return; } catch (e) {
          if (i === 5) { await fs.promises.writeFile(f, json); try { await fs.promises.unlink(tmp); } catch { /* ignore */ } return; }
          await new Promise(r => setTimeout(r, 40 * (i + 1)));
        }
      }
    }).catch(e => console.error('[db] запись', name, e.message));
    this._q.set(f, job);
    job.finally(() => { if (this._q.get(f) === job) this._q.delete(f); });
    return job;
  }
  pruneSessions(now = Date.now()) {
    let pruned = 0;
    for (const k of Object.keys(this.sessions)) {
      const s = this.sessions[k];
      if (!s || typeof s.exp !== 'number' || s.exp < now) { delete this.sessions[k]; pruned++; }
    }
    return pruned;
  }
  async init() {
    this.accounts = Object.assign(Object.create(null), this._read('accounts.json', {}));
    this.google = Object.assign(Object.create(null), this._read('google.json', {}));
    this.sessions = Object.assign(Object.create(null), this._read('sessions.json', {}));
    if (this.pruneSessions() > 0) await this._write('sessions.json', this.sessions);
  }
  async getAccount(key) { return Object.hasOwn(this.accounts, key) ? this.accounts[key] : null; }
  async setAccount(key, data) { this.accounts[key] = data; return this._write('accounts.json', this.accounts); }
  async getGoogle(gid) { return Object.hasOwn(this.google, gid) ? this.google[gid] : null; }
  async setGoogle(gid, key) { this.google[gid] = key; return this._write('google.json', this.google); }
  async getSession(t) {
    const s = Object.hasOwn(this.sessions, t) ? this.sessions[t] : null;
    if (!s) return null;
    if (typeof s.exp === 'number' && s.exp < Date.now()) { delete this.sessions[t]; return null; }
    return s;
  }
  async setSession(t, d) {
    this.sessions[t] = d;
    this.pruneSessions();
    return this._write('sessions.json', this.sessions);
  }
  async loadPlayers() {
    const dir = path.join(this.dir, 'players');
    const out = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try { out.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch { /* повреждённый файл пропускаем */ }
    }
    return out;
  }
  async savePlayer(uid, data) { return this._writeAsync(path.join('players', uid + '.json'), data); }
  async loadWorld() { return this._read('world.json', null); }
  // данные, которые переживают вайп (зал славы: трофеи «Победитель вайпа») — отдельный файл meta-<name>.json
  async getMeta(name) { return this._read('meta-' + name + '.json', null); }
  async setMeta(name, data) { return this._write('meta-' + name + '.json', data); }
  async getBans() { return this._read('bans.json', null); }
  async saveBans(data) { return this._write('bans.json', data); }
  async saveWorld(data) { return this._writeAsync('world.json', data); }
}

class FirebaseStore {
  constructor(admin, sa) {
    this.admin = admin;
    this.prefix = firebaseAdmin.collectionPrefix;
    this.kind = firebaseAdmin.database === 'rtdb' ? 'rtdb' : 'firestore';
    const opts = { credential: admin.credential.cert(sa) };
    if (firebaseClientConfig.databaseURL) opts.databaseURL = firebaseClientConfig.databaseURL;
    if (!admin.apps.length) admin.initializeApp(opts);
    if (this.kind === 'firestore') this.fs = admin.firestore();
    else this.db = admin.database();
  }
  async init() { }
  _validId(id) { return typeof id === 'string' && id.length > 0 && !id.includes('/') && !id.includes('..') && id !== '__proto__' && id !== 'constructor' && id !== 'prototype'; }
  async _get(col, id) {
    if (!this._validId(id)) return null;
    if (this.kind === 'firestore') {
      const d = await this.fs.collection(this.prefix + col).doc(id).get();
      return d.exists ? JSON.parse(d.data().json) : null;
    }
    const s = await this.db.ref(this.prefix + col + '/' + id).get();
    return s.exists() ? JSON.parse(s.val().json) : null;
  }
  async _set(col, id, data) {
    if (!this._validId(id)) throw new Error('Invalid document id');
    const payload = { json: JSON.stringify(data), updated: Date.now() };
    if (this.kind === 'firestore') await this.fs.collection(this.prefix + col).doc(id).set(payload);
    else await this.db.ref(this.prefix + col + '/' + id).set(payload);
  }
  async _all(col) {
    const out = [];
    if (this.kind === 'firestore') {
      const snap = await this.fs.collection(this.prefix + col).get();
      snap.forEach(d => { try { out.push(JSON.parse(d.data().json)); } catch { } });
    } else {
      const s = await this.db.ref(this.prefix + col).get();
      if (s.exists()) { const v = s.val(); for (const k in v) { try { out.push(JSON.parse(v[k].json)); } catch { } } }
    }
    return out;
  }
  async getMeta(name) { return this._get('meta', name); }
  async setMeta(name, data) { return this._set('meta', name, data); }
  async getBans() { return this._get('meta', 'bans'); }
  async saveBans(data) { return this._set('meta', 'bans', data); }
  async getAccount(key) { return this._get('accounts', key); }
  async setAccount(key, data) { return this._set('accounts', key, data); }
  async getGoogle(gid) { const r = await this._get('google', gid); return r ? r.key : null; }
  async setGoogle(gid, key) { return this._set('google', gid, { key }); }
  async getSession(t) {
    const s = await this._get('sessions', t);
    if (!s || (typeof s.exp === 'number' && s.exp < Date.now())) return null;
    return s;
  }
  async setSession(t, d) { return this._set('sessions', t, d); }
  async loadPlayers() { return this._all('players'); }
  async savePlayer(uid, data) { return this._set('players', uid, data); }
  async loadWorld() {
    const meta = await this._get('world', 'meta');
    if (!meta) return null;
    const chunks = [];
    for (let i = 0; i < (meta.chunks || 0); i++) chunks.push(await this._get('world', 'chunk_' + i) || {});
    meta.deltas = Object.assign({}, ...chunks);
    return meta;
  }
  async saveWorld(data) {
    const run = async () => {
      // крупный словарь изменений ресурсов делим на части (лимит документа 1 МБ)
      const entries = Object.entries(data.deltas || {});
      const size = 6000, chunks = [];
      for (let i = 0; i < entries.length; i += size) chunks.push(Object.fromEntries(entries.slice(i, i + size)));
      const meta = Object.assign({}, data, { deltas: undefined, chunks: chunks.length });
      delete meta.deltas;
      for (let i = 0; i < chunks.length; i++) await this._set('world', 'chunk_' + i, chunks[i]);
      await this._set('world', 'meta', meta);
    };
    this._worldQ = (this._worldQ || Promise.resolve()).then(run, run);
    return this._worldQ;
  }
}

export async function createStore() {
  const sa = loadServiceAccount();
  let store = null, adminApp = null;
  try {
    const admin = (await import('firebase-admin')).default;
    adminApp = admin;
    if (sa) {
      store = new FirebaseStore(admin, sa);
      console.log('[db] Firebase подключён:', store.kind);
    } else if (firebaseClientConfig.projectId && !admin.apps.length) {
      // без сервисного аккаунта можно проверять Google ID-токены по projectId
      admin.initializeApp({ projectId: firebaseClientConfig.projectId });
    }
  } catch (e) {
    console.error('[db] Ошибка инициализации Firebase:', e.message);
    store = null;
  }
  if (!store) {
    store = new LocalStore();
    console.log('[db] Сервисный аккаунт Firebase не задан — используется локальное хранилище ./data');
  }
  await store.init();
  const verifyGoogle = async (idToken) => {
    if (!adminApp || !adminApp.apps.length) throw new Error('Firebase не настроен (firebase-config.js)');
    return adminApp.auth().verifyIdToken(idToken);
  };
  return { store, verifyGoogle };
}
