// =====================================================================
//  Управление банами (по аккаунту и по IP, навсегда и на время)
//  и консольными командами администратора
// =====================================================================

const UNIT_MS = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000 };

export function parseDuration(str) {
  if (str === undefined || str === null || str === '') return { permanent: true, ms: null };
  const s = String(str).trim().toLowerCase();
  if (!s || s === 'perm' || s === 'forever') return { permanent: true, ms: null };
  const m = /^(\d+)\s*([smhdw])$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (!(n > 0) || !Number.isFinite(n)) return null;
  return { permanent: false, ms: n * UNIT_MS[m[2]] };
}

export function formatRemaining(ms) {
  const sec = Math.max(1, Math.ceil(ms / 1000));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}д ${h}ч`;
  if (h > 0) return `${h}ч ${m}м`;
  if (m > 0) return `${m}м ${s}с`;
  return `${s}с`;
}

export function normalizeIp(ip) {
  let s = String(ip || '').trim();
  if (s.startsWith('::ffff:')) s = s.slice(7);
  if (s === '::1') s = '127.0.0.1';
  return s;
}

export function isIpLiteral(s) {
  const v = normalizeIp(s);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return true;
  if (v.includes(':') && /^[0-9a-fA-F:]+$/.test(v)) return true;
  return false;
}

export class BanManager {
  constructor(store) {
    this.store = store;
    this.accounts = Object.create(null);
    this.ips = Object.create(null);
    this.lastIpByKey = Object.create(null);
  }

  async load() {
    const data = this.store && this.store.getBans ? await this.store.getBans() : null;
    if (data && typeof data === 'object') {
      if (data.accounts) this.accounts = Object.assign(Object.create(null), data.accounts);
      if (data.ips) this.ips = Object.assign(Object.create(null), data.ips);
      if (data.lastIpByKey) this.lastIpByKey = Object.assign(Object.create(null), data.lastIpByKey);
    }
    this.prune();
  }

  async save() {
    if (!this.store || !this.store.saveBans) return;
    await this.store.saveBans({ accounts: this.accounts, ips: this.ips, lastIpByKey: this.lastIpByKey });
  }

  recordIp(key, ip) {
    if (!key || !ip) return;
    const k = String(key).trim().toLowerCase();
    const nip = normalizeIp(ip);
    if (!k || !nip || nip === 'unknown') return;
    if (this.lastIpByKey[k] !== nip) {
      this.lastIpByKey[k] = nip;
      this.save().catch(() => {});
    }
  }

  prune(now = Date.now()) {
    let changed = false;
    for (const k of Object.keys(this.accounts)) {
      const b = this.accounts[k];
      if (!b || (b.until !== null && b.until <= now)) { delete this.accounts[k]; changed = true; }
    }
    for (const ip of Object.keys(this.ips)) {
      const b = this.ips[ip];
      if (!b || (b.until !== null && b.until <= now)) { delete this.ips[ip]; changed = true; }
    }
    if (changed) this.save().catch(() => {});
    return changed;
  }

  checkAccount(keyOrName, now = Date.now()) {
    const k = String(keyOrName || '').trim().toLowerCase();
    if (!k || !Object.hasOwn(this.accounts, k)) return null;
    const b = this.accounts[k];
    if (b.until !== null && b.until <= now) { delete this.accounts[k]; this.save().catch(() => {}); return null; }
    return b;
  }

  checkIp(ip, now = Date.now()) {
    const nip = normalizeIp(ip);
    if (!nip || !Object.hasOwn(this.ips, nip)) return null;
    const b = this.ips[nip];
    if (b.until !== null && b.until <= now) { delete this.ips[nip]; this.save().catch(() => {}); return null; }
    return b;
  }

  banMessage(ban, isIp, now = Date.now()) {
    if (!ban) return '';
    if (isIp) {
      return ban.until === null
        ? 'Вы забанены по IP навсегда'
        : `Вы забанены по IP на время (осталось: ${formatRemaining(ban.until - now)})`;
    }
    return ban.until === null
      ? 'Ваш аккаунт забанен навсегда'
      : `Ваш аккаунт забанен на время (осталось: ${formatRemaining(ban.until - now)})`;
  }

  checkAccess(keyOrName, ip, now = Date.now()) {
    const ipBan = ip ? this.checkIp(ip, now) : null;
    if (ipBan) return { banned: true, isIp: true, ban: ipBan, err: this.banMessage(ipBan, true, now) };
    const accBan = keyOrName ? this.checkAccount(keyOrName, now) : null;
    if (accBan) return { banned: true, isIp: false, ban: accBan, err: this.banMessage(accBan, false, now) };
    return { banned: false };
  }

  async banAccount(name, durationMs = null, now = Date.now()) {
    const k = String(name || '').trim().toLowerCase();
    if (!k) return null;
    const rec = { target: String(name).trim(), until: durationMs ? now + durationMs : null, at: now };
    this.accounts[k] = rec;
    await this.save();
    return rec;
  }

  async banIp(ip, durationMs = null, now = Date.now()) {
    const nip = normalizeIp(ip);
    if (!nip || nip === 'unknown') return null;
    const rec = { target: nip, until: durationMs ? now + durationMs : null, at: now };
    this.ips[nip] = rec;
    await this.save();
    return rec;
  }

  async unbanAll(target) {
    const raw = String(target || '').trim();
    if (!raw || raw.toLowerCase() === 'all' || raw === '*') {
      const aCount = Object.keys(this.accounts).length;
      const iCount = Object.keys(this.ips).length;
      this.accounts = Object.create(null);
      this.ips = Object.create(null);
      await this.save();
      return { accounts: aCount, ips: iCount };
    }
    let accounts = 0, ips = 0;
    const k = raw.toLowerCase();
    if (Object.hasOwn(this.accounts, k)) { delete this.accounts[k]; accounts++; }
    const nip = normalizeIp(raw);
    if (Object.hasOwn(this.ips, nip)) { delete this.ips[nip]; ips++; }
    if (Object.hasOwn(this.lastIpByKey, k)) {
      const knownIp = this.lastIpByKey[k];
      if (Object.hasOwn(this.ips, knownIp)) { delete this.ips[knownIp]; ips++; }
    }
    if (accounts || ips) await this.save();
    return { accounts, ips };
  }

  async runCommand(line, ctx = {}) {
    const parts = String(line || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '';
    const cmd = parts[0].toLowerCase();

    if (cmd === 'help' || cmd === '?') {
      return [
        'Команды консоли:',
        '  ban <ник> [время]        — бан аккаунта (например: ban Ivan 5h или ban Ivan)',
        '  ban-ip <ник|ip> [время]  — бан по IP (например: ban-ip Ivan 5h или ban-ip 1.2.3.4)',
        '  unbanall [ник|ip|all]    — снять бан (без аргумента или all — разбанить всех)',
        '  breakbase <ник>          — стереть базу и все постройки игрока',
        '  players                  — показать список игроков'
      ].join('\n');
    }

    if (cmd === 'players' || cmd === 'list') {
      return ctx.formatPlayers ? ctx.formatPlayers() : 'Нет данных об игроках';
    }

    if (cmd === 'ban') {
      const target = parts[1];
      if (!target) return 'Использование: ban <ник> [время, например 5h]';
      const dur = parseDuration(parts[2]);
      if (!dur) return 'Неверный формат времени. Используйте например: 30m, 5h, 2d, 1w';
      const rec = await this.banAccount(target, dur.ms);
      if (!rec) return 'Укажите ник игрока';
      if (ctx.kickByName) ctx.kickByName(target, this.banMessage(rec, false));
      return `Аккаунт ${target} забанен ${dur.permanent ? 'навсегда' : 'на ' + parts[2]}`;
    }

    if (cmd === 'ban-ip') {
      const target = parts[1];
      if (!target) return 'Использование: ban-ip <ник|ip> [время, например 5h]';
      const dur = parseDuration(parts[2]);
      if (!dur) return 'Неверный формат времени. Используйте например: 30m, 5h, 2d, 1w';
      let ip = isIpLiteral(target) ? normalizeIp(target) : null;
      if (!ip && ctx.resolveIp) ip = ctx.resolveIp(target);
      if (!ip) ip = this.lastIpByKey[target.toLowerCase()] || null;
      if (!ip) return `Не найден IP для "${target}". Укажите IP вручную или дождитесь входа игрока.`;
      const rec = await this.banIp(ip, dur.ms);
      if (ctx.kickByIp) ctx.kickByIp(ip, this.banMessage(rec, true));
      return `IP ${ip}${!isIpLiteral(target) ? ' (' + target + ')' : ''} забанен ${dur.permanent ? 'навсегда' : 'на ' + parts[2]}`;
    }

    if (cmd === 'unbanall') {
      const target = parts[1];
      if (target && !isIpLiteral(target) && ctx.resolveIp) {
        const ip = ctx.resolveIp(target);
        if (ip && Object.hasOwn(this.ips, normalizeIp(ip))) {
          delete this.ips[normalizeIp(ip)];
          await this.save();
        }
      }
      const res = await this.unbanAll(target);
      if (!target || target.toLowerCase() === 'all' || target === '*') {
        return `Сняты все баны (аккаунтов: ${res.accounts}, IP: ${res.ips})`;
      }
      return `Разбан "${target}": снято банов аккаунтов: ${res.accounts}, IP: ${res.ips}`;
    }

    if (cmd === 'breakbase') {
      const target = parts.slice(1).join(' ').trim();
      if (!target) return 'Использование: breakbase <ник>';
      if (!ctx.breakBase) return 'Команда breakbase недоступна';
      const res = await ctx.breakBase(target);
      if (!res || !res.ok) return (res && res.err) || `Игрок "${target}" не найден`;
      return `База и постройки игрока ${res.name} стёрты (удалено построек: ${res.buildings})`;
    }

    return `Неизвестная команда: ${cmd}. Введите help для списка команд.`;
  }
}
