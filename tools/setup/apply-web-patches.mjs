// Все правки веб-версии «Камень сердца» сверх исходников из RAR.
// Применяется tools/setup/extract-game.mjs после распаковки; идемпотентно:
// если правка уже в файле — пропускается. Каждая пара old/new должна
// встречаться в файле ровно один раз (иначе патч падает с понятной ошибкой).
// Формат: { file, desc, pairs: [ [old, new], ... ] }
import { readFileSync, writeFileSync } from 'node:fs';

export const PATCHES = [
  // ---- бинты: общий кулдаун 3 с на игрока (сервер) ----
  {
    file: 'public/shared/data.js',
    desc: 'константа BANDAGE_CD',
    pairs: [[
      "export const HEAL_PER_FOOD = 5;       // HP за 1 ед. еды",
      "export const HEAL_PER_FOOD = 5;       // HP за 1 ед. еды\nexport const BANDAGE_CD = 3;          // общий кулдаун бинтов на игрока, с (не на юнита)",
    ]],
  },
  {
    file: 'server/game.js',
    desc: 'бинты: импорт BANDAGE_CD + кулдаун в cmdBandage',
    pairs: [
      [
        "  rotLocalToWorld, rotWorldToLocal, sanitizeName, SMELT, FUEL, HEAL_PER_FOOD, whRadius, nodeRes,",
        "  rotLocalToWorld, rotWorldToLocal, sanitizeName, SMELT, FUEL, HEAL_PER_FOOD, BANDAGE_CD, whRadius, nodeRes,",
      ],
      [
        "  cmdBandage(p, d) {\n    let have = p.inventory.bandage || 0;",
        "  cmdBandage(p, d) {\n    // общий кулдаун на игрока: бинты применяются не чаще BANDAGE_CD секунд, независимо от цели\n    const cdLeft = Math.ceil((p.bandageCd || 0) - this.time);\n    if (cdLeft > 0) return { ok: false, err: 'Бинты будут готовы через ' + cdLeft + ' с', cd: cdLeft };\n    let have = p.inventory.bandage || 0;",
      ],
      [
        "    p.stats.bandages = (p.stats.bandages || 0) + n;\n    p.dirtyMe = true; p.dirtySave = true;\n    return { ok: true, n, left: have };\n  }",
        "    p.stats.bandages = (p.stats.bandages || 0) + n;\n    p.dirtyMe = true; p.dirtySave = true;\n    if (n > 0) p.bandageCd = this.time + BANDAGE_CD;\n    return { ok: true, n, left: have, cd: n > 0 ? BANDAGE_CD : 0 };\n  }",
      ],
    ],
  },
  {
    file: 'public/js/hud.js',
    desc: 'бинты: таймер на кнопке',
    pairs: [
      [
        "  RES_ORDER, BASE_RES, SMELT, FUEL, HEAL_PER_FOOD, whRadius, buildRadius, nodeRes, CRAFT_RES, baseUpgradeTime, pickNeed, PICK_NEED_NAME, MINE_REGEN_ORE, MINE_ORE_NAME, OUTPOST, SLAB_CHAIN, PEACE, CATAPULT,",
        "  RES_ORDER, BASE_RES, SMELT, FUEL, HEAL_PER_FOOD, BANDAGE_CD, whRadius, buildRadius, nodeRes, CRAFT_RES, baseUpgradeTime, pickNeed, PICK_NEED_NAME, MINE_REGEN_ORE, MINE_ORE_NAME, OUTPOST, SLAB_CHAIN, PEACE, CATAPULT,",
      ],
      [
        "    this.uPick = new Set();\n    this.sqPick = new Set();",
        "    this.bandageReadyAt = 0;     // локальный таймер общего кулдауна бинтов (сервер — авторитет)\n    this.uPick = new Set();\n    this.sqPick = new Set();",
      ],
      [
        "  render(force) {\n    const now = performance.now();",
        "  render(force) {\n    const now = performance.now();\n    if (this.bandageReadyAt && Date.now() < this.bandageReadyAt) this.dirty = true;   // тикающий таймер на кнопке бинтов",
      ],
      [
        "      <button class=\"btn${bandN && hurt ? ' good' : ''}\" data-act=\"bandage\" title=\"Бинт мгновенно и полностью лечит одного раненого юнита (сначала самых раненых). Бинты делаются на верстаке: 1 бинт = 1000 ягод\">${ICONS.bandage}Бинты (${bandN})${hurt ? ' · ранено ' + hurt : ''}</button>",
        "      <button class=\"btn${bandN && hurt && !bandCd ? ' good' : ''}\" data-act=\"bandage\"${bandCd ? ' disabled' : ''} title=\"Бинт мгновенно и полностью лечит раненых юнитов (сначала самых раненых). Бинты делаются на верстаке: 1 бинт = 1000 ягод. Общий кулдаун ${BANDAGE_CD} с\">${ICONS.bandage}Бинты (${bandN})${bandCd ? ' · ' + bandCd + ' с' : hurt ? ' · ранено ' + hurt : ''}</button>",
      ],
      [
        "    const bandN = (G.me.inventory && G.me.inventory.bandage) || 0, hurt = units.filter(u => u.hp < u.maxHp).length;",
        "    const bandN = (G.me.inventory && G.me.inventory.bandage) || 0, hurt = units.filter(u => u.hp < u.maxHp).length;\n    const bandCd = Math.max(0, Math.ceil(((this.bandageReadyAt || 0) - Date.now()) / 1000));",
      ],
      [
        "      case 'bandage': {\n        if (!ids.length) return this.toast('Выберите юнитов', 'warn');\n        const r = res(await emit('cmd:bandage', { units: ids }));\n        if (r.ok) { audio.play('spawn'); this.toast('Перевязано юнитов: ' + r.n + ' (бинтов осталось: ' + r.left + ')', 'good'); }\n        return;\n      }",
        "      case 'bandage': {\n        if (!ids.length) return this.toast('Выберите юнитов', 'warn');\n        const cdNow = Math.ceil(((this.bandageReadyAt || 0) - Date.now()) / 1000);\n        if (cdNow > 0) return this.toast('Бинты будут готовы через ' + cdNow + ' с', 'warn');\n        const r = res(await emit('cmd:bandage', { units: ids }));\n        if (r.ok) {\n          audio.play('spawn');\n          this.bandageReadyAt = Date.now() + (r.cd || BANDAGE_CD) * 1000;\n          this.toast('Перевязано юнитов: ' + r.n + ' (бинтов осталось: ' + r.left + ')', 'good');\n        } else if (r.cd) this.bandageReadyAt = Date.now() + r.cd * 1000;\n        this.markDirty();\n        return;\n      }",
      ],
    ],
  },
  // ---- «Готов к бою» для расчёта орудий + закрепление на посту ----
  {
    file: 'server/game.js',
    desc: 'cmdGuard для расчёта; defend не уводит закреплённых; cmdPin/cmdPinB; фильтры закрепления в move/attack/home; сериализация pn; сброс при разрушении',
    pairs: [
      [
        "    for (const u of this.orderable(p, d.units, false)) { u.guard = on; if (u.task.type === 'idle' || !u.post) { u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; } u.metaDirty = true; if (!on) u.resume = null; }\n    p.dirtySave = true;\n    return { ok: true };\n  }",
        "    // расчёт пушки/катапульты тоже входит: «Готов к бою» на посту — орудие стреляет, юнит не уходит\n    for (const u of this.orderable(p, d.units, false, true)) { u.guard = on; if (u.task.type === 'idle' || u.task.type === 'crew' || !u.post) { u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; } u.metaDirty = true; if (!on) u.resume = null; }\n    p.dirtySave = true;\n    return { ok: true };\n  }\n  // закрепление юнитов на посту: игнорируют приказы движения/атаки в другое место,\n  // снимаются только явной командой («Открепить», «Открепить расчёт», «Снять с орудия»)\n  cmdPin(p, d) {\n    const on = !!d.on;\n    let n = 0;\n    if (d.id !== undefined) {   // закрепить расчёт постройки (пушка/катапульта)\n      const b = this.buildings.get(Number(d.id));\n      if (!b || b.owner !== p.uid) return { ok: false, err: 'Постройка не найдена' };\n      if (b.crew) { const u = this.units.get(b.crew); if (u) { this.setPinned(u, on); n++; } }\n      p.dirtySave = true;\n      return { ok: true, n };\n    }\n    for (const u of this.orderable(p, d.units, false, true)) { this.setPinned(u, on); n++; }\n    p.dirtySave = true;\n    return { ok: true, n };\n  }\n  setPinned(u, on) {\n    u.pinned = on; u.metaDirty = true;\n    if (on) { if (u.task.type === 'idle' || u.task.type === 'crew' || u.elevated > 0) { u.post = [u.x, u.z]; u.postRot = u.rot; u.postDeck = u.elevated === -1; } }\n    else u.resume = null;\n  }",
      ],
      [
        "    if (!e.guard || e.inC || !this.units.has(a.id) || a.inC || a.owner === e.owner || this.atPeace(a.owner, e.owner)) return;",
        "    if (!e.guard || e.inC || e.pinned || !this.units.has(a.id) || a.inC || a.owner === e.owner || this.atPeace(a.owner, e.owner)) return;   // закреплённые не покидают пост",
      ],
      [
        "    on('cmd:guard', this.cmdGuard);",
        "    on('cmd:guard', this.cmdGuard);\n    on('cmd:pin', this.cmdPin);",
      ],
      [
        "  cmdMove(p, d) {\n    const us = this.orderable(p, d.units);\n    const x = Number(d.x), z = Number(d.z);\n    if (!isFinite(x) || !isFinite(z)) return { ok: false };",
        "  cmdMove(p, d) {\n    // закреплённые остаются на посту; не закреплённый расчёт орудия по-прежнему занят только орудием\n    const allM = this.orderable(p, d.units, false, true);\n    let pinnedN = 0;\n    const us = allM.filter(u => { if (u.pinned) { pinnedN++; return false; } return u.task.type !== 'crew'; });\n    const x = Number(d.x), z = Number(d.z);\n    if (!isFinite(x) || !isFinite(z)) return { ok: false };\n    if (!us.length && pinnedN) return { ok: false, err: 'Все выбранные юниты закреплены на постах' };\n    if (pinnedN) this.notify(p.uid, 'Закреплённые юниты остаются на посту (пропущено: ' + pinnedN + ')', 'info');",
      ],
      [
        "  cmdAttack(p, d) {\n    const us = this.orderable(p, d.units);\n    if (!Array.isArray(d.targets)) return { ok: false };",
        "  cmdAttack(p, d) {\n    const allA = this.orderable(p, d.units, false, true);\n    let pinnedN = 0;\n    const us = allA.filter(u => { if (u.pinned) { pinnedN++; return false; } return u.task.type !== 'crew'; });   // закреплённые остаются на посту\n    if (!Array.isArray(d.targets)) return { ok: false };\n    if (!us.length && pinnedN) return { ok: false, err: 'Все выбранные юниты закреплены на постах' };\n    if (pinnedN) this.notify(p.uid, 'Закреплённые юниты остаются на посту (пропущено: ' + pinnedN + ')', 'info');",
      ],
      [
        "  cmdHome(p, d) {\n    const b = this.base(p);\n    if (!b) return { ok: false, err: 'Нет базы' };\n    const us = this.orderable(p, d.units);",
        "  cmdHome(p, d) {\n    const b = this.base(p);\n    if (!b) return { ok: false, err: 'Нет базы' };\n    const allH = this.orderable(p, d.units, false, true);\n    let pinnedN = 0;\n    const us = allH.filter(u => { if (u.pinned) { pinnedN++; return false; } return u.task.type !== 'crew'; });\n    if (!us.length && pinnedN) return { ok: false, err: 'Все выбранные юниты закреплены на постах' };",
      ],
      [
        "      hand: null, armor: null, pack: null, feet: null, bag: emptyRes(), bagN: 0, guard: false, post: [x, z], dropTo: null,",
        "      hand: null, armor: null, pack: null, feet: null, bag: emptyRes(), bagN: 0, guard: false, pinned: false, post: [x, z], dropTo: null,",
      ],
      [
        "        bag: u.bag, guard: u.guard, post: u.post, pr: u.postRot,",
        "        bag: u.bag, guard: u.guard, pn: u.pinned ? 1 : 0, post: u.post, pr: u.postRot,",
      ],
      [
        "      nu.bag = Object.assign(emptyRes(), u.bag || {}); nu.bagN = sumObj(nu.bag); nu.guard = !!u.guard; nu.post = u.post || [u.x, u.z]; nu.postDeck = !!u.postDeck; nu.dropTo = u.dropTo || null;",
        "      nu.bag = Object.assign(emptyRes(), u.bag || {}); nu.bagN = sumObj(nu.bag); nu.guard = !!u.guard; nu.pinned = !!u.pn; nu.post = u.post || [u.x, u.z]; nu.postDeck = !!u.postDeck; nu.dropTo = u.dropTo || null;",
      ],
      [
        "      brn: u.burnUntil > this.time ? Math.round((u.burnUntil - this.time) * 10) / 10 : 0, tw: u.postTower || 0\n    };",
        "      brn: u.burnUntil > this.time ? Math.round((u.burnUntil - this.time) * 10) / 10 : 0, tw: u.postTower || 0, pn: u.pinned ? 1 : 0\n    };",
      ],
      [
        "    if (b.crew) { const u = this.units.get(b.crew); if (u && u.task.type === 'crew') this.setTask(u, { type: 'idle' }); }",
        "    if (b.crew) { const u = this.units.get(b.crew); if (u && u.task.type === 'crew') this.setTask(u, { type: 'idle' }); if (u) { u.pinned = false; u.metaDirty = true; } }   // постройка разрушена — закрепление сброшено",
      ],
    ],
  },
  {
    file: 'public/js/icons.js',
    desc: 'иконка pin (замок)',
    pairs: [[
      "  shield: S('<path d=\"M12 2l8 3v6c0 5.5-3.5 9.5-8 11-4.5-1.5-8-5.5-8-11V5z\" fill=\"currentColor\"/><path d=\"M12 5v14\" stroke=\"rgba(0,0,0,.25)\" stroke-width=\"2\"/>'),",
      "  shield: S('<path d=\"M12 2l8 3v6c0 5.5-3.5 9.5-8 11-4.5-1.5-8-5.5-8-11V5z\" fill=\"currentColor\"/><path d=\"M12 5v14\" stroke=\"rgba(0,0,0,.25)\" stroke-width=\"2\"/>'),\n  pin: S('<rect x=\"5\" y=\"10\" width=\"14\" height=\"10\" rx=\"2\" fill=\"currentColor\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"/>'),",
    ]],
  },
  {
    file: 'public/js/hud.js',
    desc: 'кнопки «Закрепить» (отряд и расчёт постройки), строка «Закреплён» в карточке',
    pairs: [
      [
        "      <button class=\"btn${guardAll ? ' on' : ''}\" data-act=\"guard\">${ICONS.shield}Готов к бою</button>",
        "      <button class=\"btn${guardAll ? ' on' : ''}\" data-act=\"guard\">${ICONS.shield}Готов к бою</button>\n      <button class=\"btn${pinnedAll ? ' on' : ''}\" data-act=\"pin\" title=\"Закреплённые юниты остаются на посту: приказы «идти» и «атаковать в другое место» они игнорируют. Снимается кнопкой «Открепить» или «Снять с орудия»\">${ICONS.pin}${pinnedAll ? 'Открепить' : 'Закрепить'}</button>",
      ],
      [
        "    const guardAll = units.every(u => u.guard);",
        "    const guardAll = units.every(u => u.guard);\n    const pinnedAll = units.every(u => u.pinned);",
      ],
      [
        "      case 'guard': { const on = !ids.every(id => G.units.get(id).guard); res(await emit('cmd:guard', { units: ids, on })); if (on) this.toast('Режим «Готов к бою»: юниты защищают позицию и базу даже офлайн', 'info'); return; }",
        "      case 'guard': { const on = !ids.every(id => G.units.get(id).guard); res(await emit('cmd:guard', { units: ids, on })); if (on) this.toast('Режим «Готов к бою»: юниты защищают позицию и базу даже офлайн', 'info'); return; }\n      case 'pin': { const on = !ids.every(id => G.units.get(id).pinned); res(await emit('cmd:pin', { units: ids, on })); if (on) this.toast('Юниты закреплены на постах — приказы движения и атаки в другое место игнорируются', 'info'); this.markDirty(); return; }\n      case 'pinB': { const r = res(await emit('cmd:pin', { id: Number(d.id), on: d.on !== '0' })); if (r.ok) this.markDirty(); return; }",
      ],
      [
        "        <div class=\"stat\"><span>Сдаёт в</span><b>${dropName}</b></div>\n        ${this.unitShieldMs(u) > 0 ? `<div class=\"stat\" title=\"Других игроков урон не проходит, пока юнит ближе ${SHIELD.unitRange} блоков к своей базе\"><span>Под защитой</span><b style=\"color:#8fd3ff\">${hms(this.unitShieldMs(u))}</b></div>` : ''}",
        "        <div class=\"stat\"><span>Сдаёт в</span><b>${dropName}</b></div>\n        ${u.pinned ? `<div class=\"stat\" title=\"Закреплён на посту: приказы движения и атаки в другое место игнорируются\"><span>Пост</span><b style=\"color:#7fd6ff\">Закреплён</b></div>` : ''}\n        ${this.unitShieldMs(u) > 0 ? `<div class=\"stat\" title=\"Других игроков урон не проходит, пока юнит ближе ${SHIELD.unitRange} блоков к своей базе\"><span>Под защитой</span><b style=\"color:#8fd3ff\">${hms(this.unitShieldMs(u))}</b></div>` : ''}",
      ],
      [
        "      if ((b.type === 'cannon' || b.type === 'catapult') && b.built) cmds.push(`<button class=\"btn\" data-act=\"crew\">${ICONS.crew}Назначить расчёт</button>`);",
        "      if ((b.type === 'cannon' || b.type === 'catapult') && b.built) cmds.push(`<button class=\"btn\" data-act=\"crew\">${ICONS.crew}Назначить расчёт</button>`);\n      if ((b.type === 'cannon' || b.type === 'catapult') && b.built && b.crew) { const cu = G.units.get(b.crew); cmds.push(`<button class=\"btn${cu && cu.pinned ? ' on' : ''}\" data-act=\"pinB\" data-id=\"${b.id}\" data-on=\"${cu && cu.pinned ? '0' : '1'}\" title=\"Закреплённый расчёт остаётся у орудия и игнорирует приказы движения\">${ICONS.pin}${cu && cu.pinned ? 'Открепить расчёт' : 'Закрепить расчёт'}</button>`); }",
      ],
    ],
  },
  {
    file: 'public/js/entities.js',
    desc: 'мета pinned + маркер над головой',
    pairs: [
      [
        "    Object.assign(u, { xp: d.xp || 0, rank: d.rank || 0, name: d.name, hand: d.hand, armor: d.armor, pack: d.pack, feet: d.feet, bk: d.bk, enr: d.enr, guard: d.guard, hp: d.hp, maxHp: d.maxHp, bagN: d.bagN, bagCap: d.bagCap, inC: d.inC, seat: d.seat, dropTo: d.dropTo, st: d.st, y: d.y || 0, held: d.held || 0 });",
        "    Object.assign(u, { xp: d.xp || 0, rank: d.rank || 0, name: d.name, hand: d.hand, armor: d.armor, pack: d.pack, feet: d.feet, bk: d.bk, enr: d.enr, guard: d.guard, pinned: !!d.pn, hp: d.hp, maxHp: d.maxHp, bagN: d.bagN, bagCap: d.bagCap, inC: d.inC, seat: d.seat, dropTo: d.dropTo, st: d.st, y: d.y || 0, held: d.held || 0 });",
      ],
      [
        "        if (u.guard && u.owner === G.uid) { ctx.fillStyle = '#f2c24a'; ctx.fillRect(p[0] - w / 2 - 6, p[1] - 6, 4, 6); }",
        "        if (u.guard && u.owner === G.uid) { ctx.fillStyle = '#f2c24a'; ctx.fillRect(p[0] - w / 2 - 6, p[1] - 6, 4, 6); }\n        if (u.pinned && u.owner === G.uid) { ctx.fillStyle = '#7fd6ff'; ctx.fillRect(p[0] - w / 2 - 11, p[1] - 6, 4, 6); }   // закреплён на посту",
      ],
    ],
  },
];

// Применяет все патчи; возвращает список фактически применённых описаний.
export function applyWebPatches(repo) {
  const applied = [];
  for (const patch of PATCHES) {
    const path = repo + '/' + patch.file;
    let src = readFileSync(path, 'utf8');
    let changed = false;
    for (const [oldStr, newStr] of patch.pairs) {
      if (src.includes(newStr)) continue;   // уже применено (идемпотентность)
      const n = src.split(oldStr).length - 1;
      if (n !== 1) throw new Error(`Патч «${patch.desc}» для ${patch.file}: фрагмент найден ${n} раз (ожидался 1):\n${oldStr.slice(0, 120)}...`);
      src = src.replace(oldStr, newStr);
      changed = true;
    }
    if (changed) { writeFileSync(path, src); applied.push(patch.desc); }
  }
  return applied;
}
