// Runs a real game server on loopback with throwaway data, then the C# tests.
// The server's dangerous /__dev endpoint is available ONLY during this test.
import net from 'node:net';
import { fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const port = await new Promise((resolve, reject) => {
  const s = net.createServer();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => resolve(n)); });
});
const server = fork(fileURLToPath(new URL('./local-test-server.mjs', import.meta.url)), [], {
  env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe', 'ipc']
});
let logs = '';
server.stdout.on('data', b => { logs = (logs + b.toString()).slice(-12000); });
server.stderr.on('data', b => { logs = (logs + b.toString()).slice(-12000); });
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Test server startup timed out')), 20000);
    server.on('message', msg => { if (msg?.ready && Number(msg.port) === port) { clearTimeout(timer); resolve(); } });
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`Test server exited: ${code}`)); });
    server.once('error', e => { clearTimeout(timer); reject(e); });
  });
  const address = `http://127.0.0.1:${port}`;
  const dll = process.env.UNITY_SOCKET_TEST_DLL;
  const args = dll ? [dll, address] : ['run', '--project', 'unity-client/Tests/SocketIntegration/SocketIntegration.csproj', '--', address];
  const child = spawn(process.env.DOTNET || 'dotnet', args, { stdio: 'inherit', env: process.env });
  const result = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (code, signal) => resolve({ code, signal })); });
  if (result.code !== 0) throw new Error(`C# test failed (${result.code ?? result.signal})`);
} catch (e) {
  console.error(e.message, '\nTest server log:\n', logs);
  process.exitCode = 1;
} finally {
  if (server.exitCode === null) {
    const done = once(server, 'exit');
    server.kill('SIGTERM');
    const kill = setTimeout(() => server.kill('SIGKILL'), 5000);
    await done; clearTimeout(kill);
  }
}
