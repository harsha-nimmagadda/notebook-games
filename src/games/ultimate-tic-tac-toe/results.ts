/** Results panel: final meta-board on squared maths paper, small boards won per player, and move count. */
import { penColor } from '../../paper/pen';
import { graphPaper, hilite } from '../_classics/paper';
import {
  GRAPHITE,
  RED_PENCIL,
  pencilCircle,
  pencilCross,
  pencilGrid,
  pencilHatch,
  pencilLine,
  pencilScribble,
} from '../_classics/pencil';
import type { ResultsCtx } from '../types';
import type { UTTTView } from './engine';

export function renderResults(rc: ResultsCtx<UTTTView>): HTMLElement {
  const v = rc.view;
  const root = document.createElement('div');
  root.className = 'uttt-results';

  const S = 204;
  const pad = 10;
  const cw = S + pad * 2;
  const ch = S + pad * 2;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.className = 'uttt-mini';
  cv.width = Math.round(cw * dpr);
  cv.height = Math.round(ch * dpr);
  cv.style.width = `${cw}px`;
  cv.style.height = `${ch}px`;
  const g = cv.getContext('2d');

  if (g) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const boardSize = (S - 18) / 3;
    const cellSize = boardSize / 3;
    const ox = pad + 9;
    const oy = pad + 9;

    graphPaper(g, { x: 4, y: 4, w: cw - 8, h: ch - 8 }, cellSize / 1.5, 19);

    // Fine small-board grids and subtle small marks
    const subPad = 2.5;
    const subCell = (boardSize - subPad * 2) / 3;
    for (let b = 0; b < 9; b++) {
      const br = Math.floor(b / 3);
      const bc = b % 3;
      const bx = ox + bc * boardSize;
      const by = oy + br * boardSize;
      const isFinished = v.boards[b] !== -1;

      pencilGrid(g, bx + subPad, by + subPad, 3, 3, subCell, {
        color: isFinished ? 'rgba(46, 46, 54, 0.16)' : 'rgba(46, 46, 54, 0.42)',
        width: 0.8,
        wobble: 0.35,
        seed: b * 31 + 7,
      });

      for (let c = 0; c < 9; c++) {
        const mk = v.cells[b * 9 + c]!;
        if (mk < 0) continue;
        const cx = bx + ((c % 3) + 0.5) * cellSize;
        const cy = by + (Math.floor(c / 3) + 0.5) * cellSize;
        const r = cellSize * 0.3;
        const o = { color: penColor(mk), width: 1.25, alpha: isFinished ? 0.28 : 0.9, seed: b * 9 + c + 5 };
        if (mk === 0) pencilCross(g, cx, cy, r, o);
        else pencilCircle(g, cx, cy, r, o);
      }
    }

    // Heavy macro 3x3 grid
    const total = boardSize * 3;
    const ext = 3;
    for (let k = 1; k < 3; k++) {
      pencilLine(g, ox + k * boardSize, oy - ext, ox + k * boardSize, oy + total + ext, {
        color: GRAPHITE,
        width: 2.6,
        wobble: 0.9,
        seed: 100 + k,
      });
      pencilLine(g, ox - ext, oy + k * boardSize, ox + total + ext, oy + k * boardSize, {
        color: GRAPHITE,
        width: 2.6,
        wobble: 0.9,
        seed: 110 + k,
      });
    }

    // Won / drawn small boards
    for (let b = 0; b < 9; b++) {
      const owner = v.boards[b]!;
      if (owner === -1) continue;
      const bx = ox + (b % 3) * boardSize;
      const by = oy + Math.floor(b / 3) * boardSize;
      const cx = bx + boardSize / 2;
      const cy = by + boardSize / 2;
      if (owner === 0 || owner === 1) {
        pencilHatch(
          g,
          { x: bx + 2, y: by + 2, w: boardSize - 4, h: boardSize - 4 },
          {
            color: penColor(owner),
            seed: b * 43 + owner + 1,
            dir: owner === 0 ? 1 : -1,
            density: 4.5,
            width: 1.2,
            alpha: 0.36,
          },
        );
        const o = { color: penColor(owner), width: 3.8, wobble: 0.9, seed: b * 77 + 500 };
        if (owner === 0) pencilCross(g, cx, cy, boardSize * 0.34, o);
        else pencilCircle(g, cx, cy, boardSize * 0.34, o);
      } else if (owner === 2) {
        pencilScribble(
          g,
          { x: bx + 3, y: by + 3, w: boardSize - 6, h: boardSize - 6 },
          { seed: b * 59 + 11, width: 1.8, alpha: 0.5 },
        );
      }
    }

    // Overall winning red line
    if (v.winningBoards && v.winningBoards.length === 3 && (v.winner === 0 || v.winner === 1)) {
      const b1 = v.winningBoards[0]!;
      const b3 = v.winningBoards[2]!;
      const x1 = ox + ((b1 % 3) + 0.5) * boardSize;
      const y1 = oy + (Math.floor(b1 / 3) + 0.5) * boardSize;
      const x2 = ox + ((b3 % 3) + 0.5) * boardSize;
      const y2 = oy + (Math.floor(b3 / 3) + 0.5) * boardSize;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const over = 12;
      pencilLine(g, x1 - (dx / len) * over, y1 - (dy / len) * over, x2 + (dx / len) * over, y2 + (dy / len) * over, {
        color: RED_PENCIL,
        width: 5.5,
        wobble: 1.2,
        seed: 888,
        alpha: 0.94,
      });
    }
  }

  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', 'Final meta-board');

  const counts = [0, 0];
  let drawnBoards = 0;
  for (const b of v.boards) {
    if (b === 0) counts[0]!++;
    else if (b === 1) counts[1]!++;
    else if (b === 2) drawnBoards++;
  }

  const list = document.createElement('ul');
  list.className = 'uttt-res-list';
  const name = (seat: number) => rc.players[seat]?.name ?? (seat === 0 ? 'Blue' : 'Red');
  [0, 1]
    .map((seat) => ({ seat, n: counts[seat]! }))
    .sort((a, b) => b.n - a.n)
    .forEach(({ seat, n }) => {
      const li = document.createElement('li');
      li.style.setProperty('--ink', penColor(seat));
      li.style.setProperty('--hl', hilite(seat));
      const nm = document.createElement('span');
      nm.className = 'uttt-res-name';
      nm.textContent = `${seat === 0 ? 'X' : 'O'}  ${name(seat)}`;
      const num = document.createElement('b');
      num.textContent = `${n} board${n === 1 ? '' : 's'} won`;
      li.append(nm, num);
      list.append(li);
    });

  const note = document.createElement('p');
  note.className = 'uttt-res-note';
  note.textContent = `${v.moves} move${v.moves === 1 ? '' : 's'} played${drawnBoards ? ` · ${drawnBoards} board${drawnBoards === 1 ? '' : 's'} drawn` : ''}`;

  root.append(cv, note, list);
  return root;
}
