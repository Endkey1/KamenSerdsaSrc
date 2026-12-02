import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function rawHttpGet(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: reqPath,
      method: 'GET',
      headers
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function waitHealth(port, child) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Server exited early with code ' + child.exitCode);
    try {
      const r = await rawHttpGet(port, '/healthz');
      if (r.status === 200) return;
    } catch { /* retrying */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server health check timed out');
}

function connectSocketIO(port, ipHeader) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`, ipHeader ? { headers: { 'x-forwarded-for': ipHeader } } : undefined);
    const listeners = new Map();
    const pendingAcks = new Map();
    let ackSeq = 1;
    let connectedNs = false;

    ws.addEventListener('message', (ev) => {
      const msg = String(ev.data);
      if (msg === '2') { ws.send('3'); return; } // Engine.IO ping -> pong
      if (msg.startsWith('0')) {
        ws.send('40'); // Socket.IO namespace connect
        return;
      }
      if (msg.startsWith('40')) {
        if (!connectedNs) {
          connectedNs = true;
          resolve({
            emit(event, payload, ackCb) {
              if (ackCb) {
                const id = ackSeq++;
                pendingAcks.set(id, ackCb);
                ws.send('42' + id + JSON.stringify([event, payload]));
              } else {
                ws.send('42' + JSON.stringify([event, payload]));
              }
            },
            on(event, fn) {
              if (!listeners.has(event)) listeners.set(event, []);
              listeners.get(event).push(fn);
            },
            close() { ws.close(); }
          });
        }
        return;
      }
      if (msg.startsWith('42')) {
        const arr = JSON.parse(msg.slice(2));
        const fns = listeners.get(arr[0]) || [];
        for (const fn of fns) fn(arr[1]);
      } else if (msg.startsWith('43')) {
        const m = msg.match(/^43(\d+)(.*)$/);
        if (m) {
          const cb = pendingAcks.get(Number(m[1]));
          if (cb) { pendingAcks.delete(Number(m[1])); cb(JSON.parse(m[2])[0]); }
        }
      }
    });
    ws.addEventListener('error', (e) => reject(e.error || new Error('WebSocket error')));
  });
}

function emitAck(sock, ev, data) {
  return new Promise((resolve) => sock.emit(ev, data, resolve));
}

test('HTTP compression, cache headers, manifest, Socket.IO auth/chat/allies, and IP rate limit', async (t) => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-srv-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, PATH_WORKER: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });
  t.after(() => {
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  await waitHealth(port, child);

  // 1) Gzip HTML index + ETag 304 + versioned ?v= extraction
  const idx = await rawHttpGet(port, '/', { 'Accept-Encoding': 'gzip' });
  assert.equal(idx.status, 200, stderr);
  assert.equal(idx.headers['content-encoding'], 'gzip');
  const html = zlib.gunzipSync(idx.body).toString('utf8');
  const vm = html.match(/src="\/js\/main\.js\?v=([a-z0-9]+)"/);
  assert.ok(vm, 'index must include ?v= versioned script');

  const idx304 = await rawHttpGet(port, '/', { 'Accept-Encoding': 'gzip', 'If-None-Match': idx.headers.etag });
  assert.equal(idx304.status, 304);

  // 2) Versioned static JS served gzipped + immutable Cache-Control
  const jsRes = await rawHttpGet(port, `/js/hud.js?v=${vm[1]}`, { 'Accept-Encoding': 'gzip' });
  assert.equal(jsRes.status, 200);
  assert.equal(jsRes.headers['content-encoding'], 'gzip');
  assert.match(jsRes.headers['cache-control'], /immutable/);
  const jsText = zlib.gunzipSync(jsRes.body).toString('utf8');
  assert.ok(jsText.includes('class HUD'));

  // 3) Client manifest endpoint compressed & valid
  const manRes = await rawHttpGet(port, '/__client/manifest?h=1', { 'Accept-Encoding': 'gzip' });
  assert.equal(manRes.status, 200);
  const manJson = JSON.parse(zlib.gunzipSync(manRes.body).toString('utf8'));
  assert.ok(typeof manJson.h === 'string' && manJson.h.length >= 8);

  // 4) Live Socket.IO auth, chat & strict peace allied groups
  const s1 = await connectSocketIO(port, '10.0.0.10');
  const s2 = await connectSocketIO(port, '10.0.0.11');
  t.after(() => { s1.close(); s2.close(); });

  let init1 = null, chat1 = [], chat2 = [];
  s1.on('init', d => { init1 = d; });
  s1.on('chat:msg', d => chat1.push(d));
  s2.on('chat:msg', d => chat2.push(d));

  const reg1 = await emitAck(s1, 'auth:register', { name: 'AlphaOne', pass: 'pass1234', color: '#4aa3df' });
  const reg2 = await emitAck(s2, 'auth:register', { name: 'BetaTwo', pass: 'pass1234', color: '#e05a4a' });
  assert.equal(reg1.ok, true);
  assert.equal(reg2.ok, true);

  await new Promise(r => setTimeout(r, 150));
  assert.ok(init1 && init1.chat && Array.isArray(init1.chat.global));

  // Global chat reaches s2; allies chat does NOT reach s2 without peace
  await emitAck(s1, 'chat:send', { ch: 'global', text: 'Live global test' });
  await emitAck(s1, 'chat:send', { ch: 'allies', text: 'Private before peace' });
  await new Promise(r => setTimeout(r, 100));
  assert.equal(chat2.some(m => m.text === 'Live global test'), true);
  assert.equal(chat2.some(m => m.text === 'Private before peace'), false);

  // Ping RTT endpoint works
  const pong = await emitAck(s1, 'net:ping', 1);
  assert.equal(pong.t, 1);

  // 5) IP rate limit enforces limit across distinct sockets from same forwarded IP
  let limited = null;
  for (let i = 0; i < 28; i++) {
    const sx = await connectSocketIO(port, '10.0.0.99');
    const r = await emitAck(sx, 'auth:login', { name: 'NopeUser', pass: 'wrongpass' });
    sx.close();
    if (r && !r.ok && /попыток/i.test(r.err || '')) { limited = r; break; }
  }
  assert.ok(limited && limited.ok === false, 'IP-based auth rate limit should block >25 attempts across sockets');
});
