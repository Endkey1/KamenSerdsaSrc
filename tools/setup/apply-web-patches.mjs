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
  // ---- Проблема 1: сквозь стены (радиус-чувствительные прямые пути + безопасный выход из застревания) ----
  {
    file: 'server/pathcore.js',
    desc: 'lineClear/findPath/solve: допуск под радиус юнита',
    pairs: [
      [
        "  lineClear(x1, z1, x2, z2) {",
        "  lineClear(x1, z1, x2, z2, pad = 0.45) {",
      ],
      [
        "      if (!this.passable(x + 0.45, z) || !this.passable(x - 0.45, z) || !this.passable(x, z + 0.45) || !this.passable(x, z - 0.45)) return false;",
        "      if (!this.passable(x + pad, z) || !this.passable(x - pad, z) || !this.passable(x, z + pad) || !this.passable(x, z - pad)) return false;",
      ],
      [
        "  findPath(sx, sz, gx, gz, stopR = 0, maxExpand = 24000) {",
        "  findPath(sx, sz, gx, gz, stopR = 0, maxExpand = 24000, pad = 0.45) {",
      ],
      [
        "      while (j > i && !this.lineClear(anchor[0], anchor[1], pts[j][0], pts[j][1])) j--;",
        "      while (j > i && !this.lineClear(anchor[0], anchor[1], pts[j][0], pts[j][1], pad)) j--;",
      ],
      [
        "    const r = this.findPath(q.sx, q.sz, q.gx, q.gz, q.stopR, reach ? 400000 : (q.maxExpand || 30000));",
        "    const r = this.findPath(q.sx, q.sz, q.gx, q.gz, q.stopR, reach ? 400000 : (q.maxExpand || 30000), q.pad || 0.45);",
      ],
    ],
  },
  {
    file: 'server/game.js',
    desc: 'Проблема 1: прямой путь и обход с радиусом; безопасный выход из застревания (только в реально свободную клетку); pad в очередь путей',
    pairs: [
      [
        "  unitCollR(u) { return Math.min(0.85, UNIT_RADIUS * u.scale); }",
        "  unitCollR(u) { return Math.min(0.85, UNIT_RADIUS * u.scale); }\n  // допуск сглаживания/прямых путей под радиус конкретного едока (юнит или повозка)\n  padOf(e) { return e.cls !== undefined ? Math.max(0.45, this.unitCollR(e)) : 1.05; }",
      ],
      [
        "    if (d < 24 && this.nav.lineClear(u.x, u.z, x, z) && this.nav.passable(x, z)) { u.path = [[x, z]]; return; }",
        "    if (d < 24 && this.nav.lineClear(u.x, u.z, x, z, Math.max(0.45, this.unitCollR(u))) && this.nav.passable(x, z)) { u.path = [[x, z]]; return; }",
      ],
      [
        "      else if (this.collides(e.x, e.z, r, e) && (e.elevated === -1 ? this.deck.walkable(nx, nz) : this.nav.walkOk(nx, nz))) { e.x = nx; e.z = nz; } // выход из застревания",
        "      else if (this.collides(e.x, e.z, r, e)) {\n      // выход из застревания: только в реально свободное место (построения учитываются),\n      // иначе «по terrain» сквозь стены\n      if (e.elevated === -1) { if (this.deck.walkR(nx, nz, r * 0.8)) { e.x = nx; e.z = nz; } }\n      else { const np = this.nav.nearestPassable(e.x, e.z, 6); if (np && !this.collides(np[0], np[1], r, e)) { e.x = np[0]; e.z = np[1]; } }\n    }",
      ],
      [
        "      if (this.collides(x, z, r, e) || !this.nav.lineClear(e.x, e.z, x, z)) continue;",
        "      if (this.collides(x, z, r, e) || !this.nav.lineClear(e.x, e.z, x, z, Math.max(0.45, r))) continue;",
      ],
      [
        "        if (dist(e.x, e.z, pts[i][0], pts[i][1]) < 50 && nav.lineClear(e.x, e.z, pts[i][0], pts[i][1])) { k = i; break; }",
        "        if (dist(e.x, e.z, pts[i][0], pts[i][1]) < 50 && nav.lineClear(e.x, e.z, pts[i][0], pts[i][1], this.padOf(e))) { k = i; break; }",
      ],
      [
        "        const P = S.findPending(e);\n        if (P) { P.followers.push(e); e._preq = P.q.id; continue; }\n        const q = { id: S.seq++, sx: e.x, sz: e.z, gx: e.goal.x, gz: e.goal.z, stopR: e.goal.r, ver: this.nav.ver[0], maxExpand: e.passengers ? 40000 : 30000 };",
        "        const P = S.findPending(e);\n        if (P && Math.abs((P.q.pad || 0.45) - this.padOf(e)) < 0.05) { P.followers.push(e); e._preq = P.q.id; continue; }\n        const q = { id: S.seq++, sx: e.x, sz: e.z, gx: e.goal.x, gz: e.goal.z, stopR: e.goal.r, pad: this.padOf(e), ver: this.nav.ver[0], maxExpand: e.passengers ? 40000 : 30000 };",
      ],
      [
        "        const r = this.nav.findPath(e.x, e.z, e.goal.x, e.goal.z, e.goal.r, e.passengers ? 30000 : far ? 20000 : 7000);",
        "        const r = this.nav.findPath(e.x, e.z, e.goal.x, e.goal.z, e.goal.r, e.passengers ? 30000 : far ? 20000 : 7000, this.padOf(e));",
      ],
    ],
  },
  // ---- Проблема 1 (автоатака) + Проблема 3 (без шторма перепланирований) ----
  {
    file: 'server/game.js',
    desc: 'автоатака: недостижимая цель — бить блокирующую стену или держать позицию; путь «как можно ближе» не зацикливается',
    pairs: [
      [
        "      if (!u.goal || dist(u.goal.x, u.goal.z, gx, gz) > Math.max(2.5, d * 0.3) || (!u.pathWait && u.path && u.pi >= u.path.length)) this.moveTo(u, gx, gz, stop, tgtDeck);\n      this.followPath(u, speed, dt, r);\n    }\n  }",
        "      const holdOk = this.time >= (t.holdT || 0);   // в окне удержания не перезаказываем путь: unreach-конец должен дойти до проверки ниже\n      if ((!u.goal && holdOk) || (u.goal && dist(u.goal.x, u.goal.z, gx, gz) > Math.max(2.5, d * 0.3)) || (!u.pathWait && u.path && u.pi >= u.path.length && holdOk && !u.unreach)) this.moveTo(u, gx, gz, stop, tgtDeck);\n      if (this.followPath(u, speed, dt, r) && this.distTo(u, e) > range && holdOk) {\n        // путь закончился, а цель всё ещё вне досягаемости (за стеной/в кармане): атакуем блокирующую\n        // вражескую постройку на линии либо держим осадное положение — без шторма перепланирований\n        t.holdT = this.time + 2;\n        const blk = this.firstBlocker(u, e);\n        if (blk && !(t.cur.t === 'b' && t.cur.id === blk.id)) {\n          t.cur = { t: 'b', id: blk.id };\n          if (g && !g.targets.some(x => x.t === 'b' && x.id === blk.id)) { g.targets.unshift(t.cur); g.foes.add(blk.owner); }\n        }\n        u.goal = null; u.path = null; u.unreach = false; u.st = ST.IDLE;\n      }\n      if (t.cur.t === 'b' && !u.goal && this.distTo(u, e) > range) this.stepToward(u, e.x, e.z, speed, dt, r);   // дожимаем к постройке: допуск прихода пути (goal.r+0.6) шире радиуса атаки\n    }\n  }\n  // первая вражеская постройка, перекрывающая линию к цели (стена/ворота на пути)\n  firstBlocker(u, e) {\n    const dx = e.x - u.x, dz = e.z - u.z;\n    const len = Math.hypot(dx, dz);\n    if (len < 1.5) return null;\n    const steps = Math.min(48, Math.ceil(len / 1.2));\n    for (let s = 1; s <= steps; s++) {\n      const x = u.x + dx * s / steps, z = u.z + dz * s / steps;\n      this.obs.query(x, z, 0.4, this.tmp2);\n      for (const o of this.tmp2) {\n        if (!o.type || o.owner === undefined || o.owner === u.owner || LINEAR.has(o.type)) continue;\n        if (!this.blocks(o)) continue;\n        if (this.distToB(o, x, z) >= 0.7) continue;\n        if (this.atPeace(u.owner, o.owner) || this.shieldLeft(o) > 0) continue;\n        return o;\n      }\n    }\n    return null;\n  }",
      ],
      [
        "    if (e.pi >= e.path.length) {\n      const d = dist(e.x, e.z, e.goal.x, e.goal.z);\n      if (d <= e.goal.r + 0.6 || e.path.length === 0) return true;",
        "    if (e.pi >= e.path.length) {\n      const d = dist(e.x, e.z, e.goal.x, e.goal.z);\n      if (d <= e.goal.r + 0.6 || e.path.length === 0) return true;\n      if (e.unreach) { e.unreach = false; return true; }   // путь лучший из возможных — не молотим перепланированиями в упор",
      ],
    ],
  },
  // ---- Проблема 2: стройка резервирует площадь с момента размещения ----
  {
    file: 'server/game.js',
    desc: 'резерв площади стройки (navWant) + запрет установки, пока на месте юниты',
    pairs: [
      [
        "  shouldBlockDeck(b) {\n    if (b.ey === undefined) return false;\n    const d = BUILDINGS[b.type];\n    if (!d || d.passable) return false;\n    if (d.gate && b.open) return false;\n    return true;\n  }",
        "  shouldBlockDeck(b) {\n    if (b.ey === undefined) return false;\n    const d = BUILDINGS[b.type];\n    if (!d || d.passable) return false;\n    if (d.gate && b.open) return false;\n    return true;\n  }\n  // постройки, занимающие навсетку сразу при размещении (резерв площади стройки),\n  // а не только после достройки: blocks() остаётся боевым правилом (недострой — не цель)\n  navWant(b) {\n    if (LINEAR.has(b.type) || isDigMine(b.type)) return false;\n    if (b.ey !== undefined || b.sup !== undefined || b.chain) return false;\n    const d = BUILDINGS[b.type];\n    if (!d) return false;\n    if (d.passable || d.legless) return false;\n    if (d.gate && b.open) return false;\n    return true;\n  }",
      ],
      [
        "    if (this.blocks(b)) { this.navApply(b, 1); this.pushUnitsOut(b); }",
        "    if (this.navWant(b)) { this.navApply(b, 1); this.pushUnitsOut(b); }   // резерв площади с момента размещения",
      ],
      [
        "  refreshBuildingNav(b) {\n    const want = this.blocks(b);",
        "  refreshBuildingNav(b) {\n    const want = this.navWant(b);   // резерв держится и на стройке; снятие — только для проходных (открытые ворота, платформы)",
      ],
      [
        "    const isDeck = !!def.deck, isLadder = type === 'ladder';",
        "    // стройка с момента размещения резервирует площадь: пока на ней стоят юниты — размещение запрещено\n    if (info.ey === undefined && !CARRIAGES[type]) {\n      const wb = { type, ey: undefined, sup: undefined, chain: undefined, open: false };\n      if (this.navWant(wb)) {\n        for (const u of this.units.values()) {\n          if (u.inC || u.elevated) continue;\n          if (u.owner === WILD) continue;   // дикие уйдут сами: резерв их вытолкнет\n          if (shape.shape === 'rect') {\n            const [lx, lz] = rotWorldToLocal(u.x - x, u.z - z, rot);\n            if (Math.abs(lx) <= shape.w / 2 + 0.35 && Math.abs(lz) <= shape.d / 2 + 0.35) return 'На месте стройки стоят юниты — уведите их и попробуйте снова';\n          } else if (dist(u.x, u.z, x, z) < shape.r + 0.5) return 'На месте стройки стоят юниты — уведите их и попробуйте снова';\n        }\n      }\n    }\n    const isDeck = !!def.deck, isLadder = type === 'ladder';",
      ],
      [
        "        if (dd < 1.2 || (isDig && dd < 3)) {",
        "        if (dd < 1.2 || (isDig && dd < 3) || (u.pathPart && dd < 3.2)) {   // у зарезервированной стройки строим с периметра",
      ],
    ],
  },
  // ---- Пр.1/Пр.3: цель в зоне достижимости и по прямой свободно — путь к ТОЧКЕ цели.
  // Иначе A* при CELL=2 возвращает центр стартовой клетки (goalR поглощает клетку) и юнит
  // ходит кругами рядом с целью (стена в упор), не входя в радиус атаки ----
  {
    file: 'server/pathcore.js',
    desc: 'pathcore: короткий путь к точке цели в зоне достижимости (goalR поглощает клетку при CELL=2)',
    pairs: [[
      "    const goalR = Math.max(stopR, 0.01) + CELL * 0.8;\n    const goalR2 = goalR * goalR;",
      "    const goalR = Math.max(stopR, 0.01) + CELL * 0.8;\n    const goalR2 = goalR * goalR;\n    // старт в зоне достижимости цели и по прямой свободно (клеточный уровень, pad=0: ±pad-пробы\n    // у конечной точки ложно отклоняют линию при goal в упор) — идём в ТОЧКУ цели, а не в центр клетки\n    if ((sx - gx) * (sx - gx) + (sz - gz) * (sz - gz) <= goalR2 && this.lineClear(sx, sz, gx, gz, 0)) {\n      return { pts: [[gx, gz]], complete: true, expanded: 0 };\n    }",
    ]],
  },
  // ==================== Шаг 7: территории (задачник, п.1–9) ====================
  // ---- конфиг + чистая функция правил (одна и та же на сервере и клиенте, п.6) ----
  {
    file: 'public/shared/data.js',
    desc: 'территории: конфиг TERR + чистая territoryErr (правила 2a–2c задачника)',
    pairs: [[
      "export const BASE_MIN_DIST = 100;",
      "export const BASE_MIN_DIST = 100;\n\n// ==== Территории: влияние от построек и ядра; зоны НЕ эксклюзивные (задачник шаг 7) ====\nexport const TERR = {\n  R_BUILD: 40,        // зона влияния обычной построенной постройки\n  R_BUILD_CORE: 120,  // зона влияния ядра на 1 ур. (растёт +10/ур. как buildRadius)\n  R_BAN: 30,          // буфер: вся площадь не ближе R_BAN к вражеской постройке/ядру\n  R_CORE: 60,         // защищённая зона ядра (базы); строить внутри могут владелец и союзники\n  CORE_CAP: 0.45,     // R_core не больше этой доли дистанции до ближайшего чужого ядра\n  MIN_BASE_DIST: 130, // мин. дистанция НОВЫХ баз (2*R_core + запас); существующие не трогает\n  MAX_LVL: 25,        // макс. уровень базы: дистанция новых баз считается по зонам этого уровня\n};\n\n// Чистая проверка территории: samples — [x,z,...] углы+грани пятна; mine — зоны влияния\n// своих/союзных построек {x,z,r}; foes — вражеские {x,z,r,coreR} (coreR>0 только у ядра,\n// уже урезанный по CORE_CAP). Возвращает null или строку-причину отказа.\nexport function territoryErr(samples, mine, foes) {\n  // сначала конкретные запреты (2b/2c) — они понятнее «вне территории» (2a)\n  for (const f of foes) {\n    let inside = false, banned = false;\n    for (let k = 0; k < samples.length; k += 2) {\n      const dx = samples[k] - f.x, dz = samples[k + 1] - f.z;\n      const d = Math.sqrt(dx * dx + dz * dz);\n      if (f.coreR > 0 && d < f.coreR) { inside = true; break; }\n      if (d - f.r < TERR.R_BAN) banned = true;\n    }\n    if (inside) return 'В защищённой зоне чужого ядра';\n    if (banned) return 'Слишком близко к вражеской постройке (буфер ' + TERR.R_BAN + ' бл.)';\n  }\n  let ok = false;\n  for (let i = 0; i < mine.length && !ok; i++) {\n    const z = mine[i];\n    for (let k = 0; k < samples.length; k += 2) {\n      if ((samples[k] - z.x) * (samples[k] - z.x) + (samples[k + 1] - z.z) * (samples[k + 1] - z.z) <= z.r * z.r) { ok = true; break; }\n    }\n  }\n  if (!ok) return 'Вне вашей территории — стройте рядом со своими постройками или ядром';\n  return null;\n}",
    ]],
  },
  // ---- сервер: импорт ----
  {
    file: 'server/game.js',
    desc: 'территории: импорт TERR/territoryErr',
    pairs: [[
      "  BOSSES, BOSS_SPAWN, BOSS_ORDER, BOSS_SCALE, isBoss, FINAL, WIN_TROPHY, RESPAWN, SLIPPERS_MAX, isBallista, FINAL_PLACES, CATAPULT, PILE_TOP\n} from '../public/shared/data.js';",
      "  BOSSES, BOSS_SPAWN, BOSS_ORDER, BOSS_SCALE, isBoss, FINAL, WIN_TROPHY, RESPAWN, SLIPPERS_MAX, isBallista, FINAL_PLACES, CATAPULT, PILE_TOP,\n  TERR, territoryErr\n} from '../public/shared/data.js';",
    ]],
  },
  // ---- сервер: alliesOf/territoryZones/canPlaceTerritory/terrInfo (п.1,3,5,9) ----
  {
    file: 'server/game.js',
    desc: 'территории: alliesOf/territoryZones/canPlaceTerritory/terrInfo',
    pairs: [[
      "  buildZones(p) {\n    const base = this.base(p); if (!base) return [];\n    const r = buildRadius(base.level), rw = whRadius(base.level);\n    const out = [{ x: base.x, z: base.z, r, rw }];\n    for (const b of this.outpostsOf(p)) if (b.built) out.push({ x: b.x, z: b.z, r: Math.round(r / 2), rw: Math.round(rw / 2), id: b.id });\n    return out;\n  }",
      "  buildZones(p) {\n    const base = this.base(p); if (!base) return [];\n    const r = buildRadius(base.level), rw = whRadius(base.level);\n    const out = [{ x: base.x, z: base.z, r, rw }];\n    for (const b of this.outpostsOf(p)) if (b.built) out.push({ x: b.x, z: b.z, r: Math.round(r / 2), rw: Math.round(rw / 2), id: b.id });\n    return out;\n  }\n  // ---- территории (задачник шаг 7): влияние от построек и ядра ----\n  alliesOf(uid) {\n    const g = this.groupOf(uid);\n    return new Set(g && g.members.length ? g.members : [uid]);\n  }\n  territoryZones(p) {\n    const allies = this.alliesOf(p.uid);\n    const mine = [], foes = [];\n    for (const b of this.buildings.values()) {\n      if (!b.built) continue;   // недострои влияния не дают\n      const isBase = b.type === 'base';\n      const def = BUILDINGS[b.type];\n      if (!isBase && !def) continue;\n      const own = b.owner === p.uid || allies.has(b.owner);   // п.5: союзники делят территорию\n      const s = this.shapeOf(b);\n      const edge = s.shape === 'rect' ? Math.hypot(s.w, s.d) / 2 : (s.r || 1);\n      let r;\n      if (isBase) r = TERR.R_BUILD_CORE + (buildRadius(b.level || 1) - buildRadius(1));   // ядро влиятельнее; рост с уровнем — как buildRadius\n      else if (def && def.outpost) { const op = this.players.get(b.owner); r = Math.round(buildRadius(op ? this.level(op) : 1) / 2); }\n      else r = TERR.R_BUILD;\n      if (own) mine.push({ x: b.x, z: b.z, r });\n      else foes.push({ x: b.x, z: b.z, r: edge, coreR: isBase ? TERR.R_CORE : 0, owner: b.owner });\n    }\n    // п.3: R_core ядра не больше 0.45 дистанции до ближайшего чужого ему ядра\n    for (const f of foes) {\n      if (f.coreR <= 0) continue;\n      let m = 1e9;\n      for (const b2 of this.buildings.values()) {\n        if (b2.type !== 'base' || !b2.built || b2.owner === f.owner || this.alliesOf(b2.owner).has(f.owner)) continue;\n        m = Math.min(m, dist(b2.x, b2.z, f.x, f.z));\n      }\n      if (m < 1e9) f.coreR = Math.min(f.coreR, TERR.CORE_CAP * m);\n    }\n    return { mine, foes };\n  }\n  canPlaceTerritory(p, samples) {\n    const z = this.territoryZones(p);\n    return territoryErr(samples, z.mine, z.foes);\n  }\n  terrInfo(p) { return this.territoryZones(p); }",
    ]],
  },
  // ---- сервер: validPlacement — склады держат прежний баланс, остальное идёт в territoryErr ----
  {
    file: 'server/game.js',
    desc: 'территории: validPlacement — склады на прежнем whRadius, остальные через territoryErr',
    pairs: [[
      "    else if (type !== 'sapling_plant') {\n      // радиус строительства: вокруг базы и вокруг аванпостов (у аванпоста — половина радиуса базы)\n      const zones = this.buildZones(p);\n      if (!zones.some(zn => dist(x, z, zn.x, zn.z) <= (def.warehouse ? zn.rw : zn.r))) {\n        const lim = def.warehouse ? whRadius(base.level) : buildRadius(base.level);\n        return def.warehouse ? 'Склады на ' + base.level + ' уровне базы ставятся не дальше ' + lim + ' блоков от неё (у аванпоста — ' + Math.round(lim / 2) + ')' : 'Слишком далеко от базы (радиус строительства ' + lim + ' бл., у аванпоста — ' + Math.round(lim / 2) + ')';\n      }\n    }",
      "    else if (def.warehouse) {\n      // склады: прежний баланс (не дальше whRadius от базы/аванпоста); территория — общая проверка ниже\n      const zones = this.buildZones(p);\n      if (!zones.some(zn => dist(x, z, zn.x, zn.z) <= zn.rw)) {\n        const lim = whRadius(base.level);\n        return 'Склады на ' + base.level + ' уровне базы ставятся не дальше ' + lim + ' блоков от неё (у аванпоста — ' + Math.round(lim / 2) + ')';\n      }\n    }",
    ]],
  },
  // ---- сервер: сама проверка территории по площади (после сэмплов пятна) ----
  {
    file: 'server/game.js',
    desc: 'территории: canPlaceTerritory по сэмплам пятна в validPlacement',
    pairs: [[
      "    const samples = shape.shape === 'rect' ? this.nav.rectSamples(x, z, shape.w, shape.d, rot) : this.nav.circleSamples(x, z, shape.r);",
      "    const samples = shape.shape === 'rect' ? this.nav.rectSamples(x, z, shape.w, shape.d, rot) : this.nav.circleSamples(x, z, shape.r);\n    if (type !== 'sapling_plant') { const terr = this.canPlaceTerritory(p, samples); if (terr) return terr; }   // территории: п.2a–2c",
    ]],
  },
  // ---- сервер: п.7 — мин. дистанция НОВЫХ баз ----
  {
    file: 'server/game.js',
    desc: 'территории: мин. дистанция новых баз 2*R_core+запас',
    pairs: [[
      "      if (b && dist(b.x, b.z, x, z) < BASE_MIN_DIST) return 'Слишком близко к базе игрока ' + q.name + ' (минимум ' + BASE_MIN_DIST + ' блоков)';",
      "      const minBD = Math.max(BASE_MIN_DIST, TERR.MIN_BASE_DIST);   // п.7 задачника: 2*R_core + запас\n      if (b && dist(b.x, b.z, x, z) < minBD) return 'Слишком близко к базе игрока ' + q.name + ' (минимум ' + minBD + ' блоков)';",
    ]],
  },
  // ---- сервер: списки территорий клиенту (подсказка + отрисовка, п.6/8; поле не ломает старых клиентов) ----
  {
    file: 'server/game.js',
    desc: 'территории: поле terr в состоянии игрока',
    pairs: [[
      "      zones: this.buildZones(p), outposts: this.outpostsOf(p).length, peace: this.peaceInfo(p),",
      "      zones: this.buildZones(p), terr: this.terrInfo(p), outposts: this.outpostsOf(p).length, peace: this.peaceInfo(p),",
    ]],
  },
  // ---- клиент: импорт ----
  {
    file: 'public/js/placement.js',
    desc: 'территории: импорт territoryErr в клиент',
    pairs: [[
      "import { BUILDINGS, CARRIAGES, K, NODE, WORLD_SIZE, BUILD_RADIUS, WAREHOUSE_RADIUS, BASE_MIN_DIST, BASE_RADIUS, rotWorldToLocal, whRadius, buildRadius, OUTPOST, boxOf, boxSamples, isDigMine } from '../shared/data.js';",
      "import { BUILDINGS, CARRIAGES, K, NODE, WORLD_SIZE, BUILD_RADIUS, WAREHOUSE_RADIUS, BASE_MIN_DIST, BASE_RADIUS, rotWorldToLocal, whRadius, buildRadius, OUTPOST, boxOf, boxSamples, isDigMine, territoryErr } from '../shared/data.js';",
    ]],
  },
  // ---- клиент: подсказка той же функцией (п.6) ----
  {
    file: 'public/js/placement.js',
    desc: 'территории: клиентская подсказка через territoryErr',
    pairs: [[
      "  } else if (!isDigMine(type)) {\n    // зоны строительства: база + аванпосты (половина радиуса базы)\n    const zones = (G.me && G.me.zones && G.me.zones.length) ? G.me.zones : [{ x: base.x, z: base.z, r: buildRadius(base.level), rw: whRadius(base.level) }];\n    if (!zones.some(zn => Math.hypot(x - zn.x, z - zn.z) <= (def.warehouse ? zn.rw : zn.r))) {\n      const lim = def.warehouse ? whRadius(base.level) : buildRadius(base.level);\n      return def.warehouse ? 'Склады на ' + base.level + ' уровне базы ставятся не дальше ' + lim + ' блоков от неё (у аванпоста — ' + Math.round(lim / 2) + ')' : 'Слишком далеко от базы или аванпоста';\n    }\n  }",
      "  } else if (!isDigMine(type)) {\n    if (def.warehouse) {\n      // склады: прежний баланс от базы/аванпостов\n      const zones = (G.me && G.me.zones && G.me.zones.length) ? G.me.zones : [{ x: base.x, z: base.z, rw: whRadius(base.level) }];\n      if (!zones.some(zn => Math.hypot(x - zn.x, z - zn.z) <= zn.rw)) {\n        const lim = whRadius(base.level);\n        return 'Склады на ' + base.level + ' уровне базы ставятся не дальше ' + lim + ' блоков от неё (у аванпоста — ' + Math.round(lim / 2) + ')';\n      }\n    } else {\n      // территории: та же чистая функция, что на сервере (списки с сервера — G.me.terr)\n      const terr = G.me && G.me.terr;\n      if (terr) {\n        const shape0 = CARRIAGES[type] ? { shape: 'circle', r: def.r } : def;\n        const fsamples = shape0.shape === 'rect' ? rectSamples(x, z, shape0.w, shape0.d, rot) : circleSamples(x, z, shape0.r);\n        const terrE = territoryErr(fsamples, terr.mine, terr.foes);\n        if (terrE) return terrE;\n      }\n    }\n  }",
    ]],
  },
  // ---- п.8: отрисовка зон территорий в режиме строительства ----
  {
    file: 'public/js/scene.js',
    desc: 'п.8: слой зон территорий (зелёная заливка+граница, красный буфер/чужое ядро, серое пятно) — один слой, вне стройки скрыт',
    pairs: [
      [
        "import { PALETTE, WORLD_SIZE, K, NODE, dayInfo } from '../shared/data.js';",
        "import { PALETTE, WORLD_SIZE, K, NODE, dayInfo, TERR } from '../shared/data.js';",
      ],
      [
        "import { treeGeometries, rockGeometries, createMineModel, createBridgeModel, cloudGeometry, vcMat, rockMat, GB, treeMat, treeDepthMat, bushMat, bushDepthMat, windUniforms, heartMat } from './models.js';",
        "import { treeGeometries, rockGeometries, createMineModel, createBridgeModel, cloudGeometry, vcMat, rockMat, GB, treeMat, treeDepthMat, bushMat, bushDepthMat, windUniforms, heartMat, conformRing, disposeObject3D } from './models.js';",
      ],
      [
        "export class GameScene {\n  constructor(canvas, world) {\n    this.world = world;",
        "export class GameScene {\n  // ---- п.8: зоны территорий в режиме строительства — один слой; вне стройки скрыт (Правило №1).\n  // terr — G.me.terr с сервера ({ mine: [{x,z,r}], foes: [{x,z,r,coreR}] }). Ключ = состав зон:\n  // слой перестраивается только когда сервер прислал другой набор. Рельеф учитывается conformRing'ом.\n  setTerrZonesVisible(v, terr) {\n    this.tzVisible = !!v;\n    if (!v) {\n      if (this.tz) { disposeObject3D(this.tz); this.scene.remove(this.tz); this.tz = null; this.tzKey = ''; }\n      return;\n    }\n    if (!terr) return;\n    const key = terr.mine.length + '|' + terr.foes.length + '|' + JSON.stringify(terr.mine) + '|' + JSON.stringify(terr.foes);\n    if (this.tz && this.tzKey === key) return;\n    if (this.tz) { disposeObject3D(this.tz); this.scene.remove(this.tz); }\n    this.tz = this.buildTerrZones(terr);\n    this.tzKey = key;\n    this.scene.add(this.tz);\n  }\n  buildTerrZones(terr) {\n    const W = this.world, grp = new THREE.Group();\n    // объединение кругов: круг, целиком покрытый другим кругом того же класса, не рисуем —\n    // иначе десятки полупрозрачных слоёв стекаются и мерцают (z-fighting по триангуляции)\n    const maximal = (arr) => arr.filter((a, i) => !arr.some((b, j) => j !== i && (b.r > a.r || (b.r === a.r && j < i)) && Math.hypot(a.x - b.x, a.z - b.z) + a.r <= b.r + 0.5));\n    terr = { mine: maximal(terr.mine), foes: maximal(terr.foes) };\n    // альфа по проходимости: над водой и скалами фрагменты прозрачные — плоское кольцо\n    // не может лечь на вертикальный утёс (слой срезался рельефом — серые дыры),\n    // а зелёный показывает ровно те места зоны, где строить можно\n    const mk = (r, x, z, color, opacity, inner) => {\n      if (!(r > 0.4)) return;\n      // плотность с капами: рельеф передан (шаг ~4 м), но у превью большого радиуса\n      // сетка не разрастается в сотни тысяч вершин (лимиты слабых GPU/программного рендера)\n      const seg = Math.min(320, Math.max(96, Math.ceil(6.2832 * r / 4)));\n      const phi = inner ? 1 : Math.min(64, Math.max(2, Math.ceil(r / 4)));\n      const geo = new THREE.RingGeometry(inner || 0.02, r, seg, phi).rotateX(-Math.PI / 2);\n      geo.translate(x, 0, z);\n      conformRing(geo, (px, pz) => W.height(px, pz), 0);\n      const pos = geo.attributes.position;\n      const col = new Float32Array(pos.count * 4);\n      for (let i = 0; i < pos.count; i++) {\n        const vx = pos.getX(i), vz = pos.getZ(i);\n        const h = W.height(vx, vz);\n        const dmaxAt = (s) => Math.max(Math.abs(W.height(vx - s, vz) - h), Math.abs(W.height(vx + s, vz) - h), Math.abs(W.height(vx, vz - s) - h), Math.abs(W.height(vx, vz + s) - h));\n        const near = dmaxAt(1.2), wide = dmaxAt(5);\n        let a = 1;\n        if (h < 0.5 || Math.min(W.height(vx - 1.2, vz), W.height(vx + 1.2, vz), W.height(vx, vz - 1.2), W.height(vx, vz + 1.2)) < 0.2) a = 0;  // вода и кромка\n        else if (wide > 2.5) a = 0;                                        // вблизи обрыва: треугольники,\n                                                                           // натянутые через утёс, должны гаснуть\n                                                                           // ОБЕИМИ вершинами (иначе — «простыни»-градиенты на скалах)\n        else if (near > 2.2) a = 0;                                        // скалы/крутизна\n        else if (near > 1.0) a = Math.max(0, 1 - (near - 1.0) / 1.2);      // затухание на склонах\n        // на склонах слой приподнимается над рельефом (до ~1.2 м), на равнине прижат\n        pos.setY(i, h + 0.25 + Math.min(1.1, Math.max(0, near - 0.7)) * 0.85);\n        col[i * 4] = 1; col[i * 4 + 1] = 1; col[i * 4 + 2] = 1; col[i * 4 + 3] = a;\n      }\n      geo.setAttribute('color', new THREE.BufferAttribute(col, 4));   // RGBA-вершинные цвета: альфа 0 — фрагмент невидим\n      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, vertexColors: true, depthWrite: false, side: THREE.DoubleSide }));\n      mesh.renderOrder = 8;\n      grp.add(mesh);\n    };\n    // Гигантские зоны (r>200 — превью новой базы и красный максимальный круг чужих ядер):\n    // только яркая граница-кольцо, без заливки. У круга радиусом 720 шаг сетки 12–15 м —\n    // треугольники неизбежно натягиваются через обрывы («простыни» на скалах), а заливка\n    // на 1.6 км² — шум: граница и есть разделитель дистанции. Кольцо разрывается у скал.\n    // Обычные зоны (r<=200): мягкая заливка + яркая граница 1.2 м.\n    const ringOnly = (r) => r > 200;\n    for (const z0 of terr.mine) {\n      if (!ringOnly(z0.r)) mk(z0.r, z0.x, z0.z, 0x6dff8a, 0.5);\n      mk(z0.r, z0.x, z0.z, 0xeafff0, 0.95, z0.r - (ringOnly(z0.r) ? 3 : 1.2));\n    }\n    for (const f of terr.foes) {\n      const rb = f.r + TERR.R_BAN;   // красный буфер: ближе R_BAN от края чужой постройки ставить нельзя\n      if (f.coreR > 0) {\n        if (f.coreR < rb && !ringOnly(rb)) mk(rb, f.x, f.z, 0xff5a5a, 0.42);\n        mk(rb, f.x, f.z, 0xffd0d0, 0.8, rb - (ringOnly(rb) ? 3 : 1.2));\n        if (!ringOnly(f.coreR)) mk(f.coreR, f.x, f.z, 0xff2e2e, 0.5);\n        mk(f.coreR, f.x, f.z, 0xffb8b8, 0.9, f.coreR - (ringOnly(f.coreR) ? 3 : 1.2));\n      } else {\n        if (!ringOnly(rb)) mk(rb, f.x, f.z, 0xff5a5a, 0.45);\n        mk(rb, f.x, f.z, 0xffd0d0, 0.8, rb - (ringOnly(rb) ? 3 : 1.2));\n      }\n      if (!ringOnly(f.r)) mk(f.r, f.x, f.z, 0x9aa0a8, 0.35);   // серое пятно — сама чужая постройка\n    }\n    return grp;\n  }\n  constructor(canvas, world) {\n    this.world = world;",
      ],
    ],
  },
  {
    file: 'public/js/input.js',
    desc: 'п.8: показ слоя зон в режимах стройки/базы/тропы/моста, скрытие при выходе',
    pairs: [[
      "    document.getElementById('basePick').classList.toggle('hidden', !(m && m.type === 'base'));",
      "    document.getElementById('basePick').classList.toggle('hidden', !(m && m.type === 'base'));\n    // п.8: зоны территорий видны только в режимах размещения (Правило №1: обычный вид не меняется)\n    if (G.scene && G.scene.setTerrZonesVisible) G.scene.setTerrZonesVisible(!!(m && ['build', 'base', 'path', 'bridge'].includes(m.type)), G.me && G.me.terr);",
    ]],
  },
  {
    file: 'public/js/main.js',
    desc: 'п.8: обновление слоя зон, когда сервер прислал новый terr, пока слой показан',
    pairs: [[
      "    if (!G.hud) return;\n    G.hud.onMe();",
      "    if (!G.hud) return;\n    G.hud.onMe();\n    if (G.scene && G.scene.tzVisible && G.scene.setTerrZonesVisible) G.scene.setTerrZonesVisible(true, G.me && G.me.terr);   // п.8: живое обновление зон",
    ]],
  },
  // ---- дистанция новых баз по зонам максимального уровня; кто первый — атомарно на сервере ----
  {
    file: 'server/game.js',
    desc: 'дистанция новых баз: зоны макс. уровня (TERR.MAX_LVL) не пересекаются и не касаются; отказ при dist <= minBD',
    pairs: [[
      "      const minBD = Math.max(BASE_MIN_DIST, TERR.MIN_BASE_DIST);   // п.7 задачника: 2*R_core + запас\n      if (b && dist(b.x, b.z, x, z) < minBD) return 'Слишком близко к базе игрока ' + q.name + ' (минимум ' + minBD + ' блоков)';",
      "      // дистанция новых баз считается по зонам МАКСИМАЛЬНОГО уровня (TERR.MAX_LVL): две базы,\n      // поставленные по этому правилу, никогда не пересекутся зонами в будущем; касание запрещено\n      const coreMax = TERR.R_BUILD_CORE + (buildRadius(TERR.MAX_LVL) - buildRadius(1));\n      const minBD = Math.max(BASE_MIN_DIST, TERR.MIN_BASE_DIST, coreMax * 2);\n      if (b && dist(b.x, b.z, x, z) <= minBD) return 'Слишком близко к базе игрока ' + q.name + ' (нужно минимум ' + minBD + ' блоков между ядрами — зоны на ' + TERR.MAX_LVL + ' уровне не должны пересекаться)';",
    ]],
  },
  {
    file: 'public/js/placement.js',
    desc: 'checkBase: та же формула максимального уровня, что на сервере (клиент сразу показывает отказ)',
    pairs: [
      [
        "import { BUILDINGS, CARRIAGES, K, NODE, WORLD_SIZE, BUILD_RADIUS, WAREHOUSE_RADIUS, BASE_MIN_DIST, BASE_RADIUS, rotWorldToLocal, whRadius, buildRadius, OUTPOST, boxOf, boxSamples, isDigMine, territoryErr } from '../shared/data.js';",
        "import { BUILDINGS, CARRIAGES, K, NODE, WORLD_SIZE, BUILD_RADIUS, WAREHOUSE_RADIUS, BASE_MIN_DIST, BASE_RADIUS, rotWorldToLocal, whRadius, buildRadius, OUTPOST, boxOf, boxSamples, isDigMine, territoryErr, TERR } from '../shared/data.js';",
      ],
      [
        "    if (Math.hypot(p.base.x - x, p.base.z - z) < BASE_MIN_DIST) return 'Слишком близко к базе игрока ' + p.name + ' (минимум ' + BASE_MIN_DIST + ' блоков)';",
        "    // те же правила, что на сервере: дистанция по зонам максимального уровня, касание запрещено\n    const coreMax = TERR.R_BUILD_CORE + (buildRadius(TERR.MAX_LVL) - buildRadius(1));\n    const minBD = Math.max(BASE_MIN_DIST, TERR.MIN_BASE_DIST, coreMax * 2);\n    if (Math.hypot(p.base.x - x, p.base.z - z) <= minBD) return 'Слишком близко к базе игрока ' + p.name + ' (нужно минимум ' + minBD + ' блоков между ядрами)';",
      ],
    ],
  },
  {
    file: 'public/js/input.js',
    desc: 'режим базы: превью зоны максимального уровня вокруг призрака (визуал = то, по чему считается дистанция)',
    pairs: [
      [
        "import { BUILDINGS, CARRIAGES, K, NODE, ITEMS, unitDisplayName, BASE_RADIUS, whRadius, WORLD_SIZE, buildRadius, isDigMine } from '../shared/data.js';",
        "import { BUILDINGS, CARRIAGES, K, NODE, ITEMS, unitDisplayName, BASE_RADIUS, whRadius, WORLD_SIZE, buildRadius, isDigMine, TERR } from '../shared/data.js';",
      ],
      [
        "      if (check) { this.lastGhostCheck = now; const err = checkBase(gp.x, gp.z); this.setGhostValid(!err); this.ghostErr = err; }\n      return;",
        "      if (check) { this.lastGhostCheck = now; const err = checkBase(gp.x, gp.z); this.setGhostValid(!err); this.ghostErr = err; }\n      // превью зоны новой базы на максимальном уровне: круг = то, по чему считается дистанция.\n      // Пересечение/касание с красными зонами чужих баз — ставить нельзя (сервер откажет).\n      // Квантование 4 м: слой перестраивается не чаще, чем призрак сдвинулся на клетку.\n      if (G.scene.setTerrZonesVisible) {\n        const qx = Math.round(gp.x / 4) * 4, qz = Math.round(gp.z / 4) * 4;\n        if (!this.tzPrev || this.tzPrev.x !== qx || this.tzPrev.z !== qz) {\n          this.tzPrev = { x: qx, z: qz };\n          const maxR = TERR.R_BUILD_CORE + (buildRadius(TERR.MAX_LVL) - buildRadius(1));\n          const foes0 = (G.me.terr && G.me.terr.foes) || [];\n          // чужие ядра показываются красными кругами максимального уровня: пересечение/касание\n          // зелёного превью с красным = поставить нельзя (правило дистанции ядер)\n          const foesMax = foes0.filter(f => f.coreR > 0).map(f => ({ x: f.x, z: f.z, r: maxR }));\n          G.scene.setTerrZonesVisible(true, { mine: [{ x: qx, z: qz, r: maxR }], foes: foes0.concat(foesMax) });\n        }\n      }\n      return;",
      ],
      [
        "    // п.8: зоны территорий видны только в режимах размещения (Правило №1: обычный вид не меняется)\n    if (G.scene && G.scene.setTerrZonesVisible) G.scene.setTerrZonesVisible(!!(m && ['build', 'base', 'path', 'bridge'].includes(m.type)), G.me && G.me.terr);",
        "    // п.8: зоны территорий видны только в режимах размещения (Правило №1: обычный вид не меняется)\n    if (G.scene && G.scene.setTerrZonesVisible) G.scene.setTerrZonesVisible(!!(m && ['build', 'base', 'path', 'bridge'].includes(m.type)), G.me && G.me.terr);\n    this.tzPrev = null;",
      ],
    ],
  },
  {
    file: 'public/index.html',
    desc: 'подсказка режима базы: дистанция по зонам максимального уровня, пересечение/касание — нельзя',
    pairs: [[
      "    <p>Не ближе 100 блоков к другим базам, не в воде и не на крутом склоне. Зелёный — можно, красный — нельзя.</p>",
      "    <p>Зоны ядер (максимальный уровень) не должны пересекаться и касаться; не в воде и не на крутом склоне. Зелёный — можно, красный — нельзя, пересечение зон — нельзя.</p>",
    ]],
  },
  // ---- радиус стройки: на максимальном уровне вдвое меньше прежнего ----
  // Было: 120 + 25*(L-1), на 25 ур. = 720. Стало: 120 + 10*(L-1), на 25 ур. = 360 (ровно половина).
  // Уровень 1 не меняется (120) — ранняя игра та же; шаг целый (+10/ур.), зона ядра
  // (R_BUILD_CORE + buildRadius(L)-buildRadius(1)) и minBD=2*coreMax=720 считаются сами.
  {
    file: 'public/shared/data.js',
    desc: 'радиус стройки: +10/ур. вместо +25/ур. — на 25 ур. 360 (вдвое меньше прежних 720)',
    pairs: [[
      "// радиус строительства растёт с уровнем базы: 120 на 1 ур. -> 470 на 15-м -> 720 на 25-м\nexport function buildRadius(l) { return 120 + (Math.max(1, Math.min(BASE_MAX_LEVEL, l || 1)) - 1) * 25; }",
      "// радиус строительства растёт с уровнем базы: 120 на 1 ур., +10/ур. -> 360 на 25-м (0.16.3+: было +25/ур. и 720 — вдвое больше)\nexport function buildRadius(l) { return 120 + (Math.max(1, Math.min(BASE_MAX_LEVEL, l || 1)) - 1) * 10; }",
    ]],
  },
  // ---- firebase-config.js опционален: файл с ключами не публикуется в репозитории
  // (секрет), а исходники теперь коммитятся — свежий клон обязан стартовать без него ----
  {
    file: 'server.js',
    desc: 'firebase-config.js опционален: сервер стартует без файла ключей',
    pairs: [[
      "import { firebaseClientConfig } from './firebase-config.js';",
      "// firebase-config.js содержит ключи и не публикуется в репозитории (см. .gitignore);\n// без него (свежий клон без tools/setup/extract-game.mjs) сервер стартует, вход через\n// Google отключён: клиент получает firebaseEnabled=false и показывает подсказку.\nlet firebaseClientConfig = {};\ntry { ({ firebaseClientConfig } = await import('./firebase-config.js')); } catch { /* ключей нет — работаем без Google-входа */ }",
    ]],
  },
  {
    file: 'server/db.js',
    desc: 'firebase-config.js опционален: без ключей — локальное хранилище ./data',
    pairs: [
      [
        "import { firebaseAdmin, firebaseClientConfig } from '../firebase-config.js';",
        "// firebase-config.js содержит ключи и не публикуется в репозитории (см. .gitignore);\n// без него createStore() уходит в LocalStore (каталог ./data создаётся автоматически).\nlet firebaseAdmin = { serviceAccountPath: '' }, firebaseClientConfig = {};\ntry { ({ firebaseAdmin, firebaseClientConfig } = await import('../firebase-config.js')); } catch { /* ключей нет — локальное хранилище */ }",
      ],
      [
        "  const p = path.resolve(ROOT, firebaseAdmin.serviceAccountPath);\n  if (fs.existsSync(p)) {",
        "  if (!firebaseAdmin.serviceAccountPath) return null;   // файла ключей нет — сразу локальное хранилище\n  const p = path.resolve(ROOT, firebaseAdmin.serviceAccountPath);\n  if (fs.existsSync(p)) {",
      ],
    ],
  },
  // ---- объёмные иконки: вкладки и кнопки справа подставляются один раз при старте,
  // а превью из 3D-моделей готовы позже (или мгновенно из кэша IndexedDB) — после
  // thumbs-ready подстановку надо повторить, иначе «База»/«Валюты» остаются плоскими ----
  {
    file: 'public/js/hud.js',
    desc: 'иконки вкладок/кнопок — applyStaticIcons, повторяется после thumbs-ready',
    pairs: [
      [
        "  bindTop() {\n    const set = (id, ico) => { $(id).querySelector('.ico').innerHTML = ICONS[ico]; };\n    set('bChat', 'chat'); set('bOnline', 'online'); set('bTrade', 'trade'); set('bAch', 'trophy'); set('bUnits', 'units'); set('bSettings', 'gear');\n    $('bChat').onclick = () => this.toggleChat();",
        "  // Иконки нижних вкладок и кнопок справа — отдельным методом: объёмные превью\n  // готовятся позже (thumbs-ready), и после готовности подстановка повторяется.\n  applyStaticIcons() {\n    const set = (id, ico) => { $(id).querySelector('.ico').innerHTML = ICONS[ico]; };\n    set('bChat', 'chat'); set('bOnline', 'online'); set('bTrade', 'trade'); set('bAch', 'trophy'); set('bUnits', 'units'); set('bSettings', 'gear');\n    const ico = { squad: 'squad', base: 'heart', build: 'build', craft: 'craft', res: 'coins' };\n    for (const b of $('ptabs').children) {\n      if (!b.dataset.tab) continue;\n      b.querySelector('.ico').innerHTML = ICONS[ico[b.dataset.tab]];\n    }\n    $('mClose').innerHTML = ICONS.close;\n  }\n  bindTop() {\n    this.applyStaticIcons();\n    $('bChat').onclick = () => this.toggleChat();",
      ],
      [
        "    this.bindChat();\n    this.updateNetStat();\n    $('mClose').innerHTML = ICONS.close;\n    $('mClose').onclick = () => this.closeModal();\n    $('modal').onclick = (e) => { if (e.target.id === 'modal') this.closeModal(); };\n    const tabs = $('ptabs');\n    const ico = { squad: 'squad', base: 'heart', build: 'build', craft: 'craft', res: 'coins' };\n    for (const b of tabs.children) {\n      if (!b.dataset.tab) continue;\n      b.querySelector('.ico').innerHTML = ICONS[ico[b.dataset.tab]];\n      b.onclick = () => this.setTab(b.dataset.tab);\n    }",
        "    this.bindChat();\n    this.updateNetStat();\n    $('mClose').onclick = () => this.closeModal();\n    $('modal').onclick = (e) => { if (e.target.id === 'modal') this.closeModal(); };\n    for (const b of $('ptabs').children) {\n      if (!b.dataset.tab) continue;\n      b.onclick = () => this.setTab(b.dataset.tab);\n    }",
      ],
    ],
  },
  {
    file: 'public/js/main.js',
    desc: 'после thumbs-ready обновить иконки вкладок/кнопок (applyStaticIcons)',
    pairs: [[
      "m.buildThumbs(() => { try { G.hud.buildRes(); G.hud.updateRes();",
      "m.buildThumbs(() => { try { G.hud.applyStaticIcons(); G.hud.buildRes(); G.hud.updateRes();",
    ]],
  },
  // ==================== «Версия 2» оформления (uiSkin=v2, оригинал не тронут) ====================
  {
    file: 'public/index.html',
    desc: 'v2: стили второй версии (cssV2, включается из localStorage до отрисовки)',
    pairs: [[
      "<link rel=\"stylesheet\" href=\"/css/newgame.css\">",
      "<link rel=\"stylesheet\" href=\"/css/newgame.css\">\n<link rel=\"stylesheet\" href=\"/css/v2.css\" id=\"cssV2\" disabled>\n<script>try { if (localStorage.getItem('uiSkin') === 'v2') document.getElementById('cssV2').disabled = false; } catch (e) { /* нет localStorage */ }</script>",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v2: палитра мира (небо/туман/трава/вода) — Object.assign до построения сцены',
    pairs: [[
      "import { PALETTE, WORLD_SIZE, K, NODE, dayInfo, TERR } from '../shared/data.js';",
      "import { PALETTE, WORLD_SIZE, K, NODE, dayInfo, TERR } from '../shared/data.js';\n\n// ---- «Версия 2» оформления: тёплая насыщенная палитра мира. Переключатель — Настройки\n// → «Оформление» (localStorage uiSkin=v2). Классические значения выше не тронуты: assign\n// выполняется при загрузке модуля, до построения террейна/неба/воды (они читают PALETTE).\nexport const SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();\nif (SKIN2) Object.assign(PALETTE, {\n  skyTop: 0x3d78c8, skyHorizon: 0xeccfa8, fog: 0xd9cdb8,\n  hemiSky: 0xd4e4ff, hemiGround: 0x6f8f4a,\n  grass: [0x84cf52, 0x74c447, 0x92d95f, 0x7cc74c],\n  grassDark: [0x4f9438, 0x5ca442, 0x4a8c34],\n  water: 0x45c8c0, waterDeep: 0x0f6494,\n});",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v2: экспозиция 1.06 (дневной пресет подхватывает её сам)',
    pairs: [[
      "renderer.toneMappingExposure = 1.0;",
      "renderer.toneMappingExposure = SKIN2 ? 1.06 : 1.0;   // v2 — чуть ярче и теплее",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v2: свет — теплее солнце, сочнее небо, чуть ярче заполнение',
    pairs: [
      [
        "    const hemi = this.hemi = new THREE.HemisphereLight(0xc8e2ff, 0x86784f, 1.0);",
        "    const hemi = this.hemi = new THREE.HemisphereLight(SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN2 ? 0x7a9a52 : 0x86784f, SKIN2 ? 1.12 : 1.0);",
      ],
      [
        "    const amb = new THREE.AmbientLight(0xbfd4ff, 0.12);",
        "    const amb = new THREE.AmbientLight(SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN2 ? 0.16 : 0.12);",
      ],
      [
        "    const sun = this.sun = new THREE.DirectionalLight(0xffe2b4, 2.95);",
        "    const sun = this.sun = new THREE.DirectionalLight(SKIN2 ? 0xfff3da : 0xffe2b4, SKIN2 ? 3.1 : 2.95);",
      ],
    ],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v2: вода — глубже бирюза, теплее блики',
    pairs: [[
      "      cShallow: { value: new THREE.Color(0x4fd6d2) }, cDeep: { value: new THREE.Color(0x13608f) },\n      cSky: { value: new THREE.Color(0xbfe0f2) }, cSun: { value: new THREE.Color(0xfff1d6) }, cFoam: { value: new THREE.Color(0xf4fbff) },",
      "      cShallow: { value: new THREE.Color(SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN2 ? 0x0d5a94 : 0x13608f) },\n      cSky: { value: new THREE.Color(SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN2 ? 0xf8feff : 0xf4fbff) },",
    ]],
  },
  {
    file: 'public/js/thumbs.js',
    desc: 'v2: кэш иконок второй версии отдельно (сигнатура v3-v2)',
    pairs: [
      [
        "export const THUMB_URL = {};          // ключ -> blob:URL",
        "export const THUMB_URL = {};          // ключ -> blob:URL\n// «Версия 2» оформления меняет мир — иконки перегенерируются в свой кэш (v3-v2)\nconst SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();",
      ],
      [
        "  return 'v3|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
        "  return 'v3' + (SKIN2 ? '-v2' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
      ],
    ],
  },
  {
    file: 'public/js/models.js',
    desc: 'v2: константа стиля моделей',
    pairs: [[
      "import { PALETTE, MAT_COLOR, ITEMS, BUILDINGS, CARRIAGES, BASE_RADIUS } from '../shared/data.js';",
      "import { PALETTE, MAT_COLOR, ITEMS, BUILDINGS, CARRIAGES, BASE_RADIUS } from '../shared/data.js';\n\n// «Версия 2» оформления: пышнее кроны деревьев (treeGeometries); оригинал не тронут.\nconst SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v2: дуб — +3 облака кроны',
    pairs: [[
      "  crown(g, oakC, [[1.45, 0, 3.75, 0, 1.05, 0.85, 1.05, 0.22], [1.05, 1.0, 3.25, 0.35, 1, 0.9, 1, 0.18], [1.0, -0.9, 3.35, -0.4, 1, 0.9, 1, 0.18],\n    [0.95, 0.2, 4.55, -0.25, 1, 0.9, 1, 0.16], [0.85, -0.35, 3.1, 0.95, 1, 0.85, 1, 0.14], [0.8, 0.55, 3.0, -0.95, 1, 0.85, 1, 0.14], [0.6, -0.2, 5.15, 0.2, 1, 0.9, 1, 0.1]]);",
      "  const oakClouds = [[1.45, 0, 3.75, 0, 1.05, 0.85, 1.05, 0.22], [1.05, 1.0, 3.25, 0.35, 1, 0.9, 1, 0.18], [1.0, -0.9, 3.35, -0.4, 1, 0.9, 1, 0.18],\n    [0.95, 0.2, 4.55, -0.25, 1, 0.9, 1, 0.16], [0.85, -0.35, 3.1, 0.95, 1, 0.85, 1, 0.14], [0.8, 0.55, 3.0, -0.95, 1, 0.85, 1, 0.14], [0.6, -0.2, 5.15, 0.2, 1, 0.9, 1, 0.1]];\n  if (SKIN2) oakClouds.push([0.85, 0.75, 4.35, 0.55, 1, 0.85, 1, 0.12], [0.85, -0.75, 4.3, -0.5, 1, 0.85, 1, 0.12], [0.6, 0.1, 5.7, -0.35, 1, 0.9, 1, 0.1]);\n  crown(g, oakC, oakClouds);",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v2: сосна — 7 ярусов кроны вместо 5',
    pairs: [[
      "  const tiers = [[1.85, 1.9, 1.95], [1.55, 1.8, 2.95], [1.25, 1.65, 3.9], [0.92, 1.45, 4.8], [0.58, 1.2, 5.6]];",
      "  // «Версия 2»: 7 ярусов вместо 5 — крона гуще, шаг ступеней ровный\n  const tiers = SKIN2\n    ? [[1.85, 1.9, 1.95], [1.62, 1.75, 2.55], [1.4, 1.7, 3.2], [1.18, 1.6, 3.85], [0.98, 1.5, 4.5], [0.78, 1.35, 5.1], [0.58, 1.2, 5.65]]\n    : [[1.85, 1.9, 1.95], [1.55, 1.8, 2.95], [1.25, 1.65, 3.9], [0.92, 1.45, 4.8], [0.58, 1.2, 5.6]];",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v2: берёза — +2 облака кроны',
    pairs: [[
      "  crown(g, bc, [[1.0, 0, 4.3, 0, 0.9, 1.45, 0.9, 0.18], [0.72, 0.55, 3.55, 0.25, 1, 1.25, 1, 0.14], [0.62, -0.45, 3.7, -0.2, 1, 1.25, 1, 0.12], [0.55, -0.1, 5.15, 0.15, 1, 1.2, 1, 0.1], [0.5, 0.3, 4.5, -0.55, 1, 1.2, 1, 0.1]]);",
      "  const birchClouds = [[1.0, 0, 4.3, 0, 0.9, 1.45, 0.9, 0.18], [0.72, 0.55, 3.55, 0.25, 1, 1.25, 1, 0.14], [0.62, -0.45, 3.7, -0.2, 1, 1.25, 1, 0.12], [0.55, -0.1, 5.15, 0.15, 1, 1.2, 1, 0.1], [0.5, 0.3, 4.5, -0.55, 1, 1.2, 1, 0.1]];\n  if (SKIN2) birchClouds.push([0.5, -0.4, 4.9, 0.35, 1, 1.2, 1, 0.1], [0.45, 0.35, 5.5, -0.2, 1, 1.15, 1, 0.08]);\n  crown(g, bc, birchClouds);",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v2: древний исполин — +2 облака кроны',
    pairs: [[
      "  crown(g, ac, [[2.5, 0, 7.2, 0, 1.15, 0.72, 1.15, 0.3], [1.9, 2.0, 6.2, 0.6, 1, 0.78, 1, 0.24], [1.8, -1.9, 6.4, -0.7, 1, 0.78, 1, 0.24], [1.6, 0.3, 8.5, -0.5, 1, 0.8, 1, 0.2],\n    [1.5, -0.4, 6.1, 1.8, 1, 0.78, 1, 0.2], [1.4, 0.6, 6.0, -1.9, 1, 0.78, 1, 0.2], [1.1, 1.3, 7.9, 1.0, 1, 0.8, 1, 0.15], [1.0, -1.2, 8.0, 0.9, 1, 0.8, 1, 0.15]]);",
      "  const ancClouds = [[2.5, 0, 7.2, 0, 1.15, 0.72, 1.15, 0.3], [1.9, 2.0, 6.2, 0.6, 1, 0.78, 1, 0.24], [1.8, -1.9, 6.4, -0.7, 1, 0.78, 1, 0.24], [1.6, 0.3, 8.5, -0.5, 1, 0.8, 1, 0.2],\n    [1.5, -0.4, 6.1, 1.8, 1, 0.78, 1, 0.2], [1.4, 0.6, 6.0, -1.9, 1, 0.78, 1, 0.2], [1.1, 1.3, 7.9, 1.0, 1, 0.8, 1, 0.15], [1.0, -1.2, 8.0, 0.9, 1, 0.8, 1, 0.15]];\n  if (SKIN2) ancClouds.push([1.2, 0.9, 9.3, 0.4, 1, 0.8, 1, 0.14], [1.2, -1.0, 9.2, -0.45, 1, 0.8, 1, 0.14]);\n  crown(g, ac, ancClouds);",
    ]],
  },
  {
    file: 'public/js/hud.js',
    desc: 'v2: настройка «Оформление» в окне настроек',
    pairs: [[
      "        <div class=\"slider perfInfo\">${ICONS.gear}<span>Сейчас</span><b class=\"perfNow\">${this.perfText()}</b></div>\n        <div class=\"slider\">${ICONS.gear}<span>Размытие вдали</span>",
      "        <div class=\"slider perfInfo\">${ICONS.gear}<span>Сейчас</span><b class=\"perfNow\">${this.perfText()}</b></div>\n        <div class=\"slider\">${ICONS.edit}<span>Оформление</span><select class=\"fld\" data-inp=\"skin\">${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль']].map(([v, n]) => `<option value=\"${v}\"${(function () { try { return localStorage.getItem('uiSkin') === 'v2' ? 'v2' : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}</select></div>\n        <div class=\"slider\">${ICONS.gear}<span>Размытие вдали</span>",
    ]],
  },
  {
    file: 'public/js/hud.js',
    desc: 'v2: обработчик переключения оформления — cssV2 сразу, мир после F5',
    pairs: [[
      "      if (el.dataset.inp === 'dof') G.scene.setDof(el.value);",
      "      if (el.dataset.inp === 'dof') G.scene.setDof(el.value);\n      if (el.dataset.inp === 'skin') {\n        try { localStorage.setItem('uiSkin', el.value); } catch (e) { /* нет localStorage */ }\n        const l = document.getElementById('cssV2'); if (l) l.disabled = el.value !== 'v2';\n        this.toast(el.value === 'v2' ? 'Оформление «Версия 2»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)' : 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)', 'info');\n      }",
    ]],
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
