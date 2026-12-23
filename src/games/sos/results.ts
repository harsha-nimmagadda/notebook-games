/** Results panel: mini image of the final newsprint grid with all stripes, SOS count per player, and best single move. */
import { PENCIL, penColor } from '../../paper/pen';
import { hilite } from '../_classics/paper';
import {
  StampSpriteCache,
  drawCachedStamp,
  newsprintPage,
  puzzleGrid,
  sosStripe,
  stampShape,
} from '../_classics/stamp';
import type { ResultsCtx } from '../types';
import { cellIndex, type SOSView } from './engine';

export interface BestMoveInfo {
  count: number;
  seat: number;
  r: number;
  c: number;
  letter: string;
}

/**
 * Infers the highest-scoring single move from the view's chronological line list and cell owners.
 * Guarantees at least `v.lastLines.length` when the last move scored.
 */
export function bestSingleMove(v: SOSView): BestMoveInfo | null {
  if (v.lines.length === 0) return null;

  let best: BestMoveInfo | null = null;
  if (v.lastMove && v.lastLines.length > 0) {
    best = {
      count: v.lastLines.length,
      seat: v.lastMove.seat,
      r: v.lastMove.row,
      c: v.lastMove.col,
      letter: v.lastMove.letter,
    };
  }

  let i = 0;
  while (i < v.lines.length) {
    const seat = v.lines[i]!.seat;
    let j = i + 1;
    while (j < v.lines.length && v.lines[j]!.seat === seat) j++;

    const counts = new Map<number, number>();
    for (let k = i; k < j; k++) {
      const ln = v.lines[k]!;
      const cells: [number, number][] = [
        [ln.r1, ln.c1],
        [ln.r2, ln.c2],
        [ln.r3, ln.c3],
      ];
      for (const [r, c] of cells) {
        const idx = cellIndex(v.size, r, c);
        if (v.owners[idx] === seat) {
          counts.set(idx, (counts.get(idx) ?? 0) + 1);
        }
      }
    }

    for (const [idx, count] of counts) {
      if (!best || count > best.count) {
        best = {
          count,
          seat,
          r: Math.floor(idx / v.size),
          c: idx % v.size,
          letter: v.grid[idx] || '?',
        };
      }
    }
    i = j;
  }

  return best;
}

export function renderResults(rc: ResultsCtx<SOSView>): HTMLElement {
  const v = rc.view;
  const root = document.createElement('div');
  root.className = 'sos-results';

  const W = 248;
  const pad = 12;
  const cell = Math.min(38, (W - pad * 2) / v.size);
  const bw = cell * v.size;
  const cw = bw + pad * 2;
  const ch = bw + pad * 2;
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  const cv = document.createElement('canvas');
  cv.className = 'sos-mini';
  cv.width = Math.round(cw * dpr);
  cv.height = Math.round(ch * dpr);
  cv.style.width = `${cw}px`;
  cv.style.height = `${ch}px`;
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', 'Final SOS grid');

  const g = cv.getContext('2d');
  if (g) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    newsprintPage(g, { x: 3, y: 3, w: cw - 6, h: ch - 6 }, 23);
    puzzleGrid(g, pad, pad, v.size, v.size, cell, {
      frameWidth: Math.max(1.8, cell * 0.065),
      lineWidth: 0.9,
    });

    // All scored SOS stripes
    for (let i = 0; i < v.lines.length; i++) {
      const line = v.lines[i]!;
      const x1 = pad + (line.c1 + 0.5) * cell;
      const y1 = pad + (line.r1 + 0.5) * cell;
      const x3 = pad + (line.c3 + 0.5) * cell;
      const y3 = pad + (line.r3 + 0.5) * cell;
      sosStripe(g, x1, y1, x3, y3, {
        hiliteColor: hilite(line.seat),
        inkColor: penColor(line.seat),
        width: cell * 0.58,
        lineWidth: Math.max(1.1, cell * 0.055),
        seed: i * 13 + 55,
      });
    }

    // All rubber-stamped letters on top
    const cache = new StampSpriteCache();
    for (let r = 0; r < v.size; r++) {
      for (let c = 0; c < v.size; c++) {
        const idx = cellIndex(v.size, r, c);
        const letter = v.grid[idx];
        if (!letter) continue;
        const owner = v.owners[idx] ?? 0;
        drawCachedStamp(g, cache, {
          letter,
          color: owner >= 0 ? penColor(owner) : PENCIL,
          cx: pad + (c + 0.5) * cell,
          cy: pad + (r + 0.5) * cell,
          cell,
          seed: idx + 42,
          shape: owner >= 0 ? stampShape(owner) : undefined,
        });
      }
    }
    cache.clear();
  }

  // SOS count per player
  const list = document.createElement('ul');
  list.className = 'sos-res-list';
  rc.players
    .map((p) => ({ p, n: v.scores[p.seat] ?? 0 }))
    .sort((a, b) => b.n - a.n)
    .forEach(({ p, n }) => {
      const li = document.createElement('li');
      li.dataset.seat = String(p.seat % 6);
      li.style.setProperty('--ink', penColor(p.seat));
      li.style.setProperty('--hl', hilite(p.seat));
      const left = document.createElement('span');
      left.className = 'sos-res-left';
      const badge = document.createElement('span');
      badge.className = 'sos-res-shape';
      badge.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'sos-res-name';
      name.textContent = p.name;
      left.append(badge, name);
      const num = document.createElement('b');
      num.textContent = `${n} SOS`;
      li.append(left, num);
      list.append(li);
    });

  // Best single move summary
  const note = document.createElement('p');
  note.className = 'sos-res-note';
  const best = bestSingleMove(v);
  if (best) {
    const who = rc.players[best.seat]?.name ?? `Player ${best.seat + 1}`;
    note.textContent = `Best single move: ${best.count} SOS by ${who} (${best.letter} at row ${best.r + 1}, col ${best.c + 1})`;
  } else {
    note.textContent = 'No SOS formed this match';
  }

  root.append(cv, list, note);
  return root;
}
