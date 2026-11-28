/**
 * Tic-Tac-Toe UI: pen-on-paper canvas renderer and touch/mouse interaction.
 */
import { PaperCanvas, progress } from '../../paper/canvas';
import { penText, PENCIL } from '../../paper/pen';
import type { GameUI, Seat, UICtx } from '../types';
import { isMatchOver, type TTTAction, type TTTSettings, type TTTView } from './engine';
import { drawGrid, drawMark, drawWinningLine } from './xo';

const DRAW_MS = 200;
const WIN_LINE_MS = 280;

export function createUI(ctx: UICtx<TTTAction, TTTSettings>): GameUI<TTTView> {
  let view: TTTView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hover = -1;

  /** Timestamp when each cell's mark was placed. */
  const cellAt = new Map<number, number>();
  let winLineAt = 0;
  let prevRound = -1;
  let prevMoves = -1;

  const wrap = document.createElement('div');
  wrap.className = 'ttt-wrap';
  wrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;position:relative;user-select:none;';
  ctx.mount.append(wrap);

  const layout = (w: number, h: number, v: TTTView) => {
    const pad = Math.max(16, Math.min(w, h) * 0.05);
    const bottomBar = v.roundOver && !isMatchOver(v) ? 36 : 12;
    const boardPx = Math.max(10, Math.min(w - pad * 2, h - pad * 2 - bottomBar));
    const cellSize = boardPx / v.size;
    const ox = (w - cellSize * v.size) / 2;
    const oy = (h - bottomBar - cellSize * v.size) / 2;
    return { boardPx, cellSize, ox, oy };
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const { boardPx, cellSize, ox, oy } = layout(w, h, v);

    // 1. Grid
    drawGrid(g, ox, oy, v.size, v.size, cellSize, {
      color: PENCIL,
      width: Math.max(2, Math.min(4, cellSize * 0.05)),
      wobble: 1.2,
    });

    // 2. Hover preview
    if (canAct && viewer !== null && hover >= 0 && !v.roundOver && v.board[hover] === -1) {
      const hr = Math.floor(hover / v.size);
      const hc = hover % v.size;
      const cx = ox + (hc + 0.5) * cellSize;
      const cy = oy + (hr + 0.5) * cellSize;
      drawMark(g, viewer, cx, cy, cellSize * 0.36, {
        alpha: 0.32,
        width: Math.max(2.4, cellSize * 0.08),
      });
    }

    // 3. Placed marks
    for (let c = 0; c < v.board.length; c++) {
      const mark = v.board[c]!;
      if (mark === -1) continue;
      const r = Math.floor(c / v.size);
      const col = c % v.size;
      const cx = ox + (col + 0.5) * cellSize;
      const cy = oy + (r + 0.5) * cellSize;
      const p = progress(now, cellAt.get(c) ?? 0, DRAW_MS);
      drawMark(g, mark as Seat, cx, cy, cellSize * 0.36, {
        progress: p,
        width: Math.max(2.4, Math.min(5, cellSize * 0.09)),
      });
    }

    // 4. Winning line strike-through
    if (v.winningLine && v.winningLine.length > 0 && v.roundWinner !== null) {
      const first = v.winningLine[0]!;
      const last = v.winningLine[v.winningLine.length - 1]!;
      const r1 = Math.floor(first / v.size);
      const c1 = first % v.size;
      const r2 = Math.floor(last / v.size);
      const c2 = last % v.size;

      const x1 = ox + (c1 + 0.5) * cellSize;
      const y1 = oy + (r1 + 0.5) * cellSize;
      const x2 = ox + (c2 + 0.5) * cellSize;
      const y2 = oy + (r2 + 0.5) * cellSize;

      const p = progress(now, winLineAt, WIN_LINE_MS);
      drawWinningLine(g, x1, y1, x2, y2, v.roundWinner, {
        progress: p,
        width: Math.max(4, Math.min(7, cellSize * 0.12)),
      });
    }

    // 5. Next round prompt if round is over but match continues
    if (v.roundOver && !isMatchOver(v)) {
      const promptY = oy + boardPx + 24;
      penText(g, 'Tap to continue to next round →', w / 2, promptY, {
        size: Math.max(16, Math.min(20, w * 0.05)),
        color: PENCIL,
        align: 'center',
      });
    }
  };

  const pc = new PaperCanvas(wrap, draw);

  const hitCell = (px: number, py: number): number => {
    const v = view;
    if (!v) return -1;
    const { cellSize, ox, oy, boardPx } = layout(pc.w, pc.h, v);
    if (px < ox || px >= ox + boardPx || py < oy || py >= oy + boardPx) return -1;

    const col = Math.floor((px - ox) / cellSize);
    const row = Math.floor((py - oy) / cellSize);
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

    // If round is over and canAct, clicking anywhere advances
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

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const isNewGame = !prev || prev.size !== v.size || v.round !== prevRound;

      if (isNewGame) {
        cellAt.clear();
        winLineAt = 0;
        prevRound = v.round;
      }

      // Record newly placed cells
      for (let c = 0; c < v.board.length; c++) {
        if (v.board[c] !== -1 && !cellAt.has(c)) {
          cellAt.set(c, isNewGame && v.moves === 0 ? 0 : now);
        }
      }

      // Winning line animation
      if (v.winningLine && (!prev || !prev.winningLine)) {
        winLineAt = now;
      }

      // Audio cues
      if (prev && v.moves > prevMoves) {
        if (v.winningLine) {
          ctx.sound('claim');
        } else if (!v.roundOver) {
          ctx.sound('pen');
        }
      }
      prevMoves = v.moves;

      view = v;
      viewer = who;
      canAct = act;
      if (!act) hover = -1;

      pc.animate(DRAW_MS + WIN_LINE_MS + 100);
    },
    destroy() {
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      pc.canvas.removeEventListener('pointerdown', onDown);
      pc.destroy();
      wrap.remove();
    },
  };
}
