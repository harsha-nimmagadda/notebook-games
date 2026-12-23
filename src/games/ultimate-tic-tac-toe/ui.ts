/**
 * Ultimate Tic-Tac-Toe UI: squared maths paper, sharp pencil grids, coloured-pencil marks,
 * sweeping hatching on won boards, grey scribbles on draws, and red-pencil dashed targets.
 */
import { PaperCanvas, progress } from '../../paper/canvas';
import { HAND_FONT, penColor, penSoft } from '../../paper/pen';
import { graphPaper, rng } from '../_classics/paper';
import {
  GRAPHITE,
  RED_PENCIL,
  pencilArrow,
  pencilCircle,
  pencilCross,
  pencilDashedRect,
  pencilGrid,
  pencilHatch,
  pencilLine,
  pencilScribble,
  type PencilOpts,
} from '../_classics/pencil';
import type { GameUI, Seat, UICtx } from '../types';
import { check3x3Win, isBoardFull, type UTTTAction, type UTTTSettings, type UTTTView } from './engine';
import { sounds } from './sounds';

const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const DRAW_MS = REDUCED ? 0 : 220;
const HATCH_MS = REDUCED ? 0 : 340;
const BIG_MARK_MS = REDUCED ? 0 : 300;
const MACRO_WIN_MS = REDUCED ? 0 : 400;
const SHAKE_MS = REDUCED ? 0 : 260;
const ZOOM_MS = REDUCED ? 0 : 340;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

const BOARD_NAMES = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
] as const;

interface Cam {
  wx: number;
  wy: number;
  scale: number;
}

function drawPencilMark(
  g: CanvasRenderingContext2D,
  seat: Seat,
  cx: number,
  cy: number,
  r: number,
  o: PencilOpts = {},
): void {
  const color = o.color ?? penColor(seat);
  if (seat === 0) pencilCross(g, cx, cy, r, { ...o, color });
  else pencilCircle(g, cx, cy, r, { ...o, color });
}

function computeDestination(
  v: UTTTView,
  seat: Seat,
  board: number,
  cell: number,
): { destBoard: number; endsGame: boolean } {
  const small = v.cells.slice(board * 9, board * 9 + 9);
  small[cell] = seat;
  const smallWin = check3x3Win(small);
  const boardAfter = smallWin ? seat : isBoardFull(small, 0) ? 2 : -1;
  let endsGame = false;
  if (boardAfter !== -1) {
    const boardsAfter = v.boards.slice();
    boardsAfter[board] = boardAfter;
    if (check3x3Win(boardsAfter) || boardsAfter.every((b) => b !== -1)) {
      endsGame = true;
    }
  }
  const destStatus = cell === board && boardAfter !== -1 ? boardAfter : v.boards[cell]!;
  return { destBoard: destStatus === -1 ? cell : -1, endsGame };
}

export function createUI(ctx: UICtx<UTTTAction, UTTTSettings>): GameUI<UTTTView> {
  let view: UTTTView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hover: { board: number; cell: number } | null = null;
  let touchPress: { id: number; start: { board: number; cell: number }; active: boolean } | null = null;

  const cellAt = new Map<number, number>();
  const boardAt = new Map<number, number>();
  const timers: number[] = [];
  let macroWinAt = 0;
  let shakeAt = 0;
  let prevMoves = -1;
  let manualFull = false;
  let lastW = 0;
  let lastH = 0;
  let camFrom: Cam = { wx: 0, wy: 0, scale: 1 };
  let camTo: Cam = { wx: 0, wy: 0, scale: 1 };
  let camAt = 0;
  let miniRect: { x: number; y: number; s: number } | null = null;

  const wrap = document.createElement('div');
  wrap.className = 'uttt-wrap';
  wrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;position:relative;user-select:none;';
  ctx.mount.append(wrap);

  const zoomBtn = document.createElement('button');
  zoomBtn.className = 'uttt-zoom-btn';
  zoomBtn.type = 'button';
  zoomBtn.hidden = true;
  wrap.append(zoomBtn);

  const layout = (w: number, h: number) => {
    const pad = Math.max(14, Math.min(w, h) * 0.045);
    const totalSize = Math.max(10, Math.min(w - pad * 2, h - pad * 2));
    const ox = (w - totalSize) / 2;
    const oy = (h - totalSize) / 2;
    const boardSize = totalSize / 3;
    const cellSize = boardSize / 3;
    return { totalSize, boardSize, cellSize, ox, oy };
  };

  const paperRect = (w: number, h: number) => {
    const m = Math.max(6, Math.min(14, Math.min(w, h) * 0.024));
    return { x: m, y: m, w: Math.max(10, w - m * 2), h: Math.max(10, h - m * 2) };
  };

  const isPhoneLayout = (w: number, h: number) => layout(w, h).cellSize < 44;

  const canZoomBoard = (w: number, h: number, v: UTTTView | null): boolean =>
    !!v && v.winner === -1 && isPhoneLayout(w, h) && v.activeBoard >= 0 && v.activeBoard <= 8 && v.boards[v.activeBoard] === -1;

  const targetCam = (w: number, h: number, v: UTTTView | null): Cam => {
    const base: Cam = { wx: w / 2, wy: h / 2, scale: 1 };
    if (!canZoomBoard(w, h, v) || manualFull || !v) return base;
    const { boardSize, cellSize, ox, oy } = layout(w, h);
    const landscape = w > h * 1.15;
    const availW = landscape ? w - 108 : w - 24;
    const availH = landscape ? h - 20 : h - 104;
    const minScale = 44 / Math.max(1, cellSize);
    const fitScale = (Math.min(availW, availH) * 0.92) / Math.max(1, boardSize);
    const scale = Math.max(minScale, Math.min(2.65, fitScale));
    const ax = landscape ? (96 + w) / 2 : w / 2;
    const ay = landscape ? h / 2 : (90 + h) / 2;
    const b = v.activeBoard;
    const bc = b % 3;
    const br = Math.floor(b / 3);
    const bx = ox + (bc + 0.5) * boardSize;
    const by = oy + (br + 0.5) * boardSize;
    return {
      wx: bx - (ax - w / 2) / scale,
      wy: by - (ay - h / 2) / scale,
      scale,
    };
  };

  const camAtTime = (now: number): Cam => {
    if (ZOOM_MS <= 0 || camAt <= 0 || now >= camAt + ZOOM_MS) return camTo;
    const t = easeInOut(clamp01((now - camAt) / ZOOM_MS));
    return {
      wx: camFrom.wx + (camTo.wx - camFrom.wx) * t,
      wy: camFrom.wy + (camTo.wy - camFrom.wy) * t,
      scale: camFrom.scale + (camTo.scale - camFrom.scale) * t,
    };
  };

  const syncZoomBtn = (w: number, h: number) => {
    const show = canZoomBoard(w, h, view);
    zoomBtn.hidden = !show;
    if (!show) return;
    zoomBtn.textContent = manualFull ? 'Zoom board' : 'Full view';
    zoomBtn.classList.toggle('in-full', manualFull);
  };

  const easeToTarget = (now: number) => {
    if (pc.w <= 1 || pc.h <= 1) return;
    const next = targetCam(pc.w, pc.h, view);
    const cur = camAtTime(now);
    const same =
      Math.abs(cur.wx - next.wx) < 0.5 && Math.abs(cur.wy - next.wy) < 0.5 && Math.abs(cur.scale - next.scale) < 0.005;
    if (same) {
      camFrom = next;
      camTo = next;
      camAt = 0;
    } else {
      camFrom = cur;
      camTo = next;
      camAt = now;
      if (ZOOM_MS > 0) pc.animate(ZOOM_MS + 30);
    }
    syncZoomBtn(pc.w, pc.h);
  };

  zoomBtn.onclick = () => {
    if (!canZoomBoard(pc.w, pc.h, view)) return;
    manualFull = !manualFull;
    hover = null;
    touchPress = null;
    easeToTarget(performance.now());
    pc.redraw();
  };

  // Static layer: warm desk surface + squared maths paper sheet with grain and desk shadow.
  const drawStatic = (g: CanvasRenderingContext2D, w: number, h: number) => {
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#d8c7a8');
    bg.addColorStop(1, '#c7b28b');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const rnd = rng(77);
    g.lineWidth = 1;
    for (let i = 0; i < 36; i++) {
      g.strokeStyle = rnd() < 0.5 ? 'rgba(110,85,45,.07)' : 'rgba(255,255,255,.08)';
      const y = rnd() * h;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(w * 0.3, y + rnd() * 8 - 4, w * 0.7, y + rnd() * 8 - 4, w, y + rnd() * 6 - 3);
      g.stroke();
    }
    const { cellSize } = layout(w, h);
    const step = Math.max(10, Math.min(20, cellSize / 2));
    graphPaper(g, paperRect(w, h), step, 17);
  };

  const drawMiniMap = (
    g: CanvasRenderingContext2D,
    v: UTTTView,
    w: number,
    h: number,
    destHint: { destBoard: number; endsGame: boolean } | null,
  ) => {
    const landscape = w > h * 1.15;
    const ms = landscape ? 66 : 74;
    const mx = 10;
    const my = 10;
    miniRect = { x: mx, y: my, s: ms };

    g.save();
    // Paper card backing
    g.fillStyle = 'rgba(251, 248, 238, 0.94)';
    g.strokeStyle = 'rgba(46, 46, 54, 0.5)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.roundRect(mx, my, ms, ms, 4);
    g.fill();
    g.stroke();

    const pad = 5;
    const inner = ms - pad * 2;
    const bs = inner / 3;
    const cs = bs / 3;
    const ox = mx + pad;
    const oy = my + pad;

    // Won/drawn small boards + mini cell dots
    for (let b = 0; b < 9; b++) {
      const bx = ox + (b % 3) * bs;
      const by = oy + Math.floor(b / 3) * bs;
      const owner = v.boards[b]!;
      if (owner === 0 || owner === 1) {
        g.fillStyle = penSoft(owner);
        g.fillRect(bx + 1, by + 1, bs - 2, bs - 2);
        const cx = bx + bs / 2;
        const cy = by + bs / 2;
        const r = bs * 0.28;
        g.strokeStyle = penColor(owner);
        g.lineWidth = 2;
        g.lineCap = 'round';
        g.beginPath();
        if (owner === 0) {
          g.moveTo(cx - r, cy - r);
          g.lineTo(cx + r, cy + r);
          g.moveTo(cx + r, cy - r);
          g.lineTo(cx - r, cy + r);
        } else {
          g.arc(cx, cy, r, 0, Math.PI * 2);
        }
        g.stroke();
      } else if (owner === 2) {
        g.fillStyle = 'rgba(90, 90, 100, 0.22)';
        g.fillRect(bx + 1, by + 1, bs - 2, bs - 2);
      } else {
        // Tiny cell dots so player can read open boards
        for (let c = 0; c < 9; c++) {
          const mk = v.cells[b * 9 + c]!;
          if (mk < 0) continue;
          g.fillStyle = penColor(mk);
          g.beginPath();
          g.arc(bx + ((c % 3) + 0.5) * cs, by + (Math.floor(c / 3) + 0.5) * cs, Math.max(1.2, cs * 0.24), 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // Mini macro grid
    g.strokeStyle = GRAPHITE;
    g.lineWidth = 1.4;
    g.beginPath();
    for (let k = 1; k < 3; k++) {
      g.moveTo(ox + k * bs, oy);
      g.lineTo(ox + k * bs, oy + inner);
      g.moveTo(ox, oy + k * bs);
      g.lineTo(ox + inner, oy + k * bs);
    }
    g.stroke();

    // Active board outline on mini-map
    if (v.winner === -1 && v.activeBoard >= 0 && v.activeBoard <= 8 && v.boards[v.activeBoard] === -1) {
      const ab = v.activeBoard;
      g.strokeStyle = RED_PENCIL;
      g.lineWidth = 1.8;
      g.setLineDash([3, 2]);
      g.strokeRect(ox + (ab % 3) * bs + 1.5, oy + Math.floor(ab / 3) * bs + 1.5, bs - 3, bs - 3);
      g.setLineDash([]);
    }

    // Destination hint on mini-map
    if (destHint && !destHint.endsGame && hover) {
      if (destHint.destBoard >= 0) {
        const db = destHint.destBoard;
        const dx = ox + (db % 3) * bs;
        const dy = oy + Math.floor(db / 3) * bs;
        g.fillStyle = 'rgba(224, 36, 94, 0.24)';
        g.fillRect(dx + 1, dy + 1, bs - 2, bs - 2);
        g.strokeStyle = RED_PENCIL;
        g.lineWidth = 1.8;
        g.strokeRect(dx + 1, dy + 1, bs - 2, bs - 2);
        if (db !== hover.board) {
          const sx = ox + (hover.board % 3 + 0.5) * bs;
          const sy = oy + (Math.floor(hover.board / 3) + 0.5) * bs;
          const tx = dx + bs / 2;
          const ty = dy + bs / 2;
          g.strokeStyle = RED_PENCIL;
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(sx, sy);
          g.lineTo(tx, ty);
          g.stroke();
        }
      } else {
        g.fillStyle = RED_PENCIL;
        g.font = `700 10px Caveat, ${HAND_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'top';
        g.fillText('anywhere!', mx + ms / 2, my + ms + 2);
      }
    }

    g.restore();
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    if (lastW !== w || lastH !== h) {
      lastW = w;
      lastH = h;
      const synced = targetCam(w, h, v);
      camFrom = synced;
      camTo = synced;
      camAt = 0;
      syncZoomBtn(w, h);
    }

    const { totalSize, boardSize, cellSize, ox, oy } = layout(w, h);
    const isOver = v.winner !== -1;
    const cam = camAtTime(now);
    const isZoomed = cam.scale > 1.03;

    let shaken = false;
    if (SHAKE_MS > 0 && shakeAt > 0) {
      const st = now - shakeAt;
      if (st >= 0 && st < SHAKE_MS) {
        const decay = 1 - st / SHAKE_MS;
        g.save();
        g.translate(Math.sin(st * 0.14) * 3.5 * decay, Math.cos(st * 0.19) * 2.5 * decay);
        shaken = true;
      }
    }

    const pr = paperRect(w, h);
    let camSaved = false;
    if (isZoomed) {
      g.save();
      g.beginPath();
      g.rect(pr.x + 1, pr.y + 1, pr.w - 2, pr.h - 2);
      g.clip();
      g.translate(w / 2, h / 2);
      g.scale(cam.scale, cam.scale);
      g.translate(-cam.wx, -cam.wy);
      camSaved = true;
    }

    // 1. Small board fine pencil grids
    const subPad = Math.max(4, boardSize * 0.055);
    const subCell = (boardSize - subPad * 2) / 3;
    const fineW = Math.max(1.0, Math.min(1.8, cellSize * 0.042));
    for (let b = 0; b < 9; b++) {
      const br = Math.floor(b / 3);
      const bc = b % 3;
      const bx = ox + bc * boardSize;
      const by = oy + br * boardSize;
      const isFinished = v.boards[b] !== -1;
      pencilGrid(g, bx + subPad, by + subPad, 3, 3, subCell, {
        color: isFinished ? 'rgba(46, 46, 54, 0.22)' : 'rgba(46, 46, 54, 0.56)',
        width: fineW,
        wobble: 0.55,
        seed: b * 31 + 7,
      });
    }

    // 2. Heavy macro 3x3 pencil grid lines
    const lw = Math.max(3.0, Math.min(5.5, totalSize * 0.013));
    const ext = Math.max(3, totalSize * 0.015);
    pencilLine(g, ox + boardSize, oy - ext, ox + boardSize, oy + totalSize + ext, {
      color: GRAPHITE,
      width: lw,
      wobble: 1.2,
      seed: 101,
    });
    pencilLine(g, ox + 2 * boardSize, oy - ext, ox + 2 * boardSize, oy + totalSize + ext, {
      color: GRAPHITE,
      width: lw,
      wobble: 1.2,
      seed: 102,
    });
    pencilLine(g, ox - ext, oy + boardSize, ox + totalSize + ext, oy + boardSize, {
      color: GRAPHITE,
      width: lw,
      wobble: 1.2,
      seed: 103,
    });
    pencilLine(g, ox - ext, oy + 2 * boardSize, ox + totalSize + ext, oy + 2 * boardSize, {
      color: GRAPHITE,
      width: lw,
      wobble: 1.2,
      seed: 104,
    });

    // 3. Allowed board(s): red-pencil dashed outline
    if (!isOver) {
      const targetPad = Math.max(3, boardSize * 0.036);
      const isSingle = v.activeBoard !== -1 && v.boards[v.activeBoard] === -1;
      for (let b = 0; b < 9; b++) {
        const isAllowed = (v.activeBoard === -1 || v.activeBoard === b) && v.boards[b] === -1;
        if (!isAllowed) continue;
        const br = Math.floor(b / 3);
        const bc = b % 3;
        const r = {
          x: ox + bc * boardSize + targetPad,
          y: oy + br * boardSize + targetPad,
          w: boardSize - targetPad * 2,
          h: boardSize - targetPad * 2,
        };
        if (canAct) {
          g.save();
          g.fillStyle = isSingle ? 'rgba(224, 36, 94, 0.05)' : 'rgba(224, 36, 94, 0.025)';
          g.fillRect(r.x, r.y, r.w, r.h);
          g.restore();
        }
        pencilDashedRect(g, r, {
          color: RED_PENCIL,
          width: isSingle ? 2.4 : 1.7,
          dash: isSingle ? [8, 5] : [6, 6],
          alpha: canAct ? (isSingle ? 0.94 : 0.72) : 0.42,
          seed: b * 23 + 301,
        });
      }
    }

    // 4. Hover preview (coloured pencil)
    if (canAct && viewer !== null && hover !== null && !isOver) {
      const { board, cell } = hover;
      const br = Math.floor(board / 3);
      const bc = board % 3;
      const cr = Math.floor(cell / 3);
      const cc = cell % 3;
      const cx = ox + bc * boardSize + (cc + 0.5) * cellSize;
      const cy = oy + br * boardSize + (cr + 0.5) * cellSize;
      drawPencilMark(g, viewer, cx, cy, cellSize * 0.34, {
        alpha: 0.36,
        width: Math.max(2.0, cellSize * 0.085),
        seed: (board * 9 + cell) * 13,
      });
    }

    // 5. Placed small marks (coloured pencil, drawn on stroke by stroke)
    const smallMarkW = Math.max(2.0, Math.min(4.0, cellSize * 0.088));
    for (let b = 0; b < 9; b++) {
      const br = Math.floor(b / 3);
      const bc = b % 3;
      const isFinished = v.boards[b] !== -1;
      const markAlpha = isFinished ? 0.32 : 1.0;

      for (let c = 0; c < 9; c++) {
        const idx = b * 9 + c;
        const mark = v.cells[idx]!;
        if (mark === -1) continue;

        const cr = Math.floor(c / 3);
        const cc = c % 3;
        const cx = ox + bc * boardSize + (cc + 0.5) * cellSize;
        const cy = oy + br * boardSize + (cr + 0.5) * cellSize;
        const p = progress(now, cellAt.get(idx) ?? 0, DRAW_MS);

        drawPencilMark(g, mark as Seat, cx, cy, cellSize * 0.34, {
          progress: p,
          alpha: markAlpha,
          width: smallMarkW,
          seed: idx * 13 + 5,
        });
      }
    }

    // 6. Last move subtle ring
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
      g.strokeStyle = mark >= 0 ? penSoft(mark) : 'rgba(59,59,59,0.22)';
      g.lineWidth = 2.2;
      g.beginPath();
      g.arc(cx, cy, cellSize * 0.42, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    // 7. Finished small boards: coloured-pencil hatching + big X/O, or grey scribble for draw
    for (let b = 0; b < 9; b++) {
      const owner = v.boards[b]!;
      if (owner === -1) continue;

      const br = Math.floor(b / 3);
      const bc = b % 3;
      const bx = ox + bc * boardSize;
      const by = oy + br * boardSize;
      const cx = bx + boardSize * 0.5;
      const cy = by + boardSize * 0.5;
      const started = boardAt.get(b) ?? 0;
      const hatchP = progress(now, started, HATCH_MS);
      const bigP = progress(now, started + HATCH_MS * 0.35, BIG_MARK_MS);

      if (owner === 0 || owner === 1) {
        pencilHatch(
          g,
          { x: bx + 3, y: by + 3, w: boardSize - 6, h: boardSize - 6 },
          {
            color: penColor(owner),
            seed: b * 43 + owner + 1,
            progress: hatchP,
            dir: owner === 0 ? 1 : -1,
            alpha: 0.36,
          },
        );

        const winLine = v.winLines[b];
        if (winLine && winLine.length === 3) {
          const c1 = winLine[0]!;
          const c3 = winLine[2]!;
          const x1 = bx + ((c1 % 3) + 0.5) * cellSize;
          const y1 = by + (Math.floor(c1 / 3) + 0.5) * cellSize;
          const x2 = bx + ((c3 % 3) + 0.5) * cellSize;
          const y2 = by + (Math.floor(c3 / 3) + 0.5) * cellSize;
          pencilLine(g, x1, y1, x2, y2, {
            color: penColor(owner),
            alpha: 0.4,
            width: Math.max(2.6, cellSize * 0.095),
            progress: hatchP,
            seed: b * 17 + 9,
          });
        }

        drawPencilMark(g, owner as Seat, cx, cy, boardSize * 0.37, {
          progress: bigP,
          width: Math.max(4.5, Math.min(8.5, boardSize * 0.075)),
          wobble: 1.5,
          seed: b * 77 + 500,
        });
      } else if (owner === 2) {
        pencilScribble(
          g,
          { x: bx + 4, y: by + 4, w: boardSize - 8, h: boardSize - 8 },
          {
            seed: b * 59 + 11,
            progress: hatchP,
            alpha: 0.5,
          },
        );
      }
    }

    // 8. Destination hint: red-pencil arrow to target board, or "anywhere!" note
    let destHint: { destBoard: number; endsGame: boolean } | null = null;
    if (canAct && viewer !== null && hover !== null && !isOver) {
      const { board, cell } = hover;
      destHint = computeDestination(v, viewer, board, cell);
      const { destBoard, endsGame } = destHint;
      if (!endsGame) {
        const br = Math.floor(board / 3);
        const bc = board % 3;
        const cr = Math.floor(cell / 3);
        const cc = cell % 3;
        const cx = ox + bc * boardSize + (cc + 0.5) * cellSize;
        const cy = oy + br * boardSize + (cr + 0.5) * cellSize;
        const arrowW = Math.max(2.0, totalSize * 0.006);

        if (destBoard >= 0) {
          const dbr = Math.floor(destBoard / 3);
          const dbc = destBoard % 3;
          const dPad = Math.max(3, boardSize * 0.036);
          const dr = {
            x: ox + dbc * boardSize + dPad,
            y: oy + dbr * boardSize + dPad,
            w: boardSize - dPad * 2,
            h: boardSize - dPad * 2,
          };
          g.save();
          g.fillStyle = 'rgba(224, 36, 94, 0.075)';
          g.fillRect(dr.x, dr.y, dr.w, dr.h);
          g.restore();
          pencilDashedRect(g, dr, {
            color: RED_PENCIL,
            width: 2.5,
            dash: [7, 4],
            alpha: 0.95,
            seed: destBoard * 29 + 411,
          });

          const tx = ox + (dbc + 0.5) * boardSize;
          const ty = oy + (dbr + 0.5) * boardSize;
          if (destBoard !== board) {
            const dx = tx - cx;
            const dy = ty - cy;
            const len = Math.hypot(dx, dy) || 1;
            const ux = dx / len;
            const uy = dy / len;
            const startOff = cellSize * 0.28;
            if (isZoomed) {
              // When zoomed in, keep arrow & label readable inside the zoomed viewport.
              const arrowLen = Math.min(len - startOff, boardSize * 0.45);
              const ex = cx + ux * (startOff + arrowLen);
              const ey = cy + uy * (startOff + arrowLen);
              pencilArrow(g, cx + ux * startOff, cy + uy * startOff, ex, ey, {
                color: RED_PENCIL,
                width: arrowW * 0.85,
                alpha: 0.92,
                seed: board * 9 + cell + 50,
                curve: 6,
              });
              const lbl = `→ ${BOARD_NAMES[destBoard]}`;
              const fs = Math.round(Math.max(8, cellSize * 0.34));
              g.save();
              g.font = `700 ${fs}px Caveat, ${HAND_FONT}`;
              const tw = g.measureText(lbl).width + 8;
              const th = fs + 5;
              const lx = Math.max(ox + bc * boardSize + tw / 2, Math.min(ox + (bc + 1) * boardSize - tw / 2, ex));
              const ly = Math.max(oy + br * boardSize + th / 2, Math.min(oy + (br + 1) * boardSize - th / 2, ey));
              g.fillStyle = 'rgba(251, 248, 238, 0.94)';
              g.strokeStyle = 'rgba(224, 36, 94, 0.55)';
              g.lineWidth = 1;
              g.beginPath();
              g.roundRect(lx - tw / 2, ly - th / 2, tw, th, 4);
              g.fill();
              g.stroke();
              g.fillStyle = RED_PENCIL;
              g.textAlign = 'center';
              g.textBaseline = 'middle';
              g.fillText(lbl, lx, ly + 0.5);
              g.restore();
            } else {
              const endOff = Math.min(len * 0.35, boardSize * 0.26);
              pencilArrow(g, cx + ux * startOff, cy + uy * startOff, tx - ux * endOff, ty - uy * endOff, {
                color: RED_PENCIL,
                width: arrowW,
                alpha: 0.92,
                seed: board * 9 + cell + 50,
                curve: Math.min(26, len * 0.14) * (bc <= dbc ? -1 : 1),
              });
            }
          } else {
            // Self-sending move: arc from the cell back to the top/corner of the same board.
            const sx = cx;
            const sy = cy - cellSize * 0.25;
            const ex = Math.min(dr.x + dr.w * 0.8, cx + boardSize * 0.26);
            const ey = dr.y + 4;
            pencilArrow(g, sx, sy, ex, ey, {
              color: RED_PENCIL,
              width: arrowW,
              alpha: 0.92,
              seed: board * 9 + cell + 50,
              curve: -Math.max(16, boardSize * 0.24),
            });
          }
        } else {
          // Target board is already finished -> player can send opponent anywhere.
          const fontSize = Math.round(Math.max(11, Math.min(20, cellSize * (isZoomed ? 0.44 : 0.55))));
          const placeAbove = cy - cellSize * 1.25 > oy + 8;
          const ny = placeAbove ? cy - cellSize * 0.95 : cy + cellSize * 0.95;
          const minX = isZoomed ? ox + bc * boardSize + 28 : 58;
          const maxX = isZoomed ? ox + (bc + 1) * boardSize - 28 : w - 58;
          const nx = Math.max(minX, Math.min(maxX, cx));

          pencilArrow(
            g,
            cx,
            cy + (placeAbove ? -cellSize * 0.28 : cellSize * 0.28),
            nx,
            ny + (placeAbove ? fontSize * 0.55 : -fontSize * 0.55),
            {
              color: RED_PENCIL,
              width: arrowW * 0.9,
              alpha: 0.88,
              headSize: Math.max(5, arrowW * 2.8),
              curve: 8,
              seed: board * 9 + cell + 90,
            },
          );

          g.save();
          g.font = `700 ${fontSize}px Caveat, ${HAND_FONT}`;
          const label = 'anywhere!';
          const tw = g.measureText(label).width;
          const pw = tw + 12;
          const ph = fontSize + 7;
          g.translate(nx, ny);
          g.rotate(-0.05);
          g.fillStyle = 'rgba(251, 248, 238, 0.94)';
          g.strokeStyle = 'rgba(224, 36, 94, 0.55)';
          g.lineWidth = 1.4;
          g.beginPath();
          g.roundRect(-pw / 2, -ph / 2, pw, ph, 5);
          g.fill();
          g.stroke();
          g.fillStyle = RED_PENCIL;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(label, 0, 1);
          g.restore();
        }
      }
    }

    // 9. Overall game winning line: red pencil strike through the three winning boards
    if (v.winningBoards && v.winningBoards.length === 3 && (v.winner === 0 || v.winner === 1)) {
      const b1 = v.winningBoards[0]!;
      const b3 = v.winningBoards[2]!;
      const x1 = ox + ((b1 % 3) + 0.5) * boardSize;
      const y1 = oy + (Math.floor(b1 / 3) + 0.5) * boardSize;
      const x2 = ox + ((b3 % 3) + 0.5) * boardSize;
      const y2 = oy + (Math.floor(b3 / 3) + 0.5) * boardSize;
      const p = progress(now, macroWinAt, MACRO_WIN_MS);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const over = Math.max(16, len * 0.15);

      pencilLine(g, x1 - (dx / len) * over, y1 - (dy / len) * over, x2 + (dx / len) * over, y2 + (dy / len) * over, {
        color: RED_PENCIL,
        progress: p,
        width: Math.max(7, Math.min(13, totalSize * 0.028)),
        wobble: 2.0,
        seed: 888,
        alpha: 0.94,
      });
    }

    if (camSaved) g.restore();
    if (shaken) g.restore();

    if (isPhoneLayout(w, h) && isZoomed) {
      drawMiniMap(g, v, w, h, destHint);
    } else {
      miniRect = null;
    }
  };

  const pc = new PaperCanvas(wrap, draw, drawStatic);

  // ---- coach marks (first open; reopen with the ? button) ----
  const COACH_KEY = 'nb.uttt.coach';
  const COACH = [
    'Tap a square inside the red dashed board to place your mark.',
    'Where you play sends your opponent next — watch the red arrow!',
    'Win 3 small boards in a row to win. Sent to a finished board? Play anywhere!',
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
  coach.className = 'uttt-coach';
  coach.hidden = true;
  const helpBtn = document.createElement('button');
  helpBtn.className = 'uttt-help';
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
    txt.className = 'uttt-coach-text';
    txt.textContent = COACH[i]!;
    const row = document.createElement('div');
    row.className = 'uttt-coach-row';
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

  const screenToWorld = (px: number, py: number, now = performance.now()) => {
    const cam = camAtTime(now);
    return {
      x: cam.wx + (px - pc.w / 2) / cam.scale,
      y: cam.wy + (py - pc.h / 2) / cam.scale,
    };
  };

  const hitMiniMap = (px: number, py: number): boolean => {
    if (!miniRect) return false;
    return px >= miniRect.x && px <= miniRect.x + miniRect.s && py >= miniRect.y && py <= miniRect.y + miniRect.s;
  };

  const hitCell = (px: number, py: number): { board: number; cell: number } | null => {
    const v = view;
    if (!v) return null;
    const { totalSize, boardSize, cellSize, ox, oy } = layout(pc.w, pc.h);

    if (px < ox || px >= ox + totalSize || py < oy || py >= oy + totalSize) return null;

    const bc = Math.floor((px - ox) / boardSize);
    const br = Math.floor((py - oy) / boardSize);
    if (bc < 0 || bc > 2 || br < 0 || br > 2) return null;
    const board = br * 3 + bc;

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

  const sameCell = (a: { board: number; cell: number } | null, b: { board: number; cell: number } | null): boolean =>
    (a === null && b === null) || (a !== null && b !== null && a.board === b.board && a.cell === b.cell);

  const onMove = (e: PointerEvent) => {
    if (touchPress && e.pointerId === touchPress.id) {
      const sp = pc.point(e);
      const wp = screenToWorld(sp.x, sp.y);
      const cur = canAct && view && view.winner === -1 ? hitCell(wp.x, wp.y) : null;
      const active = cur !== null && sameCell(cur, touchPress.start);
      if (active !== touchPress.active) {
        touchPress.active = active;
        hover = active ? touchPress.start : null;
        pc.redraw();
      }
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const sp = pc.point(e);
    const wp = screenToWorld(sp.x, sp.y);
    const hCell = canAct && view && view.winner === -1 ? hitCell(wp.x, wp.y) : null;
    if (!sameCell(hCell, hover)) {
      hover = hCell;
      pc.canvas.style.cursor = hCell !== null ? 'pointer' : 'default';
      pc.redraw();
    }
  };

  const onLeave = () => {
    if (touchPress) return;
    hover = null;
    pc.redraw();
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const sp = pc.point(e);
    if (hitMiniMap(sp.x, sp.y)) {
      manualFull = true;
      hover = null;
      touchPress = null;
      easeToTarget(performance.now());
      pc.redraw();
      return;
    }
    if (!canAct || !view || view.winner !== -1) return;
    const wp = screenToWorld(sp.x, sp.y);
    const target = hitCell(wp.x, wp.y);
    if (!target) return;

    if (e.pointerType === 'mouse') {
      hover = null;
      ctx.act(target);
      return;
    }

    // Touch / pen: preview hint while finger is down, place only on release inside the same cell.
    touchPress = { id: e.pointerId, start: target, active: true };
    hover = target;
    try {
      pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pc.redraw();
  };

  const onUp = (e: PointerEvent) => {
    if (!touchPress || e.pointerId !== touchPress.id) return;
    const sp = pc.point(e);
    const wp = screenToWorld(sp.x, sp.y);
    const cur = hitCell(wp.x, wp.y);
    const placed = canAct && view && view.winner === -1 && touchPress.active && sameCell(cur, touchPress.start) ? touchPress.start : null;
    touchPress = null;
    hover = null;
    pc.redraw();
    if (placed) ctx.act(placed);
  };

  const onCancel = (e: PointerEvent) => {
    if (!touchPress || e.pointerId !== touchPress.id) return;
    touchPress = null;
    hover = null;
    pc.redraw();
  };

  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerleave', onLeave);
  pc.canvas.addEventListener('pointerdown', onDown);
  pc.canvas.addEventListener('pointerup', onUp);
  pc.canvas.addEventListener('pointercancel', onCancel);

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const isNewGame = !prev || v.moves < prev.moves;

      if (isNewGame) {
        cellAt.clear();
        boardAt.clear();
        macroWinAt = 0;
        shakeAt = 0;
        manualFull = false;
      }

      let placedSeat: Seat | null = null;
      for (let i = 0; i < v.cells.length; i++) {
        if (v.cells[i] !== -1 && !cellAt.has(i)) {
          cellAt.set(i, isNewGame && v.moves === 0 ? 0 : now);
          placedSeat = v.cells[i] as Seat;
        }
      }

      let newSmallWin = false;
      let newSmallDraw = false;
      for (let b = 0; b < 9; b++) {
        if (v.boards[b] !== -1 && !boardAt.has(b)) {
          boardAt.set(b, isNewGame && v.moves === 0 ? 0 : now + DRAW_MS * 0.65);
          if (v.boards[b] === 0 || v.boards[b] === 1) newSmallWin = true;
          else newSmallDraw = true;
        }
      }

      const newMacroWin = !!(v.winningBoards && (!prev || !prev.winningBoards));
      if (newMacroWin) {
        macroWinAt = now + DRAW_MS + HATCH_MS * 0.5;
      }

      if (prev && v.moves > prevMoves) {
        if (placedSeat !== null) sounds.scratch(placedSeat === 0 ? 2 : 1);
        if (newSmallWin) {
          if (SHAKE_MS > 0) shakeAt = now + DRAW_MS * 0.65;
          timers.push(
            window.setTimeout(() => {
              sounds.hatch();
              sounds.boardWin();
              try {
                navigator.vibrate?.(15);
              } catch {
                /* ignore */
              }
            }, DRAW_MS * 0.65),
          );
        } else if (newSmallDraw) {
          timers.push(window.setTimeout(() => sounds.scribble(), DRAW_MS * 0.65));
        }
        if (newMacroWin) {
          timers.push(window.setTimeout(() => sounds.matchWin(), DRAW_MS + HATCH_MS * 0.5));
        }
      }
      if (prev && v.moves !== prevMoves) {
        manualFull = false;
      }
      prevMoves = v.moves;

      view = v;
      viewer = who;
      canAct = act;
      if (!act) {
        hover = null;
        touchPress = null;
      }

      easeToTarget(now);

      if (REDUCED) {
        pc.redraw();
      } else {
        const animDur = newMacroWin
          ? Math.max(ZOOM_MS, DRAW_MS + HATCH_MS * 0.5 + MACRO_WIN_MS) + 140
          : Math.max(ZOOM_MS, DRAW_MS + HATCH_MS + BIG_MARK_MS) + 140;
        pc.animate(animDur);
      }
    },
    destroy() {
      timers.forEach((t) => clearTimeout(t));
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      pc.canvas.removeEventListener('pointerdown', onDown);
      pc.canvas.removeEventListener('pointerup', onUp);
      pc.canvas.removeEventListener('pointercancel', onCancel);
      zoomBtn.remove();
      coach.remove();
      helpBtn.remove();
      pc.destroy();
      wrap.remove();
    },
  };
}
