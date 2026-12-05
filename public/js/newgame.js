// =====================================================================
//  «Камень Сердца — Новая игра»: часы суток, мини-карта, окно «Что нового».
// =====================================================================
import { G } from './state.js';
import { WORLD_SIZE, K, dayInfo, DAY, RANKS, RANK_NAMES, RANK_DMG, RANK_HP, BUILDINGS, OUTPOST, SLAB_CHAIN, PEACE, CARRIAGES, RAM, SHARD, MONUMENT, BOSSES, BOSS_ORDER, BOSS_SPAWN, ITEMS, FINAL, CATAPULT } from '../shared/data.js';
import { HM_V, HM_STEP } from '../shared/terrain.js';
import { seasonAt } from './seasons.js';
import { makeGridDraggable } from './snapgrid.js';

const $ = (id) => document.getElementById(id);
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const SUN = '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="4.6" fill="#ffd36b"/><g stroke="#ffd36b" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></g></svg>';
const MOON = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M15.5 3.2A8.8 8.8 0 1 0 20.8 15 7 7 0 0 1 15.5 3.2z" fill="#cfdcff"/><circle cx="18.5" cy="5" r="1" fill="#fff"/><circle cx="21" cy="9" r=".7" fill="#fff"/></svg>';

export function initNewGame() {
  if (window.__ngInit) return; window.__ngInit = true;
  // ---------- часы суток
  const clock = document.createElement('div');
  clock.id = 'dayClock';
  clock.title = 'Смена дня и ночи (сутки — 20 минут). Ночью волки злее и их больше. Клик — что нового в этой версии';
  clock.onclick = () => showRules();
  $('hud').appendChild(clock);
  // ---------- мини-карта
  const wrap = document.createElement('div');
  wrap.id = 'minimap';
  wrap.innerHTML = '<div class="mmHead" title="Перетащить карту по сетке (двойной клик — сброс)"><span class="snapHandle">⋮⋮ Карта</span><button class="mmBtn" title="Свернуть / развернуть (M)">–</button></div><canvas width="220" height="220"></canvas>';
  $('hud').appendChild(wrap);
  makeGridDraggable({ el: wrap, handle: wrap.querySelector('.mmHead'), ignoreSelector: 'button, input, a', storageKey: 'ng_pos_minimap' });
  const cv = wrap.querySelector('canvas'), ctx = cv.getContext('2d');
  const base = document.createElement('canvas'); base.width = base.height = 440;
  let baseReady = false;
  const toggle = () => { wrap.classList.toggle('mini'); document.body.classList.toggle('mmMini', wrap.classList.contains('mini')); wrap.querySelector('.mmBtn').textContent = wrap.classList.contains('mini') ? '+' : '–'; try { localStorage.setItem('ng_mm', wrap.classList.contains('mini') ? '0' : '1'); } catch { /* */ } };
  if (localStorage.getItem('ng_mm') === '0') toggle();
  wrap.querySelector('.mmBtn').onclick = (e) => { e.stopPropagation(); toggle(); };
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) toggle(); });
  let drag = false;
  const jump = (e) => {
    if (!G.scene) return;
    const r = cv.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * WORLD_SIZE, z = (e.clientY - r.top) / r.height * WORLD_SIZE;
    G.scene.rig.jump(Math.max(0, Math.min(WORLD_SIZE, x)), Math.max(0, Math.min(WORLD_SIZE, z)));
  };
  cv.addEventListener('pointerdown', (e) => { drag = true; cv.setPointerCapture(e.pointerId); jump(e); e.stopPropagation(); });
  cv.addEventListener('pointermove', (e) => { if (drag) jump(e); });
  cv.addEventListener('pointerup', () => { drag = false; });
  cv.addEventListener('wheel', (e) => e.stopPropagation());

  function buildBase() {
    const W = G.world; if (!W || !W.heights) return false;
    const b = base.getContext('2d'), N = base.width, img = b.createImageData(N, N), H = W.heights;
    const swT = [1, 0, 0, 0];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const wx = x / N * WORLD_SIZE, wz = y / N * WORLD_SIZE;
      const i = Math.min(HM_V - 1, Math.round(wx / HM_STEP)), j = Math.min(HM_V - 1, Math.round(wz / HM_STEP));
      const h = H[j * HM_V + i];
      const hl = H[j * HM_V + Math.max(0, i - 1)], hu = H[Math.max(0, j - 1) * HM_V + i];
      const shade = Math.max(-0.25, Math.min(0.25, ((hl - h) + (hu - h)) * 0.06));
      let c;
      if (h < -0.05) { const d = Math.min(1, -h / 6); c = [70 - d * 40, 170 - d * 70, 200 - d * 40]; }
      else if (h < 1.0) c = [222, 205, 150];
      else if (h < 26) { const t = h / 26; c = [96 + t * 40, 150 - t * 10, 70 + t * 10]; }
      else if (h < 48) c = [140, 136, 128];
      else c = [236, 240, 245];
      // сезонные биомы: осень — охра, зима — снег, весна — свежая зелень (только вид)
      if (h >= 1.0 && h < 48) {
        const sw = seasonAt(wx, wz, swT);
        const au = [176, 140, 64], wi = [228, 234, 242], sp = [150, 205, 100];
        for (let q = 0; q < 3; q++) c[q] = c[q] * sw[0] + au[q] * sw[1] + wi[q] * sw[2] + sp[q] * sw[3];
      }
      const k = (y * N + x) * 4;
      img.data[k] = Math.max(0, Math.min(255, c[0] * (1 + shade))); img.data[k + 1] = Math.max(0, Math.min(255, c[1] * (1 + shade))); img.data[k + 2] = Math.max(0, Math.min(255, c[2] * (1 + shade))); img.data[k + 3] = 255;
    }
    b.putImageData(img, 0, 0);
    // леса и жилы
    const s = N / WORLD_SIZE;
    for (const r of W.resources) {
      if (!r || r.gone) continue;
      if (r.k <= K.ANCIENT) { const sw = seasonAt(r.x, r.z, swT); b.fillStyle = sw[1] > 0.5 ? 'rgba(150,62,14,0.6)' : sw[2] > 0.5 ? 'rgba(40,58,52,0.5)' : 'rgba(28,78,36,0.55)'; b.fillRect(r.x * s - 0.8, r.z * s - 0.8, 1.6, 1.6); }
      else if (r.k === K.MINE) { b.fillStyle = '#3a3330'; b.fillRect(r.x * s - 2, r.z * s - 2, 4, 4); }
    }
    return true;
  }

  function drawMap() {
    if (!G.scene || !G.world) return;
    if (!baseReady) baseReady = buildBase();
    const S = cv.width, s = S / WORLD_SIZE;
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(base, 0, 0, S, S);
    const di = G.scene.dayState || dayInfo();
    if (di.light < 1) { ctx.fillStyle = `rgba(8,14,40,${(1 - di.light) * 0.45})`; ctx.fillRect(0, 0, S, S); }
    const col = (uid) => { const p = G.players.get(uid); return p ? p.color : '#999'; };
    // зоны строительства (база + аванпосты)
    if (G.me && G.me.zones) {
      ctx.save(); ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.35)';
      for (const zn of G.me.zones) { ctx.beginPath(); ctx.arc(zn.x * s, zn.z * s, zn.r * s, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
    }
    // постройки
    for (const b of G.buildings.values()) {
      ctx.fillStyle = col(b.owner);
      if (b.type === 'outpost') {
        const x = b.x * s, z = b.z * s;
        ctx.beginPath(); ctx.moveTo(x, z - 4); ctx.lineTo(x + 3.2, z); ctx.lineTo(x, z + 4); ctx.lineTo(x - 3.2, z); ctx.closePath(); ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = b.owner === G.uid ? '#fff' : 'rgba(0,0,0,.6)'; ctx.stroke();
      } else if (b.type === 'base') {
        ctx.beginPath(); ctx.arc(b.x * s, b.z * s, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = b.owner === G.uid ? '#fff' : 'rgba(0,0,0,.6)'; ctx.stroke();
      } else ctx.fillRect(b.x * s - 1.2, b.z * s - 1.2, 2.4, 2.4);
    }
    // базы игроков, которых ещё не видно рядом
    for (const p of G.players.values()) if (p.base && p.uid !== G.uid) { ctx.strokeStyle = p.color; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(p.base.x * s, p.base.z * s, 6, 0, Math.PI * 2); ctx.stroke(); }
    // юниты
    for (const u of G.units.values()) {
      const x = (u.rx ?? u.x) * s, z = (u.rz ?? u.z) * s;
      if (u.bk) { const pr = 5 + Math.sin(performance.now() / 250) * 1.5; ctx.fillStyle = '#ffd36a'; ctx.strokeStyle = '#b0242c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, z, pr, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#b0242c'; ctx.fillRect(x - 1.5, z - 1.5, 3, 3); continue; }
      if (u.cls === 'wolf') { ctx.fillStyle = '#e04a3a'; ctx.fillRect(x - 1, z - 1, 2, 2); continue; }
      ctx.fillStyle = u.owner === G.uid ? (G.sel.has(u.id) ? '#fff6a0' : '#7fffb0') : col(u.owner);
      ctx.fillRect(x - 1.3, z - 1.3, 2.6, 2.6);
    }
    // боссы, которых не видно рядом (отметка с места появления)
    if (G.bosses) for (const b of G.bosses.values()) if (!G.units.has(b.id)) { const x = b.x * s, z = b.z * s, pr = 5 + Math.sin(performance.now() / 250) * 1.5; ctx.fillStyle = '#ffd36a'; ctx.strokeStyle = '#b0242c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, z, pr, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#b0242c'; ctx.fillRect(x - 1.5, z - 1.5, 3, 3); }
    // камера
    const rig = G.scene.rig, t = rig.target;
    const w = Math.max(10, rig.dist * 1.6) * s, h = Math.max(7, rig.dist * 1.0) * s;
    ctx.save(); ctx.translate(t.x * s, t.z * s); ctx.rotate(-rig.yaw);
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.4; ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }

  let last = 0, lastClock = '';
  function loop(now) {
    requestAnimationFrame(loop);
    if (now - last < 250) return; last = now;
    const di = dayInfo();
    const html = `${di.night ? MOON : SUN}<b>${di.night ? 'Ночь' : di.dusk ? 'Вечер' : di.dawn ? 'Рассвет' : 'День'}</b><span>${di.night ? 'до рассвета' : 'до ночи'} ${fmt(di.left)}</span>`;
    if (html !== lastClock) { clock.innerHTML = html; clock.classList.toggle('night', di.night); lastClock = html; }
    if (!wrap.classList.contains('mini') && !document.hidden) drawMap();
  }
  requestAnimationFrame(loop);
  try { if (localStorage.getItem('ng_rules_seen') !== '7') { setTimeout(showRules, 2500); localStorage.setItem('ng_rules_seen', '7'); } } catch { /* */ }
}

export function showRules() {
  let m = $('ngRules');
  if (m) { m.classList.remove('hidden'); return; }
  m = document.createElement('div'); m.id = 'ngRules';
  m.innerHTML = `<div class="ngCard">
    <div class="ngHead"><h3>Камень сердца · Вайп 2</h3><button class="x" title="Закрыть">✕</button></div>
    <div class="ngBody">
      <div class="ngItem"><i>◈</i><div><b>Обсидиан, Акрагний и 25 уровней базы</b><p>Карта увеличена в 1,75 раза, реки стали шире, появились пресные озёра и вдвое больше деревьев. В горах добывается <b>Обсидиан</b> (и 5 обсидиановых шахт + шанс во всех 3 уровнях выкопанных шахт). Из него — обсидиановые стены, ворота и склад (25 000), броня, кирки, топоры и мечи. В Горне выплавляется сплав <b>Акрагний</b> — сильнейшее снаряжение. База качается до 25 ур. (прокачка дороже на 15%, тритоний на 25% дешевле). Добавлена цинубиевая и флюритовая броня.</p></div></div>
      <div class="ngItem"><i>⚔</i><div><b>Генерал и Полководец</b><p><b>Генерал</b> призывает 3 мини-юнитов (не занимают лимит населения; павшие перерождаются через 60 с). <b>Полководец</b> — высокий воин в короне: пока стоит без приказа, приносит +100 золота каждые 2 минуты. Выбрасывание предметов и построек возвращает 50% ресурсов.</p></div></div>
      <div class="ngItem"><i>☢</i><div><b>Смертоносный час</b><p>За минуту до конца вайпа по центру появляется красный обратный отсчёт. Когда он заканчивается — снимаются все защиты баз и юнитов, расторгаются все миры и союзы, боссы перестают приходить, монумент даёт ×3 к добыче, и начинается часовая финальная битва. За разрушение чужого склада ресурсы идут прямо на ваши склады (лишнее — мешочками), а мешочки можно выделять рамкой. Кубки 1–3 мест хранятся в «Достижения → Особое».</p></div></div>
      <div class="ngItem"><i>◆</i><div><b>Цинубий и Флюрит</b><p>Две новые валюты — сплавы из тритония, их делают только в <b>Горне</b> (древний горн для сплава металлов, 3 уровня: ${BUILDINGS.forge_1.name}, ${BUILDINGS.forge_2.name}, ${BUILDINGS.forge_3.name}). 1 слиток — 3 / 2 / 1 мин. <b style="color:#ff6fb5">Флюрит</b>: 8 тритония. <b style="color:#5a9bff">Цинубий</b>: 4 тритония + 3 флюрита. <b style="color:#ff477e">Акурагней</b>: 5 тритония + 2 флюрита + 1 цинубий. Из них — флюритовые и цинубиевые кирки, топоры, мечи, броня и рюкзаки.</p></div></div>
      <div class="ngItem"><i>✦</i><div><b>Катапульта</b><p>Оборона → «Катапульта»: большая, бьёт навесом далеко (до ${BUILDINGS.catapult.range} бл., но не ближе ${CATAPULT.minRange}), перезарядка ${BUILDINGS.catapult.reload} с. Нужен 1 юнит-расчёт. Снаряды (верстак → Материалы): <b>горючий камень</b> (уголь + камень + порох) — удар и пожар на ${CATAPULT.fire.burn} с; <b>каменный снаряд</b> (100 камня) — 1 выстрел без огня. Юниты у пушки или катапульты ничего больше не делают и не отвечают на атаки, пока их не снимут кнопкой «Снять с орудия».</p></div></div>
      <div class="ngItem"><i>♜</i><div><b>Башня, балки, склады</b><p>Юниты взбираются на сторожевую башню по лестнице. Лучники стреляют с башни; мечники при нападении на базу спускаются, бьют врага и возвращаются наверх («Готов к бою» сохраняется). «Балка» ставится только в воду, верх — на уровне воды; на балки можно класть настил. Настил над рекой может опираться на берег/возвышенность любой высоты. Полные склады: юниты не бросают дело — ждут у базы, пока освободится место, и сами продолжают (придёт уведомление). Новые модели деревянного и каменного складов.</p></div></div>
      <div class="ngItem"><i>◈</i><div><b>Защита и трофеи</b><p>Защита базы и юнитов идёт только пока вы в игре: когда вы не в сети, защита работает, а её таймер стоит. В финальной битве трофеи получают 1, 2 и 3 места — они тоже переходят в следующий вайп.</p></div></div>
      <div class="ngItem"><i>☠</i><div><b>Боссы (0.15)</b><p>Время от времени без всякого отсчёта в диких местах (не ближе ${BOSS_SPAWN.minBaseDist} блоков к базам) появляется огромный босс — отметка на мини-карте. ${BOSS_ORDER.map(k => `<b>${BOSSES[k].name}</b> (${Math.round(BOSSES[k].hp / 1000)} тыс. HP): ${BOSSES[k].desc}`).join(' ')} Награду — золото, ресурсы, постройки и бинты — получает игрок, чей юнит (или баллиста) нанёс последний удар.</p></div></div>
      <div class="ngItem"><i>⚑</i><div><b>Финальный час вайпа</b><p>В момент вайпа мир не стирается: начинается финальная битва на ${FINAL.len / 60} минут, защиты баз и юнитов отключены. Погибший в ней (разрушен Камень Сердца) не может поставить новую базу ${FINAL.deathBan / 60} минут — даже с другого аккаунта. Последний выживший получает трофей «Победитель ${FINAL.wipeN} Вайпа»: он лежит в инвентаре, переходит в следующий вайп, а при разрушении вашего Камня достаётся разрушителю.</p></div></div>
      <div class="ngItem"><i>➶</i><div><b>Баллиста на колёсах</b><p>Мастерская → «${CARRIAGES.ballista.name}» (много железа). Точный выстрел по одной цели: юниты, тараны, баллисты, боссы. ${CARRIAGES.ballista.ballista.powder} пороха за выстрел, дальность ${CARRIAGES.ballista.ballista.range}. Едет в 1,5 раза медленнее железного тарана. В панели — «Указать цель».</p></div></div>
      <div class="ngItem"><i>✚</i><div><b>Бинты, шлёпанцы, строй</b><p>Бинт (верстак, ${ITEMS.bandage.cost.food} ягод) мгновенно и полностью лечит юнита — кнопка «Бинты» у выбранных. «${ITEMS.wicker_slippers.name}»: +${Math.round(ITEMS.wicker_slippers.speed * 100)}% к скорости, всего не больше ${ITEMS.wicker_slippers.max}. У отряда — «Запомнить строй» и «Построиться»: юниты возвращаются на свои места с тем же направлением. Юниты «Готов к бою» после боя сами возвращаются к работе или на свой пост. Выбранных юнитов можно переименовать в окне «Юниты». Настил можно класть и прямо на ровную землю. Если юнитов не осталось и призвать не на что — каждые 3 минуты у базы появляется новый. Разрушенный Камень = все юниты гибнут, старт с нуля под защитой.</p></div></div>
      <div class="ngItem"><i>△</i><div><b>Горы и горная лестница</b><p>На крутые склоны гор без лестницы не подняться — спуститься можно. «Горная лестница» (Строительство, 4 дерева и 1 камень за блок): кликните подножие, затем верх склона. Руды и камни, до которых без лестницы не добраться, убраны. Стены и заборы теперь можно ставить на склонах гор и до самой воды.</p></div></div>
      <div class="ngItem"><i>⚔</i><div><b>Шахты, вода, меч</b><p>Шахту начинают копать, когда она восстановилась хотя бы на 25%; выкопав её, юниты идут к другим целям или домой. В воду юниты не заходят. Рыбачить можно в реках, озёрах и на светлом мелководье у края карты — тёмно-синее за краем не вода. Новый тритониевый меч (урон 66).</p></div></div>
      <div class="ngItem"><i>❄</i><div><b>Сезоны</b><p>Карта поделена на четыре края — лето, осень, зима и весна, с плавными переходами между ними. Осенью листва жёлтая и багряная, зимой всё в снегу, у берегов лёд и идёт снег, весной деревья цветут. Это только внешний вид: на добычу, бой и стройку сезоны не влияют. Сезон под курсором виден рядом с координатами.</p></div></div>
      <div class="ngItem"><i>⇶</i><div><b>Тараны</b><p>Деревянный (${CARRIAGES.ram_wood.cost.wood} дерева, быстрый, ${CARRIAGES.ram_wood.ram.dmg} за удар), каменный (${CARRIAGES.ram_stone.cost.stone} камня, ${CARRIAGES.ram_stone.ram.dmg}) и железный (${CARRIAGES.ram_iron.cost.iron} железа, самый медленный, ${CARRIAGES.ram_iron.ram.dmg} — каменная стена за 5 ударов). Сначала таран строят, потом его поднимают ${RAM.minCrew}–8 юнитов (выберите их и ПКМ по тарану): чем больше носильщиков, тем быстрее. ПКМ тараном по вражеской постройке — разгон, удар, отскок и новый разгон за ${RAM.accel} с. После ${RAM.hits} ударов таран ломается. Носильщики не бьют юнитов, а враг, атакуя таран, убивает носильщиков.</p></div></div>
      <div class="ngItem"><i>⚙</i><div><b>Капкан</b><p>${BUILDINGS.trap.cost.iron} железа. Враг, наступивший в капкан, ${BUILDINGS.trap.trap.hold} с не может сдвинуться (таран тоже зажимает). Потом капкан ${BUILDINGS.trap.trap.rearm} с взводится.</p></div></div>
      <div class="ngItem"><i>☠</i><div><b>Трофеи</b><p>За разрушенные вражеские постройки — трофеи: флаги, черепа башен, щиты ворот, знамёна павших Камней. Они появляются в «Постройках в инвентаре» в цвете врага и ставятся у вас мгновенно.</p></div></div>
      <div class="ngItem"><i>◆</i><div><b>Осколки сердца</b><p>Каждые ${Math.round(SHARD.chunk * 100)}% урона по вражескому Камню сердца выбивают у него осколок (если есть — забирают его). Каждый осколок: +${Math.round(SHARD.gather * 100)}% добычи и +${Math.round(SHARD.dmg * 100)}% урона, до ${SHARD.max}. Разрушив базу, забираете все её осколки.</p></div></div>
      <div class="ngItem"><i>▲</i><div><b>Монумент</b><p>В центре карты стоит древний монумент. Простойте юнитами в его круге ${MONUMENT.capture} с без врагов — и все ваши юниты добывают на ${Math.round(MONUMENT.gather * 100)}% больше. В последние ${MONUMENT.finalDays} дня перед вайпом бонус ×${MONUMENT.finalMul}. Строить рядом с монументом нельзя.</p></div></div>
      <div class="ngItem"><i>${MOON}</i><div><b>День и ночь</b><p>Сутки длятся ${DAY.len / 60} минут, из них ${DAY.night / 60} — ночь. Ночью волки замечают юнитов в ${DAY.wolfAggro} раза дальше, кусают на ${Math.round((DAY.wolfDmg - 1) * 100)}% сильнее, а стай становится больше. Часы — слева сверху.</p></div></div>
      <div class="ngItem"><i>★</i><div><b>Звания юнитов</b><p>За победу над волком — 1 опыт, над вражеским юнитом — 3. Звания: ${RANKS.slice(1).map((x, i) => `${'★'.repeat(i + 1)} ${RANK_NAMES[i + 1]} (${x})`).join(', ')}. Каждая звезда: +${Math.round(RANK_DMG * 100)}% урона и +${Math.round(RANK_HP * 100)}% здоровья.</p></div></div>
      <div class="ngItem"><i>✚</i><div><b>Медпункт</b><p>Лечит ваших юнитов в радиусе ${BUILDINGS.medic.medic.radius} блоков: +${BUILDINGS.medic.medic.hps} HP в секунду, если их не били ${BUILDINGS.medic.medic.calm} с. Само по себе здоровье больше не восстанавливается.</p></div></div>
      <div class="ngItem"><i>⛯</i><div><b>Аванпосты</b><p>До ${OUTPOST.max} аванпостов (с ${BUILDINGS.outpost.lvl} ур. базы): вокруг каждого можно строить в половине радиуса базы. Улучшаются до 3 уровня, не ближе ${OUTPOST.minDist} блоков к чужим базам.</p></div></div>
      <div class="ngItem"><i>◈</i><div><b>Защита новичка</b><p>Новая база первые 3 часа под куполом — её и постройки вокруг атаковать нельзя. Юнитов в эти 3 часа тоже нельзя атаковать, пока они ближе 450 блоков к своей базе (дальше — можно). Под защитой нельзя разрушать чужие базы. Достроенный аванпост защищён 1 час. Свою шахту можно засыпать кнопкой «Засыпать шахту».</p></div></div>
      <div class="ngItem"><i>🕊</i><div><b>Мирные договоры</b><p>Окно «Игроки» → «Предложить мир». При мире юниты, пушки и шипы друг друга не трогают. Расторгнуть — не раньше чем через ${PEACE.minBreak / 60} мин, война начинается через ${PEACE.breakDelay / 60} мин. Там же меняется цвет фракции.</p></div></div>
      <div class="ngItem"><i>⚑</i><div><b>Шахты и настилы</b><p>У выкопанной шахты ставится флаг: если враги его разрушат — шахта исчезнет, но при падении базы шахта остаётся на карте. Есть три уровня кастомных шахт: обычная (3000 монет), ${BUILDINGS.mine_dig_2.name} (7000 монет, железа ${Math.round(1200 * 3100 / 1200)}) и ${BUILDINGS.mine_dig_3.name} (12000 монет, железа 4800) с повышенным шансом ценных руд. Настил без опор можно класть встык к стене — до ${SLAB_CHAIN} подряд. Пушки стреляют только с расчётом.</p></div></div>
      ${G.world && G.world.gen >= 2 ? '<div class="ngItem"><i>≈</i><div><b>Реки</b><p>В этом мире реки шире и без природных мостов — стройте свои мосты (до 140 блоков).</p></div></div>' : ''}
      <div class="ngItem"><i>⚒</i><div><b>Экономика быстрее</b><p>Добыча ≈ на 15% быстрее, бонус за совместную работу +15% (до ×1,75), в руки помещается 10 ресурсов вместо 8, переработка на складах ×1,25, саженцы растут быстрее, юниты ходят быстрее.</p></div></div>
      <div class="ngItem"><i>◎</i><div><b>Мини-карта и чат</b><p>Клик или перетаскивание по карте — перелёт камеры, клавиша <span class="kbd">M</span> сворачивает карту. Карту и чат можно перетаскивать за заголовок по экранной сетке привязки (двойной клик сбрасывает позицию).</p></div></div>
      <p class="sub">Это отдельный мир на отдельном сервере — основной мир не затрагивается.</p>
    </div></div>`;
  document.body.appendChild(m);
  const close = () => m.classList.add('hidden');
  m.querySelector('.x').onclick = close;
  m.addEventListener('pointerdown', (e) => { if (e.target === m) close(); });
}
