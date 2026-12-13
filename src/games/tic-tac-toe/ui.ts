/**
 * Tic-Tac-Toe UI: a stack of sticky notes on a desk, fat markers, a highlighter win swipe, and finished notes
 * that peel off and fly to a score pile.
 */
import { PaperCanvas } from '../../paper/canvas';
import { penColor } from '../../paper/pen';
import { hilite, rng } from '../_classics/paper';
import { highlighterSwipe, markerLine, markerPath, stickyNote, wobblePts, type Pt } from '../_classics/marker';
import type { GameUI, Seat, UICtx } from '../types';
import { isMatchOver, type TTTAction, type TTTSettings, type TTTView } from './engine';
import { sounds } from './sounds';

const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const DRAW_MS = REDUCED ? 0 : 260;
const SWIPE_MS = REDUCED ? 0 : 340;
const WIGGLE_MS = REDUCED ? 0 : 700;
const GRID_MS = REDUCED ? 0 : 380;
const IN_MS = REDUCED ? 0 : 240;
const SCRIBBLE_MS = REDUCED ? 0 : 520;
const FLY_MS = REDUCED ? 0 : 700;

export const NOTE_COLORS = ['#fff17a', '#ffc2d4', '#b9f0c8', '#bfe0ff'] as const;
const INK = '#1f1f26';
const MARKER_FONT = '"Permanent Marker", "Patrick Hand", cursive';

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const prog = (now: number, at: number, ms: number) => (ms <= 0 ? 1 : clamp01((now - at) / ms));

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Geo {
  landscape: boolean;
  note: Rect;
  /** Board origin and cell size in canvas coordinates (top note is drawn unrotated). */
  ox: number;
  oy: number;
  cell: number;
  /** Area reserved for the score piles (empty rect if single game). */
  pile: Rect;
}

/** Pure layout, shared by drawing and hit testing. */
export function layout(w: number, h: number, size: number, bestOf: number): Geo {
  const landscape = w > h * 1.15;
  const hasPile = bestOf > 1;
  const pileW = hasPile && landscape ? Math.max(84, Math.min(130, w * 0.16)) : 0;
  const pileH = hasPile && !landscape ? Math.max(64, Math.min(92, h * 0.13)) : 0;
  const aw = w - pileW;
  const ah = h - pileH;
  const margin = size > 3 ? 8 : 16;
  const side = Math.max(60, Math.min(aw, ah) - margin * 2 - (size > 3 ? 4 : 12));
  const noteS = side;
  const note = { x: (aw - noteS) / 2, y: (ah - noteS) / 2 + 2, w: noteS, h: noteS };
  const m = noteS * (size > 3 ? 0.06 : 0.09);
  const top = m + noteS * 0.025;
  const board = noteS - m - top;
  const bw = Math.min(noteS - m * 2, board);
  const cell = bw / size;
  const ox = note.x + (noteS - bw) / 2;
  const oy = note.y + top;
  return {
    landscape,
    note,
    ox,
    oy,
    cell,
    pile: hasPile ? (landscape ? { x: aw, y: 0, w: pileW, h } : { x: 0, y: ah, w, h: pileH }) : { x: 0, y: 0, w: 0, h: 0 },
  };
}

interface Flying {
  v: TTTView;
  at: number;
  color: string;
  geo: Geo;
  winner: Seat | null;
  idx: number;
}

export function createUI(ctx: UICtx<TTTAction, TTTSettings>): GameUI<TTTView> {
  let view: TTTView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hover = -1;

  /** Timestamp when each cell's mark was placed. */
  const cellAt = new Map<number, number>();
  let winAt = 0;
  let inAt = 0;
  let endAt = 0;
  let prevRound = -1;
  let prevMoves = -1;
  let flying: Flying | null = null;
  let staticKey = '';

  const wrap = document.createElement('div');
  wrap.className = 'ttt-wrap';
  wrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;position:relative;user-select:none;';
  ctx.mount.append(wrap);

  const noteColor = (round: number) => NOTE_COLORS[((round % 4) + 4) % 4]!;

  // ---- static layer: the desk and the notes underneath ----
  const drawStatic = (g: CanvasRenderingContext2D, w: number, h: number) => {
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#d9c8a4');
    bg.addColorStop(1, '#c9b48c');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const rnd = rng(77);
    g.lineWidth = 1;
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = rnd() < 0.5 ? 'rgba(120,90,50,.07)' : 'rgba(255,255,255,.08)';
      const y = rnd() * h;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(w * 0.3, y + rnd() * 8 - 4, w * 0.7, y + rnd() * 8 - 4, w, y + rnd() * 6 - 3);
      g.stroke();
    }
    const v = view;
    if (!v) return;
    const geo = layout(w, h, v.size, v.bestOf);
    const rots = [0.05, -0.04, 0.025];
    const offs = [
      [5, 6],
      [-4, 4],
      [3, 2],
    ];
    for (let i = 0; i < 3; i++) {
      const r = { ...geo.note };
      r.x += offs[i]![0]!;
      r.y += offs[i]![1]!;
      stickyNote(g, r, { color: noteColor(v.round + 3 - i), rot: rots[i]!, shadow: 0.7 });
    }
  };

  // ---- marks ----
  const markWidth = (cell: number) => Math.max(4, Math.min(11, cell * 0.12));

  const drawMarkAt = (g: CanvasRenderingContext2D, seat: Seat, cx: number, cy: number, r: number, seed: number, p: number, alpha = 1, cell = r * 3) => {
    const color = penColor(seat);
    const width = markWidth(cell);
    if (seat === 0) {
      const a = wobblePts(cx - r, cy - r * 0.95, cx + r, cy + r * 0.95, seed, 1.4, 6);
      const b = wobblePts(cx + r * 0.95, cy - r, cx - r * 0.95, cy + r, seed + 5, 1.4, 6);
      markerPath(g, a, { color, width, progress: clamp01(p * 2), alpha });
      markerPath(g, b, { color, width, progress: clamp01(p * 2 - 1), alpha });
    } else {
      const rnd = rng(seed * 7 + 1);
      const pts: Pt[] = [];
      const a0 = -Math.PI * (0.55 + rnd() * 0.3);
      const N = 30;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const ang = a0 + t * Math.PI * 2 * 1.04;
        const rr = r * (0.97 + 0.05 * Math.sin(t * 7 + seed) + t * 0.05);
        pts.push({ x: cx + Math.cos(ang) * rr * 1.02, y: cy + Math.sin(ang) * rr * 0.96 });
      }
      markerPath(g, pts, { color, width, progress: p, alpha });
    }
  };

  /** One note with grid and marks. `frozen` = fully drawn (no draw-on animation). */
  const drawNoteContent = (g: CanvasRenderingContext2D, v: TTTView, geo: Geo, now: number, frozen: boolean, ampl: Map<number, number>, winP: number, endP: number) => {
    const { cell, ox, oy } = geo;
    // Grid: thick black marker with a little wobble.
    const gp = frozen ? 1 : prog(now, inAt + 60, GRID_MS);
    const n = (v.size - 1) * 2;
    const gw = Math.max(3.5, Math.min(7, cell * 0.06));
    const ext = cell * 0.05;
    let li = 0;
    for (let k = 1; k < v.size; k++) {
      const p = clamp01(gp * n - li++);
      markerLine(g, ox + k * cell, oy - ext, ox + k * cell, oy + cell * v.size + ext, { color: INK, width: gw, seed: k * 3 + 1, progress: p, wobble: 1.1 });
    }
    for (let k = 1; k < v.size; k++) {
      const p = clamp01(gp * n - li++);
      markerLine(g, ox - ext, oy + k * cell, ox + cell * v.size + ext, oy + k * cell, { color: INK, width: gw, seed: k * 5 + 2, progress: p, wobble: 1.1 });
    }
    // Hover preview.
    if (!frozen && canAct && viewer !== null && hover >= 0 && !v.roundOver && v.board[hover] === -1) {
      const cx = ox + ((hover % v.size) + 0.5) * cell;
      const cy = oy + (Math.floor(hover / v.size) + 0.5) * cell;
      drawMarkAt(g, viewer, cx, cy, cell * 0.3, hover, 1, 0.28, cell);
    }
    // Marks.
    for (let c = 0; c < v.board.length; c++) {
      const mark = v.board[c]!;
      if (mark === -1) continue;
      const cx = ox + ((c % v.size) + 0.5) * cell;
      const cy = oy + (Math.floor(c / v.size) + 0.5) * cell;
      const p = frozen ? 1 : prog(now, ampl.get(c) ?? 0, DRAW_MS);
      drawMarkAt(g, mark as Seat, cx, cy, cell * 0.3, c * 13 + v.round, p, 1, cell);
    }
    // Highlighter swipe along the winning line.
    if (v.winningLine && v.winningLine.length > 0 && v.roundWinner !== null) {
      const f = v.winningLine[0]!;
      const l = v.winningLine[v.winningLine.length - 1]!;
      const p1 = { x: ox + ((f % v.size) + 0.5) * cell, y: oy + (Math.floor(f / v.size) + 0.5) * cell };
      const p2 = { x: ox + ((l % v.size) + 0.5) * cell, y: oy + (Math.floor(l / v.size) + 0.5) * cell };
      highlighterSwipe(g, p1.x, p1.y, p2.x, p2.y, { color: hilite(v.roundWinner), width: cell * 0.72, progress: winP, seed: v.round + 1, alpha: 0.7 });
    }
    // Draw: scribbled out with a big zigzag.
    if (v.roundOver && v.roundWinner === null && !v.winningLine?.length) {
      const bw = cell * v.size;
      const zz: Pt[] = [];
      const rows = Math.max(5, v.size * 2 + 1);
      for (let i = 0; i <= rows; i++) {
        const y = oy + (bw * i) / rows;
        zz.push({ x: i % 2 ? ox + bw * 0.02 : ox + bw * 0.98, y: y + (i % 2 ? 0 : bw * 0.03) });
      }
      markerPath(g, zz, { color: 'rgba(31,31,38,.85)', width: Math.max(4, cell * 0.08), progress: endP });
    }
  };

  const noteRotAt = (now: number): number => {
    if (WIGGLE_MS <= 0 || !winAt) return 0;
    const t = now - winAt - SWIPE_MS * 0.6;
    if (t < 0 || t > WIGGLE_MS) return 0;
    return Math.sin(t / 38) * 0.03 * Math.exp((-t / WIGGLE_MS) * 4);
  };

  // ---- score piles ----
  const pileCenter = (geo: Geo, seat: Seat): Pt => {
    const p = geo.pile;
    if (geo.landscape) return { x: p.x + p.w / 2, y: p.y + (seat === 0 ? p.h * 0.2 : p.h * 0.8) };
    return { x: p.x + (seat === 0 ? p.w * 0.17 : p.w * 0.83), y: p.y + p.h * 0.54 };
  };
  const miniSize = (geo: Geo) => Math.max(26, Math.min(44, (geo.landscape ? geo.pile.w : geo.pile.h) * 0.5));
  const pileNote = (geo: Geo, seat: Seat, i: number): { c: Pt; rot: number; color: string } => {
    const base = pileCenter(geo, seat);
    const rnd = rng(seat * 100 + i * 7 + 3);
    const s = miniSize(geo);
    const spread = geo.landscape ? [0, s * 0.45] : [s * 0.55, 0];
    // Stack fans out so every note is visible.
    return {
      c: { x: base.x + (i - 1) * spread[0]! + (rnd() - 0.5) * 4, y: base.y + (i - 1) * spread[1]! + (rnd() - 0.5) * 4 },
      rot: (rnd() - 0.5) * 0.35,
      color: NOTE_COLORS[(i * 2 + seat) % 4]!,
    };
  };

  const drawMini = (g: CanvasRenderingContext2D, c: Pt, s: number, rot: number, color: string, seat: Seat, a = 1) => {
    g.save();
    g.globalAlpha = a;
    stickyNote(g, { x: c.x - s / 2, y: c.y - s / 2, w: s, h: s }, { color, rot, shadow: 0.4 }, (gg) => {
      const cx = s / 2;
      const cy = s * 0.56;
      drawMarkAt(gg, seat, cx, cy, s * 0.22, seat + 3, 1, 1, s * 0.9);
    });
    g.restore();
  };

  const pendingWinner = (v: TTTView, now: number): Seat | null => {
    if (flying && now - flying.at < FLY_MS) return flying.winner;
    if (v.roundOver && !isMatchOver(v)) return v.roundWinner;
    return null;
  };

  const drawPiles = (g: CanvasRenderingContext2D, v: TTTView, geo: Geo, now: number) => {
    if (v.bestOf <= 1) return;
    const pw = pendingWinner(v, now);
    const s = miniSize(geo);
    for (const seat of [0, 1] as Seat[]) {
      const count = v.scores[seat] - (pw === seat ? 1 : 0);
      const base = pileCenter(geo, seat);
      // Empty slot + seat glyph.
      g.save();
      g.strokeStyle = 'rgba(70,50,20,.35)';
      g.setLineDash([5, 4]);
      g.lineWidth = 1.5;
      g.strokeRect(base.x - s / 2 - 3, base.y - s / 2 - 3, s + 6, s + 6);
      g.restore();
      if (count === 0) drawMarkAt(g, seat, base.x, base.y, s * 0.2, seat + 9, 1, 0.35, s * 0.9);
      for (let i = 0; i < count; i++) {
        const pn = pileNote(geo, seat, i);
        drawMini(g, pn.c, s, pn.rot, pn.color, seat);
      }
    }
    // Prompt between the piles when the round is done.
    if (v.roundOver && !isMatchOver(v)) {
      const p = geo.pile;
      g.save();
      g.fillStyle = 'rgba(40,30,15,.8)';
      g.font = `${Math.round(Math.max(13, Math.min(17, s * 0.42)))}px ${MARKER_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (geo.landscape) {
        g.fillText('Tap for', p.x + p.w / 2, p.y + p.h / 2 - 9);
        g.fillText('next note', p.x + p.w / 2, p.y + p.h / 2 + 9);
      } else g.fillText('Tap for the next note', p.x + p.w / 2, p.y + p.h * 0.54);
      g.restore();
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const geo = layout(w, h, v.size, v.bestOf);

    drawPiles(g, v, geo, now);

    // The current note, sliding onto the stack when fresh.
    const inP = prog(now, inAt, IN_MS);
    const lift = (1 - easeOut(inP)) * -26;
    const rot = noteRotAt(now);
    const sc = 1 + (1 - easeOut(inP)) * 0.04;
    g.save();
    g.translate(geo.note.x + geo.note.w / 2, geo.note.y + geo.note.h / 2 + lift);
    g.scale(sc, sc);
    g.translate(-geo.note.w / 2 - geo.note.x, -geo.note.h / 2 - geo.note.y);
    g.globalAlpha = 0.4 + 0.6 * easeOut(inP);
    g.save();
    // Rotate about the note centre by drawing in a rotated frame.
    const cx = geo.note.x + geo.note.w / 2;
    const cy = geo.note.y + geo.note.h / 2;
    g.translate(cx, cy);
    g.rotate(rot);
    g.translate(-cx, -cy);
    stickyNote(g, geo.note, { color: noteColor(v.round), shadow: 1 }, undefined);
    drawNoteContent(g, v, geo, now, false, cellAt, prog(now, winAt, SWIPE_MS), prog(now, endAt, SCRIBBLE_MS));
    g.restore();
    g.restore();

    // The previous note flying to the pile.
    const f = flying;
    if (f) {
      const t = prog(now, f.at, FLY_MS);
      if (t >= 1) {
        flying = null;
      } else {
        const fg = f.geo;
        const nc = { x: fg.note.x + fg.note.w / 2, y: fg.note.y + fg.note.h / 2 };
        let target: Pt;
        let endScale: number;
        if (f.winner !== null) {
          target = pileNote(geo, f.winner, f.idx).c;
          endScale = miniSize(geo) / fg.note.w;
        } else {
          target = { x: nc.x + (geo.landscape ? 0 : 0), y: geo.pile.h > 0 && !geo.landscape ? geo.pile.y + geo.pile.h * 0.54 : h + 40 };
          endScale = 0.12;
        }
        // Peel: the first part lifts and tilts, then the note flies.
        const lt = clamp01(t / 0.25);
        const ft = easeInOut(clamp01((t - 0.15) / 0.85));
        const x = nc.x + (target.x - nc.x) * ft;
        const y = nc.y + (target.y - nc.y) * ft - Math.sin(Math.PI * ft) * 40 - lt * 14 * (1 - ft);
        const s = 1 + (endScale - 1) * ft + Math.sin(Math.PI * lt) * 0.06;
        const rotF = (f.winner === 1 ? 1 : -1) * 0.5 * ft + lt * 0.05;
        g.save();
        g.translate(x, y);
        g.rotate(rotF);
        g.scale(s, f.winner === null ? s * (1 - 0.35 * ft) : s);
        g.translate(-nc.x, -nc.y);
        g.globalAlpha = f.winner === null ? 1 - ft * 0.6 : 1;
        stickyNote(g, fg.note, { color: f.color, shadow: 1 });
        drawNoteContent(g, f.v, fg, now, true, cellAt, 1, 1);
        g.restore();
      }
    }
  };

  const pc = new PaperCanvas(wrap, draw, drawStatic);

  // ---- coach marks (first open; reopen with the ? button) ----
  const COACH_KEY = 'nb.ttt.coach';
  const COACH = [
    'Tap a square to mark it with your marker. X is blue, O is red.',
    'Get your line first: 3 in a row on a 3x3 note, 4 in a row on bigger ones.',
    'Each round is a fresh note. Win it and your note goes on your pile!',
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
  coach.className = 'ttt-coach';
  coach.hidden = true;
  const helpBtn = document.createElement('button');
  helpBtn.className = 'ttt-help';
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
    txt.className = 'ttt-coach-text';
    txt.textContent = COACH[i]!;
    const row = document.createElement('div');
    row.className = 'ttt-coach-row';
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

  const syncStatic = (v: TTTView) => {
    const key = `${v.size}|${v.bestOf}|${v.round}`;
    if (key !== staticKey) {
      staticKey = key;
      pc.invalidateStatic();
    }
  };

  const hitCell = (px: number, py: number): number => {
    const v = view;
    if (!v) return -1;
    const { cell, ox, oy } = layout(pc.w, pc.h, v.size, v.bestOf);
    const bw = cell * v.size;
    if (px < ox || px >= ox + bw || py < oy || py >= oy + bw) return -1;
    const col = Math.floor((px - ox) / cell);
    const row = Math.floor((py - oy) / cell);
    if (col < 0 || col >= v.size || row < 0 || row >= v.size) return -1;
    return row * v.size + col;
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const p = pc.point(e);
    const c = canAct && view && !view.roundOver ? hitCell(p.x, p.y) : -1;
    const valid = c >= 0 && view !== null && view.board[c] === -1;
    const nh = valid ? c : -1;
    if (nh !== hover) {
      hover = nh;
      pc.canvas.style.cursor = valid ? 'pointer' : 'default';
      pc.redraw();
    }
  };

  const onLeave = () => {
    hover = -1;
    pc.redraw();
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view) return;
    if (view.roundOver && !isMatchOver(view)) {
      ctx.sound('click');
      ctx.act({ next: true });
      return;
    }
    const p = pc.point(e);
    const cell = hitCell(p.x, p.y);
    if (cell < 0 || view.board[cell] !== -1) return;
    hover = -1;
    ctx.act({ cell });
  };

  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerleave', onLeave);
  pc.canvas.addEventListener('pointerdown', onDown);

  const timers: number[] = [];

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const isNewGame = !prev || prev.size !== v.size || v.round !== prevRound;

      if (isNewGame) {
        // The finished note peels off and flies to the pile.
        if (prev && prev.size === v.size && prev.round !== v.round && prev.roundOver && FLY_MS > 0) {
          const geo = layout(pc.w, pc.h, prev.size, prev.bestOf);
          flying = {
            v: prev,
            at: now,
            color: noteColor(prev.round),
            geo,
            winner: prev.roundWinner,
            idx: prev.roundWinner !== null ? Math.max(0, prev.scores[prev.roundWinner] - 1) : 0,
          };
          sounds.rip();
          const wn = flying.winner;
          timers.push(window.setTimeout(() => (wn !== null ? sounds.stick() : sounds.crumple()), FLY_MS * 0.8));
        }
        cellAt.clear();
        winAt = 0;
        endAt = 0;
        inAt = now;
        prevRound = v.round;
        prevMoves = -1;
      }

      // Record newly placed cells.
      let placed = false;
      let placedSeat = 0;
      for (let c = 0; c < v.board.length; c++) {
        if (v.board[c] !== -1 && !cellAt.has(c)) {
          cellAt.set(c, isNewGame && v.moves === 0 ? 0 : now);
          placed = true;
          placedSeat = v.board[c]!;
        }
      }

      const justWon = !!v.winningLine && (!prev || !prev.winningLine || isNewGame);
      const justDrew = v.roundOver && v.roundWinner === null && !v.winningLine?.length && (!prev || !prev.roundOver || isNewGame);
      if (justWon) winAt = now + DRAW_MS * 0.8;
      if (justDrew) endAt = now + DRAW_MS * 0.8;

      // Audio and haptics.
      if (placed && prevMoves >= 0 && v.moves > prevMoves) {
        sounds.squeak(placedSeat === 0 ? 2 : 1);
        if (justWon) {
          timers.push(
            window.setTimeout(() => {
              sounds.swipe();
              sounds.win();
              navigator.vibrate?.(15);
            }, DRAW_MS),
          );
        } else if (justDrew) timers.push(window.setTimeout(() => sounds.scribble(), DRAW_MS));
      }
      prevMoves = v.moves;

      view = v;
      viewer = who;
      canAct = act;
      if (!act) hover = -1;
      syncStatic(v);

      pc.animate(Math.max(DRAW_MS + SWIPE_MS + WIGGLE_MS, GRID_MS + 100, FLY_MS + 100) + 150);
    },
    destroy() {
      timers.forEach((t) => clearTimeout(t));
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      pc.canvas.removeEventListener('pointerdown', onDown);
      coach.remove();
      helpBtn.remove();
      pc.destroy();
      wrap.remove();
    },
  };
}
