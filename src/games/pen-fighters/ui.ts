/**
 * Pen Fighters canvas UI: open notebook desk, ballpoint pens, drag-back aim preview,
 * and deterministic keyframe replay with collision/fall effects.
 */
import { PaperCanvas } from '../../paper/canvas';
import {
  HAND_FONT,
  MARGIN,
  PENCIL,
  PENCIL_LIGHT,
  RULE,
  penColor,
  penDot,
  penLine,
  penSoft,
  penText,
} from '../../paper/pen';
import type { GameUI, Seat, UICtx } from '../types';
import type { PFAction, PFSettings, PFView } from './engine';
import {
  MIN_POWER,
  PEN_HALF_LEN,
  PEN_RADIUS,
  clamp,
  wrapAngle,
  type Keyframe,
  type Obstacle,
} from './physics';

const MAX_DRAG_WORLD = 110;
const CANCEL_DRAG_PX = 8;

interface DragState {
  pointerId: number;
  hit: number;
  gx: number;
  gy: number;
  px: number;
  py: number;
  angle: number;
  power: number;
  valid: boolean;
}

export function createUI(ctx: UICtx<PFAction, PFSettings>): GameUI<PFView> {
  let view: PFView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let drag: DragState | null = null;

  let activeReplayId = -1;
  let replayStart = 0;
  let replayDone = true;
  let playedHits = new Set<number>();
  let playedFalls = new Set<number>();
  const respawnAt = new Map<number, number>();
  let hoverPen = false;

  const wrap = document.createElement('div');
  wrap.className = 'pf-wrap';
  wrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;';
  ctx.mount.append(wrap);

  /** True when the desk is drawn rotated 90 degrees (tall portrait screens), so it fills a phone. */
  let rotated = false;
  let curScale = 1;
  /** Screen space kept free at the top / bottom for the badge and hint text. */
  const TEXT_BAND = 26;

  const layout = (w: number, h: number, v: PFView) => {
    const padWorld = 26;
    const worldW = v.initHw * 2 + padWorld * 2;
    const worldH = v.initHh * 2 + padWorld * 2;
    const availH = Math.max(1, h - TEXT_BAND * 2);
    const flat = Math.min(w / worldW, availH / worldH);
    const turned = Math.min(w / worldH, availH / worldW);
    const rot = turned > flat * 1.08;
    return { scale: rot ? turned : flat, cx: w / 2, cy: h / 2, rot };
  };

  const toWorld = (sx: number, sy: number, v: PFView) => {
    const { scale, cx, cy, rot } = layout(pc.w, pc.h, v);
    const dx = sx - cx;
    const dy = sy - cy;
    return rot ? { x: dy / scale, y: -dx / scale, scale } : { x: dx / scale, y: dy / scale, scale };
  };

  /** Draw screen-aligned (upright) content at a world point, even when the desk is rotated. */
  const upright = (g: CanvasRenderingContext2D, x: number, y: number, fn: () => void) => {
    g.save();
    g.translate(x, y);
    if (rotated) g.rotate(-Math.PI / 2);
    fn();
    g.restore();
  };

  let staticKey = '';
  const drawStatic = (g: CanvasRenderingContext2D, w: number, h: number) => {
    const v = view;
    if (!v) return;
    const l = layout(w, h, v);
    g.save();
    g.translate(l.cx, l.cy);
    if (l.rot) g.rotate(Math.PI / 2);
    g.scale(l.scale, l.scale);
    drawNotebook(g, v);
    g.restore();
  };

  const samplePose = (v: PFView, elapsed: number): { poses: ({ x: number; y: number; a: number } | null)[]; done: boolean } => {
    const frames = v.frames;
    if (!v.replaying || frames.length === 0) {
      return {
        poses: v.pens.map((p) => (p.onDesk ? { x: p.x, y: p.y, a: p.a } : null)),
        done: true,
      };
    }
    const last = frames[frames.length - 1]!;
    if (elapsed >= last.t) {
      return {
        poses: last.p.map((item) => (item ? { x: item[0], y: item[1], a: item[2] } : null)),
        done: elapsed >= v.replayDurMs,
      };
    }
    let idx = 0;
    while (idx + 1 < frames.length && frames[idx + 1]!.t <= elapsed) idx++;
    const f0: Keyframe = frames[idx]!;
    const f1: Keyframe = frames[Math.min(frames.length - 1, idx + 1)]!;
    const span = Math.max(1, f1.t - f0.t);
    const u = clamp((elapsed - f0.t) / span, 0, 1);

    const poses = f0.p.map((p0, i) => {
      const p1 = f1.p[i];
      if (!p0) return null;
      if (!p1) return { x: p0[0], y: p0[1], a: p0[2] };
      return {
        x: p0[0] + (p1[0] - p0[0]) * u,
        y: p0[1] + (p1[1] - p0[1]) * u,
        a: p0[2] + (p1[2] - p0[2]) * u,
      };
    });
    return { poses, done: false };
  };

  const drawNotebook = (g: CanvasRenderingContext2D, v: PFView) => {
    const { hw, hh, initHw, initHh } = v;
    const shrunk = hw < initHw - 1 || hh < initHh - 1;
    const suddenDeath = v.moves >= v.suddenDeathAt;

    // Ghost outline of original desk when shrunken
    if (shrunk) {
      g.save();
      g.setLineDash([7, 6]);
      g.strokeStyle = 'rgba(59, 59, 59, 0.25)';
      g.lineWidth = 1.6;
      g.strokeRect(-initHw, -initHh, initHw * 2, initHh * 2);
      g.restore();
    }

    // Notebook drop shadow onto the wooden desk
    g.save();
    g.fillStyle = 'rgba(60, 48, 28, 0.18)';
    g.beginPath();
    g.roundRect(-hw + 5, -hh + 7, hw * 2, hh * 2, 5);
    g.fill();

    // Open notebook pages
    g.fillStyle = '#fffdf6';
    g.beginPath();
    g.roundRect(-hw, -hh, hw * 2, hh * 2, 4);
    g.fill();

    // Clip interior rulings & spine to current notebook area
    g.save();
    g.beginPath();
    g.roundRect(-hw, -hh, hw * 2, hh * 2, 4);
    g.clip();

    // Subtle spine crease shading
    const grad = g.createLinearGradient(-16, 0, 16, 0);
    grad.addColorStop(0, 'rgba(60,50,30,0)');
    grad.addColorStop(0.5, 'rgba(60,50,30,0.09)');
    grad.addColorStop(1, 'rgba(60,50,30,0)');
    g.fillStyle = grad;
    g.fillRect(-16, -hh, 32, hh * 2);

    // Ruled horizontal lines
    g.strokeStyle = RULE;
    g.lineWidth = 1;
    for (let y = -hh + 24; y < hh; y += 22) {
      g.beginPath();
      g.moveTo(-hw, y);
      g.lineTo(hw, y);
      g.stroke();
    }

    // Red margin lines (left page & right page)
    g.strokeStyle = MARGIN;
    g.lineWidth = 1.3;
    const leftMargin = -hw + Math.min(36, hw * 0.22);
    const rightMargin = Math.min(26, hw * 0.2);
    if (leftMargin < -12) {
      g.beginPath();
      g.moveTo(leftMargin, -hh);
      g.lineTo(leftMargin, hh);
      g.stroke();
    }
    if (rightMargin > 8 && hw > 95) {
      g.beginPath();
      g.moveTo(rightMargin, -hh);
      g.lineTo(rightMargin, hh);
      g.stroke();
    }

    // Center spine line & spiral rings
    g.strokeStyle = 'rgba(59,59,59,0.38)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(0, -hh);
    g.lineTo(0, hh);
    g.stroke();

    for (let y = -hh + 18; y <= hh - 14; y += 24) {
      g.fillStyle = 'rgba(60,50,30,0.22)';
      g.beginPath();
      g.arc(-4.5, y, 2.1, 0, Math.PI * 2);
      g.arc(4.5, y, 2.1, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = PENCIL;
      g.lineWidth = 1.3;
      g.beginPath();
      g.arc(0, y, 4.8, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
    }

    // Page numbers
    penText(g, '1', -hw + 14, hh - 12, { size: 11, color: PENCIL_LIGHT, seed: 11 });
    penText(g, '2', hw - 14, hh - 12, { size: 11, color: PENCIL_LIGHT, seed: 12 });
    g.restore();

    // Outer hand-drawn edge of notebook (red alert tint in sudden death)
    const borderCol = suddenDeath ? '#d32f2f' : PENCIL;
    const borderW = suddenDeath ? 2.6 : 2;
    penLine(g, -hw, -hh, hw, -hh, { color: borderCol, width: borderW, seed: 1 });
    penLine(g, hw, -hh, hw, hh, { color: borderCol, width: borderW, seed: 2 });
    penLine(g, hw, hh, -hw, hh, { color: borderCol, width: borderW, seed: 3 });
    penLine(g, -hw, hh, -hw, -hh, { color: borderCol, width: borderW, seed: 4 });
    g.restore();
  };

  const drawObstacle = (g: CanvasRenderingContext2D, o: Obstacle) => {
    g.save();
    g.translate(o.x, o.y);
    g.rotate(o.a);

    // Shadow
    g.fillStyle = 'rgba(60, 48, 28, 0.16)';
    g.beginPath();
    g.roundRect(-o.hw + 2.5, -o.hh + 3, o.hw * 2, o.hh * 2, 3);
    g.fill();

    if (o.kind === 'eraser') {
      // Two-tone school eraser
      g.fillStyle = '#f8b4be';
      g.beginPath();
      g.roundRect(-o.hw, -o.hh, o.hw * 2, o.hh * 2, 3);
      g.fill();
      g.fillStyle = '#93c5fd';
      g.beginPath();
      g.roundRect(o.hw * 0.25, -o.hh, o.hw * 0.75, o.hh * 2, [0, 3, 3, 0]);
      g.fill();
      g.strokeStyle = PENCIL;
      g.lineWidth = 1.6;
      g.beginPath();
      g.roundRect(-o.hw, -o.hh, o.hw * 2, o.hh * 2, 3);
      g.stroke();
      penText(g, 'ERASER', -o.hw * 0.3, 0.5, { size: 8.5, color: '#6b3b44', seed: 30 });
    } else {
      // Wooden ruler with tick marks
      g.fillStyle = '#f4d98c';
      g.beginPath();
      g.roundRect(-o.hw, -o.hh, o.hw * 2, o.hh * 2, 2);
      g.fill();
      g.strokeStyle = PENCIL;
      g.lineWidth = 1.5;
      g.stroke();
      g.beginPath();
      for (let x = -o.hw + 6; x <= o.hw - 6; x += 6) {
        const major = Math.round(x) % 18 === 0;
        g.moveTo(x, -o.hh);
        g.lineTo(x, -o.hh + (major ? 5.5 : 3));
      }
      g.stroke();
      penText(g, '15 cm', 0, 2, { size: 8, color: '#6d5724', seed: 31 });
    }
    g.restore();
  };

  const drawBallpointPen = (
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    a: number,
    seat: number,
    highlight: boolean,
    respawnProg: number,
    alpha = 1,
  ) => {
    const ink = penColor(seat);
    const soft = penSoft(seat);
    const name = ctx.players[seat]?.name ?? `P${seat + 1}`;

    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    g.rotate(a);

    // Respawn ring pop
    if (respawnProg < 1) {
      g.save();
      g.strokeStyle = ink;
      g.globalAlpha = (1 - respawnProg) * 0.7;
      g.lineWidth = 2.2;
      g.beginPath();
      g.ellipse(0, 0, PEN_HALF_LEN * (0.7 + respawnProg * 0.6), PEN_RADIUS * (1.8 + respawnProg * 2), 0, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    // Active turn halo
    if (highlight) {
      g.save();
      g.strokeStyle = ink;
      g.fillStyle = soft;
      g.lineWidth = 2;
      g.beginPath();
      g.roundRect(-PEN_HALF_LEN - PEN_RADIUS - 4, -PEN_RADIUS - 4, (PEN_HALF_LEN + PEN_RADIUS + 4) * 2, (PEN_RADIUS + 4) * 2, PEN_RADIUS + 4);
      g.fill();
      g.stroke();
      g.restore();
    }

    // Pen shadow
    g.fillStyle = 'rgba(50, 40, 25, 0.22)';
    g.beginPath();
    g.roundRect(-PEN_HALF_LEN - 5 + 2, -PEN_RADIUS + 3, PEN_HALF_LEN * 2 + 10, PEN_RADIUS * 2, PEN_RADIUS);
    g.fill();

    const tailX = -PEN_HALF_LEN - PEN_RADIUS;
    const tipX = PEN_HALF_LEN + PEN_RADIUS;
    const coneStart = PEN_HALF_LEN - 10;

    // Clicker button at tail
    g.fillStyle = ink;
    g.strokeStyle = PENCIL;
    g.lineWidth = 1.3;
    g.beginPath();
    g.roundRect(tailX, -4.2, 8, 8.4, 2.5);
    g.fill();
    g.stroke();

    // Main pen barrel
    g.fillStyle = '#fffef9';
    g.beginPath();
    g.roundRect(tailX + 5, -PEN_RADIUS, coneStart - (tailX + 5) + 2, PEN_RADIUS * 2, 3);
    g.fill();

    // Coloured ink stripe & grip band
    g.fillStyle = ink;
    g.fillRect(tailX + 6, -3.5, coneStart - (tailX + 6) - 10, 7);
    g.fillStyle = soft;
    g.fillRect(coneStart - 12, -PEN_RADIUS, 12, PEN_RADIUS * 2);

    // Barrel outline
    g.strokeStyle = PENCIL;
    g.lineWidth = 1.6;
    g.beginPath();
    g.roundRect(tailX + 5, -PEN_RADIUS, coneStart - (tailX + 5), PEN_RADIUS * 2, 3);
    g.stroke();

    // Pocket clip on tail
    g.fillStyle = ink;
    g.beginPath();
    g.roundRect(tailX + 8, -PEN_RADIUS - 2, 18, 3.2, 1.5);
    g.fill();
    g.stroke();

    // Tapered plastic/metal nose cone
    g.fillStyle = '#e8e4d8';
    g.beginPath();
    g.moveTo(coneStart, -PEN_RADIUS);
    g.lineTo(tipX - 5, -2.5);
    g.lineTo(tipX - 5, 2.5);
    g.lineTo(coneStart, PEN_RADIUS);
    g.closePath();
    g.fill();
    g.stroke();

    // Ballpoint tip + ink dot
    g.fillStyle = '#6b7280';
    g.beginPath();
    g.moveTo(tipX - 5, -2.5);
    g.lineTo(tipX, 0);
    g.lineTo(tipX - 5, 2.5);
    g.closePath();
    g.fill();
    penDot(g, tipX - 0.5, 0, 1.7, ink);

    // Seat initial on barrel
    g.save();
    g.fillStyle = '#fffdf6';
    g.font = `bold 8.5px ${HAND_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name.slice(0, 2).toUpperCase(), -7, 0.5);
    g.restore();

    g.restore();
  };

  const drawAimPreview = (g: CanvasRenderingContext2D, d: DragState, seat: Seat) => {
    const ink = penColor(seat);
    const soft = penSoft(seat);

    // Contact point ring on pen
    g.save();
    g.fillStyle = soft;
    g.strokeStyle = ink;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(d.gx, d.gy, 6.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();

    // Pullback slingshot line (clamped visually)
    const pullLen = Math.hypot(d.px - d.gx, d.py - d.gy);
    const visPull = Math.min(pullLen, MAX_DRAG_WORLD);
    const pullAngle = Math.atan2(d.py - d.gy, d.px - d.gx);
    const ex = d.gx + Math.cos(pullAngle) * visPull;
    const ey = d.gy + Math.sin(pullAngle) * visPull;

    g.setLineDash([4, 4]);
    g.strokeStyle = 'rgba(59,59,59,0.45)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(d.gx, d.gy);
    g.lineTo(ex, ey);
    g.stroke();
    g.setLineDash([]);
    penDot(g, ex, ey, 3.5, PENCIL);

    if (!d.valid) {
      g.restore();
      return;
    }

    // Forward direction & power arrow (no outcome prediction!)
    const arrowLen = 22 + d.power * 86;
    const ax = d.gx + Math.cos(d.angle) * arrowLen;
    const ay = d.gy + Math.sin(d.angle) * arrowLen;

    g.strokeStyle = ink;
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(d.gx, d.gy);
    g.lineTo(ax, ay);
    g.stroke();

    // Arrowhead
    const head = 10;
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(ax - Math.cos(d.angle - 0.45) * head, ay - Math.sin(d.angle - 0.45) * head);
    g.lineTo(ax - Math.cos(d.angle + 0.45) * head, ay - Math.sin(d.angle + 0.45) * head);
    g.closePath();
    g.fill();

    // Power percentage readout
    const pct = Math.round(d.power * 100);
    const spinHint = Math.abs(d.hit) > 0.25 ? ' · spin' : '';
    upright(g, ax + Math.cos(d.angle) * 22, ay + Math.sin(d.angle) * 22, () =>
      penText(g, `${pct}%${spinHint}`, 0, 0, { size: 12 / Math.max(0.6, curScale), color: ink, seed: 99 }),
    );
    g.restore();
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    // Subtle wooden desk surface behind the open notebook
    g.save();
    g.fillStyle = 'rgba(196, 174, 134, 0.28)';
    g.fillRect(0, 0, w, h);
    g.restore();

    const { scale, cx, cy, rot } = layout(w, h, v);
    rotated = rot;
    curScale = scale;
    const elapsed = v.replaying ? Math.max(0, now - replayStart) : 0;

    // Sync replay sound effects to elapsed animation clock
    if (v.replaying) {
      for (let i = 0; i < v.hits.length; i++) {
        if (!playedHits.has(i) && elapsed >= v.hits[i]!) {
          playedHits.add(i);
          ctx.sound('hit');
        }
      }
      for (let i = 0; i < v.falls.length; i++) {
        if (!playedFalls.has(i) && elapsed >= v.falls[i]!.t) {
          playedFalls.add(i);
          ctx.sound('miss');
        }
      }
    }

    const sampled = samplePose(v, elapsed);
    if (v.replaying && sampled.done) replayDone = true;

    g.save();
    g.translate(cx, cy);
    if (rot) g.rotate(Math.PI / 2);
    g.scale(scale, scale);

    // (The notebook itself lives in the cached static layer.)

    for (const o of v.obstacles) drawObstacle(g, o);

    // Draw falling pen fade-out briefly when a pen drops off during replay
    if (v.replaying) {
      for (const fall of v.falls) {
        const dt = elapsed - fall.t;
        if (dt >= 0 && dt <= 360) {
          const alpha = 1 - dt / 360;
          const drift = 1 + dt * 0.0012;
          drawBallpointPen(g, fall.x * drift, fall.y * drift, fall.seat + dt * 0.01, fall.seat, false, 1, alpha * 0.7);
          upright(g, fall.x, fall.y - dt * 0.04, () =>
            penText(g, 'OUT!', 0, 0, { size: 14 / Math.max(0.6, scale), color: penColor(fall.seat), alpha, seed: fall.seat + 70 }),
          );
        }
      }
    }

    // Draw on-desk pens
    for (let i = 0; i < v.n; i++) {
      const pose = sampled.poses[i];
      if (!pose) continue;
      const isActive = !v.replaying && v.turn === i && canAct && viewer === i;
      const rStart = respawnAt.get(i);
      const rProg = rStart !== undefined ? clamp((now - rStart) / 420, 0, 1) : 1;
      drawBallpointPen(g, pose.x, pose.y, pose.a, i, isActive || (!v.replaying && v.turn === i && v.pens.filter((p) => p.lives > 0).length > 1), rProg);
    }

    // Collision sparks during replay
    if (v.replaying) {
      for (const hitT of v.hits) {
        const dt = elapsed - hitT;
        if (dt >= 0 && dt <= 220) {
          const p = dt / 220;
          g.save();
          g.globalAlpha = 1 - p;
          g.strokeStyle = '#ea580c';
          g.lineWidth = 2;
          // Draw subtle burst at active mover position if available
          const moverPose = sampled.poses[v.lastFlickSeat];
          if (moverPose) {
            const r0 = 8 + p * 14;
            const r1 = 15 + p * 22;
            for (let k = 0; k < 6; k++) {
              const ang = (k / 6) * Math.PI * 2 + hitT * 0.01;
              g.beginPath();
              g.moveTo(moverPose.x + Math.cos(ang) * r0, moverPose.y + Math.sin(ang) * r0);
              g.lineTo(moverPose.x + Math.cos(ang) * r1, moverPose.y + Math.sin(ang) * r1);
              g.stroke();
            }
          }
          g.restore();
        }
      }
    }

    if (drag && canAct && viewer !== null) {
      drawAimPreview(g, drag, viewer);
    }

    g.restore();

    // Screen-space text (always upright, readable at any scale)
    const suddenDeath = v.moves >= v.suddenDeathAt;
    const badge = suddenDeath ? 'SUDDEN DEATH · Desk shrinking!' : `Flick ${v.moves} · sudden death after ${v.suddenDeathAt}`;
    penText(g, badge, w / 2, TEXT_BAND / 2 + 2, {
      size: 13,
      color: suddenDeath ? '#d32f2f' : PENCIL,
      seed: 5,
    });
    if (canAct && !drag && v.moves < 3) {
      penText(g, 'Drag back from your pen to flick · ends add spin!', w / 2, h - TEXT_BAND / 2 - 2, {
        size: 13,
        color: PENCIL,
        alpha: 0.75,
        seed: 88,
      });
    }
  };

  const pc = new PaperCanvas(wrap, draw, drawStatic);

  /** Project a world point onto viewer's pen capsule; returns grab info if close enough. */
  const hitActivePen = (wx: number, wy: number, scale: number, v: PFView, seat: Seat): { hit: number; gx: number; gy: number } | null => {
    const p = v.pens[seat];
    if (!p || !p.onDesk || p.lives <= 0) return null;
    const ux = Math.cos(p.a);
    const uy = Math.sin(p.a);
    const dx = wx - p.x;
    const dy = wy - p.y;
    const proj = clamp(dx * ux + dy * uy, -PEN_HALF_LEN, PEN_HALF_LEN);
    const gx = p.x + ux * proj;
    const gy = p.y + uy * proj;
    const dist = Math.hypot(wx - gx, wy - gy);
    const maxDist = Math.max(PEN_RADIUS + 14, 32 / Math.max(0.4, scale));
    if (dist > maxDist) return null;
    return { hit: proj / PEN_HALF_LEN, gx, gy };
  };

  const updateDragAim = (d: DragState, wx: number, wy: number, scale: number) => {
    d.px = wx;
    d.py = wy;
    const dx = d.gx - wx;
    const dy = d.gy - wy;
    const worldDist = Math.hypot(dx, dy);
    const pxDist = worldDist * scale;
    d.valid = pxDist >= CANCEL_DRAG_PX;
    d.angle = wrapAngle(Math.atan2(dy, dx));
    d.power = clamp(worldDist / MAX_DRAG_WORLD, MIN_POWER, 1);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || viewer === null || !view || view.replaying) return;
    if (viewer !== view.turn || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pt = pc.point(e);
    const w = toWorld(pt.x, pt.y, view);
    const grab = hitActivePen(w.x, w.y, w.scale, view, viewer);
    if (!grab) return;
    drag = {
      pointerId: e.pointerId,
      hit: grab.hit,
      gx: grab.gx,
      gy: grab.gy,
      px: w.x,
      py: w.y,
      angle: 0,
      power: MIN_POWER,
      valid: false,
    };
    try {
      pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without active pointerId
    }
    pc.redraw();
  };

  const onMove = (e: PointerEvent) => {
    if (!view) return;
    const pt = pc.point(e);
    const w = toWorld(pt.x, pt.y, view);
    if (drag && e.pointerId === drag.pointerId) {
      updateDragAim(drag, w.x, w.y, w.scale);
      pc.redraw();
      return;
    }
    if (e.pointerType === 'mouse' && canAct && viewer !== null && !view.replaying && viewer === view.turn) {
      const over = hitActivePen(w.x, w.y, w.scale, view, viewer) !== null;
      if (over !== hoverPen) {
        hoverPen = over;
        pc.canvas.style.cursor = over ? 'grab' : 'default';
      }
    }
  };

  const finishDrag = (e: PointerEvent, commit: boolean) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    pc.canvas.style.cursor = 'default';
    if (commit && d.valid && canAct && view && !view.replaying) {
      ctx.act({ hit: d.hit, angle: d.angle, power: d.power });
    }
    pc.redraw();
  };

  const onUp = (e: PointerEvent) => finishDrag(e, true);
  const onCancel = (e: PointerEvent) => finishDrag(e, false);

  pc.canvas.addEventListener('pointerdown', onDown);
  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerup', onUp);
  pc.canvas.addEventListener('pointercancel', onCancel);

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();

      if (v.replaying && v.replayId !== activeReplayId) {
        activeReplayId = v.replayId;
        replayStart = now;
        replayDone = false;
        playedHits.clear();
        playedFalls.clear();
        ctx.sound('pen');
        pc.animate(v.replayDurMs + 120);
      } else if (!v.replaying && !replayDone) {
        replayDone = true;
      }

      if (prev) {
        for (let i = 0; i < v.n; i++) {
          if (!prev.pens[i]?.onDesk && v.pens[i]?.onDesk) {
            respawnAt.set(i, now);
            pc.animate(450);
          }
        }
      }

      const key = `${v.hw},${v.hh},${v.moves >= v.suddenDeathAt}`;
      view = v;
      if (key !== staticKey) {
        staticKey = key;
        pc.invalidateStatic();
      }
      viewer = who;
      canAct = act;
      if (!act) {
        drag = null;
        hoverPen = false;
        pc.canvas.style.cursor = 'default';
      }
      pc.redraw();
    },
    destroy() {
      pc.canvas.removeEventListener('pointerdown', onDown);
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerup', onUp);
      pc.canvas.removeEventListener('pointercancel', onCancel);
      pc.destroy();
      wrap.remove();
    },
  };
}
