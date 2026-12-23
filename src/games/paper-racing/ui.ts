/**
 * Paper Racing UI: the circuit canvas with pan, pinch/wheel zoom and camera follow, the hold-to-preview move
 * picker, and a small dock under the canvas so no control ever covers a candidate point.
 */
import { MAX_DPR, PaperCanvas, progress } from '../../paper/canvas';
import { penColor } from '../../paper/pen';
import type { GameUI, Seat, UICtx } from '../types';
import { drawCar, drawNumber } from './cars';
import { bakeScene, PAPER, trackBounds, type Rect } from './art';
import { frameTurn, frameWatch } from './camera';
import { candidatesFor, trackFor, type CarState, type PRAction, type PRSettings, type PRView } from './engine';
import { CRASH_MS, drawConfetti, drawFlag, drawSmoke, FINISH_MS } from './fx';
import { Gesture } from './gesture';
import { sounds } from './sounds';
import { isSegmentOnTrack, type Point, type Track } from './tracks';

const MOVE_MS = 380;
/** Segments at least this long leave skid marks. */
const SKID_SPEED = 4;
const COACH_KEY = 'nb.paper-racing.coach';
const COACH = [
  'Your speed carries over: the car keeps moving by last turn’s step.',
  'Steer by picking one of 9 points. Hold one to preview, release on it to drive.',
  'Brake early before corners. You can only change speed by one each turn.',
];
const MIN_ZOOM = 5;
const MAX_ZOOM = 64;

export function createUI(ctx: UICtx<PRAction, PRSettings>): GameUI<PRView> {
  let view: PRView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let hoverCand = -1;

  // Camera state in world grid units.
  let camX = 20;
  let camY = 14;
  let targetCamX = 20;
  let targetCamY = 14;
  let zoom = 24;
  let targetZoom = 24;
    let userPanned = false;

  // Animation state for newly drawn move segments.
  let moveAnimSeat = -1;
  let moveAnimStart = 0;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let moveDur = MOVE_MS;
  let crash: { seat: Seat; start: number } | null = null;
  let finishStart = -FINISH_MS;
  let lastMoves = -1;
  let lastTurn = -1;

  const gesture = new Gesture();
  let camRaf = 0;
  let lastW = 0;
  let lastH = 0;

  const wrap = document.createElement('div');
  wrap.className = 'pr-wrap';

  const dock = document.createElement('div');
  dock.className = 'pr-dock';
  const readout = document.createElement('div');
  readout.className = 'pr-readout';
  readout.setAttribute('aria-live', 'polite');
  const speedText = document.createElement('b');
  const lapText = document.createElement('span');
  readout.append(speedText, lapText);

  const crashBtn = document.createElement('button');
  crashBtn.type = 'button';
  crashBtn.className = 'pr-crash';
  crashBtn.hidden = true;
  crashBtn.textContent = 'No safe move: crash!';

  const controls = document.createElement('div');
  controls.className = 'pr-controls';
  const mkBtn = (label: string, title: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pr-btn';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    return b;
  };

  // Coach marks take over the dock (first open; reopen with ?), so they never hide the track.
  const coach = document.createElement('div');
  coach.className = 'pr-coach';
  coach.hidden = true;
  coach.setAttribute('aria-live', 'polite');
  const coachDone = () => {
    coach.hidden = true;
    dock.classList.remove('coaching');
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {
      /* private mode */
    }
  };
  const showCoach = (i: number) => {
    coach.hidden = false;
    dock.classList.add('coaching');
    const text = document.createElement('p');
    text.textContent = COACH[i]!;
    const count = document.createElement('span');
    count.textContent = `${i + 1} / ${COACH.length}`;
    const button = (label: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    };
    const last = i + 1 >= COACH.length;
    coach.replaceChildren(text, count, button('Skip', coachDone), button(last ? 'Got it' : 'Next', last ? coachDone : () => showCoach(i + 1)));
  };

  dock.append(coach, readout, crashBtn, controls);
  ctx.mount.append(wrap);

  const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

  const screenToWorld = (sx: number, sy: number, w: number, h: number): Point => ({
    x: camX + (sx - w / 2) / zoom,
    y: camY + (sy - h / 2) / zoom,
  });

  const myTurn = () => view !== null && canAct && viewer !== null && view.winners === null && viewer === view.turn;

  /** Point the camera at the active car (with the move picker framed on your turn). */
  const reframe = (instant = false) => {
    const v = view;
    const car = v?.cars[v.turn];
    if (!car) return;
    const cam = (myTurn() ? frameTurn : frameWatch)(car.pos, car.vel, pc.w, pc.h);
    targetCamX = cam.x;
    targetCamY = cam.y;
    targetZoom = cam.zoom;
    userPanned = false;
    if (instant) {
      camX = cam.x;
      camY = cam.y;
      zoom = cam.zoom;
      pc.redraw();
    } else kickCamera();
  };

  /** Stop any camera glide so points stay put under a finger. */
  const freezeCamera = () => {
    cancelAnimationFrame(camRaf);
    camRaf = 0;
    targetCamX = camX;
    targetCamY = camY;
    targetZoom = zoom;
  };

  const fitTrack = (v: PRView) => {
    const b = trackBounds(trackFor(v), 1.5);
    targetCamX = b.x + b.w / 2;
    targetCamY = b.y + b.h / 2;
    targetZoom = clampZoom(Math.min(pc.w / b.w, pc.h / b.h));
    userPanned = true;
    kickCamera();
  };

  const kickCamera = () => {
    if (camRaf) return;
    const step = () => {
      camRaf = 0;
      const dx = targetCamX - camX;
      const dy = targetCamY - camY;
      const dz = targetZoom - zoom;
      if (Math.abs(dx) > 0.015 || Math.abs(dy) > 0.015 || Math.abs(dz) > 0.05) {
        camX += dx * 0.24;
        camY += dy * 0.24;
        zoom += dz * 0.24;
        pc.redraw();
        camRaf = requestAnimationFrame(step);
      } else {
        camX = targetCamX;
        camY = targetCamY;
        zoom = targetZoom;
        pc.redraw();
      }
    };
    camRaf = requestAnimationFrame(step);
  };

  /** Screen position of a grid point. */
  const toScreen = (p: Point): Point => ({ x: pc.w / 2 + (p.x - camX) * zoom, y: pc.h / 2 + (p.y - camY) * zoom });

  /** Heading from the car's speed, else its last movement, else the race direction. */
  const headingOf = (car: CarState, dir: Point, skipLast = 0): number => {
    if (!skipLast && (car.vel.x || car.vel.y)) return Math.atan2(car.vel.y, car.vel.x);
    for (let i = car.trail.length - 1 - skipLast; i > 0; i--) {
      const a = car.trail[i - 1]!;
      const b = car.trail[i]!;
      if (a.x !== b.x || a.y !== b.y) return Math.atan2(b.y - a.y, b.x - a.x);
    }
    return Math.atan2(dir.y, dir.x);
  };

  /** Where car `seat` is drawn right now, easing along its newest segment with a little drift. */
  const carPose = (v: PRView, seat: Seat, now: number) => {
    const car = v.cars[seat]!;
    const dir = trackFor(v).finishDir;
    const t = seat === moveAnimSeat ? progress(now, moveAnimStart, moveDur) : 1;
    const to = headingOf(car, dir);
    if (t >= 1 || car.trail.length < 2) return { x: car.pos.x, y: car.pos.y, angle: to, t: 1 };
    const a = car.trail[car.trail.length - 2]!;
    const b = car.trail[car.trail.length - 1]!;
    const from = headingOf(car, dir, 1);
    const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    const slide = Math.sin(t * Math.PI) * Math.max(-0.22, Math.min(0.22, turn * 0.3));
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return {
      x: a.x + (b.x - a.x) * t + ((b.y - a.y) / len) * slide,
      y: a.y + (b.y - a.y) * t - ((b.x - a.x) / len) * slide,
      // The tail steps out past the new heading, then catches up.
      angle: from + turn * Math.min(1, t * 1.6) + turn * Math.sin(t * Math.PI) * 0.35,
      t,
    };
  };

  /** Skid marks on fast segments and the dotted racing line in the car's ink (world coordinates). */
  const drawTrail = (g: CanvasRenderingContext2D, car: CarState, seat: Seat, pose: { x: number; y: number; t: number }) => {
    const pts = car.trail;
    const animating = pose.t < 1;
    const end = (i: number): Point => (animating && i === pts.length - 1 ? pose : pts[i]!);
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(30,30,30,0.2)';
    g.lineWidth = 0.09;
    g.beginPath();
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < SKID_SPEED) continue;
      const c = end(i);
      for (const side of [-0.17, 0.17]) {
        const ox = (-(b.y - a.y) / len) * side;
        const oy = ((b.x - a.x) / len) * side;
        g.moveTo(a.x + (c.x - a.x) * 0.1 + ox, a.y + (c.y - a.y) * 0.1 + oy);
        g.lineTo(a.x + (c.x - a.x) * 0.65 + ox, a.y + (c.y - a.y) * 0.65 + oy);
      }
    }
    g.stroke();
    g.strokeStyle = penColor(seat);
    g.fillStyle = penColor(seat);
    g.globalAlpha = car.out ? 0.4 : 0.85;
    g.lineWidth = Math.max(0.08, 2 / zoom);
    g.setLineDash([0.04, 0.24]);
    g.beginPath();
    for (let i = 1; i < pts.length; i++) {
      const b = end(i);
      g.moveTo(pts[i - 1]!.x, pts[i - 1]!.y);
      g.lineTo(b.x, b.y);
    }
    g.stroke();
    g.setLineDash([]);
    for (let i = 0; i < pts.length - (animating ? 1 : 0); i++) {
      g.beginPath();
      g.arc(pts[i]!.x, pts[i]!.y, Math.max(0.07, 2 / zoom), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  };

  /** Pit-board label above a car (screen coordinates). */
  const drawBadge = (g: CanvasRenderingContext2D, text: string, x: number, y: number) => {
    g.save();
    g.font = "700 12px 'JetBrains Mono', monospace";
    const w = g.measureText(text).width + 10;
    g.fillStyle = '#111';
    g.fillRect(x - w / 2, y - 9, w, 18);
    g.fillStyle = '#ffd60a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, y + 1);
    g.restore();
  };

  const drawCars = (g: CanvasRenderingContext2D, v: PRView, poses: ReturnType<typeof carPose>[], now: number) => {
    // The car to move is drawn last so neighbours never cover it.
    const order = v.cars.map((_, i) => i).sort((a, b) => Number(a === v.turn) - Number(b === v.turn));
    for (const seat of order) {
      const car = v.cars[seat]!;
      const p = toScreen(poses[seat]!);
      if (seat === v.turn && v.winners === null) {
        g.save();
        g.strokeStyle = '#111';
        g.fillStyle = 'rgba(255,214,10,0.5)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(p.x, p.y, zoom * 0.56, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.restore();
      }
      // A crashed car spins out and settles back to its heading.
      const spun = crash?.seat === seat ? progress(now, crash.start, CRASH_MS) : 1;
      drawCar(g, seat, p.x, p.y, poses[seat]!.angle + (1 - spun) * Math.PI * 4, zoom, car.out ? 0.45 : 1);
      drawNumber(g, seat, p.x, p.y, zoom);
      if (car.out) drawBadge(g, 'OUT', p.x, p.y - zoom * 0.55 - 6);
      else if (car.finished) drawBadge(g, 'FINISH', p.x, p.y - zoom * 0.55 - 6);
      else if (car.skipTurns > 0) drawBadge(g, `MISSES ${car.skipTurns}`, p.x, p.y - zoom * 0.55 - 6);
      if (spun < 1) drawSmoke(g, p.x, p.y, zoom, spun);
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    // Never shift the points under a finger: wait for it to lift before reframing.
    if ((w !== lastW || h !== lastH) && gesture.size === 0) {
      lastW = w;
      lastH = h;
      if (!userPanned) reframe(true);
    }
    const track = trackFor(v);
    drawScenery(g, w, h, track);

    g.save();
    g.translate(w / 2, h / 2);
    g.scale(zoom, zoom);
    g.translate(-camX, -camY);

    const poses = v.cars.map((_, seat) => carPose(v, seat, now));
    v.cars.forEach((car, seat) => drawTrail(g, car, seat, poses[seat]!));
    g.restore();
    drawCars(g, v, poses, now);
    for (const seat of v.winners ?? []) {
      const p = toScreen(poses[seat]!);
      drawFlag(g, p.x + zoom * 0.35, p.y - zoom * 0.25, Math.max(22, zoom * 0.8), reduced?.matches ? 0 : now / 110);
    }

    if (myTurn()) drawPicker(g, v, viewer!, w);
    drawConfetti(g, w, h, now - finishStart);
  };

  const drawCrossMark = (g: CanvasRenderingContext2D, p: Point, r: number, color: string) => {
    for (const [c, lw] of [['#fff', 7], [color, 3.5]] as const) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(p.x - r, p.y - r);
      g.lineTo(p.x + r, p.y + r);
      g.moveTo(p.x + r, p.y - r);
      g.lineTo(p.x - r, p.y + r);
      g.stroke();
    }
  };

  const line = (g: CanvasRenderingContext2D, a: Point, b: Point, color: string, width: number, dash: number[] = []) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.setLineDash(dash);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
    g.setLineDash([]);
  };

  /** The nine choices, plus the preview of the one under the finger or mouse. Screen coordinates. */
  const drawPicker = (g: CanvasRenderingContext2D, v: PRView, seat: Seat, w: number) => {
    const car = v.cars[seat]!;
    const cands = candidatesFor(v, seat);
    const color = penColor(seat);
    const from = toScreen(car.pos);
    const coast = toScreen({ x: car.pos.x + car.vel.x, y: car.pos.y + car.vel.y });
    const r = Math.max(5, Math.min(15, zoom * 0.3));
    const sel = gesture.size ? gesture.preview : hoverCand;
    const chosen = sel >= 0 ? cands[sel] : undefined;

    g.save();
    g.lineCap = 'round';
    if (car.vel.x || car.vel.y) line(g, from, coast, 'rgba(20,20,20,0.45)', 2, [6, 6]);

    if (chosen) {
      const to = toScreen(chosen.next);
      line(g, from, to, '#fff', 8);
      line(g, from, to, chosen.legal ? color : '#c1121f', 4);
      if (chosen.legal) {
        // Where coasting would carry the car the turn after.
        const after = { x: chosen.next.x + chosen.vel.x, y: chosen.next.y + chosen.vel.y };
        const q = toScreen(after);
        const safe = isSegmentOnTrack(trackFor(v), chosen.next, after);
        line(g, to, q, safe ? color : '#c1121f', 2.5, [3, 7]);
        g.save();
        g.translate(q.x, q.y);
        g.rotate(Math.PI / 4);
        g.fillStyle = '#fff';
        g.strokeStyle = safe ? color : '#c1121f';
        g.lineWidth = 3;
        g.fillRect(-r * 0.6, -r * 0.6, r * 1.2, r * 1.2);
        g.strokeRect(-r * 0.6, -r * 0.6, r * 1.2, r * 1.2);
        g.restore();
        if (!safe) drawCrossMark(g, q, r * 0.4, '#c1121f');
      }
    }

    cands.forEach((c, i) => {
      const p = toScreen(c.next);
      const hot = i === sel;
      if (!c.legal) {
        drawCrossMark(g, p, r * 0.62, c.occupied ? '#333' : '#c1121f');
        return;
      }
      const onCar = c.next.x === car.pos.x && c.next.y === car.pos.y;
      const rr = onCar ? Math.max(r * 1.35, zoom * 0.42) : hot ? r * 1.25 : r;
      g.beginPath();
      g.arc(p.x, p.y, rr, 0, Math.PI * 2);
      if (!onCar) {
        g.fillStyle = hot ? color : 'rgba(255,255,255,0.94)';
        g.fill();
      }
      g.strokeStyle = '#fff';
      g.lineWidth = 6;
      if (onCar) g.stroke();
      g.strokeStyle = color;
      g.lineWidth = 3;
      g.stroke();
      if (!onCar) {
        g.fillStyle = hot ? '#fff' : color;
        g.beginPath();
        g.arc(p.x, p.y, Math.max(2, r * 0.28), 0, Math.PI * 2);
        g.fill();
      }
    });

    if (chosen) {
      // Speed bubble, well above the finger.
      const to = toScreen(chosen.next);
      const text = chosen.legal ? `speed ${Math.hypot(chosen.vel.x, chosen.vel.y).toFixed(1)}` : 'crash';
      g.font = "700 14px 'JetBrains Mono', monospace";
      const bw = g.measureText(text).width + 16;
      const x = Math.max(bw / 2 + 4, Math.min(w - bw / 2 - 4, to.x));
      const y = to.y > 90 ? to.y - 64 : to.y + 64;
      g.fillStyle = '#111';
      g.fillRect(x - bw / 2, y - 13, bw, 26);
      g.fillStyle = '#ffd60a';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, x, y + 1);
    }
    g.restore();
  };

  // The track is baked twice: a soft whole-world image (once per track) under a sharp image of the current
  // viewport. While the camera moves both are only transformed; the sharp one is re-baked when it settles.
  let base: { track: Track; rect: Rect; canvas: HTMLCanvasElement } | null = null;
  let sharp: { track: Track; rect: Rect; zoom: number; w: number; h: number; canvas: HTMLCanvasElement } | null = null;
  let wheelTimer: ReturnType<typeof setTimeout> | null = null;

  const moving = () => camRaf !== 0 || wheelTimer !== null || gesture.mode === 'pan' || gesture.mode === 'pinch';

  const drawScenery = (g: CanvasRenderingContext2D, w: number, h: number, track: Track) => {
    if (!base || base.track !== track) {
      const rect = trackBounds(track, 7);
      base = { track, rect, canvas: bakeScene(track, rect, Math.min(32, Math.sqrt(1_400_000 / (rect.w * rect.h)))) };
      sharp = null;
    }
    const rect = { x: camX - w / 2 / zoom, y: camY - h / 2 / zoom, w: w / zoom, h: h / zoom };
    const stale =
      !sharp || sharp.track !== track || sharp.w !== w || sharp.h !== h || Math.abs(sharp.zoom - zoom) > 1e-3 ||
      Math.abs(sharp.rect.x - rect.x) > 1e-3 || Math.abs(sharp.rect.y - rect.y) > 1e-3;
    if (stale && !moving()) {
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      sharp = { track, rect, zoom, w, h, canvas: bakeScene(track, rect, zoom * dpr, sharp?.canvas) };
    }
    g.fillStyle = PAPER;
    g.fillRect(0, 0, w, h);
    for (const layer of [base, sharp]) {
      if (!layer || layer.track !== track) continue;
      const r = layer.rect;
      g.drawImage(layer.canvas, w / 2 + (r.x - camX) * zoom, h / 2 + (r.y - camY) * zoom, r.w * zoom, r.h * zoom);
    }
  };

  const pc = new PaperCanvas(wrap, draw);
  wrap.append(dock);
  // Canvas labels use the web font: repaint once it is in.
  void document.fonts
    ?.load("700 14px 'JetBrains Mono'")
    .then(() => pc.redraw())
    .catch(() => undefined);

  controls.append(
    mkBtn('−', 'Zoom out', () => {
      targetZoom = clampZoom(targetZoom / 1.3);
      userPanned = true;
      kickCamera();
    }),
    mkBtn('+', 'Zoom in', () => {
      targetZoom = clampZoom(targetZoom * 1.3);
      userPanned = true;
      kickCamera();
    }),
    mkBtn('◎', 'Follow active car', () => reframe()),
    mkBtn('⛶', 'Show full track', () => {
      if (view) fitTrack(view);
    }),
    mkBtn('?', 'How to drive: show hints', () => showCoach(0)),
  );

  /** Candidate under a screen position, only for points that can be played. */
  const hitCandidate = (p: Point): number => {
    if (!myTurn()) return -1;
    const cands = candidatesFor(view!, viewer!);
    const forced = cands.every((c) => !c.legal);
    let best = -1;
    let bestD = Math.max(18, Math.min(32, zoom * 0.6));
    cands.forEach((c, i) => {
      const q = toScreen(c.next);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bestD && (c.legal || forced)) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };

  /** Points packed tighter than this are too small for a fingertip: tapping zooms in instead. */
  const tooSmall = (e: PointerEvent) => e.pointerType === 'touch' && zoom < 34;

  crashBtn.addEventListener('click', () => {
    if (myTurn() && candidatesFor(view!, viewer!).every((c) => !c.legal)) ctx.act({ ax: 0, ay: 0 });
  });

  const zoomAt = (from: Point, to: Point, scale: number) => {
    const anchor = screenToWorld(from.x, from.y, pc.w, pc.h);
    zoom = clampZoom(zoom * scale);
    camX = anchor.x - (to.x - pc.w / 2) / zoom;
    camY = anchor.y - (to.y - pc.h / 2) / zoom;
    targetCamX = camX;
    targetCamY = camY;
    targetZoom = zoom;
    userPanned = true;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button > 0) return;
    const p = pc.point(e);
    try {
      pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    freezeCamera();
    hoverCand = -1;
    gesture.down(e.pointerId, p, tooSmall(e) ? -1 : hitCandidate(p));
    updateHud();
    pc.redraw();
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = pc.point(e);
    if (gesture.size === 0) {
      if (e.pointerType !== 'mouse') return;
      const hit = hitCandidate(p);
      pc.canvas.style.cursor = hit >= 0 ? 'pointer' : 'grab';
      if (hit !== hoverCand) {
        hoverCand = hit;
        updateHud();
        pc.redraw();
      }
      return;
    }
    const step = gesture.move(e.pointerId, p, hitCandidate(p));
    if (step.type === 'pan') {
      camX -= step.dx / zoom;
      camY -= step.dy / zoom;
      targetCamX = camX;
      targetCamY = camY;
      userPanned = true;
    } else if (step.type === 'pinch') zoomAt(step.from, step.to, step.scale);
    else if (step.type === 'none') return;
    updateHud();
    pc.redraw();
  };

  const onPointerUp = (e: PointerEvent) => {
    const p = pc.point(e);
    const { pick, tap } = gesture.up(e.pointerId, hitCandidate(p));
    if (pick >= 0 && myTurn()) {
      const c = candidatesFor(view!, viewer!)[pick]!;
      ctx.act({ ax: c.ax, ay: c.ay });
    } else if (tap && ((myTurn() && tooSmall(e)) || !userPanned)) reframe(); // the touch froze a camera glide: finish it
    updateHud();
    pc.redraw();
  };

  const onPointerCancel = (e: PointerEvent) => {
    gesture.cancel(e.pointerId);
    updateHud();
    pc.redraw();
  };

  const onPointerLeave = () => {
    if (hoverCand < 0) return;
    hoverCand = -1;
    updateHud();
    pc.redraw();
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = pc.point(e);
    freezeCamera();
    zoomAt(p, p, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    if (wheelTimer) clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTimer = null;
      pc.redraw();
    }, 140);
    pc.redraw();
  };

  pc.canvas.addEventListener('pointerdown', onPointerDown);
  pc.canvas.addEventListener('pointermove', onPointerMove);
  pc.canvas.addEventListener('pointerup', onPointerUp);
  pc.canvas.addEventListener('pointercancel', onPointerCancel);
  pc.canvas.addEventListener('pointerleave', onPointerLeave);
  pc.canvas.addEventListener('wheel', onWheel, { passive: false });

  let coachSeen = false;
  try {
    coachSeen = localStorage.getItem(COACH_KEY) === '1';
  } catch {
    /* private mode */
  }
  if (!coachSeen) showCoach(0);

  const updateHud = () => {
    const v = view;
    if (!v) return;
    const seat = canAct && viewer !== null ? viewer : v.turn;
    const car = v.cars[seat]!;
    const speed = Math.hypot(car.vel.x, car.vel.y).toFixed(1);
    const sel = gesture.size ? gesture.preview : hoverCand;
    const chosen = sel >= 0 && myTurn() ? candidatesFor(v, seat)[sel] : undefined;
    speedText.textContent = chosen ? `${speed} → ${Math.hypot(chosen.vel.x, chosen.vel.y).toFixed(1)}` : `Speed ${speed}`;
    speedText.style.setProperty('--ink', penColor(seat));
    lapText.textContent = `Lap ${Math.min(v.laps, car.lapsDone + 1)}/${v.laps} · ${trackFor(v).name}`;
    const forced = myTurn() && candidatesFor(v, seat).every((c) => !c.legal);
    crashBtn.hidden = !forced;
    readout.hidden = forced;
  };

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const fresh = !prev || v.moves < prev.moves || v.track !== prev.track || v.trackSeed !== prev.trackSeed;

      if (fresh) {
        moveAnimSeat = -1;
        crash = null;
        finishStart = -FINISH_MS;
      }
      let animMs = 0;
      if (!fresh && prev && v.moves > prev.moves) {
        // The car that was to move is the one that moved or crashed.
        const seat = prev.turn;
        const before = prev.cars[seat]!;
        const car = v.cars[seat]!;
        const speed = Math.hypot(car.vel.x, car.vel.y);
        const was = Math.hypot(before.vel.x, before.vel.y);
        if (car.crashes > before.crashes) {
          sounds.crash();
          try {
            navigator.vibrate?.(25);
          } catch {
            /* not supported */
          }
          if (!reduced?.matches) {
            crash = { seat, start: now };
            animMs = CRASH_MS;
          }
        } else {
          moveAnimSeat = seat;
          moveAnimStart = now;
          moveDur = reduced?.matches ? 0 : MOVE_MS;
          animMs = moveDur;
          sounds.engine(was, speed);
          const swerve = Math.abs(Math.atan2(before.vel.x * car.vel.y - before.vel.y * car.vel.x, before.vel.x * car.vel.x + before.vel.y * car.vel.y));
          if (was >= 3 && (swerve > 0.3 || speed < was - 0.9)) sounds.tyres(was);
        }
        if ((car.finished && !before.finished) || (v.winners?.length && !prev.winners)) {
          sounds.flag();
          if (!reduced?.matches) {
            finishStart = now;
            animMs = FINISH_MS;
          }
        }
      }

      const changed = fresh || v.moves !== lastMoves || v.turn !== lastTurn;
      const wasMine = myTurn();
      view = v;
      viewer = who;
      canAct = act;
      if (changed) {
        hoverCand = -1;
        gesture.disarm();
      }
      if (fresh || changed || wasMine !== myTurn()) {
        userPanned = false;
        reframe(fresh);
      }

      lastMoves = v.moves;
      lastTurn = v.turn;
      updateHud();
      if (animMs) pc.animate(animMs + 40);
      else pc.redraw();
    },
    destroy() {
      cancelAnimationFrame(camRaf);
      if (wheelTimer) clearTimeout(wheelTimer);
      pc.canvas.removeEventListener('pointerdown', onPointerDown);
      pc.canvas.removeEventListener('pointermove', onPointerMove);
      pc.canvas.removeEventListener('pointerup', onPointerUp);
      pc.canvas.removeEventListener('pointercancel', onPointerCancel);
      pc.canvas.removeEventListener('pointerleave', onPointerLeave);
      pc.canvas.removeEventListener('wheel', onWheel);
      pc.destroy();
      wrap.remove();
    },
  };
}
