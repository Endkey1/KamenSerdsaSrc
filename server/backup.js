import crypto from 'crypto';

/**
 * Create HMAC-SHA256 backup encoder/decoder scoped to a specific wipe number.
 */
export function createBackupCodec(secret, wipeN) {
  const key = String(secret || '');
  const signB64 = (b64) => crypto.createHmac('sha256', key).update(b64).digest('hex');

  function makeBackup(acc, playerData) {
    const a = {
      key: acc.key,
      name: acc.name,
      uid: acc.uid,
      salt: acc.salt,
      hash: acc.hash,
      color: acc.color,
      provider: acc.provider,
      created: acc.created
    };
    const b64 = Buffer.from(JSON.stringify({ v: 1, w: wipeN, t: Date.now(), acc: a, player: playerData })).toString('base64url');
    return b64 + '.' + signB64(b64);
  }

  function readBackup(blob) {
    const s = String(blob || '').trim();
    const i = s.lastIndexOf('.');
    if (i < 10) return null;
    const b64 = s.slice(0, i), sig = s.slice(i + 1);
    const exp = signB64(b64);
    const sBuf = Buffer.from(sig), eBuf = Buffer.from(exp);
    if (sBuf.length !== eBuf.length || !crypto.timingSafeEqual(sBuf, eBuf)) return null;
    try {
      const d = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
      if (!d || d.v !== 1 || !d.acc || !d.player) return null;
      if (Number(d.w) !== wipeN) return { wrongWipe: true, w: d.w };
      return d;
    } catch {
      return null;
    }
  }

  return { makeBackup, readBackup };
}
