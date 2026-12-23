/** Results panel: finishing order with each car's figures, and a map of everyone's racing line. */
import { penColor } from '../../paper/pen';
import type { ResultsCtx } from '../types';
import { miniTrack } from './art';
import { drawCar, drawNumber } from './cars';
import { ordinal, standings, trackFor, type PRView } from './engine';
import { decodePath } from './stats';

function cell(tag: 'td' | 'th', text: string): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

function map(v: PRView): HTMLCanvasElement {
  const track = trackFor(v);
  const { canvas, g, scale } = miniTrack(track, 280, 190);
  canvas.className = 'pr-map';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${track.name} with every car's racing line`);
  if (!g) return canvas;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.lineWidth = 2.5 / (scale / Math.min(2, window.devicePixelRatio || 1));
  v.cars.forEach((car, seat) => {
    if (!car.stats) return;
    g.strokeStyle = penColor(seat);
    // A different dash per car keeps the lines apart without relying on colour.
    g.setLineDash([[], [1.2, 0.5], [0.2, 0.45], [1.2, 0.4, 0.2, 0.4], [0.6, 0.4], [2, 0.6]][seat % 6]!);
    g.beginPath();
    [...decodePath(car.stats.path), car.pos].forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
  });
  g.setLineDash([]);
  const m = g.getTransform();
  g.setTransform(1, 0, 0, 1, 0, 0);
  v.cars.forEach((car, seat) => {
    const p = m.transformPoint(car.pos);
    drawCar(g, seat, p.x, p.y, 0, scale * 1.8);
    drawNumber(g, seat, p.x, p.y, scale * 1.8);
  });
  return canvas;
}

export function renderResults({ view: v, outcome, players }: ResultsCtx<PRView>): HTMLElement {
  const root = document.createElement('div');
  root.className = 'pr-results';

  const table = document.createElement('table');
  const head = document.createElement('tr');
  head.append(cell('th', 'Pos'), cell('th', 'Driver'), cell('th', 'Moves'), cell('th', 'Top'), cell('th', 'Crashes'));
  table.append(head);
  standings(v).forEach((seat, i) => {
    const car = v.cars[seat]!;
    const row = document.createElement('tr');
    const place = outcome.winners.includes(seat) ? '1st' : car.out ? 'Out' : ordinal(i + 1);
    const driver = cell('td', players[seat]?.name ?? `Car ${seat + 1}`);
    const no = document.createElement('i');
    no.textContent = String(seat + 1);
    no.style.borderColor = penColor(seat);
    driver.prepend(no);
    row.append(
      cell('td', place),
      driver,
      cell('td', car.stats ? String(car.stats.moves) : '–'),
      cell('td', car.stats ? Math.sqrt(car.stats.top).toFixed(1) : '–'),
      cell('td', String(car.crashes)),
    );
    table.append(row);
  });

  root.append(table, map(v));
  return root;
}
