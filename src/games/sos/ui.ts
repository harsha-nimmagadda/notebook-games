/** SOS: puzzle-magazine newsprint and rubber-stamp canvas UI. */
import { PaperCanvas, progress } from '../../paper/canvas';
import { PENCIL, penColor, penLine, penSoft } from '../../paper/pen';
import { hilite } from '../_classics/paper';
import {
  STAMP_FONT,
  StampSpriteCache,
  deskBackground,
  drawCachedStamp,
  newsprintPage,
  puzzleGrid,
  letterPatch,
  sosStripe,
  stripedCells,
  stampShape,
} from '../_classics/stamp';
import type { GameUI, Seat, UICtx } from '../types';
import { cellIndex, isOver, type SOSAction, type SOSLetter, type SOSSettings, type SOSView } from './engine';
import { sounds } from './sounds';

const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const STAMP_MS = REDUCED ? 0 : 220;
const RING_MS = REDUCED ? 0 : 320;
const STRIPE_MS = REDUCED ? 0 : 240;
const STRIPE_GAP_MS = REDUCED ? 0 : 120;
const TAG_MS = REDUCED ? 0 : 950;

export function createUI(ctx: UICtx<SOSAction, SOSSettings>): GameUI<SOSView> {
  let view: SOSView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hoverR = -1;
  let hoverC = -1;
  let selectedLetter: SOSLetter = 'S';
  let press: { id: number; r: number; c: number; active: boolean } | null = null;

  /** Local time each cell / line appeared (for stamp animation). */
  const cellAt = new Map<number, number>();
  const lineAt = new Map<string, number>();
  let tag: { n: number; r: number; c: number; color: string; at: number } | null = null;
  const timers: number[] = [];

  let turnSeenAt = performance.now();
  let lastMoves = -1;
  let timerInterval = 0;

  const wrap = document.createElement('div');
  wrap.className = 'sos-wrap';
  wrap.style.cssText =
    'flex:1;min-height:0;min-width:0;display:flex;align-items:stretch;position:relative;width:100%;height:100%;user-select:none;';
  ctx.mount.append(wrap);

  const makeStampButton = (letter: SOSLetter): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sos-stamp sos-stamp-${letter.toLowerCase()}`;
    btn.setAttribute('aria-label', `Stamp ${letter}`);
    btn.setAttribute('aria-pressed', letter === selectedLetter ? 'true' : 'false');
    btn.innerHTML = `<svg viewBox="0 0 76 66" aria-hidden="true">
      <defs>
        <linearGradient id="wood-${letter}" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#6b442b"/>
          <stop offset="35%" stop-color="#9e6b47"/>
          <stop offset="70%" stop-color="#7c4f32"/>
          <stop offset="100%" stop-color="#53321e"/>
        </linearGradient>
      </defs>
      <!-- Turned wooden handle -->
      <path d="M27 7 C27 2.5 49 2.5 49 7 C49 11 45 14 44 19 L44 26 L32 26 L32 19 C31 14 27 11 27 7 Z" fill="url(#wood-${letter})" stroke="#3f2414" stroke-width="1.4"/>
      <ellipse cx="38" cy="7" rx="6" ry="2.2" fill="rgba(255,235,210,0.28)"/>
      <!-- Wooden block base -->
      <rect x="12" y="25" width="52" height="10" rx="3" fill="#835436" stroke="#3f2414" stroke-width="1.4"/>
      <!-- Rubber cushion -->
      <rect x="14" y="34" width="48" height="4" rx="1" fill="#3a302a"/>
      <!-- Inked stamp face -->
      <rect class="stamp-pad" x="10" y="38" width="56" height="24" rx="5" stroke="#222226" stroke-width="1.6"/>
      <rect class="stamp-ring" x="14" y="41" width="48" height="18" rx="3"/>
      <text class="stamp-glyph" x="38" y="54.5" text-anchor="middle" font-family='"Special Elite","American Typewriter","Rockwell","Courier New",monospace' font-weight="900" font-size="18">${letter}</text>
    </svg>`;
    return btn;
  };

  const picker = document.createElement('div');
  picker.className = 'sos-picker';
  picker.setAttribute('role', 'group');
  picker.setAttribute('aria-label', 'Choose rubber stamp');
  const btnS = makeStampButton('S');
  const btnO = makeStampButton('O');
  picker.append(btnS, btnO);

  const updateButtons = () => {
    const activeColor = viewer !== null ? penColor(viewer) : penColor(view?.turn ?? 0);
    picker.style.setProperty('--ink', activeColor);
    btnS.setAttribute('aria-pressed', selectedLetter === 'S' ? 'true' : 'false');
    btnO.setAttribute('aria-pressed', selectedLetter === 'O' ? 'true' : 'false');
  };

  const selectLetter = (letter: SOSLetter) => {
    if (selectedLetter === letter) return;
    selectedLetter = letter;
    if (view) sounds.pick();
    updateButtons();
    pc.redraw();
  };

  btnS.addEventListener('click', () => selectLetter('S'));
  btnO.addEventListener('click', () => selectLetter('O'));

  // Swipe across the stamp picker to switch between S and O
  let pickerSwipe: { id: number; startX: number; startY: number } | null = null;
  const pickAtPoint = (clientX: number, clientY: number): SOSLetter | null => {
    const rs = btnS.getBoundingClientRect();
    const ro = btnO.getBoundingClientRect();
    const ds = Math.hypot(clientX - (rs.left + rs.width / 2), clientY - (rs.top + rs.height / 2));
    const do_ = Math.hypot(clientX - (ro.left + ro.width / 2), clientY - (ro.top + ro.height / 2));
    return ds <= do_ ? 'S' : 'O';
  };
  picker.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pickerSwipe = { id: e.pointerId, startX: e.clientX, startY: e.clientY };
  });
  picker.addEventListener('pointermove', (e) => {
    if (!pickerSwipe || e.pointerId !== pickerSwipe.id) return;
    if (Math.hypot(e.clientX - pickerSwipe.startX, e.clientY - pickerSwipe.startY) < 10) return;
    const target = pickAtPoint(e.clientX, e.clientY);
    if (target) selectLetter(target);
  });
  const endPickerSwipe = (e: PointerEvent) => {
    if (pickerSwipe && e.pointerId === pickerSwipe.id) pickerSwipe = null;
  };
  picker.addEventListener('pointerup', endPickerSwipe);
  picker.addEventListener('pointercancel', endPickerSwipe);

  updateButtons();

  /** Board geometry for the current canvas size. */
  const layout = (w: number, h: number, v: SOSView) => {
    const narrow = w <= 420;
    const short = h < 340;
    const outerX = narrow ? 4 : Math.max(12, w * 0.035);
    const outerY = short ? 4 : narrow ? 6 : Math.max(10, h * 0.03);
    const pagePad = short ? 5 : narrow ? 6 : Math.max(10, Math.min(18, Math.min(w, h) * 0.028));
    const headH = short ? 16 : narrow ? 22 : Math.max(22, Math.min(30, h * 0.055));
    const timerH = v.turnMs > 0 ? (short ? 12 : 16) : 2;
    const availW = Math.max(40, w - outerX * 2 - pagePad * 2);
    const availH = Math.max(40, h - outerY * 2 - pagePad * 2 - headH - timerH);
    const cell = Math.max(16, Math.min(availW / v.size, availH / v.size));
    const boardW = cell * v.size;
    const boardH = cell * v.size;
    const pageW = boardW + pagePad * 2;
    const pageH = boardH + pagePad * 2 + headH + timerH;
    const pageX = (w - pageW) / 2;
    const pageY = (h - pageH) / 2;
    const ox = pageX + pagePad;
    const oy = pageY + pagePad + headH;
    return { cell, ox, oy, boardW, boardH, page: { x: pageX, y: pageY, w: pageW, h: pageH }, pagePad, headH };
  };

  const stampCache = new StampSpriteCache();
  let staticKey = '';

  const drawStatic = (g: CanvasRenderingContext2D, w: number, h: number) => {
    deskBackground(g, w, h, 77);
    const v = view;
    if (!v) return;
    const { cell, ox, oy, boardW, page, pagePad, headH } = layout(w, h, v);
    newsprintPage(g, page, 14);

    // Printed puzzle-magazine masthead above the grid
    const headY = page.y + pagePad * 0.55;
    const titleSize = Math.max(11, Math.min(18, Math.round(headH * 0.62)));
    const metaSize = Math.max(9, Math.min(12, Math.round(headH * 0.38)));
    g.save();
    g.fillStyle = '#222226';
    g.textBaseline = 'middle';
    const textY = headY + headH * 0.38;
    g.font = `900 ${titleSize}px ${STAMP_FONT}`;
    g.textAlign = 'left';
    g.fillText('SOS', ox, textY);
    const sosW = g.measureText('SOS').width;
    g.font = `700 ${metaSize}px ${STAMP_FONT}`;
    g.fillStyle = 'rgba(34, 34, 38, 0.72)';
    g.fillText('· PUZZLE PAGE', ox + sosW + 7, textY + 0.5);
    g.textAlign = 'right';
    g.fillText(`Nº 04 · ${v.size}×${v.size}`, ox + boardW, textY + 0.5);

    // Crisp double-hairline rule under heading
    const ruleY = oy - Math.max(5, headH * 0.22);
    g.strokeStyle = '#222226';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(ox, ruleY);
    g.lineTo(ox + boardW, ruleY);
    g.stroke();
    g.lineWidth = 0.7;
    g.beginPath();
    g.moveTo(ox, ruleY + 2.5);
    g.lineTo(ox + boardW, ruleY + 2.5);
    g.stroke();
    g.restore();

    puzzleGrid(g, ox, oy, v.size, v.size, cell);
  };

  const getLineKey = (r1: number, c1: number, r3: number, c3: number) => `${r1},${c1}-${r3},${c3}`;

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const { cell, ox, oy, boardW, boardH } = layout(w, h, v);

    // Active press ghost OR mouse hover preview
    const previewR = press?.active ? press.r : hoverR;
    const previewC = press?.active ? press.c : hoverC;
    if (canAct && viewer !== null && previewR >= 0 && previewC >= 0) {
      const idx = cellIndex(v.size, previewR, previewC);
      if (v.grid[idx] === '') {
        const hx = ox + previewC * cell;
        const hy = oy + previewR * cell;
        g.save();
        g.fillStyle = penSoft(viewer);
        g.fillRect(hx + 2, hy + 2, cell - 4, cell - 4);
        if (press?.active) {
          g.strokeStyle = penColor(viewer);
          g.lineWidth = 1.6;
          g.setLineDash([4, 3]);
          g.strokeRect(hx + 2.5, hy + 2.5, cell - 5, cell - 5);
        }
        g.restore();

        drawCachedStamp(g, stampCache, {
          letter: selectedLetter,
          color: penColor(viewer),
          cx: hx + cell / 2,
          cy: hy + cell / 2,
          cell,
          seed: idx + 42,
          shape: stampShape(viewer),
          alpha: press?.active ? 0.56 : 0.36,
        });
      }
    }

    // Scored SOS highlighter stripes + thin scorer ink lines (drawn under letters so crossing stripes stay legible)
    for (let i = 0; i < v.lines.length; i++) {
      const line = v.lines[i]!;
      const key = getLineKey(line.r1, line.c1, line.r3, line.c3);
      const start = lineAt.get(key) ?? 0;
      const p = progress(now, start, STRIPE_MS);
      if (p <= 0) continue;

      const x1 = ox + (line.c1 + 0.5) * cell;
      const y1 = oy + (line.r1 + 0.5) * cell;
      const x3 = ox + (line.c3 + 0.5) * cell;
      const y3 = oy + (line.r3 + 0.5) * cell;

      sosStripe(g, x1, y1, x3, y3, {
        hiliteColor: hilite(line.seat),
        inkColor: penColor(line.seat),
        width: cell * 0.58,
        lineWidth: Math.max(1.4, cell * 0.055),
        progress: p,
        seed: i * 13 + 55,
      });
    }

    // Rubber-stamped letters (always on top so overlapping stripes never hide letters)
    const striped = stripedCells(v.size, v.lines);
    for (let r = 0; r < v.size; r++) {
      for (let c = 0; c < v.size; c++) {
        const idx = cellIndex(v.size, r, c);
        const letter = v.grid[idx];
        if (!letter) continue;

        const owner = v.owners[idx] ?? 0;
        const color = owner >= 0 ? penColor(owner) : PENCIL;
        const start = cellAt.get(idx) ?? 0;
        const cx = ox + (c + 0.5) * cell;
        const cy = oy + (r + 0.5) * cell;

        // Stamp drop + squash + rebound
        let sx = 1;
        let sy = 1;
        let alpha = 1;
        if (STAMP_MS > 0 && start > 0) {
          const t = Math.min(1, Math.max(0, (now - start) / STAMP_MS));
          if (t < 1) {
            if (t < 0.42) {
              const k = t / 0.42;
              sx = 1.32 - 0.18 * k;
              sy = 1.32 - 0.46 * k;
              alpha = 0.45 + 0.55 * k;
            } else {
              const k = (t - 0.42) / 0.58;
              const damp = Math.exp(-4.2 * k) * Math.cos(k * Math.PI * 1.5);
              sx = 1 + 0.14 * damp;
              sy = 1 - 0.14 * damp;
            }
          }
        }

        // Faint ink ring expanding on impact
        if (RING_MS > 0 && start > 0) {
          const rt = (now - (start + STAMP_MS * 0.35)) / RING_MS;
          if (rt > 0 && rt < 1) {
            const ease = 1 - (1 - rt) * (1 - rt);
            g.save();
            g.strokeStyle = color;
            g.globalAlpha = (1 - rt) * 0.32;
            g.lineWidth = Math.max(1, cell * 0.045 * (1 - rt * 0.5));
            g.beginPath();
            g.arc(cx, cy, cell * (0.24 + 0.34 * ease), 0, Math.PI * 2);
            g.stroke();
            g.restore();
          }
        }

        if (striped.has(idx)) letterPatch(g, cx, cy, cell);
        drawCachedStamp(g, stampCache, {
          letter,
          color,
          cx,
          cy,
          cell,
          seed: idx + 42,
          shape: owner >= 0 ? stampShape(owner) : undefined,
          scaleX: sx,
          scaleY: sy,
          alpha,
        });
      }
    }

    // Floating multi-score tag ("×2", "×3", ...)
    if (tag && TAG_MS > 0 && now >= tag.at && now - tag.at < TAG_MS) {
      const q = (now - tag.at) / TAG_MS;
      const tx = ox + (tag.c + 0.5) * cell;
      const ty = oy + (tag.r + 0.2) * cell - q * cell * 0.65;
      g.save();
      g.globalAlpha = q < 0.68 ? 1 : 1 - (q - 0.68) / 0.32;
      g.fillStyle = tag.color;
      g.strokeStyle = '#fffdf7';
      g.lineWidth = 4;
      g.lineJoin = 'round';
      g.font = `900 ${Math.round(Math.max(20, cell * 0.56))}px ${STAMP_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.translate(tx, ty);
      g.rotate(-0.1);
      const s = q < 0.16 ? 0.55 + (q / 0.16) * 0.65 : 1.2 - Math.min(0.2, (q - 0.16) * 0.5);
      g.scale(s, s);
      g.strokeText(`×${tag.n}`, 0, 0);
      g.fillText(`×${tag.n}`, 0, 0);
      g.restore();
    }

    // Turn timer bar under the board
    if (v.turnMs > 0 && v.grid.some((c) => c === '')) {
      const left = Math.max(0, 1 - (performance.now() - turnSeenAt) / v.turnMs);
      const by = oy + boardH + 10;
      penLine(g, ox, by, ox + boardW, by, { color: 'rgba(34,34,38,.18)', width: 4, wobble: 0 });
      if (left > 0) {
        penLine(g, ox, by, ox + boardW * left, by, {
          color: penColor(v.turn),
          width: 4,
          wobble: 0,
          alpha: left < 0.25 ? 0.9 : 0.72,
        });
      }
    }

    // Floating enlarged ghost badge above the finger while pressing down on a cell
    if (canAct && viewer !== null && press?.active) {
      const idx = cellIndex(v.size, press.r, press.c);
      if (v.grid[idx] === '') {
        const cx = ox + (press.c + 0.5) * cell;
        const cy = oy + (press.r + 0.5) * cell;
        const loupe = Math.max(50, Math.min(72, cell * 1.45));
        const r = loupe / 2;
        const idealY = oy + press.r * cell - r - Math.max(10, cell * 0.25);
        let lx = Math.max(r + 6, Math.min(w - r - 6, cx));
        let ly = idealY;
        if (ly - r < 4) {
          // Near top edge in tight landscape: offset beside the finger so it stays uncovered
          ly = Math.max(r + 4, cy);
          const rightSide = press.c < v.size / 2;
          lx = rightSide ? Math.min(w - r - 6, cx + cell * 0.8 + r) : Math.max(r + 6, cx - cell * 0.8 - r);
        }

        g.save();
        g.fillStyle = 'rgba(42, 32, 16, 0.22)';
        g.beginPath();
        g.arc(lx + 1, ly + 3, r + 1, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#fffdf7';
        g.beginPath();
        g.arc(lx, ly, r, 0, Math.PI * 2);
        g.fill();
        g.restore();

        g.save();
        g.strokeStyle = penColor(viewer);
        g.lineWidth = 2.2;
        g.beginPath();
        g.arc(lx, ly, r, 0, Math.PI * 2);
        g.stroke();
        g.restore();

        drawCachedStamp(g, stampCache, {
          letter: selectedLetter,
          color: penColor(viewer),
          cx: lx,
          cy: ly,
          cell: loupe * 0.78,
          seed: idx + 42,
          shape: stampShape(viewer),
          alpha: 0.96,
        });
      }
    }
  };

  const pc = new PaperCanvas(wrap, draw, drawStatic);
  // Stamped letters and the page heading are baked into cached canvases: rebuild them once the web font is in.
  let gone = false;
  void document.fonts
    ?.load(`40px ${STAMP_FONT}`, 'SO')
    .then(() => {
      if (gone) return;
      stampCache.clear();
      pc.invalidateStatic();
    })
    .catch(() => undefined);
  wrap.append(picker);

  // ---- coach marks (first open; reopen with the ? button) ----
  const COACH_KEY = 'nb.sos.coach';
  const COACH = [
    'Pick your S or O stamp — tap or swipe across the stamps to switch.',
    'Tap any empty square to stamp your letter. Slide off before lifting to cancel.',
    'Spell S-O-S across, down, or diagonally to score and earn an extra turn!',
  ];
  const coachSeen = (): boolean => {
    try {
      return localStorage.getItem(COACH_KEY) === '1';
    } catch {
      return false;
    }
  };
  const coachDone = () => {
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {
      /* ignore */
    }
  };
  const coach = document.createElement('div');
  coach.className = 'sos-coach';
  coach.hidden = true;
  const helpBtn = document.createElement('button');
  helpBtn.className = 'sos-help';
  helpBtn.type = 'button';
  helpBtn.textContent = '?';
  helpBtn.setAttribute('aria-label', 'How to play: show hints');
  wrap.append(coach, helpBtn);
  let coachStep = 0;
  const showCoach = (i: number) => {
    coachStep = i;
    coach.hidden = false;
    coach.replaceChildren();
    const txt = document.createElement('div');
    txt.className = 'sos-coach-text';
    txt.textContent = COACH[i]!;
    const row = document.createElement('div');
    row.className = 'sos-coach-row';
    const count = document.createElement('span');
    count.textContent = `${i + 1} / ${COACH.length}`;
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.textContent = 'Skip';
    skip.onclick = () => {
      coach.hidden = true;
      coachDone();
    };
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'primary';
    next.textContent = i + 1 < COACH.length ? 'Next' : 'Got it';
    next.onclick = () => {
      if (coachStep + 1 < COACH.length) showCoach(coachStep + 1);
      else {
        coach.hidden = true;
        coachDone();
      }
    };
    row.append(count, skip, next);
    coach.append(txt, row);
  };
  helpBtn.onclick = () => showCoach(0);
  if (!coachSeen()) showCoach(0);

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
    const p = pc.point(e);
    if (press && e.pointerId === press.id) {
      const h = canAct ? hitCell(p.x, p.y) : null;
      const active =
        h !== null &&
        view !== null &&
        h.r === press.r &&
        h.c === press.c &&
        view.grid[cellIndex(view.size, h.r, h.c)] === '';
      if (active !== press.active) {
        press.active = active;
        pc.redraw();
      }
      return;
    }
    if (e.pointerType !== 'mouse') return;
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
    if (press) return;
    hoverR = -1;
    hoverC = -1;
    pc.redraw();
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = pc.point(e);
    const h = hitCell(p.x, p.y);
    if (!h) return;
    const idx = cellIndex(view.size, h.r, h.c);
    if (view.grid[idx] !== '') return;

    press = { id: e.pointerId, r: h.r, c: h.c, active: true };
    hoverR = -1;
    hoverC = -1;
    try {
      pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pc.redraw();
  };

  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const p = pc.point(e);
    const h = canAct ? hitCell(p.x, p.y) : null;
    const valid =
      canAct &&
      view !== null &&
      press.active &&
      h !== null &&
      h.r === press.r &&
      h.c === press.c &&
      view.grid[cellIndex(view.size, press.r, press.c)] === '';
    const target = { r: press.r, c: press.c };
    press = null;
    hoverR = -1;
    hoverC = -1;
    pc.redraw();
    if (valid) ctx.act({ row: target.r, col: target.c, letter: selectedLetter });
  };

  const onCancel = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    press = null;
    hoverR = -1;
    hoverC = -1;
    pc.redraw();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (document.activeElement?.tagName ?? '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 's' || e.key === 'S') {
      selectLetter('S');
    } else if (e.key === 'o' || e.key === 'O' || e.key === '0') {
      selectLetter('O');
    }
  };

  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerleave', onLeave);
  pc.canvas.addEventListener('pointerdown', onDown);
  pc.canvas.addEventListener('pointerup', onUp);
  pc.canvas.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKeyDown);

  const syncTurnTimer = (v: SOSView) => {
    const active = v.turnMs > 0 && !isOver(v);
    if (active && !timerInterval) {
      timerInterval = window.setInterval(() => {
        if (!view || view.turnMs <= 0 || isOver(view)) {
          clearInterval(timerInterval);
          timerInterval = 0;
          return;
        }
        pc.redraw();
      }, 100);
    } else if (!active && timerInterval) {
      clearInterval(timerInterval);
      timerInterval = 0;
    }
  };

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const fresh = !prev || prev.size !== v.size || v.moves < prev.moves;

      if (fresh) {
        cellAt.clear();
        lineAt.clear();
        tag = null;
      }

      // Track newly placed cells
      for (let i = 0; i < v.grid.length; i++) {
        if (v.grid[i] !== '' && !cellAt.has(i)) {
          cellAt.set(i, fresh ? 0 : now);
        }
      }

      // Track newly formed SOS lines, sweeping each new stripe in turn
      let newLinesCount = 0;
      const stripeBase = now + STAMP_MS * 0.55;
      for (const line of v.lines) {
        const key = getLineKey(line.r1, line.c1, line.r3, line.c3);
        if (!lineAt.has(key)) {
          lineAt.set(key, fresh ? 0 : stripeBase + newLinesCount * STRIPE_GAP_MS);
          newLinesCount++;
        }
      }

      let animMs = Math.max(STAMP_MS, STAMP_MS * 0.35 + RING_MS);
      if (!fresh && prev && v.moves > prev.moves) {
        const thumpDelay = STAMP_MS > 0 ? Math.round(STAMP_MS * 0.32) : 0;
        if (thumpDelay > 0) timers.push(window.setTimeout(() => sounds.thump(), thumpDelay));
        else sounds.thump();

        const scored = v.lastLines.length;
        if (scored > 0) {
          for (let i = 0; i < scored; i++) {
            const delay = Math.round(STAMP_MS * 0.55 + i * STRIPE_GAP_MS);
            timers.push(window.setTimeout(() => sounds.stripe(i + 1), delay));
          }
          if (v.lastLines.some((l) => ctx.localSeats.includes(l.seat))) {
            try {
              navigator.vibrate?.(15);
            } catch {
              /* ignore */
            }
          }
          if (scored >= 2 && !REDUCED) {
            const anchorR = v.lastMove?.row ?? v.lastLines[0]!.r2;
            const anchorC = v.lastMove?.col ?? v.lastLines[0]!.c2;
            tag = {
              n: scored,
              r: anchorR,
              c: anchorC,
              color: penColor(v.lastLines[0]!.seat),
              at: stripeBase,
            };
            animMs = Math.max(animMs, STAMP_MS * 0.55 + TAG_MS);
          }
          animMs = Math.max(animMs, STAMP_MS * 0.55 + (scored - 1) * STRIPE_GAP_MS + STRIPE_MS);
        }

        if (isOver(v)) {
          const winDelay = Math.round(STAMP_MS * 0.55 + Math.max(0, scored - 1) * STRIPE_GAP_MS + STRIPE_MS + 100);
          timers.push(window.setTimeout(() => sounds.win(), winDelay));
        }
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
        press = null;
      }
      const nextStaticKey = `${v.size}|${v.turnMs > 0 ? 1 : 0}`;
      if (nextStaticKey !== staticKey) {
        staticKey = nextStaticKey;
        pc.invalidateStatic();
      }
      updateButtons();
      if (REDUCED || fresh) pc.redraw();
      else pc.animate(animMs + 60);

      syncTurnTimer(v);
    },
    destroy() {
      gone = true;
      clearInterval(timerInterval);
      timers.forEach((t) => clearTimeout(t));
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      pc.canvas.removeEventListener('pointerdown', onDown);
      pc.canvas.removeEventListener('pointerup', onUp);
      pc.canvas.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown);
      stampCache.clear();
      coach.remove();
      helpBtn.remove();
      pc.destroy();
      wrap.remove();
    },
  };
}
