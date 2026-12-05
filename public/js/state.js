// Общее состояние клиента
export const G = {
  socket: null,
  uid: null,
  world: null,
  scene: null,
  ents: null,
  me: null,             // mePayload с сервера
  players: new Map(),   // uid -> {uid,name,color,online,base}
  units: new Map(),     // id -> клиентский юнит
  buildings: new Map(),
  carriages: new Map(),
  loot: new Map(),
  market: [],
  sel: new Set(),       // выбранные свои юниты
  enemySel: new Map(),  // 'u:12' -> {t,id} выбранные вражеские цели
  resSel: new Set(),    // выбранные ресурсы для добычи
  lootSel: new Set(),   // выбранные мешочки добычи
  demSel: new Set(),    // свои постройки, выделенные под снос
  inspect: null,        // карточка «что это»: {kind:'res'|'unit'|'loot'|'multi'|'dem', id}
  hoverRes: -1,         // ресурс под курсором (показ полоски запаса)
  selBuilding: null,    // id выбранной постройки
  selCarriage: null,    // id выбранной повозки
  mode: null,           // текущий режим ввода
  time: 0,
  serverTime: 0,
  chat: { global: [], allies: [], group: [], unread: 0, ch: 'global' },
  allyGroup: null,
  allyInvites: [],
  net: { ping: null, transport: '', rxBps: 0, txBps: 0 },
  snapOff: (() => { try { return localStorage.getItem('snapOff') === '1'; } catch (e) { return false; } })()   // примагничивание построек выключено
};

export function emit(ev, data) {
  return new Promise((resolve) => {
    if (!G.socket || !G.socket.connected) return resolve({ ok: false, err: 'Нет соединения с сервером' });
    let done = false;
    const to = setTimeout(() => { if (!done) { done = true; resolve({ ok: false, err: 'Сервер не отвечает' }); } }, 8000);
    G.socket.emit(ev, data || {}, (r) => { if (done) return; done = true; clearTimeout(to); resolve(r || { ok: true }); });
  });
}

export const isMine = (o) => o && o.owner === G.uid;
export const selArray = () => { const a = []; for (const id of G.sel) if (G.units.has(id)) a.push(id); return a; };
// 0.16: окончание защиты постройки с учётом паузы (владелец не в сети — отсчёт стоит)
export const shEnd = (b) => !b || !b.sh ? 0 : b.shp ? Date.now() + (G.clockSkew || 0) + (b.shr || 0) : b.sh;
