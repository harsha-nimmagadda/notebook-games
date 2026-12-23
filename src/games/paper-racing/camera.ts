/** Camera framing (pure): where to look so the move picker is comfortable to tap. */
import type { Point } from './tracks';

export interface Cam {
  x: number;
  y: number;
  /** CSS pixels per grid unit, which is also the spacing between candidate points. */
  zoom: number;
}

/** Smallest point spacing used on your turn. */
export const PICK_ZOOM = 44;
const PICK_MAX = 54;
/** Room kept between the outer points and the canvas edge. */
export const PICK_MARGIN = 30;

/**
 * Frame the car and its nine candidate points (the 3x3 around the coasting point). When a fast car cannot fit at
 * PICK_ZOOM, the points win and as much of the run-up as possible stays visible.
 */
export function frameTurn(pos: Point, vel: Point, w: number, h: number): Cam {
  const axis = (p: number, v: number): [number, number] => [Math.min(p, p + v - 1), Math.max(p, p + v + 1)];
  const [x0, x1] = axis(pos.x, vel.x);
  const [y0, y1] = axis(pos.y, vel.y);
  const usableW = Math.max(1, w - PICK_MARGIN * 2);
  const usableH = Math.max(1, h - PICK_MARGIN * 2);
  const fit = Math.min(usableW / (x1 - x0), usableH / (y1 - y0));
  const zoom = Math.max(PICK_ZOOM, Math.min(PICK_MAX, fit));
  const centre = (lo: number, hi: number, coast: number, v: number, usable: number) => {
    const span = usable / zoom;
    if (hi - lo <= span) return (lo + hi) / 2;
    return v > 0 ? coast + 1 - span / 2 : coast - 1 + span / 2;
  };
  return {
    x: centre(x0, x1, pos.x + vel.x, vel.x, usableW),
    y: centre(y0, y1, pos.y + vel.y, vel.y, usableH),
    zoom,
  };
}

/** While someone else drives: follow their car with a wider view. */
export function frameWatch(pos: Point, vel: Point, w: number, h: number): Cam {
  return { x: pos.x + vel.x * 0.45, y: pos.y + vel.y * 0.45, zoom: Math.max(20, Math.min(36, Math.min(w, h) / 13)) };
}
