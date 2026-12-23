/** After-action report: per-player gunnery figures and every fleet revealed on mini charts. */
import { penColor } from '../../paper/pen';
import { h } from '../../ui/dom';
import type { ResultsCtx, Seat } from '../types';
import { boardAt, drawHit, drawMiss, drawShip, paintBlueprint } from './art';
import { isShipSunk, type BSView, type PlayerFleetState } from './engine';

export interface Report {
  seat: Seat;
  shots: number;
  hits: number;
  lost: number;
  ships: number;
}

/** Every shot is on somebody's board with its shooter, so the figures are exact. */
export function report(fleets: readonly PlayerFleetState[]): Report[] {
  return fleets.map((f) => {
    let shots = 0;
    let hits = 0;
    for (const target of fleets) {
      for (const s of target.shotsReceived) {
        if (s.shooter !== f.seat) continue;
        shots++;
        if (s.hit) hits++;
      }
    }
    return { seat: f.seat, shots, hits, ships: f.ships.length, lost: f.ships.filter((sh) => isShipSunk(sh, f.shotsReceived)).length };
  });
}

function chart(f: PlayerFleetState, n: number, size: number, label: string): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.round(size * dpr);
  cv.style.width = cv.style.height = `${size}px`;
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', label);
  const g = cv.getContext('2d');
  if (!g) return cv;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const b = boardAt(1, 1, size - 2, n);
  paintBlueprint(g, b);
  for (const ship of f.ships) {
    const sunk = isShipSunk(ship, f.shotsReceived);
    drawShip(g, ship, b.x + ship.col * b.cell, b.y + ship.row * b.cell, b.cell, sunk ? 'wreck' : 'blueprint', sunk ? 1 : 0);
  }
  for (const s of f.shotsReceived) {
    (s.hit ? drawHit : drawMiss)(g, b.x + (s.col + 0.5) * b.cell, b.y + (s.row + 0.5) * b.cell, b.cell);
  }
  return cv;
}

export function renderResults(rc: ResultsCtx<BSView>): HTMLElement {
  const v = rc.view;
  const root = h('div', { class: 'bs-results' }, h('h3', { class: 'bs-res-title', text: 'After-action report' }));
  const fleets = v.allFleets;
  if (!fleets) return root;
  const size = 138;
  for (const r of report(fleets)) {
    const who = rc.players[r.seat]?.name ?? 'Opponent';
    const rate = r.shots ? Math.round((r.hits / r.shots) * 100) : 0;
    const stat = (label: string, value: string) => h('div', { class: 'bs-stat' }, h('b', { text: value }), h('span', { text: label }));
    const card = h(
      'section',
      { class: `bs-res-card${rc.outcome.winners.includes(r.seat) ? ' won' : ''}` },
      h('h4', { text: rc.outcome.winners.includes(r.seat) ? `${who} · victor` : who }),
      chart(fleets[r.seat]!, v.gridSize, size, `${who}'s fleet, ${r.lost} of ${r.ships} ships lost`),
      h('div', { class: 'bs-stats' }, stat('hit rate', `${rate}%`), stat('shots', String(r.shots)), stat('ships lost', `${r.lost}/${r.ships}`)),
    );
    card.style.setProperty('--ink', penColor(r.seat));
    root.append(card);
  }
  return root;
}
