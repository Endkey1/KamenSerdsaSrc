// =====================================================================
//  Перетаскиваемые панели интерфейса с сеточкой авто-присмыкания
// =====================================================================

const GRID_STEP = 32;
const MARGIN = 12;

let overlayEl = null;
let previewEl = null;
const entries = new Set();

function ensureGridOverlay() {
  if (overlayEl) return;
  const hud = document.getElementById('hud') || document.body;
  overlayEl = document.createElement('div');
  overlayEl.id = 'hudSnapGrid';
  overlayEl.className = 'hidden';
  previewEl = document.createElement('div');
  previewEl.id = 'hudSnapPreview';
  overlayEl.appendChild(previewEl);
  hud.appendChild(overlayEl);
}

function clampSnap(x, y, w, h) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxX = Math.max(MARGIN, vw - w - MARGIN);
  const maxY = Math.max(MARGIN, vh - h - MARGIN);
  const sx = MARGIN + Math.round((Math.max(MARGIN, Math.min(maxX, x)) - MARGIN) / GRID_STEP) * GRID_STEP;
  const sy = MARGIN + Math.round((Math.max(MARGIN, Math.min(maxY, y)) - MARGIN) / GRID_STEP) * GRID_STEP;
  return [
    Math.max(MARGIN, Math.min(maxX, sx)),
    Math.max(MARGIN, Math.min(maxY, sy))
  ];
}

function applyPos(entry, x, y) {
  const r = entry.el.getBoundingClientRect();
  const w = r.width || entry.el.offsetWidth || 220;
  const h = r.height || entry.el.offsetHeight || 200;
  const [sx, sy] = clampSnap(x, y, w, h);
  entry.el.style.left = sx + 'px';
  entry.el.style.top = sy + 'px';
  entry.el.style.right = 'auto';
  entry.el.style.bottom = 'auto';
  entry.el.dataset.snapped = '1';
  if (entry.onMove) entry.onMove(sx, sy);
  return [sx, sy, w, h];
}

function resetEntry(entry) {
  try { localStorage.removeItem(entry.storageKey); } catch { /* ignore */ }
  entry.el.style.left = '';
  entry.el.style.top = '';
  entry.el.style.right = '';
  entry.el.style.bottom = '';
  delete entry.el.dataset.snapped;
  if (entry.onMove) entry.onMove(null, null);
}

export function resetAllSnapPanels() {
  for (const e of entries) resetEntry(e);
}

let resizeBound = false;
function bindResize() {
  if (resizeBound) return;
  resizeBound = true;
  window.addEventListener('resize', () => {
    if (window.innerWidth <= 760) return;
    for (const e of entries) {
      if (e.el.dataset.snapped !== '1') continue;
      const curX = parseFloat(e.el.style.left);
      const curY = parseFloat(e.el.style.top);
      if (Number.isFinite(curX) && Number.isFinite(curY)) {
        const [sx, sy] = applyPos(e, curX, curY);
        try { localStorage.setItem(e.storageKey, JSON.stringify({ x: sx, y: sy })); } catch { /* ignore */ }
      }
    }
  });
}

export function makeGridDraggable({ el, handle, ignoreSelector = 'button, input, a', storageKey, onMove = null }) {
  if (!el || !handle) return null;
  ensureGridOverlay();
  bindResize();
  const entry = { el, handle, storageKey, onMove };
  entries.add(entry);
  handle.classList.add('snapHandle');

  const restore = () => {
    if (window.innerWidth <= 760) return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) applyPos(entry, p.x, p.y);
    } catch { /* ignore */ }
  };
  requestAnimationFrame(restore);

  let st = null;
  handle.addEventListener('dblclick', (e) => {
    if (ignoreSelector && e.target.closest(ignoreSelector)) return;
    e.preventDefault();
    resetEntry(entry);
  });

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || window.innerWidth <= 760) return;
    if (ignoreSelector && e.target.closest(ignoreSelector)) return;
    const rect = el.getBoundingClientRect();
    st = {
      pid: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      w: rect.width,
      h: rect.height,
      active: false,
      sx: rect.left,
      sy: rect.top
    };
    e.stopPropagation();
  });

  window.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.pid) return;
    const dx = e.clientX - st.startX, dy = e.clientY - st.startY;
    if (!st.active) {
      if (dx * dx + dy * dy < 25) return;
      st.active = true;
      el.classList.add('snapDragging');
      overlayEl.style.backgroundSize = GRID_STEP + 'px ' + GRID_STEP + 'px';
      overlayEl.style.backgroundPosition = MARGIN + 'px ' + MARGIN + 'px';
      overlayEl.classList.remove('hidden');
      try { handle.setPointerCapture(st.pid); } catch { /* ignore */ }
    }
    const [sx, sy] = clampSnap(st.origX + dx, st.origY + dy, st.w, st.h);
    st.sx = sx; st.sy = sy;
    el.style.left = sx + 'px';
    el.style.top = sy + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.dataset.snapped = '1';
    previewEl.style.left = sx + 'px';
    previewEl.style.top = sy + 'px';
    previewEl.style.width = st.w + 'px';
    previewEl.style.height = st.h + 'px';
  });

  const endDrag = (e) => {
    if (!st || e.pointerId !== st.pid) return;
    const cur = st;
    st = null;
    if (!cur.active) return;
    try { handle.releasePointerCapture(cur.pid); } catch { /* ignore */ }
    el.classList.remove('snapDragging');
    overlayEl.classList.add('hidden');
    const [sx, sy] = applyPos(entry, cur.sx, cur.sy);
    try { localStorage.setItem(storageKey, JSON.stringify({ x: sx, y: sy })); } catch { /* ignore */ }
  };

  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  return { restore, reset: () => resetEntry(entry) };
}
