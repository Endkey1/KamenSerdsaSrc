// =====================================================================
//  Звук: фоновая музыка, эффекты добычи/боя, отдельный ассет падения дерева
// =====================================================================

// Пути к аудио-ассетам. Чтобы подставить свой звук падения дерева, положите
// файл в public/assets/sounds/tree_fall.mp3 (используется первым найденным).
export const SOUND_ASSETS = {
  treeFall: ['/assets/sounds/tree_fall.mp3', '/assets/sounds/tree_fall.ogg', '/assets/sounds/tree_fall.wav'],
  music: ['/assets/sounds/music.mp3', '/assets/sounds/music.ogg']
};

class AudioSystem {
  constructor() {
    this.ctx = null;
    this.musicVol = parseFloat(localStorage.getItem('vol_music') ?? '0.45');
    this.sfxVol = parseFloat(localStorage.getItem('vol_sfx') ?? '0.7');
    this.buffers = {};
    this.last = {};
    this.listener = { x: 0, z: 0, dist: 60 };
    this.musicStarted = false;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = this.musicVol; this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = this.sfxVol; this.sfxGain.connect(this.master);
    // общий шумовой буфер
    const len = this.ctx.sampleRate * 1.5;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // реверберация (короткий импульс)
    this.reverb = this.ctx.createConvolver();
    const rl = this.ctx.sampleRate * 1.8, ir = this.ctx.createBuffer(2, rl, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); for (let i = 0; i < rl; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 2.6); }
    this.reverb.buffer = ir;
    this.revGain = this.ctx.createGain(); this.revGain.gain.value = 0.25;
    this.reverb.connect(this.revGain); this.revGain.connect(this.master);
    this.loadAsset('treeFall');
    this.startMusic();
  }
  async loadAsset(key) {
    // сервер сообщает, какие файлы реально лежат в public/assets/sounds (без лишних 404)
    if (!this._manifest) {
      try { const r = await fetch('/assets/sounds/manifest'); this._manifest = r.ok ? await r.json() : null; } catch (e) { this._manifest = null; }
    }
    for (const url of SOUND_ASSETS[key]) {
      if (this._manifest && this._manifest.indexOf(url.split('/').pop()) < 0) continue;
      try {
        const r = await fetch(url);
        if (!r.ok) continue;
        const ab = await r.arrayBuffer();
        this.buffers[key] = await this.ctx.decodeAudioData(ab);
        return this.buffers[key];
      } catch { /* пробуем следующий формат */ }
    }
    return null;
  }
  setMusic(v) { this.musicVol = v; localStorage.setItem('vol_music', v); if (this.musicGain) this.musicGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }
  setSfx(v) { this.sfxVol = v; localStorage.setItem('vol_sfx', v); if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }
  setListener(x, z, dist) { this.listener.x = x; this.listener.z = z; this.listener.dist = dist; }
  att(x, z) {
    if (x === undefined) return 1;
    const dx = x - this.listener.x, dz = z - this.listener.z;
    const d = Math.sqrt(dx * dx + dz * dz) + this.listener.dist * 0.6;
    return Math.max(0, Math.min(1, 50 / (d + 10)));
  }
  limit(key, ms) { const t = performance.now(); if (this.last[key] && t - this.last[key] < ms) return false; this.last[key] = t; return true; }

  // --- примитивы синтеза
  env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  tone(type, f0, f1, dur, vol, t, out, q) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    this.env(g, t, 0.004, vol, dur);
    o.connect(g); g.connect(out || this.sfxGain);
    o.start(t); o.stop(t + dur + 0.05);
    return g;
  }
  burst(dur, vol, t, ftype, freq, q, out, rate = 1) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = rate;
    const f = this.ctx.createBiquadFilter(); f.type = ftype; f.frequency.value = freq; f.Q.value = q || 1;
    const g = this.ctx.createGain(); this.env(g, t, 0.003, vol, dur);
    s.connect(f); f.connect(g); g.connect(out || this.sfxGain);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
    return g;
  }
  play(name, x, z) {
    if (!this.ctx || this.sfxVol <= 0) return;
    const a = this.att(x, z);
    if (a < 0.03) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'pick': if (!this.limit('pick', 70)) return;
        this.tone('square', 2400 + Math.random() * 600, 1800, 0.09, 0.09 * a, t);
        this.tone('sine', 3600, 3000, 0.25, 0.06 * a, t, this.reverb);
        this.burst(0.06, 0.25 * a, t, 'highpass', 2500, 0.8);
        break;
      case 'chop': if (!this.limit('chop', 70)) return;
        this.burst(0.12, 0.45 * a, t, 'bandpass', 700 + Math.random() * 200, 1.4);
        this.tone('sine', 180, 90, 0.12, 0.25 * a, t);
        break;
      case 'gather': if (!this.limit('gather', 120)) return;
        this.burst(0.15, 0.18 * a, t, 'bandpass', 2500, 0.7, null, 0.8);
        break;
      case 'build': if (!this.limit('build', 90)) return;
        this.tone('triangle', 520, 300, 0.07, 0.25 * a, t);
        this.burst(0.05, 0.25 * a, t, 'bandpass', 1500, 2);
        break;
      case 'dig': if (!this.limit('dig', 90)) return;
        this.burst(0.2, 0.35 * a, t, 'lowpass', 900, 0.7, null, 0.7);
        break;
      case 'hit': if (!this.limit('hit', 50)) return;
        this.burst(0.08, 0.5 * a, t, 'lowpass', 1200, 1);
        this.tone('sine', 140, 60, 0.1, 0.35 * a, t);
        break;
      case 'clang': if (!this.limit('clang', 50)) return;
        this.tone('square', 1800 + Math.random() * 500, 1200, 0.12, 0.08 * a, t);
        this.tone('sine', 2700, 2500, 0.35, 0.07 * a, t, this.reverb);
        this.burst(0.05, 0.3 * a, t, 'highpass', 3000, 1);
        break;
      case 'arrow': if (!this.limit('arrow', 50)) return;
        this.burst(0.25, 0.2 * a, t, 'bandpass', 3000, 3, null, 1.5);
        this.tone('triangle', 220, 120, 0.08, 0.12 * a, t);
        break;
      case 'bite': if (!this.limit('bite', 80)) return;
        this.burst(0.1, 0.4 * a, t, 'bandpass', 900, 2);
        this.tone('sawtooth', 300, 150, 0.12, 0.08 * a, t);
        break;
      case 'cannon':
        this.burst(1.1, 0.9 * a, t, 'lowpass', 500, 0.7, null, 0.5);
        this.tone('sine', 90, 30, 0.8, 0.8 * a, t);
        this.burst(0.8, 0.3 * a, t, 'lowpass', 400, 0.5, this.reverb, 0.4);
        break;
      case 'boom':
        this.burst(1.6, 0.9 * a, t, 'lowpass', 380, 0.7, null, 0.4);
        this.tone('sine', 70, 25, 1.2, 0.8 * a, t);
        break;
      case 'rock':
        this.burst(0.6, 0.6 * a, t, 'lowpass', 700, 0.8, null, 0.6);
        for (let i = 0; i < 4; i++) this.burst(0.08, 0.3 * a, t + 0.05 + i * 0.07, 'bandpass', 1200 + i * 300, 2);
        break;
      case 'treeFall': {
        const buf = this.buffers.treeFall;
        if (buf) {
          const s = this.ctx.createBufferSource(); s.buffer = buf;
          const g = this.ctx.createGain(); g.gain.value = Math.min(1, a * 1.4);
          s.connect(g); g.connect(this.sfxGain); s.start(t);
        } else {
          for (let i = 0; i < 6; i++) this.burst(0.05, 0.4 * a, t + i * 0.06 + Math.random() * 0.03, 'bandpass', 1800 - i * 150, 3);
          this.burst(0.9, 0.7 * a, t + 0.9, 'lowpass', 300, 0.7, null, 0.5);
          this.tone('sine', 80, 35, 0.6, 0.6 * a, t + 0.9);
        }
        break;
      }
      case 'click': this.tone('triangle', 900, 700, 0.05, 0.1, t); break;
      case 'place': this.tone('triangle', 400, 260, 0.12, 0.25, t); this.burst(0.08, 0.2, t, 'lowpass', 900, 1); break;
      case 'error': this.tone('square', 220, 180, 0.15, 0.06, t); this.tone('square', 180, 140, 0.15, 0.06, t + 0.12); break;
      case 'notify': this.tone('sine', 880, 0, 0.18, 0.12, t); this.tone('sine', 1320, 0, 0.25, 0.1, t + 0.1); break;
      case 'achievement':
        [523, 659, 784, 1047].forEach((f, i) => { this.tone('triangle', f, 0, 0.35, 0.14, t + i * 0.11); this.tone('sine', f * 2, 0, 0.4, 0.05, t + i * 0.11, this.reverb); });
        break;
      case 'spawn': this.tone('sine', 440, 880, 0.3, 0.12, t); this.tone('sine', 660, 1320, 0.4, 0.06, t + 0.05, this.reverb); break;
    }
  }

  // --- фоновая музыка: файл, если он есть, иначе процедурная пастораль
  async startMusic() {
    if (this.musicStarted) return;
    this.musicStarted = true;
    const buf = await this.loadAsset('music');
    if (buf) {
      const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true;
      s.connect(this.musicGain); s.start();
      return;
    }
    this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = 0.5;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    this.musicBus.connect(lp); lp.connect(this.musicGain);
    const rv = this.ctx.createGain(); rv.gain.value = 0.35; this.musicBus.connect(rv); rv.connect(this.reverb);
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]];
    const scale = [0, 2, 4, 7, 9, 12, 14, 16];
    const beat = 60 / 68;
    let next = this.ctx.currentTime + 0.5, bar = 0;
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const schedule = () => {
      if (!this.ctx) return;
      while (next < this.ctx.currentTime + 2) {
        const ch = chords[bar % chords.length];
        // мягкий пэд
        for (const n of ch) {
          const o = this.ctx.createOscillator(), g = this.ctx.createGain();
          o.type = 'triangle'; o.frequency.value = mtof(n - 12); o.detune.value = (Math.random() - 0.5) * 8;
          g.gain.setValueAtTime(0.0001, next); g.gain.linearRampToValueAtTime(0.035, next + beat * 1.5); g.gain.linearRampToValueAtTime(0.0001, next + beat * 4.2);
          o.connect(g); g.connect(this.musicBus); o.start(next); o.stop(next + beat * 4.3);
        }
        // бас
        const b = this.ctx.createOscillator(), bg = this.ctx.createGain();
        b.type = 'sine'; b.frequency.value = mtof(ch[0] - 24);
        bg.gain.setValueAtTime(0.0001, next); bg.gain.linearRampToValueAtTime(0.08, next + 0.05); bg.gain.exponentialRampToValueAtTime(0.0001, next + beat * 3.5);
        b.connect(bg); bg.connect(this.musicBus); b.start(next); b.stop(next + beat * 3.6);
        // перебор (пентатоника)
        for (let i = 0; i < 8; i++) {
          if (Math.random() < 0.35) continue;
          const tt = next + i * beat / 2;
          const n = ch[0] + 12 + scale[Math.floor(Math.random() * scale.length)];
          const o = this.ctx.createOscillator(), g = this.ctx.createGain();
          o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = mtof(n);
          g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.05, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.9);
          o.connect(g); g.connect(this.musicBus); o.start(tt); o.stop(tt + 1);
        }
        next += beat * 4; bar++;
      }
    };
    schedule();
    setInterval(schedule, 500);
  }
}

export const audio = new AudioSystem();
