/**
 * Paper Racing: pen-on-graph-paper canvas UI with pan, pinch/wheel zoom, camera follow, and animated trails.
 */
import { MAX_DPR, PaperCanvas, progress } from '../../paper/canvas';
import { HAND_FONT, penCircle, penColor, penCross, penDot, penLine, penSoft } from '../../paper/pen';
import type { GameUI, Seat, UICtx } from '../types';
import { bakeScene, PAPER, trackBounds, type Rect } from './art';
import { candidatesFor, trackFor, type CandidateMove, type PRAction, type PRSettings, type PRView } from './engine';
import type { Point, Track } from './tracks';

const MOVE_MS = 240;
const MIN_ZOOM = 8;
const MAX_ZOOM = 64;

const CSS = `
.pr-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.pr-hud {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  pointer-events: none;
  max-width: calc(100% - 16px);
}
.pr-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 253, 246, 0.92);
  border: 1.5px solid #cfc6ad;
  font-size: 0.92rem;
  font-weight: 700;
  color: #2b2b2b;
  box-shadow: 1px 2px 0 rgba(60, 50, 30, 0.08);
}
.pr-pill-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex: none;
}
.pr-pill-dim {
  color: #7a7466;
  font-weight: 500;
  font-size: 0.85rem;
}
.pr-controls {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 3;
  display: flex;
  gap: 6px;
}
.pr-btn {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  border: 1.5px solid #b8ad8f;
  background: rgba(255, 253, 246, 0.92);
  color: #2b2b2b;
  font-weight: 700;
  font-size: 1.1rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 1px 2px 0 rgba(60, 50, 30, 0.08);
}
.pr-btn:hover { background: #f1ecdc; }
.pr-btn:active { transform: scale(0.95); }
.pr-crash-banner {
  position: absolute;
  left: 50%;
  bottom: 56px;
  transform: translateX(-50%);
  z-index: 4;
  padding: 8px 16px;
  border-radius: 12px;
  border: 2px solid #d32f2f;
  background: rgba(255, 253, 246, 0.96);
  color: #b91c1c;
  font-weight: 700;
  font-size: 1rem;
  box-shadow: 2px 3px 0 rgba(211, 47, 47, 0.22);
  white-space: nowrap;
}
`;

function ensureStyles(): void {
  if (document.getElementById('pr-styles')) return;
  const s = document.createElement('style');
  s.id = 'pr-styles';
  s.textContent = CSS;
  document.head.append(s);
}

export function createUI(ctx: UICtx<PRAction, PRSettings>): GameUI<PRView> {
  ensureStyles();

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
  let camInitialized = false;
  let userPanned = false;

  // Animation state for newly drawn move segments.
  let moveAnimSeat = -1;
  let moveAnimStart = 0;
  let lastMoves = -1;
  let lastTurn = -1;

  // Multi-pointer pan / pinch / tap tracking.
  const pointers = new Map<number, { x: number; y: number }>();
  let tapPointerId: number | null = null;
  let tapStart = { x: 0, y: 0 };
  let movedFar = false;
  let lastPinchDist = 0;
  let lastPinchMid = { x: 0, y: 0 };
  let camRaf = 0;

  const wrap = document.createElement('div');
  wrap.className = 'pr-wrap';

  const hud = document.createElement('div');
  hud.className = 'pr-hud';
  const speedPill = document.createElement('div');
  speedPill.className = 'pr-pill';
  const lapPill = document.createElement('div');
  lapPill.className = 'pr-pill';
  const speedDot = document.createElement('span');
  speedDot.className = 'pr-pill-dot';
  const speedText = document.createElement('span');
  const speedVec = document.createElement('span');
  speedVec.className = 'pr-pill-dim';
  speedPill.append(speedDot, speedText, speedVec);
  const lapText = document.createElement('span');
  lapPill.append(lapText);
  hud.append(speedPill, lapPill);

  const crashBtn = document.createElement('button');
  crashBtn.type = 'button';
  crashBtn.className = 'pr-crash-banner';
  crashBtn.hidden = true;
  crashBtn.textContent = 'Every option crashes — tap to crash!';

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

  wrap.append(hud, crashBtn, controls);
  ctx.mount.append(wrap);

  const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

  const screenToWorld = (sx: number, sy: number, w: number, h: number): Point => ({
    x: camX + (sx - w / 2) / zoom,
    y: camY + (sy - h / 2) / zoom,
  });

  const focusCar = (v: PRView, resetZoom = false) => {
    const track = trackFor(v);
    const car = v.cars[v.turn] ?? v.cars[0];
    if (!car) return;
    targetCamX = Math.max(1, Math.min(track.cols - 1, car.pos.x + car.vel.x * 0.45));
    targetCamY = Math.max(1, Math.min(track.rows - 1, car.pos.y + car.vel.y * 0.45));
    if (resetZoom) {
      const base = Math.min(pc.w, pc.h) / 21;
      targetZoom = clampZoom(base);
    }
    userPanned = false;
    kickCamera();
  };

  const fitTrack = (v: PRView) => {
    const track = trackFor(v);
    targetCamX = track.cols / 2;
    targetCamY = track.rows / 2;
    const z = Math.min((pc.w - 36) / track.cols, (pc.h - 48) / track.rows);
    targetZoom = clampZoom(z);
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

  const drawCarMarker = (
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    vx: number,
    vy: number,
    seat: Seat,
    active: boolean,
    out: boolean,
    skipTurns: number,
    dirFallback: Point,
  ) => {
    const color = penColor(seat);
    const angle = vx === 0 && vy === 0 ? Math.atan2(dirFallback.y, dirFallback.x) : Math.atan2(vy, vx);

    if (active && !out) {
      g.save();
      g.fillStyle = penSoft(seat);
      g.beginPath();
      g.arc(x, y, 0.56, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    g.save();
    g.translate(x, y);
    g.rotate(angle);
    // Little pen-drawn top-down racecar / arrow capsule.
    g.fillStyle = out ? 'rgba(120,120,120,0.45)' : color;
    g.strokeStyle = '#fffdf6';
    g.lineWidth = 1.6 / zoom;
    g.beginPath();
    g.moveTo(0.42, 0);
    g.lineTo(-0.26, -0.25);
    g.lineTo(-0.18, 0);
    g.lineTo(-0.26, 0.25);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();

    if (out) {
      penCross(g, x, y, 0.34, { color: '#d32f2f', width: 2.4 / zoom, wobble: 0.03, seed: seat + 700 });
    } else if (skipTurns > 0) {
      g.save();
      g.font = `700 ${0.5}px ${HAND_FONT}`;
      g.fillStyle = color;
      g.textAlign = 'center';
      g.textBaseline = 'bottom';
      g.fillText(`⏸${skipTurns}`, x, y - 0.38);
      g.restore();
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const track = trackFor(v);
    drawScenery(g, w, h, track);

    g.save();
    g.translate(w / 2, h / 2);
    g.scale(zoom, zoom);
    g.translate(-camX, -camY);

    // Draw each car's dotted pen trail + dots.
    const animProg = progress(now, moveAnimStart, MOVE_MS);
    let activeDrawPos: Point | null = null;

    for (let seat = 0; seat < v.cars.length; seat++) {
      const car = v.cars[seat]!;
      const color = penColor(seat);
      const trail = car.trail;
      const isAnimating = seat === moveAnimSeat && animProg < 1 && trail.length >= 2;

      // Trail segments.
      g.save();
      g.strokeStyle = color;
      g.lineWidth = (seat === v.turn ? 2.4 : 1.9) / zoom;
      g.lineCap = 'round';
      g.setLineDash([0.14, 0.22]);
      if (car.out) g.globalAlpha = 0.45;
      g.beginPath();
      const segLimit = isAnimating ? trail.length - 1 : trail.length;
      for (let i = 1; i < segLimit; i++) {
        g.moveTo(trail[i - 1]!.x, trail[i - 1]!.y);
        g.lineTo(trail[i]!.x, trail[i]!.y);
      }
      g.stroke();
      g.restore();

      // Animated newest segment.
      let drawPos = car.pos;
      if (isAnimating) {
        const a = trail[trail.length - 2]!;
        const b = trail[trail.length - 1]!;
        const cx = a.x + (b.x - a.x) * animProg;
        const cy = a.y + (b.y - a.y) * animProg;
        drawPos = { x: cx, y: cy };
        g.save();
        g.strokeStyle = color;
        g.lineWidth = 2.6 / zoom;
        g.lineCap = 'round';
        g.setLineDash([0.14, 0.22]);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(cx, cy);
        g.stroke();
        g.restore();
      }
      if (seat === v.turn) activeDrawPos = drawPos;

      // Dots at visited points.
      const dotR = Math.max(0.1, 2.6 / zoom);
      const dotLimit = isAnimating ? trail.length - 1 : trail.length;
      for (let i = 0; i < dotLimit; i++) {
        penDot(g, trail[i]!.x, trail[i]!.y, dotR, color);
      }
    }

    // Draw cars on top of trails.
    for (let seat = 0; seat < v.cars.length; seat++) {
      const car = v.cars[seat]!;
      const p = seat === v.turn && activeDrawPos ? activeDrawPos : car.pos;
      drawCarMarker(g, p.x, p.y, car.vel.x, car.vel.y, seat, seat === v.turn && v.winners === null, car.out, car.skipTurns, track.finishDir);
    }

    // Draw the 9 candidate points for the current acting player.
    if (canAct && viewer !== null && v.winners === null && viewer === v.turn) {
      const car = v.cars[viewer]!;
      const cands = candidatesFor(v, viewer);
      const color = penColor(viewer);
      const coastX = car.pos.x + car.vel.x;
      const coastY = car.pos.y + car.vel.y;

      // Faint ghost velocity line to center of 3x3 grid.
      if (car.vel.x !== 0 || car.vel.y !== 0) {
        g.save();
        g.strokeStyle = color;
        g.globalAlpha = 0.32;
        g.lineWidth = 1.6 / zoom;
        g.setLineDash([0.16, 0.16]);
        g.beginPath();
        g.moveTo(car.pos.x, car.pos.y);
        g.lineTo(coastX, coastY);
        g.stroke();
        g.restore();
      }

      // Faint 3x3 candidate box frame.
      g.save();
      g.strokeStyle = color;
      g.globalAlpha = 0.16;
      g.lineWidth = 1.1 / zoom;
      g.strokeRect(coastX - 1, coastY - 1, 2, 2);
      g.restore();

      // Hover preview segment.
      if (hoverCand >= 0) {
        const hc = cands[hoverCand];
        if (hc && hc.legal) {
          penLine(g, car.pos.x, car.pos.y, hc.next.x, hc.next.y, {
            color,
            width: 2.5 / zoom,
            alpha: 0.5,
            wobble: 0.04,
            seed: hoverCand + 33,
          });
        }
      }

      for (let i = 0; i < cands.length; i++) {
        const c = cands[i]!;
        const isHover = i === hoverCand;
        if (c.legal) {
          g.save();
          g.fillStyle = isHover ? color : penSoft(viewer);
          g.globalAlpha = isHover ? 0.35 : 0.85;
          g.beginPath();
          g.arc(c.next.x, c.next.y, isHover ? 0.42 : 0.34, 0, Math.PI * 2);
          g.fill();
          g.restore();

          penCircle(g, c.next.x, c.next.y, isHover ? 0.4 : 0.33, {
            color,
            width: (isHover ? 2.6 : 1.9) / zoom,
            wobble: 0.03,
            seed: i + 100,
          });
          penDot(g, c.next.x, c.next.y, Math.max(0.1, 3.2 / zoom), color);
        } else {
          // Illegal candidate: crossed out.
          penCross(g, c.next.x, c.next.y, 0.26, {
            color: c.occupied ? color : '#d32f2f',
            width: 1.9 / zoom,
            alpha: 0.65,
            wobble: 0.025,
            seed: i + 200,
          });
        }
      }
    }

    g.restore();
  };

  // The track is baked twice: a soft whole-world image (once per track) under a sharp image of the current
  // viewport. While the camera moves both are only transformed; the sharp one is re-baked when it settles.
  let base: { track: Track; rect: Rect; canvas: HTMLCanvasElement } | null = null;
  let sharp: { track: Track; rect: Rect; zoom: number; w: number; h: number; canvas: HTMLCanvasElement } | null = null;
  let wheelTimer: ReturnType<typeof setTimeout> | null = null;

  const moving = () => camRaf !== 0 || wheelTimer !== null || (pointers.size > 0 && movedFar);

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

  controls.append(
    mkBtn('+', 'Zoom in', () => {
      targetZoom = clampZoom(targetZoom * 1.25);
      kickCamera();
    }),
    mkBtn('−', 'Zoom out', () => {
      targetZoom = clampZoom(targetZoom / 1.25);
      kickCamera();
    }),
    mkBtn('⌖', 'Follow active car', () => {
      if (view) focusCar(view, false);
    }),
    mkBtn('⛶', 'Fit full track', () => {
      if (view) fitTrack(view);
    }),
  );

  const hitCandidate = (sx: number, sy: number): { idx: number; cands: CandidateMove[]; allIllegal: boolean } | null => {
    const v = view;
    if (!v || !canAct || viewer === null || v.winners !== null || viewer !== v.turn) return null;
    const cands = candidatesFor(v, viewer);
    const allIllegal = cands.every((c) => !c.legal);
    const wp = screenToWorld(sx, sy, pc.w, pc.h);
    const maxDistWorld = Math.max(0.55, 26 / zoom);
    let best = -1;
    let bestD = maxDistWorld;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i]!;
      const d = Math.hypot(wp.x - c.next.x, wp.y - c.next.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return null;
    return { idx: best, cands, allIllegal };
  };

  const submitCandidate = (c: CandidateMove) => {
    hoverCand = -1;
    ctx.act({ ax: c.ax, ay: c.ay });
  };

  crashBtn.addEventListener('click', () => {
    if (!view || !canAct || viewer === null || viewer !== view.turn) return;
    const cands = candidatesFor(view, viewer);
    if (cands.every((c) => !c.legal)) {
      ctx.act({ ax: 0, ay: 0 });
    }
  });

  const onPointerDown = (e: PointerEvent) => {
    const p = pc.point(e);
    try {
      pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      tapPointerId = e.pointerId;
      tapStart = p;
      movedFar = false;
    } else if (pointers.size === 2) {
      tapPointerId = null;
      movedFar = true;
      const pts = Array.from(pointers.values());
      lastPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y) || 1;
      lastPinchMid = { x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 };
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = pc.point(e);
    const prev = pointers.get(e.pointerId);
    if (prev) {
      pointers.set(e.pointerId, p);
      if (pointers.size === 1) {
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        if (!movedFar && Math.hypot(p.x - tapStart.x, p.y - tapStart.y) > 7) {
          movedFar = true;
        }
        if (movedFar) {
          camX -= dx / zoom;
          camY -= dy / zoom;
          targetCamX = camX;
          targetCamY = camY;
          userPanned = true;
          hoverCand = -1;
          pc.redraw();
        }
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y) || 1;
        const mid = { x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 };
        const midWorldBefore = screenToWorld(lastPinchMid.x, lastPinchMid.y, pc.w, pc.h);
        zoom = clampZoom(zoom * (dist / lastPinchDist));
        targetZoom = zoom;
        // Keep midpoint anchored under fingers.
        camX = midWorldBefore.x - (mid.x - pc.w / 2) / zoom;
        camY = midWorldBefore.y - (mid.y - pc.h / 2) / zoom;
        targetCamX = camX;
        targetCamY = camY;
        lastPinchDist = dist;
        lastPinchMid = mid;
        userPanned = true;
        pc.redraw();
      }
      return;
    }

    if (e.pointerType === 'mouse') {
      const h = hitCandidate(p.x, p.y);
      const nextHover = h && (h.cands[h.idx]!.legal || h.allIllegal) ? h.idx : -1;
      if (nextHover !== hoverCand) {
        hoverCand = nextHover;
        pc.canvas.style.cursor = nextHover >= 0 ? 'pointer' : 'grab';
        pc.redraw();
      } else if (nextHover < 0) {
        pc.canvas.style.cursor = 'grab';
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const p = pc.point(e);
    if (e.pointerId === tapPointerId && !movedFar) {
      const h = hitCandidate(p.x, p.y);
      if (h) {
        const c = h.cands[h.idx]!;
        if (c.legal || h.allIllegal) submitCandidate(c);
      }
    }
    pointers.delete(e.pointerId);
    if (pointers.size === 0) tapPointerId = null;
    pc.redraw();
  };

  const onPointerCancel = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (e.pointerId === tapPointerId) tapPointerId = null;
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = pc.point(e);
    const before = screenToWorld(p.x, p.y, pc.w, pc.h);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoom = clampZoom(zoom * factor);
    targetZoom = zoom;
    camX = before.x - (p.x - pc.w / 2) / zoom;
    camY = before.y - (p.y - pc.h / 2) / zoom;
    targetCamX = camX;
    targetCamY = camY;
    userPanned = true;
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
  pc.canvas.addEventListener('wheel', onWheel, { passive: false });

  const updateHud = (v: PRView, who: Seat | null, act: boolean) => {
    const hudSeat = act && who !== null ? who : v.turn;
    const car = v.cars[hudSeat] ?? v.cars[0]!;
    const speed = Math.hypot(car.vel.x, car.vel.y);
    const pName = ctx.players[hudSeat]?.name ?? `P${hudSeat + 1}`;
    const vxStr = car.vel.x >= 0 ? `+${car.vel.x}` : `${car.vel.x}`;
    const vyStr = car.vel.y >= 0 ? `+${car.vel.y}` : `${car.vel.y}`;
    speedDot.style.background = penColor(hudSeat);
    speedText.textContent = `${pName} · Speed ${speed.toFixed(1)}`;
    speedVec.textContent = `(${vxStr}, ${vyStr})`;

    const curLap = Math.min(v.laps, car.lapsDone + 1);
    const track = trackFor(v);
    lapText.textContent = `${track.name} · Lap ${curLap}/${v.laps}`;

    const forcedCrash = act && who !== null && who === v.turn && v.winners === null && candidatesFor(v, who).every((c) => !c.legal);
    crashBtn.hidden = !forcedCrash;
  };

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const fresh = !prev || v.moves < prev.moves || v.track !== prev.track || v.trackSeed !== prev.trackSeed;

      if (!fresh && prev && v.moves > prev.moves) {
        // Detect which car moved or crashed for sound + segment animation.
        let movedSeat = prev.turn;
        for (let i = 0; i < v.cars.length; i++) {
          const a = v.cars[i]!.pos;
          const b = prev.cars[i]!.pos;
          if (a.x !== b.x || a.y !== b.y) {
            movedSeat = i;
            break;
          }
        }
        const prevCar = prev.cars[movedSeat]!;
        const nextCar = v.cars[movedSeat]!;
        if (nextCar.crashes > prevCar.crashes) {
          ctx.sound('hit');
        } else {
          moveAnimSeat = movedSeat;
          moveAnimStart = now;
          ctx.sound(nextCar.finished ? 'claim' : 'pen');
        }
      }

      view = v;
            viewer = who;
      canAct = act;
      if (!act) hoverCand = -1;

      if (!camInitialized || fresh) {
        camInitialized = true;
        userPanned = false;
        const track = trackFor(v);
        const car = v.cars[v.turn] ?? v.cars[0];
        camX = car ? car.pos.x : track.cols / 2;
        camY = car ? car.pos.y : track.rows / 2;
        zoom = clampZoom(Math.min(pc.w || 400, pc.h || 400) / 21);
        targetCamX = camX;
        targetCamY = camY;
        targetZoom = zoom;
      } else if ((v.turn !== lastTurn || v.moves !== lastMoves) && !userPanned) {
        focusCar(v, false);
      } else if (v.turn !== lastTurn) {
        // New turn brings camera smoothly back to active car.
        focusCar(v, false);
      }

      lastMoves = v.moves;
      lastTurn = v.turn;
      updateHud(v, who, act);
      pc.animate(MOVE_MS + 60);
    },
    destroy() {
      cancelAnimationFrame(camRaf);
      if (wheelTimer) clearTimeout(wheelTimer);
      pc.canvas.removeEventListener('pointerdown', onPointerDown);
      pc.canvas.removeEventListener('pointermove', onPointerMove);
      pc.canvas.removeEventListener('pointerup', onPointerUp);
      pc.canvas.removeEventListener('pointercancel', onPointerCancel);
      pc.canvas.removeEventListener('wheel', onWheel);
      pc.destroy();
      wrap.remove();
    },
  };
}
