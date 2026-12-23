/** Results panel: finishing order with knockouts, falls and strongest hit, plus a replay of the last flick. */
import { penColor } from '../../paper/pen';
import type { ResultsCtx } from '../types';
import { deskLayout, paintDesk, screenVec } from './desk';
import type { PFView } from './engine';
import { badgeLabel, drawBadge, drawObstacle, drawPenBody, drawShadow, penType } from './pens';
import { burstImpacts, burstWord, drawBursts, drawFall, exitMotion, posesAt, type FxEnv } from './playback';
import { FALL_MS, buildTimeline } from './replay';
import { sounds } from './sounds';

/** Seats from first place to last: winners, then lives left, then who lasted longest. */
export function finishingOrder(v: PFView, winners: readonly number[]): number[] {
  return v.pens
    .map((p) => p.seat)
    .sort((a, b) => {
      const pa = v.pens[a]!;
      const pb = v.pens[b]!;
      return (
        Number(winners.includes(b)) - Number(winners.includes(a)) || pb.lives - pa.lives || pb.eliminatedAt - pa.eliminatedAt || a - b
      );
    });
}

function cell(row: HTMLTableRowElement, text: string, tag: 'td' | 'th' = 'td'): HTMLElement {
  const c = document.createElement(tag);
  c.textContent = text;
  row.append(c);
  return c;
}

export function renderResults(rc: ResultsCtx<PFView>): HTMLElement {
  const v = rc.view;
  const root = document.createElement('div');
  root.className = 'pf-results';

  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const t of ['', 'Fighter', ...(v.stats ? ['KOs', 'Falls', 'Best hit'] : [])]) cell(head, t, 'th');
  const body = table.createTBody();
  finishingOrder(v, rc.outcome.winners).forEach((seat, i) => {
    const row = body.insertRow();
    row.style.setProperty('--ink', penColor(seat));
    if (rc.outcome.winners.includes(seat)) row.className = 'won';
    cell(row, rc.outcome.winners.includes(seat) ? '★' : `${i + 1}`);
    const name = cell(row, rc.players[seat]?.name ?? `Player ${seat + 1}`);
    name.className = 'pf-name';
    name.title = penType(seat);
    const s = v.stats?.[seat];
    if (s) {
      cell(row, `${s.ko}`);
      cell(row, `${s.falls}`);
      const word = burstWord(s.best);
      cell(row, s.best ? `${s.best}${word ? ` ${word}` : ''}` : '–');
    }
  });
  root.append(table);

  if (v.frames.length > 1) root.append(replayBlock(rc));
  return root;
}

function replayBlock(rc: ResultsCtx<PFView>): HTMLElement {
  const v = rc.view;
  const box = document.createElement('div');
  box.className = 'pf-replay';
  const canvas = document.createElement('canvas');
  const winning = rc.outcome.winners.includes(v.lastFlickSeat);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Replay of the last flick');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn';
  const label = `▶ Watch the ${winning ? 'winning' : 'final'} flick`;
  btn.textContent = label;

  const W = 280;
  const H = Math.round((W * (v.initHh * 2 + 44)) / (v.initHw * 2 + 44));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = `${W}px`;
  canvas.style.aspectRatio = `${W} / ${H}`;
  const g = canvas.getContext('2d');
  box.append(canvas, btn);
  if (!g) return box;

  const motion = !(typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const tl = buildTimeline(v, motion);
  const bursts = burstImpacts(v.impacts);
  const layout = deskLayout(W, H, v, 0);
  const desk = document.createElement('canvas');
  desk.width = canvas.width;
  desk.height = canvas.height;

  // Pens sawn off by sudden death (not in the falls list) drop once the flick has played.
  const lastFrame = v.frames[v.frames.length - 1]!;
  const sawn = v.pens.flatMap((p) => {
    const q = lastFrame.p[p.seat];
    return q && !p.onDesk ? [{ seat: p.seat, x: q[0], y: q[1], a: q[2], omega: 0 }] : [];
  });
  const sawnAt = tl.wallAt(lastFrame.t);
  const length = Math.max(tl.total, sawn.length ? sawnAt + FALL_MS + 240 : 0);

  const paint = (wall: number) => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(desk, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.translate(layout.cx, layout.cy);
    if (layout.rot) g.rotate(Math.PI / 2);
    g.scale(layout.scale, layout.scale);
    const env: FxEnv = { g, rot: layout.rot, px: layout.scale * dpr, motion };
    const sh = screenVec(layout.rot, 3, 4);
    for (const o of v.obstacles) drawObstacle(g, o, sh);
    for (const f of v.falls) drawFall(env, { ...f, ...exitMotion(v, f) }, v.hw, v.hh, wall - tl.wallAt(f.t));
    for (const f of sawn) drawFall(env, f, v.hw, v.hh, wall - sawnAt);
    posesAt(v, tl.simAt(wall)).forEach((p, seat) => {
      if (!p || (wall > sawnAt && sawn.some((f) => f.seat === seat))) return;
      drawShadow(g, p.x, p.y, p.a, sh.x, sh.y);
      g.save();
      g.translate(p.x, p.y);
      g.save();
      g.rotate(p.a);
      drawPenBody(g, seat, env.px);
      g.restore();
      drawBadge(g, seat, badgeLabel(rc.players, seat));
      g.restore();
    });
    drawBursts(env, v, bursts, tl, wall);
  };

  const repaintDesk = () => {
    const dg = desk.getContext('2d')!;
    dg.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintDesk(dg, W, H, v, layout);
    paint(0);
  };
  repaintDesk();

  btn.onclick = () => {
    btn.disabled = true;
    const start = performance.now();
    let heard = -1;
    sounds.flick(0.7);
    const frame = (now: number) => {
      if (!canvas.isConnected) return;
      const wall = Math.max(0, now - start);
      paint(wall);
      v.impacts.forEach((hit, i) => {
        if (i > heard && wall >= tl.wallAt(hit.t)) {
          heard = i;
          sounds.clack(hit.s / 450);
        }
      });
      if (wall < length) requestAnimationFrame(frame);
      else {
        btn.disabled = false;
        btn.textContent = '↻ Watch again';
      }
    };
    requestAnimationFrame(frame);
  };
  return box;
}
