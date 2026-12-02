// Integration testing only: DEV_HOOK executes arbitrary code. Force loopback,
// use a temporary data directory, and NEVER use this wrapper for production.
import http from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function (port, host, ...rest) {
  if (host !== '0.0.0.0') throw new Error('Unexpected test server bind');
  return listen.call(this, port, '127.0.0.1', ...rest);
};
process.env.PATH_WORKER = '0';
process.env.DEV_HOOK = '1';
process.env.DATA_DIR = await mkdtemp(path.join(tmpdir(), 'kamen-unity-test-'));
const isolatedData = process.env.DATA_DIR;
process.on('exit', () => { try { rmSync(isolatedData, { recursive: true, force: true }); } catch {} });
// Never allow a real Firebase configuration into the integration server.
for (const key of Object.keys(process.env)) if (key.startsWith('FIREBASE_')) delete process.env[key];
await import('../../server.js');
