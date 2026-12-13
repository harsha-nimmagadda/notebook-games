/** Results panel: series score, the final board as a mini sticky note, rounds won per player. */
import { penColor } from '../../paper/pen';
import { hilite, rng } from '../_classics/paper';
import { highlighterSwipe, markerLine, markerPath, stickyNote, wobblePts, type Pt } from '../_classics/marker';
import type { ResultsCtx } from '../types';
import type { TTTView } from './engine';

export function renderResults(rc: ResultsCtx<TTTView>): HTMLElement {
  const v = rc.view;
  const root = document.createElement('div');
  root.className = 'ttt-results';

  const S = 200;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.className = 'ttt-mini';
  cv.width = Math.round((S + 24) * dpr);
  cv.height = Math.round((S + 24) * dpr);
  cv.style.width = `${S + 24}px`;
  cv.style.height = `${S + 24}px`;
  const g = cv.getContext('2d');
  if (g) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    stickyNote(g, { x: 12, y: 10, w: S, h: S }, { color: '#fff17a', rot: -0.03, shadow: 0.8 }, (gg) => {
      const m = S * 0.1;
      const bw = S - m * 2;
      const cell = bw / v.size;
      const ox = m;
      const oy = m + S * 0.03;
      const gw = Math.max(2.5, cell * 0.06);
      for (let k = 1; k < v.size; k++) {
        markerLine(gg, ox + k * cell, oy, ox + k * cell, oy + bw, { color: '#1f1f26', width: gw, seed: k + 1, wobble: 1 });
        markerLine(gg, ox, oy + k * cell, ox + bw, oy + k * cell, { color: '#1f1f26', width: gw, seed: k + 9, wobble: 1 });
      }
      const at = (c: number): Pt => ({ x: ox + ((c % v.size) + 0.5) * cell, y: oy + (Math.floor(c / v.size) + 0.5) * cell });
      if (v.winningLine?.length && v.roundWinner !== null) {
        const a = at(v.winningLine[0]!);
        const b = at(v.winningLine[v.winningLine.length - 1]!);
        highlighterSwipe(gg, a.x, a.y, b.x, b.y, { color: hilite(v.roundWinner), width: cell * 0.7, seed: 3, alpha: 0.7 });
      }
      v.board.forEach((mk, c) => {
        if (mk < 0) return;
        const p = at(c);
        const r = cell * 0.3;
        const width = Math.max(3, Math.min(8, cell * 0.12));
        const color = penColor(mk);
        if (mk === 0) {
          markerPath(gg, wobblePts(p.x - r, p.y - r, p.x + r, p.y + r, c, 1, 5), { color, width });
          markerPath(gg, wobblePts(p.x + r, p.y - r, p.x - r, p.y + r, c + 5, 1, 5), { color, width });
        } else {
          const rnd = rng(c + 1);
          const pts: Pt[] = [];
          const a0 = -2 + rnd();
          for (let i = 0; i <= 26; i++) pts.push({ x: p.x + Math.cos(a0 + (i / 26) * 6.5) * r, y: p.y + Math.sin(a0 + (i / 26) * 6.5) * r });
          markerPath(gg, pts, { color, width });
        }
      });
    });
  }
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', 'Final note');

  const list = document.createElement('ul');
  list.className = 'ttt-res-list';
  const name = (seat: number) => rc.players[seat]?.name ?? (seat === 0 ? 'Blue' : 'Red');
  const rows = [0, 1].map((seat) => ({ seat, n: v.scores[seat as 0 | 1] }));
  rows
    .sort((a, b) => b.n - a.n)
    .forEach(({ seat, n }) => {
      const li = document.createElement('li');
      li.style.setProperty('--ink', penColor(seat));
      li.style.setProperty('--hl', hilite(seat));
      const nm = document.createElement('span');
      nm.className = 'ttt-res-name';
      nm.textContent = `${seat === 0 ? 'X' : 'O'}  ${name(seat)}`;
      const num = document.createElement('b');
      num.textContent = `${n} round${n === 1 ? '' : 's'} won`;
      li.append(nm, num);
      list.append(li);
    });
  const note = document.createElement('p');
  note.className = 'ttt-res-note';
  const draws = Math.max(0, v.round + 1 - v.scores[0] - v.scores[1]);
  note.textContent = v.bestOf > 1 ? `Series ${v.scores[0]} – ${v.scores[1]}${draws ? ` · ${draws} drawn` : ''}` : v.roundWinner === null ? 'Scribbled out: a draw' : '';
  root.append(cv, note, list);
  return root;
}
