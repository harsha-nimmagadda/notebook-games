/**
 * Pen Fighters canvas UI: the school desk, six toy pens, slingshot aiming and the deterministic keyframe
 * replay with its effects.
 */
import { PaperCanvas } from '../../paper/canvas';
import { penColor } from '../../paper/pen';
import type { GameUI, Seat, UICtx } from '../types';
import { deskLayout, paintDesk, screenVec } from './desk';
import { badgeLabel, drawBadge, drawObstacle, drawPenBody, drawShadow } from './pens';
import { chipCss } from './chips';
import { addCoach } from './coach';
import { aimFromDrag, drawAim, type Aim } from './aim';
import { burstImpacts, drawBursts, drawFall, exitMotion, posesAt, shakeAt, type FxEnv } from './playback';
import { FALL_MS, buildTimeline, type Timeline } from './replay';
import { sounds } from './sounds';
import type { PFAction, PFSettings, PFView } from './engine';
import { PEN_HALF_LEN, PEN_RADIUS, clamp, type Impact } from './physics';

interface DragState {
  pointerId: number;
  hit: number;
  gx: number;
  gy: number;
  /** Touch-down point in canvas px. */
  sx: number;
  sy: number;
  aim: Aim;
  armed: boolean;
}

export function createUI(ctx: UICtx<PFAction, PFSettings>): GameUI<PFView> {
  let view: PFView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let drag: DragState | null = null;

  let activeReplayId = -1;
  let replayStart = 0;
  let timeline: Timeline | null = null;
  let bursts: Impact[] = [];
  const played = new Set<string>();
  /** Pens sawn off by sudden death after a flick: dropped locally. */
  let sawnOff: { seat: number; x: number; y: number; a: number; omega: number; at: number }[] = [];
  const respawnAt = new Map<number, number>();
  let hoverPen = false;

  const wrap = document.createElement('div');
  wrap.className = 'pf-wrap';
  wrap.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;';
  const chipStyle = document.createElement('style');
  wrap.append(chipStyle);
  ctx.mount.append(wrap);

  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  /** True when the desk is drawn rotated 90 degrees (tall portrait screens), so it fills a phone. */
  let rotated = false;
  const reducedQuery = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const motion = () => !reducedQuery?.matches;
  let curScale = 1;
  /** Screen space kept free at the top for the flick counter. */
  const TEXT_BAND = 22;

  const layout = (w: number, h: number, v: PFView) => deskLayout(w, h, v, TEXT_BAND);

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
    if (view) paintDesk(g, w, h, view, layout(w, h, view));
  };

  /** Fire each timed sound / buzz once. */
  const cue = (key: string, at: number, wall: number, fn: () => void) => {
    if (wall >= at && !played.has(key)) {
      played.add(key);
      // A tab coming back from the background shouldn't play the whole backlog at once.
      if (wall - at < 250) fn();
    }
  };

  const replayCues = (v: PFView, tl: Timeline, wall: number) => {
    cue('flick', 0, wall, () => {
      // Flick strength, read back from how far the pen moved in the first frame.
      const a = v.frames[0]?.p[v.lastFlickSeat];
      const b = v.frames[1]?.p[v.lastFlickSeat];
      sounds.flick(a && b ? clamp(Math.hypot(b[0] - a[0], b[1] - a[1]) / 19, 0, 1) : 0.5);
      sounds.roll(tl.total * 0.6);
    });
    v.impacts.forEach((hit, i) =>
      cue(`i${i}`, tl.wallAt(hit.t), wall, () => {
        sounds.clack(hit.s / 450);
        const mine = [hit.a, hit.b].some((seat) => seat !== v.lastFlickSeat && ctx.localSeats.includes(seat));
        if (mine) buzz();
      }),
    );
    v.falls.forEach((f, i) => {
      const at = tl.wallAt(f.t);
      cue(`f${i}`, at, wall, () => {
        sounds.fall();
        sounds.ooh();
      });
      cue(`t${i}`, at + FALL_MS * 0.8, wall, () => sounds.thud());
    });
  };

  const buzz = () => {
    try {
      navigator.vibrate?.(25);
    } catch {
      /* not supported */
    }
  };

  const drawPen = (g: CanvasRenderingContext2D, x: number, y: number, a: number, seat: number, highlight: boolean, respawnProg: number) => {
    const ink = penColor(seat);
    const off = screenVec(rotated, 3, 5);
    drawShadow(g, x, y, a, off.x, off.y);
    g.save();
    g.translate(x, y);
    g.rotate(a);
    // Turn glow and respawn pop sit under the pen, shaped like its capsule.
    const ring = (grow: number, color: string, width: number) => {
      const rx = PEN_HALF_LEN + PEN_RADIUS + grow;
      const ry = PEN_RADIUS + grow;
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.roundRect(-rx, -ry, rx * 2, ry * 2, ry);
      g.stroke();
    };
    if (highlight) {
      ring(5, 'rgba(255,214,10,0.45)', 6);
      ring(4, '#fff3b0', 1.8);
    }
    if (respawnProg < 1) {
      g.globalAlpha = 1 - respawnProg;
      ring(4 + respawnProg * 18, ink, 3);
      g.globalAlpha = 1;
    }
    drawPenBody(g, seat, curScale * dpr());
    g.restore();
    upright(g, x, y, () => drawBadge(g, seat, badgeLabel(ctx.players, seat)));
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const { scale, cx, cy, rot } = layout(w, h, v);
    rotated = rot;
    curScale = scale;
    const tl = v.replaying ? timeline : null;
    const wall = tl ? Math.max(0, now - replayStart) : 0;
    if (tl) replayCues(v, tl, wall);
    const poses = tl && v.frames.length ? posesAt(v, tl.simAt(wall)) : v.pens.map((p) => (p.onDesk ? p : null));
    const shake = tl && motion() ? shakeAt(v.impacts, tl, wall) : { x: 0, y: 0 };
    const env: FxEnv = { g, rot, px: scale * dpr(), motion: motion() };

    g.save();
    g.translate(cx + shake.x, cy + shake.y);
    if (rot) g.rotate(Math.PI / 2);
    g.scale(scale, scale);

    // (The desk itself lives in the cached static layer.)

    const sh = screenVec(rot, 3, 4);
    for (const o of v.obstacles) drawObstacle(g, o, sh);

    // Knockouts drop away under the pens still on the desk.
    if (tl) {
      for (const f of v.falls) drawFall(env, { ...f, ...exitMotion(v, f) }, v.hw, v.hh, wall - tl.wallAt(f.t));
    }
    for (const f of sawnOff) drawFall(env, f, v.hw, v.hh, now - f.at);

    // Draw on-desk pens
    for (let i = 0; i < v.n; i++) {
      const pose = poses[i];
      if (!pose) continue;
      const isActive = !v.replaying && v.turn === i && canAct && viewer === i;
      const rStart = respawnAt.get(i);
      const rProg = rStart !== undefined ? clamp((now - rStart) / 420, 0, 1) : 1;
      drawPen(g, pose.x, pose.y, pose.a, i, isActive || (!v.replaying && v.turn === i && v.pens.filter((p) => p.lives > 0).length > 1), rProg);
    }

    if (tl) drawBursts(env, v, bursts, tl, wall);

    if (drag && canAct && viewer !== null) {
      const pen = v.pens[viewer]!;
      drawAim(g, { ...drag, pen, ink: penColor(viewer), scale }, (x, y, fn) => upright(g, x, y, fn));
    }

    g.restore();

    // Flick counter, in screen space.
    const suddenDeath = v.moves >= v.suddenDeathAt;
    const badge = suddenDeath ? 'SUDDEN DEATH! THE DESK IS SHRINKING' : `FLICK ${v.moves}  ·  SUDDEN DEATH AT ${v.suddenDeathAt}`;
    g.save();
    g.font = `${suddenDeath ? 17 : 14}px 'Bangers', 'Impact', sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.letterSpacing = '1px';
    g.fillStyle = suddenDeath ? '#ff8a7a' : '#fff3d6';
    g.fillText(badge, w / 2, TEXT_BAND / 2 + 2, w - 84);
    g.restore();
  };

  const pc = new PaperCanvas(wrap, draw, drawStatic);
  addCoach(wrap);

  // Canvas text and the cached obstacle labels need the web fonts: repaint once they are in.
  let gone = false;
  void Promise.all([document.fonts?.load("20px 'Bangers'"), document.fonts?.load("800 9px 'Baloo 2'")])
    .then(() => {
      if (!gone) pc.invalidateStatic();
    })
    .catch(() => undefined);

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
    const maxDist = Math.max(PEN_RADIUS + 14, 38 / scale);
    if (dist > maxDist) return null;
    return { hit: proj / PEN_HALF_LEN, gx, gy };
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
      sx: pt.x,
      sy: pt.y,
      aim: aimFromDrag(0, 0, w.scale, rotated),
      armed: false,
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
      drag.aim = aimFromDrag(pt.x - drag.sx, pt.y - drag.sy, w.scale, rotated);
      drag.armed ||= drag.aim.valid;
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
    if (commit && d.aim.valid && canAct && view && !view.replaying) {
      ctx.act({ hit: d.hit, angle: d.aim.angle, power: d.aim.power });
    }
    pc.redraw();
  };

  const onUp = (e: PointerEvent) => finishDrag(e, true);
  const onCancel = (e: PointerEvent) => finishDrag(e, false);

  pc.canvas.addEventListener('pointerdown', onDown);
  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerup', onUp);
  pc.canvas.addEventListener('pointercancel', onCancel);
  pc.canvas.addEventListener('lostpointercapture', onCancel);

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();

      if (v.replaying && v.replayId !== activeReplayId) {
        activeReplayId = v.replayId;
        replayStart = now;
        timeline = buildTimeline(v, motion());
        bursts = burstImpacts(v.impacts);
        played.clear();
        pc.animate(timeline.total + 250);
      }

      // Sudden death can saw the desk out from under a pen once the flick is over.
      if (prev?.replaying && !v.replaying && (v.hw < prev.hw || v.hh < prev.hh)) {
        sawnOff = [];
        prev.pens.forEach((p, i) => {
          if (p.onDesk && (Math.abs(p.x) > v.hw || Math.abs(p.y) > v.hh)) {
            sawnOff.push({ seat: i, x: p.x, y: p.y, a: p.a, omega: 0, at: now });
          }
        });
        if (sawnOff.length) {
          sounds.fall();
          pc.animate(FALL_MS + 260);
        }
      }

      if (prev) {
        for (let i = 0; i < v.n; i++) {
          if (!prev.pens[i]?.onDesk && v.pens[i]?.onDesk) {
            respawnAt.set(i, now);
            pc.animate(450);
          }
        }
      }

      const key = `${v.initHw},${v.hw},${v.hh},${v.moves >= v.suddenDeathAt}`;
      view = v;
      const css = chipCss(v.pens.map((p) => p.lives), v.maxLives);
      if (chipStyle.textContent !== css) chipStyle.textContent = css;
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
      gone = true;
      pc.canvas.removeEventListener('pointerdown', onDown);
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerup', onUp);
      pc.canvas.removeEventListener('pointercancel', onCancel);
      pc.canvas.removeEventListener('lostpointercapture', onCancel);
      pc.destroy();
      wrap.remove();
    },
  };
}
