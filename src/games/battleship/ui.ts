/**
 * Battleship: Fleet Command console (blueprint chart for your fleet, dark sea for the target).
 * One canvas holds the board(s); tabs, message line and buttons are DOM.
 */
import { PaperCanvas } from '../../paper/canvas';
import { h } from '../../ui/dom';
import { button } from '../../ui/widgets';
import type { GameUI, Seat, UICtx } from '../types';
import {
  INK,
  MONO,
  STENCIL,
  boardAt,
  cellName,
  drawHit,
  drawMiss,
  drawShip,
  paintBlueprint,
  paintLabels,
  paintSea,
  type Board,
  type ShipStyle,
} from './art';
import {
  canPlaceShip,
  generateRandomFleet,
  getFleetSpec,
  getShipCells,
  isShipSunk,
  validateFleet,
  type BSAction,
  type BSSettings,
  type BSView,
  type OpponentView,
  type PlacedShip,
  type PlayerFleetState,
  type ShotFeedback,
  type ShotRecord,
} from './engine';
import { drawBlast, drawShell, drawSplash, drawSweep } from './fx';
import { clampShip, rotateAround } from './place';
import { sounds } from './sounds';

type Role = 'mine' | 'target';
interface Slot {
  role: Role;
  b: Board;
  thumb?: boolean;
}

interface Aim {
  pointer: number;
  x: number;
  y: number;
  touch: boolean;
  /** Cell under the finger; null once it slides off the board (release then cancels). */
  at: { row: number; col: number } | null;
}

interface Drag {
  id: number;
  pointer: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** Finger offset inside the ship, px. */
  grabX: number;
  grabY: number;
  /** How far the ship floats above the finger. */
  lift: number;
  row: number;
  col: number;
  moved: boolean;
}

const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Shell flight, then the impact stays on screen for HOLD (shorter when more shots are waiting). */
const FLIGHT = REDUCED ? 0 : 320;
const HOLD = 620;
const HOLD_BUSY = 360;
const IMPACT = 500;
const SWEEP = 900;

/** One shot being played back. */
interface Shot {
  fb: ShotFeedback;
  role: 'mine' | 'target';
  t0: number;
  landed: boolean;
}

const COACH_KEY = 'nb.battleship.coach';
const COACH = [
  'Deploy: drag a ship to move it, tap it to rotate. It floats above your finger, and the outline shows where it will land.',
  'Fire: hold a finger on enemy waters, slide to aim, let go to shoot. Slide off the chart to cancel.',
  'A burning cross is a hit, hollow ripples are a miss. Tap the small chart to see the other side.',
];
const TOP = 36; // title + column letters above a board
const SIDE = 16; // row numbers left of a board

export function createUI(ctx: UICtx<BSAction, BSSettings>): GameUI<BSView> {
  let view: BSView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let lastSeat: Seat = ctx.localSeats[0] ?? 0;
  let activeOpponentSeat: Seat = -1;
  /** Which board the phone layout shows large. */
  let focus: Role = 'mine';

  let draftFleet: PlacedShip[] | null = null;
  /** Seat the current draft belongs to (pass & play: never show one seat's draft to another). */
  let draftOwner: Seat | null = null;
  let selected: number | null = null;
  let drag: Drag | null = null;
  let note = '';
  let aim: Aim | null = null;
  /** Mouse hover cell on the target board. */
  let hover: { row: number; col: number } | null = null;

  const queue: Shot[] = [];
  let playing: Shot | null = null;
  let timer = 0;
  let calloutTimer = 0;
  let sweepAt = -1;
  let wantSweep = false;
  /** Per local seat: the move count it has already watched. */
  const seen = new Map<Seat, number>();
  /** Per local seat: hits and misses it had taken when it last fired (newer ones are ringed). */
  const known = new Map<Seat, number>();

  const shownFocus = (): Role => playing?.role ?? focus;
  const shownOpponent = (): Seat => (playing?.role === 'target' ? playing.fb.target : activeOpponentSeat);
  const isWide = (): boolean => pc.w >= 540 && pc.w > pc.h * 1.25;

  const name = (seat: Seat): string => ctx.players[seat]?.name ?? 'Opponent';
  const editable = (): boolean => !!view && view.phase === 'placement' && canAct && !!view.myFleet && !view.myFleet.ready;
  const rand = { int: (n: number) => Math.floor(Math.random() * n) };

  // ---- DOM ----
  const msg = h('div', { class: 'bs-msg', attrs: { 'aria-live': 'polite' } });
  const hud = h('div', { class: 'bs-hud' }, msg);
  const tabs = h('div', { class: 'bs-tabs' });
  const boardBox = h('div', { class: 'bs-board' });
  const actions = h('div', { class: 'bs-actions' });
  const root = h('div', { class: 'bs-root' }, hud, tabs, boardBox, actions);
  ctx.mount.append(root);

  // ---- coach marks (first open; reopen with the ? button) ----
  const coach = h('div', { class: 'bs-coach', attrs: { role: 'dialog', 'aria-label': 'Battle briefing', hidden: '' } });
  const coachDone = () => {
    coach.hidden = true;
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {
      /* private mode */
    }
  };
  const showCoach = (i: number) => {
    const last = i === COACH.length - 1;
    coach.hidden = false;
    coach.replaceChildren(
      h('p', { class: 'bs-coach-step', text: `Briefing ${i + 1}/${COACH.length}` }),
      h('p', { class: 'bs-coach-text', text: COACH[i]! }),
      h(
        'div',
        { class: 'bs-coach-row' },
        button('Skip', coachDone, 'small'),
        button(last ? 'Got it' : 'Next', () => (last ? coachDone() : showCoach(i + 1)), 'small primary'),
      ),
    );
  };
  const help = h('button', { class: 'icon-btn bs-help', text: '?', attrs: { type: 'button', 'aria-label': 'Show the briefing' }, on: { click: () => showCoach(0) } });
  hud.append(help);
  root.append(coach);
  let seenCoach = false;
  try {
    seenCoach = localStorage.getItem(COACH_KEY) === '1';
  } catch {
    /* private mode */
  }
  if (!seenCoach) showCoach(0);

  // ---- layout ----
  const slots = (w: number, ht: number): Slot[] => {
    const v = view;
    if (!v) return [];
    const n = v.gridSize;
    const one = (role: Role): Slot[] => {
      const s = Math.max(100, Math.floor(Math.min(w - SIDE - 10, ht - TOP - 4)));
      return [{ role, b: boardAt((w - s + SIDE) / 2, TOP + Math.max(0, (ht - TOP - s) / 2 - 2), s, n) }];
    };
    if (v.phase === 'placement') return one('mine');
    if (w >= 540 && w > ht * 1.25) {
      const s = Math.max(100, Math.floor(Math.min((w - 2 * SIDE - 18) / 2, ht - TOP - 4)));
      const x = (w - 2 * s - 2 * SIDE - 10) / 2 + SIDE;
      const y = TOP + Math.max(0, (ht - TOP - s) / 2 - 2);
      return [
        { role: 'mine', b: boardAt(x, y, s, n) },
        { role: 'target', b: boardAt(x + s + 10 + SIDE, y, s, n) },
      ];
    }
    // Phone: one large board, with a live thumbnail of the other underneath when it fits.
    const full = Math.floor(Math.min(w - SIDE - 10, ht - TOP - 4));
    const s = Math.max(100, Math.min(full, Math.max(Math.min(300, full), ht - TOP - 92)));
    const y = TOP;
    const shown = shownFocus();
    const big: Slot = { role: shown, b: boardAt((w - s + SIDE) / 2, y, s, n) };
    const t = Math.floor(Math.min(130, ht - y - s - 28));
    if (t < 50) return [{ ...big, b: boardAt(big.b.x, TOP + Math.max(0, (ht - TOP - s) / 2 - 2), s, n) }];
    const other: Role = shown === 'mine' ? 'target' : 'mine';
    return [big, { role: other, b: boardAt((w - t) / 2, y + s + 22, t, n), thumb: true }];
  };

  const slot = (role: Role): Board | null => slots(pc.w, pc.h).find((s) => s.role === role && !s.thumb)?.b ?? null;

  const cellAt = (b: Board, x: number, y: number): { row: number; col: number } | null => {
    const col = Math.floor((x - b.x) / b.cell);
    const row = Math.floor((y - b.y) / b.cell);
    return row >= 0 && row < b.n && col >= 0 && col < b.n ? { row, col } : null;
  };

  const myFleet = (): PlayerFleetState | null => view?.myFleet ?? (view?.phase === 'over' ? view.allFleets?.[lastSeat] : null) ?? null;
  const opponent = (): OpponentView | null => {
    const list = view?.opponents.filter((o) => o.seat !== lastSeat) ?? [];
    return list.find((o) => o.seat === shownOpponent()) ?? list[0] ?? null;
  };

  // ---- drawing ----
  const title = (g: CanvasRenderingContext2D, b: Board, text: string) => {
    g.save();
    g.font = `15px ${STENCIL}`;
    g.fillStyle = INK.line;
    g.textAlign = 'center';
    g.fillText(text, b.x + b.s / 2, b.y - 20, b.s);
    g.restore();
  };

  const shipOn = (g: CanvasRenderingContext2D, b: Board, ship: PlacedShip, style: ShipStyle, broken = 0) =>
    drawShip(g, ship, b.x + ship.col * b.cell, b.y + ship.row * b.cell, b.cell, style, broken);

  const drawShots = (g: CanvasRenderingContext2D, b: Board, shots: readonly ShotRecord[]) => {
    for (const sh of shots) {
      const cx = b.x + (sh.col + 0.5) * b.cell;
      const cy = b.y + (sh.row + 0.5) * b.cell;
      if (sh.hit) drawHit(g, cx, cy, b.cell);
      else drawMiss(g, cx, cy, b.cell);
    }
  };

  /** A shot that has not landed on screen yet. */
  const inFlight = (target: Seat, row: number, col: number): boolean => {
    const match = (s: Shot) => !s.landed && s.fb.target === target && s.fb.row === row && s.fb.col === col;
    return (!!playing && match(playing)) || queue.some(match);
  };

  /** 0..1: how far a ship sunk by the shot on screen has broken apart. */
  const breaking = (seat: Seat, ship: PlacedShip): number => {
    const p = playing;
    if (REDUCED || !p?.landed || !p.fb.sunkShipName || p.fb.target !== seat) return 1;
    if (!getShipCells(ship).some((c) => c.row === p.fb.row && c.col === p.fb.col)) return 1;
    return Math.max(0.01, Math.min(1, (performance.now() - p.t0 - FLIGHT) / 350));
  };

  const drawMine = (g: CanvasRenderingContext2D, b: Board) => {
    const fleet = myFleet();
    if (!fleet) return;
    const shots = fleet.shotsReceived.filter((s) => !inFlight(fleet.seat, s.row, s.col));
    for (const ship of fleet.ships) {
      const sunk = isShipSunk(ship, shots);
      shipOn(g, b, ship, sunk ? 'wreck' : 'blueprint', sunk ? breaking(fleet.seat, ship) : 0);
    }
    drawShots(g, b, shots);
    const since = canAct ? known.get(fleet.seat) : undefined;
    if (since === undefined) return;
    g.save();
    g.strokeStyle = INK.sonar;
    g.lineWidth = 1.5;
    g.setLineDash([3, 3]);
    for (const s of fleet.shotsReceived.slice(since)) {
      g.strokeRect(b.x + s.col * b.cell + 1, b.y + s.row * b.cell + 1, b.cell - 2, b.cell - 2);
    }
    g.restore();
  };

  const drawTarget = (g: CanvasRenderingContext2D, b: Board) => {
    const opp = opponent();
    if (!opp) return;
    const sunk = opp.sunkShips.filter((ship) => !getShipCells(ship).some((c) => inFlight(opp.seat, c.row, c.col)));
    const revealed = view!.phase === 'over' ? view!.allFleets?.[opp.seat]?.ships : undefined;
    for (const ship of revealed ?? []) {
      if (!sunk.some((s) => s.id === ship.id)) shipOn(g, b, ship, 'ghost');
    }
    for (const ship of sunk) shipOn(g, b, ship, 'wreck', breaking(opp.seat, ship));
    drawShots(g, b, opp.shotsReceived.filter((s) => !inFlight(opp.seat, s.row, s.col)));
  };

  /** Where the dragged ship would land, or null when it is well off the board. */
  const dropSpot = (b: Board, ship: PlacedShip, d: Drag): PlacedShip | null => {
    const col = Math.round((d.x - d.grabX - b.x) / b.cell);
    const row = Math.round((d.y - d.grabY - d.lift - b.y) / b.cell);
    if (row < -1 || col < -1 || row > b.n || col > b.n) return null;
    return clampShip({ ...ship, row, col }, b.n);
  };

  const drawPlacement = (g: CanvasRenderingContext2D, b: Board) => {
    const v = view!;
    title(g, b, 'DEPLOY YOUR FLEET');
    const fleet = draftFleet ?? v.myFleet?.ships ?? [];
    for (const ship of fleet) {
      if (drag?.moved && drag.id === ship.id) continue;
      shipOn(g, b, ship, selected === ship.id && editable() ? 'ghost' : 'blueprint');
    }
    if (!drag?.moved) return;
    const d = drag;
    const ship = fleet.find((s) => s.id === d.id);
    if (!ship) return;
    const spot = dropSpot(b, ship, d);
    if (spot) {
      const ok = canPlaceShip(spot, fleet, v.gridSize, v.allowTouch);
      const x = b.x + spot.col * b.cell;
      const y = b.y + spot.row * b.cell;
      const sw = (spot.horizontal ? spot.size : 1) * b.cell;
      const sh = (spot.horizontal ? 1 : spot.size) * b.cell;
      g.save();
      g.strokeStyle = ok ? INK.sonar : INK.bad;
      g.fillStyle = ok ? 'rgba(124,245,200,0.14)' : 'rgba(255,90,80,0.22)';
      g.lineWidth = 2.5;
      g.fillRect(x, y, sw, sh);
      g.strokeRect(x + 1, y + 1, sw - 2, sh - 2);
      if (!ok) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + sw, y + sh);
        g.moveTo(x + sw, y);
        g.lineTo(x, y + sh);
        g.stroke();
      }
      g.restore();
    }
    drawShip(g, ship, d.x - d.grabX, d.y - d.grabY - d.lift, b.cell, 'blueprint');
  };

  const drawStatic = (g: CanvasRenderingContext2D, w: number, ht: number) => {
    for (const s of slots(w, ht)) {
      if (s.role === 'mine') paintBlueprint(g, s.b);
      else paintSea(g, s.b);
      if (!s.thumb) paintLabels(g, s.b);
      else {
        g.save();
        g.font = `600 10px ${MONO}`;
        g.fillStyle = INK.label;
        g.textAlign = 'center';
        g.fillText(s.role === 'mine' ? 'YOUR FLEET · TAP' : 'ENEMY · TAP', s.b.x + s.b.s / 2, s.b.y - 7);
        g.restore();
      }
    }
  };

  const centre = (b: Board, at: { row: number; col: number }) => ({ x: b.x + (at.col + 0.5) * b.cell, y: b.y + (at.row + 0.5) * b.cell });

  const fired = (at: { row: number; col: number }): boolean =>
    !!opponent()?.shotsReceived.some((s) => s.row === at.row && s.col === at.col);

  /** Crosshair across the row and column of a cell. */
  const crosshair = (g: CanvasRenderingContext2D, b: Board, at: { row: number; col: number }, color: string) => {
    const c = centre(b, at);
    g.save();
    g.fillStyle = 'rgba(124,245,200,0.13)';
    g.fillRect(b.x, c.y - b.cell / 2, b.s, b.cell);
    g.fillRect(c.x - b.cell / 2, b.y, b.cell, b.s);
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.strokeRect(c.x - b.cell / 2, c.y - b.cell / 2, b.cell, b.cell);
    g.beginPath();
    g.moveTo(b.x, c.y);
    g.lineTo(c.x - b.cell / 2, c.y);
    g.moveTo(c.x + b.cell / 2, c.y);
    g.lineTo(b.x + b.s, c.y);
    g.moveTo(c.x, b.y);
    g.lineTo(c.x, c.y - b.cell / 2);
    g.moveTo(c.x, c.y + b.cell / 2);
    g.lineTo(c.x, b.y + b.s);
    g.stroke();
    g.restore();
  };

  /** Magnified 3x3 view of the aimed cell, floating clear of the finger. */
  const loupe = (g: CanvasRenderingContext2D, w: number, b: Board, a: Aim) => {
    if (!a.at) return;
    const r = 52;
    let x = Math.max(r + 4, Math.min(w - r - 4, a.x));
    let y = a.y - r - 44;
    if (y < r + 4) {
      y = Math.max(r + 4, a.y);
      x = a.x > w / 2 ? a.x - r - 44 : a.x + r + 44;
    }
    const taken = fired(a.at);
    const zoom = (r * 2) / (b.cell * 2.6);
    const c = centre(b, a.at);
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = INK.sea;
    g.fill();
    g.save();
    g.clip();
    g.translate(x, y);
    g.scale(zoom, zoom);
    g.translate(-c.x, -c.y);
    g.strokeStyle = 'rgba(93,160,190,0.6)';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i <= b.n; i++) {
      g.moveTo(b.x, b.y + i * b.cell);
      g.lineTo(b.x + b.s, b.y + i * b.cell);
      g.moveTo(b.x + i * b.cell, b.y);
      g.lineTo(b.x + i * b.cell, b.y + b.s);
    }
    g.stroke();
    drawTarget(g, b);
    crosshair(g, b, a.at, taken ? INK.bad : INK.sonar);
    g.restore();
    // restore() does not bring the old path back: trace the rim again.
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.strokeStyle = taken ? INK.bad : INK.sonar;
    g.lineWidth = 3;
    g.stroke();
    const label = taken ? `${cellName(a.at.row, a.at.col)} FIRED` : cellName(a.at.row, a.at.col);
    g.font = `600 15px ${MONO}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lw = g.measureText(label).width + 16;
    g.fillStyle = '#04131f';
    g.fillRect(x - lw / 2, y + r - 13, lw, 22);
    g.fillStyle = taken ? INK.bad : INK.line;
    g.fillText(label, x, y + r - 2);
    g.restore();
  };

  const draw = (g: CanvasRenderingContext2D, w: number, ht: number, now: number) => {
    const v = view;
    if (!v) return;
    const list = slots(w, ht);
    for (const s of list) {
      if (v.phase === 'placement') drawPlacement(g, s.b);
      else if (s.role === 'mine') {
        if (!s.thumb) title(g, s.b, 'YOUR FLEET');
        drawMine(g, s.b);
      } else {
        const opp = opponent();
        if (!s.thumb) title(g, s.b, opp ? `ENEMY: ${name(opp.seat)}` : 'ENEMY WATERS');
        drawTarget(g, s.b);
      }
    }
    const tb = slot('target');
    if (tb && sweepAt >= 0 && now - sweepAt < SWEEP) drawSweep(g, tb, Math.max(0, now - sweepAt) / SWEEP);
    if (playing) {
      const board = slot(playing.role);
      if (board) {
        const c = centre(board, playing.fb);
        const t = now - playing.t0;
        if (!playing.landed) {
          if (FLIGHT) drawShell(g, w / 2, playing.role === 'target' ? ht + 10 : -10, c.x, c.y, Math.min(1, Math.max(0, t / FLIGHT)));
        } else if (!REDUCED) {
          const p = Math.min(1, Math.max(0, (t - FLIGHT) / IMPACT));
          if (playing.fb.hit) drawBlast(g, c.x, c.y, board.cell, p);
          else drawSplash(g, c.x, c.y, board.cell, p);
        }
      }
    }
    if (v.phase !== 'battle' || !canAct || !tb) return;
    const at = aim ? aim.at : hover;
    if (at) crosshair(g, tb, at, fired(at) ? INK.bad : INK.sonar);
    if (aim?.touch) loupe(g, w, tb, aim);
  };

  const pc = new PaperCanvas(boardBox, draw, drawStatic);
  if (typeof document.fonts !== 'undefined') {
    void Promise.all([document.fonts.load(`15px ${STENCIL}`), document.fonts.load("500 12px 'IBM Plex Mono'")])
      .then(() => pc.invalidateStatic())
      .catch(() => {});
  }

  // ---- DOM sync ----
  const message = (): string => {
    const v = view;
    if (!v) return '';
    if (v.phase === 'placement') {
      if (v.myFleet?.ready) return 'Fleet deployed. Waiting for the others';
      return note || 'Drag to move · tap to rotate';
    }
    if (aim) {
      if (!aim.at) return 'Release to hold fire';
      return fired(aim.at) ? `${cellName(aim.at.row, aim.at.col)}: already fired` : `Release to fire at ${cellName(aim.at.row, aim.at.col)}`;
    }
    const salvo = v.salvo && canAct ? ` · ${v.shotsRemaining} shot${v.shotsRemaining === 1 ? '' : 's'} left` : '';
    const fb = playing?.fb ?? v.lastFeedback;
    if (playing && !playing.landed) {
      const p = playing.fb;
      return p.shooter === viewer ? `Shell away · ${cellName(p.row, p.col)}` : `Incoming fire from ${name(p.shooter)}`;
    }
    if (!fb) return (canAct ? 'Aim: hold on enemy waters' : 'Stand by') + salvo;
    const who = fb.shooter === viewer ? 'You' : name(fb.shooter);
    const at = cellName(fb.row, fb.col);
    const whose = fb.target === viewer ? 'your' : `${name(fb.target)}'s`;
    if (fb.sunkShipName) return `${who} sank ${whose} ${fb.sunkShipName} at ${at}${salvo}`;
    return `${who} ${fb.hit ? 'hit' : 'missed'} ${whose} waters at ${at}${salvo}`;
  };

  const sync = () => {
    const v = view;
    if (!v) return;
    msg.textContent = message();
    const shown = playing ? (playing.landed ? playing.fb : null) : v.lastFeedback;
    msg.classList.toggle('hit', !!shown?.hit && v.phase !== 'placement');
    actions.replaceChildren();
    tabs.replaceChildren();
    if (v.phase === 'placement') {
      const random = button('Random', () => {
        if (!editable()) return;
        draftFleet = generateRandomFleet(v.gridSize, v.allowTouch, rand);
        selected = null;
        note = '';
        sounds.clunk();
        sync();
      });
      const ready = button(v.myFleet?.ready ? 'Waiting' : 'Ready', () => {
        if (editable() && draftFleet && validateFleet(draftFleet, v.gridSize, v.allowTouch)) {
          sounds.ping();
          ctx.act({ type: 'ready', fleet: draftFleet });
        }
      }, 'primary');
      random.disabled = !editable();
      ready.disabled = !editable() || !draftFleet || !validateFleet(draftFleet, v.gridSize, v.allowTouch);
      actions.append(random, ready);
    } else {
      // Without room for the thumbnail a button swaps boards.
      if (!isWide() && !slots(pc.w, pc.h).some((s) => s.thumb)) {
        actions.append(button(shownFocus() === 'target' ? 'Show my fleet' : 'Show target', () => swap()));
      }
      if (v.opponents.length > 1) {
        for (const opp of v.opponents) {
          if (opp.seat === lastSeat) continue;
          const total = getFleetSpec(v.gridSize).length;
          const tab = h(
            'button',
            {
              class: `bs-tab${opp.seat === shownOpponent() ? ' on' : ''}${opp.eliminated ? ' out' : ''}`,
              attrs: {
                type: 'button',
                'aria-pressed': String(opp.seat === shownOpponent()),
                'aria-label': `Target ${name(opp.seat)}, ${opp.eliminated ? 'eliminated' : `${opp.shipsAfloat} ships afloat`}`,
              },
              on: {
                click: () => {
                  if (aim) return;
                  flush();
                  activeOpponentSeat = opp.seat;
                  focus = 'target';
                  sync();
                },
              },
            },
            h('span', { class: 'bs-tab-name', text: name(opp.seat) }),
            h('span', { class: 'bs-tab-pips', text: '\u25AE'.repeat(opp.shipsAfloat) + '\u25AF'.repeat(total - opp.shipsAfloat) }),
          );
          tabs.append(tab);
        }
      }
    }
    pc.invalidateStatic();
  };

  const swap = () => {
    if (aim || drag) return;
    const next: Role = shownFocus() === 'target' ? 'mine' : 'target';
    flush();
    focus = next;
    hover = null;
    sync();
  };

  // ---- playback ----
  const callout = h('div', { class: 'bs-callout', attrs: { role: 'status', hidden: '' } });
  boardBox.append(callout);

  const shout = (text: string) => {
    callout.textContent = text;
    callout.hidden = false;
    clearTimeout(calloutTimer);
    calloutTimer = window.setTimeout(() => (callout.hidden = true), 1400);
  };

  const sweep = () => {
    wantSweep = false;
    sounds.ping();
    if (REDUCED) return;
    sweepAt = performance.now();
    pc.animate(SWEEP + 50);
  };

  const land = () => {
    const p = playing;
    if (!p) return;
    p.landed = true;
    const fb = p.fb;
    if (fb.hit) sounds.explosion();
    else sounds.splash();
    if (fb.hit && !REDUCED) {
      boardBox.classList.remove('shake');
      void boardBox.offsetWidth; // restart the CSS animation
      boardBox.classList.add('shake');
    }
    if (fb.hit && fb.target === lastSeat) {
      try {
        navigator.vibrate?.(25);
      } catch {
        /* not supported */
      }
    }
    if (fb.sunkShipName) shout(`${fb.sunkShipName} SUNK`);
    sync();
    const wait = queue.length ? HOLD_BUSY : HOLD;
    pc.animate(wait);
    timer = window.setTimeout(() => {
      playing = null;
      next();
    }, wait);
  };

  /** Starts the next queued shot, unless a finger is down (boards must not move under it). */
  const next = () => {
    if (playing || aim || drag) return;
    playing = queue.shift() ?? null;
    if (playing) {
      sweepAt = -1;
      playing.t0 = performance.now();
      sounds.cannon();
      sync();
      pc.animate(FLIGHT + 50);
      timer = window.setTimeout(land, FLIGHT);
    } else {
      sync();
      if (wantSweep) sweep();
    }
  };

  /** Skips whatever is still playing: the boards jump to their final state. */
  const flush = () => {
    if (!playing && !queue.length) return;
    clearTimeout(timer);
    playing = null;
    queue.length = 0;
    wantSweep = false;
    sync();
  };

  // Rotating the phone changes which controls are needed (the thumbnail may no longer fit).
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => requestAnimationFrame(sync));
  resized?.observe(root);

  // ---- input ----
  const setDraft = (next: PlacedShip) => {
    draftFleet = draftFleet!.map((s) => (s.id === next.id ? next : s));
    sounds.clunk();
  };

  const rotate = (ship: PlacedShip, row: number, col: number) => {
    const v = view!;
    const next = rotateAround(ship, row, col, draftFleet!, v.gridSize, v.allowTouch);
    if (next) {
      note = '';
      setDraft(next);
    } else {
      note = 'No room to rotate here';
    }
  };

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || drag || aim) return;
    const p = pc.point(e);
    if (playing) {
      const board = shownFocus();
      const opp = shownOpponent();
      flush();
      // The board under the finger changed: this tap only skips.
      if (!isWide() && (board !== shownFocus() || opp !== shownOpponent())) return;
    }
    if (v.phase === 'placement') {
      const b = slot('mine');
      const at = b && cellAt(b, p.x, p.y);
      if (!editable() || !at || !draftFleet) return;
      const ship = draftFleet.find((s) => getShipCells(s).some((c) => c.row === at.row && c.col === at.col));
      if (!ship) return;
      selected = ship.id;
      drag = {
        id: ship.id,
        pointer: e.pointerId,
        startX: p.x,
        startY: p.y,
        x: p.x,
        y: p.y,
        grabX: p.x - (b.x + ship.col * b.cell),
        grabY: p.y - (b.y + ship.row * b.cell),
        lift: e.pointerType === 'mouse' ? 0 : b.cell * 1.6,
        row: at.row,
        col: at.col,
        moved: false,
      };
      capture(e.pointerId);
      pc.redraw();
      return;
    }
    const thumb = slots(pc.w, pc.h).find((s) => s.thumb);
    if (thumb && cellAt(thumb.b, p.x, p.y)) {
      swap();
      return;
    }
    const b = slot('target');
    const at = b && cellAt(b, p.x, p.y);
    const opp = opponent();
    if (v.phase !== 'battle' || !canAct || v.turn !== viewer || !at || !opp || opp.eliminated) return;
    aim = { pointer: e.pointerId, x: p.x, y: p.y, touch: e.pointerType !== 'mouse', at };
    capture(e.pointerId);
    msg.textContent = message();
    pc.redraw();
  };

  const capture = (id: number) => {
    try {
      pc.canvas.setPointerCapture(id);
    } catch {
      /* synthetic events have no active pointer */
    }
  };

  const onMove = (e: PointerEvent) => {
    if (aim && e.pointerId === aim.pointer) {
      const p = pc.point(e);
      const tb = slot('target');
      aim.x = p.x;
      aim.y = p.y;
      aim.at = tb ? cellAt(tb, p.x, p.y) : null;
      msg.textContent = message();
      pc.redraw();
      return;
    }
    if (!drag && e.pointerType === 'mouse') {
      const p = pc.point(e);
      const tb = slot('target');
      const at = tb && canAct && view?.phase === 'battle' ? cellAt(tb, p.x, p.y) : null;
      if (at?.row !== hover?.row || at?.col !== hover?.col) {
        hover = at;
        pc.redraw();
      }
      return;
    }
    if (!drag || e.pointerId !== drag.pointer) return;
    const p = pc.point(e);
    drag.x = p.x;
    drag.y = p.y;
    if (Math.hypot(p.x - drag.startX, p.y - drag.startY) > 8) drag.moved = true;
    if (drag.moved) pc.redraw();
  };

  const onUp = (e: PointerEvent) => {
    if (aim && e.pointerId === aim.pointer) {
      onMove(e);
      const at = aim.at;
      aim = null;
      const opp = opponent();
      msg.textContent = message();
      pc.redraw();
      if (at && opp && !opp.eliminated && canAct && !fired(at)) {
        hover = null;
        known.set(lastSeat, myFleet()?.shotsReceived.length ?? 0);
        ctx.act({ type: 'shoot', target: opp.seat, row: at.row, col: at.col });
      } else {
        next();
      }
      return;
    }
    const d = drag;
    if (!d || e.pointerId !== d.pointer) return;
    onMove(e);
    drag = null;
    const b = slot('mine');
    const ship = draftFleet?.find((s) => s.id === d.id);
    if (b && ship && editable()) {
      if (!d.moved) rotate(ship, d.row, d.col);
      else {
        const spot = dropSpot(b, ship, d);
        if (spot && canPlaceShip(spot, draftFleet!, view!.gridSize, view!.allowTouch)) {
          note = '';
          setDraft(spot);
        }
      }
    }
    sync();
  };

  const onCancel = () => {
    drag = null;
    aim = null;
    hover = null;
    msg.textContent = message();
    pc.redraw();
    next();
  };

  const onKey = (e: KeyboardEvent) => {
    if ((e.key !== 'r' && e.key !== 'R') || !editable() || drag) return;
    const ship = draftFleet?.find((s) => s.id === selected);
    if (ship) {
      rotate(ship, ship.row, ship.col);
      sync();
    }
  };

  pc.canvas.addEventListener('pointerdown', onDown);
  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerup', onUp);
  pc.canvas.addEventListener('pointercancel', onCancel);
  const onLeave = () => {
    if (hover) {
      hover = null;
      pc.redraw();
    }
  };
  pc.canvas.addEventListener('pointerleave', onLeave);
  window.addEventListener('keydown', onKey);

  return {
    update(v, who, act) {
      const prev: BSView | null = view;
      const newMatch = !prev || prev.gridSize !== v.gridSize || v.moves < prev.moves;
      if (newMatch || draftOwner !== who || prev.phase !== v.phase) {
        drag = null;
        selected = null;
        draftFleet = null;
        draftOwner = null;
        note = '';
      }
      if (!act || viewer !== who) {
        aim = null;
        hover = null;
      }
      // Placement also counts as acting, so the first battle turn needs its own check.
      const becameMine = act && v.phase === 'battle' && (!canAct || viewer !== who || prev?.phase !== 'battle');
      if (newMatch) {
        seen.clear();
        known.clear();
      }
      if (newMatch || (who !== null && who !== lastSeat)) {
        clearTimeout(timer);
        playing = null;
        queue.length = 0;
        sweepAt = -1;
      }
      view = v;
      viewer = who;
      canAct = act;
      if (who !== null) lastSeat = who;
      if (v.phase !== 'placement') {
        draftFleet = null;
        draftOwner = null;
      } else if (!draftFleet) {
        draftFleet =
          v.myFleet && v.myFleet.ships.length === getFleetSpec(v.gridSize).length
            ? v.myFleet.ships.map((s) => ({ ...s }))
            : generateRandomFleet(v.gridSize, v.allowTouch, rand);
        draftOwner = who;
      }
      const living = v.opponents.filter((o) => !o.eliminated && o.seat !== lastSeat);
      if (!living.some((o) => o.seat === activeOpponentSeat)) {
        activeOpponentSeat = living[0]?.seat ?? v.opponents[0]?.seat ?? -1;
      }
      if (becameMine) {
        focus = 'target';
        wantSweep = true;
      }
      // Play the latest shot if this seat has not watched it yet (only public facts: cell, hit, ship sunk).
      const watched = seen.get(lastSeat);
      seen.set(lastSeat, v.moves);
      const fb = v.lastFeedback;
      if (fb && v.phase !== 'placement' && watched !== undefined && v.moves > watched) {
        const role: Role = fb.target === lastSeat ? 'mine' : 'target';
        if (role === 'mine' || fb.shooter === lastSeat || fb.target === activeOpponentSeat) {
          queue.push({ fb, role, t0: 0, landed: false });
        }
      }
      // Don't move off a board that is about to be hit; next() syncs.
      next();
      sync();
    },

    destroy() {
      resized?.disconnect();
      clearTimeout(timer);
      clearTimeout(calloutTimer);
      pc.canvas.removeEventListener('pointerdown', onDown);
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerup', onUp);
      pc.canvas.removeEventListener('pointercancel', onCancel);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('keydown', onKey);
      pc.destroy();
      root.remove();
    },
  };
}
