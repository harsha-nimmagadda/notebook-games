/** Dots and Boxes: pen-on-paper canvas UI. */
import { PaperCanvas, progress } from '../../paper/canvas';
import { HAND_FONT, penColor, penLine, penSoft } from '../../paper/pen';
import { gelStroke, graphPaper, highlighterFill, hilite, inkDot } from '../_classics/paper';
import type { GameUI, Seat, UICtx } from '../types';
import { sounds } from './sounds';
import { hCount, lineDots, lineCount, type DBAction, type DBSettings, type DBView } from './engine';

const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const DRAW_MS = REDUCED ? 0 : 240;
const HATCH_MS = REDUCED ? 0 : 420;
const POP_MS = 320;
const COMBO_MS = 1000;
const WIN_STEP_MS = 70;

export function createUI(ctx: UICtx<DBAction, DBSettings>): GameUI<DBView> {
  let view: DBView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hover = -1;
  /** Local time each line / box appeared (for the pen animation). */
  const lineAt = new Map<number, number>();
  const boxAt = new Map<number, number>();
  /** Local countdown for the turn timer: restarts whenever `moves` changes. */
  let turnSeenAt = performance.now();
  let lastMoves = -1;
  let timerRaf = 0;
  /** Consecutive boxes closed by the same player in a row, and the floating "×N" tag. */
  let streak = 0;
  let tag: { n: number; x: number; y: number; at: number } | null = null;
  /** Start time of the win flash (boxes light up in sequence). */
  let winAt = 0;

  const wrap = document.createElement('div');
  wrap.className = 'db-wrap';
  wrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;';
  ctx.mount.append(wrap);

  /** Board geometry for the current canvas size. */
  const layout = (w: number, h: number, v: DBView) => {
    const pad = Math.max(18, Math.min(w, h) * 0.045);
    const cell = Math.min((w - pad * 2) / v.cols, (h - pad * 2 - 18) / v.rows);
    const ox = (w - cell * v.cols) / 2;
    const oy = (h - 18 - cell * v.rows) / 2;
    return { cell, ox, oy };
  };

  /** Graph paper sheet behind the board (cached static layer). */
  const drawStatic = (g: CanvasRenderingContext2D, w: number, h: number) => {
    const v = view;
    const cell = v ? layout(w, h, v).cell : 40;
    graphPaper(g, { x: 8, y: 8, w: w - 16, h: h - 16 }, cell / 4, 7);
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const { cell, ox, oy } = layout(w, h, v);
    const X = (x: number) => ox + x * cell;
    const Y = (y: number) => oy + y * cell;
    const lw = Math.max(2, Math.min(4.5, cell * 0.07));

    // Claimed boxes: scribble shading + owner's initial.
    for (let b = 0; b < v.boxes.length; b++) {
      const o = v.boxes[b]!;
      if (o < 0) continue;
      const r = Math.floor(b / v.cols);
      const c = b % v.cols;
      const p = progress(now, boxAt.get(b) ?? 0, HATCH_MS);
      highlighterFill(g, { x: X(c), y: Y(r), w: cell, h: cell }, hilite(o), b, p);
      if (p > 0.6) {
        const name = ctx.players[o]?.name ?? '?';
        g.save();
        g.globalAlpha = Math.min(1, (p - 0.6) * 2.5);
        g.fillStyle = penColor(o);
        g.font = `700 ${Math.round(cell * 0.55)}px Caveat, ${HAND_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.translate(X(c) + cell / 2, Y(r) + cell / 2 + cell * 0.04);
        g.rotate((((b * 37) % 11) - 5) * 0.012);
        const pq = REDUCED ? 1 : Math.min(1, Math.max(0, (now - ((boxAt.get(b) ?? 0) + HATCH_MS * 0.6)) / POP_MS));
        const sc = 1 + 0.4 * Math.sin(pq * Math.PI) * (1 - pq * 0.3);
        g.scale(sc, sc);
        g.fillText(name.slice(0, 1).toUpperCase(), 0, 0);
        g.restore();
      }
    }

    // Win flash: every box lights up in sequence.
    if (winAt > 0 && !REDUCED) {
      for (let b = 0; b < v.boxes.length; b++) {
        const q = (now - winAt - b * WIN_STEP_MS) / 450;
        if (q <= 0 || q >= 1) continue;
        const r = Math.floor(b / v.cols);
        const c = b % v.cols;
        g.save();
        g.globalAlpha = 0.65 * Math.sin(q * Math.PI);
        g.fillStyle = '#fffbe0';
        g.fillRect(X(c) + 2, Y(r) + 2, cell - 4, cell - 4);
        g.restore();
      }
    }

    // Hover preview.
    if (canAct && viewer !== null && hover >= 0 && v.lines[hover] === -1) {
      const d = lineDots(v.cols, v.rows, hover);
      gelStroke(g, X(d.x1), Y(d.y1), X(d.x2), Y(d.y2), { color: penColor(viewer), width: lw, alpha: drag ? 0.6 : 0.35, seed: hover });
    }

    // Drawn lines.
    for (let l = 0; l < v.lines.length; l++) {
      const o = v.lines[l]!;
      if (o < 0) continue;
      const d = lineDots(v.cols, v.rows, l);
      const p = progress(now, lineAt.get(l) ?? 0, DRAW_MS);
      gelStroke(g, X(d.x1), Y(d.y1), X(d.x2), Y(d.y2), { color: penColor(o), width: lw, seed: l, progress: p });
    }
    // Circle the last line lightly so you can see what just happened.
    if (v.last >= 0) {
      const d = lineDots(v.cols, v.rows, v.last);
      const mx = (X(d.x1) + X(d.x2)) / 2;
      const my = (Y(d.y1) + Y(d.y2)) / 2;
      g.save();
      g.strokeStyle = penSoft(v.lines[v.last]!);
      g.lineWidth = lw * 2.6;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(X(d.x1) + (mx - X(d.x1)) * 0.3, Y(d.y1) + (my - Y(d.y1)) * 0.3);
      g.lineTo(X(d.x2) - (X(d.x2) - mx) * 0.3, Y(d.y2) - (Y(d.y2) - my) * 0.3);
      g.stroke();
      g.restore();
    }

    // Swipe in progress: a faint pencil line from the start dot to the finger, and a ring on the start dot.
    if (drag && viewer !== null) {
      const sx = X(drag.dx);
      const sy = Y(drag.dy);
      if (hover < 0) penLine(g, sx, sy, drag.px, drag.py, { color: penColor(viewer), width: lw * 0.8, alpha: 0.25, wobble: 0 });
      g.save();
      g.strokeStyle = penSoft(viewer);
      g.lineWidth = lw * 1.6;
      g.beginPath();
      g.arc(sx, sy, Math.max(8, cell * 0.16), 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    // Dots on top.
    const dr = Math.max(2.6, Math.min(5.5, cell * 0.075));
    for (let y = 0; y <= v.rows; y++) for (let x = 0; x <= v.cols; x++) inkDot(g, X(x), Y(y), dr, '#26262e', y * 31 + x);

    // Combo tag floating up from the last closed box.
    if (tag && now - tag.at < COMBO_MS) {
      const q = (now - tag.at) / COMBO_MS;
      g.save();
      g.globalAlpha = q < 0.7 ? 1 : 1 - (q - 0.7) / 0.3;
      g.fillStyle = '#c2410c';
      g.strokeStyle = '#fffef8';
      g.lineWidth = 4;
      g.lineJoin = 'round';
      g.font = `700 ${Math.round(Math.max(24, cell * 0.6))}px Caveat, ${HAND_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.translate(X(0) + tag.x * cell, Y(0) + tag.y * cell - q * cell * 0.5);
      g.rotate(-0.12);
      const s = q < 0.15 ? 0.6 + (q / 0.15) * 0.6 : 1.2 - Math.min(0.2, (q - 0.15) * 0.5);
      g.scale(s, s);
      g.strokeText(`×${tag.n}`, 0, 0);
      g.fillText(`×${tag.n}`, 0, 0);
      g.restore();
    }

    // Turn timer: a pencil bar under the board.
    if (v.turnMs > 0 && v.boxes.some((o) => o < 0)) {
      const left = Math.max(0, 1 - (performance.now() - turnSeenAt) / v.turnMs);
      const bw = cell * v.cols;
      const by = Y(v.rows) + 16;
      penLine(g, ox, by, ox + bw, by, { color: 'rgba(59,59,59,.18)', width: 4, wobble: 0 });
      if (left > 0) penLine(g, ox, by, ox + bw * left, by, { color: penColor(v.turn), width: 4, wobble: 0, alpha: left < 0.25 ? 0.9 : 0.6 });
    }
  };

  // ---- coach marks (first open; reopen with the ? button) ----
  const COACH_KEY = 'nb.dnb.coach';
  const COACH = ['Swipe from a dot to the next dot to draw a line.', 'Close a box to score it and go again.', "Don't draw the third side of a box: it hands the box to your opponent!"];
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
  coach.className = 'db-coach';
  coach.hidden = true;
  const helpBtn = document.createElement('button');
  helpBtn.className = 'db-help';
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
    txt.className = 'db-coach-text';
    txt.textContent = COACH[i]!;
    const row = document.createElement('div');
    row.className = 'db-coach-row';
    const dots = document.createElement('span');
    dots.textContent = `${i + 1} / ${COACH.length}`;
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
    row.append(dots, skip, next);
    coach.append(txt, row);
  };
  helpBtn.onclick = () => showCoach(0);
  if (!coachSeen()) showCoach(0);

  const pc = new PaperCanvas(wrap, draw, drawStatic);

  /** Nearest free line to a point, if close enough. */
  const hit = (px: number, py: number): number => {
    const v = view;
    if (!v) return -1;
    const { cell, ox, oy } = layout(pc.w, pc.h, v);
    let best = -1;
    let bestD = cell * 0.42;
    for (let l = 0; l < lineCount(v.cols, v.rows); l++) {
      if (v.lines[l] !== -1) continue;
      const d = lineDots(v.cols, v.rows, l);
      const mx = ox + ((d.x1 + d.x2) / 2) * cell;
      const my = oy + ((d.y1 + d.y2) / 2) * cell;
      // Distance measured more loosely along the line than across it.
      const horiz = d.y1 === d.y2;
      const dx = (px - mx) / (horiz ? 1.25 : 1);
      const dy = (py - my) / (horiz ? 1 : 1.25);
      const dist = Math.hypot(dx, dy);
      if (dist < bestD) {
        bestD = dist;
        best = l;
      }
    }
    return best;
  };

  /** Swipe from one dot to a neighbouring dot to draw the line between them (the natural pen gesture).
   *  Mouse users can also just click on a line. */
  let drag: { dx: number; dy: number; px: number; py: number; id: number } | null = null;

  const nearestDot = (px: number, py: number): { x: number; y: number } | null => {
    const v = view;
    if (!v) return null;
    const { cell, ox, oy } = layout(pc.w, pc.h, v);
    const x = Math.round((px - ox) / cell);
    const y = Math.round((py - oy) / cell);
    if (x < 0 || y < 0 || x > v.cols || y > v.rows) return null;
    return Math.hypot(px - (ox + x * cell), py - (oy + y * cell)) <= cell * 0.45 ? { x, y } : null;
  };

  /** Free line from the drag's start dot towards the pointer, once the swipe is long enough. */
  const dragLine = (): number => {
    const v = view;
    if (!v || !drag) return -1;
    const { cell, ox, oy } = layout(pc.w, pc.h, v);
    const ddx = (drag.px - (ox + drag.dx * cell)) / cell;
    const ddy = (drag.py - (oy + drag.dy * cell)) / cell;
    if (Math.max(Math.abs(ddx), Math.abs(ddy)) < 0.45) return -1;
    let x1 = drag.dx;
    let y1 = drag.dy;
    let l: number;
    if (Math.abs(ddx) >= Math.abs(ddy)) {
      if (ddx < 0) x1 -= 1;
      if (x1 < 0 || x1 >= v.cols) return -1;
      l = y1 * v.cols + x1;
    } else {
      if (ddy < 0) y1 -= 1;
      if (y1 < 0 || y1 >= v.rows) return -1;
      l = hCount(v.cols, v.rows) + y1 * (v.cols + 1) + x1;
    }
    return v.lines[l] === -1 ? l : -1;
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = pc.point(e);
    const dot = nearestDot(p.x, p.y);
    if (dot) {
      drag = { dx: dot.x, dy: dot.y, px: p.x, py: p.y, id: e.pointerId };
      try {
        pc.canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      hover = -1;
      pc.redraw();
      return;
    }
    // Mouse click right on a line still works; touch needs a swipe (a tap between dots does nothing).
    if (e.pointerType === 'mouse') {
      const l = hit(p.x, p.y);
      if (l >= 0) {
        hover = -1;
        ctx.act({ line: l });
      }
    }
  };
  const onMove = (e: PointerEvent) => {
    const p = pc.point(e);
    if (drag && e.pointerId === drag.id) {
      drag.px = p.x;
      drag.py = p.y;
      hover = canAct ? dragLine() : -1;
      pc.redraw();
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const l = canAct ? hit(p.x, p.y) : -1;
    if (l !== hover) {
      hover = l;
      pc.canvas.style.cursor = l >= 0 || (canAct && nearestDot(p.x, p.y)) ? 'pointer' : 'default';
      pc.redraw();
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const l = canAct ? dragLine() : -1;
    drag = null;
    hover = -1;
    pc.redraw();
    if (l >= 0) ctx.act({ line: l });
  };
  const onCancel = () => {
    drag = null;
    hover = -1;
    pc.redraw();
  };
  const onLeave = () => {
    if (drag) return;
    hover = -1;
    pc.redraw();
  };
  pc.canvas.addEventListener('pointerdown', onDown);
  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerup', onUp);
  pc.canvas.addEventListener('pointercancel', onCancel);
  pc.canvas.addEventListener('pointerleave', onLeave);

  const timerLoop = () => {
    timerRaf = 0;
    if (!view || view.turnMs <= 0 || view.boxes.every((o) => o >= 0)) return;
    pc.redraw();
    timerRaf = requestAnimationFrame(timerLoop);
  };

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const fresh = !prev || prev.cols !== v.cols || prev.rows !== v.rows || v.moves < prev.moves;
      if (fresh) {
        view = v;
        pc.invalidateStatic();
        lineAt.clear();
        boxAt.clear();
      }
      // Animate lines/boxes that are new since the last view (skip animation on the first paint).
      for (let l = 0; l < v.lines.length; l++) if (v.lines[l]! >= 0 && !lineAt.has(l)) lineAt.set(l, fresh ? 0 : now);
      for (let b = 0; b < v.boxes.length; b++) if (v.boxes[b]! >= 0 && !boxAt.has(b)) boxAt.set(b, fresh ? 0 : now + DRAW_MS * 0.6);
      if (fresh) {
        streak = 0;
        tag = null;
        winAt = 0;
      }
      let extra = 0;
      if (!fresh && prev && v.moves > prev.moves) {
        const closed = v.lastBoxes.length;
        if (closed > 0) {
          streak = prev.lastBoxes.length > 0 && prev.turn === v.turn ? streak + closed : closed;
          sounds.pen();
          sounds.claim(streak);
          if (v.lastBoxes.some((b) => ctx.localSeats.includes(v.boxes[b]!))) {
            try {
              navigator.vibrate?.(15);
            } catch {
              /* ignore */
            }
          }
          if (streak >= 2 && !REDUCED) {
            const lb = v.lastBoxes[v.lastBoxes.length - 1]!;
            tag = { n: streak, x: (lb % v.cols) + 0.5, y: Math.floor(lb / v.cols) + 0.5, at: now + DRAW_MS * 0.6 };
            extra = COMBO_MS;
          }
        } else {
          streak = 0;
          sounds.pen();
        }
        if (v.boxes.every((o) => o >= 0)) {
          winAt = now + HATCH_MS + 150;
          extra = Math.max(extra, HATCH_MS + 150 + v.boxes.length * WIN_STEP_MS + 500);
          setTimeout(() => sounds.win(), HATCH_MS + 150);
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
        hover = -1;
        drag = null;
      }
      pc.animate(DRAW_MS + HATCH_MS + POP_MS + 120 + extra);
      if (v.turnMs > 0 && !timerRaf) timerRaf = requestAnimationFrame(timerLoop);
    },
    destroy() {
      cancelAnimationFrame(timerRaf);
      coach.remove();
      helpBtn.remove();
      pc.destroy();
      wrap.remove();
    },
  };
}
