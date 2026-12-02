// HUD page logic embedded into the generated hud.html by make-hud-page.mjs.
// It runs in the SAME ES module as the inlined public/shared/data.js and
// public/js/icons.js, so BASE_RES / RES_ORDER / RES_INFO / ICONS are module
// locals here. This is a port of the state-driven parts of public/js/hud.js:
// resBar (buildRes/updateRes/resHelp), topRight icons, tab switching, panel
// toggle, toasts, netStat and the squad tab for the units pushed by Unity.
// Everything else (chat, market, craft, buildings modals) needs game systems
// the prototype does not have yet - those tabs show an honest placeholder.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// hud.js fmt()
const fmt = (n) => { n = Math.floor(n || 0); return n >= 100000 ? (n / 1000).toFixed(0) + 'k' : n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n); };
// hud.js stName
const ST_NAMES = ['стоит', 'идёт', 'рубит', 'добывает', 'собирает', 'строит', 'сражается', 'стреляет', 'у пушки', 'в повозке', 'копает', 'поднимается', 'рыбачит'];

const hud = {
  tab: 'squad', resEls: {}, resMoreEl: null, dirty: true,
  st: { session: '', status: '', error: '', units: 0, sel: [], fps: 0, me: null, unitRows: [], squads: [] },
  lastRes: {},
};

function post(message) { if (hud.queue.length < 64) hud.queue.push(message); }

// ---- ресурсы (верх-лево): порт hud.js buildRes/updateRes -------------------
function buildRes() {
  const bar = $('resBar');
  bar.innerHTML = '';
  hud.resEls = {};
  for (const k of [...BASE_RES, 'pop']) {
    const d = document.createElement('div');
    d.className = 'res'; d.dataset.res = k;
    d.innerHTML = '<span class="ri">' + ICONS[k] + '</span><b>0</b>';
    d.onclick = (e) => { e.stopPropagation(); resHelp(k, d); };
    bar.appendChild(d);
    hud.resEls[k] = d.querySelector('b');
  }
  const all = document.createElement('div');
  all.className = 'res resAll'; all.title = 'Все валюты: руда, уголь, склады';
  all.innerHTML = '<span class="ri">' + ICONS.coins + '</span><b>Все</b><span class="resMore"></span>';
  all.onclick = (e) => { e.stopPropagation(); setTab('res'); };
  bar.appendChild(all);
  hud.resMoreEl = all.querySelector('.resMore');
}

function resHelp(k, el) {
  const info = RES_INFO[k];
  if (!info) return;
  const t = $('tooltip');
  t.innerHTML = '<h4>' + ICONS[k] + esc(info.name) + '</h4><p><span class="k">Где:</span> ' + esc(info.where) + '</p><p><span class="k">Как:</span> ' + esc(info.how) + '</p><p><span class="k">Время:</span> ' + esc(info.base) + '</p>';
  const r = el.getBoundingClientRect();
  t.classList.remove('hidden');
  const th = t.offsetHeight, tw = t.offsetWidth;
  t.style.left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left)) + 'px';
  t.style.top = (r.bottom + 8 + th > window.innerHeight ? Math.max(8, r.top - th - 8) : r.bottom + 8) + 'px';
}

function hideTip() { $('tooltip').classList.add('hidden'); }

function updateRes(me) {
  if (!me || !me.res) return;
  let extra = 0;
  for (const k of RES_ORDER) if (BASE_RES.indexOf(k) < 0) extra += me.res[k] || 0;
  const ev = extra > 0 ? '+' + fmt(extra) : '';
  if (hud.resMoreEl.textContent !== ev) hud.resMoreEl.textContent = ev;
  for (const k of BASE_RES) {
    const v = fmt(me.res[k]);
    const el = hud.resEls[k];
    if (el && el.textContent !== v) {
      const up = (me.res[k] || 0) > (hud.lastRes[k] || 0);
      el.textContent = v;
      if (up) { el.parentElement.classList.add('flash'); clearTimeout(el._t); el._t = setTimeout(() => el.parentElement.classList.remove('flash'), 400); }
    }
    hud.lastRes[k] = me.res[k] || 0;
  }
  hud.resEls.pop.textContent = (me.pop || 0) + '/' + (me.popMax || 0);
}

// ---- кнопки справа и вкладки: порт hud.js bindTop/setTab/togglePanel -------
const TAB_ICONS = { squad: 'squad', base: 'heart', build: 'build', craft: 'craft', res: 'coins' };

function bindTop() {
  const set = (id, ico) => { $(id).querySelector('.ico').innerHTML = ICONS[ico]; };
  set('bChat', 'chat'); set('bOnline', 'online'); set('bTrade', 'trade'); set('bAch', 'trophy'); set('bUnits', 'units'); set('bSettings', 'gear');
  $('bChat').onclick = () => toast('Чат в прототип не перенесён.', 'warn');
  $('bOnline').onclick = () => toast('Список игроков в прототип не перенесён.', 'warn');
  $('bTrade').onclick = () => toast('Рынок в прототип не перенесён.', 'warn');
  $('bAch').onclick = () => toast('Достижения в прототип не перенесены.', 'warn');
  $('bUnits').onclick = () => toast('Окно юнитов в прототип не перенесено.', 'warn');
  $('bSettings').onclick = () => toast('Настройки в прототип не перенесены.', 'warn');
  $('mClose').innerHTML = ICONS.close;
  $('modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
  const tabs = $('ptabs');
  for (const b of tabs.children) {
    if (!b.dataset.tab) continue;
    b.querySelector('.ico').innerHTML = ICONS[TAB_ICONS[b.dataset.tab]];
    b.onclick = () => setTab(b.dataset.tab);
  }
  $('pToggle').onclick = (e) => { e.stopPropagation(); togglePanel(); };
  let collapsed = false;
  try { collapsed = localStorage.getItem('panelCollapsed') === '1'; } catch (e) { }
  if (collapsed) $('panel').classList.add('collapsed');
  document.addEventListener('click', hideTip);
}

function togglePanel() {
  const p = $('panel');
  const c = !p.classList.contains('collapsed');
  p.classList.toggle('collapsed', c);
  try { localStorage.setItem('panelCollapsed', c ? '1' : '0'); } catch (e) { }
  $('pToggle').title = c ? 'Показать панель (Tab)' : 'Скрыть панель (Tab)';
  hud.dirty = true; render();
}

function setTab(t) {
  const p = $('panel');
  if (p.classList.contains('collapsed')) { p.classList.remove('collapsed'); try { localStorage.setItem('panelCollapsed', '0'); } catch (e) { } }
  hud.tab = t;
  for (const b of $('ptabs').children) b.classList.toggle('on', b.dataset.tab === t);
  hud.dirty = true; render();
}

function closeModal() { $('modal').classList.add('hidden'); }

// ---- уведомления: порт hud.js toast ----------------------------------------
function toast(text, kind = 'info') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.textContent = text;
  const box = $('toasts');
  box.appendChild(t);
  while (box.children.length > 5) box.firstChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, kind === 'bad' ? 6500 : 4200);
}

// ---- вкладка «Отряд»: порт squadHTML для выдвинутых мостом юнитов ----------
function unitCard(u, focus) {
  const pct = u.m > 0 ? Math.round(u.h / u.m * 100) : 0;
  return '<div class="ucard' + (focus === u.i ? ' focus' : '') + '" title="' + esc(u.n) + ' · ' + esc(ST_NAMES[u.s] || '') + '">' + ICONS.hand +
    '<span class="nm">' + esc(u.n) + '</span><div class="hp"><i style="width:' + pct + '%"></i></div></div>';
}

function squadHTML() {
  const rows = hud.st.unitRows || [];
  const sel = hud.st.sel || [];
  if (!sel.length) {
    return '<div class="empty"><b>Управление:</b> ЛКМ — выбрать юнита, рамка — выбрать нескольких, ПКМ — идти / добывать / атаковать / строить / сесть в повозку.<br>\n' +
      '<span class="kbd">Shift</span>+ЛКМ по ресурсам — несколько целей добычи, <span class="kbd">Shift</span>+ЛКМ по врагам — несколько целей атаки. <span class="kbd">Ctrl</span>+<span class="kbd">A</span> — все юниты, <span class="kbd">H</span> — к базе, <span class="kbd">Esc</span> — отмена.<br>\n' +
      'Камера: <span class="kbd">WASD</span>, средняя кнопка — перетаскивание, правая кнопка (зажать) — вращение 360°, колесо — приближение (можно заглянуть в шахты). <span class="kbd">Tab</span> — скрыть / показать эту панель.</div>';
  }
  let chips = '';
  for (const sq of hud.st.squads || []) {
    if (!(sq.ids || []).some((id) => sel.indexOf(id) >= 0)) continue;
    chips += '<span class="chip">' + ICONS.squad + esc(sq.n) + ' ×' + (sq.ids || []).length + '</span>';
  }
  const shown = rows.slice(0, 120);
  let cards = '';
  for (const u of shown) cards += unitCard(u, null);
  if (rows.length > shown.length) cards += '<div class="ucard"><span class="nm">+' + (rows.length - shown.length) + '</span></div>';
  const detail = '<div class="title">' + ICONS.squad + 'Выбрано юнитов: ' + sel.length + '</div>' + chips + '<div class="ucards">' + cards + '</div>';
  const sendSel = (cmd, extra) => post(Object.assign({ cmd: cmd, units: sel }, extra || {}));
  return '<div class="split"><div class="l">' + detail + '</div><div class="r"><div class="cmds">' +
    '<button class="btn" data-act="stop">' + ICONS.stop + 'Стоп</button>' +
    '<button class="btn" data-act="home">' + ICONS.home + 'К базе</button>' +
    '<button class="btn" data-act="guard">' + ICONS.shield + 'Готов к бою</button>' +
    '<button class="btn" data-act="clear">' + ICONS.close + 'Снять выделение</button>' +
    '</div><div class="sub" style="margin-top:6px">Кнопки действуют на выбранных мостом юнитов (' + sel.length + '). Строительство, крафт и рыночные вкладки в прототип не перенесены — ПКМ по земле в 3D шлёт движение.</div></div></div>';
}

const TAB_PLACEHOLDER = {
  base: '<div class="title">' + ICONS.heart + 'База</div><div class="empty">Вкладка «База» появится вместе с постройками в Unity-прототипе.</div>',
  build: '<div class="title">' + ICONS.build + 'Строительство</div><div class="empty">Строительство в прототип не перенесено: команды place/build требуют серверного цикла размещения.</div>',
  craft: '<div class="title">' + ICONS.craft + 'Крафт и снаряжение</div><div class="empty">Крафт в прототип не перенесён.</div>',
  res: '<div class="title">' + ICONS.coins + 'Валюты</div><div class="empty">Полный список валют появится с переносом складов.</div>',
};

function render() {
  if (!hud.dirty) return;
  hud.dirty = false;
  const body = $('pbody');
  if (hud.tab === 'squad') body.innerHTML = squadHTML();
  else body.innerHTML = TAB_PLACEHOLDER[hud.tab] || '';
  body.querySelectorAll('button[data-act]').forEach((button) => {
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      const act = button.getAttribute('data-act');
      const sel = hud.st.sel || [];
      if (!sel.length) { toast('Сначала выберите юнитов.', 'warn'); return; }
      if (act === 'stop') post({ cmd: 'stop', units: sel });
      else if (act === 'home') post({ cmd: 'home', units: sel });
      else if (act === 'guard') post({ cmd: 'guard', units: sel, on: true });
      else if (act === 'clear') post({ cmd: 'select', units: [] });
    });
  });
}

function updateNetStat() {
  const el = $('netStat');
  const ready = hud.st.session === 'Ready';
  el.classList.toggle('hidden', ready);
  el.textContent = ready ? '' : (hud.st.status || hud.st.error || 'Соединение не установлено.');
  el.title = 'FPS: ' + (hud.st.fps ? hud.st.fps.toFixed(0) : '—');
}

// ---- мост -------------------------------------------------------------------
function applyState(data) {
  if (!data || data.type !== 'state') return false;
  hud.st.session = data.session || '';
  hud.st.status = data.status || '';
  hud.st.error = data.error || '';
  hud.st.units = data.units || 0;
  hud.st.fps = data.fps || 0;
  hud.st.sel = Array.isArray(data.selectedIds) ? data.selectedIds : [];
  hud.st.me = data.me || null;
  hud.st.unitRows = Array.isArray(data.unitRows) ? data.unitRows : [];
  hud.st.squads = Array.isArray(data.squads) ? data.squads : [];
  updateRes(hud.st.me);
  updateNetStat();
  hud.dirty = true; render();
  return true;
}

// Only auto-init when running inside the real page; the Node test imports the
// module sources to check syntax and must not touch the DOM.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  hud.queue = [];
  window.__kamenDrain = function () { return JSON.stringify(hud.queue.splice(0, 64)); };
  window.kamenPush = applyState;
  buildRes();
  bindTop();
  window.addEventListener('keydown', function (event) {
    if (event.key === 'Tab') { event.preventDefault(); togglePanel(); }
    else if (event.key === 'Escape') { post({ cmd: 'select', units: [] }); hideTip(); }
  });
  post({ cmd: 'ready' });
}
