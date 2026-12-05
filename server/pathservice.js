// Очередь запросов пути к фоновому потоку + кэш свежих путей (группа юнитов идёт одним маршрутом)
import { Worker } from 'node:worker_threads';

export class PathService {
  constructor(nav) {
    this.nav = nav;
    this.seq = 1;
    this.pending = new Map();   // id -> { q, e, goal, followers, t }
    this.done = [];
    this.recent = [];
    this.worker = null;
    if (process.env.PATH_WORKER === '0') return;
    if (!(nav.terrain.buffer instanceof SharedArrayBuffer)) return;
    try {
      this.worker = new Worker(new URL('./pathworker.js', import.meta.url), { workerData: nav.shared() });
      this.worker.on('message', (r) => this.done.push(r));
      this.worker.on('error', (e) => { console.error('[path] ошибка фонового потока, перехожу на расчёт в основном потоке:', e && e.message); this.fail(); });
      this.worker.on('exit', () => { if (this.worker) this.fail(); });
      this.worker.unref();
    } catch (e) {
      console.error('[path] фоновый поток недоступен:', e && e.message);
      this.worker = null;
    }
  }
  fail() {
    this.worker = null;
    this.lost = [...this.pending.values()];
    this.pending.clear();
  }
  send(batch) { if (this.worker && batch.length) this.worker.postMessage(batch); }
  findPending(e) {
    const g = e.goal, small = g.r <= 0.6, ver = this.nav.ver[0];
    for (const P of this.pending.values()) {
      const q = P.q;
      if (q.ver !== undefined && q.ver !== ver) continue;
      if ((q.stopR <= 0.6) !== small) continue;
      const dg = Math.hypot(q.gx - g.x, q.gz - g.z), ds = Math.hypot(q.sx - e.x, q.sz - e.z);
      if (dg < (small ? 26 : 6) && ds < 40) return P;
    }
    return null;
  }
  addRecent(r, now) {
    const ver = this.nav.ver[0];
    if (r.ver !== undefined && r.ver !== ver) return;
    this.recent.push(r);
    if (this.recent.length > 64) this.recent.splice(0, this.recent.length - 64);
    while (this.recent.length && (now - this.recent[0].t > 2.5 || (this.recent[0].ver !== undefined && this.recent[0].ver !== ver))) this.recent.shift();
  }
  stop() { if (this.worker) { const w = this.worker; this.worker = null; w.terminate(); } }
}
