// Вход: никнейм + пароль (хеширование на сервере) и Google через Firebase Auth
import { io } from '/socket.io/socket.io.esm.min.js';
import { firebaseClientConfig, firebaseEnabled } from '/firebase-config.js';
import { FACTION_COLORS, FINAL } from '../shared/data.js';
import { ICONS } from './icons.js';
import { G } from './state.js';

const $ = (id) => document.getElementById(id);
const WIPE_TAG = 'w' + FINAL.wipeN;
const TOKEN_KEY = `rts_${WIPE_TAG}_token`;
const FIREBASE_VER = '10.12.2';

let tab = 'login';
let color = FACTION_COLORS[Math.floor(Math.random() * FACTION_COLORS.length)];
let gColor = color;
let pendingGoogleToken = null;

function swatches(el, get, set) {
  el.innerHTML = '';
  for (const c of FACTION_COLORS) {
    const s = document.createElement('div');
    s.className = 'swatch' + (c === get() ? ' on' : '');
    s.style.background = c;
    s.onclick = () => { set(c); swatches(el, get, set); };
    el.appendChild(s);
  }
}
function err(t) { $('authErr').textContent = t || ''; }
function info(t) { const e = $('authInfo'); e.textContent = t || ''; e.classList.toggle('hidden', !t); }

// ---- резервные копии аккаунта (подписаны сервером, хранятся в браузере и в файле) ----
const BK = `rts_${WIPE_TAG}_bk_`;
const BK_LAST = `rts_${WIPE_TAG}_bk_last`;
const DEV_KEY = `ng_${WIPE_TAG}_dev`;
export function backupFor(key) { try { return localStorage.getItem(BK + String(key).toLowerCase()) || null; } catch { return null; } }
export function storeBackup(key, name, blob) {
  try { localStorage.setItem(BK + key, blob); localStorage.setItem(BK_LAST, name); } catch { /* переполнено — копия останется только файлом */ }
}
function backupMeta(blob) {
  try { const b64 = blob.slice(0, blob.lastIndexOf('.')).replace(/-/g, '+').replace(/_/g, '/'); const d = JSON.parse(decodeURIComponent(escape(atob(b64)))); return d && d.acc ? { name: d.acc.name, w: d.w } : null; } catch { return null; }
}
function setTab(t) {
  tab = t;
  for (const b of $('authTabs').children) b.classList.toggle('on', b.dataset.t === t);
  $('colorRow').classList.toggle('hidden', t !== 'register');
  $('aSubmit').textContent = t === 'register' ? 'Создать аккаунт' : 'Войти';
  $('aPass').autocomplete = t === 'register' ? 'new-password' : 'current-password';
  err('');
}

let fbAuth = null;
async function googleIdToken() {
  if (!firebaseEnabled) throw new Error('Вход через Google не настроен: заполните ключи в firebase-config.js');
  const app = await import(`https://www.gstatic.com/firebasejs/${FIREBASE_VER}/firebase-app.js`);
  const auth = await import(`https://www.gstatic.com/firebasejs/${FIREBASE_VER}/firebase-auth.js`);
  if (!fbAuth) {
    const fapp = app.getApps().length ? app.getApp() : app.initializeApp(firebaseClientConfig);
    fbAuth = auth.getAuth(fapp);
  }
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const res = await auth.signInWithPopup(fbAuth, provider);
  return res.user.getIdToken();
}

export function startAuth(onAuthed) {
  // превью-клиент: страница грузится из exe (app://), а сокет подключается к адресу сервера, введённому при запуске
  const SERVER = window.PREVIEW_SERVER || new URLSearchParams(location.search).get('server') || undefined;
  // через туннели (tuna.am, ngrok, cloudflared…) надёжнее начинать с обычных HTTP-запросов и потом переходить на веб-сокет;
  // если веб-сокет туннелем не пропускается — игра остаётся на HTTP-опросе, но работает
  const remote = !!SERVER || !/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname);
  // постоянный идентификатор устройства (для запрета новой базы погибшим в финальном часе вайпа — в т.ч. с другого аккаунта)
  let dev = ''; try { dev = localStorage.getItem(DEV_KEY) || ''; if (!dev) { dev = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(DEV_KEY, dev); } } catch { /* ignore */ }
  const opts = { transports: remote ? ['polling', 'websocket'] : ['websocket', 'polling'], upgrade: true, tryAllTransports: true, reconnectionDelayMax: 4000, timeout: 30000, auth: { dev } };
  const socket = SERVER ? io(SERVER, opts) : io(opts);
  G.socket = socket;
  swatches($('colors'), () => color, (c) => { color = c; });
  swatches($('gColors'), () => gColor, (c) => { gColor = c; });
  for (const b of $('authTabs').children) b.onclick = () => setTab(b.dataset.t);
  $('gBtn').innerHTML = ICONS.google + '<span>Войти через Google</span>';
  if (!firebaseEnabled) { $('gBtn').title = 'Заполните ключи Firebase в firebase-config.js, чтобы включить вход через Google'; }

  const showAuth = () => { $('auth').classList.remove('hidden'); $('loading').classList.add('hidden'); };
  const showLoading = (t) => { $('auth').classList.add('hidden'); $('loading').classList.remove('hidden'); $('loadText').textContent = t || 'Загрузка мира…'; };

  socket.on('auth:ok', (d) => {
    localStorage.setItem(TOKEN_KEY, d.token);
    G.uid = d.uid;
    showLoading('Загрузка мира…');
    onAuthed(d);
  });
  socket.on('kicked', (msg) => {
    localStorage.removeItem(TOKEN_KEY);
    alert((msg && msg.err) || msg || 'Соединение закрыто');
    location.reload();
  });

  const tryToken = () => {
    const t = localStorage.getItem(TOKEN_KEY);
    const last = localStorage.getItem(BK_LAST);
    const offerRestore = () => {
      if (last && backupFor(last)) {
        $('aName').value = last; setTab('login');
        info('Сервер был обновлён или перезапущен. Введите пароль — аккаунт «' + last + '» и весь прогресс восстановятся из резервной копии в этом браузере.');
      }
    };
    if (!t) { showAuth(); offerRestore(); return; }
    showLoading('Вход…');
    socket.emit('auth:token', { token: t }, (r) => { if (!r || !r.ok) { localStorage.removeItem(TOKEN_KEY); showAuth(); offerRestore(); } });
  };
  socket.on('connect', tryToken);
  socket.on('disconnect', () => { if ($('aSubmit')) $('aSubmit').disabled = false; });
  socket.on('connect_error', (e) => { if ($('aSubmit')) $('aSubmit').disabled = false; if (!G.world) { showAuth(); err('Нет соединения с сервером' + (e && e.message ? ' (' + String(e.message).slice(0, 80) + ')' : '') + ', повторяем… Если игра запущена через туннель — проверьте, что он работает и ссылка свежая.'); } });

  $('authForm').onsubmit = (e) => {
    e.preventDefault();
    err('');
    const name = $('aName').value.trim(), pass = $('aPass').value;
    if (name.length < 3) return err('Никнейм: минимум 3 символа');
    if (pass.length < 4) return err('Пароль: минимум 4 символа');
    $('aSubmit').disabled = true;
    const blob = backupFor(name);
    const restore = (b) => {
      info('Восстанавливаем аккаунт и прогресс из резервной копии…');
      socket.emit('auth:restore', { blob: b, pass }, (r) => {
        $('aSubmit').disabled = false;
        if (!r || !r.ok) { info(''); err((r && r.err) || 'Не удалось восстановить'); }
      });
    };
    // регистрация ника, для которого в браузере есть сохранение, — это восстановление старого аккаунта
    if (tab === 'register' && blob) return restore(blob);
    socket.emit(tab === 'register' ? 'auth:register' : 'auth:login', { name, pass, color }, (r) => {
      if (r && !r.ok && r.noacc && blob) return restore(blob);
      $('aSubmit').disabled = false;
      if (!r || !r.ok) err(((r && r.err) || 'Ошибка входа') + (r && r.noacc ? '. Если аккаунт пропал после обновления сервера — восстановите его из файла резервной копии (ссылка ниже).' : ''));
    });
  };
  // восстановление из файла (.rtssave, скачивается в настройках игры)
  $('restoreBtn').onclick = () => $('restoreFile').click();
  $('restoreFile').onchange = async () => {
    const f = $('restoreFile').files[0];
    if (!f) return;
    const blob = (await f.text()).trim();
    const meta = backupMeta(blob);
    $('restoreFile').value = '';
    if (!meta || !meta.name) return err('Это не файл резервной копии аккаунта');
    if (Number(meta.w) !== FINAL.wipeN) return err('Эта резервная копия от прошлого вайпа и не подходит для Вайпа ' + FINAL.wipeN);
    const nm = meta.name;
    storeBackup(nm.toLowerCase(), nm, blob);
    $('aName').value = nm; setTab('login'); err('');
    const pass = $('aPass').value;
    if (pass.length >= 4) { $('aSubmit').disabled = true; info('Восстанавливаем аккаунт «' + nm + '»…'); socket.emit('auth:restore', { blob, pass }, (r) => { $('aSubmit').disabled = false; if (!r || !r.ok) { info(''); err((r && r.err) || 'Не удалось восстановить'); } }); }
    else info('Файл аккаунта «' + nm + '» загружен. Введите пароль этого аккаунта и нажмите «Войти».');
  };
  $('gBtn').onclick = async () => {
    err('');
    try {
      const idToken = await googleIdToken();
      pendingGoogleToken = idToken;
      socket.emit('auth:google', { idToken }, (r) => {
        if (r && r.ok) return;
        if (r && r.needName) { $('gNameBox').classList.remove('hidden'); $('authForm').classList.add('hidden'); $('authTabs').classList.add('hidden'); }
        err((r && r.err) || 'Ошибка входа через Google');
      });
    } catch (e) { err(e.message || String(e)); }
  };
  $('gConfirm').onclick = () => {
    const name = $('gName').value.trim();
    if (name.length < 3) return err('Никнейм: минимум 3 символа');
    socket.emit('auth:google', { idToken: pendingGoogleToken, name, color: gColor }, (r) => {
      if (!r || !r.ok) err((r && r.err) || 'Ошибка');
    });
  };
  setTab('login');
  return socket;
}

export function logout() {
  localStorage.removeItem(TOKEN_KEY);
  location.reload();
}
