// =====================================================================
//  HUD: ресурсы, кнопки, нижняя панель (отряд / база / строительство /
//  крафт и снаряжение), модальные окна, уведомления, достижения.
// =====================================================================
import { G, emit, selArray, shEnd } from './state.js';
import { ICONS, itemIcon, costHTML } from './icons.js';
import { audio } from './audio.js';
import { DEVICE, TIERS } from './device.js';
import { seasonName } from './seasons.js';
import { logout, backupFor } from './auth.js';
import {
  RES, RES_INFO, UNIT_CLASS, ITEMS, BOSSES, BUILDINGS, BUILD_ORDER, CARRIAGES, ACHIEVEMENTS, PROCESS_RATE, NODE, K, ST, BUSH_REGROW, MINE_REGEN,
  baseHP, basePop, baseTargets, baseUpgradeCost, BASE_MAX_LEVEL, unitDisplayName, FACTION_COLORS, RANK_NAMES, RANKS,
  RES_ORDER, BASE_RES, SMELT, FUEL, HEAL_PER_FOOD, BANDAGE_CD, whRadius, buildRadius, nodeRes, CRAFT_RES, baseUpgradeTime, pickNeed, PICK_NEED_NAME, MINE_REGEN_ORE, MINE_ORE_NAME, OUTPOST, SLAB_CHAIN, PEACE, CATAPULT,
  fishEvery, RAM, ramSpeed, UNIT_SPEED, SHARD, shardBonus, MONUMENT, SHIELD,
  MINE_AMOUNT, MARKET_RES, isDigMine, digMineAmount, FINAL } from '../shared/data.js';
import { makeGridDraggable, resetAllSnapPanels } from './snapgrid.js';
const MARKET_SET = new Set(MARKET_RES);
const hms = (ms) => { const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
const fishTxt = (id) => { const c = fishEvery(id); return c >= 60 ? (c / 60) + ' мин' : c + ' с'; };

const $ = (id) => document.getElementById(id);
const achIcon = (id) => ICONS['ach_' + id] || ICONS['ach_' + id.replace(/[0-9]+$/, '')] || ICONS.ach_survivor;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => { n = Math.floor(n || 0); return n >= 100000 ? (n / 1000).toFixed(0) + 'k' : n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n); };

// ---- точечное обновление DOM вместо полной замены innerHTML: не сбивает прокрутку,
// перетаскивание полосы прокрутки, наведение и фокус (панель «База» во время найма и т.д.)
const _tpl = document.createElement('template');
function morphAttrs(a, b) {
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  for (const at of b.attributes) {
    if (a.getAttribute(at.name) === at.value) continue;
    if (at.name === 'value' && a === document.activeElement) continue;
    a.setAttribute(at.name, at.value);
    if (at.name === 'value' && 'value' in a) a.value = at.value;
  }
  if (a.tagName === 'INPUT' && a.type === 'checkbox' && a !== document.activeElement) a.checked = b.hasAttribute('checked');
}
function morphChildren(a, b) {
  const an = a.childNodes, bn = b.childNodes;
  let i = 0;
  for (; i < bn.length; i++) {
    const nb = bn[i], na = an[i];
    if (!na) { a.appendChild(nb.cloneNode(true)); continue; }
    if (na.nodeType !== nb.nodeType || na.nodeName !== nb.nodeName) { a.replaceChild(nb.cloneNode(true), na); continue; }
    if (nb.nodeType === 3 || nb.nodeType === 8) { if (na.nodeValue !== nb.nodeValue) na.nodeValue = nb.nodeValue; continue; }
    if (na.isEqualNode(nb)) continue;
    morphAttrs(na, nb);
    morphChildren(na, nb);
  }
  while (an.length > bn.length) a.removeChild(a.lastChild);
}
export function morphHTML(el, html) {
  _tpl.innerHTML = html;
  morphChildren(el, _tpl.content);
}
const NO_BINV = new Set(['path', 'bridge', 'mtn_ladder', 'sapling_plant']);
const ORE_RU = { stone: 'камень', iron: 'железо', gold: 'золото', emerald: 'изумруды', diamond: 'алмазы', obsidian: 'обсидиан' };
const BEST_KINDS = [['hand', 'pickaxe', 'Кирки'], ['hand', 'axe', 'Топоры'], ['hand', 'sword', 'Мечи'], ['hand', 'bow', 'Луки'], ['hand', 'rod', 'Удочки'], ['armor', 'armor', 'Броня'], ['pack', 'pack', 'Рюкзаки'], ['feet', 'feet', 'Обувь (шлёпанцы)']];
const stepper = (inp, val, extra = '') => `<span class="stepper"><button class="stepBtn" data-act="tStep" data-f="${inp}" data-d="-1" title="Меньше (Shift — на 10)">−</button><input class="fld num" type="text" inputmode="numeric" autocomplete="off" value="${val}" data-inp="${inp}" ${extra}><button class="stepBtn" data-act="tStep" data-f="${inp}" data-d="1" title="Больше (Shift — на 10)">+</button></span>`;
// мирный договор с игроком (по данным сервера в me.peace)
const peaceWith = (uid) => !!(G.me && G.me.peace && G.me.peace.list.some(t => t.uid === uid));
const fmtSec = (s) => s >= 3600 ? Math.floor(s / 3600) + ' ч' + (Math.floor(s % 3600 / 60) ? ' ' + Math.floor(s % 3600 / 60) + ' мин' : '') : s >= 60 ? Math.floor(s / 60) + ' мин' + (s % 60 ? ' ' + (s % 60) + ' с' : '') : s + ' с';
const agoText = (t) => { if (!t) return ''; const m = Math.max(0, Math.floor((Date.now() - t) / 60000)); return m < 60 ? m + ' мин назад' : m < 1440 ? Math.floor(m / 60) + ' ч назад' : Math.floor(m / 1440) + ' дн. назад'; };
const BUILD_NAMES = Object.assign({}, ...Object.entries(BUILDINGS).map(([k, v]) => ({ [k]: v.name })), ...Object.entries(CARRIAGES).map(([k, v]) => ({ [k]: v.name })), { base: 'Камень Сердца' });

// подсказки режимов для сенсорного экрана (вместо клавиш и кнопок мыши)
const touchHint = (t) => t
  .replace(/ПКМ\/Esc — отмена/g, '«Отмена» — выйти')
  .replace(/Esc — отмена|Esc — готово/g, 'кнопка «Отмена» справа')
  .replace(/R — поворот/g, '«Поворот» — повернуть')
  .replace(/ЛКМ — поставить/g, 'двигайте пальцем, «Ставить» — подтвердить')
  .replace(/ПКМ/g, 'долгое нажатие')
  .replace(/Кликните/g, 'Коснитесь').replace(/кликните/g, 'коснитесь')
  .replace(/Кликайте/g, 'Касайтесь').replace(/кликайте/g, 'касайтесь');

export class HUD {
  constructor(input) {
    this.input = input;
    this.tab = 'squad';
    this.dirty = true;
    this.lastRender = 0;
    this.craftQty = 1;
    this.modalKind = null;
    this.mobile = DEVICE.mobile;
    this.trade = { give: 'stone', want: 'gold', ga: 50, wa: 10 };
    this.processQty = 10;
    this.smeltQty = 10;
    this.smeltFuel = 'auto';
    this.buildQty = 1;
    this.bandageReadyAt = 0;     // локальный таймер общего кулдауна бинтов (сервер — авторитет)
    this.uPick = new Set();
    this.sqPick = new Set();     // отмеченные карточки в «Отряде» (Shift+клик) — действия применяются к ним
    this.sqFocus = null;         // карточка, чья информация открыта (клик)
    this.uFilter = { slot: 'hand', kind: 'any', mat: 'any' };
    this.buildRes();
    this.bindTop();
    this.bindPanel();
    this.bindInspect();
    this.bindDrag();
    // координаты (центр камеры / курсор) — сверху по центру
    const cb = document.createElement('div');
    cb.id = 'coordBar'; cb.title = 'Координаты: под курсором (и центр камеры)';
    document.body.appendChild(cb);
    this.coordEl = cb;
    // табличка «до конца вайпа»
    const ws = document.createElement('div');
    ws.id = 'wipeSign'; ws.className = 'hidden';
    document.body.appendChild(ws);
    this.wipeEl = ws;
    // плашка «монумент / защита базы» под таймером вайпа
    const ms = document.createElement('div');
    ms.id = 'monSign'; ms.className = 'hidden';
    ms.addEventListener('click', () => { const M = G.monument; if (M && G.scene && G.scene.rig) G.scene.rig.jump(M.x, M.z); });
    document.body.appendChild(ms);
    this.monEl = ms;
  }
  updateMonSign() {
    const el = this.monEl; if (!el) return;
    const M = G.monument, me = G.me, F = G.final, deadAct = !!(F && F.phase === 'active');
    const parts = [];
    if (M) {
      const pct = Math.round((M.bonus || 0) * 100), fin = (M.bonus || 0) > MONUMENT.gather + 1e-6;
      const mine = M.holder && M.holder === G.uid;
      const hp = M.holder ? G.players.get(M.holder) : null;
      let st = mine ? `<b class="ok">ваш: +${pct}% добычи</b>` : hp ? `у ${esc(hp.name)} (+${pct}%)` : `ничей · +${pct}% добычи`;
      if (M.contested) st += ' · <b class="bad">оспаривается</b>';
      else if (M.cap && M.cap.uid !== M.holder) st += ` · захват ${Math.round(M.cap.p / M.need * 100)}%`;
      parts.push(`<span class="wl">Монумент${deadAct ? ' ×' + MONUMENT.deadlyMul : fin ? ' ×' + MONUMENT.finalMul : ''}</span> ${st}`);
    }
    if (me && me.baseId) {
      const b = G.buildings.get(me.baseId), ms = b ? this.shieldMs(b) : 0;
      if (ms > 0) parts.push(`<span class="wl" title="База, постройки в её радиусе и юниты (ближе ${SHIELD.unitRange} блоков к базе) под защитой от атак игроков. Отсчёт идёт только пока вы в игре — когда вы не в сети, защита работает и время не тратится">Защита базы и юнитов</span> <b class="ok">${hms(ms)}</b>`);
    }
    const html = parts.join(' <span class="sep">|</span> ');
    if (html !== this._monHTML) {
      this._monHTML = html; el.innerHTML = html; el.classList.toggle('hidden', !html);
      el.title = M ? `Монумент (X ${Math.round(M.x)}, Z ${Math.round(M.z)}): держите юнитов в круге ${M.need} с, чтобы захватить. Владелец получает +${Math.round(MONUMENT.gather * 100)}% к добыче всех юнитов; за ${MONUMENT.finalDays} дня до вайпа — ×${MONUMENT.finalMul}, в смертоносный час — ×${MONUMENT.deadlyMul}. Строить рядом с ним нельзя.` : '';
    }
  }
  updateWipe() {
    const el = this.wipeEl; if (!el) return;
    const dw = $('deadlyWarn'), dwt = $('deadlyWarnT'), db = $('deadlyBanner'), dbt = $('deadlyBannerT');
    if (!G.wipeEnd) {
      el.classList.add('hidden');
      if (dw) dw.classList.add('hidden');
      if (db) db.classList.add('hidden');
      return;
    }
    const now = Date.now() + (G.clockSkew || 0), F = G.final;
    const warnMs = ((F && F.warnSec) || FINAL.warnSec || 60) * 1000;
    const p2 = (n) => String(n).padStart(2, '0');
    const warnLeftMs = G.wipeEnd - now;
    const showWarn = warnLeftMs > 0 && warnLeftMs <= warnMs && (!F || F.phase === 'none');
    if (dw) {
      dw.classList.toggle('hidden', !showWarn);
      if (showWarn && dwt) {
        const ws = Math.max(0, Math.ceil(warnLeftMs / 1000));
        dwt.textContent = p2(Math.floor(ws / 60)) + ':' + p2(ws % 60);
      }
    }
    const end = F && F.end ? F.end : G.wipeEnd + 3600e3;
    const showBanner = G.wipeEnd <= now && now < end && (!F || F.phase === 'active');
    if (db) {
      db.classList.toggle('hidden', !showBanner);
      if (showBanner && dbt) {
        let r = Math.max(0, Math.floor((end - now) / 1000));
        const mm = Math.floor(r / 60); r -= mm * 60;
        dbt.textContent = p2(mm) + ':' + p2(r);
      }
    }
    let s = Math.max(0, Math.floor((G.wipeEnd - now) / 1000));
    const w = Math.floor(s / 604800); s -= w * 604800;
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    let html;
    if (G.wipeEnd <= now) {
      if (F && F.phase === 'done') html = `<span class="wl">Вайп ${F.w || FINAL.wipeN} завершён</span> ${F.winner ? 'Победитель: <b>' + esc(F.winner.name) + '</b>' : 'победителя нет'}`;
      else if (now < end) { let r = Math.max(0, Math.floor((end - now) / 1000)); const mm = Math.floor(r / 60); r -= mm * 60; html = `<span class="wl" style="color:#ff6b5e">СМЕРТОНОСНЫЙ ЧАС</span> <b>${p2(mm)}:${p2(r)}</b> <span class="sub">защиты нет</span>`; }
      else html = `<span class="wl">Смертоносный час</span> подсчёт…`;
    } else html = `<span class="wl">До вайпа</span> ${w ? `<b>${w}</b> нед ` : ''}<b>${d}</b> д <b>${h}</b> ч <span class="sub">${p2(m)}:${p2(s)}</span>`;
    if (html !== this._wipeHTML) {
      this._wipeHTML = html; el.innerHTML = html; el.classList.remove('hidden');
      el.title = 'Вайп: ' + new Date(G.wipeEnd).toLocaleString('ru', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + '. За 1 мин до начала появляется обратный отсчёт смертоносного часа. Затем на 1 час снимаются все защиты, расторгаются все миры и союзы, боссы не появляются, монумент даёт ×3. Победители получают кубки 1–3 места.';
    }
  }
  // ид юнитов для действий: отмеченные карточки (если есть) или всё выделение
  actIds() {
    const ids = selArray();
    if (this.sqPick.size && ids.length > 1) { const p = ids.filter(id => this.sqPick.has(id)); if (p.length) return p; }
    return ids;
  }
  // протяжка мышью по карточкам юнитов (Shift) и по строкам окна «Юниты»; перестановка строк за ручку
  bindDrag() {
    const rowAt = (e, sel) => { const el = document.elementFromPoint(e.clientX, e.clientY); return el && el.closest(sel); };
    $('pbody').addEventListener('pointerdown', (e) => {
      const card = e.target.closest('.ucard[data-id]');
      if (!card || !e.shiftKey) return;
      e.preventDefault();
      this.cardDrag = new Set([Number(card.dataset.id)]);
      this.cardDragMode = 'toggle';
      card.classList.add('pick');
      // кэшируем прямоугольники карточек один раз при старте протяжки — без elementFromPoint на каждом кадре
      this._cardRects = [...$('pbody').querySelectorAll('.ucard[data-id]')].map(el => ({ el, id: Number(el.dataset.id), r: el.getBoundingClientRect() }));
    });
    $('mBody').addEventListener('pointerdown', (e) => {
      if (this.modalKind !== 'units') return;
      const row = e.target.closest('.urow');
      if (!row) return;
      if (e.target.closest('.grip')) { e.preventDefault(); this.reorder = { row, list: row.parentElement }; row.classList.add('dragging'); return; }
      if (e.target.closest('input,button')) return;
      e.preventDefault();
      const id = Number(row.dataset.id);
      if (e.shiftKey && this._lastPick !== undefined) {
        // Shift+клик — диапазон от прошлой отметки
        // только видимые строки (скрытые фильтром/другим разделом не трогаем)
        const rows = [...row.parentElement.querySelectorAll('.urow')].filter(r => r.style.display !== 'none' && r.offsetParent !== null), a = rows.findIndex(r => Number(r.dataset.id) === this._lastPick), b = rows.indexOf(row);
        if (a >= 0) { for (let i = Math.min(a, b); i <= Math.max(a, b); i++) this.setPick(rows[i], true); this._lastPick = id; this.rowDrag = { add: true }; return; }
      }
      const add = !this.uPick.has(id);
      this.rowDrag = { add };
      this._lastPick = id;
      this.setPick(row, add);
    });
    window.addEventListener('pointermove', (e) => {
      if (this.reorder) {
        const over = rowAt(e, '.urow');
        if (over && over !== this.reorder.row && over.parentElement === this.reorder.list) {
          const r = over.getBoundingClientRect();
          this.reorder.list.insertBefore(this.reorder.row, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
        }
        return;
      }
      if (this.rowDrag) { const r = rowAt(e, '.urow'); if (r) this.setPick(r, this.rowDrag.add); return; }
      if (this.cardDrag && this._cardRects) {
        const mx = e.clientX, my = e.clientY;
        for (let i = 0; i < this._cardRects.length; i++) {
          const it = this._cardRects[i], r = it.r;
          if (mx >= r.left && mx <= r.right && my >= r.top && my <= r.bottom) {
            if (!this.cardDrag.has(it.id)) { this.cardDrag.add(it.id); this.cardDragMode = 'add'; it.el.classList.add('pick'); }
            break;
          }
        }
      }
    });
    window.addEventListener('pointerup', async () => {
      if (this.reorder) {
        const ids = [...this.reorder.list.querySelectorAll('.urow')].map(r => Number(r.dataset.id));
        this.reorder.row.classList.remove('dragging'); this.reorder = null;
        if (G.me) G.me.unitOrder = ids;
        emit('units:order', { ids });
        return;
      }
      this.rowDrag = null;
      if (this.cardDrag) {
        const ids = [...this.cardDrag].filter(id => G.units.has(id)); const mode = this.cardDragMode; this.cardDrag = null; this._cardRects = null;
        // Shift+клик — отметить/снять одну карточку; Shift+протяжка — отметить несколько. Инфо не открывается
        if (ids.length === 1 && mode === 'toggle') { if (this.sqPick.has(ids[0])) this.sqPick.delete(ids[0]); else this.sqPick.add(ids[0]); }
        else for (const id of ids) this.sqPick.add(id);
        this._noClick = performance.now(); audio.play('click');
        this.markDirty(); this.render(true);
      }
    });
  }
  setPick(row, on) {
    const id = Number(row.dataset.id);
    if (on) this.uPick.add(id); else this.uPick.delete(id);
    row.classList.toggle('pick', on);
    const n = document.querySelector('.uPickN'); if (n) n.textContent = this.uPick.size;
  }
  // 0.15: трофеи «Победитель N Вайпа» — лежат в инвентаре, на карту не ставятся, переходят в следующий вайп
  winsHTML() {
    const W = (G.me && G.me.wins) || [];
    if (!W.length) return '';
    const by = {};
    for (const w of W) { const k = (w.w || 1) + ':' + (w.place || 1); by[k] = (by[k] || 0) + 1; }
    const PL = { 1: ['Победитель', ICONS.wtrophy, '#ffd36a', '245,200,76'], 2: ['2 место', ICONS.wtrophy2 || ICONS.wtrophy, '#dfe4ea', '200,208,218'], 3: ['3 место', ICONS.wtrophy3 || ICONS.wtrophy, '#e8a466', '208,138,74'] };
    return Object.entries(by).sort((a, b) => a[0].localeCompare(b[0])).map(([k, c]) => { const [n, pl] = k.split(':'); const P = PL[pl] || PL[1]; return `<div class="li" style="padding:5px 8px;border:1px solid rgba(${P[3]},.5);background:rgba(${P[3]},.08)">${P[1]}<div class="grow"><div style="font-size:13px;color:${P[2]}"><b>Кубок: ${P[0]} ${n} Вайпа</b></div><div class="sub">×${c} · особый кубок (на карту не ставится) · сохраняется между вайпами · переходит разрушителю вашего Камня Сердца</div></div></div>`; }).join('');
  }
  // 0.15: выбранные на карте юниты — сверху окна «Юниты», с полями для переименования
  selRenameHTML() {
    const sel = selArray().map(id => G.units.get(id)).filter(u => u && u.owner === G.uid);
    if (!sel.length) return '';
    const rows = sel.slice(0, 60).map(u => {
      const pre = UNIT_CLASS[u.cls] && UNIT_CLASS[u.cls].prefix;
      return `<div class="li" style="margin:0 0 4px"><span>${u.hand ? itemIcon(u.hand, ITEMS) : ICONS.hand}</span><div class="grow row" style="gap:6px">${pre ? `<span class="chip">${esc(pre)}</span>` : ''}<input type="text" maxlength="10" value="${esc(u.name)}" data-rs="${u.id}" style="width:130px"><span class="sub">HP ${Math.ceil(u.hp)}/${u.maxHp}</span></div><button class="btn" data-act="renameSel" data-id="${u.id}">${ICONS.edit}Сохранить</button></div>`;
    }).join('');
    return `<div class="selBlock" style="border:1px solid rgba(242,194,74,.45);border-radius:8px;padding:6px 8px;margin-bottom:8px;background:rgba(242,194,74,.06)">
      <div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap"><b>${ICONS.squad}Выбранные на карте: ${sel.length}</b><span class="sub">— переименуйте прямо здесь</span><button class="btn good" data-act="renameSelAll">${ICONS.save}Сохранить имена выбранных</button><button class="btn" data-act="uPickSel">${ICONS.check}Отметить их в списке</button></div>
      ${rows}${sel.length > 60 ? `<div class="sub">…и ещё ${sel.length - 60}</div>` : ''}</div>`;
  }
  myUnitsOrdered() {
    const mine = [...G.units.values()].filter(u => u.owner === G.uid);
    const ord = new Map(((G.me && G.me.unitOrder) || []).map((id, i) => [id, i]));
    return mine.sort((a, b) => (ord.has(a.id) ? ord.get(a.id) : 1e6 + a.id) - (ord.has(b.id) ? ord.get(b.id) : 1e6 + b.id));
  }
  squadChips(del) {
    const sq = (G.me && G.me.squads) || [];
    if (!sq.length) return '';
    return `<div class="row sqRow" style="gap:4px;flex-wrap:wrap;margin-bottom:6px">${sq.map((s, i) => {
      const n = s.ids.filter(id => G.units.has(id)).length;
      return `<span class="sqChip"><button class="btn sq" data-act="squadSel" data-i="${i}" title="Выбрать отряд (Shift или Ctrl — добавить к выбранным)">${ICONS.squad}${esc(s.name)} <span class="sub">${n}</span></button>${del ? `<button class="btn sqDel" data-act="squadDel" data-i="${i}" title="Удалить отряд">${ICONS.close}</button>` : ''}</span>`;
    }).join('')}</div>`;
  }
  updateCoords() {
    const el = this.coordEl; if (!el || !G.scene) return;
    const inp = this.input, rig = G.scene.rig;
    const mx = inp && inp.mouse ? inp.mouse.x : -1, my = inp && inp.mouse ? inp.mouse.y : -1;
    const camK = rig ? `${mx}|${my}|${rig.x?.toFixed(2) ?? ''}|${rig.target.x.toFixed(2)},${rig.target.z.toFixed(2)},${rig.yaw.toFixed(3)},${rig.pitch.toFixed(3)},${rig.dist.toFixed(2)}|${rig.goal ? Math.round(rig.goal.x) + ',' + Math.round(rig.goal.z) : ''}` : '';
    if (camK && camK === this._coordCamK) return;
    this._coordCamK = camK;
    let s = '';
    const gp = inp && inp.mouse && inp.ground ? inp.ground(inp.mouse.x, inp.mouse.y) : null;
    if (gp) s = `X <b>${Math.round(gp.x)}</b> · Z <b>${Math.round(gp.z)}</b>`;
    if (rig && rig.goal) s += `<span class="sub"> · камера ${Math.round(rig.goal.x)}, ${Math.round(rig.goal.z)}</span>`;
    if (gp) s += `<span class="sub"> · ${seasonName(gp.x, gp.z)}</span>`;   // сезонный биом под курсором (только вид)
    if (s !== this._coordS) { this._coordS = s; el.innerHTML = s; }
  }

  // ------------------------------------------------ ресурсы (верх-лево)
  buildRes() {
    const bar = $('resBar');
    bar.innerHTML = '';
    this.resEls = {};
    for (const k of [...BASE_RES, 'pop']) {
      const d = document.createElement('div');
      d.className = 'res'; d.dataset.res = k;
      d.innerHTML = `<span class="ri">${ICONS[k]}</span><b>0</b>`;
      d.onclick = (e) => { e.stopPropagation(); this.resHelp(k, d); };
      bar.appendChild(d);
      this.resEls[k] = d.querySelector('b');
    }
    // кнопка «Все валюты» — открывает вкладку с рудой, углём и разбивкой по складам
    const all = document.createElement('div');
    all.className = 'res resAll'; all.title = 'Все валюты: руда, уголь, склады';
    all.innerHTML = `<span class="ri">${ICONS.coins}</span><b>Все</b><span class="resMore"></span>`;
    all.onclick = (e) => { e.stopPropagation(); this.setTab('res'); };
    bar.appendChild(all);
    this.resMoreEl = all.querySelector('.resMore');
    if (!this._tipBound) { this._tipBound = true; document.addEventListener('click', () => this.hideTip()); }
  }
  resHelp(k, el) {
    const info = RES_INFO[k];
    const t = $('tooltip');
    t.innerHTML = `<h4>${ICONS[k]}${esc(info.name)}</h4><p><span class="k">Где:</span> ${esc(info.where)}</p><p><span class="k">Как:</span> ${esc(info.how)}</p><p><span class="k">Время:</span> ${esc(info.base)}</p>`;
    const r = el.getBoundingClientRect();
    t.classList.remove('hidden');
    const th = t.offsetHeight, tw = t.offsetWidth;
    t.style.left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left)) + 'px';
    // у нижней панели подсказка открывается над карточкой
    t.style.top = (r.bottom + 8 + th > window.innerHeight ? Math.max(8, r.top - th - 8) : r.bottom + 8) + 'px';
    audio.play('click');
  }
  hideTip() { $('tooltip').classList.add('hidden'); }
  showTipAt(html, x, y) {
    const t = $('tooltip');
    t.innerHTML = html;
    t.style.left = Math.min(window.innerWidth - 330, x + 14) + 'px';
    t.style.top = Math.min(window.innerHeight - 160, y + 14) + 'px';
    t.classList.remove('hidden');
  }
  updateRes() {
    const me = G.me; if (!me) return;
    let extra = 0;
    for (const k of RES_ORDER) if (BASE_RES.indexOf(k) < 0) extra += me.res[k] || 0;
    const ev = extra > 0 ? '+' + fmt(extra) : '';
    if (this.resMoreEl.textContent !== ev) this.resMoreEl.textContent = ev;
    for (const k of BASE_RES) {
      const v = fmt(me.res[k]);
      const el = this.resEls[k];
      if (el.textContent !== v) {
        const up = (me.res[k] || 0) > (this['_last_' + k] || 0);
        el.textContent = v;
        if (up) { el.parentElement.classList.add('flash'); clearTimeout(el._t); el._t = setTimeout(() => el.parentElement.classList.remove('flash'), 400); }
      }
      this['_last_' + k] = me.res[k] || 0;
    }
    this.resEls.pop.textContent = me.pop + '/' + me.popMax;
  }

  // ------------------------------------------------ кнопки справа
  // Иконки нижних вкладок и кнопок справа — отдельным методом: объёмные превью
  // готовятся позже (thumbs-ready), и после готовности подстановка повторяется.
  applyStaticIcons() {
    const set = (id, ico) => { $(id).querySelector('.ico').innerHTML = ICONS[ico]; };
    set('bChat', 'chat'); set('bOnline', 'online'); set('bTrade', 'trade'); set('bAch', 'trophy'); set('bUnits', 'units'); set('bSettings', 'gear');
    const ico = { squad: 'squad', base: 'heart', build: 'build', craft: 'craft', res: 'coins' };
    for (const b of $('ptabs').children) {
      if (!b.dataset.tab) continue;
      b.querySelector('.ico').innerHTML = ICONS[ico[b.dataset.tab]];
    }
    $('mClose').innerHTML = ICONS.close;
  }
  bindTop() {
    this.applyStaticIcons();
    $('bChat').onclick = () => this.toggleChat();
    $('bOnline').onclick = () => this.openModal('online');
    $('bTrade').onclick = () => this.openModal('trade');
    $('bAch').onclick = () => this.openModal('ach');
    $('bUnits').onclick = () => this.openModal('units');
    $('bSettings').onclick = () => this.openModal('settings');
    this.bindChat();
    this.updateNetStat();
    $('mClose').onclick = () => this.closeModal();
    $('modal').onclick = (e) => { if (e.target.id === 'modal') this.closeModal(); };
    for (const b of $('ptabs').children) {
      if (!b.dataset.tab) continue;
      b.onclick = () => this.setTab(b.dataset.tab);
    }
    // «Версия 3/4»: вертикальный док слева — короткие подписи (длинные не влезают в колонку)
    if (function () { try { const s = localStorage.getItem('uiSkin'); return s === 'v3' || s === 'v4'; } catch (e) { return false; } }()) {
      const short = { squad: 'Отряд', base: 'База', build: 'Стройка', craft: 'Крафт', res: 'Валюта' };
      for (const b of $('ptabs').children) {
        if (!b.dataset.tab) continue;
        const n = b.childNodes[b.childNodes.length - 1];
        if (n && n.nodeType === 3 && short[b.dataset.tab]) n.textContent = short[b.dataset.tab];
      }
    }
    // скрытие нижней панели: кнопка-стрелка и клавиша Tab; состояние запоминается
    $('pToggle').onclick = (e) => { e.stopPropagation(); this.togglePanel(); };
    if (localStorage.getItem('panelCollapsed') === '1') $('panel').classList.add('collapsed');
  }
  togglePanel(force) {
    const p = $('panel');
    const c = force !== undefined ? force : !p.classList.contains('collapsed');
    p.classList.toggle('collapsed', c);
    localStorage.setItem('panelCollapsed', c ? '1' : '0');
    $('pToggle').title = c ? 'Показать панель (Tab)' : 'Скрыть панель (Tab)';
    if (!c) { this.dirty = true; this.render(true); }
    audio.play('click');
  }
  setTab(t) {
    if ($('panel').classList.contains('collapsed')) { $('panel').classList.remove('collapsed'); localStorage.setItem('panelCollapsed', '0'); }
    this.tab = t;
    for (const b of $('ptabs').children) b.classList.toggle('on', b.dataset.tab === t);
    this.dirty = true; this.render(true);
    audio.play('click');
  }
  updateOnline() {
    let n = 0; for (const p of G.players.values()) if (p.online) n++;
    $('onlineCount').textContent = n;
    if (this.modalKind === 'online') this.renderModal();
  }

  // ------------------------------------------------ уведомления
  toast(text, kind = 'info') {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = text;
    const box = $('toasts');
    box.appendChild(t);
    while (box.children.length > 5) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, kind === 'bad' ? 6500 : 4200);
  }
  bossWin(d) { this._bossWin = d; this.openModal('bossWin'); this.markDirty(); }
  wipeWin(d) { this._wipeWin = d; this.openModal('wipeWin'); this.markDirty(); }
  achievement(id, gold) {
    const a = ACHIEVEMENTS.find(x => x.id === id);
    if (!a) return;
    const p = $('achPop');
    p.innerHTML = `${achIcon(id)}<div><h4>Достижение получено</h4><p>${esc(a.name)}</p><div class="sub">${esc(a.desc)}${gold ? ` · <b style="color:var(--gold)">+${gold} золота</b>` : ''}</div></div>`;
    p.classList.remove('hidden');
    p.style.animation = 'none'; void p.offsetWidth; p.style.animation = '';
    audio.play('achievement');
    clearTimeout(this._achT);
    this._achT = setTimeout(() => p.classList.add('hidden'), 5000);
    if (this.modalKind === 'ach') this.renderModal();
  }
  setModeHint(text) {
    const h = $('modeHint');
    if (!text) { h.classList.add('hidden'); return; }
    if (DEVICE.touch) text = touchHint(text);
    h.textContent = text; h.classList.remove('hidden');
    // кнопка «Примагничивание» — для стен, ворот, платформ и лестниц
    const m = G.mode, d = m && m.type === 'build' ? BUILDINGS[m.btype] : null;
    if (d && (d.deck || d.ladder || /^(wall_|gate)/.test(m.btype))) {
      const b = document.createElement('button');
      b.id = 'snapBtn'; b.className = 'snapBtn' + (G.snapOff ? '' : ' on');
      b.textContent = 'Примагничивание: ' + (G.snapOff ? 'выкл' : 'вкл') + ' (G)';
      b.title = 'Привязка постройки к соседним стенам и платформам';
      b.addEventListener('click', (e) => { e.stopPropagation(); this.input.toggleSnap(); });
      h.appendChild(document.createElement('br'));
      h.appendChild(b);
      if (d.deck && !d.legless) {
        const t = document.createElement('button');
        t.className = 'snapBtn' + (G.deckHigh ? ' on' : '');
        t.textContent = 'Над стеной: ' + (G.deckHigh ? 'сверху' : 'вровень') + ' (V)';
        t.title = 'Вровень — настил на уровне верха стены; сверху — платформа встаёт на стену вторым ярусом. На платформы ставится всегда сверху';
        t.style.marginLeft = '6px';
        t.addEventListener('click', (e) => { e.stopPropagation(); this.input.toggleHigh(); });
        h.appendChild(t);
      }
    }
  }

  // ------------------------------------------------ нижняя панель
  bindPanel() {
    $('pbody').addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      if (this._noClick && performance.now() - this._noClick < 300) return;
      e.stopPropagation();
      this._mods = { add: e.shiftKey || e.ctrlKey || e.metaKey, shift: e.shiftKey };
      this.action(el.dataset.act, el.dataset, el);
    });
    $('pbody').addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.inp === 'proc') this.processQty = Math.max(1, Math.floor(Number(el.value) || 1));
      if (el.dataset.inp === 'sq') { this.smeltQty = Math.max(1, Math.floor(Number(el.value) || 1)); this.markDirty(); }
      if (el.dataset.inp === 'cq') { this.craftQty = Math.max(1, Math.min(9999, Math.floor(Number(el.value) || 1))); el.value = this.craftQty; this.markDirty(); }
    });
    $('pbody').addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.inp === 'proc') { el.value = el.value.replace(/\D/g, '').slice(0, 7); if (Number(el.value) >= 1) this.processQty = Number(el.value); }
      if (el.dataset.inp === 'cq') { el.value = el.value.replace(/\D/g, '').slice(0, 4); if (Number(el.value) >= 1) { this.craftQty = Number(el.value); clearTimeout(this._cqT); this._cqT = setTimeout(() => this.markDirty(), 400); } }
      if (el.dataset.inp === 'sq') { el.value = el.value.replace(/\D/g, '').slice(0, 6); if (Number(el.value) >= 1) { this.smeltQty = Number(el.value); clearTimeout(this._sqT); this._sqT = setTimeout(() => this.markDirty(), 400); } }
    });
    $('mBody').addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      e.stopPropagation();
      this._mods = { add: e.shiftKey || e.ctrlKey || e.metaKey, shift: e.shiftKey };
      this.action(el.dataset.act, el.dataset, el);
    });
    $('mBody').addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.inp === 'music') { audio.setMusic(Number(el.value) / 100); }
      if (el.dataset.inp === 'sfx') { audio.setSfx(Number(el.value) / 100); audio.play('click'); }
      if (el.dataset.inp === 'ga' || el.dataset.inp === 'wa' || el.dataset.inp === 'dq') {
        const v = el.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 7);
        if (v !== el.value) el.value = v;
        if (el.dataset.inp === 'dq') this.discardQty = v; else this.trade[el.dataset.inp] = v;
      }
    });
    $('mBody').addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.inp === 'quality') { G.scene.setQuality(el.value); this.toast('Качество графики: ' + el.options[el.selectedIndex].text, 'info'); }
      if (el.dataset.inp === 'dof') G.scene.setDof(el.value);
      if (el.dataset.inp === 'skin') {
        try { localStorage.setItem('uiSkin', el.value); } catch (e) { /* нет localStorage */ }
        const l2 = document.getElementById('cssV2'); if (l2) l2.disabled = el.value !== 'v2';
        const l3 = document.getElementById('cssV3'); if (l3) l3.disabled = !(el.value === 'v3' || el.value === 'v4');
        const l4 = document.getElementById('cssV4'); if (l4) l4.disabled = el.value !== 'v4';
        const l5 = document.getElementById('cssV5'); if (l5) l5.disabled = el.value !== 'v5';
        this.toast(el.value === 'classic' ? 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)' : 'Оформление «' + (el.value === 'v5' ? 'Версия 5' : el.value === 'v4' ? 'Версия 4' : el.value === 'v3' ? 'Версия 3' : 'Версия 2') + '»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)', 'info');
      }
      if (el.dataset.inp === 'eqchk') this.updateEquipCount();
      if (el.dataset.inp === 'allyMem') {
        if (!this._allySel) this._allySel = new Set();
        if (el.checked) this._allySel.add(el.dataset.uid);
        else this._allySel.delete(el.dataset.uid);
      }
    });
    $('mBody').addEventListener('input', (e) => {
      if (e.target && e.target.dataset.inp === 'allyName') this._allyDraft = e.target.value;
    });
  }
  markDirty() { this.dirty = true; }
  render(force) {
    const now = performance.now();
    if (this.bandageReadyAt && Date.now() < this.bandageReadyAt) this.dirty = true;   // тикающий таймер на кнопке бинтов
    if (now - (this._inspT || 0) > 220) { this._inspT = now; this.renderInspect(); }
    if (now - (this._coordT || 0) > 120) { this._coordT = now; this.updateCoords(); }
    if (now - (this._wipeT || 0) > 250) { this._wipeT = now; this.updateWipe(); this.updateMonSign(); }
    this.animFurnace(now);
    if (this.modalKind === 'settings' && now - (this._perfT || 0) > 1000) { this._perfT = now; const pe = document.querySelector('.perfNow'); if (pe) pe.textContent = this.perfText(); }
    if (this.cardDrag) return;
    const squadSlow = this.tab === 'squad' && G.sel.size > 24 ? 450 : 200;
    if (!force && (!this.dirty || now - this.lastRender < (this.mobile ? 400 : squadSlow))) return;
    this.dirty = false; this.lastRender = now;
    const body = $('pbody');
    let html = '';
    switch (this.tab) {
      case 'squad': html = this.squadHTML(); break;
      case 'base': html = this.baseHTML(); break;
      case 'build': html = this.buildHTML(); break;
      case 'craft': html = this.craftHTML(); break;
      case 'res': html = this.currencyHTML(); break;
    }
    if (html !== this._lastHTML) {
      if (this._lastTab !== this.tab) { body.innerHTML = html; body.scrollTop = 0; this._lastTab = this.tab; }
      else morphHTML(body, html);
      this._lastHTML = html;
    }
  }

  // ------------------------------------------------ карточка «что это» (клик по объекту / выделение рамкой)
  bindInspect() {
    const el = $('inspect');
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const b = e.target.closest('[data-ia]');
      if (!b) return;
      const a = b.dataset.ia;
      audio.play('click');
      if (a === 'close') { G.inspect = null; G.resSel.clear(); G.lootSel.clear(); G.demSel.clear(); }
      else if (a === 'gather') { const r = G.world.resources[G.inspect && G.inspect.id]; if (r) await this.input.orderGather(r, false); }
      else if (a === 'break') await this.input.orderBreakSel();
      else if (a === 'demolish') await this.input.demolishSel();
      else if (a === 'fillMine') {
        const r = await (b.dataset.rid ? emit('mine:demolish', { id: Number(b.dataset.rid) }) : emit('build:demolish', { id: Number(b.dataset.id) }));
        if (!r || !r.ok) this.toast((r && r.err) || 'Не удалось', 'warn');
        else this.toast(r.instant ? 'Шахта засыпана' : 'Шахту засыпают', 'info');
      }
      else if (a === 'pickup' || a === 'pickupAll') {
        const ids = a === 'pickupAll' ? [...G.lootSel].filter(id => G.loot.has(id)) : (G.lootSel && G.lootSel.size > 1 ? [...G.lootSel] : [G.inspect.id]);
        if (ids.length) {
          const r = await emit('cmd:pickup', { ids, units: selArray() });
          if (!r.ok) this.toast(r.err || 'Не удалось', 'warn');
          else this.toast(ids.length > 1 ? 'Юниты собирают мешочки: ' + ids.length : 'Юниты идут подбирать', 'good');
        }
      }
      else if (a === 'attack') { const u = G.units.get(G.inspect.id); if (u) { G.enemySel.clear(); G.enemySel.set('u:' + u.id, { t: 'u', id: u.id }); await this.input.orderAttack(); } }
      this._inspHTML = null; this.renderInspect(); this.markDirty();
    });
  }
  resIcon(r) { return ICONS[['n_oak', 'n_pine', 'n_birch', 'n_ancient', 'n_rock', 'n_iron', 'n_gold', 'n_bush', 'mine_dig', 'sapling', 'n_emerald', 'n_diamond', 'n_obsidian'][r.k]] || ICONS.info; }
  resName(r) { return r.k === K.MINE ? 'Шахта' : NODE[r.k].name; }
  resYield(r) { return nodeRes(r); }
  // флаг своей выкопанной шахты (по координатам шахты или рядом с ней)
  mineFlagOf(r) {
    const m = r.mineData || (r.mine !== undefined && G.world && G.world.mines ? G.world.mines[r.mine] : null);
    let best = null, bd = 1e9;
    for (const b of G.buildings.values()) {
      if (b.type !== 'mine_flag' || b.owner !== G.uid) continue;
      if (m && b.mx !== undefined && Math.abs(b.mx - m.x) < 0.05 && Math.abs(b.mz - m.z) < 0.05) return b;
      const d = Math.hypot(b.x - r.x, b.z - r.z);
      if (d < bd) { bd = d; best = b; }
    }
    return bd < 14 ? best : null;
  }
  // защита юнитов новой базы (мс): пока у основной базы игрока защита и юнит не дальше SHIELD.unitRange от неё
  unitShieldMs(u) {
    if (!u || u.cls === 'wolf' || u.bk) return 0;
    if (G.final && G.final.phase === 'active') return 0;
    const now = Date.now() + (G.clockSkew || 0);
    for (const o of G.buildings.values()) if (o.type === 'base' && o.owner === u.owner) {
      if (!o.sh) return 0;
      const until = shEnd(o) - SHIELD.base * 1000 + SHIELD.units * 1000;
      return until > now && Math.hypot(u.x - o.x, u.z - o.z) <= SHIELD.unitRange ? until - now : 0;
    }
    return 0;
  }
  // защита от атак (мс): у основной базы — первые 3 часа (на все постройки в её радиусе), у аванпоста — 1 час
  shieldMs(b) {
    const now = Date.now() + (G.clockSkew || 0);
    if (b.sh && shEnd(b) > now) return shEnd(b) - now;
    if (BUILDINGS[b.type] && BUILDINGS[b.type].outpost) return 0;
    for (const o of G.buildings.values()) if (o.type === 'base' && o.owner === b.owner && o !== b && shEnd(o) > now) return Math.hypot(b.x - o.x, b.z - o.z) <= buildRadius(o.level || 1) + 4 ? shEnd(o) - now : 0;
    return 0;
  }
  inspectHTML() {
    const I = G.inspect;
    if (!I) return '';
    const nUnits = selArray().length;
    const head = (ico, title, sub) => `<div class="ihead"><span class="iico">${ico}</span><div class="col"><b>${esc(title)}</b>${sub ? `<span class="sub">${sub}</span>` : ''}</div><button class="x" data-ia="close" title="Закрыть">${ICONS.close}</button></div>`;
    const stat = (k, v) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`;
    const resNames = Object.fromEntries(RES.map(k => [k, RES_INFO[k].name]));
    if (I.kind === 'res') {
      const r = G.world.resources[I.id];
      if (!r || (!G.ents.resAlive(r) && r.k !== K.SAPLING)) return '';
      const k = r.k, node = NODE[k], y = this.resYield(r);
      let sub = '', how = '', extra = '';
      if (k <= K.ANCIENT) { sub = 'Дерево · после рубки не вырастает'; how = 'Топор — быстрее, руками — медленнее'; extra = 'Саженцы можно создать в крафте и посадить'; }
      else if (k === K.ROCK) { sub = 'Источник камня'; how = 'Нужна кирка'; extra = 'Камень для построек и инструментов'; }
      else if (k === K.IRON) { sub = 'Железная руда'; how = 'Нужна кирка'; extra = 'Руду переплавляют в печи. Жилы появляются снова через 15–60 мин'; }
      else if (k === K.GOLD) { sub = 'Золотая руда'; how = 'Нужна каменная кирка или лучше'; extra = 'Деревянной киркой добываются только камень и железо. Руду переплавляют в печи. Жилы появляются снова через 15–60 мин'; }
      else if (k === K.EMERALD) { sub = 'Изумрудная руда'; how = 'Кирка не хуже железной'; extra = 'Руду переплавляют в печи в изумруды. Жилы иногда появляются снова'; }
      else if (k === K.DIAMOND) { sub = 'Алмазы · руды нет, сразу алмаз'; how = 'Только изумрудная, алмазная или высшие кирки'; extra = 'Редкие алмазные жилы; выработанная появится в другом месте через 20–40 мин'; }
      else if (k === K.OBSIDIAN) { sub = 'Обсидиан · только в горах'; how = 'Алмазная (или лучше) кирка'; extra = 'Появляется только в горах. Нужен для обсидиановых стен, ворот, склада и древнего горна; продаётся на складах в золото и на рынке.'; }
      else if (k === K.BUSH) { sub = 'Источник еды'; how = 'Собирают руками'; extra = 'Ягоды не отрастают: собранный куст исчезает. Ягодами лечат юнитов'; }
      else if (k === K.MINE) {
        const nd = pickNeed(r);
        const op = r.owner ? G.players.get(r.owner) : null;
        const ownerNm = r.ownerName || (op && op.name) || '';
        const ownerCl = r.ownerColor || (op && op.color) || '#999999';
        const isDug = !!(r.dug || r.owner || (r.mineData && r.mineData.dug));
        const originTag = isDug ? (ownerNm ? `Кастомная шахта (ур. ${r.mineTier || 1}) · ${ownerNm}` : `Кастомная шахта (ур. ${r.mineTier || 1})`) : 'Природная шахта';
        sub = originTag + ' · ' + resNames[y].toLowerCase();
        how = nd > 1 ? 'Нужна ' + PICK_NEED_NAME[nd] + ' кирка или лучше' : 'Нужна любая кирка';
        extra = (y !== 'stone' && y !== 'diamond' ? 'Руду переплавляют в печи. ' : '') + 'Запас медленно восстанавливается (1 ед. / ' + (MINE_REGEN_ORE[r.ore] || MINE_REGEN) + ' с). Копать начинают с 25% запаса' + (r.amt < 0.25 * (r.max || 1) ? ' — сейчас шахта ещё восстанавливается' : '') + '.' + (isDug && r.owner !== G.uid ? ' Шахта остаётся на карте даже при падении базы — ей можно пользоваться или снести её флаг.' : '');
        var mineOwnerRow = isDug ? stat('Происхождение', (ownerNm ? `<i class="dot" style="background:${esc(ownerCl)}"></i>` + esc(ownerNm) : 'выкопана игроком') + (r.mineTier ? ` (ур. ${r.mineTier})` : '')) : stat('Происхождение', 'Природная (общая)');
      }
      else if (k === K.SAPLING) { sub = 'Саженец'; how = 'Пока растёт — добывать нельзя'; extra = 'Со временем станет деревом'; }
      const pct = r.max ? Math.max(0, Math.min(100, Math.round(r.amt / r.max * 100))) : 0;
      let html = head(this.resIcon(r), this.resName(r), sub);
      if (y && k !== K.SAPLING) html += `<div class="row" style="gap:6px;margin:2px 0 4px"><span class="chip">${ICONS[y]}${Math.max(0, Math.floor(r.amt))} / ${r.max}</span></div><div class="bar gold"><i style="width:${pct}%"></i></div>`;
      html += (typeof mineOwnerRow === 'string' ? mineOwnerRow : '') + stat('Добыча', how) + (node && node.workers ? stat('Одновременно', 'до ' + node.workers + ' юнитов') : '') + `<div class="sub" style="margin-top:4px">${extra}</div>`;
      if (k !== K.SAPLING) html += `<div class="cmds">${nUnits ? `<button class="btn good" data-ia="gather">${ICONS.pickaxe('#c9ced6')}Добывать (${nUnits})</button>` : `<span class="sub">Выберите юнитов и нажмите ПКМ по объекту. Рамкой — выделить сразу несколько.</span>`}</div>`;
      // своя (выкопанная) шахта: засыпать прямо отсюда (сносится её флаг или напрямую)
      if (k === K.MINE) {
        const fl = this.mineFlagOf(r);
        const nat = r.ore ? (MINE_AMOUNT[r.ore] || MINE_AMOUNT.stone) : MINE_AMOUNT.stone;
        const ownDug = (r.owner === G.uid) || (!r.owner && (r.dug || (r.max && r.max < nat)));
        if (fl) html += `<div class="cmds"><button class="btn danger" data-ia="fillMine" data-id="${fl.id}">${ICONS.demolish}${fl.demolish ? 'Засыпается… ' + Math.round(fl.demolish * 100) + '%' : 'Засыпать шахту'}</button></div><div class="sub">Это ваша шахта. Засыпать — снести её вместе с флагом.</div>`;
        else if (ownDug) html += `<div class="cmds"><button class="btn danger" data-ia="fillMine" data-rid="${r.id}">${ICONS.demolish}Засыпать шахту</button></div><div class="sub">Это ваша кастомная шахта. Засыпать — удалить её с карты.</div>`;
      }
      return html;
    }
    if (I.kind === 'multi') {
      const groups = new Map(), sum = {};
      let n = 0;
      for (const id of G.resSel) {
        const r = G.world.resources[id];
        if (!r || !G.ents.resAlive(r)) continue;
        n++;
        const key = r.k;
        const g = groups.get(key) || { r, c: 0 }; g.c++; groups.set(key, g);
        const y = this.resYield(r); if (y) sum[y] = (sum[y] || 0) + Math.max(0, Math.floor(r.amt));
      }
      if (!n) return '';
      let chips = '';
      for (const g of groups.values()) chips += `<span class="chip" title="${esc(this.resName(g.r))}">${this.resIcon(g.r)}${esc(this.resName(g.r))} ×${g.c}</span>`;
      let tot = '';
      for (const k of RES_ORDER) if (sum[k]) tot += `<span class="chip">${ICONS[k]}${fmt(sum[k])}</span>`;
      const max = G.me ? G.me.targetsMax : 3;
      return head(ICONS.multi, 'Выделено: ' + n, 'Одновременно в работе — до ' + max + ', остальные по очереди') +
        `<div class="row wrap" style="gap:5px;margin:4px 0">${chips}</div><div class="stat"><span>Всего ресурсов</span></div><div class="row wrap" style="gap:5px">${tot}</div>
        <div class="cmds">${nUnits ? `<button class="btn good" data-ia="break">${ICONS.pickaxe('#c9ced6')}Ломать выделенное (${nUnits})</button>` : `<span class="sub">Выберите юнитов (рамкой по ним) и нажмите ПКМ по любому выделенному объекту.</span>`}<button class="btn" data-ia="close">${ICONS.close}Сбросить</button></div>`;
    }
    if (I.kind === 'dem') {
      const groups = new Map(); let n = 0;
      for (const id of G.demSel) { const b = G.buildings.get(id); if (!b) continue; n++; groups.set(b.type, (groups.get(b.type) || 0) + 1); }
      if (!n) return '';
      let chips = '';
      for (const [t, c] of groups) chips += `<span class="chip">${ICONS[t] || ICONS.build}${esc(BUILD_NAMES[t] || t)} ×${c}</span>`;
      return head(ICONS.demolish, 'Под снос: ' + n, 'Свои постройки (кроме базы и складов)') + `<div class="row wrap" style="gap:5px;margin:4px 0">${chips}</div>
        <div class="cmds"><button class="btn danger" data-ia="demolish">${ICONS.demolish}Снести все (${n})</button><button class="btn" data-ia="close">${ICONS.close}Отмена</button></div>`;
    }
    if (I.kind === 'unit') {
      const u = G.units.get(I.id);
      if (!u) return '';
      if (u.bk) {
        const B = BOSSES[u.bk] || {};
        const pctB = Math.round(u.hp / u.maxHp * 100);
        return head(ICONS.boss, 'Босс: ' + esc(u.name || B.name || ''), (u.enr ? '<b style="color:#ff6a5a">в ярости!</b> · ' : '') + 'Награда — тому, чей юнит добьёт') +
          `<div class="bar"><i style="width:${pctB}%;background:${u.enr ? '#ff4a3a' : '#d9534f'}"></i></div>` + stat('Здоровье', fmt(Math.ceil(u.hp)) + ' / ' + fmt(u.maxHp) + ' (' + pctB + '%)') +
          (B.desc ? `<div class="sub" style="margin:4px 0">${esc(B.desc)}</div>` : '') +
          (B.reward ? `<div class="row wrap" style="gap:4px;margin:4px 0">${costHTML(B.reward.res || {})}</div>` : '') +
          `<div class="cmds">${nUnits ? `<button class="btn danger" data-ia="attack">${ICONS.attack}Атаковать (${nUnits})</button>` : `<span class="sub">Выберите своих юнитов и нажмите ПКМ по боссу. Баллиста бьёт боссов сильнее всего.</span>`}</div>`;
      }
      const wolf = u.cls === 'wolf';
      const pl = G.players.get(u.owner);
      const pct = Math.round(u.hp / u.maxHp * 100);
      const stName = ['стоит', 'идёт', 'рубит', 'добывает', 'собирает', 'строит', 'сражается', 'стреляет', 'у пушки', 'в повозке', 'копает', 'поднимается', 'рыбачит'][u.st] || '';
      let html = head(wolf ? ICONS.n_wolf : (u.hand ? itemIcon(u.hand, ITEMS) : ICONS.hand), wolf ? 'Волк' : unitDisplayName(u), wolf ? 'Дикий зверь · нападает на юнитов рядом' : `<i class="dot" style="background:${esc(pl ? pl.color : '#999')}"></i>${esc(pl ? pl.name : 'Игрок')}${UNIT_CLASS[u.cls] && u.cls !== 'normal' ? ' · ' + esc(UNIT_CLASS[u.cls].name) : ''}${!wolf ? ' · ' + RANK_NAMES[u.rank || 0] + (u.rank < 3 ? ' (' + (u.xp || 0) + '/' + RANKS[(u.rank || 0) + 1] + ' оп.)' : '') : ''}`);
      html += `<div class="bar"><i style="width:${pct}%"></i></div>` + stat('Здоровье', Math.ceil(u.hp) + ' / ' + u.maxHp);
      if (!wolf) {
        html += stat('Сейчас', stName) + stat('В руках', u.hand ? esc(ITEMS[u.hand].name) : 'кулаки');
        if (u.armor) html += stat('Броня', esc(ITEMS[u.armor].name));
        const ush = this.unitShieldMs(u); if (ush > 0) html += stat('Под защитой', hms(ush) + ' (у своей базы)');
      }
      html += `<div class="cmds">${nUnits ? `<button class="btn danger" data-ia="attack">${ICONS.attack}Атаковать (${nUnits})</button>` : `<span class="sub">Выберите своих юнитов и нажмите ПКМ по цели.</span>`}</div>`;
      return html;
    }
    if (I.kind === 'loot' || I.kind === 'multiLoot') {
      const selIds = I.kind === 'multiLoot' ? [...G.lootSel].filter(id => G.loot.has(id)) : (G.lootSel && G.lootSel.size > 1 && G.lootSel.has(I.id) ? [...G.lootSel].filter(id => G.loot.has(id)) : [I.id]);
      const sum = {}; let bags = 0;
      for (const lid of selIds) {
        const l = G.loot.get(lid); if (!l) continue;
        bags++;
        for (const k of RES_ORDER) if (l.items && l.items[k]) sum[k] = (sum[k] || 0) + l.items[k];
      }
      if (!bags) return '';
      let chips = '';
      for (const k of RES_ORDER) if (sum[k]) chips += `<span class="chip">${ICONS[k]}${sum[k]}</span>`;
      const multi = bags > 1;
      return head(ICONS.n_loot, multi ? 'Мешочки добычи: ' + bags : 'Добыча на земле', multi ? 'Рамкой можно выделять несколько мешочков сразу' : 'Выпала из разрушенной постройки или юнита') + `<div class="row wrap" style="gap:5px;margin:4px 0">${chips}</div>
        <div class="cmds">${nUnits ? `<button class="btn good" data-ia="${multi ? 'pickupAll' : 'pickup'}">${ICONS.drop}${multi ? 'Подобрать всё' : 'Подобрать'} (${nUnits})</button>` : `<span class="sub">Выберите юнитов и нажмите ПКМ по добыче.</span>`}${multi ? `<button class="btn" data-ia="close">${ICONS.close}Сбросить</button>` : ''}</div>`;
    }
    return '';
  }
  renderInspect() {
    const el = $('inspect');
    let html = '';
    try { html = this.inspectHTML(); } catch (e) { html = ''; }
    if (!html && G.inspect) G.inspect = null;
    if (html === this._inspHTML) return;
    this._inspHTML = html;
    el.innerHTML = html;
    el.classList.toggle('hidden', !html);
  }

  // ---- вкладка «Отряд»
  squadHTML() {
    if (!G.me) return '';
    if (G.me.needsBase && G.me.banLeft > 0) return `<div class="empty" style="color:#ff8a7a"><b>Финальная битва:</b> ваш Камень Сердца разрушен. Новую базу можно поставить примерно через <b>${Math.ceil(G.me.banLeft / 60000)} мин</b> (запрет действует и для других аккаунтов с этого устройства).</div>`;
    if (G.me.needsBase) return `<div class="empty">Выберите место для Камня Сердца — кликните по зелёной области на карте. Камера: <span class="kbd">WASD</span> / перетаскивание средней кнопкой, вращение — правая кнопка или <span class="kbd">Q</span>/<span class="kbd">E</span>, колесо — приближение.</div>`;
    if (G.me.needsWh && !G.selBuilding) return `<div class="title">${ICONS.wh_wood}Стартовый склад</div><div class="empty">Камень Сердца установлен. Теперь выберите место для бесплатного стартового склада — не дальше <b>${G.me.whRadius}</b> блоков от базы (круг на земле). <span class="kbd">R</span> — поворот, ЛКМ — поставить. Стартовый склад нельзя снести.</div><div class="cmds"><button class="btn primary" data-act="placeStartWh">${ICONS.wh_wood}Выбрать место для склада</button></div>`;
    if (G.selCarriage && G.carriages.has(G.selCarriage)) return this.carriageHTML(G.carriages.get(G.selCarriage));
    if (G.selBuilding && G.buildings.has(G.selBuilding)) return this.buildingHTML(G.buildings.get(G.selBuilding));
    const ids = selArray();
    const chips = this.squadChips(false);
    if (!ids.length && G.me.respawnIn > 0) return `<div class="title">${ICONS.squad}Возрождение</div><div class="empty">Все юниты погибли, а еды на призыв нет. У Камня Сердца появится новый юнит примерно через <b>${fmtSec(G.me.respawnIn)}</b> (1 юнит каждые 3 минуты, пока у вас нет юнитов).</div>`;
    if (!ids.length) {
      if (chips && !G.enemySel.size) return `<div class="title">${ICONS.squad}Отряды</div>${chips}<div class="sub">Клик по отряду — выбрать его. Создать отряд: окно «Юниты» (кнопка справа сверху) — отметьте юнитов и нажмите «Создать отряд».</div>`;
      if (G.enemySel.size) return `<div class="title">${ICONS.target}Выбрано вражеских целей: ${G.enemySel.size}</div><div class="empty">Выберите своих юнитов и нажмите «Атаковать» или ПКМ по врагу. Добавляйте цели: <span class="kbd">Shift</span>+клик или рамкой.</div><div class="cmds"><button class="btn" data-act="clearEnemy">${ICONS.close}Сбросить цели</button></div>`;
      if (DEVICE.touch) return `<div class="empty"><b>Сенсорное управление:</b> тап — выбрать юнита / объект, долгое нажатие — приказ (идти, добывать, атаковать, строить, сесть в повозку). Справа: «Рамка» — выделение пальцем, «Добавить» — несколько целей, «Приказ» — тапы отдают приказ, «Снос», «База», «Сброс».<br>Камера: один палец — сдвиг, два пальца — щипок (приближение), поворот (вращение 360°), вверх/вниз — наклон. Стрелка справа на вкладках — скрыть панель.</div>`;
      return `<div class="empty"><b>Управление:</b> ЛКМ — выбрать юнита, рамка — выбрать нескольких, ПКМ — идти / добывать / атаковать / строить / сесть в повозку.<br>
        <span class="kbd">Shift</span>+ЛКМ по ресурсам — несколько целей добычи, <span class="kbd">Shift</span>+ЛКМ по врагам — несколько целей атаки. <span class="kbd">Ctrl</span>+<span class="kbd">A</span> — все юниты, <span class="kbd">H</span> — к базе, <span class="kbd">Esc</span> — отмена.<br>
        Камера: <span class="kbd">WASD</span>, средняя кнопка — перетаскивание, правая кнопка (зажать) — вращение 360°, колесо — приближение (можно заглянуть в шахты). <span class="kbd">Tab</span> — скрыть / показать эту панель.</div>`;
    }
    const allUnits = ids.map(id => G.units.get(id));
    // отметки и открытая карточка — только среди выбранных
    for (const id of [...this.sqPick]) if (!G.sel.has(id)) this.sqPick.delete(id);
    if (this.sqFocus !== null && !G.sel.has(this.sqFocus)) this.sqFocus = null;
    if (allUnits.length < 2) { this.sqPick.clear(); this.sqFocus = null; }
    const picked = this.sqPick.size ? allUnits.filter(u => this.sqPick.has(u.id)) : null;
    const units = picked && picked.length ? picked : allUnits;     // к ним применяются кнопки справа
    let cards = '';
    const shown = Math.min(allUnits.length, 120);
    for (const u of allUnits.slice(0, shown)) {
      const ico = u.hand ? itemIcon(u.hand, ITEMS) : ICONS.hand;
      cards += `<div class="ucard${u.cls !== 'normal' ? ' sp' : ''}${this.sqPick.has(u.id) ? ' pick' : ''}${this.sqFocus === u.id ? ' focus' : ''}" data-act="cardClick" data-id="${u.id}" title="${esc(unitDisplayName(u))} · клик — информация, Shift+клик — отметить (действия применятся к отмеченным)">${ico}<span class="nm">${esc(u.name)}</span><div class="hp"><i style="width:${Math.round(u.hp / u.maxHp * 100)}%"></i></div></div>`;
    }
    if (allUnits.length > shown) cards += `<div class="ucard"><span class="nm">+${allUnits.length - shown}</span></div>`;
    const guardAll = units.every(u => u.guard);
    const pinnedAll = units.every(u => u.pinned);
    const hasHand = units.some(u => u.hand), hasArmor = units.some(u => u.armor), hasPack = units.some(u => u.pack), hasFeet = units.some(u => u.feet);
    const bandN = (G.me.inventory && G.me.inventory.bandage) || 0, hurt = units.filter(u => u.hp < u.maxHp).length;
    const bandCd = Math.max(0, Math.ceil(((this.bandageReadyAt || 0) - Date.now()) / 1000));
    // отряды, чьи юниты сейчас выбраны: запомнить строй / построиться
    const selSet = new Set(units.map(u => u.id));
    const formBtns = ((G.me && G.me.squads) || []).map((sq, i) => {
      if (!sq.ids.some(id => selSet.has(id))) return '';
      const hasForm = Array.isArray(sq.form) && sq.form.length;
      return `<div class="row" style="gap:4px;flex-wrap:wrap;margin-top:4px"><span class="chip">${ICONS.formation}${esc(sq.name)}</span>
        <button class="btn" data-act="formSave" data-i="${i}" title="Запомнить, где стоит каждый юнит отряда и куда он смотрит">${ICONS.save}Запомнить строй</button>
        ${hasForm ? `<button class="btn good" data-act="formGo" data-i="${i}" title="Вернуться на сохранённые места (с тем же направлением)">${ICONS.formation}Построиться</button><button class="btn" data-act="formHere" data-i="${i}" title="Построиться в том же строю в другом месте — клик по земле">${ICONS.target}Построиться здесь</button><button class="btn danger" data-act="formDel" data-i="${i}" title="Удалить сохранённое расположение юнитов (сам отряд останется)">${ICONS.trash}Забыть строй</button>` : ''}</div>`;
    }).join('');
    let detail = '';
    const unitInfo = (u) => {
      const dropName = u.dropTo ? (u.dropTo.t === 'w' ? 'склад #' + u.dropTo.id : 'повозка #' + u.dropTo.id) : 'ближайший склад';
      return `<div class="title">${esc(unitDisplayName(u))} <span class="sub">${esc(UNIT_CLASS[u.cls] ? UNIT_CLASS[u.cls].name : '')}</span></div>
        <div class="bar" style="margin-bottom:6px"><i style="width:${Math.round(u.hp / u.maxHp * 100)}%"></i></div>
        <div class="stat"><span>Здоровье</span><b>${Math.ceil(u.hp)} / ${u.maxHp}</b></div>
        <div class="stat"><span>Рюкзак</span><b>${u.bagN} / ${u.bagCap || 10}</b></div>
        <div class="stat"><span>Сдаёт в</span><b>${dropName}</b></div>
        ${u.pinned ? `<div class="stat" title="Закреплён на посту: приказы движения и атаки в другое место игнорируются"><span>Пост</span><b style="color:#7fd6ff">Закреплён</b></div>` : ''}
        ${this.unitShieldMs(u) > 0 ? `<div class="stat" title="Других игроков урон не проходит, пока юнит ближе ${SHIELD.unitRange} блоков к своей базе"><span>Под защитой</span><b style="color:#8fd3ff">${hms(this.unitShieldMs(u))}</b></div>` : ''}
        <div class="row" style="margin-top:4px">
          <span class="slot">${u.hand ? itemIcon(u.hand, ITEMS) + esc(ITEMS[u.hand].name) : ICONS.hand + 'Руки'}</span>
          ${u.armor ? `<span class="slot">${itemIcon(u.armor, ITEMS)}${esc(ITEMS[u.armor].name)}</span>` : ''}
          ${u.pack ? `<span class="slot">${itemIcon(u.pack, ITEMS)}${esc(ITEMS[u.pack].name)}</span>` : ''}
          ${u.feet && ITEMS[u.feet] ? `<span class="slot" title="+${Math.round((ITEMS[u.feet].speed || 0) * 100)}% к скорости">${itemIcon(u.feet, ITEMS)}${esc(ITEMS[u.feet].name)}</span>` : ''}
        </div>`;
    };
    if (allUnits.length >= 2) {
      const fu = this.sqFocus !== null ? G.units.get(this.sqFocus) : null;
      const focusBox = fu ? `<div class="ufocus"><button class="x" data-act="focusClose" title="Закрыть">${ICONS.close}</button>${unitInfo(fu)}
        <div class="cmds" style="margin-top:4px"><button class="btn" data-act="focusCam" data-id="${fu.id}">${ICONS.target}Камера</button><button class="btn" data-act="onlyUnit" data-id="${fu.id}">${ICONS.squad}Только его</button>
        ${fu.hand ? `<button class="btn" data-act="unequipOne" data-id="${fu.id}" data-slot="hand">${ICONS.unequip}Инструмент</button>` : ''}${fu.armor ? `<button class="btn" data-act="unequipOne" data-id="${fu.id}" data-slot="armor">${ICONS.unequip}Броню</button>` : ''}${fu.pack ? `<button class="btn" data-act="unequipOne" data-id="${fu.id}" data-slot="pack">${ICONS.unequip}Рюкзак</button>` : ''}${fu.feet ? `<button class="btn" data-act="unequipOne" data-id="${fu.id}" data-slot="feet">${ICONS.unequip}Обувь</button>` : ''}</div></div>` : '';
      const pickBar = picked && picked.length ? `<div class="row pickBar"><span>Отмечено: <b>${picked.length}</b> — кнопки справа действуют на них</span><button class="btn" data-act="pickKeep">${ICONS.check}Оставить в выделении</button><button class="btn" data-act="pickNone">${ICONS.close}Снять отметки</button></div>` : '';
      detail = `<div class="title">${ICONS.squad}Выбрано юнитов: ${allUnits.length}</div>${chips}${focusBox}${pickBar}<div class="ucards">${cards}</div><div class="sub" style="margin-top:4px">Клик по карточке — информация о юните; <span class="kbd">Shift</span>+клик — отметить (протяжка — нескольких). Кнопки справа действуют на отмеченных, а если отметок нет — на всех выбранных.</div>`;
    }
    if (allUnits.length === 1) {
      const u = allUnits[0];
      const dropName = u.dropTo ? (u.dropTo.t === 'w' ? 'склад #' + u.dropTo.id : 'повозка #' + u.dropTo.id) : 'ближайший склад';
      detail = `<div class="title">${esc(unitDisplayName(u))} <span class="sub">${esc(UNIT_CLASS[u.cls] ? UNIT_CLASS[u.cls].name : '')}</span></div>
        <div class="bar" style="margin-bottom:6px"><i style="width:${Math.round(u.hp / u.maxHp * 100)}%"></i></div>
        <div class="stat"><span>Здоровье</span><b>${Math.ceil(u.hp)} / ${u.maxHp}</b></div>
        <div class="stat"><span>Рюкзак</span><b>${u.bagN} / ${u.bagCap || 10}</b></div>
        <div class="stat"><span>Сдаёт в</span><b>${dropName}</b></div>
        <div class="row" style="margin-top:4px">
          <span class="slot">${u.hand ? itemIcon(u.hand, ITEMS) + esc(ITEMS[u.hand].name) : ICONS.hand + 'Руки'}</span>
          ${u.armor ? `<span class="slot">${itemIcon(u.armor, ITEMS)}${esc(ITEMS[u.armor].name)}</span>` : ''}
          ${u.pack ? `<span class="slot">${itemIcon(u.pack, ITEMS)}${esc(ITEMS[u.pack].name)}</span>` : ''}
          ${u.feet && ITEMS[u.feet] ? `<span class="slot" title="+${Math.round((ITEMS[u.feet].speed || 0) * 100)}% к скорости">${itemIcon(u.feet, ITEMS)}${esc(ITEMS[u.feet].name)}</span>` : ''}
        </div>`;
    }
    const tg = G.enemySel.size;
    // 0.16: выбранные стоят у пушки/катапульты — снять их с орудия (иначе ничего больше не делают)
    let crewN = 0;
    { const ids = new Set(selArray()); for (const b of G.buildings.values()) if (b.owner === G.uid && b.crew && ids.has(b.crew)) crewN++; }
    return `<div class="split"><div class="l">${detail}</div><div class="r"><div class="cmds">
      ${crewN ? `<button class="btn warn" data-act="crewOffSel" title="Юниты у орудий ничего больше не делают и не отвечают на атаки, пока их не снимут">${ICONS.crew}Снять с орудия (${crewN})</button>` : ''}
      <button class="btn" data-act="stop">${ICONS.stop}Стоп</button>
      <button class="btn" data-act="home">${ICONS.home}К базе</button>
      <button class="btn danger" data-act="attack">${ICONS.attack}Атаковать${tg ? ' (' + tg + ')' : ''}</button>
      <button class="btn${guardAll ? ' on' : ''}" data-act="guard">${ICONS.shield}Готов к бою</button>
      <button class="btn${pinnedAll ? ' on' : ''}" data-act="pin" title="Закреплённые юниты остаются на посту: приказы «идти» и «атаковать в другое место» они игнорируют. Снимается кнопкой «Открепить» или «Снять с орудия»">${ICONS.pin}${pinnedAll ? 'Открепить' : 'Закрепить'}</button>
      <button class="btn" data-act="dropMenu">${ICONS.drop}Куда сдавать</button>
      <button class="btn" data-act="bestMenu" title="Раздать выбранным лучшие инструменты, броню или рюкзаки">${ICONS.best}Лучшее снаряжение</button>
      <button class="btn" data-act="giveMenu" title="Выдать выбранным (отмеченным) предмет из инвентаря: топор, кирку, меч, броню, рюкзак…">${ICONS.plus}Выдать предмет</button>
      ${units.some(u => u.hand && ITEMS[u.hand] && ITEMS[u.hand].kind === 'rod') ? `<button class="btn" data-act="fishMode">${ICONS.fish}Рыбачить</button>` : ''}
      ${units.some(u => u.bagN > 0) ? `<button class="btn good" data-act="deliverNow" title="Сразу отнести содержимое рюкзаков на склад и вернуться к работе">${ICONS.deliver}Сдать сейчас (${units.reduce((a, u) => a + (u.bagN || 0), 0)})</button>` : ''}
      ${hasHand ? `<button class="btn" data-act="unequip" data-slot="hand">${ICONS.unequip}Снять инструмент</button>` : ''}
      ${hasArmor ? `<button class="btn" data-act="unequip" data-slot="armor">${ICONS.unequip}Снять броню</button>` : ''}
      ${hasPack ? `<button class="btn" data-act="unequip" data-slot="pack">${ICONS.unequip}Снять рюкзак</button>` : ''}
      ${hasFeet ? `<button class="btn" data-act="unequip" data-slot="feet">${ICONS.unequip}Снять шлёпанцы</button>` : ''}
      <button class="btn${bandN && hurt && !bandCd ? ' good' : ''}" data-act="bandage"${bandCd ? ' disabled' : ''} title="Бинт мгновенно и полностью лечит раненых юнитов (сначала самых раненых). Бинты делаются на верстаке: 1 бинт = 1000 ягод. Общий кулдаун ${BANDAGE_CD} с">${ICONS.bandage}Бинты (${bandN})${bandCd ? ' · ' + bandCd + ' с' : hurt ? ' · ранено ' + hurt : ''}</button>
      <button class="btn" data-act="renameMenu" title="Окно «Юниты»: выбранные будут сверху — их можно переименовать">${ICONS.edit}Переименовать</button>
      </div>${formBtns ? `<div style="margin-top:6px">${formBtns}</div>` : ''}<div class="sub" style="margin-top:6px">Целей одновременно: до ${G.me.targetsMax}. ПКМ по стройке — строить, по складу — сдавать туда, по повозке — сесть.</div></div></div>`;
  }
  carriageHTML(c) {
    const def = CARRIAGES[c.type];
    const mine = c.owner === G.uid;
    const pl = G.players.get(c.owner);
    const nm = (id) => { const u = G.units.get(id); return u ? esc(unitDisplayName(u)) : '—'; };
    if (def.ram) return this.ramHTML(c, def, mine, pl, nm);
    if (def.ballista) return this.ballistaHTML(c, def, mine, pl, nm);
    let cargo = '';
    for (const k of RES_ORDER) if (c.cargo && c.cargo[k]) cargo += `<span class="chip">${ICONS[k]}${c.cargo[k]}</span>`;
    return `<div class="split"><div class="l"><div class="title">${ICONS[c.type]}${esc(def.name)} ${mine ? '' : '<span class="sub">— ' + esc(pl ? pl.name : '') + '</span>'}</div>
      <div class="bar"><i style="width:${Math.round(c.hp / c.maxHp * 100)}%"></i></div>
      <div class="stat"><span>Прочность</span><b>${c.hp} / ${c.maxHp}</b></div>
      ${mine ? `<div class="stat"><span>Возница</span><b>${c.driver ? nm(c.driver) : 'нет — отправьте юнита (ПКМ по повозке)'}</b></div>
      <div class="stat"><span>Пассажиры</span><b>${c.passengers.length} / ${def.seats}</b></div>
      <div class="stat"><span>Груз</span><b>${c.cargoN} / ${def.cargo}</b></div><div class="row">${cargo}</div>` : ''}
      </div><div class="r">${mine ? `<div class="cmds">
        <button class="btn" data-act="cStop">${ICONS.stop}Стоп</button>
        <button class="btn" data-act="cUnload">${ICONS.unload}Разгрузить на склад</button>
        <button class="btn" data-act="cExit">${ICONS.exit}Высадить всех</button>
        <button class="btn" data-act="cBoard">${ICONS.board}Посадить выбранных</button>
        <button class="btn" data-act="cDropAll">${ICONS.drop}Все сдают сюда</button>
      </div><div class="sub" style="margin-top:6px">ПКМ по земле — ехать (нужен возница). Скорость ×${def.speed}. Юниты, назначенные сдавать в повозку, загружают её из рюкзаков.</div>` : `<div class="empty">Чужая повозка. Выберите своих юнитов и атакуйте её.</div>`}</div></div>`;
  }
  ballistaHTML(c, def, mine, pl, nm) {
    const B = def.ballista, crew = (c.driver ? 1 : 0) + c.passengers.length;
    const tu = c.tgt ? (c.tgt.t === 'u' ? G.units.get(c.tgt.id) : G.carriages.get(c.tgt.id)) : null;
    const tn = tu ? (c.tgt.t === 'u' ? (tu.bk ? 'Босс «' + esc(tu.name) + '»' : esc(unitDisplayName(tu))) : esc(CARRIAGES[tu.type].name)) : (c.tgt ? 'цель вне видимости' : 'ближайшие враги (сама)');
    const l = `<div class="title">${ICONS[c.type] || ICONS.cart_hand}${esc(def.name)} ${mine ? '' : '<span class="sub">— ' + esc(pl ? pl.name : '') + '</span>'}</div>
      <div class="bar"><i style="width:${Math.round(c.hp / c.maxHp * 100)}%"></i></div>
      <div class="stat"><span>Прочность</span><b>${c.hp} / ${c.maxHp}</b></div>
      ${mine ? `<div class="stat"><span>Расчёт</span><b>${crew} / ${def.seats}${crew ? '' : ' — нужен хотя бы 1 юнит (ПКМ по баллисте)'}</b></div>
      <div class="stat"><span>Цель</span><b>${tn}</b></div>
      <div class="stat"><span>Выстрел</span><b>${B.powder} пороха · раз в ${crew >= 2 ? B.reload2 : B.reload} с</b></div>
      <div class="stat"><span>Урон</span><b>юнит ${B.dmgUnit} · таран/баллиста ${B.dmgCarriage} · босс ${B.dmgBoss}</b></div>
      <div class="stat"><span>Дальность</span><b>${B.range} блоков</b></div>` : ''}`;
    const r = mine ? `<div class="cmds">
        <button class="btn danger" data-act="blTarget">${ICONS.target}Указать цель</button>
        ${c.tgt ? `<button class="btn" data-act="blClear">${ICONS.close}Снять цель</button>` : ''}
        <button class="btn" data-act="cBoard">${ICONS.board}Посадить выбранных</button>
        <button class="btn" data-act="cStop">${ICONS.stop}Стоп</button>
        <button class="btn" data-act="cExit">${ICONS.exit}Высадить всех</button>
      </div><div class="sub" style="margin-top:6px">Точный выстрел по одной цели: юниты, тараны, баллисты и боссы. Каждый выстрел тратит ${B.powder} пороха со складов. ПКМ по земле — катить (в 1,5 раза медленнее железного тарана). С двумя в расчёте перезаряжается быстрее.</div>`
      : `<div class="empty">Вражеская баллиста. Атакуйте её бойцами или своей баллистой.</div>`;
    return `<div class="split"><div class="l">${l}</div><div class="r">${r}</div></div>`;
  }
  ramHTML(c, def, mine, pl, nm) {
    const crew = (c.driver ? 1 : 0) + c.passengers.length;
    const left = RAM.hits - (c.hits || 0);
    const PH = { approach: 'выходит на цель', aim: 'разворачивается', charge: 'разбег!', bounce: 'отскок после удара', back: 'отходит для разбега' };
    const tgt = c.tid ? G.buildings.get(c.tid) : null;
    const sp = (n) => (ramSpeed(c.type, n) / UNIT_SPEED).toFixed(2);
    let pips = ''; for (let i = 0; i < RAM.hits; i++) pips += `<i style="display:inline-block;width:18px;height:8px;margin-right:3px;border-radius:2px;background:${i < left ? '#f2c24a' : '#555'}"></i>`;
    const l = `<div class="title">${ICONS[c.type] || ICONS.cart_hand}${esc(def.name)} ${mine ? '' : '<span class="sub">— ' + esc(pl ? pl.name : '') + '</span>'}</div>
      <div class="stat"><span>Удары</span><b>${pips} ${left} / ${RAM.hits}</b></div>
      <div class="stat"><span>Урон за удар</span><b>до ${def.ram.dmg}</b></div>
      <div class="stat"><span>Носильщики</span><b>${crew} / ${def.seats}${crew < RAM.minCrew ? ' — нужно ≥ ' + RAM.minCrew : ''}</b></div>
      <div class="stat"><span>Скорость</span><b>×${sp(Math.max(2, crew))}${crew < 8 ? ' (×' + sp(8) + ' при 8)' : ''}</b></div>
      ${c.rs ? `<div class="stat"><span>Атака</span><b>${PH[c.rs] || c.rs}${tgt ? ' · ' + esc(BUILD_NAMES[tgt.type] || tgt.type) : ''}</b></div>` : ''}
      ${c.held ? '<div class="stat"><span>Капкан</span><b style="color:#ff8a7a">таран зажат!</b></div>' : ''}`;
    const r = mine ? `<div class="cmds">
        <button class="btn" data-act="cBoard">${ICONS.board}Поднять выбранными</button>
        <button class="btn" data-act="cStop">${ICONS.stop}Стоп</button>
        <button class="btn" data-act="cExit">${ICONS.exit}Опустить (все отходят)</button>
      </div><div class="sub" style="margin-top:6px">ПКМ по вражеской постройке — таран разгоняется и бьёт, отскакивает, за 5 с снова набирает скорость. После ${RAM.hits} ударов ломается. ПКМ по земле — нести. Чем больше носильщиков, тем быстрее. Носильщики не бьют юнитов, а враги, атакуя таран, убивают носильщиков.</div>`
      : `<div class="empty">Вражеский таран. Выберите своих бойцов и атакуйте его — удары достаются носильщикам.</div>`;
    return `<div class="split"><div class="l">${l}</div><div class="r">${r}</div></div>`;
  }
  buildingHTML(b) {
    const mine = b.owner === G.uid;
    const def = BUILDINGS[b.type] || CARRIAGES[b.type];
    const pl = G.players.get(b.owner);
    const name = b.lad ? BUILD_NAMES.mtn_ladder : BUILD_NAMES[b.type] || b.type;
    const hpPct = Math.round(b.hp / b.maxHp * 100);
    let l = `<div class="title">${ICONS[b.type] || ICONS.heart}${esc(name)}${b.type === 'base' || b.type === 'outpost' ? ' · ур. ' + (b.level || 1) : ''} ${mine ? '' : '<span class="sub">— ' + esc(pl ? pl.name : '') + '</span>'}</div>`;
    if (!b.built) l += `<div class="bar blue"><i style="width:${Math.round((b.progress || 0) * 100)}%"></i></div><div class="stat"><span>Строительство</span><b>${Math.round((b.progress || 0) * 100)}%</b></div>`;
    else l += `<div class="bar"><i style="width:${hpPct}%"></i></div><div class="stat"><span>Прочность</span><b>${b.hp} / ${b.maxHp}</b></div>`;
    if (b.demolish) l += `<div class="stat"><span>Снос</span><b>${Math.round(b.demolish * 100)}%</b></div>`;
    { const ms = this.shieldMs(b); if (ms > 0) { l += `<div class="stat" title="${BUILDINGS[b.type] && BUILDINGS[b.type].outpost ? 'Новый аванпост (доп. база) 1 час после постройки под защитой' : 'Новая база первые 3 часа под защитой: её, постройки в её радиусе и юнитов (ближе ' + SHIELD.unitRange + ' блоков к базе) нельзя атаковать'}"><span>Защита от атак</span><b style="color:#8fd3ff">${hms(ms)}</b></div>`; } }
    let r = '';
    if (def && def.warehouse && b.built) {
      l += `<div class="stat"><span>Заполнено</span><b>${Math.round((b.fill || 0) * 100)}%</b></div><div class="bar gold"><i style="width:${Math.round((b.fill || 0) * 100)}%"></i></div>`;
      if (mine) {
        const st = G.me.warehouses[b.id] || {};
        let chips = '';
        for (const k of RES_ORDER) chips += `<span class="chip">${ICONS[k]}${st[k] || 0}</span>`;
        l += `<div class="row" style="margin-top:6px">${chips}</div><div class="sub">Вместимость: ${def.cap}. Можно снести (кроме последнего склада) и поставить в другом месте: содержимое перенесётся на другие склады, излишки выпадут на землю.</div>`;
        let proc = '';
        for (const k of Object.keys(PROCESS_RATE)) {
          const rt = PROCESS_RATE[k];
          let need = rt * this.processQty, gold = this.processQty;
          if (rt < 1) { need = Math.max(1, Math.floor(gold * rt)); gold = Math.round(need / rt); }
          proc += `<button class="btn" data-act="process" data-res="${k}" title="Переработать в золото${rt < 1 ? ': 1 = ' + Math.round(1 / rt) + ' золота' : ''}">${costHTML({ [k]: need }, G.me.res)}<span style="opacity:.7">→</span>${costHTML({ gold })}</button>`;
        }
        r = `<div class="title">${ICONS.process}Переработка в золото</div><div class="row" style="margin-bottom:6px"><span class="sub">Получить</span>${stepper('proc', this.processQty)}${ICONS.gold}</div><div class="cmds">${proc}</div>
          <div class="cmds" style="margin-top:6px"><button class="btn" data-act="dropHere" data-all="0">${ICONS.drop}Выбранные сдают сюда</button><button class="btn" data-act="dropHere" data-all="1">${ICONS.drop}Все сдают сюда</button><button class="btn danger" data-act="demolish">${ICONS.demolish}Снести склад</button></div>`;
      } else {
        r = `<div class="empty">Чужой склад: видна только заполненность. Разрушить его можно юнитами с топорами или кирками — ресурсы выпадут на землю.</div>`;
      }
    } else if (mine) {
      const cmds = [];
      if (!b.built) cmds.push(`<button class="btn good" data-act="buildSel">${ICONS.build}${isDigMine(b.type) ? 'Копать выбранными' : 'Строить выбранными'}</button>`);
      if (b.type === 'base') cmds.push(`<button class="btn" data-act="tab" data-t="base">${ICONS.heart}Управление базой</button>`);
      if (BUILDINGS[b.type] && BUILDINGS[b.type].gate && b.built) cmds.push(`<button class="btn" data-act="gate">${ICONS.gateIco}${b.open ? 'Закрыть ворота' : 'Открыть ворота'}</button>`);
      if ((b.type === 'cannon' || b.type === 'catapult') && b.built) cmds.push(`<button class="btn" data-act="crew">${ICONS.crew}Назначить расчёт</button>`);
      if ((b.type === 'cannon' || b.type === 'catapult') && b.built && b.crew) { const cu = G.units.get(b.crew); cmds.push(`<button class="btn${cu && cu.pinned ? ' on' : ''}" data-act="pinB" data-id="${b.id}" data-on="${cu && cu.pinned ? '0' : '1'}" title="Закреплённый расчёт остаётся у орудия и игнорирует приказы движения">${ICONS.pin}${cu && cu.pinned ? 'Открепить расчёт' : 'Закрепить расчёт'}</button>`); }
      if ((b.type === 'cannon' || b.type === 'catapult') && b.built && b.crew) cmds.push(`<button class="btn warn" data-act="crewOff">${ICONS.crew}Снять с орудия</button>`);
      if (b.type === 'catapult' && b.built) for (const [k, n] of [['auto', 'Снаряды: авто'], ['fire', 'Только горючие'], ['stone', 'Только камни']]) cmds.push(`<button class="btn${(b.ammo || 'auto') === k ? ' on' : ''}" data-act="catAmmo" data-k="${k}">${k === 'fire' ? ICONS.firestone : k === 'stone' ? ICONS.boulder : ICONS.crew}${n}</button>`);
      if (def && (def.climb || def.climbLadder) && b.built) cmds.push(`<button class="btn" data-act="climb">${ICONS.climb}Поднять выбранных</button>`);
      if (isDigMine(b.type) && b.dig && b.dig.ore) l += `<div class="stat"><span>Жила</span><b>${esc(ORE_RU[b.dig.ore] || b.dig.ore)} (${digMineAmount(b.dig.ore, b.type)} ед.)</b></div>`;
      if (def && def.deck) l += `<div class="sub">Платформа: на неё можно ставить постройки. Подняться — по лестнице (поставьте лестницу к краю).</div>`;
      if (b.type === 'workbench' && b.built) cmds.push(`<button class="btn primary" data-act="tab" data-t="craft">${ICONS.craft}Открыть крафт</button>`);
      if (def && def.outpost && b.built) {
        const lv = b.level || 1, nx = OUTPOST.up[lv];
        l += `<div class="stat"><span>Зона строительства</span><b>${Math.round((G.me.buildR || buildRadius(G.me.level)) / 2)} бл.</b></div><div class="sub">Аванпост: вокруг него можно строить (половина радиуса базы). Всего до ${OUTPOST.max} аванпостов, не ближе ${OUTPOST.minDist} бл. к чужим базам.</div>`;
        if (nx) cmds.push(`<button class="btn good" data-act="outUpg">${ICONS.heart}Улучшить до ур. ${lv + 1} ${costHTML(nx, G.me.res)} (HP ${OUTPOST.hp[lv]})</button>`);
      }
      if (def && def.mineFlag) l += `<div class="sub">Флаг вашей шахты. Если враги его разрушат — шахта исчезнет. «Засыпать шахту» — снести флаг вместе с шахтой.</div>`;
      if (def && def.medic) l += `<div class="sub">Лечит ваших юнитов в радиусе ${def.medic.radius} бл.: +${def.medic.hps} HP/с, если их не били ${def.medic.calm} с. Несколько медпунктов не складываются.</div>`;
      if (b.chain) l += `<div class="stat"><span>Консоль</span><b>${b.chain} из ${SLAB_CHAIN} от стены</b></div>`;
      if (b.type !== 'base') cmds.push(`<button class="btn danger" data-act="demolish">${ICONS.demolish}${def && def.mineFlag ? 'Засыпать шахту' : 'Снести'}</button>`);
      if (b.type === 'workbench') l += `<div class="sub">${b.built ? 'На верстаке создаются инструменты, оружие, броня, рюкзаки, порох и саженцы.' : 'Пока верстак не построен, крафт недоступен.'}</div>`;
      if (def && def.furnace && b.built) return this.furnaceHTML(b, def, l, cmds);
      if (b.type === 'base' && b.upg) { l += this.upgHTML(b); cmds.unshift(`<button class="btn good" data-act="upgBuild">${ICONS.build}Строить выбранными</button>`); }
      if (b.type === 'catapult') { const C = BUILDINGS.catapult; const tot = (k) => (G.me.res[k] || 0) + (G.me.inventory[k] || 0); l += `<div class="stat"><span style="display:inline-flex;align-items:center;gap:6px"><span class="ri" style="display:inline-flex;width:18px;height:18px">${ICONS.firestone}</span>Горючие камни</span><b>${tot('firestone')}</b></div><div class="stat"><span style="display:inline-flex;align-items:center;gap:6px"><span class="ri" style="display:inline-flex;width:18px;height:18px">${ICONS.boulder}</span>Каменные снаряды</span><b>${tot('boulder')}</b></div><div class="stat"><span>Расчёт</span><b>${b.crew ? (G.units.get(b.crew) ? esc(unitDisplayName(G.units.get(b.crew))) : 'есть') : 'нет'}</b></div><div class="stat"><span>Дальность</span><b>${CATAPULT.minRange}–${C.range} бл.</b></div><div class="stat"><span>Перезарядка</span><b>${C.reload} с</b></div>${b.burn ? '<div class="sub" style="color:#ff9a5a">Горит!</div>' : ''}<div class="sub">${b.idle ? '<b style="color:#ffb35c">Не стреляет — нет расчёта.</b> ' : ''}Нужен 1 юнит-расчёт. Бьёт навесом по врагам, таранам и постройкам врагов. Горючий камень (уголь + камень + порох): удар и пожар на ${CATAPULT.fire.burn} с. Каменный снаряд (100 камня): сильный удар без огня. Снаряды — верстак → «Материалы».</div>`; }
      if (b.type === 'cannon') l += `<div class="stat"><span>Порох</span><b>${(G.me.res.gunpowder || 0) + (G.me.inventory.gunpowder || 0)}</b></div><div class="stat"><span>Расчёт</span><b>${b.crew ? (G.units.get(b.crew) ? esc(unitDisplayName(G.units.get(b.crew))) : 'есть') : 'нет'}</b></div><div class="stat"><span>Дальность</span><b>${BUILDINGS.cannon.range || 45} бл.</b></div><div class="sub">${b.idle ? '<b style="color:#ffb35c">Не стреляет — нет расчёта.</b> ' : ''}Стреляет только с расчётом (выберите юнита → «Назначить расчёт» или ПКМ по пушке): по волкам, по врагам (кто нападал на вас) и по чужим юнитам в зоне базы — 1 порох за выстрел. Порох: верстак → «Порох».</div>`;
      if (def && def.foodEvery) l += `<div class="stat"><span>Еда</span><b>+${def.food || 1} каждые ${def.foodEvery} с</b></div><div class="sub">Ферма производит еду при наличии места на складах.</div>`;
      if (BUILDINGS[b.type] && BUILDINGS[b.type].gate) l += `<div class="sub">${b.open ? 'Открыты — проход свободен' : 'Закрыты — блокируют проход'}</div>`;
      r = `<div class="cmds">${cmds.join('')}</div>`;
      if (!b.built) r += `<div class="sub" style="margin-top:6px">Строят юниты со свободными руками. Больше строителей — быстрее.</div>`;
    } else {
      r = peaceWith(b.owner) ? `<div class="empty">С этим игроком заключён мир — атаковать нельзя.</div>` : `<div class="cmds"><button class="btn danger" data-act="attackThis">${ICONS.attack}Атаковать выбранными</button></div>`;
      if (def && def.mineFlag) r += `<div class="sub" style="margin-top:6px">Флаг чужой шахты: разрушьте его — шахта исчезнет.</div>`;
    }
    return `<div class="split"><div class="l">${l}</div><div class="r">${r}</div></div>`;
  }

  // ---- печь: плавка руды и выжиг угля
  // максимум, который можно загрузить сейчас: по сырью и топливу на складах
  // плавный прогресс: между обновлениями с сервера бар двигается сам по скорости печи
  furnaceP(b, F) {
    const sm = b.smelt; if (!sm) return 0;
    const now = performance.now();
    const fb = this._fb || (this._fb = new Map());
    let st = fb.get(b.id);
    const p = sm.p || 0;
    if (!st || st.p !== p || st.left !== sm.left) { st = { p, left: sm.left, t: now, shown: st ? st.shown : p }; fb.set(b.id, st); }
    const rec = SMELT[sm.r];
    const run = sm.busy && !sm.wait && rec;
    let target = run ? Math.min(0.995, p + (now - st.t) / 1000 * (F.speed || 1) / rec.time) : p;
    if (target < st.shown - 0.3) st.shown = target;                                   // новая единица — с нуля
    st.shown += (target - st.shown) * 0.35;
    return Math.max(0, Math.min(1, st.shown));
  }
  animFurnace() {
    if (this.tab !== 'squad' || !G.selBuilding) return;
    const el = document.querySelector('#pbody [data-fbar] > i'); if (!el) return;
    const b = G.buildings.get(G.selBuilding), def = b && BUILDINGS[b.type];
    if (!b || !def || !def.furnace) return;
    el.style.width = (this.furnaceP(b, def.furnace) * 100).toFixed(1) + '%';
  }
  smeltMax(rec, F) {
    const res = G.me.res;
    let n = Infinity;
    for (const k in rec.in) n = Math.min(n, Math.floor((res[k] || 0) / rec.in[k]));
    if (!isFinite(n)) n = 0;
    if (!rec.noFuel) {
      const f = this.smeltFuel;
      const heat = (f !== 'wood' ? (res.coal || 0) * FUEL.coal : 0) + (f !== 'coal' ? (res.wood || 0) * FUEL.wood : 0);
      n = Math.min(n, Math.floor(heat / F.fuel));
    }
    return Math.max(0, n);
  }
  furnaceHTML(b, def, l, cmds) {
    const F = def.furnace, sm = b.smelt;
    const fuelTxt = (n) => `${n} ед. жара (уголь = ${FUEL.coal}, дерево = ${FUEL.wood})`;
    l += F.forge ? `<div class="stat"><span>Скорость</span><b>×${F.speed}</b></div><div class="stat"><span>1 слиток</span><b>${Math.round(180 / F.speed / 60)} мин</b></div><div class="stat"><span>Топливо</span><b>не нужно</b></div>`
      : `<div class="stat"><span>Скорость</span><b>×${F.speed}</b></div><div class="stat"><span>Топливо за плавку</span><b>${F.fuel} жара</b></div>`;
    if (sm) {
      const rec = SMELT[sm.r];
      const why = sm.wait === 'paused' ? 'пауза — на складах не хватило места, чтобы забрать всё' : sm.wait === 'fuel' ? 'нет топлива' : sm.wait === 'full' ? 'склады полны' : sm.wait === 'ore' ? 'нет сырья' : '';
      l += `<div class="title" style="margin-top:6px">${ICONS[rec.out]}${esc(rec.name)} · осталось ${sm.left}</div><div class="bar fbar ${why ? '' : 'gold'}" data-fbar="${b.id}"><i style="width:${(this.furnaceP(b, F) * 100).toFixed(1)}%"></i></div>${why ? `<div class="sub" style="color:#ff9a7a">Ожидание: ${why}</div>` : `<div class="sub">${sm.busy ? 'Плавка…' : 'Подготовка'} · загружено: ${costHTML(Object.fromEntries(Object.entries(rec.in).map(([k, v]) => [k, v * sm.left])))}</div>`}`;
      cmds.unshift(`<button class="btn" data-act="furnaceBack" title="Остановить плавку и вернуть не переплавленное сырьё на склады (сколько помещается)">${ICONS.takeback}Забрать загруженное</button>`);
      if (sm.wait === 'paused') cmds.unshift(`<button class="btn good" data-act="furnaceResume">${ICONS.fire}Продолжить плавку</button>`);
    } else l += F.forge ? `<div class="sub" style="margin-top:6px">Горн свободен. ${esc(def.name)} — древний горн для сплавов: здесь выплавляют ${ICONS.cinubium}Цинубий, ${ICONS.fluorite}Флюрит и ${ICONS.akuragney}Акрагний (только в Горне).</div>`
      : `<div class="sub" style="margin-top:6px">Печь свободна. ${esc(def.name)}: ${F.speed === 1 ? 'медленная и прожорливая' : F.speed < 3 ? 'быстрее и экономнее простой' : 'самая быстрая и экономная'}.</div>`;
    const q = this.smeltQty;
    let rec = '';
    let maxAll = 0;
    for (const [id, r] of Object.entries(SMELT)) {
      if (!!r.forge !== !!F.forge) continue;   // 0.16: Цинубий и Флюрит — только в Горне; руда и уголь — только в печах
      const t = F.forge ? String(Math.round(r.time / F.speed)) : (r.time / F.speed).toFixed(1);
      const max = this.smeltMax(r, F);
      maxAll = Math.max(maxAll, max);
      const busy = sm && sm.r !== id;                 // печь занята другим рецептом — его не перебить
      const n = q === 'max' ? max : Math.min(q, max);
      const locked = busy || n < 1;
      const why = busy ? 'Печь занята другой плавкой' : n < 1 ? (Object.keys(r.in).some(k => (G.me.res[k] || 0) < r.in[k]) ? 'Нет сырья' : 'Нет топлива') : '';
      rec += `<div class="tile${locked ? ' locked' : ''}" data-act="${locked ? 'none' : 'smelt'}" data-r="${id}" data-n="${n}" title="${esc(r.name)}: ${t} с за 1 шт.${r.noFuel ? ' (дерево сгорает само — топливо не нужно)' : ' + ' + fuelTxt(F.fuel)}. Можно загрузить: ${max}">${ICONS[r.out]}<span class="tn">${esc(r.name)} ×${n}</span>${costHTML(Object.fromEntries(Object.entries(r.in).map(([k, v]) => [k, v * Math.max(1, n)])), G.me.res)}<span class="sub">${why || t + ' с/шт. · макс ' + max}</span></div>`;
    }
    const fuels = [['auto', 'Авто'], ['coal', 'Уголь'], ['wood', 'Дерево']].map(([k, n]) => `<button class="${this.smeltFuel === k ? 'on' : ''}" data-act="smeltFuel" data-f="${k}">${k === 'auto' ? n : ICONS[k] + n}</button>`).join('');
    const r = `<div class="row" style="margin-bottom:6px"><span class="title" style="margin:0">${ICONS.fire}Плавка</span><span class="row" style="gap:4px">${stepper('sq', q === 'max' ? Math.max(1, maxAll) : q)}<span class="qty"><button class="${q === 'max' ? 'on' : ''}" data-act="smeltQty" data-q="max" title="Сколько хватит сырья и топлива">Макс</button></span></span><span class="qty">${fuels}</span></div><div class="grid">${rec}</div>
      <div class="sub" style="margin-top:4px">Количество не больше, чем есть сырья и топлива. Сырьё сразу загружается в печь; другую плавку можно начать после окончания или забрав загруженное.</div><div class="cmds" style="margin-top:6px">${cmds.join('')}</div>`;
    return `<div class="split"><div class="l">${l}</div><div class="r">${r}</div></div>`;
  }
  // прогресс улучшения базы
  upgHTML(b) {
    const u = b.upg; if (!u) return '';
    const T = u.t || baseUpgradeTime(u.to), n = u.n || 0;
    const left = Math.max(0, Math.ceil((1 - u.p) * T / Math.max(1, n)));
    const tf = (s) => s >= 60 ? Math.floor(s / 60) + ' мин ' + (s % 60) + ' с' : s + ' с';
    return `<div class="title" style="margin-top:6px">${ICONS.build}Улучшение до ур. ${u.to} · ${Math.floor(u.p * 100)}%</div><div class="bar blue"><i style="width:${Math.round(u.p * 100)}%"></i></div>
      <div class="stat"><span>Строителей</span><b>${n}</b></div><div class="stat"><span>${n ? 'Осталось' : 'Одним строителем'}</span><b>${n ? '≈ ' + tf(left) : tf(Math.ceil((1 - u.p) * T))}</b></div>
      ${n ? '' : '<div class="sub" style="color:#ffcf7a">Стройка стоит: отправьте юнитов со свободными руками (ПКМ по базе или кнопка «Строить выбранными»). Больше строителей — быстрее.</div>'}`;
  }

  // ---- вкладка «База»
  // осколки Камня сердца и монумент: бонусы к добыче/урону
  bonusHTML() {
    const me = G.me; if (!me) return '';
    const n = me.shards || 0, sb = shardBonus(n);
    const M = G.monument;
    let mon = '';
    if (M) {
      const hp = M.holder ? G.players.get(M.holder) : null;
      const capP = M.cap ? G.players.get(M.cap.uid) : null;
      const st = M.holder === G.uid ? '<b style="color:#7dff7d">ваш</b>' : hp ? esc(hp.name) : 'ничей';
      mon = `<div class="stat" title="Монумент в центре карты: держите юнитов в круге ${M.need} с, чтобы захватить. Бонус к добыче всех юнитов владельца; в последние ${MONUMENT.finalDays} дня перед вайпом — ×${MONUMENT.finalMul}."><span>Монумент</span><b>${st} · +${Math.round(M.bonus * 100)}% добычи${M.contested ? ' · <span style="color:#ff8a7a">оспаривается</span>' : M.cap && M.cap.uid !== M.holder ? ' · захват ' + esc(capP ? capP.name : '') + ' ' + Math.round(M.cap.p / M.need * 100) + '%' : ''}</b></div>`;
    }
    return `<div class="stat" title="Осколки выбиваются из вражеских Камней сердца: каждые ${Math.round(SHARD.chunk * 100)}% урона по ним — 1 осколок. Разрушение базы забирает все её осколки. Если вашу базу бьют — вы теряете осколки."><span>Осколки сердца</span><b>${n} / ${SHARD.max} · добыча +${Math.round(sb.gather * 100)}%, урон +${Math.round(sb.dmg * 100)}%</b></div>
      ${mon}<div class="stat"><span>Множитель добычи</span><b>×${(me.gatherMul || 1).toFixed(2)}</b></div>`;
  }
  baseHTML() {
    const me = G.me;
    if (!me) return '';
    if (me.needsBase) return `<div class="empty">У вас нет базы. Выберите место на карте.</div>`;
    const b = G.buildings.get(me.baseId);
    if (!b) return `<div class="empty">База загружается…</div>`;
    const L = b.level;
    const next = L < BASE_MAX_LEVEL ? baseUpgradeCost(L + 1) : null;
    let unlock = '';
    if (next) {
      const u = Object.entries(UNIT_CLASS).find(([k, c]) => c.level === L + 1 && k !== 'normal');
      const nb = Object.entries(BUILDINGS).filter(([k, d]) => d.lvl === L + 1).map(([k, d]) => d.name);
      const nc = Object.entries(CARRIAGES).filter(([k, d]) => d.lvl === L + 1).map(([k, d]) => d.name);
      const all = [...(u ? ['найм: ' + u[1].name] : []), ...nb, ...nc];
      unlock = `<div class="sub">Ур. ${L + 1}: HP ${baseHP(L + 1).toLocaleString('ru')}, население ${basePop(L + 1)}, целей ${baseTargets(L + 1)}${all.length ? '; откроется: ' + esc(all.join(', ')) : ''}</div>`;
    }
    let rec = '';
    for (const [k, c] of Object.entries(UNIT_CLASS)) {
      if (c.summon) continue;
      const locked = L < c.level;
      const perk = c.maxMinis ? ` · +${c.maxMinis} мини-юнита (воскр. ${c.miniCd} с)` : c.idleGoldEvery ? ` · +${c.idleGold} золота / ${c.idleGoldEvery / 60} мин в покое` : '';
      rec += `<div class="tile${locked ? ' locked' : ''}" data-act="${locked ? 'none' : 'recruit'}" data-cls="${k}" title="${esc(c.name)}: HP ${c.hp}, добыча ×${c.gather}${c.dmg ? ', урон +' + Math.round(c.dmg * 100) + '%' : ''}${c.noTools ? ', добывает без инструментов' : ''}${perk}">
        ${locked ? `<span class="lock">${ICONS.heart}${c.level}</span>` : ''}${k === 'normal' ? ICONS.hand : ICONS.squad}<span class="tn">${esc(c.name)}</span>${costHTML(c.cost, me.res)}<span class="sub">${c.time} с</span></div>`;
    }
    let q = '';
    me.queue.forEach((it, i) => {
      const c = UNIT_CLASS[it.cls];
      q += `<div class="row" style="gap:6px" data-q="${i}"><span class="chip">${esc(c.name)}</span><div class="bar blue" style="flex:1"><i style="width:${i === 0 ? Math.round((1 - it.t / it.total) * 100) : 0}%"></i></div><span class="sub">${Math.ceil(it.t)} с</span></div>`;
    });
    return `<div class="split"><div class="l">
      <div class="title">${ICONS.heart}Камень Сердца · уровень ${L}</div>
      <div class="bar"><i style="width:${Math.round(b.hp / b.maxHp * 100)}%"></i></div>
      <div class="stat"><span>Прочность</span><b>${b.hp.toLocaleString('ru')} / ${b.maxHp.toLocaleString('ru')}</b></div>
      <div class="stat"><span>Население</span><b>${me.pop} / ${me.popMax}</b></div>
      <div class="stat"><span>Целей одновременно</span><b>${me.targetsMax}</b></div>
      <div class="stat"><span>Радиус складов</span><b>${whRadius(L)} бл.${L < BASE_MAX_LEVEL ? ' → ' + whRadius(L + 1) : ''}</b></div>
      <div class="stat"><span>Радиус строительства</span><b>${buildRadius(L)} бл.${L < BASE_MAX_LEVEL ? ' → ' + buildRadius(L + 1) : ''}</b></div>
      ${this.bonusHTML()}
      ${b.upg ? this.upgHTML(b) + `<div class="cmds" style="margin:4px 0"><button class="btn good" data-act="upgBuild">${ICONS.build}Строить выбранными${selArray().length ? ' (' + selArray().length + ')' : ''}</button></div>` : next ? `<div class="row" style="margin:6px 0"><button class="btn primary" data-act="upgrade">${ICONS.plus}Улучшить до ${L + 1}</button>${costHTML(next, me.res)}<span class="sub">стройка ${baseUpgradeTime(L + 1) >= 60 ? baseUpgradeTime(L + 1) / 60 + ' мин' : baseUpgradeTime(L + 1) + ' с'}</span></div>${unlock}<div class="sub">Улучшение строят юниты со свободными руками: выбранные или свободные рядом с базой. Больше строителей — быстрее.</div>` : '<div class="sub">Максимальный уровень</div>'}
    </div><div class="r"><div class="title">${ICONS.squad}Найм юнитов</div><div class="grid">${rec}</div>
      ${q ? `<div class="col" style="margin-top:8px">${q}</div>` : ''}</div></div>`;
  }

  // ---- вкладка «Валюты»: всё, что есть у игрока — на складах, в рюкзаках, в повозках
  currencyHTML() {
    const me = G.me;
    if (!me) return '';
    const carry = me.carry || { bags: {}, carts: {} };
    const card = (k) => {
      const wh = me.res[k] || 0, bg = carry.bags[k] || 0, ct = carry.carts[k] || 0, all = wh + bg + ct;
      const info = RES_INFO[k];
      return `<div class="curCard${all ? '' : ' zero'}" data-act="resInfo" data-res="${k}" title="${esc(info.name)} — нажмите, чтобы узнать, где добывать">
        <span class="ri">${ICONS[k]}</span><div class="cc"><span class="cn">${esc(info.name)}</span><b>${all.toLocaleString('ru')}</b>
        <span class="sub">склады ${wh.toLocaleString('ru')}${bg ? ' · рюкзаки ' + bg : ''}${ct ? ' · повозки ' + ct : ''}</span></div></div>`;
    };
    const base = BASE_RES.map(card).join('');
    const other = RES_ORDER.filter(k => BASE_RES.indexOf(k) < 0).map(card).join('');
    // склады
    const whs = [...G.buildings.values()].filter(b => b.owner === G.uid && BUILDINGS[b.type] && BUILDINGS[b.type].warehouse && b.built).sort((a, b) => (b.starter ? 1 : 0) - (a.starter ? 1 : 0) || a.id - b.id);
    let list = '';
    for (const w of whs) {
      const st = me.warehouses[w.id] || {}, cap = BUILDINGS[w.type].cap;
      let used = 0; for (const k of RES_ORDER) used += st[k] || 0;
      const pct = Math.min(100, Math.round(used / cap * 100));
      let chips = '';
      for (const k of RES_ORDER) if (st[k]) chips += `<span class="chip" title="${esc(RES_INFO[k].name)}">${ICONS[k]}${fmt(st[k])}</span>`;
      list += `<div class="whRow" data-wh="${w.id}"><div class="row" style="gap:6px">${ICONS[w.type]}<b style="font-size:13px">${esc(BUILDINGS[w.type].name)}</b>${w.starter ? '<span class="sub">стартовый</span>' : ''}<span class="grow"></span><span class="sub">${used} / ${cap}</span><button class="btn" data-act="whGo" data-id="${w.id}" title="Показать на карте">${ICONS.ping}</button></div>
        <div class="bar gold" style="margin:4px 0"><i style="width:${pct}%"></i></div><div class="row" style="gap:4px">${chips || '<span class="sub">Пусто</span>'}</div></div>`;
    }
    const capPct = me.cap ? Math.min(100, Math.round(me.used / me.cap * 100)) : 0;
    return `<div class="split"><div class="l">
        <div class="title">${ICONS.coins}Базовые валюты</div><div class="curGrid">${base}</div>
        <div class="title" style="margin-top:8px">${ICONS.fire}Руда, топливо, драгоценности и материалы</div><div class="curGrid">${other}</div>
        <div class="sub" style="margin-top:6px">Всего = склады + рюкзаки юнитов + грузы повозок. Тратятся только ресурсы на складах.</div>
      </div><div class="r">
        <div class="title">${ICONS.wh_wood}Склады · ${whs.length}</div>
        <div class="stat"><span>Заполнено всего</span><b>${(me.used || 0).toLocaleString('ru')} / ${(me.cap || 0).toLocaleString('ru')}</b></div>
        <div class="bar gold" style="margin-bottom:6px"><i style="width:${capPct}%"></i></div>
        <div class="col">${list || '<div class="empty">Складов пока нет.</div>'}</div>
      </div></div>`;
  }

  // ---- вкладка «Строительство»
  buildHTML() {
    const me = G.me;
    if (!me) return '';
    const b = me.baseId ? G.buildings.get(me.baseId) : null;
    const L = b ? b.level : 0;
    let tiles = '';
    const binv = me.binv || {};
    const q = this.buildQty;
    for (const k of BUILD_ORDER) {
      const def = BUILDINGS[k] || CARRIAGES[k];
      if (!def || def.removed || def.cat === 'hidden' || def.mineFlag) continue;
      const locked = L < (def.lvl || 1);
      const sel = G.mode && (G.mode.btype === k || (G.mode.type === 'path' && k === 'path'));
      const direct = NO_BINV.has(k);
      let cost;
      if (k === 'path') cost = `<span class="cost"><span class="cost-item">${ICONS.gold}<b>1</b></span><span class="sub">/ ${def.perBlocks} бл.</span></span>`;
      else if (k === 'mtn_ladder') cost = `<span class="cost"><span class="cost-item">${ICONS.wood}<b>${def.cost.wood}</b></span><span class="cost-item">${ICONS.stone}<b>${def.cost.stone}</b></span><span class="sub">/ бл.</span></span>`;
      else if (k === 'bridge') cost = `<span class="cost"><span class="cost-item">${ICONS.wood}<b>${def.cost.wood}</b></span><span class="sub">/ бл.</span></span>`;
      else if (k === 'sapling_plant') cost = `<span class="cost"><span class="cost-item">${ICONS.sapling}<b>${me.inventory.sapling || 0}</b></span></span>`;
      else cost = costHTML(Object.fromEntries(Object.entries(def.cost).map(([r, v]) => [r, v * q])), me.res);
      const tip = `${esc(def.name)}${def.hp ? ' · HP ' + def.hp : ''}${def.cap ? ' · вместимость ' + def.cap : ''}${def.dig ? ' · железо ' + digMineAmount('iron', k) + ', обсидиан ' + digMineAmount('obsidian', k) : ''}${def.ram ? ' · носильщиков ' + RAM.minCrew + '–' + def.seats + ', ' + RAM.hits + ' удара до ' + def.ram.dmg : def.seats ? ' · мест ' + def.seats + ', груз ' + def.cargo : ''}${def.trap ? ' · держит врага ' + def.trap.hold + ' с' : ''}${direct ? ' · ставится сразу' : ' · клик — купить ×' + q + ' в инвентарь'}`;
      tiles += `<div class="tile${locked ? ' locked' : ''}${sel ? ' sel' : ''}" data-act="${locked ? 'none' : direct ? 'place' : 'buy'}" data-type="${k}" title="${tip}">
        ${locked ? `<span class="lock">${ICONS.heart}${def.lvl}</span>` : ''}${binv[k] ? `<span class="cnt">${binv[k]}</span>` : ''}${ICONS[k] || ICONS.build}<span class="tn">${esc(def.name)}</span>${cost}</div>`;
    }
    let inv = this.winsHTML();
    for (const [k, n] of Object.entries(binv)) {
      const def = BUILDINGS[k] || CARRIAGES[k]; if (!n || !def) continue;
      const sel = G.mode && G.mode.btype === k;
      inv += `<div class="li${sel ? ' on' : ''}" style="padding:5px 8px">${ICONS[k] || ICONS.build}<div class="grow"><div style="font-size:13px">${esc(def.name)}</div><div class="sub">×${n}${def.trophy ? ' · трофей, ставится мгновенно' : ''}</div></div><button class="btn good" data-act="place" data-type="${k}">${ICONS.build}Поставить</button><button class="btn icoBtn" data-act="discard" data-item="${k}" data-b="1" title="Выбросить">${ICONS.trash}</button></div>`;
    }
    return `<div class="split"><div class="l"><div class="row" style="margin-bottom:6px"><span class="title" style="margin:0">${ICONS.build}Купить постройки</span><span class="qty">${[1, 5, 10].map(v => `<button class="${q === v ? 'on' : ''}" data-act="bqty" data-q="${v}">×${v}</button>`).join('')}</span></div><div class="grid">${tiles}</div></div>
      <div class="r"><div class="title">${ICONS.pack('#9c6a3c')}Постройки в инвентаре</div><div class="list">${inv || '<div class="empty">Пусто. Купите постройку слева — она попадёт сюда, отсюда её и ставят. Мосты и саженцы ставятся сразу.</div>'}</div>
      <div class="sub" style="margin-top:6px">Радиус строительства: <b>${me.buildR || buildRadius(L)}</b> бл. от Камня Сердца${me.outposts ? ' и <b>' + Math.round((me.buildR || buildRadius(L)) / 2) + '</b> бл. от каждого аванпоста' : ''}. Платформы «прилипают» к стенам и друг к другу, лестницы — к краю платформы. <span class="kbd">Shift</span>+ЛКМ — ставить ещё (пока есть в инвентаре).</div></div></div>`;
  }

  // ---- вкладка «Крафт и снаряжение»
  craftHTML() {
    const me = G.me;
    if (!me) return '';
    const L = me.level || 1;
    const wb = !!me.workbench;
    let tiles = '';
    for (const [id, it] of Object.entries(ITEMS)) {
      const locked = L < it.lvl || !wb;
      tiles += `<div class="tile${locked ? ' locked' : ''}" data-act="${locked ? 'none' : 'craft'}" data-item="${id}" title="${esc(it.name)}${it.mul ? ' · скорость ×' + it.mul : ''}${it.kind === 'pickaxe' ? (it.tier >= 6 ? ' · добывает всё (включая обсидиан)' : it.tier >= 5 ? ' · добывает алмазы, изумруды и золото' : it.tier >= 3 ? ' · добывает изумруды и золото' : it.tier >= 2 ? ' · добывает золото, железо и камень' : ' · только камень и железо') : ''}${it.kind === 'rod' ? ' · улов ' + it.catch[0] + '–' + it.catch[1] + ' ' + ((RES_INFO[it.mat] || {}).name || it.mat) + ' раз в ' + fishTxt(id) : it.dmg ? ' · урон ' + it.dmg : ''}${it.reduce ? ' · защита ' + Math.round(it.reduce * 100) + '%' : ''}${it.cap ? ' · вместимость ' + it.cap : ''}${it.range ? ' · дальность ' + it.range : ''}${it.kind === 'bandage' ? ' · мгновенно и полностью лечит одного юнита (выделите раненых и нажмите «Бинты»)' : ''}${it.speed ? ' · +' + Math.round(it.speed * 100) + '% к скорости юнита' : ''}${it.max ? ' · всего не больше ' + it.max + ' (сейчас ' + (me.slippersMade || 0) + ')' : ''}">
        ${locked ? (L < it.lvl ? `<span class="lock">${ICONS.heart}${it.lvl}</span>` : `<span class="lock" title="Нужен верстак">${ICONS.workbench}</span>`) : ''}${me.inventory[id] ? `<span class="cnt">${me.inventory[id]}</span>` : ''}${itemIcon(id, ITEMS)}<span class="tn">${esc(it.name)}</span>${costHTML(Object.fromEntries(Object.entries(it.cost).map(([k, v]) => [k, v * this.craftQty])), me.res)}</div>`;
    }
    let mats = '';
    for (const [id, cr] of Object.entries(CRAFT_RES)) {
      const locked = L < cr.lvl || !wb;
      mats += `<div class="tile${locked ? ' locked' : ''}" data-act="${locked ? 'none' : 'craftRes'}" data-res="${id}" title="${esc(cr.name)} ×${cr.out} за раз · хранится на складах как валюта">
        ${locked ? (L < cr.lvl ? `<span class="lock">${ICONS.heart}${cr.lvl}</span>` : `<span class="lock" title="Нужен верстак">${ICONS.workbench}</span>`) : ''}${me.res[id] ? `<span class="cnt">${fmt(me.res[id])}</span>` : ''}${ICONS[id]}<span class="tn">${esc(cr.name)} ×${cr.out * this.craftQty}</span>${costHTML(Object.fromEntries(Object.entries(cr.cost).map(([k, v]) => [k, v * this.craftQty])), me.res)}</div>`;
    }
    let inv = '';
    for (const [id, n] of Object.entries(me.inventory)) {
      if (!n || !ITEMS[id]) continue;
      const it = ITEMS[id];
      const wear = it.slot !== 'item';
      inv += `<div class="li" style="padding:5px 8px">${itemIcon(id, ITEMS)}<div class="grow"><div style="font-size:13px">${esc(it.name)}</div><div class="sub">×${n}${it.kind === 'rod' ? ' · улов: ' + it.catch[0] + '–' + it.catch[1] + ' ' + esc((RES_INFO[it.mat] || {}).name || it.mat) + ' / ' + fishTxt(id) : ''}</div></div>${wear ? `<button class="btn good" data-act="equip" data-item="${id}">${ICONS.check}Надеть</button>` : id === 'bandage' ? `<button class="btn good" data-act="bandage" title="Перевязать выбранных раненых юнитов">${ICONS.bandage}Перевязать выбранных</button>` : id === 'sapling' ? `<button class="btn" data-act="place" data-type="sapling_plant">${ICONS.sapling_plant}Посадить</button>` : ''}<button class="btn icoBtn" data-act="discard" data-item="${id}" title="Выбросить">${ICONS.trash}</button></div>`;
    }
    const wbMsg = wb ? '' : `<div class="row" style="margin-bottom:6px;gap:8px"><span class="sub" style="color:#ffcf7a">Крафт и создание снаряжения возможны только на верстаке.</span><button class="btn primary" data-act="buyPlace" data-type="workbench">${ICONS.workbench}Построить верстак</button>${costHTML(BUILDINGS.workbench.cost, me.res)}</div>`;
    return `<div class="split"><div class="l">${wbMsg}<div class="row" style="margin-bottom:6px"><span class="title" style="margin:0">${ICONS.craft}Крафт${wb ? ' · верстак' : ''}</span><span class="row" style="gap:4px">${stepper('cq', this.craftQty)}<span class="qty">${[1, 10, 100].map(q => `<button class="${this.craftQty === q ? 'on' : ''}" data-act="qty" data-q="${q}">×${q}</button>`).join('')}</span></span></div><div class="title" style="margin-top:4px">${ICONS.tritonium}Материалы (на склады)</div><div class="grid">${mats}</div><div class="title" style="margin-top:8px">${ICONS.craft}Снаряжение</div><div class="grid">${tiles}</div></div>
      <div class="r"><div class="title">${ICONS.pack('#9c6a3c')}Инвентарь</div><div class="list">${inv || '<div class="empty">Пусто. Создайте инструменты, оружие, броню или рюкзаки.</div>'}</div></div></div>`;
  }

  // ------------------------------------------------ действия
  async action(act, d, el) {
    const ids = this.actIds();
    const res = (r) => { if (r && !r.ok && r.err) { this.toast(r.err, 'warn'); audio.play('error'); } return r; };
    audio.play('click');
    switch (act) {
      case 'none': return;
      case 'tab': return this.setTab(d.t);
      case 'focusUnit': { const u = G.units.get(Number(d.id)); if (u) { G.sel.clear(); G.sel.add(u.id); G.scene.rig.jump(u.rx, u.rz); this.markDirty(); } return; }
      case 'cardClick': { const id = Number(d.id); this.sqFocus = this.sqFocus === id ? null : id; this.markDirty(); this.render(true); return; }
      case 'focusClose': this.sqFocus = null; this.markDirty(); this.render(true); return;
      case 'focusCam': { const u = G.units.get(Number(d.id)); if (u) G.scene.rig.jump(u.rx, u.rz); return; }
      case 'onlyUnit': { const u = G.units.get(Number(d.id)); if (u) { G.sel.clear(); G.sel.add(u.id); this.sqPick.clear(); this.sqFocus = null; this.markDirty(); } return; }
      case 'unequipOne': res(await emit('cmd:unequip', { units: [Number(d.id)], slot: d.slot })); return;
      case 'pickKeep': { const keep = [...this.sqPick].filter(id => G.units.has(id)); if (keep.length) { G.sel.clear(); for (const id of keep) G.sel.add(id); } this.sqPick.clear(); this.markDirty(); return; }
      case 'pickNone': this.sqPick.clear(); this.markDirty(); this.render(true); return;
      case 'giveMenu': { if (!ids.length) return this.toast('Выберите юнитов', 'warn'); this._giveIds = ids.slice(); return this.openModal('give'); }
      case 'giveDo': {
        const us = (this._giveIds || []).filter(id => G.units.has(id));
        if (!us.length) return this.toast('Нет выбранных юнитов', 'warn');
        const r = res(await emit('cmd:equip', { units: us, item: d.item }));
        if (r.ok) { audio.play('place'); this.toast('Выдано: ' + ITEMS[d.item].name + ' × ' + (r.count || 0), 'good'); this.renderModal(); }
        return;
      }
      case 'uFilt': { this.uFilter[d.f] = d.v; if (d.f === 'slot') { this.uFilter.kind = 'any'; this.uFilter.mat = 'any'; } this.renderModal(); return; }
      case 'uPickShown': for (const row of $('mBody').querySelectorAll('.urow')) if (row.style.display !== 'none') this.setPick(row, true); return;
      case 'uOnlyShown': for (const row of $('mBody').querySelectorAll('.urow')) this.setPick(row, row.style.display !== 'none'); return;
      case 'clearEnemy': G.enemySel.clear(); this.markDirty(); return;
      case 'stop': res(await emit('cmd:stop', { units: ids })); return;
      case 'home': res(await emit('cmd:home', { units: ids })); return;
      case 'attack': {
        if (G.enemySel.size) { res(await emit('cmd:attack', { units: ids, targets: [...G.enemySel.values()] })); return; }
        this.input.setMode({ type: 'attack' }); return;
      }
      case 'attackThis': { const b = G.buildings.get(G.selBuilding); if (!b) return; if (!ids.length) return this.toast('Сначала выберите своих юнитов', 'warn'); res(await emit('cmd:attack', { units: ids, targets: [{ t: 'b', id: b.id }] })); return; }
      case 'gatherMode': {
        if (G.resSel.size) { res(await emit('cmd:gather', { units: ids, targets: [...G.resSel] })); return; }
        this.input.setMode({ type: 'gather' }); return;
      }
      case 'guard': { const on = !ids.every(id => G.units.get(id).guard); res(await emit('cmd:guard', { units: ids, on })); if (on) this.toast('Режим «Готов к бою»: юниты защищают позицию и базу даже офлайн', 'info'); return; }
      case 'pin': { const on = !ids.every(id => G.units.get(id).pinned); res(await emit('cmd:pin', { units: ids, on })); if (on) this.toast('Юниты закреплены на постах — приказы движения и атаки в другое место игнорируются', 'info'); this.markDirty(); return; }
      case 'pinB': { const r = res(await emit('cmd:pin', { id: Number(d.id), on: d.on !== '0' })); if (r.ok) this.markDirty(); return; }
      case 'unequip': res(await emit('cmd:unequip', { units: ids, slot: d.slot })); return;
      case 'dropMenu': return this.openModal('drop');
      case 'dropNearest': res(await emit('cmd:drop', d.all === '1' ? { all: true, target: null } : { units: ids, target: null })); this.closeModal(); this.toast('Юниты сдают ресурсы на ближайший склад', 'info'); return;
      case 'dropPick': this.closeModal(); this.input.setMode({ type: 'drop', all: d.all === '1' }); return;
      case 'dropHere': { const b = G.buildings.get(G.selBuilding); if (!b) return; res(await emit('cmd:drop', d.all === '1' ? { all: true, target: { t: 'w', id: b.id } } : { units: ids, target: { t: 'w', id: b.id } })); this.toast('Назначен склад для сдачи', 'good'); return; }
      case 'process': { const r = res(await emit('wh:process', { res: d.res, gold: this.processQty })); if (r && r.ok && r.gold) this.toast('Получено золота: ' + r.gold, 'good'); return; }
      case 'resInfo': { const el2 = el || document.querySelector(`[data-act="resInfo"][data-res="${d.res}"]`); if (el2) this.resHelp(d.res, el2); return; }
      case 'whGo': { const w = G.buildings.get(Number(d.id)); if (w) { G.scene.rig.jump(w.x, w.z); G.selBuilding = w.id; G.selCarriage = null; this.setTab('squad'); } return; }
      case 'heal': { const r = res(await emit('cmd:heal', { units: ids })); if (r.ok) { audio.play('achievement'); this.toast('Вылечено юнитов: ' + r.healed + ', съедено ягод: ' + r.spent, 'good'); } return; }
      case 'placeStartWh': this.input.startPlacement('wh_wood', { starter: true }); return;
      case 'smelt': { const n = Math.max(1, Number(d.n) || 1); const r = res(await emit('furnace', { id: G.selBuilding, recipe: d.r, qty: n, fuel: this.smeltFuel })); if (r.ok) { audio.play('place'); this.toast('Загружено в печь: ' + SMELT[d.r].name + ' ×' + (r.qty || n), 'good'); } return; }
      case 'furnaceBack': case 'furnaceStop': { const r = res(await emit('furnace', { id: G.selBuilding, takeBack: true })); if (r.ok) { if (r.warn) this.toast(r.warn, 'warn'); else this.toast('Плавка остановлена, сырьё возвращено на склады' + (r.back ? ' (' + r.back + ')' : ''), 'info'); } return; }
      case 'furnaceResume': { res(await emit('furnace', { id: G.selBuilding, resume: true })); return; }
      case 'smeltQty': this.smeltQty = d.q === 'max' ? 'max' : Number(d.q); this.markDirty(); this.render(true); return;
      case 'deliverNow': { const r = res(await emit('cmd:deliver', { units: ids })); if (r.ok) this.toast('Юниты несут ресурсы на склад: ' + r.count, 'good'); return; }
      case 'upgBuild': { if (!ids.length) return this.toast('Выберите юнитов со свободными руками', 'warn'); res(await emit('cmd:build', { id: G.me.baseId, units: ids })); return; }
      case 'craftRes': { const r = res(await emit('craft', { res: d.res, qty: this.craftQty })); if (r.ok) { audio.play('place'); this.toast('Создано: ' + CRAFT_RES[d.res].name + ' ×' + r.n, 'good'); } return; }
      case 'smeltFuel': this.smeltFuel = d.f; this.markDirty(); this.render(true); return;
      case 'buildSel': { if (!ids.length) return this.toast('Выберите юнитов для строительства', 'warn'); res(await emit('cmd:build', { id: G.selBuilding, units: ids })); return; }
      case 'gate': res(await emit('build:gate', { id: G.selBuilding })); return;
      case 'crew': { const r = res(await emit('cmd:crew', { id: G.selBuilding, units: ids.slice(0, 1) })); if (r && r.ok) this.toast('Расчёт идёт к орудию', 'good'); return; }
      case 'crewOff': { const r = res(await emit('cmd:crewOff', { bid: G.selBuilding })); if (r && r.ok) this.toast('Расчёт снят с орудия', 'good'); return; }
      case 'crewOffSel': { const r = res(await emit('cmd:crewOff', { units: selArray() })); if (r && r.ok) this.toast('Снято с орудий: ' + r.n, 'good'); this.markDirty(); return; }
      case 'catAmmo': { res(await emit('cmd:catapult', { id: G.selBuilding, ammo: d.k })); return; }
      case 'climb': { if (!ids.length) return this.toast('Выберите юнитов', 'warn'); res(await emit('cmd:climb', { id: G.selBuilding, units: ids })); return; }
      case 'demolish': { const r = res(await emit('build:demolish', { id: G.selBuilding })); if (r.ok) this.toast('Снос начат', 'info'); return; }
      case 'cStop': res(await emit('cmd:carriageStop', { id: G.selCarriage })); return;
      case 'cUnload': { const r = res(await emit('cmd:unload', { id: G.selCarriage })); if (r.ok) this.toast('Разгружено: ' + (r.moved || 0), 'good'); return; }
      case 'cExit': res(await emit('cmd:disembark', { id: G.selCarriage })); return;
      case 'cBoard': { if (!ids.length) return this.toast('Выберите юнитов, затем нажмите «Посадить»', 'warn'); res(await emit('cmd:board', { id: G.selCarriage, units: ids })); return; }
      case 'cDropAll': res(await emit('cmd:drop', { all: true, target: { t: 'c', id: G.selCarriage } })); this.toast('Все юниты сдают ресурсы в эту повозку', 'good'); return;
      case 'upgrade': { const r = res(await emit('base:upgrade', { units: ids })); if (r.ok) audio.play('build'); return; }
      case 'recruit': { const r = res(await emit('recruit', { cls: d.cls })); if (r.ok) audio.play('spawn'); return; }
      case 'place': this.input.startPlacement(d.type); this.markDirty(); return;
      case 'bqty': this.buildQty = Number(d.q); this.markDirty(); this.render(true); return;
      case 'buy': {
        const r = res(await emit('build:buy', { type: d.type, qty: this.buildQty }));
        if (r.ok) { audio.play('place'); this.toast('Куплено: ' + BUILD_NAMES[d.type] + ' ×' + this.buildQty + ' — в инвентаре ' + r.n + '. Нажмите «Поставить» справа', 'good'); }
        return;
      }
      case 'buyPlace': {
        if (!((G.me.binv || {})[d.type] > 0)) { const r = res(await emit('build:buy', { type: d.type, qty: 1 })); if (!r.ok) return; }
        this.input.startPlacement(d.type); this.markDirty(); return;
      }
      case 'discard': this.discardItem = d.item; this.discardB = d.b === '1'; this.discardQty = '1'; return this.openModal('discard');
      case 'discardDo': {
        const all = d.all === '1', qty = Number(this.discardQty);
        if (!all && !(qty >= 1)) return this.toast('Количество должно быть больше 0', 'warn');
        const r = res(await emit('inv:discard', { item: this.discardItem, qty, all, b: this.discardB }));
        if (r.ok) { this.toast('Выброшено: ' + r.n, 'info'); this.closeModal(); }
        return;
      }
      case 'bestMenu': return this.openModal('best');
      case 'bestDo': {
        if (!ids.length) return this.toast('Выберите юнитов', 'warn');
        const r = res(await emit('cmd:equipBest', { units: ids, slot: d.slot, kind: d.kind }));
        if (r.ok) { audio.play('place'); this.toast('Снаряжение распределено: надето ' + r.changed + (r.removed ? ', снято ' + r.removed : ''), 'good'); this.closeModal(); }
        return;
      }
      case 'fishMode': this.input.setMode({ type: 'fish' }); return;
      case 'squadSel': {
        const s = (G.me.squads || [])[Number(d.i)]; if (!s) return;
        const alive = s.ids.filter(id => G.units.has(id));
        if (!alive.length) return this.toast('В отряде нет живых юнитов', 'warn');
        // Shift/Ctrl — добавить отряд к уже выбранным (несколько отрядов сразу)
        if (!(this._mods && this._mods.add)) G.sel.clear();
        for (const id of alive) G.sel.add(id); G.selBuilding = null; G.selCarriage = null;
        if (this.modalKind === 'units') this.closeModal();
        this.setTab('squad'); return;
      }
      case 'squadDel': {
        const s = (G.me.squads || [])[Number(d.i)]; if (!s) return;
        const r = res(await emit('squad:delete', { name: s.name, i: Number(d.i) }));
        if (r.squads) G.me.squads = r.squads;
        this.refreshSquadList(); this.markDirty(); return;
      }
      case 'squadSave': {
        const inp = $('sqName'); const name = inp ? inp.value.trim() : '';
        const units = this.uPick.size ? [...this.uPick] : ids;
        if (!name) return this.toast('Введите название отряда', 'warn');
        if (!units.length) return this.toast('Отметьте юнитов в списке', 'warn');
        const r = res(await emit('squad:save', { name, units }));
        if (r.squads) G.me.squads = r.squads;
        if (r.ok) {
          this.toast('Отряд «' + name + '» сохранён (' + units.length + ')', 'good'); if (inp) inp.value = ''; this.refreshSquadList(); this.markDirty();
        }
        return;
      }
      case 'renameAll': {
        const names = [...$('mBody').querySelectorAll('input[data-rn]')].map(i => ({ id: Number(i.dataset.rn), name: i.value }));
        const r = res(await emit('unit:renameMany', { names }));
        if (r.ok) this.toast('Имена сохранены: ' + r.n, 'good');
        return;
      }
      case 'uPickAll': for (const row of $('mBody').querySelectorAll('.urow')) if (row.style.display !== 'none' && row.offsetParent !== null) this.setPick(row, true); return;
      case 'uPickNone': for (const row of $('mBody').querySelectorAll('.urow')) this.setPick(row, false); return;
      case 'uSelWorld': {
        const alive = [...this.uPick].filter(id => G.units.has(id));
        if (!alive.length) return this.toast('Отметьте юнитов в списке', 'warn');
        G.sel.clear(); for (const id of alive) G.sel.add(id); G.selBuilding = null; G.selCarriage = null;
        this.closeModal(); this.setTab('squad'); return;
      }
      case 'tStep': {
        const inp = $('mBody').querySelector(`input[data-inp="${d.f}"]`) || $('pbody').querySelector(`input[data-inp="${d.f}"]`);
        if (!inp) return;
        const step = (this._mods && this._mods.shift ? 10 : 1) * Number(d.d);
        const v = Math.max(1, Math.min(9999999, (parseInt(inp.value, 10) || 0) + step));
        inp.value = String(v);
        if (d.f === 'ga' || d.f === 'wa') this.trade[d.f] = String(v); else if (d.f === 'dq') this.discardQty = String(v); else if (d.f === 'proc') this.processQty = v; else if (d.f === 'sq') { this.smeltQty = v; this.markDirty(); } else if (d.f === 'cq') { this.craftQty = Math.min(9999, v); inp.value = String(this.craftQty); this.markDirty(); }
        return;
      }
      case 'qty': this.craftQty = Number(d.q); this.markDirty(); this.render(true); return;
      case 'craft': { const r = res(await emit('craft', { item: d.item, qty: this.craftQty })); if (r.ok) { audio.play('place'); this.toast('Создано: ' + ITEMS[d.item].name + ' ×' + this.craftQty * (ITEMS[d.item].yield || 1), 'good'); } return; }
      case 'equip': this.equipItem = d.item; return this.openModal('equip');
      case 'equipDo': {
        const chosen = [...$('mBody').querySelectorAll('input[data-inp=eqchk]:checked')].map(x => Number(x.dataset.id));
        if (!chosen.length) return this.toast('Отметьте юнитов', 'warn');
        const r = res(await emit('cmd:equip', { units: chosen, item: this.equipItem }));
        if (r.ok) { this.toast('Надето: ' + (r.count || chosen.length), 'good'); this.closeModal(); }
        return;
      }
      case 'equipWorld': this.closeModal(); this.input.setMode({ type: 'equip', item: this.equipItem, left: G.me.inventory[this.equipItem] || 0 }); return;
      case 'equipSel': {
        if (!ids.length) return this.toast('Нет выбранных юнитов', 'warn');
        const r = res(await emit('cmd:equip', { units: ids, item: this.equipItem }));
        if (r.ok) { this.toast('Надето: ' + (r.count || 0), 'good'); this.closeModal(); }
        return;
      }
      case 'closeModal': this.closeModal(); return;
      case 'renameSel': {
        const inp = $('mBody').querySelector(`input[data-rs="${d.id}"]`); if (!inp) return;
        const r = res(await emit('unit:rename', { id: Number(d.id), name: inp.value }));
        if (r.ok) { this.toast('Имя сохранено', 'good'); const o = $('mBody').querySelector(`input[data-rn="${d.id}"]`); if (o) o.value = inp.value; }
        return;
      }
      case 'renameSelAll': {
        const names = [...$('mBody').querySelectorAll('input[data-rs]')].map(i => ({ id: Number(i.dataset.rs), name: i.value }));
        if (!names.length) return;
        const r = res(await emit('unit:renameMany', { names }));
        if (r.ok) { this.toast('Имена сохранены: ' + r.n, 'good'); for (const n of names) { const o = $('mBody').querySelector(`input[data-rn="${n.id}"]`); if (o) o.value = n.name; } }
        return;
      }
      case 'uPickSel': { for (const id of selArray()) if (G.units.has(id) && G.units.get(id).owner === G.uid) this.uPick.add(id); this.renderModal(); return; }
      case 'renameMenu': { this.openModal('units'); return; }
      // ---- 0.15: бинты, строй отряда, баллиста
      case 'bandage': {
        if (!ids.length) return this.toast('Выберите юнитов', 'warn');
        const cdNow = Math.ceil(((this.bandageReadyAt || 0) - Date.now()) / 1000);
        if (cdNow > 0) return this.toast('Бинты будут готовы через ' + cdNow + ' с', 'warn');
        const r = res(await emit('cmd:bandage', { units: ids }));
        if (r.ok) {
          audio.play('spawn');
          this.bandageReadyAt = Date.now() + (r.cd || BANDAGE_CD) * 1000;
          this.toast('Перевязано юнитов: ' + r.n + ' (бинтов осталось: ' + r.left + ')', 'good');
        } else if (r.cd) this.bandageReadyAt = Date.now() + r.cd * 1000;
        this.markDirty();
        return;
      }
      case 'formSave': {
        const s = (G.me.squads || [])[Number(d.i)]; if (!s) return;
        const r = res(await emit('squad:form', { name: s.name }));
        if (r.squads) G.me.squads = r.squads;
        if (r.ok) this.toast('Строй отряда «' + s.name + '» запомнен (' + r.n + ' юн.): позиции и направление', 'good');
        this.markDirty(); return;
      }
      case 'formDel': {
        const s = (G.me.squads || [])[Number(d.i)]; if (!s) return;
        if (!confirm('Забыть строй отряда «' + s.name + '»? Сохранённые места юнитов удалятся, сам отряд останется.')) return;
        const r = res(await emit('squad:formDel', { name: s.name }));
        if (r.squads) G.me.squads = r.squads;
        if (r.ok) this.toast('Строй отряда «' + s.name + '» удалён — юниты остаются там, где стоят', 'good');
        this.refreshSquadList && this.refreshSquadList(); this.markDirty(); return;
      }
      case 'formGo': {
        const s = (G.me.squads || [])[Number(d.i)]; if (!s) return;
        const r = res(await emit('squad:formGo', { name: s.name }));
        if (r.ok) this.toast('Отряд «' + s.name + '» встаёт в строй', 'good');
        return;
      }
      case 'formHere': {
        const s = (G.me.squads || [])[Number(d.i)]; if (!s) return;
        this.input.setMode({ type: 'formHere', name: s.name }); this.setModeHint('Кликните по земле — отряд «' + s.name + '» построится там в сохранённом строю. Esc — отмена');
        return;
      }
      case 'blTarget': { this.input.setMode({ type: 'ballista', id: G.selCarriage }); this.setModeHint('Кликните по вражескому юниту, тарану или баллисте — баллиста будет стрелять в эту цель. Esc — отмена'); return; }
      case 'blClear': { res(await emit('cmd:ballista', { id: G.selCarriage, clear: true })); this.toast('Баллиста стреляет по ближайшим врагам сама', 'info'); return; }
      case 'rename': {
        const inp = $('mBody').querySelector(`input[data-rn="${d.id}"]`);
        const r = res(await emit('unit:rename', { id: Number(d.id), name: inp.value }));
        if (r.ok) { this.toast('Имя сохранено', 'good'); }
        return;
      }
      case 'unitGo': { const u = G.units.get(Number(d.id)); if (u) { G.sel.clear(); G.sel.add(u.id); G.scene.rig.jump(u.rx, u.rz); this.closeModal(); this.setTab('squad'); } return; }
      case 'outUpg': { const r = res(await emit('outpost:upgrade', { id: G.selBuilding })); if (r && r.ok) { this.toast('Аванпост улучшен', 'good'); audio.play('achievement'); } return; }
      case 'peaceInv': { const r = res(await emit('peace:invite', { uid: d.uid })); if (r && r.ok) this.toast('Предложение мира отправлено', 'good'); return; }
      case 'peaceAcc': res(await emit('peace:accept', { uid: d.uid })); return;
      case 'peaceDec': res(await emit('peace:decline', { uid: d.uid })); return;
      case 'peaceBreak': { if (!confirm('Расторгнуть мирный договор? Война начнётся через ' + fmtSec(PEACE.breakDelay) + '.')) return; res(await emit('peace:break', { uid: d.uid })); return; }
      case 'allyCreate': {
        const inp = $('mBody').querySelector('input[data-inp="allyName"]');
        const name = inp ? inp.value.trim() : (this._allyDraft || '').trim();
        const members = [...$('mBody').querySelectorAll('input[data-inp="allyMem"]:checked')].map(c => c.dataset.uid);
        if (!name) return this.toast('Введите название группы', 'warn');
        const r = res(await emit('ally:create', { name, members }));
        if (r && r.ok) { this._allyDraft = ''; if (this._allySel) this._allySel.clear(); this.toast('Группа союзников создана', 'good'); }
        return;
      }
      case 'allyInvite': {
        const r = res(await emit('ally:invite', { uid: d.uid }));
        if (r && r.ok) this.toast('Приглашение в группу отправлено', 'good');
        return;
      }
      case 'allyAccept': {
        const r = res(await emit('ally:accept', { gid: Number(d.gid) }));
        if (r && r.ok) this.toast('Вы вступили в группу союзников', 'good');
        return;
      }
      case 'allyDecline': { res(await emit('ally:decline', { gid: Number(d.gid) })); return; }
      case 'allyLeave': {
        if (!confirm('Покинуть группу союзников?')) return;
        const r = res(await emit('ally:leave', {}));
        if (r && r.ok) this.toast('Вы вышли из группы', 'info');
        return;
      }
      case 'allyKick': {
        const r = res(await emit('ally:kick', { uid: d.uid }));
        if (r && r.ok) this.toast('Участник исключён из группы', 'info');
        return;
      }
      case 'allyDisband': {
        if (!confirm('Распустить группу союзников?')) return;
        const r = res(await emit('ally:disband', {}));
        if (r && r.ok) this.toast('Группа распущена', 'info');
        return;
      }
      case 'colorSet': { const r = res(await emit('player:color', { color: d.color })); if (r && r.ok) { this.toast('Цвет фракции изменён', 'good'); } return; }
      case 'jump': { const p = G.players.get(d.uid); if (p && p.base) { G.scene.rig.jump(p.base.x, p.base.z); this.closeModal(); } return; }
      case 'tGive': this.trade.give = d.res; for (const b of $('mBody').querySelectorAll('[data-act="tGive"]')) b.classList.toggle('on', b.dataset.res === d.res); return;
      case 'tWant': this.trade.want = d.res; for (const b of $('mBody').querySelectorAll('[data-act="tWant"]')) b.classList.toggle('on', b.dataset.res === d.res); return;
      case 'tCreate': { const t = this.trade; if (t.give === t.want) return this.toast('Выберите разные ресурсы', 'warn'); const sGa = String(t.ga || '').trim(), sWa = String(t.wa || '').trim(); if (!/^\d+$/.test(sGa) || !/^\d+$/.test(sWa)) { audio.play('error'); return this.toast('Можно указывать только целое количество ресурсов', 'warn'); } const ga = parseInt(sGa, 10), wa = parseInt(sWa, 10); if (!(ga >= 1) || !(wa >= 1)) { audio.play('error'); return this.toast('Количество должно быть больше 0', 'warn'); } const r = res(await emit('market:create', { giveRes: t.give, giveAmt: ga, wantRes: t.want, wantAmt: wa })); if (r.ok) { this.toast('Предложение выставлено', 'good'); audio.play('place'); } return; }
      case 'tAccept': { const r = res(await emit('market:accept', { id: Number(d.id) })); if (r.ok) { this.toast('Сделка завершена', 'good'); audio.play('achievement'); } return; }
      case 'tCancel': { const r = res(await emit('market:cancel', { id: Number(d.id) })); if (r.ok) this.toast('Предложение отменено, ресурсы возвращены', 'info'); return; }
      case 'fullscreen': if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); else document.exitFullscreen(); return;
      case 'resetHudPos': resetAllSnapPanels(); this.toast('Позиции карты и чата сброшены', 'info'); return;
      case 'logout': logout(); return;
      case 'backupDl': {
        const name = (G.backup && G.backup.name) || (G.me && G.me.name) || 'account';
        const blob = (G.backup && G.backup.blob) || backupFor(name);
        if (!blob) { this.toast('Копия ещё готовится — попробуйте через пару секунд', 'warn'); return; }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([blob], { type: 'text/plain' }));
        a.download = name + '.rtssave';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        this.toast('Резервная копия сохранена: ' + name + '.rtssave', 'good');
        return;
      }
    }
  }

  // ------------------------------------------------ модальные окна
  perfText() {
    const sc = G.scene, fps = G.perf ? Math.round(G.perf.fps) : 0;
    const net = G.net && G.net.ping !== null ? ` · ${(G.net.transport === 'websocket' ? 'WS' : G.net.transport || '?')} ${G.net.ping} мс` : '';
    return `${fps} FPS · ${(TIERS[sc.tier] || {}).name || ''} · ${Math.round(sc.renderScale * 100)}%${net}`;
  }
  openModal(kind) { this.modalKind = kind; $('mBody').innerHTML = ''; this._offersHTML = ''; $('modal').classList.remove('hidden'); this.renderModal(); audio.play('click'); }
  closeModal() { this.modalKind = null; $('modal').classList.add('hidden'); }
  renderModal() {
    const k = this.modalKind; if (!k) return;
    const T = $('mTitle'), B = $('mBody');
    const me = G.me;
    if (k === 'bossWin') {
      const d = this._bossWin || { lines: [] };
      T.innerHTML = ICONS.boss + 'Победа над боссом!';
      const line = (l) => {
        if (l.r) return `<div class="li" style="padding:6px 10px">${ICONS[l.r] || ''}<div class="grow">${esc((RES_INFO[l.r] || {}).name || l.r)}</div><b style="color:var(--gold)">+${fmt(l.n)}</b></div>`;
        if (l.b) { const def = BUILDINGS[l.b] || CARRIAGES[l.b]; return `<div class="li" style="padding:6px 10px">${ICONS[l.b] || ICONS.build}<div class="grow">${esc(def ? def.name : l.b)} <span class="sub">— в инвентарь построек</span></div><b style="color:var(--gold)">×${l.n}</b></div>`; }
        if (l.i) return `<div class="li" style="padding:6px 10px">${itemIcon(l.i, ITEMS)}<div class="grow">${esc(ITEMS[l.i] ? ITEMS[l.i].name : l.i)} <span class="sub">— в инвентарь</span></div><b style="color:var(--gold)">×${l.n}</b></div>`;
        return '';
      };
      B.innerHTML = `<div style="text-align:center;margin:4px 0 10px"><div style="font-size:20px;font-weight:800;color:#ffd36a">Вы победили босса «${esc(d.name)}»!</div><div class="sub">Награда достаётся игроку, чей юнит нанёс последний удар.</div></div>
        <div class="list">${d.lines.map(line).join('')}</div>
        ${d.dropped ? '<div class="sub" style="margin-top:8px;color:#ffcf7a">Склады переполнены — часть ресурсов лежит мешком у вашего Камня Сердца. Подберите её юнитами.</div>' : ''}
        <div style="margin-top:12px"><button class="btn good wide" data-act="closeModal">${ICONS.check}Забрать</button></div>`;
      return;
    }
    if (k === 'wipeWin') {
      const d = this._wipeWin || {};
      const pl = d.place || 1, ic = pl === 2 ? (ICONS.wtrophy2 || ICONS.wtrophy) : pl === 3 ? (ICONS.wtrophy3 || ICONS.wtrophy) : ICONS.wtrophy;
      T.innerHTML = ic + (pl === 1 ? 'Победа в вайпе!' : pl + ' место в финальной битве!');
      B.innerHTML = `<div style="text-align:center;margin:10px 0"><div style="transform:scale(3);display:inline-block;margin:24px">${ic}</div><div style="font-size:22px;font-weight:800;color:${pl === 1 ? '#ffd36a' : pl === 2 ? '#dfe4ea' : '#e8a466'}">${pl === 1 ? 'Победитель' : pl + ' место'} ${d.w || 1} Вайпа</div>
        <div class="sub" style="margin-top:8px;line-height:1.6">Трофей лежит в инвентаре построек (на карту не ставится) и переходит в следующий вайп.<br>Если ваш Камень Сердца разрушат — трофей перейдёт к разрушителю.</div></div>
        <div style="margin-top:12px"><button class="btn good wide" data-act="closeModal">${ICONS.check}Отлично</button></div>`;
      return;
    }
    if (k === 'online') {
      T.innerHTML = ICONS.online + 'Игроки и союзники';
      const deadly = !!(G.final && G.final.phase === 'active');
      const list = [...G.players.values()].sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
      const pc = (G.me && G.me.peace) || { list: [], inc: [], out: [], used: {}, max: PEACE.maxTimes };
      const grp = G.allyGroup;
      const invs = G.allyInvites || [];
      const allies = pc.list.map(t => G.players.get(t.uid)).filter(Boolean);
      const isMember = (uid) => !!(grp && grp.members && grp.members.includes(uid));
      const peaceCell = (p) => {
        if (p.uid === G.uid) return '';
        if (deadly) return '<span class="sub" style="color:#ff8a7a">война (смертоносный час)</span>';
        const t = pc.list.find(q => q.uid === p.uid), u = esc(p.uid);
        if (t) {
          const invBtn = grp && !isMember(p.uid) ? `<button class="btn" data-act="allyInvite" data-uid="${u}" title="Пригласить в группу (требуется мир со всеми участниками)">+ Группа</button>` : '';
          if (t.ending) return `<span class="peaceTag war">война через ${fmtSec(t.ending)}</span>${invBtn}`;
          return `<span class="peaceTag">мир</span>${invBtn}${t.breakIn > 0 ? `<span class="sub" title="Расторгнуть договор можно не раньше чем через час после заключения">расторжение через ${fmtSec(t.breakIn)}</span>` : `<button class="btn danger" data-act="peaceBreak" data-uid="${u}">Расторгнуть</button>`}`;
        }
        if (pc.inc.some(q => q.uid === p.uid)) return `<button class="btn good" data-act="peaceAcc" data-uid="${u}">Принять мир</button><button class="btn" data-act="peaceDec" data-uid="${u}">Отклонить</button>`;
        if (pc.out.some(q => q.uid === p.uid)) return `<span class="sub">предложение отправлено</span><button class="btn" data-act="peaceDec" data-uid="${u}">Отозвать</button>`;
        const used = pc.used[p.uid] || 0;
        if (used >= pc.max) return `<span class="sub">мир исчерпан (${used}/${pc.max})</span>`;
        return `<button class="btn" data-act="peaceInv" data-uid="${u}" title="Заключено договоров: ${used} из ${pc.max}">Предложить мир</button>`;
      };
      let allyHTML = '';
      if (deadly) {
        allyHTML = `<div class="allyBox" style="border-color:rgba(255,80,80,.55);background:rgba(255,40,40,.1)"><b style="color:#ff7b7b">Смертоносный час</b><div class="sub" style="margin-top:4px">Все мирные договоры и союзные группы расторгнуты — заключать новые до конца часа нельзя.</div></div>`;
      } else if (grp) {
        const isLeader = grp.leader === G.uid;
        const mRows = (grp.members || []).map(uid => {
          const mp = G.players.get(uid);
          const nm = mp ? esc(mp.name) : esc(uid);
          const col = mp ? esc(mp.color) : '#888888';
          return `<div class="li" style="padding:5px 8px"><span class="dot" style="background:${col}"></span><div class="grow"><b>${nm}</b>${uid === grp.leader ? ' <span class="sub">(лидер)</span>' : ''}${uid === G.uid ? ' <span class="sub">(вы)</span>' : ''}</div>${isLeader && uid !== G.uid ? `<button class="btn danger" data-act="allyKick" data-uid="${esc(uid)}">Исключить</button>` : ''}${mp && mp.base ? `<button class="btn" data-act="jump" data-uid="${esc(uid)}">${ICONS.target}</button>` : ''}</div>`;
        }).join('');
        allyHTML = `<div class="allyBox"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><b>${ICONS.allies}Группа союзников: ${esc(grp.name)}</b><div class="row" style="gap:6px"><button class="btn" data-act="allyLeave">Выйти</button>${isLeader ? '<button class="btn danger" data-act="allyDisband">Распустить</button>' : ''}</div></div><div class="list" style="margin-top:6px">${mRows}</div><div class="sub" style="margin-top:6px">Чтобы добавить ещё союзника, нажмите «+ Группа» в списке ниже. Мир должен быть заключён между каждой парой участников.</div></div>`;
      } else {
        const allyChks = allies.length ? `<div class="allyChecks">${allies.map(a => `<label class="allyChk"><input type="checkbox" data-inp="allyMem" data-uid="${esc(a.uid)}"${this._allySel && this._allySel.has(a.uid) ? ' checked' : ''}><span class="dot" style="background:${esc(a.color)}"></span>${esc(a.name)}</label>`).join('')}</div>` : '<div class="sub" style="margin:6px 0">Пока нет активных мирных договоров. Вы можете создать группу сейчас или сначала заключить мир.</div>';
        allyHTML = `<div class="allyBox"><b>${ICONS.allies}Создать группу союзников</b><div class="row" style="gap:6px;margin-top:6px"><input class="fld" type="text" maxlength="20" placeholder="Название группы" value="${esc(this._allyDraft || '')}" data-inp="allyName" style="flex:1"><button class="btn primary" data-act="allyCreate">${ICONS.plus}Создать группу</button></div>${allyChks}<div class="sub">Обязательное условие: каждый участник группы должен иметь активный мир со всеми остальными участниками группы.</div></div>`;
      }
      if (!deadly && invs.length) {
        allyHTML += `<div class="allyBox" style="border-color:rgba(111,211,111,.45);background:rgba(111,211,111,.08)"><b>Приглашения в группы</b><div class="list" style="margin-top:6px">${invs.map(v => `<div class="li" style="padding:5px 8px"><div class="grow"><b>${esc(v.name)}</b> <span class="sub">от ${esc(v.fromName)} · участников: ${v.membersCount || 1}</span></div><button class="btn good" data-act="allyAccept" data-gid="${v.gid}">Вступить</button><button class="btn" data-act="allyDecline" data-gid="${v.gid}">Отклонить</button></div>`).join('')}</div></div>`;
      }
      const meP = G.players.get(G.uid);
      const sw = FACTION_COLORS.map(c => `<button class="swatch${meP && meP.color === c ? ' on' : ''}" style="background:${c}" data-act="colorSet" data-color="${c}" title="${c}"></button>`).join('');
      B.innerHTML = `<div class="row" style="gap:8px;margin-bottom:10px;flex-wrap:wrap"><span class="sub">Ваш цвет фракции</span><div class="swatchRow">${sw}</div></div>
        ${allyHTML}
        <div class="list">${list.map(p => `<div class="li"><span class="dot" style="background:${esc(p.color)}"></span><div class="grow"><b>${esc(p.name)}</b>${p.uid === G.uid ? ' <span class="sub">(вы)</span>' : ''}<div class="sub">${p.base ? 'База ур. ' + p.base.level + ' · (' + Math.round(p.base.x) + ', ' + Math.round(p.base.z) + ')' : 'без базы'}${!p.online && p.seenAt ? ' · был(а) ' + agoText(p.seenAt) : ''}</div></div>${peaceCell(p)}<span class="${p.online ? 'on-dot' : 'off-dot'}"></span><span class="sub">${p.online ? 'онлайн' : 'офлайн'}</span>${p.base ? `<button class="btn" data-act="jump" data-uid="${esc(p.uid)}">${ICONS.target}</button>` : ''}</div>`).join('')}</div>
        <div class="sub" style="margin-top:8px">Мирный договор: юниты, пушки и шипы не трогают друг друга. Расторгнуть можно не раньше чем через ${fmtSec(PEACE.minBreak)} после заключения, война начинается через ${fmtSec(PEACE.breakDelay)} после расторжения. С одним игроком — не больше ${PEACE.maxTimes} договоров. Если союзник не заходит ${PEACE.offlineDays} дня, договор распадается.</div>`;
    } else if (k === 'trade') {
      T.innerHTML = ICONS.trade + 'Рынок';
      const t = this.trade;
      if (!MARKET_SET.has(t.give)) t.give = 'stone';
      if (!MARKET_SET.has(t.want)) t.want = 'gold';
      const pick = (act, cur) => `<div class="resPick">${RES_ORDER.filter(r => MARKET_SET.has(r)).map(r => `<button class="${cur === r ? 'on' : ''}" data-act="${act}" data-res="${r}" title="${RES_INFO[r].name}">${ICONS[r]}</button>`).join('')}</div>`;
      // форма создаётся один раз при открытии: обновления рынка/ресурсов меняют только список предложений,
      // поэтому поле ввода не сбрасывается и не дёргается
      if (!B.querySelector('#tOffers')) B.innerHTML = `<div class="title">Новое предложение</div>
        <div class="row" style="margin-bottom:8px"><span class="sub" style="width:60px">Отдаю</span>${pick('tGive', t.give)}${stepper('ga', t.ga)}</div>
        <div class="row" style="margin-bottom:8px"><span class="sub" style="width:60px">Хочу</span>${pick('tWant', t.want)}${stepper('wa', t.wa)}</div>
        <button class="btn primary" data-act="tCreate">${ICONS.plus}Выставить</button>
        <div class="sub" style="margin:6px 0 14px">Количество — от 1. Ресурсы резервируются со складов. Сделка проверяется на сервере атомарно, включая место на складах обеих сторон.</div>
        <div id="tOffers"></div>`;
      this.renderOffers();
    } else if (k === 'discard') {
      const b = this.discardB, it = b ? (BUILDINGS[this.discardItem] || CARRIAGES[this.discardItem]) : ITEMS[this.discardItem];
      const have = ((b ? me.binv : me.inventory) || {})[this.discardItem] || 0;
      if (!it || !have) { this.closeModal(); return; }
      T.innerHTML = ICONS.trash + 'Разобрать / выбросить: ' + esc(it.name);
      B.innerHTML = `<div class="sub" style="margin-bottom:8px">В инвентаре: <b>${have}</b>. ${it.cost ? 'На склады вернётся <b>50%</b> ресурсов от стоимости (что не влезет — упадёт мешочком у базы).' : 'Предмет исчезнет.'}</div>
        <div class="row" style="gap:8px"><span class="sub">Сколько</span>${stepper('dq', this.discardQty || '1')}<button class="btn danger" data-act="discardDo">${ICONS.trash}Выбросить</button><button class="btn danger" data-act="discardDo" data-all="1">Выбросить всё (${have})</button></div>`;
    } else if (k === 'best') {
      T.innerHTML = ICONS.best + 'Лучшее снаряжение';
      const n = selArray().length;
      const cnt = (slot, kind) => { let c = 0; for (const [id, q] of Object.entries(me.inventory)) { const it = ITEMS[id]; if (it && it.slot === slot && (slot !== 'hand' || it.kind === kind)) c += q; } return c; };
      B.innerHTML = `<div class="sub" style="margin-bottom:10px">Выбрано юнитов: <b>${n}</b>. Каждому достаётся лучший предмет по приоритету (из инвентаря и с самих выбранных): у кого уже лучший — не трогаем, худшие заменяются, лишние снимаются в инвентарь. Пример: 10 юнитов, 3 огромных и 8 средних рюкзаков → 3 огромных + 7 средних, 1 средний вернётся в инвентарь.</div>
        <div class="list">${BEST_KINDS.map(([slot, kind, name]) => `<div class="li"><div class="grow"><b>${name}</b><div class="sub">в инвентаре: ${cnt(slot, kind)}</div></div><button class="btn good" data-act="bestDo" data-slot="${slot}" data-kind="${kind}"${n ? '' : ' disabled'}>${ICONS.best}Раздать лучшее</button></div>`).join('')}</div>`;
    } else if (k === 'offersX') {
      B.innerHTML = `<div class="list">${G.market.map(o => {
          const mine = o.seller === G.uid;
          return `<div class="li"><div class="grow offer"><b>${esc(o.sellerName)}</b><span class="sub">отдаёт</span>${costHTML({ [o.giveRes]: o.giveAmt })}<span class="arrow">за</span>${costHTML({ [o.wantRes]: o.wantAmt }, mine ? null : me.res)}</div>${mine ? `<button class="btn" data-act="tCancel" data-id="${o.id}">${ICONS.close}Отменить</button>` : `<button class="btn good" data-act="tAccept" data-id="${o.id}">${ICONS.check}Принять</button>`}</div>`;
        }).join('') || '<div class="empty">Пока нет предложений.</div>'}</div>`;
    } else if (k === 'ach') {
      T.innerHTML = ICONS.trophy + 'Достижения';
      const goldSum = ACHIEVEMENTS.reduce((t, a) => t + (me.ach && me.ach[a.id] ? a.gold || 0 : 0), 0), goldAll = ACHIEVEMENTS.reduce((t, a) => t + (a.gold || 0), 0);
      const special = this.winsHTML();
      B.innerHTML = `${special ? `<div class="title" style="margin-bottom:6px">${ICONS.wtrophy}Особое</div><div class="list" style="margin-bottom:10px">${special}</div>` : ''}<div class="sub" style="margin:4px 0 8px">За каждое достижение — награда золотом на склад. Получено: <b style="color:var(--gold)">${goldSum}</b> из ${goldAll} ${ICONS.gold}</div><div class="list">${ACHIEVEMENTS.map(a => {
        const v = Math.min(a.goal, Math.floor((me.stats && me.stats[a.stat]) || 0));
        const done = me.ach && me.ach[a.id];
        const val = a.stat === 'survived' ? Math.floor(v / 60) + ' / ' + Math.floor(a.goal / 60) + ' мин' : v + ' / ' + a.goal;
        return `<div class="ach${done ? ' done' : ''}"><div class="ai">${achIcon(a.id)}</div><div class="grow"><h4>${esc(a.name)} ${done ? '<span style="color:var(--gold)">✓</span>' : ''} <span class="sub" style="float:right;color:var(--gold)">${a.gold ? '+' + a.gold + ' ' + ICONS.gold : ''}</span></h4><p>${esc(a.desc)}</p><div class="bar gold"><i style="width:${Math.round((done ? 1 : v / a.goal) * 100)}%"></i></div><div class="sub" style="margin-top:3px">${done ? 'Получено' : val}</div></div></div>`;
      }).join('')}</div>`;
    } else if (k === 'units') {
      T.innerHTML = ICONS.units + 'Юниты';
      const mine = this.myUnitsOrdered();
      for (const id of [...this.uPick]) if (!G.units.has(id)) this.uPick.delete(id);
      B.innerHTML = `<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">
          <button class="btn" data-act="uPickAll">${ICONS.check}Отметить всех</button><button class="btn" data-act="uPickNone">${ICONS.close}Снять отметки</button>
          <button class="btn primary" data-act="uSelWorld">${ICONS.squad}Выбрать отмеченных (<b class="uPickN">${this.uPick.size}</b>)</button>
          <button class="btn good" data-act="renameAll">${ICONS.save}Сохранить все имена</button></div>
        <div class="row" style="gap:6px;margin-bottom:6px"><input id="sqName" class="fld" type="text" maxlength="16" placeholder="Название отряда" style="width:170px"><button class="btn" data-act="squadSave">${ICONS.plus}Создать отряд из отмеченных</button></div>
        <div id="sqList">${this.squadChips(true)}</div>
        ${this.selRenameHTML()}
        ${this.unitFilterHTML(mine)}
        <div class="sub" style="margin-bottom:8px">Клик по строке — отметить; протяжка мышью — отметить нескольких; <span class="kbd">Shift</span>+клик — диапазон. За точки слева строку можно перетащить вверх/вниз, чтобы изменить порядок. Имя — до 10 символов, видно всем; префикс класса сохраняется.</div><div class="list ulist">${mine.map(u => {
        const pre = UNIT_CLASS[u.cls] && UNIT_CLASS[u.cls].prefix;
        return `<div class="li urow${this.uPick.has(u.id) ? ' pick' : ''}" data-id="${u.id}"${this.unitMatch(u) ? '' : ' style="display:none"'}><span class="grip" title="Перетащить">${ICONS.grip}</span>${u.hand ? itemIcon(u.hand, ITEMS) : ICONS.hand}<div class="grow row" style="gap:6px">${pre ? `<span class="chip">${esc(pre)}</span>` : ''}<input type="text" maxlength="10" value="${esc(u.name)}" data-rn="${u.id}" style="width:130px"><span class="sub">HP ${Math.ceil(u.hp)}/${u.maxHp}</span></div><button class="btn" data-act="rename" data-id="${u.id}">${ICONS.edit}Сохранить</button><button class="btn" data-act="unitGo" data-id="${u.id}">${ICONS.target}</button></div>`;
      }).join('') || '<div class="empty">Нет юнитов</div>'}</div>`;
    } else if (k === 'settings') {
      T.innerHTML = ICONS.gear + 'Настройки';
      const q = G.scene.quality;
      B.innerHTML = `<div class="slider">${ICONS.music}<span>Музыка</span><input type="range" min="0" max="100" value="${Math.round(audio.musicVol * 100)}" data-inp="music"></div>
        <div class="slider">${ICONS.sound}<span>Звуки</span><input type="range" min="0" max="100" value="${Math.round(audio.sfxVol * 100)}" data-inp="sfx"></div>
        <div class="slider">${ICONS.gear}<span>Качество</span><select class="fld" data-inp="quality">${[['auto', 'Авто (под устройство, 60 FPS)'], ['high', 'Высокое'], ['medium', 'Среднее'], ['low', 'Низкое (жёсткие тени)'], ['ultra', 'Минимальное (без теней)']].map(([v, n]) => `<option value="${v}"${q === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="slider perfInfo">${ICONS.gear}<span>Сейчас</span><b class="perfNow">${this.perfText()}</b></div>
        <div class="slider">${ICONS.edit}<span>Оформление</span><select class="fld" data-inp="skin">${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль'], ['v3', 'Версия 3 — новые модели и интерфейс'], ['v4', 'Версия 4 — реализм'], ['v5', 'Версия 5 — шедевр']].map(([v, n]) => `<option value="${v}"${(function () { try { const s = localStorage.getItem('uiSkin'); return (s === 'v2' || s === 'v3' || s === 'v4' || s === 'v5') ? s : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="slider">${ICONS.gear}<span>Размытие вдали</span><select class="fld" data-inp="dof">${[['off', 'Выключено (максимальная чёткость)'], ['soft', 'Слабое'], ['full', 'Сильное (как раньше)']].map(([v, n]) => `<option value="${v}"${G.scene.dof === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="sub" style="margin-bottom:10px">Разрешение картинки на ПК больше не занижается автоматически. Если FPS мало — выберите «Среднее» или «Низкое».</div>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" data-act="fullscreen">${ICONS.fullscreen}Полный экран</button><button class="btn" data-act="resetHudPos">Сбросить окна</button><button class="btn danger" data-act="logout">${ICONS.exit}Выйти из аккаунта</button></div>
        <div class="title" style="margin-top:14px">${ICONS.check}Сохранение аккаунта</div>
        <div class="sub" style="line-height:1.6">Аккаунт и весь прогресс сохраняются на сервере. Дополнительно сервер каждые 20 с присылает подписанную резервную копию — она хранится в этом браузере; если данные сервера пропадут (обновление, перезапуск), при входе по паролю всё восстановится автоматически. Для другого браузера или устройства скачайте копию файлом и восстановите её на экране входа.${G.backup ? ' Последняя копия: ' + new Date(G.backup.t || Date.now()).toLocaleTimeString('ru') + '.' : ''}</div>
        <div class="row" style="margin-top:6px"><button class="btn" data-act="backupDl">${ICONS.drop}Скачать резервную копию</button></div>
        <div class="title" style="margin-top:14px">${ICONS.info}Управление</div>
        ${DEVICE.touch ? '<div class="sub" style="line-height:1.7;margin-bottom:6px"><b>Сенсорное управление:</b> тап — выбрать юнита / объект, долгое нажатие — приказ (идти, добывать, атаковать, строить, сесть в повозку). Справа: «Рамка» — выделение пальцем, «Добавить» — несколько целей, «Приказ» — тапы отдают приказ, «Снос», «База», «Сброс».<br>Камера: один палец — сдвиг, два пальца — щипок (приближение), поворот (вращение 360°), вверх/вниз — наклон. Стрелка справа на вкладках — скрыть панель.</div>' : ''}<div class="sub" style="line-height:1.7"><span class="kbd">WASD</span>/стрелки — камера · <span class="kbd">Q</span>/<span class="kbd">E</span> или зажатая ПКМ — вращение 360° · средняя кнопка — перетаскивание · колесо — приближение (до входа в шахты) · <span class="kbd">Tab</span> — скрыть / показать нижнюю панель<br>
        ЛКМ — выбор, рамка — групповой выбор, <span class="kbd">Shift</span> — добавить · ПКМ — приказ · <span class="kbd">R</span> — поворот постройки · <span class="kbd">H</span> — к базе · <span class="kbd">Ctrl</span>+<span class="kbd">A</span> — все юниты · <span class="kbd">Esc</span> — отмена</div>
        <div class="sub" style="margin-top:8px">Звук падения дерева: положите свой файл в <b>public/assets/sounds/tree_fall.mp3</b>. Музыка: <b>public/assets/sounds/music.mp3</b>.</div>`;
    } else if (k === 'equip') {
      const it = ITEMS[this.equipItem];
      const have = me.inventory[this.equipItem] || 0;
      T.innerHTML = itemIcon(this.equipItem, ITEMS) + 'Надеть: ' + esc(it.name);
      const slot = it.slot === 'hand' ? 'hand' : it.slot;
      const mine = [...G.units.values()].filter(u => u.owner === G.uid && !u.inC).sort((a, b) => a.id - b.id);
      B.innerHTML = `<div class="row" style="margin-bottom:8px"><span class="sub">Доступно: <b>${have}</b>. Выбрано: <b id="eqCnt">0</b></span>
        <button class="btn" data-act="equipSel">${ICONS.squad}Выбранным в мире (${selArray().length})</button><button class="btn" data-act="equipWorld">${ICONS.target}Указать кликом</button></div>
        <div class="list">${mine.map(u => `<label class="li" style="margin:0;cursor:pointer"><input type="checkbox" data-inp="eqchk" data-id="${u.id}"><div class="grow">${esc(unitDisplayName(u))}<div class="sub">${u[slot] ? 'Сейчас: ' + esc(ITEMS[u[slot]].name) : 'Слот свободен'}</div></div>${u[slot] ? itemIcon(u[slot], ITEMS) : ''}</label>`).join('')}</div>
        <div style="margin-top:10px"><button class="btn good wide" data-act="equipDo">${ICONS.check}Надеть отмеченным</button></div>`;
      this.updateEquipCount();
    } else if (k === 'give') {
      const us = (this._giveIds || []).filter(id => G.units.has(id));
      T.innerHTML = ICONS.plus + 'Выдать предмет (' + us.length + ' юн.)';
      const SL = { hand: 'Инструменты и оружие', armor: 'Броня', pack: 'Рюкзаки', feet: 'Обувь' };
      let html = '';
      for (const slot of ['hand', 'armor', 'pack', 'feet']) {
        const items = Object.keys(ITEMS).filter(id => ITEMS[id].slot === slot && (me.inventory[id] || 0) > 0);
        if (!items.length) continue;
        html += `<div class="title" style="margin-top:6px">${esc(SL[slot])}</div><div class="list">${items.map(id => {
          const have = me.inventory[id] || 0, n = Math.min(have, us.length);
          const already = us.filter(uid => G.units.get(uid)[slot] === id).length;
          return `<div class="li">${itemIcon(id, ITEMS)}<div class="grow">${esc(ITEMS[id].name)}<div class="sub">в инвентаре: ${have}${already ? ' · уже у ' + already : ''}</div></div><button class="btn good" data-act="giveDo" data-item="${id}">${ICONS.check}Выдать (${n})</button></div>`;
        }).join('')}</div>`;
      }
      B.innerHTML = (html || '<div class="empty">В инвентаре нет снаряжения. Создайте его во вкладке «Крафт и снаряжение».</div>')
        + '<div class="sub" style="margin-top:8px">Каждому выбранному — по одному предмету, пока хватает. Снятое старое снаряжение возвращается в инвентарь.</div>';
    } else if (k === 'drop') {
      T.innerHTML = ICONS.drop + 'Куда сдавать ресурсы';
      const n = selArray().length;
      B.innerHTML = `<div class="sub" style="margin-bottom:10px">Когда рюкзак полон, юнит сам относит добычу. Назначьте цель для выбранных (${n}) или для всех юнитов.</div>
        <div class="list">
          <div class="li"><div class="grow">Ближайший склад</div><button class="btn" data-act="dropNearest" data-all="0"${n ? '' : ' disabled'}>Выбранным</button><button class="btn" data-act="dropNearest" data-all="1">Всем</button></div>
          <div class="li"><div class="grow">Указать склад или повозку кликом</div><button class="btn" data-act="dropPick" data-all="0"${n ? '' : ' disabled'}>Выбранным</button><button class="btn" data-act="dropPick" data-all="1">Всем</button></div>
        </div>`;
    }
  }
  // фильтр окна «Юниты»: слот (инструмент/броня/рюкзак), тип и материал; «без ничего» — пустой слот
  unitMatch(u) {
    const f = this.uFilter;
    if (f.kind === 'any' && f.mat === 'any') return true;
    const id = u[f.slot];
    if (f.kind === 'none') return !id;
    if (!id) return false;
    const it = ITEMS[id]; if (!it) return false;
    if (f.kind !== 'any' && it.kind !== f.kind) return false;
    if (f.mat !== 'any' && (f.slot === 'pack' ? id !== f.mat : it.mat !== f.mat)) return false;
    return true;
  }
  unitFilterHTML(mine) {
    const f = this.uFilter;
    const b = (fld, v, label, n) => `<button class="${f[fld] === v ? 'on' : ''}" data-act="uFilt" data-f="${fld}" data-v="${v}">${label}${n !== undefined ? ` <span class="sub">${n}</span>` : ''}</button>`;
    const cnt = (pred) => mine.filter(pred).length;
    const s = f.slot;
    let kinds = [['any', 'Любое'], ['none', 'Без ничего']];
    if (s === 'hand') kinds = kinds.concat([['pickaxe', 'Кирки'], ['axe', 'Топоры'], ['sword', 'Мечи'], ['bow', 'Луки'], ['rod', 'Удочки']]);
    else if (s === 'feet') kinds = [['any', 'Все'], ['none', 'Без обуви'], ['feet', 'Плетёные шлёпанцы']];
    const MAT_LABELS = { wood: 'Дерево', stone: 'Камень', iron: 'Железо', gold: 'Золото', emerald: 'Изумруд', diamond: 'Алмаз', tritonium: 'Тритониум', fluorite: 'Флюрит', cinubium: 'Цинубий', akuragney: 'Акрагний' };
    const mats = s === 'pack'
      ? Object.keys(ITEMS).filter(id => ITEMS[id].slot === 'pack').map(id => [id, ITEMS[id].name.replace(' рюкзак', '')])
      : s === 'feet'
        ? []
        : (s === 'hand' ? ['wood', 'stone', 'iron', 'gold', 'emerald', 'diamond', 'tritonium', 'fluorite', 'cinubium', 'akuragney'] : ['wood', 'iron', 'gold', 'emerald', 'diamond', 'tritonium', 'fluorite', 'cinubium', 'akuragney']).map(m => [m, MAT_LABELS[m]]);
    const shownN = mine.filter(u => this.unitMatch(u)).length;
    return `<div class="ufilter">
      <div class="row qty" style="gap:3px;flex-wrap:wrap">${b('slot', 'hand', 'Инструмент')}${b('slot', 'armor', 'Броня')}${b('slot', 'pack', 'Рюкзак')}${b('slot', 'feet', 'Обувь')}</div>
      <div class="row qty" style="gap:3px;flex-wrap:wrap">${kinds.map(([v, n]) => b('kind', v, n, v === 'any' ? undefined : v === 'none' ? cnt(u => !u[s]) : cnt(u => u[s] && ITEMS[u[s]] && ITEMS[u[s]].kind === v))).join('')}</div>
      ${f.kind === 'none' || !mats.length ? '' : `<div class="row qty" style="gap:3px;flex-wrap:wrap">${b('mat', 'any', 'Любой материал')}${mats.map(([v, n]) => b('mat', v, n, cnt(u => u[s] && (s === 'pack' ? u[s] === v : ITEMS[u[s]] && ITEMS[u[s]].mat === v) && (f.kind === 'any' || ITEMS[u[s]].kind === f.kind)))).join('')}</div>`}
      <div class="row" style="gap:6px;margin-top:4px"><span class="sub">Показано: <b>${shownN}</b> из ${mine.length}</span><button class="btn" data-act="uPickShown">${ICONS.check}Отметить показанных</button><button class="btn" data-act="uOnlyShown">${ICONS.check}Только показанные</button></div>
    </div>`;
  }
  refreshSquadList() { const el = $('sqList'); if (el) el.innerHTML = this.squadChips(true); }
  renderOffers() {
    const box = $('tOffers'); if (!box) return;
    const me = G.me;
    const offers = G.market.slice().sort((a, b) => b.t - a.t);
    const html = `<div class="title">Предложения (${offers.length})</div><div class="list">${offers.map(o => {
      const mine = o.seller === G.uid;
      return `<div class="li"><div class="grow offer"><b>${esc(o.sellerName)}</b><span class="sub">отдаёт</span>${costHTML({ [o.giveRes]: o.giveAmt })}<span class="arrow">за</span>${costHTML({ [o.wantRes]: o.wantAmt }, mine ? null : me.res)}</div>${mine ? `<button class="btn" data-act="tCancel" data-id="${o.id}">${ICONS.close}Отменить</button>` : `<button class="btn good" data-act="tAccept" data-id="${o.id}">${ICONS.check}Принять</button>`}</div>`;
    }).join('') || '<div class="empty">Пока нет предложений.</div>'}</div>`;
    if (html !== this._offersHTML) { this._offersHTML = html; morphHTML(box, html); }
  }
  updateEquipCount() {
    const have = (G.me.inventory[this.equipItem] || 0);
    const boxes = [...$('mBody').querySelectorAll('input[data-inp=eqchk]')];
    const n = boxes.filter(b => b.checked).length;
    for (const b of boxes) b.disabled = !b.checked && n >= have;
    const c = $('eqCnt'); if (c) c.textContent = n;
  }
  onMe() {
    this.updateRes();
    this.markDirty();
    if (this.modalKind === 'ach') this.renderModal();
    if (this.modalKind === 'trade') this.renderOffers();
    if (this.modalKind === 'online') {
      const sig = JSON.stringify([G.me && G.me.peace, G.allyGroup, G.allyInvites]);
      if (sig !== this._peaceSig) { this._peaceSig = sig; this.renderModal(); }
    }
  }
  bindChat() {
    const box = $('chatBox'), tabs = $('chatTabs'), form = $('chatForm'), inp = $('chatInp');
    if (!box || !tabs || !form || !inp) return;
    box.addEventListener('pointerdown', (e) => e.stopPropagation());
    this._chatDrag = makeGridDraggable({
      el: box,
      handle: box.querySelector('.chatHead'),
      ignoreSelector: 'button, input, a',
      storageKey: 'ng_pos_chat'
    });
    $('chatClose').onclick = () => this.toggleChat(false);
    tabs.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-ch]');
      if (!b) return;
      G.chat.ch = b.dataset.ch;
      for (const btn of tabs.children) btn.classList.toggle('on', btn.dataset.ch === G.chat.ch);
      this.renderChat();
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { inp.blur(); e.stopPropagation(); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = inp.value.trim();
      if (!text) return;
      const ch = G.chat.ch || 'global';
      const r = await emit('chat:send', { ch, text });
      if (r && !r.ok) { this.toast(r.err || 'Не удалось отправить', 'warn'); audio.play('error'); return; }
      inp.value = '';
    });
  }
  toggleChat(force) {
    const box = $('chatBox');
    if (!box) return;
    const show = force !== undefined ? force : box.classList.contains('hidden');
    box.classList.toggle('hidden', !show);
    if (show) {
      if (this._chatDrag) this._chatDrag.restore();
      G.chat.unread = 0;
      const badge = $('chatBadge');
      if (badge) { badge.textContent = '0'; badge.classList.add('hidden'); }
      this.renderChat();
      const inp = $('chatInp');
      if (inp && !this.mobile) inp.focus();
    }
    audio.play('click');
  }
  onChatMsg(m) {
    const box = $('chatBox');
    const open = box && !box.classList.contains('hidden');
    if (!open || G.chat.ch !== m.ch) {
      if (m.from !== G.uid) {
        G.chat.unread = (G.chat.unread || 0) + 1;
        const badge = $('chatBadge');
        if (badge) { badge.textContent = String(Math.min(99, G.chat.unread)); badge.classList.remove('hidden'); }
      }
    }
    if (open && G.chat.ch === m.ch) this.renderChat();
  }
  renderChat() {
    const listEl = $('chatList'), box = $('chatBox'), inp = $('chatInp');
    if (!listEl || !box) return;
    const ch = G.chat.ch || 'global';
    const arr = G.chat[ch] || [];
    const emptyHint = ch === 'allies'
      ? 'Чат союзников: сообщения видят только игроки с активным мирным договором.'
      : ch === 'group'
        ? (G.allyGroup ? 'Чат группы «' + esc(G.allyGroup.name) + '» пока пуст.' : 'Вы не в группе союзников. Откройте «Игроки», чтобы создать группу.')
        : 'Общий чат пока пуст.';
    if (inp) inp.placeholder = ch === 'allies' ? 'Написать союзникам…' : ch === 'group' ? 'Написать в группу…' : 'Написать в общий чат…';
    if (!arr.length) {
      listEl.innerHTML = `<div class="chatEmpty">${emptyHint}</div>`;
      return;
    }
    listEl.innerHTML = arr.map(m => {
      const tm = m.ts ? new Date(m.ts).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : '';
      return `<div class="chatMsg"><span class="ct">${tm}</span><span class="cn" style="color:${esc(m.color || '#ffd36a')}">${esc(m.name)}:</span><span>${esc(m.text)}</span></div>`;
    }).join('');
    listEl.scrollTop = listEl.scrollHeight;
  }
  updateNetStat() {
    const el = $('netStat'); if (!el) return;
    const n = G.net;
    if (!n || (!n.transport && n.ping === null)) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const tr = n.transport === 'websocket' ? 'WS' : n.transport === 'polling' ? 'Poll' : (n.transport || '?');
    const ping = n.ping !== null ? n.ping : null;
    const cls = ping === null ? 'bad' : ping < 120 ? 'ok' : ping < 280 ? 'warn' : 'bad';
    const kbps = ((n.rxBps || 0) / 1024).toFixed(1);
    el.innerHTML = `${tr} · <b class="${cls}">${ping !== null ? ping + ' мс' : 'нет'}</b> · ${kbps} КБ/с`;
  }
}
