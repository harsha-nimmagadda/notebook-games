/** Results panel: the final board as a mini picture, boxes per player and the biggest connected run. */
import { HAND_FONT, penColor } from '../../paper/pen';
import { gelStroke, graphPaper, highlighterFill, hilite, inkDot } from '../_classics/paper';
import type { ResultsCtx } from '../types';
import { lineDots, type DBView } from './engine';

/** Size of the largest group of touching boxes owned by one seat, per seat. */
function longestRuns(v: DBView): { best: number; per: number[] } {
  const per = new Array<number>(v.n).fill(0);
  const seen = new Array<boolean>(v.boxes.length).fill(false);
  for (let b = 0; b < v.boxes.length; b++) {
    const o = v.boxes[b]!;
    if (o < 0 || seen[b]) continue;
    let size = 0;
    const stack = [b];
    seen[b] = true;
    while (stack.length) {
      const k = stack.pop()!;
      size++;
      const r = Math.floor(k / v.cols);
      const c = k % v.cols;
      const nb = [c > 0 ? k - 1 : -1, c < v.cols - 1 ? k + 1 : -1, r > 0 ? k - v.cols : -1, r < v.rows - 1 ? k + v.cols : -1];
      for (const m of nb) if (m >= 0 && !seen[m] && v.boxes[m] === o) (seen[m] = true), stack.push(m);
    }
    per[o] = Math.max(per[o]!, size);
  }
  return { best: Math.max(0, ...per), per };
}

export function renderResults(rc: ResultsCtx<DBView>): HTMLElement {
  const v = rc.view;
  const root = document.createElement('div');
  root.className = 'db-results';

  const W = 260;
  const cell = Math.min(40, (W - 24) / Math.max(v.cols, v.rows));
  const bw = cell * v.cols;
  const bh = cell * v.rows;
  const cw = bw + 24;
  const ch = bh + 24;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.className = 'db-mini';
  cv.width = Math.round(cw * dpr);
  cv.height = Math.round(ch * dpr);
  cv.style.width = `${cw}px`;
  cv.style.height = `${ch}px`;
  const g = cv.getContext('2d');
  if (g) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    graphPaper(g, { x: 3, y: 3, w: cw - 6, h: ch - 6 }, cell / 4, 11);
    const X = (x: number) => 12 + x * cell;
    const Y = (y: number) => 12 + y * cell;
    v.boxes.forEach((o, b) => {
      if (o < 0) return;
      const r = Math.floor(b / v.cols);
      const c = b % v.cols;
      highlighterFill(g, { x: X(c), y: Y(r), w: cell, h: cell }, hilite(o), b);
      g.save();
      g.fillStyle = penColor(o);
      g.font = `700 ${Math.round(cell * 0.6)}px Caveat, ${HAND_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText((rc.players[o]?.name ?? '?').slice(0, 1).toUpperCase(), X(c) + cell / 2, Y(r) + cell / 2 + cell * 0.04);
      g.restore();
    });
    v.lines.forEach((o, l) => {
      if (o < 0) return;
      const d = lineDots(v.cols, v.rows, l);
      gelStroke(g, X(d.x1), Y(d.y1), X(d.x2), Y(d.y2), { color: penColor(o), width: Math.max(1.6, cell * 0.07), seed: l });
    });
    for (let y = 0; y <= v.rows; y++) for (let x = 0; x <= v.cols; x++) inkDot(g, X(x), Y(y), Math.max(1.6, cell * 0.06), '#26262e', y * 31 + x);
  }
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', 'Final board');

  const counts = new Array<number>(v.n).fill(0);
  for (const o of v.boxes) if (o >= 0) counts[o]!++;
  const { best, per } = longestRuns(v);
  const list = document.createElement('ul');
  list.className = 'db-res-list';
  rc.players
    .map((p) => ({ p, n: counts[p.seat] ?? 0 }))
    .sort((a, b) => b.n - a.n)
    .forEach(({ p, n }) => {
      const li = document.createElement('li');
      li.style.setProperty('--ink', penColor(p.seat));
      li.style.setProperty('--hl', hilite(p.seat));
      const name = document.createElement('span');
      name.className = 'db-res-name';
      name.textContent = p.name;
      const num = document.createElement('b');
      num.textContent = `${n} box${n === 1 ? '' : 'es'}`;
      li.append(name, num);
      list.append(li);
    });
  const note = document.createElement('p');
  note.className = 'db-res-note';
  const who = rc.players.filter((p) => per[p.seat] === best && best > 0).map((p) => p.name);
  note.textContent = best > 0 ? `Longest run: ${best} touching box${best === 1 ? '' : 'es'} (${who.join(' and ')})` : '';
  root.append(cv, list, note);
  return root;
}
