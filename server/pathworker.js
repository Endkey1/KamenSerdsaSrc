// Фоновый поток поиска пути: тик сервера не ждёт A* (нет «медленных тиков» и рассинхрона TPS)
import { parentPort, workerData } from 'node:worker_threads';
import { PathCore } from './pathcore.js';

const core = new PathCore(workerData);
const queue = [];
let busy = false;
function pump() {
  if (busy) return;
  busy = true;
  setImmediate(() => {
    busy = false;
    const t0 = Date.now();
    while (queue.length && Date.now() - t0 < 30) {
      const q = queue.shift();
      if (q.cancel) continue;
      let res;
      try { res = core.solve(q); } catch (e) { res = { id: q.id, pts: [], complete: false, unreach: false, err: String(e && e.message || e) }; }
      parentPort.postMessage(res);
    }
    if (queue.length) pump();
  });
}
parentPort.on('message', (m) => {
  if (Array.isArray(m)) for (const q of m) queue.push(q);
  else if (m && m.cancel) { for (const q of queue) if (q.id === m.cancel) q.cancel = true; }
  pump();
});
