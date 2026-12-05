// =====================================================================
//  Точка входа клиента: вход, загрузка мира, сетевые события, игровой цикл
// =====================================================================
import { G } from './state.js';
import { startAuth, storeBackup } from './auth.js';
import { World } from '../shared/terrain.js';
import { K } from '../shared/data.js';
import { GameScene } from './scene.js';
import { Entities } from './entities.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { audio } from './audio.js';
import { DEVICE, PerfGovernor } from './device.js';

if (DEVICE.touch) document.documentElement.classList.add('touch');
if (DEVICE.phone) document.documentElement.classList.add('phone');
if (DEVICE.tablet) document.documentElement.classList.add('tablet');

const $ = (id) => document.getElementById(id);
let started = false;
let overlayCtx = null, OW = 0, OH = 0;

function sizeOverlay() {
  const c = $('overlay');
  const dpr = Math.min(window.devicePixelRatio || 1, G.scene ? G.scene.T.overlayDpr : 2);
  OW = window.innerWidth; OH = window.innerHeight;
  c.width = OW * dpr; c.height = OH * dpr;
  overlayCtx = c.getContext('2d');
  overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ------------------------------------------------ ресурсы мира
function addResource(d) {
  const W = G.world;
  const r = Object.assign({}, d);
  if (r.gone) { r._gone = true; r.amt = 0; delete r.mine; W.resources[r.id] = r; return r; }
  if (r.k === K.MINE && r.mineData && r.mineData.custom) {
    const md = r.mineData;
    let mi = W.mines.findIndex(m => m.custom && Math.abs(m.x - md.x) < 0.01 && Math.abs(m.z - md.z) < 0.01);
    if (mi < 0) { const m = W.addCustomMine(md.x, md.z, md.dx, md.dz, md.h0, md.ore); m.rid = r.id; mi = W.mines.length - 1; if (G.scene) G.scene.addMine(m); }
    r.mine = mi;
  }
  W.resources[r.id] = r;
  return r;
}
function applyResAmount(r, amt) {
  r.amt = amt;
  if (r.k !== K.SAPLING && r.k !== K.MINE && amt <= 0) { r._gone = true; G.resSel.delete(r.id); }
}

function onInit(d) {
  if (!G.world || G.world.seed !== (d.seed >>> 0) || G.world.gen !== (d.gen >= 3 ? 3 : d.gen >= 2 ? 2 : 1)) {
    if (G.world) { location.reload(); return; }
    $('loadText').textContent = 'Генерация мира…';
    G.world = new World(d.seed, d.gen || 1);
    if (G.world.genCount !== d.genCount) console.warn('[init] genCount mismatch', G.world.genCount, d.genCount);
  }
  const W = G.world;
  // ресурсы: дельты от исходного состояния + динамические
  for (let i = 0; i < d.deltas.length; i += 2) { const r = W.resources[d.deltas[i]]; if (r) applyResAmount(r, d.deltas[i + 1]); }
  for (const r of d.dynamic) addResource(r);
  G.players.clear();
  for (const p of d.players) G.players.set(p.uid, p);
  G.me = d.me;
  G.market = d.market || [];
  G.serverTime = d.time;
  if (d.wipeEnd) { G.wipeEnd = d.wipeEnd; G.clockSkew = (d.now || Date.now()) - Date.now(); }
  G.final = d.final || null;
  G.bosses = new Map((d.bosses || []).map(b => [b.id, b]));
  if (d.chat) {
    G.chat.global = Array.isArray(d.chat.global) ? d.chat.global : [];
    G.chat.allies = Array.isArray(d.chat.allies) ? d.chat.allies : [];
    G.chat.group = Array.isArray(d.chat.group) ? d.chat.group : [];
    G.chat.unread = 0;
  }
  G.allyGroup = d.allyGroup || null;
  G.allyInvites = Array.isArray(d.allyInvites) ? d.allyInvites : [];
  if (!started) {
    $('loadText').textContent = 'Построение сцены…';
    G.scene = new GameScene($('gl'), W);
    for (let i = d.genCount; i < W.resources.length; i++) { const r = W.resources[i]; if (r && r.k === K.MINE && r.mine !== undefined && W.mines[r.mine].custom) G.scene.addMine(W.mines[r.mine]); }
    G.ents = new Entities(G.scene);
    G.scene.rig.collide = (x, z) => G.ents.camFloor(x, z);
    G.input = new Input($('gl'));
    G.hud = new HUD(G.input);
    import('./newgame.js').then(m => m.initNewGame());
    // объёмные иконки из 3D-моделей (в фоне, после первого кадра)
    setTimeout(() => import('./thumbs.js').then(m => m.buildThumbs(() => { try { G.hud.applyStaticIcons(); G.hud.buildRes(); G.hud.updateRes(); G.hud.dirty = true; G.hud._lastHTML = null; G.hud.render(true); } catch (e) { console.warn(e); } })), 1500);
    sizeOverlay();
    window.addEventListener('resize', sizeOverlay);
    window.addEventListener('orientationchange', () => setTimeout(() => { G.scene.resize(); sizeOverlay(); }, 250));
    G.scene.onQuality = () => setTimeout(sizeOverlay, 0);
    G.scene.onManualQuality = () => G.perf && G.perf.reset();
    G.perf = new PerfGovernor(G.scene);
  } else {
    G.ents.clearAll();
    G.scene.resources.build(W.resources);
  }
  for (const p of d.players) if (p.uid === G.uid && p.base) G.scene.rig.jump(p.base.x, p.base.z);
  for (const b of d.buildings) G.ents.addBuilding(b);
  for (const c of d.carriages) G.ents.addCarriage(c);
  for (const u of d.units) G.ents.addUnit(u);
  for (const l of d.loot) G.ents.addLoot(l);
  G.ents.setMonument(d.monument);
  $('loading').classList.add('hidden');
  $('hud').classList.remove('hidden');
  G.hud.onMe();
  G.hud.updateOnline();
  G.hud.renderChat && G.hud.renderChat();
  if (G.me.needsBase) {
    G.input.setMode({ type: 'base' });
    // старт камеры у центра карты, если базы нет
    const mine = [...G.units.values()].find(u => u.owner === G.uid);
    if (mine) G.scene.rig.jump(mine.rx, mine.rz); else G.scene.rig.jump(W.size / 2, W.size / 2);
  } else {
    const b = G.buildings.get(G.me.baseId);
    if (b) { G.scene.rig.jump(b.x, b.z); G.scene.rig.target.set(b.x, 0, b.z); }
    if (G.me.needsWh) G.input.startPlacement('wh_wood', { starter: true });
  }
  if (!started) { started = true; requestAnimationFrame(loop); }
}

function bindNet(s) {
  s.on('init', onInit);
  s.on('me', (d) => {
    const had = G.me;
    if (d && d._patch && had) G.me = Object.assign({}, had, d);
    else G.me = d;
    if (!G.hud) return;
    G.hud.onMe();
    if (G.scene && G.scene.tzVisible && G.scene.setTerrZonesVisible) G.scene.setTerrZonesVisible(true, G.me && G.me.terr);   // п.8: живое обновление зон
    const cur = G.me;
    if (cur.needsBase && !(G.mode && G.mode.type === 'base')) G.input.setMode({ type: 'base' });
    else if (cur.needsWh && !cur.needsBase && !(had && had.needsWh && !had.needsBase)) { G.input.startPlacement('wh_wood', { starter: true }); G.hud.setTab('squad'); }
    if (had && had.needsWh && !cur.needsWh && G.mode && G.mode.starter) G.input.setMode(null);
    if (had && had.level !== cur.level) G.hud.markDirty();
  });
  s.on('chat:msg', (m) => {
    if (!m || !m.ch || !G.chat[m.ch]) return;
    const arr = G.chat[m.ch];
    arr.push(m);
    if (arr.length > 80) arr.splice(0, arr.length - 80);
    if (G.hud) G.hud.onChatMsg(m);
  });
  s.on('chat:history', (d) => {
    if (!d) return;
    if (Array.isArray(d.global)) G.chat.global = d.global;
    if (Array.isArray(d.allies)) G.chat.allies = d.allies;
    if (Array.isArray(d.group)) G.chat.group = d.group;
    if (G.hud) G.hud.renderChat();
  });
  s.on('ally:update', (d) => {
    if (!d) return;
    G.allyGroup = d.group || null;
    G.allyInvites = Array.isArray(d.invites) ? d.invites : [];
    if (Array.isArray(d.groupChat)) G.chat.group = d.groupChat;
    if (G.hud) {
      if (G.hud.modalKind === 'online') G.hud.renderModal();
      if (G.chat.ch === 'group') G.hud.renderChat();
    }
  });
  s.on('players', (list) => {
    const oldCol = new Map(); for (const p of G.players.values()) oldCol.set(p.uid, p.color);
    G.players.clear();
    for (const p of list) G.players.set(p.uid, p);
    if (G.ents) for (const p of list) { const oc = oldCol.get(p.uid); if (oc && oc !== p.color) G.ents.recolorOwner(p.uid); }
    G.hud && G.hud.updateOnline();
  });
  s.on('s', (d) => { if (G.ents) { G.ents.applyState(d); G.serverTime = d.t; } });
  s.on('unit:add', (d) => { if (!G.ents) return; G.ents.addUnit(d); if (d.owner === G.uid) { audio.play('spawn', d.x, d.z); G.hud.markDirty(); } });
  s.on('unit:meta', (d) => { if (!G.ents) return; G.ents.updateUnitMeta(d); if (G.sel.has(d.id) || d.owner === G.uid) G.hud.markDirty(); if (G.hud.modalKind === 'units' && d.owner === G.uid) { /* имена обновятся при следующем открытии */ } });
  s.on('unit:remove', (d) => { if (!G.ents) return; G.ents.removeUnit(d.id, d.killed); G.hud.markDirty(); });
  s.on('building:add', (d) => { if (!G.ents) return; G.ents.addBuilding(d); G.hud.markDirty(); });
  s.on('building:update', (d) => { if (!G.ents) return; G.ents.updateBuilding(d); if (G.selBuilding === d.id || d.id === (G.me && G.me.baseId)) G.hud.markDirty(); });
  s.on('building:remove', (d) => { if (!G.ents) return; G.ents.removeBuilding(d.id, d.reason); G.hud.markDirty(); });
  s.on('carriage:add', (d) => { if (!G.ents) return; G.ents.addCarriage(d); if (d.owner === G.uid) audio.play('place', d.x, d.z); });
  s.on('carriage:update', (d) => { if (!G.ents) return; G.ents.updateCarriage(d); if (G.selCarriage === d.id) G.hud.markDirty(); });
  s.on('carriage:remove', (d) => { if (!G.ents) return; G.ents.removeCarriage(d.id); G.hud.markDirty(); });
  s.on('loot:add', (d) => G.ents && G.ents.addLoot(d));
  s.on('loot:update', (d) => G.ents && G.ents.updateLoot(d));
  s.on('loot:remove', (d) => G.ents && G.ents.removeLoot(d.id));
  s.on('res', (a) => {
    if (!G.world || !G.scene) return;
    for (let i = 0; i < a.length; i += 2) {
      const r = G.world.resources[a[i]];
      if (!r) continue;
      applyResAmount(r, a[i + 1]);
      G.scene.resources.setAmount(r);
      if (G.ents) G.ents.noteResAmount(r);
    }
  });
  s.on('res:add', (d) => {
    if (!G.world || !G.scene) return;
    const r = addResource(d);
    G.scene.resources.add(r);
    G.ents.gridAdd(r);
    G.ents.noteResAmount(r);
  });
  // флаг шахты снесён — шахта и её холм исчезают
  s.on('res:gone', (d) => {
    if (!G.world || !G.scene) return;
    const W = G.world, r = W.resources[d.id];
    const m = W.mines.find(mm => mm.custom && !mm.gone && Math.abs(mm.x - d.mx) < 0.01 && Math.abs(mm.z - d.mz) < 0.01);
    if (m) {
      m.gone = true;
      const model = G.scene.mineModels.get(m);
      if (model) { G.scene.scene.remove(model); model.traverse(o => { if (o.geometry) o.geometry.dispose(); }); G.scene.mineModels.delete(m); }
      if (G.scene.onMineGone) G.scene.onMineGone(m);
    }
    if (r) { G.scene.resources.remove(r); r._gone = true; r.amt = 0; delete r.mine; G.resSel.delete(r.id); }
    G.hud && G.hud.markDirty();
  });
  s.on('res:replace', (d) => {
    if (!G.world || !G.scene) return;
    const r = G.world.resources[d.id];
    if (!r) return;
    G.scene.resources.remove(r);
    Object.assign(r, d); r._gone = false;
    G.scene.resources.add(r);
  });
  s.on('whfill', (a) => {
    for (let i = 0; i < a.length; i += 2) { const b = G.buildings.get(a[i]); if (b) { b.fill = a[i + 1]; if (G.selBuilding === b.id) G.hud.markDirty(); } }
  });
  s.on('fx', (d) => G.ents && G.ents.fx(d));
  s.on('monument', (d) => { if (!G.ents) return; G.ents.setMonument(d); G.hud.markDirty(); });
  s.on('fxs', (arr) => { if (G.ents && Array.isArray(arr)) for (const d of arr) G.ents.fx(d); });
  s.on('connect', () => { lastView = null; checkClientVersion(); });
  checkClientVersion(); setInterval(checkClientVersion, 300000);
  // свежая подписанная копия аккаунта и прогресса — хранится в браузере (и скачивается в настройках)
  s.on('backup', (d) => { if (d && d.blob) { storeBackup(d.key, d.name, d.blob); G.backup = Object.assign({ t: Date.now() }, d); } });
  s.on('notify', (d) => {
    if (!G.hud) return;
    G.hud.toast(d.text, d.kind || 'info');
    audio.play(d.kind === 'bad' ? 'error' : 'notify');
    if (d.ping) G.ents.showMarker(d.ping.x, d.ping.z, false);
  });
  s.on('market', (list) => { G.market = list || []; if (G.hud && G.hud.modalKind === 'trade') G.hud.renderModal(); });
  s.on('achievement', (d) => G.hud && G.hud.achievement(d.id, d.gold));
  // ---- 0.15: финальный час вайпа, боссы, победы
  s.on('final', (d) => {
    G.final = d;
    if (d && d.phase === 'active') { G.allyGroup = null; G.allyInvites = []; }
    if (G.hud) {
      G.hud.updateWipe();
      G.hud.markDirty();
      if (G.hud.modalKind === 'online') G.hud.renderModal();
      if (d && d.phase === 'active') { G.hud.toast('Начался СМЕРТОНОСНЫЙ ЧАС! Защиты сняты, мир и союзы расторгнуты.', 'bad'); audio.play('achievement'); }
    }
  });
  s.on('boss', (d) => {
    if (!G.bosses) G.bosses = new Map();
    if (d.ev === 'spawn') { G.bosses.set(d.id, d); if (G.hud) { G.hud.toast('Появился босс «' + d.name + '»! Отметка на мини-карте', 'bad'); audio.play('cannon'); } }
    else if (d.ev === 'dead') G.bosses.delete(d.id);
  });
  s.on('boss:win', (d) => { if (G.hud) { G.hud.bossWin(d); audio.play('achievement'); } });
  s.on('wipe:win', (d) => { if (G.hud) { G.hud.wipeWin(d); audio.play('achievement'); } });
  s.on('disconnect', () => { if (G.hud) G.hud.toast('Соединение потеряно — переподключение…', 'bad'); });
}

// ------------------------------------------------ игровой цикл
let last = performance.now();
let time = 0;
function loop(now) {
  requestAnimationFrame(loop);
  let dt = (now - last) / 1000; last = now;
  if (G.perf && dt < 0.5) G.perf.frame(dt);
  if (dt > 0.1) dt = 0.1;
  time += dt;
  G.time = time;
  const sc = G.scene;
  sc.rig.update(dt);
  G.input.updateGhost();
  G.ents.update(dt, time);
  sc.render(dt, time, false);
  audio.setListener(sc.rig.target.x, sc.rig.target.z, sc.rig.dist);
  sendView(now);
  G.ents.drawOverlay(overlayCtx, OW, OH);
  G.hud.render(false);
}

// область просмотра для сервера: он присылает чужих юнитов только вокруг камеры (меньше трафика и лагов)
let lastView = null, lastViewT = 0;
function sendView(now) {
  const sk = G.socket; if (!sk || !sk.connected || !G.scene) return;
  const t = G.scene.rig.target, r = Math.round(Math.min(1200, Math.max(90, 160 + G.scene.rig.dist * 3)));
  const lv = lastView;
  const moved = !lv || Math.hypot(t.x - lv.x, t.z - lv.z) > 25 || Math.abs(r - lv.r) > lv.r * 0.2;
  if (!(moved && now - lastViewT > 120) && now - lastViewT < 2000) return;
  lastViewT = now;
  lastView = { x: Math.round(t.x), z: Math.round(t.z), r };
  sk.emit('view', lastView);
}

// общий обработчик первого жеста для аудио
const unlock = () => { audio.init(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);

const socket = startAuth(() => {});
bindNet(socket);
// диагностика сети: транспорт (WS/Poll), задержка RTT и входящий трафик
{
  let rxBytes = 0;
  const hookEng = () => {
    const eng = socket.io && socket.io.engine;
    if (!eng || eng._netHooked) return;
    eng._netHooked = true;
    G.net.transport = eng.transport ? eng.transport.name : '';
    eng.on('upgrade', (t) => { G.net.transport = t ? t.name : ''; });
    eng.on('packet', (p) => {
      if (!p || !p.data) { rxBytes += 2; return; }
      rxBytes += typeof p.data === 'string' ? p.data.length : (p.data.byteLength || 0);
    });
  };
  socket.on('connect', hookEng);
  hookEng();
  setInterval(() => {
    G.net.rxBps = Math.round(rxBytes / 2);
    rxBytes = 0;
    const eng = socket.io && socket.io.engine;
    if (eng && eng.transport) G.net.transport = eng.transport.name;
    if (socket.connected) {
      const t0 = performance.now();
      socket.emit('net:ping', 1, () => { G.net.ping = Math.max(1, Math.round(performance.now() - t0)); G.hud && G.hud.updateNetStat(); });
    } else {
      G.net.ping = null;
      G.hud && G.hud.updateNetStat();
    }
  }, 2000);
}

// 0.16.3: сервер обновили, пока игра открыта — предлагаем перезагрузить страницу. В приложении (exe) новые файлы
// при этом докачиваются сами, переустанавливать ничего не нужно.
var clientVer = null;   // var: функция вызывается раньше, чем эта строка исполнится
async function checkClientVersion() {
  try {
    const r = await fetch('/__client/manifest?h=1', { cache: 'no-store' });
    if (!r.ok) return;
    const { h } = await r.json();
    if (!h) return;
    if (!clientVer) { clientVer = h; return; }
    if (h !== clientVer && !document.getElementById('updBar')) {
      const b = document.createElement('div');
      b.id = 'updBar';
      b.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:10px;padding:8px 10px 8px 14px;border-radius:12px;background:rgba(16,32,58,.94);border:1px solid #4d8dff;color:#e6f0ff;font:600 13px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.45)';
      b.innerHTML = '<span>Вышло обновление игры на сервере</span>';
      const go = document.createElement('button'); go.textContent = 'Обновить сейчас';
      go.style.cssText = 'border:0;border-radius:9px;padding:6px 12px;background:linear-gradient(180deg,#3aa0e8,#2563d9);color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer';
      go.onclick = () => location.reload();
      const x = document.createElement('button'); x.textContent = 'Позже';
      x.style.cssText = 'border:1px solid rgba(255,255,255,.2);border-radius:9px;padding:6px 10px;background:transparent;color:#c9d6ea;font:600 12px system-ui,sans-serif;cursor:pointer';
      x.onclick = () => b.remove();
      b.append(go, x); document.body.appendChild(b);
    }
  } catch { /* сервер старый или недоступен */ }
}
