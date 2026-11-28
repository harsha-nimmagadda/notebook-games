/**
 * Ultimate Tic-Tac-Toe UI: pen-on-paper canvas renderer and touch/mouse interaction.
 */
import { PaperCanvas, progress } from '../../paper/canvas';
import { penLine, penSoft, penText, PENCIL, PENCIL_LIGHT } from '../../paper/pen';
import { drawGrid, drawMark, drawWinningLine } from '../tic-tac-toe/xo';
import type { GameUI, Seat, UICtx } from '../types';
import type { UTTTAction, UTTTSettings, UTTTView } from './engine';

const DRAW_MS = 200;
const BIG_MARK_MS = 320;
const MACRO_WIN_MS = 400;

export function createUI(ctx: UICtx<UTTTAction, UTTTSettings>): GameUI<UTTTView> {
  let view: UTTTView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hover: { board: number; cell: number } | null = null;

  const cellAt = new Map<number, number>();
  const boardAt = new Map<number, number>();
  let macroWinAt = 0;
  let prevMoves = -1;

  const wrap = document.createElement('div');
  wrap.className = 'uttt-wrap';
  wrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;position:relative;user-select:none;';
  ctx.mount.append(wrap);

  const layout = (w: number, h: number) => {
    const pad = Math.max(10, Math.min(w, h) * 0.035);
    const totalSize = Math.max(10, Math.min(w - pad * 2, h - pad * 2));
    const ox = (w - totalSize) / 2;
    const oy = (h - totalSize) / 2;
    const boardSize = totalSize / 3;
    const cellSize = boardSize / 3;
    return { totalSize, boardSize, cellSize, ox, oy };
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const { totalSize, boardSize, cellSize, ox, oy } = layout(w, h);
    const isOver = v.winner !== -1;

    // 1. Highlight allowed boards
    for (let b = 0; b < 9; b++) {
      const br = Math.floor(b / 3);
      const bc = b % 3;
      const bx = ox + bc * boardSize;
      const by = oy + br * boardSize;

      const isAllowed = !isOver && canAct && (v.activeBoard === -1 || v.activeBoard === b) && v.boards[b] === -1;
      if (isAllowed) {
        g.save();
        const activeColor = v.turn === 0 ? 'rgba(29, 78, 216, 0.12)' : 'rgba(211, 47, 47, 0.12)';
        g.fillStyle = activeColor;
        g.fillRect(bx + 4, by + 4, boardSize - 8, boardSize - 8);

        // Subtle pencil bracket / border around allowed board
        g.strokeStyle = v.turn === 0 ? 'rgba(29, 78, 216, 0.45)' : 'rgba(211, 47, 47, 0.45)';
        g.lineWidth = 1.8;
        g.strokeRect(bx + 4, by + 4, boardSize - 8, boardSize - 8);
        g.restore();
      }
    }

    // 2. Small board grids
    for (let b = 0; b < 9; b++) {
      const br = Math.floor(b / 3);
      const bc = b % 3;
      const bx = ox + bc * boardSize;
      const by = oy + br * boardSize;

      const isWon = v.boards[b] !== -1;
      drawGrid(g, bx + 5, by + 5, 3, 3, (boardSize - 10) / 3, {
        color: isWon ? 'rgba(59, 59, 59, 0.18)' : PENCIL_LIGHT,
        width: 1.4,
        wobble: 0.6,
        seed: b * 31,
      });
    }

    // 3. Macro 3x3 pencil grid lines
    const lw = Math.max(2.8, Math.min(5, totalSize * 0.012));
    // Vertical macro lines
    penLine(g, ox + boardSize, oy, ox + boardSize, oy + totalSize, { color: PENCIL, width: lw, wobble: 1.4, seed: 101 });
    penLine(g, ox + 2 * boardSize, oy, ox + 2 * boardSize, oy + totalSize, { color: PENCIL, width: lw, wobble: 1.4, seed: 102 });
    // Horizontal macro lines
    penLine(g, ox, oy + boardSize, ox + totalSize, oy + boardSize, { color: PENCIL, width: lw, wobble: 1.4, seed: 103 });
    penLine(g, ox, oy + 2 * boardSize, ox + totalSize, oy + 2 * boardSize, { color: PENCIL, width: lw, wobble: 1.4, seed: 104 });

    // 4. Hover preview
    if (canAct && viewer !== null && hover !== null && !isOver) {
      const { board, cell } = hover;
      const br = Math.floor(board / 3);
      const bc = board % 3;
      const cr = Math.floor(cell / 3);
      const cc = cell % 3;
      const cx = ox + bc * boardSize + (cc + 0.5) * cellSize;
      const cy = oy + br * boardSize + (cr + 0.5) * cellSize;
      drawMark(g, viewer, cx, cy, cellSize * 0.35, {
        alpha: 0.35,
        width: Math.max(2.2, cellSize * 0.08),
      });
    }

    // 5. Placed small marks
    for (let b = 0; b < 9; b++) {
      const br = Math.floor(b / 3);
      const bc = b % 3;
      const isWon = v.boards[b] !== -1;
      const markAlpha = isWon ? 0.3 : 1.0;

      for (let c = 0; c < 9; c++) {
        const idx = b * 9 + c;
        const mark = v.cells[idx]!;
        if (mark === -1) continue;

        const cr = Math.floor(c / 3);
        const cc = c % 3;
        const cx = ox + bc * boardSize + (cc + 0.5) * cellSize;
        const cy = oy + br * boardSize + (cr + 0.5) * cellSize;
        const p = progress(now, cellAt.get(idx) ?? 0, DRAW_MS);

        drawMark(g, mark as Seat, cx, cy, cellSize * 0.35, {
          progress: p,
          alpha: markAlpha,
          width: Math.max(2.2, Math.min(4, cellSize * 0.09)),
          seed: idx * 13,
        });
      }
    }

    // 6. Last move highlight indicator
    if (v.lastMove && !isOver) {
      const { board, cell } = v.lastMove;
      const br = Math.floor(board / 3);
      const bc = board % 3;
      const cr = Math.floor(cell / 3);
      const cc = cell % 3;
      const cx = ox + bc * boardSize + (cc + 0.5) * cellSize;
      const cy = oy + br * boardSize + (cr + 0.5) * cellSize;
      const mark = v.cells[board * 9 + cell]!;

      g.save();
      g.strokeStyle = mark >= 0 ? penSoft(mark) : 'rgba(59,59,59,0.2)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.arc(cx, cy, cellSize * 0.42, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    // 7. Won small boards: draw big mark over the board
    for (let b = 0; b < 9; b++) {
      const owner = v.boards[b]!;
      if (owner === -1) continue;

      const br = Math.floor(b / 3);
      const bc = b % 3;
      const cx = ox + (bc + 0.5) * boardSize;
      const cy = oy + (br + 0.5) * boardSize;
      const p = progress(now, boardAt.get(b) ?? 0, BIG_MARK_MS);

      if (owner === 0 || owner === 1) {
        // Draw winning line on small board if present
        const winLine = v.winLines[b];
        if (winLine && winLine.length === 3) {
          const c1 = winLine[0]!;
          const c3 = winLine[2]!;
          const x1 = ox + bc * boardSize + (c1 % 3 + 0.5) * cellSize;
          const y1 = oy + br * boardSize + (Math.floor(c1 / 3) + 0.5) * cellSize;
          const x2 = ox + bc * boardSize + (c3 % 3 + 0.5) * cellSize;
          const y2 = oy + br * boardSize + (Math.floor(c3 / 3) + 0.5) * cellSize;
          drawWinningLine(g, x1, y1, x2, y2, owner as Seat, {
            alpha: 0.4,
            width: Math.max(3, cellSize * 0.1),
          });
        }

        // Big X or O
        drawMark(g, owner as Seat, cx, cy, boardSize * 0.38, {
          progress: p,
          width: Math.max(5, Math.min(9, boardSize * 0.08)),
          wobble: 1.8,
          seed: b * 77 + 500,
        });
      } else if (owner === 2) {
        // Tied/full small board: pencil dash
        penText(g, '–', cx, cy, {
          size: boardSize * 0.6,
          color: PENCIL,
          alpha: 0.65,
        });
      }
    }

    // 8. Overall game winning line
    if (v.winningBoards && v.winningBoards.length === 3 && (v.winner === 0 || v.winner === 1)) {
      const b1 = v.winningBoards[0]!;
      const b3 = v.winningBoards[2]!;
      const x1 = ox + (b1 % 3 + 0.5) * boardSize;
      const y1 = oy + (Math.floor(b1 / 3) + 0.5) * boardSize;
      const x2 = ox + (b3 % 3 + 0.5) * boardSize;
      const y2 = oy + (Math.floor(b3 / 3) + 0.5) * boardSize;
      const p = progress(now, macroWinAt, MACRO_WIN_MS);

      drawWinningLine(g, x1, y1, x2, y2, v.winner as Seat, {
        progress: p,
        width: Math.max(7, Math.min(13, totalSize * 0.03)),
        wobble: 2.5,
        seed: 888,
        alpha: 0.95,
      });
    }
  };

  const pc = new PaperCanvas(wrap, draw);

  const hitCell = (px: number, py: number): { board: number; cell: number } | null => {
    const v = view;
    if (!v) return null;
    const { totalSize, boardSize, cellSize, ox, oy } = layout(pc.w, pc.h);

    if (px < ox || px >= ox + totalSize || py < oy || py >= oy + totalSize) return null;

    const bc = Math.floor((px - ox) / boardSize);
    const br = Math.floor((py - oy) / boardSize);
    if (bc < 0 || bc > 2 || br < 0 || br > 2) return null;
    const board = br * 3 + bc;

    // Check if board is allowed
    if (v.boards[board] !== -1) return null;
    if (v.activeBoard !== -1 && v.activeBoard !== board) return null;

    const subX = px - (ox + bc * boardSize);
    const subY = py - (oy + br * boardSize);
    const cc = Math.floor(subX / cellSize);
    const cr = Math.floor(subY / cellSize);
    if (cc < 0 || cc > 2 || cr < 0 || cr > 2) return null;
    const cell = cr * 3 + cc;

    if (v.cells[board * 9 + cell] !== -1) return null;
    return { board, cell };
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const p = pc.point(e);
    const hCell = canAct && view && view.winner === -1 ? hitCell(p.x, p.y) : null;
    const changed =
      (hCell === null && hover !== null) ||
      (hCell !== null && hover === null) ||
      (hCell !== null && hover !== null && (hCell.board !== hover.board || hCell.cell !== hover.cell));

    if (changed) {
      hover = hCell;
      pc.canvas.style.cursor = hCell !== null ? 'pointer' : 'default';
      pc.redraw();
    }
  };

  const onLeave = () => {
    hover = null;
    pc.redraw();
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || view.winner !== -1) return;
    const p = pc.point(e);
    const target = hitCell(p.x, p.y);
    if (!target) return;

    hover = null;
    ctx.act(target);
  };

  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerleave', onLeave);
  pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const isNewGame = !prev || v.moves < prev.moves;

      if (isNewGame) {
        cellAt.clear();
        boardAt.clear();
        macroWinAt = 0;
      }

      // Track newly placed marks
      for (let i = 0; i < v.cells.length; i++) {
        if (v.cells[i] !== -1 && !cellAt.has(i)) {
          cellAt.set(i, isNewGame && v.moves === 0 ? 0 : now);
        }
      }

      // Track newly claimed boards
      let newSmallWin = false;
      for (let b = 0; b < 9; b++) {
        if (v.boards[b] !== -1 && !boardAt.has(b)) {
          boardAt.set(b, isNewGame && v.moves === 0 ? 0 : now);
          newSmallWin = true;
        }
      }

      // Macro winning line
      if (v.winningBoards && (!prev || !prev.winningBoards)) {
        macroWinAt = now;
      }

      // Audio cues
      if (prev && v.moves > prevMoves) {
        if (v.winningBoards || newSmallWin) {
          ctx.sound('claim');
        } else {
          ctx.sound('pen');
        }
      }
      prevMoves = v.moves;

      view = v;
      viewer = who;
      canAct = act;
      if (!act) hover = null;

      pc.animate(DRAW_MS + BIG_MARK_MS + 100);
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
