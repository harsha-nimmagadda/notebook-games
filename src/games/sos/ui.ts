/** SOS: pen-on-paper canvas UI. */
import { PaperCanvas, progress } from '../../paper/canvas';
import { PENCIL, PENCIL_LIGHT, penColor, penLine, penSoft, penText } from '../../paper/pen';
import type { GameUI, Seat, UICtx } from '../types';
import { cellIndex, type SOSAction, type SOSLetter, type SOSSettings, type SOSView } from './engine';

const LETTER_MS = 200;
const LINE_MS = 320;

export function createUI(ctx: UICtx<SOSAction, SOSSettings>): GameUI<SOSView> {
  let view: SOSView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hoverR = -1;
  let hoverC = -1;
  let selectedLetter: SOSLetter = 'S';

  /** Local time each cell / line appeared (for pen animation). */
  const cellAt = new Map<number, number>();
  const lineAt = new Map<string, number>();

  let turnSeenAt = performance.now();
  let lastMoves = -1;
  let timerRaf = 0;

  const wrap = document.createElement('div');
  wrap.className = 'sos-wrap';
  wrap.style.cssText =
    'flex:1;min-height:0;min-width:0;display:flex;align-items:center;position:relative;width:100%;height:100%;user-select:none;';
  // Portrait: toolbar above the board. Landscape: toolbar in a column beside it so the board keeps the full height.
  const styleEl = document.createElement('style');
  styleEl.textContent =
    '.sos-wrap{flex-direction:column}.sos-toolbar{flex:none}' +
    '@media (orientation:landscape){.sos-wrap{flex-direction:row}.sos-toolbar{flex-direction:column!important;padding:8px!important}.sos-toolbar span{display:none}}';
  wrap.append(styleEl);

  // S / O selector bar
  const toolbar = document.createElement('div');
  toolbar.className = 'sos-toolbar';
  toolbar.style.cssText =
    'display:flex;align-items:center;justify-content:center;gap:12px;padding:6px 12px;z-index:2;';

  const label = document.createElement('span');
  label.style.cssText = "font-family:'Patrick Hand',cursive;font-size:18px;color:#3b3b3b;";
  label.textContent = 'Write:';

  const btnS = document.createElement('button');
  btnS.type = 'button';
  btnS.className = 'sos-btn-s';
  btnS.textContent = 'S';

  const btnO = document.createElement('button');
  btnO.type = 'button';
  btnO.className = 'sos-btn-o';
  btnO.textContent = 'O';

  const updateButtons = () => {
    const activeColor = viewer !== null ? penColor(viewer) : '#1d4ed8';
    const activeBg = viewer !== null ? penSoft(viewer) : 'rgba(29, 78, 216, 0.18)';

    const baseStyle =
      "width:56px;height:48px;touch-action:manipulation;font-family:'Patrick Hand',cursive;font-size:26px;font-weight:bold;border-radius:8px;cursor:pointer;transition:all 0.15s ease;display:inline-flex;align-items:center;justify-content:center;";

    if (selectedLetter === 'S') {
      btnS.style.cssText = `${baseStyle}border:2.5px solid ${activeColor};background:${activeBg};color:${activeColor};box-shadow:0 1px 4px rgba(0,0,0,0.12);transform:scale(1.05);`;
      btnO.style.cssText = `${baseStyle}border:1.5px solid #bbb;background:transparent;color:#666;opacity:0.75;`;
    } else {
      btnS.style.cssText = `${baseStyle}border:1.5px solid #bbb;background:transparent;color:#666;opacity:0.75;`;
      btnO.style.cssText = `${baseStyle}border:2.5px solid ${activeColor};background:${activeBg};color:${activeColor};box-shadow:0 1px 4px rgba(0,0,0,0.12);transform:scale(1.05);`;
    }
  };

  btnS.addEventListener('click', () => {
    selectedLetter = 'S';
    updateButtons();
    pc.redraw();
  });
  btnO.addEventListener('click', () => {
    selectedLetter = 'O';
    updateButtons();
    pc.redraw();
  });

  toolbar.append(label, btnS, btnO);
  wrap.append(toolbar);
  ctx.mount.append(wrap);
  updateButtons();

  /** Board geometry for the current canvas size. */
  const layout = (w: number, h: number, v: SOSView) => {
    const pad = Math.max(14, Math.min(w, h) * 0.04);
    const timerH = v.turnMs > 0 ? 22 : 8;
    const availW = w - pad * 2;
    const availH = h - pad * 2 - timerH;
    const cell = Math.max(18, Math.min(availW / v.size, availH / v.size));
    const boardW = cell * v.size;
    const boardH = cell * v.size;
    const ox = (w - boardW) / 2;
    const oy = (availH - boardH) / 2 + pad;
    return { cell, ox, oy, boardW, boardH };
  };

  const getLineKey = (r1: number, c1: number, r3: number, c3: number) => `${r1},${c1}-${r3},${c3}`;

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const { cell, ox, oy, boardW, boardH } = layout(w, h, v);

    // Grid lines (ruled notebook pencil style)
    for (let r = 0; r <= v.size; r++) {
      const y = oy + r * cell;
      penLine(g, ox, y, ox + boardW, y, {
        color: PENCIL_LIGHT,
        width: r === 0 || r === v.size ? 2 : 1.2,
        wobble: 0.6,
        seed: r * 7,
      });
    }
    for (let c = 0; c <= v.size; c++) {
      const x = ox + c * cell;
      penLine(g, x, oy, x, oy + boardH, {
        color: PENCIL_LIGHT,
        width: c === 0 || c === v.size ? 2 : 1.2,
        wobble: 0.6,
        seed: c * 7 + 100,
      });
    }

    // Hover highlight & letter preview
    if (canAct && viewer !== null && hoverR >= 0 && hoverC >= 0) {
      const idx = cellIndex(v.size, hoverR, hoverC);
      if (v.grid[idx] === '') {
        const hx = ox + hoverC * cell;
        const hy = oy + hoverR * cell;
        g.save();
        g.fillStyle = penSoft(viewer);
        g.fillRect(hx + 2, hy + 2, cell - 4, cell - 4);
        g.restore();

        penText(g, selectedLetter, hx + cell / 2, hy + cell / 2, {
          size: cell * 0.58,
          color: penColor(viewer),
          alpha: 0.4,
          seed: idx,
        });
      }
    }

    // Placed letters
    for (let r = 0; r < v.size; r++) {
      for (let c = 0; c < v.size; c++) {
        const idx = cellIndex(v.size, r, c);
        const letter = v.grid[idx];
        if (!letter) continue;

        const owner = v.owners[idx] ?? 0;
        const color = owner >= 0 ? penColor(owner) : PENCIL;
        const start = cellAt.get(idx) ?? 0;
        const p = progress(now, start, LETTER_MS);
        const cx = ox + (c + 0.5) * cell;
        const cy = oy + (r + 0.5) * cell;

        penText(g, letter, cx, cy, {
          size: cell * 0.58,
          color,
          alpha: Math.min(1, p * 1.5),
          seed: idx + 42,
        });
      }
    }

    // Scored SOS strike-through lines
    for (let i = 0; i < v.lines.length; i++) {
      const line = v.lines[i]!;
      const key = getLineKey(line.r1, line.c1, line.r3, line.c3);
      const start = lineAt.get(key) ?? 0;
      const p = progress(now, start, LINE_MS);

      const x1 = ox + (line.c1 + 0.5) * cell;
      const y1 = oy + (line.r1 + 0.5) * cell;
      const x3 = ox + (line.c3 + 0.5) * cell;
      const y3 = oy + (line.r3 + 0.5) * cell;

      const dx = x3 - x1;
      const dy = y3 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const overshoot = cell * 0.32;
      const sx = x1 - (dx / len) * overshoot;
      const sy = y1 - (dy / len) * overshoot;
      const ex = x3 + (dx / len) * overshoot;
      const ey = y3 + (dy / len) * overshoot;

      const lw = Math.max(3, cell * 0.08);
      penLine(g, sx, sy, ex, ey, {
        color: penColor(line.seat),
        width: lw,
        progress: p,
        seed: i * 13 + 55,
      });
    }

    // Turn timer bar under the board
    if (v.turnMs > 0 && v.grid.some((c) => c === '')) {
      const left = Math.max(0, 1 - (performance.now() - turnSeenAt) / v.turnMs);
      const by = oy + boardH + 16;
      penLine(g, ox, by, ox + boardW, by, { color: 'rgba(59,59,59,.18)', width: 4, wobble: 0 });
      if (left > 0) {
        penLine(g, ox, by, ox + boardW * left, by, {
          color: penColor(v.turn),
          width: 4,
          wobble: 0,
          alpha: left < 0.25 ? 0.9 : 0.65,
        });
      }
    }
  };

  const pc = new PaperCanvas(wrap, draw);

  const hitCell = (px: number, py: number): { r: number; c: number } | null => {
    const v = view;
    if (!v) return null;
    const { cell, ox, oy } = layout(pc.w, pc.h, v);
    if (px < ox || px >= ox + cell * v.size || py < oy || py >= oy + cell * v.size) return null;
    const c = Math.floor((px - ox) / cell);
    const r = Math.floor((py - oy) / cell);
    if (r >= 0 && r < v.size && c >= 0 && c < v.size) return { r, c };
    return null;
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const p = pc.point(e);
    const h = canAct ? hitCell(p.x, p.y) : null;
    const nr = h?.r ?? -1;
    const nc = h?.c ?? -1;
    if (nr !== hoverR || nc !== hoverC) {
      hoverR = nr;
      hoverC = nc;
      const valid = view && nr >= 0 && nc >= 0 && view.grid[cellIndex(view.size, nr, nc)] === '';
      pc.canvas.style.cursor = valid ? 'pointer' : 'default';
      pc.redraw();
    }
  };

  const onLeave = () => {
    hoverR = -1;
    hoverC = -1;
    pc.redraw();
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view) return;
    const p = pc.point(e);
    const h = hitCell(p.x, p.y);
    if (!h) return;
    const idx = cellIndex(view.size, h.r, h.c);
    if (view.grid[idx] !== '') return;

    hoverR = -1;
    hoverC = -1;
    ctx.act({ row: h.r, col: h.c, letter: selectedLetter });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 's' || e.key === 'S') {
      selectedLetter = 'S';
      updateButtons();
      pc.redraw();
    } else if (e.key === 'o' || e.key === 'O' || e.key === '0') {
      selectedLetter = 'O';
      updateButtons();
      pc.redraw();
    }
  };

  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerleave', onLeave);
  pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKeyDown);

  const timerLoop = () => {
    timerRaf = 0;
    if (!view || view.turnMs <= 0 || view.grid.every((c) => c !== '')) return;
    pc.redraw();
    timerRaf = requestAnimationFrame(timerLoop);
  };

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const fresh = !prev || prev.size !== v.size || v.moves < prev.moves;

      if (fresh) {
        cellAt.clear();
        lineAt.clear();
      }

      // Track newly placed cells
      for (let i = 0; i < v.grid.length; i++) {
        if (v.grid[i] !== '' && !cellAt.has(i)) {
          cellAt.set(i, fresh ? 0 : now);
        }
      }

      // Track newly formed SOS lines
      for (const line of v.lines) {
        const key = getLineKey(line.r1, line.c1, line.r3, line.c3);
        if (!lineAt.has(key)) {
          lineAt.set(key, fresh ? 0 : now + LETTER_MS * 0.4);
        }
      }

      if (!fresh && prev && v.moves > prev.moves) {
        ctx.sound(v.lastLines.length > 0 ? 'claim' : 'pen');
      }

      if (v.moves !== lastMoves) {
        lastMoves = v.moves;
        turnSeenAt = now;
      }

      view = v;
      viewer = who;
      canAct = act;
      if (!act) {
        hoverR = -1;
        hoverC = -1;
      }
      updateButtons();
      pc.animate(LETTER_MS + LINE_MS + 100);

      if (v.turnMs > 0 && !timerRaf) {
        timerRaf = requestAnimationFrame(timerLoop);
      }
    },
    destroy() {
      cancelAnimationFrame(timerRaf);
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKeyDown);
      pc.destroy();
      wrap.remove();
    },
  };
}
