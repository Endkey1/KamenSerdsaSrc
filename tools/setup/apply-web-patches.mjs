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
  // ==================== «Версия 3»: новые модели с нуля, графика, новый интерфейс (uiSkin=v3) ====================
  {
    file: 'public/js/models.js',
    desc: 'v3: константа стиля моделей',
    pairs: [[
      "// «Версия 2» оформления: пышнее кроны деревьев (treeGeometries); оригинал не тронут.\nconst SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();",
      "// «Версия 2» оформления: пышнее кроны деревьев (treeGeometries); оригинал не тронут.\nconst SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();\n// «Версия 3»: модели с нуля (деревья, скалы, шахты, Сердце) — uiSkin=v3; оригинал не тронут.\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v3: материалы — глубже AO, больше микродеталей, сильнее кромка',
    pairs: [
      [
        "export const vcMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { detail: 0.07 }));",
        "export const vcMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { detail: SKIN3 ? 0.11 : 0.07 }));",
      ],
      [
        "export const bldMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: 0.34, aoH: 1.8, detail: 0.08, scale: 1.3 }));",
        "export const bldMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN3 ? 0.44 : 0.34, aoH: 1.8, detail: SKIN3 ? 0.12 : 0.08, scale: 1.3 }));",
      ],
      [
        "export const rockMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: 0.32, aoH: 0.8, detail: 0.12, scale: 2.2 }));",
        "export const rockMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN3 ? 0.4 : 0.32, aoH: 0.8, detail: SKIN3 ? 0.16 : 0.12, scale: 2.2 }));",
      ],
      [
        "export const treeMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 1.4, 0.006, 'wind-tree'), { ao: 0.42, aoH: 2.2, detail: 0.1, scale: 2.4, rim: 0.3 }));",
        "export const treeMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 1.4, 0.006, 'wind-tree'), { ao: SKIN3 ? 0.5 : 0.42, aoH: 2.2, detail: SKIN3 ? 0.13 : 0.1, scale: 2.4, rim: SKIN3 ? 0.46 : 0.3 }));",
      ],
      [
        "export const bushMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.2, 0.05, 'wind-bush'), { ao: 0.38, aoH: 0.7, detail: 0.1, scale: 3.0, rim: 0.3 }));",
        "export const bushMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.2, 0.05, 'wind-bush'), { ao: SKIN3 ? 0.46 : 0.38, aoH: 0.7, detail: SKIN3 ? 0.13 : 0.1, scale: 3.0, rim: SKIN3 ? 0.44 : 0.3 }));",
      ],
    ],
  },
  {
    file: 'public/js/models.js',
    desc: 'v3: деревья с нуля (treeGeometriesV3) + переименование оригинала в base',
    pairs: [[
      "  out[3] = { high: markShared(bakeShade(ancH, 0, 9.8, 0.55, 1.14)), low: markShared(bakeShade(g.build(), 0, 9.8, 0.55, 1.14)) };\n  return out;\n}\nexport function rockGeometries() {",
      "  out[3] = { high: markShared(bakeShade(ancH, 0, 9.8, 0.55, 1.14)), low: markShared(bakeShade(g.build(), 0, 9.8, 0.55, 1.14)) };\n  if (SKIN3) return treeGeometriesV3();\n  return out;\n}\n\n// ---- «Версия 3»: деревья с нуля — кручёные стволы с контрфорсами, кроны-этажерки,\n// стройные шпали, двойные стволы берёз; тот же формат {high, low} и те же индексы ----\nfunction treeGeometriesV3() {\n  const P = PALETTE, out = {};\n  // Дуб-великан: ствол в 3 сегмента с изломом, 6 контрфорсов, 2 ветви, крона из 4 ярусов-«этажей»\n  const oakC = [0x53a838, 0x67b944, 0x469530, 0x74c14a, 0x5fb03e];\n  let g = new GB(1011);\n  g.cyl(0.30, 0.52, 1.6, 8, P.trunk, 0, 0.8, 0, 0, 0, 0, 0.05);\n  g.cyl(0.22, 0.34, 1.7, 8, P.trunk, 0.10, 2.3, 0, 0, 0, 0.10, 0.05);\n  g.cyl(0.13, 0.26, 1.6, 7, P.trunk, -0.06, 3.8, 0.05, 0, 0, -0.08, 0.05);\n  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3; g.cone(0.20, 1.05, 5, shade(P.trunk, 0.86), Math.cos(a) * 0.42, 0.28, Math.sin(a) * 0.42, Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15); }\n  g.cyl(0.08, 0.14, 1.5, 6, P.trunk, 0.55, 3.5, 0.15, 0.15, 0, -0.75);\n  g.cyl(0.08, 0.13, 1.3, 6, P.trunk, -0.5, 3.7, -0.15, -0.2, 0, 0.7);\n  crown(g, oakC, [\n    [2.1, 0, 4.15, 0, 1.25, 0.62, 1.25, 0.2],\n    [1.7, 1.15, 4.75, 0.45, 1.15, 0.6, 1.15, 0.18], [1.65, -1.1, 4.8, -0.4, 1.15, 0.6, 1.15, 0.18],\n    [1.45, 0.15, 5.45, 0.85, 1.1, 0.58, 1.1, 0.16], [1.4, -0.2, 5.5, -0.85, 1.1, 0.58, 1.1, 0.16],\n    [1.15, 1.5, 5.0, -0.55, 1.05, 0.6, 1.05, 0.15], [1.1, -1.55, 5.05, 0.5, 1.05, 0.6, 1.05, 0.15],\n    [0.95, 0.1, 6.25, 0, 1.1, 0.75, 1.1, 0.12],\n    [0.6, 0.3, 6.95, 0.25, 1, 0.8, 1, 0.1], [0.55, -0.25, 7.0, -0.3, 1, 0.8, 1, 0.1],\n  ]);\n  const oakH3 = g.build();\n  g = new GB(1012);\n  g.cyl(0.2, 0.32, 2.2, 6, P.trunk, 0, 1.1, 0);\n  g.ico(1.6, oakC[0], 0, 3.6, 0, 1.1, 0.85, 1.1, 0.12, 1);\n  out[0] = { high: markShared(bakeShade(oakH3, 0, 7.2, 0.55, 1.18)), low: markShared(bakeShade(g.build(), 0, 4.8, 0.6, 1.14)) };\n  // Сосна-шпиль: 9 узких ярусов, высота ~9 м — «мачта» леса\n  const pc3 = [0x2c7a48, 0x389354, 0x2a6e42, 0x409c58, 0x34854e];\n  g = new GB(1021);\n  g.cyl(0.16, 0.30, 2.6, 7, P.trunk, 0, 1.3, 0);\n  const pTiers = [[1.5, 1.5, 2.3], [1.32, 1.4, 3.0], [1.16, 1.35, 3.7], [1.0, 1.3, 4.4], [0.85, 1.25, 5.1], [0.7, 1.2, 5.8], [0.56, 1.15, 6.5], [0.42, 1.1, 7.2], [0.3, 1.0, 7.9]];\n  pTiers.forEach(([r, h, y], i) => { g.cone(r, h, 9, pc3[i % 5], 0, y, 0, 0, i * 0.5, 0, 0.14); g.cone(r * 0.8, h * 0.5, 9, shade(pc3[i % 5], 0.76), 0, y - h * 0.34, 0, 0, i * 0.5 + 0.25, 0, 0.06); });\n  g.cone(0.18, 0.8, 6, pc3[4], 0, 8.6, 0);\n  const pineH3 = g.build();\n  g = new GB(1022);\n  g.cyl(0.14, 0.22, 2.0, 5, P.trunk, 0, 1.0, 0);\n  g.cone(1.55, 6.6, 7, pc3[0], 0, 4.9, 0);\n  out[1] = { high: markShared(bakeShade(pineH3, 0.5, 8.8, 0.56, 1.16)), low: markShared(bakeShade(g.build(), 0.5, 6.4, 0.6, 1.12)) };\n  // Берёза-двойчатка: два белых ствола, воздушная приподнятая крона\n  const bc3 = [0xa5d44e, 0xbcd960, 0x8fc744, 0x9ccf4c];\n  g = new GB(1031);\n  g.cyl(0.11, 0.18, 3.4, 7, P.birchTrunk, 0, 1.7, 0);\n  g.cyl(0.08, 0.13, 2.6, 6, P.birchTrunk, 0.42, 2.6, 0.08, 0, 0, -0.14);\n  for (let i = 0; i < 12; i++) g.box(0.09, 0.04, 0.16, 0x34332f, 0.11 * (i % 2 ? 1 : -1), 0.4 + i * 0.27, 0.05 * (i % 3 - 1), 0, i * 1.7, 0);\n  g.cyl(0.05, 0.09, 1.2, 5, P.birchTrunk, 0.62, 4.1, 0.1, 0.2, 0, -0.5);\n  crown(g, bc3, [\n    [0.95, 0, 4.6, 0, 1.0, 0.8, 1.0, 0.2], [0.7, 0.55, 5.0, 0.3, 1, 0.85, 1, 0.15], [0.65, -0.5, 5.05, -0.3, 1, 0.85, 1, 0.15],\n    [0.55, 0.6, 5.5, -0.35, 1, 0.9, 1, 0.12], [0.5, -0.45, 5.55, 0.3, 1, 0.9, 1, 0.12],\n    [0.45, 0.15, 6.1, 0.1, 1, 0.95, 1, 0.1], [0.4, 0.55, 6.3, -0.2, 1, 0.95, 1, 0.1],\n  ]);\n  const birchH3 = g.build();\n  g = new GB(1032);\n  g.cyl(0.1, 0.15, 3.2, 5, P.birchTrunk, 0, 1.6, 0);\n  g.ico(1.0, bc3[0], 0, 4.0, 0, 0.9, 1.0, 0.9, 0.1, 1);\n  out[2] = { high: markShared(bakeShade(birchH3, 0.5, 6.2, 0.68, 1.14)), low: markShared(bakeShade(g.build(), 0.5, 5.0, 0.7, 1.1)) };\n  // Древний исполин v3: мощнейший ствол с 8 контрфорсами, 4 ветви, крона в 3 яруса, ~11 м\n  const ac3 = [0x3f8f38, 0x4aa040, 0x36803a, 0x55a848, 0x449242];\n  g = new GB(1041);\n  g.cyl(0.6, 1.1, 2.6, 9, P.ancientTrunk, 0, 1.3, 0, 0, 0, 0, 0.08);\n  g.cyl(0.44, 0.72, 2.6, 9, P.ancientTrunk, 0, 3.6, 0, 0, 0, 0, 0.06);\n  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.cone(0.3, 1.6, 5, shade(P.ancientTrunk, 0.88), Math.cos(a) * 1.0, 0.5, Math.sin(a) * 1.0, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1); }\n  g.cyl(0.16, 0.3, 2.8, 6, P.ancientTrunk, 1.3, 5.0, 0, 0.1, 0, -0.9);\n  g.cyl(0.16, 0.3, 2.6, 6, P.ancientTrunk, -1.25, 5.1, 0.2, -0.12, 0, 0.85);\n  g.cyl(0.14, 0.26, 2.4, 6, P.ancientTrunk, 0.15, 5.2, -1.2, -0.85, 0, 0.05);\n  g.cyl(0.14, 0.26, 2.3, 6, P.ancientTrunk, -0.1, 5.0, 1.25, 0.8, 0, 0.05);\n  crown(g, ac3, [\n    [3.0, 0, 7.4, 0, 1.2, 0.62, 1.2, 0.26],\n    [2.3, 1.7, 6.6, 0.5, 1.1, 0.66, 1.1, 0.22], [2.25, -1.7, 6.7, -0.55, 1.1, 0.66, 1.1, 0.22],\n    [2.0, 2.3, 7.6, -0.5, 1.1, 0.62, 1.1, 0.2], [1.95, -2.35, 7.7, 0.45, 1.1, 0.62, 1.1, 0.2],\n    [1.7, 0.2, 8.6, 0.7, 1.05, 0.6, 1.05, 0.18], [1.65, -0.25, 8.7, -0.75, 1.05, 0.6, 1.05, 0.18],\n    [1.3, 1.4, 9.5, 0.3, 1.0, 0.7, 1.0, 0.15], [1.25, -1.45, 9.6, -0.35, 1.0, 0.7, 1.0, 0.15],\n    [0.9, 0.1, 10.4, 0, 1.05, 0.85, 1.05, 0.12],\n  ]);\n  const ancH3 = g.build();\n  g = new GB(1042);\n  g.cyl(0.5, 0.75, 4.4, 6, P.ancientTrunk, 0, 2.2, 0);\n  g.ico(2.9, ac3[0], 0, 6.8, 0, 1.15, 0.75, 1.15, 0.18, 1);\n  out[3] = { high: markShared(bakeShade(ancH3, 0, 10.6, 0.5, 1.16)), low: markShared(bakeShade(g.build(), 0, 9.2, 0.55, 1.12)) };\n  return out;\n}\nfunction rockGeometriesBase() {",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v3: скалы и руды с нуля (rockGeometriesV3) — кластеры гранёных глыб, кристаллы',
    pairs: [[
      "  out[9] = { high: markShared(g.build()) };\n  return out;\n}",
      "  out[9] = { high: markShared(g.build()) };\n  return out;\n}\n\n// ---- «Версия 3»: скалы и рудные узлы с нуля; индексы и {high, low} сохранены ----\nfunction rockGeometriesV3() {\n  const base = rockGeometriesBase(), P = PALETTE;\n  // валун-кластер: 5 гранёных глыб + пласт породы\n  let g = new GB(2051);\n  g.ico(1.35, P.rock[0], 0, 0.75, 0, 1.3, 0.9, 1.15, 0.35, 1);\n  g.dodec(0.95, P.rock[1], 1.05, 0.5, 0.6, 1.05, 0.85, 1, 0.2, 0.6);\n  g.dodec(0.8, P.rock[2], -0.95, 0.45, -0.5, 1.1, 0.9, 1.05, 0.18, 1.2);\n  g.dodec(0.62, shade(P.rock[0], 0.9), -0.35, 0.32, 1.1, 1, 0.8, 1, 0.12, 0.3);\n  g.dodec(0.5, shade(P.rock[1], 0.94), 0.55, 0.28, -1.05, 1, 0.85, 1, 0.1, 0.9);\n  g.box(2.6, 0.14, 0.5, shade(P.rock[2], 0.97), 0.3, 1.15, 0.35, 0, 0.5, 0.18);\n  base[4] = { high: markShared(bakeMoss(g.build(), 0x6f9d40, 0.5)), low: base[4].low };\n  // железо: тёмный кряж с ржавыми пластинами\n  g = new GB(2053);\n  g.ico(1.3, P.rockDark, 0, 0.72, 0, 1.2, 0.92, 1.05, 0.32, 1);\n  g.dodec(0.85, shade(P.rockDark, 0.9), -0.9, 0.4, 0.45, 1, 0.85, 1, 0.16, 0.5);\n  g.dodec(0.7, P.rock[1], 0.85, 0.32, -0.6, 1, 0.85, 1, 0.14, 0.8);\n  for (let i = 0; i < 11; i++) { const a = i / 11 * Math.PI * 2; g.box(0.3 + (i % 3) * 0.08, 0.24 + (i % 2) * 0.1, 0.26, i % 2 ? P.ironVein : 0xe0915a, Math.cos(a) * 1.05, 0.5 + (i % 3) * 0.3, Math.sin(a) * 0.92, a, i * 0.7, 0.5); }\n  g.box(0.9, 0.16, 0.5, shade(P.rockDark, 1.12), -0.15, 1.5, 0.15, 0.2, 0.4, 0.1);\n  base[5] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.28)), low: base[5].low };\n  // золото: светлая скала-«крепость» с самородками и тремя жилами\n  g = new GB(2055);\n  g.ico(1.25, P.rock[2], 0, 0.68, 0, 1.2, 0.9, 1.1, 0.3, 1);\n  g.dodec(0.75, P.rock[0], 0.9, 0.4, -0.35, 1, 0.85, 1, 0.16, 0.4);\n  g.dodec(0.6, shade(P.rock[2], 0.92), -0.8, 0.35, 0.55, 1, 0.8, 1, 0.14, 1.1);\n  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + 0.3; g.dodec(0.17 + (i % 3) * 0.07, i % 3 ? P.goldVein : 0xffe08a, Math.cos(a) * 0.95, 0.45 + (i % 4) * 0.24, Math.sin(a) * 0.85, 1.2, 0.8, 1, 0.04, a); }\n  g.box(1.9, 0.09, 0.15, 0xe9b93a, 0.1, 0.9, 0.7, 0, 0.3, 0.35);\n  g.box(1.6, 0.09, 0.15, 0xd8a52e, -0.55, 0.62, -0.62, 0, -0.8, 0.3);\n  base[6] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.28)), low: base[6].low };\n  // изумруд: тёмная порода + большая друза из 7 кристаллов\n  g = new GB(2057);\n  g.ico(1.25, P.rockDark, 0, 0.6, 0, 1.2, 0.85, 1.1, 0.3, 1);\n  g.dodec(0.7, P.rock[1], 0.9, 0.35, -0.4, 1, 0.85, 1, 0.16, 0.6);\n  crystal(g, P.emeraldVein, 0x9dffc8, 0, 1.7, 0, 1.6, 0.28, 0.06, -0.08);\n  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.2, t = 0.55 + (i % 3) * 0.12; crystal(g, i % 2 ? P.emeraldVein : 0x22b868, 0x8dffbe, Math.cos(a) * 0.8, 1.0 + (i % 3) * 0.14, Math.sin(a) * 0.7, 0.65 + (i % 3) * 0.3, 0.15 + (i % 2) * 0.05, Math.sin(a) * t, -Math.cos(a) * t); }\n  base[10] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.2)), low: base[10].low };\n  // алмаз: бледная порода + 7 голубых кристаллов с белыми остриями\n  g = new GB(2059);\n  g.ico(1.2, 0x6d6c68, 0, 0.58, 0, 1.2, 0.85, 1.1, 0.3, 1);\n  crystal(g, P.diamondVein, 0xf2fdff, 0.05, 1.85, 0, 1.7, 0.32, -0.06, 0.1);\n  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, t = 0.5 + (i % 2) * 0.2; crystal(g, i % 2 ? P.diamondVein : 0xbff4fb, 0xffffff, Math.cos(a) * 0.78, 1.0 + (i % 3) * 0.14, Math.sin(a) * 0.68, 0.8 + (i % 3) * 0.3, 0.18 + (i % 2) * 0.05, Math.sin(a) * t, -Math.cos(a) * t); }\n  base[11] = { high: markShared(bakeMoss(g.build(), 0x6f9440, 0.12)), low: base[11].low };\n  // обсидиан: чёрный монолит-«клык» + фиолетовые светящиеся кристаллы\n  g = new GB(2061);\n  g.ico(1.2, 0x1a1224, 0, 0.6, 0, 1.25, 0.9, 1.1, 0.26, 1);\n  g.dodec(0.85, 0x28173d, 0.6, 0.5, 0.4, 1.05, 0.75, 1, 0.12, 0.5);\n  g.box(0.85, 2.6, 0.85, 0x201532, -0.3, 1.6, -0.1, 0.12, 0.5, 0.2);\n  crystal(g, P.obsidianVein, 0xc7a0ff, 0.35, 3.0, 0.1, 1.2, 0.24, 0.14, -0.1);\n  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.3, t = 0.52 + (i % 2) * 0.18; crystal(g, i % 2 ? P.obsidianVein : 0x3b1f5e, 0xd9b8ff, Math.cos(a) * 0.8, 1.0 + (i % 3) * 0.14, Math.sin(a) * 0.7, 0.75 + (i % 3) * 0.26, 0.16 + (i % 2) * 0.05, Math.sin(a) * t, -Math.cos(a) * t); }\n  base[12] = { high: markShared(g.build()), low: base[12].low };\n  return base;\n}\nexport function rockGeometries() { return SKIN3 ? rockGeometriesV3() : rockGeometriesBase(); }",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v3: портал шахты — арочный оголовок с крышей и фонарями',
    pairs: [[
      "  // портал\n  g.box(0.5, H + 1.0, 0.5, 0x7a5430, -HW - 0.1, (H + 1.0) / 2, 0.1);\n  g.box(0.5, H + 1.0, 0.5, 0x7a5430, HW + 0.1, (H + 1.0) / 2, 0.1);\n  g.box(HW * 2 + 1.6, 0.55, 0.6, 0x6b4a2a, 0, H + 0.6, 0.1);\n  g.box(1.6, 0.6, 0.12, 0xc9a66b, 0, H + 1.25, -0.1);\n  g.oct(0.2, oreCol, 0, H + 1.25, -0.2, 0, 0, 0, 1, 1, 0.4);",
      "  if (!SKIN3) {\n    // портал (классика)\n    g.box(0.5, H + 1.0, 0.5, 0x7a5430, -HW - 0.1, (H + 1.0) / 2, 0.1);\n    g.box(0.5, H + 1.0, 0.5, 0x7a5430, HW + 0.1, (H + 1.0) / 2, 0.1);\n    g.box(HW * 2 + 1.6, 0.55, 0.6, 0x6b4a2a, 0, H + 0.6, 0.1);\n    g.box(1.6, 0.6, 0.12, 0xc9a66b, 0, H + 1.25, -0.1);\n    g.oct(0.2, oreCol, 0, H + 1.25, -0.2, 0, 0, 0, 1, 1, 0.4);\n  } else {\n    // «Версия 3»: арочный оголовок с двускатной крышей, вывеской руды и фонарями\n    g.cyl(0.26, 0.36, H + 1.7, 7, 0x6e4a2c, -HW - 0.15, (H + 1.7) / 2, 0.1);\n    g.cyl(0.26, 0.36, H + 1.7, 7, 0x6e4a2c, HW + 0.15, (H + 1.7) / 2, 0.1);\n    g.box(HW * 2 + 2.0, 0.3, 0.34, 0x7a5430, 0, H + 1.4, 0.1);\n    g.box(HW * 2 + 2.1, 0.14, 1.9, 0x8a6136, 0, H + 1.72, 0.45);\n    g.box(HW * 2 + 2.1, 0.14, 1.9, 0x5e3f26, 0, H + 1.98, 0.35, 0.62, 0, 0);\n    g.box(1.9, 0.5, 0.12, 0xc9a66b, 0, H + 1.55, -0.3);\n    g.oct(0.24, oreCol, 0, H + 1.55, -0.42, 0, 0, 0, 1, 1, 0.4);\n    g.oct(0.14, oreCol2, 0.24, H + 1.68, -0.38, 0, 0.5, 0, 1, 1, 0.3);\n    for (const sx of [-HW - 0.55, HW + 0.55]) {\n      g.box(0.22, 0.5, 0.22, 0x4d443c, sx, 0.65, 0.3);\n      g.box(0.3, 0.24, 0.3, 0xffe9b0, sx, 1.0, 0.3);\n    }\n  }",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v3: отвалы породы и друза руды у входа в шахту',
    pairs: [[
      "  // камни-«ступени» по бокам портала (стоят на земле, не перекрывают проход)\n  for (const sd of [-1, 1]) {\n    g.dodec(1.05 + r() * 0.25, pick(P.rock, r), sd * (HW + 1.45), 0.35, -0.55, 1.1, 0.8, 1.0, 0.12, r() * 3);\n    g.dodec(0.6 + r() * 0.2, pick(P.rock, r), sd * (HW + 2.6), 0.2, -1.4, 1, 0.75, 1, 0.1, r() * 3);\n  }",
      "  // камни-«ступени» по бокам портала (стоят на земле, не перекрывают проход)\n  for (const sd of [-1, 1]) {\n    g.dodec(1.05 + r() * 0.25, pick(P.rock, r), sd * (HW + 1.45), 0.35, -0.55, 1.1, 0.8, 1.0, 0.12, r() * 3);\n    g.dodec(0.6 + r() * 0.2, pick(P.rock, r), sd * (HW + 2.6), 0.2, -1.4, 1, 0.75, 1, 0.1, r() * 3);\n  }\n  if (SKIN3) {\n    // «Версия 3»: террикончики отвалов и друза руды, подсвечивающая вход\n    g.dodec(1.5 + r() * 0.3, shade(P.rock[1], 0.9), -(HW + 3.6), 0.42, 1.8 + r(), 1.25, 0.75, 1.1, 0.12, r() * 3);\n    g.dodec(1.1 + r() * 0.25, shade(P.rock[0], 0.92), HW + 3.8, 0.34, 2.2 + r(), 1.15, 0.7, 1.05, 0.1, r() * 3);\n    g.dodec(0.8, shade(P.rock[2], 0.95), -(HW + 2.7), 0.26, -2.0, 1.1, 0.65, 1, 0.08, r() * 3);\n    for (let i = 0; i < 5; i++) {\n      const a = i / 5 * Math.PI * 2 + r();\n      crystal(g, oreCol, oreCol2, Math.cos(a) * (HW + 0.9), 0.5 + (i % 3) * 0.25, 1.35 + Math.sin(a) * 0.5, 0.5 + (i % 2) * 0.3, 0.12 + (i % 2) * 0.04, Math.sin(a) * 0.4, -Math.cos(a) * 0.4);\n    }\n  }",
    ]],
  },
  {
    file: 'public/js/models.js',
    desc: 'v3: кристалл Сердца — 8 граней, пояс, выше остриё',
    pairs: [[
      "export function heartStoneGeometry() {\n  const pts = [];",
      "export function heartStoneGeometry() {\n  if (SKIN3) {\n    // «Версия 3»: гранёный кристалл — восьмиугольный пояс, второе кольцо выше, остриё выше\n    const pts = [];\n    const top = new THREE.Vector3(0, 2.75, 0), bot = new THREE.Vector3(0, -1.7, 0);\n    const ring = [], ring2 = [];\n    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05)); ring2.push(new THREE.Vector3(Math.cos(a + 0.4) * 0.72, 1.25, Math.sin(a + 0.4) * 0.72)); }\n    const tri = (a, b, c) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);\n    for (let i = 0; i < 8; i++) {\n      const a = ring[i], b = ring[(i + 1) % 8], c = ring2[i], d = ring2[(i + 1) % 8];\n      tri(a, c, b); tri(b, c, d);\n      tri(c, top, d);\n      tri(bot, a, b);\n    }\n    const g3 = new THREE.BufferGeometry();\n    g3.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));\n    g3.computeVertexNormals();\n    return g3;\n  }\n  const pts = [];",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v3: палитра мира — рассветное небо, тёплая трава, бирюзовая вода',
    pairs: [[
      "  water: 0x45c8c0, waterDeep: 0x0f6494,\n});",
      "  water: 0x45c8c0, waterDeep: 0x0f6494,\n});\n// ---- «Версия 3»: палитра с нуля — рассветное небо, тёплая зелень, бирюзовая вода ----\nexport const SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();\nif (SKIN3) Object.assign(PALETTE, {\n  skyTop: 0x2e5fb8, skyHorizon: 0xf2d9b0, fog: 0xe3d5c0,\n  hemiSky: 0xcfe0ff, hemiGround: 0x6a8f45,\n  grass: [0x7cc84e, 0x6abd40, 0x8ed45c, 0x72c245],\n  grassDark: [0x478c31, 0x529c3b, 0x3f842d],\n  sand: 0xecd9a4, rock: [0x8f9188, 0x7f817b, 0x9c9e96],\n  water: 0x3fd4c4, waterDeep: 0x0a5c8c,\n});",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v3: экспозиция 1.1',
    pairs: [[
      "renderer.toneMappingExposure = SKIN2 ? 1.06 : 1.0;   // v2 — чуть ярче и теплее",
      "renderer.toneMappingExposure = SKIN3 ? 1.1 : SKIN2 ? 1.06 : 1.0;   // v3 — ярче; v2 — чуть ярче и теплее",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v3: свет — рассветное солнце, густое небо, тёплое заполнение',
    pairs: [
      [
        "    const hemi = this.hemi = new THREE.HemisphereLight(SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN2 ? 0x7a9a52 : 0x86784f, SKIN2 ? 1.12 : 1.0);",
        "    const hemi = this.hemi = new THREE.HemisphereLight(SKIN3 ? 0xd2e2ff : SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN3 ? 0x6a8f45 : SKIN2 ? 0x7a9a52 : 0x86784f, SKIN3 ? 1.18 : SKIN2 ? 1.12 : 1.0);",
      ],
      [
        "    const amb = new THREE.AmbientLight(SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN2 ? 0.16 : 0.12);",
        "    const amb = new THREE.AmbientLight(SKIN3 ? 0xcfe0ff : SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN3 ? 0.18 : SKIN2 ? 0.16 : 0.12);",
      ],
      [
        "    const sun = this.sun = new THREE.DirectionalLight(SKIN2 ? 0xfff3da : 0xffe2b4, SKIN2 ? 3.1 : 2.95);",
        "    const sun = this.sun = new THREE.DirectionalLight(SKIN3 ? 0xfff6e2 : SKIN2 ? 0xfff3da : 0xffe2b4, SKIN3 ? 3.2 : SKIN2 ? 3.1 : 2.95);",
      ],
    ],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v3: вода — светящаяся бирюза, тёплые блики',
    pairs: [[
      "      cShallow: { value: new THREE.Color(SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN2 ? 0x0d5a94 : 0x13608f) },\n      cSky: { value: new THREE.Color(SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN2 ? 0xf8feff : 0xf4fbff) },",
      "      cShallow: { value: new THREE.Color(SKIN3 ? 0x53e8d6 : SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN3 ? 0x0a5488 : SKIN2 ? 0x0d5a94 : 0x13608f) },\n      cSky: { value: new THREE.Color(SKIN3 ? 0xdaf2f0 : SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN3 ? 0xfff8e8 : SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN3 ? 0xfaffff : SKIN2 ? 0xf8feff : 0xf4fbff) },",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v3: солнце в шейдере неба — теплее',
    pairs: [[
      "        fogC: { value: new THREE.Color(PALETTE.fog) }, sunC: { value: new THREE.Color(0xffd9a0) },",
      "        fogC: { value: new THREE.Color(PALETTE.fog) }, sunC: { value: new THREE.Color(SKIN3 ? 0xffe2b4 : 0xffd9a0) },",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v3: bloom ×1.28 — мягкое свечение',
    pairs: [[
      "    if (this.bloom) this.bloom.strength = A.bloom + (N.bloom - A.bloom) * n;",
      "    if (this.bloom) { this.bloom.strength = A.bloom + (N.bloom - A.bloom) * n; if (SKIN3) this.bloom.strength *= 1.28; }",
    ]],
  },
  {
    file: 'public/js/thumbs.js',
    desc: 'v3: кэш иконок третьей версии отдельно (сигнатура v3-v3)',
    pairs: [
      [
        "export const THUMB_URL = {};          // ключ -> blob:URL\n// «Версия 2» оформления меняет мир — иконки перегенерируются в свой кэш (v3-v2)\nconst SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();",
        "export const THUMB_URL = {};          // ключ -> blob:URL\n// «Версия 2» оформления меняет мир — иконки перегенерируются в свой кэш (v3-v2)\nconst SKIN2 = (() => { try { return localStorage.getItem('uiSkin') === 'v2'; } catch (e) { return false; } })();\n// «Версия 3» — свой кэш (v3-v3): новые модели меняют превью\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();",
      ],
      [
        "  return 'v3' + (SKIN2 ? '-v2' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
        "  return 'v3' + (SKIN2 ? '-v2' : SKIN3 ? '-v3' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
      ],
    ],
  },
  {
    file: 'public/js/icons.js',
    desc: 'v3: новые минималистичные иконки вкладок и кнопок',
    pairs: [[
      "// снимок исходных SVG (для холста подписей) и объёмные иконки предметов\nexport const ICONS_SVG = Object.assign({}, ICONS);",
      "// снимок исходных SVG (для холста подписей) и объёмные иконки предметов\nexport const ICONS_SVG = Object.assign({}, ICONS);\n\n// ---- «Версия 3»: новые иконки — тонкая линия, единый минимальный стиль ----\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();\nif (SKIN3) Object.assign(ICONS, {\n  squad: S('<circle cx=\"8.4\" cy=\"7.2\" r=\"2.7\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\"/><path d=\"M3.2 19.4c0-3.4 2.3-5.6 5.2-5.6s5.2 2.2 5.2 5.6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\"/><circle cx=\"16.6\" cy=\"8.6\" r=\"2.1\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" opacity=\".75\"/><path d=\"M14.8 13.9c2.8-.4 6 .9 6 4.4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" opacity=\".75\"/>'),\n  heart: S('<path d=\"M12 2.6 18 9l-6 12.4L6 9z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"/><path d=\"M6 9h12M12 2.6 9.4 9 12 21.4M12 2.6l2.6 6.4L12 21.4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.1\" opacity=\".6\" stroke-linejoin=\"round\"/>'),\n  build: S('<rect x=\"4\" y=\"9\" width=\"16\" height=\"11\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\"/><path d=\"M4 14.5h16M9.3 9v5.5M14.6 9v5.5M6.6 14.5V20M12 14.5V20M17.3 14.5V20\" stroke=\"currentColor\" stroke-width=\"1.2\" opacity=\".65\"/><path d=\"M12 9V6.2h4.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\"/>'),\n  craft: S('<path d=\"M4.5 7.5h11c-.6 2.4-2.3 3.7-4.8 4h-.4v3.6l2.6 3h-5.8l2.6-3v-3.6h-.4C6.8 11.2 5.1 9.9 4.5 7.5z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linejoin=\"round\"/><path d=\"M16.2 5.3c2.6.4 3.6 1.2 3.6 2.2h-4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\"/>'),\n  coins: S('<ellipse cx=\"12\" cy=\"6.6\" rx=\"6.6\" ry=\"2.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"/><path d=\"M5.4 6.6v5.2c0 1.4 3 2.5 6.6 2.5s6.6-1.1 6.6-2.5V6.6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"/><path d=\"M5.4 11.8V17c0 1.4 3 2.5 6.6 2.5s6.6-1.1 6.6-2.5v-5.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"/>'),\n  gear: S('<circle cx=\"12\" cy=\"12\" r=\"3.1\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"/><path d=\"M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\"/>'),\n  chat: S('<path d=\"M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.6 4v-4h1.1A2.5 2.5 0 0 1 4 13.5z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linejoin=\"round\"/>'),\n  online: S('<circle cx=\"9.2\" cy=\"8\" r=\"2.9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"/><path d=\"M3.6 19.2c0-3.2 2.4-5.2 5.6-5.2s5.6 2 5.6 5.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\"/><circle cx=\"17\" cy=\"9.2\" r=\"2\" fill=\"currentColor\" opacity=\".7\"/><path d=\"M16.4 13.6c2.5.2 4.2 1.7 4.2 4.2\" stroke=\"currentColor\" stroke-width=\"1.6\" fill=\"none\" stroke-linecap=\"round\" opacity=\".7\"/>'),\n  trade: S('<path d=\"M12 3.6v16.8M5.4 20.4h13.2M6.6 6.2h10.8M7.8 6.2 5 12.4h5.6zM16.2 6.2l-2.8 6.2h5.6z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><circle cx=\"5\" cy=\"14.6\" r=\"1.6\" fill=\"currentColor\" opacity=\".8\"/><circle cx=\"19\" cy=\"14.6\" r=\"1.6\" fill=\"currentColor\" opacity=\".8\"/>'),\n  trophy: S('<path d=\"M8 3.6h8v4.6a4 4 0 0 1-8 0z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"/><path d=\"M8 5H4.6a3.4 3.4 0 0 0 3.6 3.6M16 5h3.4a3.4 3.4 0 0 1-3.6 3.6M12 12.2v3M8.6 19.8h6.8l-.8-2.6H9.4z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linejoin=\"round\"/>'),\n  units: S('<path d=\"M12 2.8 19 5.4v5.4c0 4.8-3 8.2-7 9.6-4-1.4-7-4.8-7-9.6V5.4z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linejoin=\"round\"/><path d=\"M12 6.6 15.8 8v3c0 2.8-1.6 4.8-3.8 5.8-2.2-1-3.8-3-3.8-5.8V8z\" fill=\"currentColor\" opacity=\".28\"/>'),\n});",
    ]],
  },
  {
    file: 'public/js/hud.js',
    desc: 'v3: пункт «Версия 3» в выборе оформления',
    pairs: [[
      "${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль']].map(([v, n]) => `<option value=\"${v}\"${(function () { try { return localStorage.getItem('uiSkin') === 'v2' ? 'v2' : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}",
      "${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль'], ['v3', 'Версия 3 — новые модели и интерфейс']].map(([v, n]) => `<option value=\"${v}\"${(function () { try { const s = localStorage.getItem('uiSkin'); return (s === 'v2' || s === 'v3') ? s : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}",
    ]],
  },
  {
    file: 'public/js/hud.js',
    desc: 'v3: обработчик оформления понимает три стиля',
    pairs: [[
      "      if (el.dataset.inp === 'skin') {\n        try { localStorage.setItem('uiSkin', el.value); } catch (e) { /* нет localStorage */ }\n        const l = document.getElementById('cssV2'); if (l) l.disabled = el.value !== 'v2';\n        this.toast(el.value === 'v2' ? 'Оформление «Версия 2»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)' : 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)', 'info');\n      }",
      "      if (el.dataset.inp === 'skin') {\n        try { localStorage.setItem('uiSkin', el.value); } catch (e) { /* нет localStorage */ }\n        const l2 = document.getElementById('cssV2'); if (l2) l2.disabled = el.value !== 'v2';\n        const l3 = document.getElementById('cssV3'); if (l3) l3.disabled = el.value !== 'v3';\n        this.toast(el.value === 'classic' ? 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)' : 'Оформление «' + (el.value === 'v3' ? 'Версия 3' : 'Версия 2') + '»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)', 'info');\n      }",
    ]],
  },
  {
    file: 'public/index.html',
    desc: 'v3: стили третьей версии (cssV3) + загрузчик двух тем',
    pairs: [[
      "<link rel=\"stylesheet\" href=\"/css/newgame.css\">\n<link rel=\"stylesheet\" href=\"/css/v2.css\" id=\"cssV2\" disabled>\n<script>try { if (localStorage.getItem('uiSkin') === 'v2') document.getElementById('cssV2').disabled = false; } catch (e) { /* нет localStorage */ }</script>",
      "<link rel=\"stylesheet\" href=\"/css/newgame.css\">\n<link rel=\"stylesheet\" href=\"/css/v2.css\" id=\"cssV2\" disabled>\n<link rel=\"stylesheet\" href=\"/css/v3.css\" id=\"cssV3\" disabled>\n<script>try { var sk = localStorage.getItem('uiSkin'); if (sk === 'v2') document.getElementById('cssV2').disabled = false; if (sk === 'v3') document.getElementById('cssV3').disabled = false; } catch (e) { /* нет localStorage */ }</script>",
    ]],
  },
  {
    file: 'public/js/hud.js',
    desc: 'v3: вертикальный док — короткие подписи вкладок (длинные обрезаются)',
    pairs: [[
      "    for (const b of $('ptabs').children) {\n      if (!b.dataset.tab) continue;\n      b.onclick = () => this.setTab(b.dataset.tab);\n    }",
      "    for (const b of $('ptabs').children) {\n      if (!b.dataset.tab) continue;\n      b.onclick = () => this.setTab(b.dataset.tab);\n    }\n    // «Версия 3»: вертикальный док слева — короткие подписи (длинные не влезают в колонку)\n    if (function () { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } }()) {\n      const short = { squad: 'Отряд', base: 'База', build: 'Стройка', craft: 'Крафт', res: 'Валюта' };\n      for (const b of $('ptabs').children) {\n        if (!b.dataset.tab) continue;\n        const n = b.childNodes[b.childNodes.length - 1];\n        if (n && n.nodeType === 3 && short[b.dataset.tab]) n.textContent = short[b.dataset.tab];\n      }\n    }",
    ]],
  },
  // ==================== «Версия 4»: реализм — снежные шапки, течение, слоёная одежда, премиум-CSS (uiSkin=v4) ====================
  {
    file: 'public/js/look.js',
    desc: 'v4: константа стиля + uniform uV4 в материале ландшафта',
    pairs: [
      [
        "export const LOOK = {",
        "// «Версия 4» (uiSkin=v4): вечные снежные шапки, мокрые низины — материал ландшафта знает о стиле\nconst SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();\nexport const LOOK = {",
      ],
      [
        "    sh.uniforms.uTime = lookUniforms.uTime;",
        "    sh.uniforms.uTime = lookUniforms.uTime;\n    sh.uniforms.uV4 = { value: SKIN4 ? 1.0 : 0.0 };",
      ],
      [
        "    sh.fragmentShader = 'varying vec3 vTW; varying vec3 vTN; uniform float uTime;\\n' + NOISE_GLSL + SEASON_GLSL + `",
        "    sh.fragmentShader = 'varying vec3 vTW; varying vec3 vTN; uniform float uTime; uniform float uV4;\\n' + NOISE_GLSL + SEASON_GLSL + `",
      ],
      [
        "        diffuseColor.rgb = lkC;",
        "        if (uV4 > 0.5) {\n          // «Версия 4»: вечные снежные шапки на высоких горах (не зависят от сезона) + тёмные влажные низины у воды\n          float lkCap4 = smoothstep(26.0, 36.0, vTW.y + lkN2 * 7.0) * (1.0 - smoothstep(0.5, 0.78, lkSlope));\n          lkC = mix(lkC, vec3(0.93, 0.95, 0.98) * (0.88 + lkN3 * 0.14), lkCap4);\n          lkC *= 1.0 - 0.16 * smoothstep(0.05, 0.4, vTW.y) * smoothstep(0.55, 0.82, lkN3) * (1.0 - lkRock);\n        }\n        diffuseColor.rgb = lkC;",
      ],
    ],
  },
  {
    file: 'public/js/models.js',
    desc: 'v4: константа стиля моделей + деревья/скалы/шахта/Сердце от v3',
    pairs: [
      [
        "// «Версия 3»: модели с нуля (деревья, скалы, шахты, Сердце) — uiSkin=v3; оригинал не тронут.\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();",
        "// «Версия 3»: модели с нуля (деревья, скалы, шахты, Сердце) — uiSkin=v3; оригинал не тронут.\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();\n// «Версия 4» (uiSkin=v4): реализм — наследует модели v3, добавляет одежду юнитов и глубже отделку.\nconst SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();",
      ],
      [
        "  if (SKIN3) return treeGeometriesV3();",
        "  if (SKIN3 || SKIN4) return treeGeometriesV3();",
      ],
      [
        "export function rockGeometries() { return SKIN3 ? rockGeometriesV3() : rockGeometriesBase(); }",
        "export function rockGeometries() { return (SKIN3 || SKIN4) ? rockGeometriesV3() : rockGeometriesBase(); }",
      ],
      [
        "  if (!SKIN3) {\n    // портал (классика)",
        "  if (!(SKIN3 || SKIN4)) {\n    // портал (классика)",
      ],
      [
        "  if (SKIN3) {\n    // «Версия 3»: террикончики отвалов и друза руды, подсвечивающая вход",
        "  if (SKIN3 || SKIN4) {\n    // «Версия 3/4»: террикончики отвалов и друза руды, подсвечивающая вход",
      ],
      [
        "  if (SKIN3) {\n    // «Версия 3»: гранёный кристалл — восьмиугольный пояс, второе кольцо выше, остриё выше",
        "  if (SKIN3 || SKIN4) {\n    // «Версия 3/4»: гранёный кристалл — восьмиугольный пояс, второе кольцо выше, остриё выше",
      ],
    ],
  },
  {
    file: 'public/js/models.js',
    desc: 'v4: материалы — максимум микродеталей и кромки',
    pairs: [
      [
        "export const vcMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { detail: SKIN3 ? 0.11 : 0.07 }));",
        "export const vcMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { detail: SKIN4 ? 0.13 : SKIN3 ? 0.11 : 0.07 }));",
      ],
      [
        "export const bldMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN3 ? 0.44 : 0.34, aoH: 1.8, detail: SKIN3 ? 0.12 : 0.08, scale: 1.3 }));",
        "export const bldMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN4 ? 0.46 : SKIN3 ? 0.44 : 0.34, aoH: 1.8, detail: SKIN4 ? 0.13 : SKIN3 ? 0.12 : 0.08, scale: 1.3 }));",
      ],
      [
        "export const rockMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN3 ? 0.4 : 0.32, aoH: 0.8, detail: SKIN3 ? 0.16 : 0.12, scale: 2.2 }));",
        "export const rockMat = markShared(enhance(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { ao: SKIN4 ? 0.42 : SKIN3 ? 0.4 : 0.32, aoH: 0.8, detail: SKIN4 ? 0.17 : SKIN3 ? 0.16 : 0.12, scale: 2.2 }));",
      ],
      [
        "export const treeMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 1.4, 0.006, 'wind-tree'), { ao: SKIN3 ? 0.5 : 0.42, aoH: 2.2, detail: SKIN3 ? 0.13 : 0.1, scale: 2.4, rim: SKIN3 ? 0.46 : 0.3 }));",
        "export const treeMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 1.4, 0.006, 'wind-tree'), { ao: SKIN4 ? 0.52 : SKIN3 ? 0.5 : 0.42, aoH: 2.2, detail: SKIN4 ? 0.14 : SKIN3 ? 0.13 : 0.1, scale: 2.4, rim: SKIN4 ? 0.5 : SKIN3 ? 0.46 : 0.3 }));",
      ],
      [
        "export const bushMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.2, 0.05, 'wind-bush'), { ao: SKIN3 ? 0.46 : 0.38, aoH: 0.7, detail: SKIN3 ? 0.13 : 0.1, scale: 3.0, rim: SKIN3 ? 0.44 : 0.3 }));",
        "export const bushMat = markShared(enhance(windify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.2, 0.05, 'wind-bush'), { ao: SKIN4 ? 0.48 : SKIN3 ? 0.46 : 0.38, aoH: 0.7, detail: SKIN4 ? 0.13 : SKIN3 ? 0.13 : 0.1, scale: 3.0, rim: SKIN4 ? 0.48 : SKIN3 ? 0.44 : 0.3 }));",
      ],
    ],
  },
  {
    file: 'public/js/models.js',
    desc: 'v4: юниты — оттенки кожи, кэш отдельный',
    pairs: [
      [
        "export function unitPartGeos(color, hairIdx = 0) {\n  const shirt = new THREE.Color(color).getHex();\n  const dark = shade(shirt, 0.7);\n  return cachedPart('u' + shirt + '_' + hairIdx, () => {",
        "export function unitPartGeos(color, hairIdx = 0) {\n  const shirt = new THREE.Color(color).getHex();\n  const dark = shade(shirt, 0.7);\n  // «Версия 4»: живая кожа — оттенок зависит от причёски (детерминированно по кэшу)\n  const sk = SKIN4 ? shade(SKIN, 0.9 + (hairIdx % 3) * 0.06) : SKIN;\n  return cachedPart('u' + shirt + '_' + hairIdx + (SKIN4 ? '_v4' : ''), () => {",
      ],
      [
        "    body.box(0.12, 0.1, 0.12, SKIN, 0, 1.52, 0);\n    body.box(0.36, 0.36, 0.34, SKIN, 0, 1.74, 0);",
        "    body.box(0.12, 0.1, 0.12, sk, 0, 1.52, 0);\n    body.box(0.36, 0.36, 0.34, sk, 0, 1.74, 0);",
      ],
      [
        "    body.box(0.06, 0.08, 0.06, shade(SKIN, 0.9), 0, 1.7, 0.19);",
        "    body.box(0.06, 0.08, 0.06, shade(sk, 0.9), 0, 1.7, 0.19);",
      ],
      [
        "    arm.box(0.14, 0.2, 0.15, SKIN, 0, -0.48, 0);\n    arm.box(0.15, 0.12, 0.16, SKIN, 0, -0.63, 0.01);",
        "    arm.box(0.14, 0.2, 0.15, sk, 0, -0.48, 0);\n    arm.box(0.15, 0.12, 0.16, sk, 0, -0.63, 0.01);",
      ],
      [
        "    low.box(0.36, 0.36, 0.34, SKIN, 0, 1.72, 0);",
        "    low.box(0.36, 0.36, 0.34, sk, 0, 1.72, 0);",
      ],
    ],
  },
  {
    file: 'public/js/models.js',
    desc: 'v4: одежда юнитов — туника с каймой, диагональная перевязь, плащ-накидка, сумка, манжеты, высокие сапоги',
    pairs: [[
      "    low.box(0.16, 0.62, 0.17, shirt, -0.33, 1.15, 0);\n    low.box(0.16, 0.62, 0.17, shirt, 0.33, 1.15, 0);\n    return { body: body.build(), leg: leg.build(), arm: arm.build(), low: low.build() };",
      "    low.box(0.16, 0.62, 0.17, shirt, -0.33, 1.15, 0);\n    low.box(0.16, 0.62, 0.17, shirt, 0.33, 1.15, 0);\n    if (SKIN4) {\n      // «Версия 4»: слоёная одежда поверх базовой фигуры (анимация не задета — те же группы)\n      body.box(0.54, 0.16, 0.34, dark, 0, 1.03, 0);                       // кайма туники\n      body.box(0.07, 0.62, 0.03, 0x4a3220, 0.1, 1.2, 0.17, 0.3, 0, 0.12);  // перевязь через грудь\n      body.box(0.08, 0.1, 0.05, 0xd9a520, 0.18, 1.02, 0.16);              // пряжка на перевязи\n      body.box(0.16, 0.09, 0.32, dark, -0.25, 1.5, 0);                    // наплечники\n      body.box(0.16, 0.09, 0.32, dark, 0.25, 1.5, 0);\n      body.box(0.13, 0.15, 0.07, 0x6b4a2a, -0.2, 0.95, 0.18);             // сумка на поясе\n      body.box(0.36, 0.08, 0.05, HAIR[hairIdx], 0, 1.88, 0.15);           // чёлка\n      body.box(0.46, 0.3, 0.06, shade(shirt, 0.55), 0, 1.28, -0.19);      // складка плаща сзади\n      arm.box(0.17, 0.07, 0.18, dark, 0, -0.35, 0);                       // манжеты\n      leg.box(0.22, 0.14, 0.24, shade(BOOTS, 1.25), 0, -0.52, 0.01);      // верх сапога\n      leg.box(0.23, 0.06, 0.31, 0x2e2620, 0, -0.81, 0.03);                // подошва\n    }\n    return { body: body.build(), leg: leg.build(), arm: arm.build(), low: low.build() };",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v4: палитра — приглушённые естественные тона',
    pairs: [[
      "  water: 0x3fd4c4, waterDeep: 0x0a5c8c,\n});",
      "  water: 0x3fd4c4, waterDeep: 0x0a5c8c,\n});\n// ---- «Версия 4»: естественно-реалистичная палитра — спокойная зелень, тёплая земля ----\nexport const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();\nif (SKIN4) Object.assign(PALETTE, {\n  skyTop: 0x4682c4, skyHorizon: 0xdcd0be, fog: 0xd6cfc2,\n  hemiSky: 0xc9dcf5, hemiGround: 0x5e7a44,\n  grass: [0x74b848, 0x67ad3e, 0x81c152, 0x6db344],\n  grassDark: [0x478531, 0x52923a, 0x3f7d2c],\n  sand: 0xd9c491, dirt: 0x8f7448, rock: [0x8a8a82, 0x7c7c76, 0x979588],\n  water: 0x2f9e9e, waterDeep: 0x0c4f7e,\n});",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v4: экспозиция 1.03 (контраст вместо пересвета)',
    pairs: [[
      "renderer.toneMappingExposure = SKIN3 ? 1.1 : SKIN2 ? 1.06 : 1.0;   // v3 — ярче; v2 — чуть ярче и теплее",
      "renderer.toneMappingExposure = SKIN4 ? 1.03 : SKIN3 ? 1.1 : SKIN2 ? 1.06 : 1.0;   // v4 — контраст; v3 — ярче",
    ]],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v4: свет — нейтрально-тёплое солнце, спокойное заполнение',
    pairs: [
      [
        "    const hemi = this.hemi = new THREE.HemisphereLight(SKIN3 ? 0xd2e2ff : SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN3 ? 0x6a8f45 : SKIN2 ? 0x7a9a52 : 0x86784f, SKIN3 ? 1.18 : SKIN2 ? 1.12 : 1.0);",
        "    const hemi = this.hemi = new THREE.HemisphereLight(SKIN4 ? 0xc9dcf5 : SKIN3 ? 0xd2e2ff : SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN4 ? 0x5e7a44 : SKIN3 ? 0x6a8f45 : SKIN2 ? 0x7a9a52 : 0x86784f, SKIN4 ? 1.05 : SKIN3 ? 1.18 : SKIN2 ? 1.12 : 1.0);",
      ],
      [
        "    const amb = new THREE.AmbientLight(SKIN3 ? 0xcfe0ff : SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN3 ? 0.18 : SKIN2 ? 0.16 : 0.12);",
        "    const amb = new THREE.AmbientLight(SKIN4 ? 0xc9d4ea : SKIN3 ? 0xcfe0ff : SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN4 ? 0.14 : SKIN3 ? 0.18 : SKIN2 ? 0.16 : 0.12);",
      ],
      [
        "    const sun = this.sun = new THREE.DirectionalLight(SKIN3 ? 0xfff6e2 : SKIN2 ? 0xfff3da : 0xffe2b4, SKIN3 ? 3.2 : SKIN2 ? 3.1 : 2.95);",
        "    const sun = this.sun = new THREE.DirectionalLight(SKIN4 ? 0xfff1dd : SKIN3 ? 0xfff6e2 : SKIN2 ? 0xfff3da : 0xffe2b4, SKIN4 ? 3.0 : SKIN3 ? 3.2 : SKIN2 ? 3.1 : 2.95);",
      ],
    ],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v4: вода — выше волны и сильнее рябь (течение читается)',
    pairs: [
      [
        "          wp.y += sin(wp.x * 0.05 + uTime * 0.9) * 0.16 + cos(wp.z * 0.06 + uTime * 0.7) * 0.14;",
        "          wp.y += sin(wp.x * 0.05 + uTime * 0.9) * ((SKIN3 || SKIN4) ? 0.19 : 0.16) + cos(wp.z * 0.06 + uTime * 0.7) * ((SKIN3 || SKIN4) ? 0.16 : 0.14);",
      ],
      [
        "          vec3 n = normalize(vec3(-g.x * 0.07, 1.0, -g.y * 0.07));",
        "          vec3 n = normalize(vec3(-g.x * ((SKIN3 || SKIN4) ? 0.095 : 0.07), 1.0, -g.y * ((SKIN3 || SKIN4) ? 0.095 : 0.07)));",
      ],
      [
        "      cShallow: { value: new THREE.Color(SKIN3 ? 0x53e8d6 : SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN3 ? 0x0a5488 : SKIN2 ? 0x0d5a94 : 0x13608f) },\n      cSky: { value: new THREE.Color(SKIN3 ? 0xdaf2f0 : SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN3 ? 0xfff8e8 : SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN3 ? 0xfaffff : SKIN2 ? 0xf8feff : 0xf4fbff) },",
        "      cShallow: { value: new THREE.Color(SKIN4 ? 0x39b8b0 : SKIN3 ? 0x53e8d6 : SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN4 ? 0x0c4f7e : SKIN3 ? 0x0a5488 : SKIN2 ? 0x0d5a94 : 0x13608f) },\n      cSky: { value: new THREE.Color(SKIN4 ? 0xd8e6e0 : SKIN3 ? 0xdaf2f0 : SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN4 ? 0xfff2d8 : SKIN3 ? 0xfff8e8 : SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN4 ? 0xf6fbfa : SKIN3 ? 0xfaffff : SKIN2 ? 0xf8feff : 0xf4fbff) },",
      ],
    ],
  },
  {
    file: 'public/js/scene.js',
    desc: 'v4: солнце неба — спокойнее; bloom ×1.15',
    pairs: [
      [
        "        fogC: { value: new THREE.Color(PALETTE.fog) }, sunC: { value: new THREE.Color(SKIN3 ? 0xffe2b4 : 0xffd9a0) },",
        "        fogC: { value: new THREE.Color(PALETTE.fog) }, sunC: { value: new THREE.Color(SKIN4 ? 0xffdfae : SKIN3 ? 0xffe2b4 : 0xffd9a0) },",
      ],
      [
        "    if (this.bloom) { this.bloom.strength = A.bloom + (N.bloom - A.bloom) * n; if (SKIN3) this.bloom.strength *= 1.28; }",
        "    if (this.bloom) { this.bloom.strength = A.bloom + (N.bloom - A.bloom) * n; if (SKIN4) this.bloom.strength *= 1.15; else if (SKIN3) this.bloom.strength *= 1.28; }",
      ],
    ],
  },
  {
    file: 'public/js/thumbs.js',
    desc: 'v4: кэш иконок четвёртой версии отдельно (сигнатура v3-v4)',
    pairs: [
      [
        "// «Версия 3» — свой кэш (v3-v3): новые модели меняют превью\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();",
        "// «Версия 3» — свой кэш (v3-v3): новые модели меняют превью\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();\n// «Версия 4» — свой кэш (v3-v4)\nconst SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();",
      ],
      [
        "  return 'v3' + (SKIN2 ? '-v2' : SKIN3 ? '-v3' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
        "  return 'v3' + (SKIN2 ? '-v2' : SKIN3 ? '-v3' : SKIN4 ? '-v4' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
      ],
    ],
  },
  {
    file: 'public/js/icons.js',
    desc: 'v4: тонкие иконки и в четвёртой версии',
    pairs: [
      [
        "// ---- «Версия 3»: новые иконки — тонкая линия, единый минимальный стиль ----\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();\nif (SKIN3) Object.assign(ICONS, {",
        "// ---- «Версия 3»: новые иконки — тонкая линия, единый минимальный стиль ----\nconst SKIN3 = (() => { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } })();\nconst SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();\nif (SKIN3 || SKIN4) Object.assign(ICONS, {",
      ],
    ],
  },
  {
    file: 'public/js/hud.js',
    desc: 'v4: пункт «Версия 4 — реализм» в выборе оформления',
    pairs: [
      [
        "${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль'], ['v3', 'Версия 3 — новые модели и интерфейс']].map(([v, n]) => `<option value=\"${v}\"${(function () { try { const s = localStorage.getItem('uiSkin'); return (s === 'v2' || s === 'v3') ? s : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}",
        "${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль'], ['v3', 'Версия 3 — новые модели и интерфейс'], ['v4', 'Версия 4 — реализм']].map(([v, n]) => `<option value=\"${v}\"${(function () { try { const s = localStorage.getItem('uiSkin'); return (s === 'v2' || s === 'v3' || s === 'v4') ? s : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}",
      ],
      [
        "      if (el.dataset.inp === 'skin') {\n        try { localStorage.setItem('uiSkin', el.value); } catch (e) { /* нет localStorage */ }\n        const l2 = document.getElementById('cssV2'); if (l2) l2.disabled = el.value !== 'v2';\n        const l3 = document.getElementById('cssV3'); if (l3) l3.disabled = el.value !== 'v3';\n        this.toast(el.value === 'classic' ? 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)' : 'Оформление «' + (el.value === 'v3' ? 'Версия 3' : 'Версия 2') + '»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)', 'info');\n      }",
        "      if (el.dataset.inp === 'skin') {\n        try { localStorage.setItem('uiSkin', el.value); } catch (e) { /* нет localStorage */ }\n        const l2 = document.getElementById('cssV2'); if (l2) l2.disabled = el.value !== 'v2';\n        const l3 = document.getElementById('cssV3'); if (l3) l3.disabled = !(el.value === 'v3' || el.value === 'v4');\n        const l4 = document.getElementById('cssV4'); if (l4) l4.disabled = el.value !== 'v4';\n        this.toast(el.value === 'classic' ? 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)' : 'Оформление «' + (el.value === 'v4' ? 'Версия 4' : el.value === 'v3' ? 'Версия 3' : 'Версия 2') + '»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)', 'info');\n      }",
      ],
      [
        "    // «Версия 3»: вертикальный док слева — короткие подписи (длинные не влезают в колонку)\n    if (function () { try { return localStorage.getItem('uiSkin') === 'v3'; } catch (e) { return false; } }()) {",
        "    // «Версия 3/4»: вертикальный док слева — короткие подписи (длинные не влезают в колонку)\n    if (function () { try { const s = localStorage.getItem('uiSkin'); return s === 'v3' || s === 'v4'; } catch (e) { return false; } }()) {",
      ],
    ],
  },
  {
    file: 'public/index.html',
    desc: 'v4: стили четвёртой версии (cssV4) + загрузчик трёх тем',
    pairs: [[
      "<link rel=\"stylesheet\" href=\"/css/v3.css\" id=\"cssV3\" disabled>\n<script>try { var sk = localStorage.getItem('uiSkin'); if (sk === 'v2') document.getElementById('cssV2').disabled = false; if (sk === 'v3') document.getElementById('cssV3').disabled = false; } catch (e) { /* нет localStorage */ }</script>",
      "<link rel=\"stylesheet\" href=\"/css/v3.css\" id=\"cssV3\" disabled>\n<link rel=\"stylesheet\" href=\"/css/v4.css\" id=\"cssV4\" disabled>\n<script>try { var sk = localStorage.getItem('uiSkin'); if (sk === 'v2') document.getElementById('cssV2').disabled = false; if (sk === 'v3' || sk === 'v4') { document.getElementById('cssV3').disabled = false; if (sk === 'v4') document.getElementById('cssV4').disabled = false; } } catch (e) { /* нет localStorage */ }</script>",
    ]],
  },
// 1) models.js — SKIN5-константа
{
  file: 'public/js/models.js',
  desc: 'v5: константа стиля моделей',
  pairs: [[
    "const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();",
    "const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();\n// «Версия 5 — шедевр»: абсолютно новые модели (ивент-оформление не тронуты)\nconst SKIN5 = (() => { try { return localStorage.getItem('uiSkin') === 'v5'; } catch (e) { return false; } })();",
  ]],
},
// 2) models.js — гейт деревьев
{
  file: 'public/js/models.js',
  desc: 'v5: деревья с нуля — шелестящие кроны, покривая завязи, поросль',
  pairs: [[
    "  if (SKIN3 || SKIN4) return treeGeometriesV3();\n  return out;\n}",
    "  if (SKIN3 || SKIN4) return treeGeometriesV3();\n  if (SKIN5) return treeGeometriesV5();\n  return out;\n}",
  ]],
},
// 3) models.js — функция деревьев V5 (вставка перед горой «export function rockGeometriesBase»)
{
  file: 'public/js/models.js',
  desc: 'v5: treeGeometriesV5 — новаторские кроны, антиалиасинг, поросль',
  pairs: [[
    "function rockGeometriesBase() {",
    "// ---- «Версия 5 — шедевр»: деревья с нуля.\n// Формат { high, low } и индексы прежние (0 дуб, 1 сосна, 2 берёза, 3 исполин).\n// Кроны: перекошенные кристаллоидные «капели» (ico det 1), для дуба/берёзы — завязи,\n// сосна — 9-гранные рожки со шпинделями, исполин — раскидистые веерные ветки.\nfunction treeGeometriesV5() {\n  const P = PALETTE, out = {};\n  // дуб: перекошенный ствол, горизонтальные завязи-ветки, 7 капель кроны\n  let g = new GB(511);\n  g.cyl(0.27, 0.46, 2.6, 8, P.trunk, 0, 1.3, 0, 0.1, 0.15, 0, 0.05);\n  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.5, la = a * 0.8;\n    g.cyl(0.16, 0.12, 1.25, 6, shade(P.trunk, 0.92), Math.cos(la) * 0.5, 1.95, Math.sin(la) * 0.5, 0, 0, -a, Math.sin(a) * 0.4); }\n  const oak5 = [0x54a238, 0x68b748, 0x469430, 0x7cc452];\n  const oakB = [[1.5, 0.1, 3.7, 0.15, 1.1, 0.95, 1.1, 0.2], [1.25, 0.9, 3.3, 0.5, 1, 1, 1, 0.16], [1.15, -0.85, 3.4, -0.3, 1, 1, 1, 0.16],\n    [1.0, 0.25, 4.6, -0.2, 1, 1, 1, 0.14], [0.85, -0.35, 3.15, 1.0, 1, 0.95, 1, 0.14], [0.72, 0.6, 3.0, -0.95, 1, 0.95, 1, 0.12], [0.62, -0.15, 5.2, 0.25, 1, 1, 1, 0.1]];\n  for (const [r, x, y, z, sx, sy, sz, j] of oakB) g.ico(r, oak5[Math.floor((y * 3 + z) % 4)], x, y, z, sx, sy, sz, j, 1);\n  const oh = g.build();\n  g = new GB(512); g.cyl(0.26, 0.4, 2.4, 7, P.trunk, 0, 1.2, 0, 0.12, 0, 0, 0.04);\n  g.ico(1.6, oak5[0], 0, 3.8, 0, 1.1, 1, 1.1, 0.12, 1);\n  out[0] = { high: markShared(bakeShade(oh, 0, 5.7, 0.66, 1.18)), low: markShared(bakeShade(g.build(), 0, 5.7, 0.66, 1.18)) };\n  // сосна: ровный ствол, 9 узких рожков с длинными шпинделями (высокий узор)\n  const pn = [0x2a7044, 0x348650, 0x24663c, 0x3c9a58];\n  g = new GB(513);\n  g.cyl(0.17, 0.28, 2.1, 7, P.trunk, 0, 1.05, 0);\n  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + 0.2, y = 1.2 + Math.floor(i / 3) * 1.55;\n    g.cone(0.55 + (i % 2) * 0.08, 1.3, 9, pn[i % 4], Math.cos(a) * 0.82, y, Math.sin(a) * 0.82, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5, 0.09); }\n  g.cone(0.24, 0.8, 6, pn[3], 0, 6.5, 0, 0, 0.3, 0, 0.1);\n  const ph = g.build();\n  g = new GB(514); g.cyl(0.2, 0.26, 1.9, 6, P.trunk, 0, 0.95, 0);\n  g.cone(1.6, 5.6, 7, pn[0], 0, 4.0, 0, 0, 0.2, 0, 0.08);\n  out[1] = { high: markShared(bakeShade(ph, 0.35, 7.0, 0.55, 1.18)), low: markShared(bakeShade(g.build(), 0.35, 7.0, 0.55, 1.18)) };\n  // берёза: бледный ствол с румянцем-почвой, ромбовидная крона\n  const br = [0x9ecf4a, 0xb6da58, 0x86bd42];\n  g = new GB(515);\n  g.cyl(0.12, 0.19, 4.0, 8, P.birchTrunk, 0, 2.0, 0, 0.05, 0, 0, 0.03);\n  for (let i = 0; i < 7; i++) g.box(0.09, 0.05, 0.18, 0x3a3832, 0.12 * (i % 2 ? 1 : -1), 0.4 + i * 0.5, 0.04 * (i % 3 - 1), 0, i * 1.4, 0);\n  const brB = [[1.1, 0.15, 4.5, 0, 1, 0.8, 1, 0.16], [0.85, 0.6, 3.7, 0.2, 1, 0.9, 1, 0.14], [0.78, -0.5, 3.8, -0.1, 1, 0.9, 1, 0.14], [0.7, 0.0, 5.3, 0.1, 1, 0.85, 1, 0.12], [0.66, 0.35, 4.7, -0.4, 1, 0.85, 1, 0.12], [0.6, -0.25, 4.8, 0.45, 1, 0.85, 1, 0.1]];\n  for (const [r, x, y, z, sx, sy, sz, j] of brB) g.oct(r, br[Math.floor((z * 2 + x) % 3)], x, y, z, 0.5, sx, sz, j);\n  const bh = g.build();\n  g = new GB(516); g.cyl(0.13, 0.17, 3.7, 6, P.birchTrunk, 0, 1.85, 0, 0.06, 0, 0, 0.03);\n  g.ico(1.15, br[0], 0, 4.4, 0, 0.95, 0.9, 0.95, 0.1, 1);\n  out[2] = { high: markShared(bakeShade(bh, 0.4, 5.9, 0.7, 1.14)), low: markShared(bakeShade(g.build(), 0.4, 5.9, 0.7, 1.14)) };\n  // исполин: трёхъярусный вееро-каркас, каждый ярус — по 6 ветвей со шпинделями\n  const ac = [0x378a3c, 0x449c44, 0x2f7436, 0x56a54e];\n  g = new GB(517);\n  g.cyl(0.6, 1.0, 5.0, 9, P.ancientTrunk, 0, 2.5, 0, 0.08, 0.1, 0, 0.12);\n  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.2;\n    g.cone(0.45, 2.1, 6, shade(P.ancientTrunk, 0.9), Math.cos(a) * 1.0, 0.5, Math.sin(a) * 1.0, Math.sin(a) * 1.2, 0, -Math.cos(a) * 1.2, 0.12); }\n  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, y = 4.4 + (i % 2) * 0.4;\n    g.cone(0.62, 2.6, 7, ac[i % 4], Math.cos(a) * 2.1, y, Math.sin(a) * 2.1, Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7, 0.14); }\n  g.ico(2.6, ac[0], 0, 7.4, 0, 1.25, 0.75, 1.25, 0.22, 1);\n  const ahn = g.build();\n  g = new GB(518); g.cyl(0.6, 0.9, 4.7, 7, P.ancientTrunk, 0, 2.35, 0);\n  g.ico(3.0, ac[0], 0, 7.0, 0, 1.25, 0.75, 1.25, 0.2, 1);\n  out[3] = { high: markShared(bakeShade(ahn, 0, 10.0, 0.55, 1.16)), low: markShared(bakeShade(g.build(), 0, 10.0, 0.55, 1.16)) };\n  return out;\n}\n\nfunction rockGeometriesBase() {",
  ]],
},
// 4) models.js — гейт скал
{
  file: 'public/js/models.js',
  desc: 'v5: скалы с нуля — природные сплетения, вкрапления руды',
  pairs: [[
    "export function rockGeometries() { return (SKIN3 || SKIN4) ? rockGeometriesV3() : rockGeometriesBase(); }",
    "export function rockGeometries() { return SKIN5 ? rockGeometriesV5() : (SKIN3 || SKIN4) ? rockGeometriesV3() : rockGeometriesBase(); }",
  ]],
},
// 5) models.js — rockGeometriesV5 (вставка перед export function rockGeometries)
{
  file: 'public/js/models.js',
  desc: 'v5: rockGeometriesV5 — валуны-кристаллы, рудные корни, вулканические стены',
  pairs: [[
    "export function rockGeometries() { return SKIN5 ? rockGeometriesV5() : (SKIN3 || SKIN4) ? rockGeometriesV3() : rockGeometriesBase(); }",
    "// ---- «Версия 5 — шедевр»: скалы с нуля. Индексация прежняя (4 валун, 5 железо, 6 золото,\n// 7 куст, 8 саженец, 9/10/11/12 рудные узлы). out.berries сохраняется — сбор ягод не ломается.\nfunction rockGeometriesV5() {\n  const base = rockGeometriesBase(), P = PALETTE;\n  const u = (col, r, x, y, z, sx, sy, sz, j) => { const g = new GB(1); g.dodec(r, col, x, y, z, sx, sy, sz, j); return g.build(); };\n  // 4 валун: кристалл-ядро + сплетение глыб с поддержками\n  let g = new GB(601);\n  g.oct(1.05, P.rock[0], 0, 0.75, 0, 0.9, 0.7, 0.9, 0.12, 1);\n  g.dodec(0.78, P.rock[1], 0.95, 0.5, 0.6, 1.1, 0.75, 1, 0.16, 0.5);\n  g.dodec(0.66, P.rock[2], -0.85, 0.4, -0.5, 1.05, 0.8, 1, 0.14, 0.7);\n  g.dodec(0.5, shade(P.rock[0], 0.9), -0.3, 0.25, 1.0, 1, 0.75, 1, 0.1, 0.9);\n  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.3; g.dodec(0.22 + (i % 2) * 0.06, shade(P.rock[1], 0.95), Math.cos(a) * 1.6, 0.08, Math.sin(a) * 1.6, 1, 0.7, 1, 0.05, i); }\n  base[4] = { high: markShared(bakeMoss(g.build(), 0x70a040, 0.55)), low: base[4].low };\n  // 5 железо: обсидиан-ядро + ржавые жилки\n  g = new GB(602);\n  g.oct(1.1, P.rockDark, 0, 0.65, 0, 0.85, 0.75, 0.85, 0.14, 1);\n  g.dodec(0.8, P.rock[1], -0.8, 0.4, 0.45, 1.1, 0.75, 1, 0.12, 0.4);\n  g.dodec(0.6, P.rockDark, 0.75, 0.3, -0.6, 1, 0.75, 1, 0.1, 0.6);\n  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; g.box(0.3, 0.22, 0.26, i % 2 ? P.ironVein : 0xe29a60, Math.cos(a) * 1.0, 0.5 + (i % 3) * 0.3, Math.sin(a) * 0.9, a, i * 0.6, 0.5); }\n  base[5] = { high: markShared(g.build()), low: base[5].low };\n  // 6 золото: тело с «золотой жилой» и зёрнами\n  g = new GB(603);\n  g.dodec(1.2, P.rock[0], 0, 0.7, 0, 1.15, 0.8, 1.05, 0.15, 1);\n  g.oct(0.62, P.rock[2], 0.9, 0.45, -0.5, 1.1, 0.75, 1, 0.12, 0.5);\n  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; g.cyl(0.08, 0.1, 0.4 + (i % 2) * 0.15, 6, P.goldVein, Math.cos(a) * 0.9, 0.35 + (i % 3) * 0.35, Math.sin(a) * 0.85, Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7, 0.05); }\n  base[6] = { high: markShared(bakeMoss(g.build(), 0x6f9a38, 0.25)), low: base[6].low };\n  // 7 куст: переползанная куча с плавными шариками\n  g = new GB(604);\n  g.dodec(0.95, shade(P.oak[0], 0.95), 0, 0.5, 0, 1.1, 0.7, 1.1, 0.1, 0.4);\n  g.oct(0.7, P.oak[1], 0.65, 0.42, 0.35, 1, 0.8, 1, 0.08, 0.7);\n  g.oct(0.62, shade(P.oak[0], 0.88), -0.6, 0.4, -0.3, 1, 0.8, 1, 0.08, 0.9);\n  g.oct(0.45, P.oak[1], 0.1, 0.35, -0.8, 1, 0.75, 1, 0.06, 1.1);\n  const bushH = g.build();\n  g = new GB(605); g.dodec(1.0, shade(P.oak[0], 0.95), 0, 0.5, 0, 1.1, 0.7, 1.1, 0, 0);\n  base[7] = { high: markShared(bakeShade(bushH, 0, 1.25, 0.72, 1.14)), low: markShared(bakeShade(g.build(), 0, 1.25, 0.72, 1.14)) };\n  // 8 саженец: бледный колодец с порослью\n  g = new GB(606);\n  g.cyl(0.06, 0.09, 0.8, 6, P.trunk, 0, 0.4, 0);\n  g.oct(0.26, P.oak[1], 0.12, 0.78, 0, 0.4, 1.3, 0.4, 0);\n  g.oct(0.22, P.oak[0], -0.14, 0.9, 0.06, 0.4, 1.3, 0.4, 0);\n  g.cyl(0.4, 0.45, 0.1, 7, PALETTE.dirt, 0, 0.03, 0);\n  base[8] = { high: markShared(g.build()) };\n  // 9 изумруд: жёлоб руды со сверкающими призмами\n  g = new GB(607);\n  g.dodec(1.3, shade(P.rock[0], 0.9), 0, 0.6, 0, 1.2, 0.85, 1.1, 0.14, 1);\n  crystal(g, P.emeraldVein, 0x9fffd2, 0, 1.5, 0, 1.35, 0.26, 0.1, -0.1);\n  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.15; g.cyl(0.13, 0.17, 0.5 + (i % 3) * 0.12, 6, i % 2 ? P.emeraldVein : 0x24b868, Math.cos(a) * 0.85, 0.9 + (i % 3) * 0.14, Math.sin(a) * 0.75, Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8, 0.04); }\n  base[9] = { high: markShared(bakeMoss(g.build(), 0x6f9a38, 0.15)), low: base[9].low };\n  // 10 алмаз: геодезия с гранеными шипами\n  g = new GB(608);\n  g.oct(1.0, P.rock[0], 0, 0.8, 0, 0.95, 0.8, 0.95, 0.12, 1);\n  crystal(g, P.diamondVein, 0xf4fdff, 0.05, 1.7, 0, 1.55, 0.3, -0.08, 0.12);\n  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, t = 0.5 + (i % 2) * 0.22; g.cone(0.16 + (i % 3) * 0.04, 0.6 + (i % 3) * 0.22, 6, i % 2 ? P.diamondVein : 0xbff4fb, Math.cos(a) * 0.75, 1.0 + t * 0.5, Math.sin(a) * 0.65, Math.sin(a) * t, 0, -Math.cos(a) * t, 0.04); }\n  base[10] = { high: markShared(bakeMoss(g.build(), 0x6f9a38, 0.12)), low: base[10].low };\n  // 11 обсидиан: вулканическая стена с подсвечивающими шипами\n  g = new GB(609);\n  g.box(2.4, 2.2, 1.6, 0x241b2e, 0, 1.1, 0);\n  g.box(2.2, 0.5, 1.4, 0x352845, 0, 0.4, 0.05, 0, 0.2, 0);\n  crystal(g, P.obsidianVein, 0xc9a4ff, 0, 1.7, 0, 1.5, 0.26, 0.08, -0.06);\n  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.cone(0.2, 0.85, 6, i % 2 ? P.obsidianVein : 0x3b1f5e, Math.cos(a) * 0.8, 1.0 + (i % 3) * 0.15, Math.sin(a) * 0.7, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5, 0.05); }\n  base[11] = { high: markShared(g.build()), low: base[11].low };\n  // 12 рудный узел: плит-стела с рубиновым ядром и гранеными кристаллами\n  g = new GB(610);\n  g.box(2.5, 3.0, 1.7, shade(P.rock[0], 0.9), 0, 1.5, 0);\n  g.box(2.3, 0.4, 1.5, shade(P.rock[1], 0.94), 0, 0.35, 0.05, 0, 0.15, 0);\n  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + 0.2; g.cone(0.18 + (i % 2) * 0.05, 0.8 + (i % 3) * 0.22, 6, i % 2 ? P.goldVein : P.ironVein, Math.cos(a) * 0.9, 1.2 + (i % 3) * 0.2, Math.sin(a) * 0.8, Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6, 0.05); }\n  g.oct(0.34, 0xff3b5c, 0, 2.5, 0, 0.3, 1.4, 0.3, 0.08);\n  base[12] = { high: markShared(g.build()), low: base[12].low };\n  return base;\n}\n\nexport function rockGeometries() { return SKIN5 ? rockGeometriesV5() : (SKIN3 || SKIN4) ? rockGeometriesV3() : rockGeometriesBase(); }",
  ]],
},
// 6) models.js — портал/шахта V5
{
  file: 'public/js/models.js',
  desc: 'v5: арочный портал с каменным обрамлением и светящейся врат-лентой',
  pairs: [[
    "  } else {\n    // «Версия 3»: арочный оголовок с двускатной крышей, вывеской руды и фонарями",
    "  } else if (SKIN5) {\n    // «Версия 5»: монументальная арка — обрамление из тёмного камня, перекладина, руда-подсветка\n    g.cyl(0.3, 0.42, H + 2.2, 8, 0x4a3a33, -HW - 0.18, (H + 2.2) / 2, 0.1, 0, 0, 0.04);\n    g.cyl(0.3, 0.42, H + 2.2, 8, 0x4a3a33, HW + 0.18, (H + 2.2) / 2, 0.1, 0, 0, 0.04);\n    g.box(HW * 2 + 2.4, 0.42, 0.5, 0x4a3a33, 0, H + 2.0, 0.1);\n    g.box(HW * 2 + 2.5, 0.16, 2.1, 0x3a2d26, 0, H + 2.3, 0.45);\n    g.box(HW * 2 + 2.5, 0.16, 2.1, 0x5c463b, 0, H + 2.58, 0.35, 0.62, 0, 0);\n    g.box(2.3, 0.6, 0.16, oreCol, 0, H + 1.7, -0.35);\n    g.oct(0.26, oreCol2, 0, H + 1.7, -0.5, 0, 0, 0, 1, 1, 0.4);\n    g.oct(0.16, oreCol, 0.28, H + 1.84, -0.46, 0, 0.5, 0, 1, 1, 0.3);\n    g.box(0.16, H, 0.05, 0x5a4636, -HW - 0.16, H / 2 + 0.2, 0.16);\n    g.box(0.16, H, 0.05, 0x5a4636, HW + 0.16, H / 2 + 0.2, 0.16);\n  } else if (SKIN3 || SKIN4) {\n    // «Версия 3/4»: арочный оголовок с двускатной крышей, вывеской руды и фонарями",
  ]],
},
// 7) models.js — террикон/друза V5
{
  file: 'public/js/models.js',
  desc: 'v5: террикон-друза с гранеными рудоносными кристаллами',
  pairs: [[
    "  if (SKIN3 || SKIN4) {\n    // «Версия 3/4»: террикончики отвалов и друза руды, подсвечивающая вход",
    "  if (SKIN5) {\n    // «Версия 5»: террикон-друза — уступы руды и граненые кристаллы входа\n    g.dodec(1.55, shade(P.rock[1], 0.88), -(HW + 3.7), 0.45, 1.9 + r(), 1.3, 0.75, 1.1, 0.12, r() * 3);\n    g.dodec(1.15, shade(P.rock[0], 0.9), HW + 3.9, 0.36, 2.3 + r(), 1.15, 0.7, 1.05, 0.1, r() * 3);\n    g.dodec(0.85, shade(P.rock[2], 0.94), -(HW + 2.8), 0.28, -2.1, 1.15, 0.65, 1, 0.08, r() * 3);\n    for (let i = 0; i < 6; i++) {\n      const a = i / 6 * Math.PI * 2 + r();\n      crystal(g, oreCol, oreCol2, Math.cos(a) * (HW + 1.0), 0.55 + (i % 3) * 0.28, 1.4 + Math.sin(a) * 0.5, 0.55 + (i % 2) * 0.3, 0.14 + (i % 2) * 0.04, Math.sin(a) * 0.45, -Math.cos(a) * 0.45);\n    }\n  } else if (SKIN3 || SKIN4) {\n    // «Версия 3/4»: террикончики отвалов и друза руды, подсвечивающая вход",
  ]],
},
// 8) models.js — Сердце V5
{
  file: 'public/js/models.js',
  desc: 'v5: Сердце — сияющий шестигранный кристалл с кольцом ореола',
  pairs: [[
    "  if (SKIN3 || SKIN4) {\n    // «Версия 3/4»: гранёный кристалл — восьмиугольный пояс, второе кольцо выше, остриё выше",
    "  if (SKIN5) {\n    // «Версия 5»: сияющий шестигранный кристалл — пояс, ореол, остриё и подножный диск\n    const pts = [];\n    const top = new THREE.Vector3(0, 3.0, 0), bot = new THREE.Vector3(0, -1.8, 0);\n    const ring = [], ring2 = [];\n    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15)); ring2.push(new THREE.Vector3(Math.cos(a + 0.5) * 0.78, 1.4, Math.sin(a + 0.5) * 0.78)); }\n    const tri = (a, b, c) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);\n    for (let i = 0; i < 6; i++) {\n      const a = ring[i], b = ring[(i + 1) % 6], c = ring2[i], d = ring2[(i + 1) % 6];\n      tri(a, c, b); tri(b, c, d);\n      tri(c, top, d);\n      tri(bot, a, b);\n    }\n    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; const o = new THREE.Vector3(Math.cos(a) * 2.15, 0.9, Math.sin(a) * 2.15), o2 = new THREE.Vector3(Math.cos(a) * 2.15, -0.35, Math.sin(a) * 2.15);\n      tri(o, o2, new THREE.Vector3(Math.cos(a + 0.5) * 0.95, 1.5, Math.sin(a + 0.5) * 0.95));\n      tri(o, new THREE.Vector3(Math.cos(a) * 0.6, -0.1, Math.sin(a) * 0.6), o2);\n    }\n    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, s = new THREE.Vector3(Math.cos(a) * 1.5, -1.75, Math.sin(a) * 1.5);\n      tri(s, new THREE.Vector3(Math.cos(a + 0.52) * 0.55, -1.75, Math.sin(a + 0.52) * 0.55), new THREE.Vector3(Math.cos(a + 1.04) * 1.5, -1.75, Math.sin(a + 1.04) * 1.5)); }\n    const g5 = new THREE.BufferGeometry();\n    g5.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));\n    g5.computeVertexNormals();\n    return g5;\n  } else if (SKIN3 || SKIN4) {\n    // «Версия 3/4»: гранёный кристалл — восьмиугольный пояс, второе кольцо выше, остриё выше",
  ]],
},
// 9) models.js — одежда юнитов V5
{
  file: 'public/js/models.js',
  desc: 'v5: одежда юнитов — веерная тётьма, наплечник, кожаная перевязь, плащ',
  pairs: [[
    "    low.box(0.16, 0.62, 0.17, shirt, -0.33, 1.15, 0);\n    low.box(0.16, 0.62, 0.17, shirt, 0.33, 1.15, 0);\n    if (SKIN4) {\n      // «Версия 4»: слоёная одежда поверх базовой фигуры (анимация не задета — те же группы)\n      body.box(0.54, 0.16, 0.34, dark, 0, 1.03, 0);                       // кайма туники\n      body.box(0.07, 0.62, 0.03, 0x4a3220, 0.1, 1.2, 0.17, 0.3, 0, 0.12);  // перевязь через грудь\n      body.box(0.08, 0.1, 0.05, 0xd9a520, 0.18, 1.02, 0.16);              // пряжка на перевязи\n      body.box(0.16, 0.09, 0.32, dark, -0.25, 1.5, 0);                    // наплечники\n      body.box(0.16, 0.09, 0.32, dark, 0.25, 1.5, 0);\n      body.box(0.13, 0.15, 0.07, 0x6b4a2a, -0.2, 0.95, 0.18);             // сумка на поясе\n      body.box(0.36, 0.08, 0.05, HAIR[hairIdx], 0, 1.88, 0.15);           // чёлка\n      body.box(0.46, 0.3, 0.06, shade(shirt, 0.55), 0, 1.28, -0.19);      // складка плаща сзади\n      arm.box(0.17, 0.07, 0.18, dark, 0, -0.35, 0);                       // манжеты\n      leg.box(0.22, 0.14, 0.24, shade(BOOTS, 1.25), 0, -0.52, 0.01);      // верх сапога\n      leg.box(0.23, 0.06, 0.31, 0x2e2620, 0, -0.81, 0.03);                // подошва\n    }\n    return { body: body.build(), leg: leg.build(), arm: arm.build(), low: low.build() };",
    "    low.box(0.16, 0.62, 0.17, shirt, -0.33, 1.15, 0);\n    low.box(0.16, 0.62, 0.17, shirt, 0.33, 1.15, 0);\n    if (SKIN5) {\n      // «Версия 5»: новаторская одежда — веерообразные рукава, чёткие наплечники,\n      // кожаная перевязь, кайма, сумка, чёлка, капюшон-плащ\n      body.box(0.55, 0.14, 0.35, dark, 0, 1.02, 0);                      // кайма ворота\n      body.box(0.08, 0.55, 0.025, 0x5a3d24, 0.1, 1.18, 0.18, 0.3, 0, 0.1); // перевязь\n      body.box(0.07, 0.09, 0.05, 0xe8b83a, 0.18, 1.15, 0.17);            // пряжка\n      body.box(0.18, 0.1, 0.34, dark, -0.26, 1.52, 0, 0, 0, 0.3);        // наплечник\n      body.box(0.18, 0.1, 0.34, dark, 0.26, 1.52, 0, 0, 0, -0.3);\n      body.box(0.14, 0.17, 0.08, 0x6b4a2a, -0.21, 0.95, 0.2);            // сумка\n      body.box(0.38, 0.07, 0.05, HAIR[hairIdx], 0, 1.9, 0.14);           // чёлка\n      body.box(0.48, 0.32, 0.07, shade(shirt, 0.5), 0, 1.3, -0.2);       // плащ-капелюш\n      arm.box(0.19, 0.08, 0.19, dark, 0, -0.32, 0);                      // манжеты\n      leg.box(0.23, 0.15, 0.25, shade(BOOTS, 1.22), 0, -0.5, 0.01);      // верх сапога\n      leg.box(0.24, 0.06, 0.32, 0x2c241d, 0, -0.79, 0.03);               // подошва\n    }\n    return { body: body.build(), leg: leg.build(), arm: arm.build(), low: low.build() };",
  ]],
},
// 10) scene.js — SKIN5-палитра
{
  file: 'public/js/scene.js',
  desc: 'v5: палитра — жирная насыщенная природа, горные зелени и снег',
  pairs: [[
    "if (SKIN4) Object.assign(PALETTE, {",
    "// ---- «Версия 5 — шедевр»: жирная насыщенная палитра — жизненные зелени, горный снег ----\nexport const SKIN5 = (() => { try { return localStorage.getItem('uiSkin') === 'v5'; } catch (e) { return false; } })();\nif (SKIN5) Object.assign(PALETTE, {\n  skyTop: 0x2c5fae, skyHorizon: 0xf0c8a0, fog: 0xd8cfc8,\n  hemiSky: 0xd2e6f8, hemiGround: 0x4d6b38,\n  grass: [0x6caa3c, 0x5e9f33, 0x7ac048, 0x5fa32c],\n  grassDark: [0x3e6e28, 0x4a7c2e, 0x35631f],\n  sand: 0xdfc898, dirt: 0x8a6a42, rock: [0x8e9086, 0x7b7b72, 0x9a988c],\n  water: 0x2a8fa8, waterDeep: 0x08486e,\n});\nif (SKIN4) Object.assign(PALETTE, {",
  ]],
},
// 11) scene.js — экспозиция/свет
{
  file: 'public/js/scene.js',
  desc: 'v5: экспозиция и освещение — яркое солнце, глубокое заполнение',
  pairs: [[
    "renderer.toneMappingExposure = SKIN4 ? 1.03 : SKIN3 ? 1.1 : SKIN2 ? 1.06 : 1.0;   // v4 — контраст; v3 — ярче",
    "renderer.toneMappingExposure = SKIN5 ? 1.08 : SKIN4 ? 1.03 : SKIN3 ? 1.1 : SKIN2 ? 1.06 : 1.0;   // v5 — богатство; v4 — контраст; v3 — ярче",
  ]],
},
// 12) scene.js — вода + солнце + bloom
{
  file: 'public/js/scene.js',
  desc: 'v5: вода — кирпичные волны с шипением, тёплое солнце, bloom',
  pairs: [
    ["sunC: { value: new THREE.Color(SKIN4 ? 0xffdfae : SKIN3 ? 0xffe2b4 : 0xffd9a0) },",
     "sunC: { value: new THREE.Color(SKIN5 ? 0xffd9b0 : SKIN4 ? 0xffdfae : SKIN3 ? 0xffe2b4 : 0xffd9a0) },"],
    ["const hemi = this.hemi = new THREE.HemisphereLight(SKIN4 ? 0xc9dcf5 : SKIN3 ? 0xd2e2ff : SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN4 ? 0x5e7a44 : SKIN3 ? 0x6a8f45 : SKIN2 ? 0x7a9a52 : 0x86784f, SKIN4 ? 1.05 : SKIN3 ? 1.18 : SKIN2 ? 1.12 : 1.0);",
     "const hemi = this.hemi = new THREE.HemisphereLight(SKIN5 ? 0xd6e8fa : SKIN4 ? 0xc9dcf5 : SKIN3 ? 0xd2e2ff : SKIN2 ? 0xd8e6ff : 0xc8e2ff, SKIN5 ? 0x47602c : SKIN4 ? 0x5e7a44 : SKIN3 ? 0x6a8f45 : SKIN2 ? 0x7a9a52 : 0x86784f, SKIN5 ? 1.12 : SKIN4 ? 1.05 : SKIN3 ? 1.18 : SKIN2 ? 1.12 : 1.0);"],
    ["const amb = new THREE.AmbientLight(SKIN4 ? 0xc9d4ea : SKIN3 ? 0xcfe0ff : SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN4 ? 0.14 : SKIN3 ? 0.18 : SKIN2 ? 0.16 : 0.12);",
     "const amb = new THREE.AmbientLight(SKIN5 ? 0xd0daf0 : SKIN4 ? 0xc9d4ea : SKIN3 ? 0xcfe0ff : SKIN2 ? 0xcfd8ff : 0xbfd4ff, SKIN5 ? 0.16 : SKIN4 ? 0.14 : SKIN3 ? 0.18 : SKIN2 ? 0.16 : 0.12);"],
    ["const sun = this.sun = new THREE.DirectionalLight(SKIN4 ? 0xfff1dd : SKIN3 ? 0xfff6e2 : SKIN2 ? 0xfff3da : 0xffe2b4, SKIN4 ? 3.0 : SKIN3 ? 3.2 : SKIN2 ? 3.1 : 2.95);",
     "const sun = this.sun = new THREE.DirectionalLight(SKIN5 ? 0xfff0d0 : SKIN4 ? 0xfff1dd : SKIN3 ? 0xfff6e2 : SKIN2 ? 0xfff3da : 0xffe2b4, SKIN5 ? 3.15 : SKIN4 ? 3.0 : SKIN3 ? 3.2 : SKIN2 ? 3.1 : 2.95);"],
    ["cShallow: { value: new THREE.Color(SKIN4 ? 0x39b8b0 : SKIN3 ? 0x53e8d6 : SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN4 ? 0x0c4f7e : SKIN3 ? 0x0a5488 : SKIN2 ? 0x0d5a94 : 0x13608f) },",
     "cShallow: { value: new THREE.Color(SKIN5 ? 0x2aa6b8 : SKIN4 ? 0x39b8b0 : SKIN3 ? 0x53e8d6 : SKIN2 ? 0x49e0d2 : 0x4fd6d2) }, cDeep: { value: new THREE.Color(SKIN5 ? 0x06405f : SKIN4 ? 0x0c4f7e : SKIN3 ? 0x0a5488 : SKIN2 ? 0x0d5a94 : 0x13608f) },"],
    ["cSky: { value: new THREE.Color(SKIN4 ? 0xd8e6e0 : SKIN3 ? 0xdaf2f0 : SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN4 ? 0xfff2d8 : SKIN3 ? 0xfff8e8 : SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN4 ? 0xf6fbfa : SKIN3 ? 0xfaffff : SKIN2 ? 0xf8feff : 0xf4fbff) },",
     "cSky: { value: new THREE.Color(SKIN5 ? 0xcfeeea : SKIN4 ? 0xd8e6e0 : SKIN3 ? 0xdaf2f0 : SKIN2 ? 0xd2ecf2 : 0xbfe0f2) }, cSun: { value: new THREE.Color(SKIN5 ? 0xfff0d4 : SKIN4 ? 0xfff2d8 : SKIN3 ? 0xfff8e8 : SKIN2 ? 0xfff4dc : 0xfff1d6) }, cFoam: { value: new THREE.Color(SKIN5 ? 0xf2f8fa : SKIN4 ? 0xf6fbfa : SKIN3 ? 0xfaffff : SKIN2 ? 0xf8feff : 0xf4fbff) },"],
    ["wp.y += sin(wp.x * 0.05 + uTime * 0.9) * ((SKIN3 || SKIN4) ? 0.19 : 0.16) + cos(wp.z * 0.06 + uTime * 0.7) * ((SKIN3 || SKIN4) ? 0.16 : 0.14);",
     "wp.y += sin(wp.x * 0.05 + uTime * 0.9) * ((SKIN5 || SKIN3 || SKIN4) ? 0.21 : 0.16) + cos(wp.z * 0.06 + uTime * 0.7) * ((SKIN5 || SKIN3 || SKIN4) ? 0.18 : 0.14);"],
    ["vec3 n = normalize(vec3(-g.x * ((SKIN3 || SKIN4) ? 0.095 : 0.07), 1.0, -g.y * ((SKIN3 || SKIN4) ? 0.095 : 0.07)));",
     "vec3 n = normalize(vec3(-g.x * ((SKIN5 || SKIN3 || SKIN4) ? 0.115 : 0.07), 1.0, -g.y * ((SKIN5 || SKIN3 || SKIN4) ? 0.115 : 0.07)));"],
    ["if (this.bloom) { this.bloom.strength = A.bloom + (N.bloom - A.bloom) * n; if (SKIN4) this.bloom.strength *= 1.15; else if (SKIN3) this.bloom.strength *= 1.28; }",
     "if (this.bloom) { this.bloom.strength = A.bloom + (N.bloom - A.bloom) * n; if (SKIN5) this.bloom.strength *= 1.35; else if (SKIN4) this.bloom.strength *= 1.15; else if (SKIN3) this.bloom.strength *= 1.28; }"],
  ],
},
// 12b) thumbs.js — константа SKIN5
{
  file: 'public/js/thumbs.js',
  desc: 'v5: константа стиля thumbs',
  pairs: [[
    "const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();",
    "const SKIN4 = (() => { try { return localStorage.getItem('uiSkin') === 'v4'; } catch (e) { return false; } })();\n// «Версия 5 — шедевр»: абсолютно новые модели — кэш отдельный\nconst SKIN5 = (() => { try { return localStorage.getItem('uiSkin') === 'v5'; } catch (e) { return false; } })();",
  ]],
},
// 13) thumbs.js — сигнатура кэша
{
  file: 'public/js/thumbs.js',
  desc: 'v5: кэш превью отдельный (сигнатура v3-v5)',
  pairs: [[
    "  return 'v3' + (SKIN2 ? '-v2' : SKIN3 ? '-v3' : SKIN4 ? '-v4' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
    "  return 'v3' + (SKIN2 ? '-v2' : SKIN3 ? '-v3' : SKIN4 ? '-v4' : SKIN5 ? '-v5' : '') + '|' + Object.keys(ITEMS).sort().join(',') + '|' + Object.keys(BUILDINGS).sort().join(',') + '|' + Object.keys(CARRIAGES).sort().join(',') + '|' + JSON.stringify(MAT_COLOR);",
  ]],
},
// 14) icons.js — новые иконки V5
{
  file: 'public/js/icons.js',
  desc: 'v5: новые иконки — идеиённые овалы с тиснением',
  pairs: [[
    "if (SKIN3 || SKIN4) Object.assign(ICONS, {",
    "// «Версия 5 — шедевр»: новые иконки — идеиённые овалы, мягкие контуры, тиснение\nexport const SKIN5 = (() => { try { return localStorage.getItem('uiSkin') === 'v5'; } catch (e) { return false; } })();\nif (SKIN5) Object.assign(ICONS, {\n  squad: S('<path d=\"M4.5 8.2a6.2 4.8 0 1 1 12.4 3.4c-.7 1-1.7 1.7-3 2.2-1.3-.5-2.2-1.4-2.7-2.6h-1.4c-.5 1.2-1.4 2.1-2.7 2.6-1.3-.5-2.3-1.2-3-2.2z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M14.4 4.6c.5 1.2 1.2 2 2.2 2.4-.2 1.6-1.1 3-2.6 3.9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" opacity=\".8\"/>'),\n  heart: S('<path d=\"M12 20.5s-7.4-4.4-7.4-9.4c0-2.7 2.1-4.7 4.7-4.7 1.7 0 2.8.9 2.7 2.3 0 1.5-1 2.4-2.7 3.7 1.7-1.3 2.7-2.2 2.7-3.7 0-1.4 1-2.3 2.7-2.3 2.6 0 4.7 2 4.7 4.7 0 5-7.4 9.4-7.4 9.4z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/>'),\n  build: S('<path d=\"M5 20.5V10.6l7-4.4 7 4.4v9.9\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M5 20.5h14M9.2 20.5v-6.2M14.8 20.5v-6.2M12 14.3v6.2\" stroke=\"currentColor\" stroke-width=\"1.2\" opacity=\".7\"/><path d=\"M10.2 6.2v-2.4M13.8 6.2v-2.4\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\"/>'),\n  craft: S('<path d=\"M6.8 7.4c-.8 3-2.3 4.6-5.2 5.2l3.6 3.9c2.9.6 4.5 2.2 5.1 5.2l3.6-2.3c2.9-1.8 4.4-4.4 4.4-7.4 0-3.4-2.1-6.3-5.4-7.4l-3.6 2.7c-.6-3-2.2-4.8-5.2-5.4z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><circle cx=\"15.4\" cy=\"17\" r=\"1.5\" fill=\"currentColor\" opacity=\".75\"/>'),\n  coins: S('<ellipse cx=\"12\" cy=\"6.6\" rx=\"6.4\" ry=\"2.4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"/><path d=\"M5.6 6.6v5.3c0 1.3 2.9 2.4 6.4 2.4s6.4-1.1 6.4-2.4V6.6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"/><path d=\"M5.6 11.9V17c0 1.3 2.9 2.4 6.4 2.4s6.4-1.1 6.4-2.4v-5.1\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" opacity=\".8\"/><circle cx=\"12\" cy=\"11.9\" r=\"1.1\" fill=\"currentColor\" opacity=\".7\"/>'),\n  gear: S('<path d=\"M12 3.2v3.1M12 17.7v3.1M3.2 12h3.1M17.7 12h3.1M6.1 6.1l2.2 2.2M15.7 15.7l2.2 2.2M17.9 6.1l-2.2 2.2M8.3 15.7l-2.2 2.2\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><path d=\"M12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"/>'),\n  chat: S('<path d=\"M4.5 6.4A2.4 2.4 0 0 1 6.9 4h10.2A2.4 2.4 0 0 1 19.5 6.4v6.9a2.4 2.4 0 0 1-2.4 2.4H10.4L6 19.6v-3.3h1.5A2.4 2.4 0 0 1 4.5 13.3z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><circle cx=\"9\" cy=\"10.2\" r=\"0.9\" fill=\"currentColor\"/><circle cx=\"12\" cy=\"10.2\" r=\"0.9\" fill=\"currentColor\"/><circle cx=\"15\" cy=\"10.2\" r=\"0.9\" fill=\"currentColor\"/>'),\n  online: S('<circle cx=\"9\" cy=\"8\" r=\"3\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"/><path d=\"M3.5 19.2c0-3.1 2.4-5.1 5.5-5.1s5.5 2 5.5 5.1\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><circle cx=\"17\" cy=\"9.4\" r=\"2\" fill=\"currentColor\" opacity=\".8\"/><path d=\"M16.4 13.8c2.4.2 4.1 1.6 4.1 4.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" opacity=\".75\"/>'),\n  trade: S('<path d=\"M3.8 12h16.4M12 3.8v16.4M6 7.4l-2.2 5 3.2 1.4 2.2-5M18 7.4l2.2 5-3.2 1.4-2.2-5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/><circle cx=\"5.2\" cy=\"14.6\" r=\"1.6\" fill=\"currentColor\" opacity=\".8\"/><circle cx=\"18.8\" cy=\"14.6\" r=\"1.6\" fill=\"currentColor\" opacity=\".8\"/>'),\n  trophy: S('<path d=\"M7.5 4h9v5.2a4.5 4.5 0 0 1-9 0z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M7.5 5.6H4.6A3.6 3.6 0 0 0 8 9.2M16.5 5.6h2.9a3.6 3.6 0 0 1-3.9 3.6M12 11.6v3.2M8.6 20.2h6.8l-.8-2.7h-5.2z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><path d=\"M12 11.6l-2 2.4 2 2.4 2-2.4z\" fill=\"currentColor\" opacity=\".5\"/>'),\n  units: S('<path d=\"M12 2.8l7.2 2.6v5.3c0 5.1-3.2 8.7-7.2 10.1-4-1.4-7.2-5-7.2-10.1V5.4z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linejoin=\"round\"/><path d=\"M12 6.4l3.8 1.6v3.1c0 3-1.7 5.1-3.8 6.2-2.1-1.1-3.8-3.2-3.8-6.2v-3.1z\" fill=\"currentColor\" opacity=\".3\"/><path d=\"M12 2.8v3.6\" stroke=\"currentColor\" stroke-width=\"1.4\" opacity=\".7\"/>'),\n});\nif (SKIN3 || SKIN4) Object.assign(ICONS, {",
  ]],
},
// 16) hud.js — пункт выбора оформления
{
  file: 'public/js/hud.js',
  desc: 'v5: пункт «Версия 5 — шедевр» в выборе оформления',
  pairs: [[
    "${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль'], ['v3', 'Версия 3 — новые модели и интерфейс'], ['v4', 'Версия 4 — реализм']].map(([v, n]) => `<option value=\"${v}\"${(function () { try { const s = localStorage.getItem('uiSkin'); return (s === 'v2' || s === 'v3' || s === 'v4') ? s : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}",
    "${[['classic', 'Классика (оригинал)'], ['v2', 'Версия 2 — новый стиль'], ['v3', 'Версия 3 — новые модели и интерфейс'], ['v4', 'Версия 4 — реализм'], ['v5', 'Версия 5 — шедевр']].map(([v, n]) => `<option value=\"${v}\"${(function () { try { const s = localStorage.getItem('uiSkin'); return (s === 'v2' || s === 'v3' || s === 'v4' || s === 'v5') ? s : 'classic'; } catch (e) { return 'classic'; } })() === v ? ' selected' : ''}>${n}</option>`).join('')}",
  ]],
},
// 17) hud.js — тоггл CSS
{
  file: 'public/js/hud.js',
  desc: 'v5: тоггл cssV4/cssV5',
  pairs: [[
    "        const l4 = document.getElementById('cssV4'); if (l4) l4.disabled = el.value !== 'v4';",
    "        const l4 = document.getElementById('cssV4'); if (l4) l4.disabled = el.value !== 'v4';\n        const l5 = document.getElementById('cssV5'); if (l5) l5.disabled = el.value !== 'v5';",
  ]],
},
// 18) hud.js — toast
{
  file: 'public/js/hud.js',
  desc: 'v5: toast-имя',
  pairs: [[
    "this.toast(el.value === 'classic' ? 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)' : 'Оформление «' + (el.value === 'v4' ? 'Версия 4' : el.value === 'v3' ? 'Версия 3' : 'Версия 2') + '»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)', 'info');",
    "this.toast(el.value === 'classic' ? 'Классическое оформление: интерфейс обновился; мир станет прежним после перезагрузки страницы (F5)' : 'Оформление «' + (el.value === 'v5' ? 'Версия 5' : el.value === 'v4' ? 'Версия 4' : el.value === 'v3' ? 'Версия 3' : 'Версия 2') + '»: интерфейс обновился; мир станет новым после перезагрузки страницы (F5)', 'info');",
  ]],
},
// 19) index.html — link cssV5
{
  file: 'public/index.html',
  desc: 'v5: стиль интерфейса (cssV5) + загрузчик',
  pairs: [[
    "<link rel=\"stylesheet\" href=\"/css/v4.css\" id=\"cssV4\" disabled>\n<script>try { var sk = localStorage.getItem('uiSkin'); if (sk === 'v2') document.getElementById('cssV2').disabled = false; if (sk === 'v3' || sk === 'v4') { document.getElementById('cssV3').disabled = false; if (sk === 'v4') document.getElementById('cssV4').disabled = false; } } catch (e) { /* нет localStorage */ }</script>",
    "<link rel=\"stylesheet\" href=\"/css/v4.css\" id=\"cssV4\" disabled>\n<link rel=\"stylesheet\" href=\"/css/v5.css\" id=\"cssV5\" disabled>\n<script>try { var sk = localStorage.getItem('uiSkin'); if (sk === 'v2') document.getElementById('cssV2').disabled = false; if (sk === 'v3' || sk === 'v4' || sk === 'v5') { document.getElementById('cssV3').disabled = false; if (sk === 'v4') document.getElementById('cssV4').disabled = false; if (sk === 'v5') document.getElementById('cssV5').disabled = false; } } catch (e) { /* нет localStorage */ }</script>",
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
