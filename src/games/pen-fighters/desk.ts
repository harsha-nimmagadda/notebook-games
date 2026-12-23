/**
 * Static art: classroom floor, the wooden school desk (its edge is exactly where pens fall off), an open notebook
 * and, in sudden death, the taped-off shrinking area. Painted into the cached static layer.
 */

export interface DeskGeom {
  hw: number;
  hh: number;
  initHw: number;
  initHh: number;
  moves: number;
  suddenDeathAt: number;
}

export interface DeskLayout {
  scale: number;
  cx: number;
  cy: number;
  /** Desk drawn rotated 90 degrees clockwise (tall portrait screens). */
  rot: boolean;
}

/** Floor visible around the desk (world units). Pens at the edge overhang by up to their half length. */
const PAD = 22;

export function deskLayout(w: number, h: number, v: DeskGeom, top: number): DeskLayout {
  const worldW = v.initHw * 2 + PAD * 2;
  const worldH = v.initHh * 2 + PAD * 2;
  const availH = Math.max(1, h - top);
  const flat = Math.min(w / worldW, availH / worldH);
  const turned = Math.min(w / worldH, availH / worldW);
  const rot = turned > flat * 1.08;
  return { scale: rot ? turned : flat, cx: w / 2, cy: top + availH / 2, rot };
}

/** A screen-space offset expressed in (possibly rotated) world units, so light always comes from the top left. */
export function screenVec(rot: boolean, sx: number, sy: number): { x: number; y: number } {
  return rot ? { x: sy, y: -sx } : { x: sx, y: sy };
}

/** Small seeded generator for stable grain and scratches. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function paintDesk(g: CanvasRenderingContext2D, w: number, h: number, v: DeskGeom, l: DeskLayout): void {
  paintFloor(g, w, h);
  g.save();
  g.translate(l.cx, l.cy);
  if (l.rot) g.rotate(Math.PI / 2);
  g.scale(l.scale, l.scale);

  const { hw, hh, initHw, initHh } = v;
  const sudden = v.moves >= v.suddenDeathAt;
  const drop = screenVec(l.rot, 9, 14);

  // Shadow of the desk on the floor, then the side face, then the top.
  for (let i = 3; i >= 1; i--) {
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.beginPath();
    g.roundRect(-hw + drop.x - i * 2, -hh + drop.y - i * 2, hw * 2 + i * 4, hh * 2 + i * 4, 10 + i * 2);
    g.fill();
  }
  const side = screenVec(l.rot, 0, 9);
  g.fillStyle = '#5a3318';
  for (let i = 1; i <= 4; i++) {
    g.beginPath();
    g.roundRect(-hw + (side.x * i) / 4, -hh + (side.y * i) / 4, hw * 2, hh * 2, 6);
    g.fill();
  }

  // Ghost of the desk as it was before sudden death started sawing it down.
  if (hw < initHw - 1 || hh < initHh - 1) {
    g.save();
    g.fillStyle = 'rgba(214,40,40,0.16)';
    g.beginPath();
    g.rect(-initHw, -initHh, initHw * 2, initHh * 2);
    g.rect(-hw, -hh, hw * 2, hh * 2);
    g.fill('evenodd');
    g.setLineDash([10, 7]);
    g.strokeStyle = '#ff6b5e';
    g.lineWidth = 2.4;
    g.strokeRect(-initHw, -initHh, initHw * 2, initHh * 2);
    g.restore();
  }

  paintWood(g, hw, hh, l.rot);
  paintDoodles(g, hw, hh);
  paintNotebook(g, hw, hh, l.rot);

  // Edge: dark rim with a lit bevel on the two sides facing the light.
  g.lineJoin = 'round';
  g.strokeStyle = '#2e1808';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(-hw, -hh, hw * 2, hh * 2, 6);
  g.stroke();
  const lit = screenVec(l.rot, 2.6, 2.6);
  g.save();
  g.beginPath();
  g.roundRect(-hw, -hh, hw * 2, hh * 2, 6);
  g.clip();
  g.strokeStyle = 'rgba(255,224,170,0.75)';
  g.lineWidth = 2.2;
  g.beginPath();
  g.roundRect(-hw + lit.x, -hh + lit.y, hw * 2, hh * 2, 6);
  g.stroke();
  g.restore();

  if (sudden) paintTape(g, hw, hh);
  g.restore();
}

function paintFloor(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#3a2d3f';
  g.fillRect(0, 0, w, h);
  const tile = 48;
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < h; y += tile) {
    for (let x = (y / tile) % 2 === 0 ? 0 : tile; x < w; x += tile * 2) g.fillRect(x, y, tile, tile);
  }
  const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.6);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
}

function paintWood(g: CanvasRenderingContext2D, hw: number, hh: number, rot: boolean): void {
  const rnd = seeded(71);
  g.save();
  g.beginPath();
  g.roundRect(-hw, -hh, hw * 2, hh * 2, 6);
  g.clip();

  const planks = 4;
  const ph = (hh * 2) / planks;
  const tones = ['#b9783f', '#ae6e38', '#bd7f45', '#a96a36'];
  for (let i = 0; i < planks; i++) {
    const y = -hh + i * ph;
    g.fillStyle = tones[i % tones.length]!;
    g.fillRect(-hw, y, hw * 2, ph + 1);
    // Grain: long wavy strokes.
    for (let k = 0; k < 11; k++) {
      const gy = y + rnd() * ph;
      const amp = 0.6 + rnd() * 2.6;
      const freq = 0.008 + rnd() * 0.02;
      const phase = rnd() * 7;
      g.strokeStyle = rnd() < 0.3 ? 'rgba(255,214,150,0.22)' : 'rgba(84,44,16,0.22)';
      g.lineWidth = 0.6 + rnd() * 1.2;
      g.beginPath();
      for (let x = -hw; x <= hw + 12; x += 12) {
        const yy = gy + Math.sin(x * freq + phase) * amp;
        if (x === -hw) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    }
    // A knot.
    const kx = -hw + 30 + rnd() * (hw * 2 - 60);
    const ky = y + ph * (0.25 + rnd() * 0.5);
    g.strokeStyle = 'rgba(84,44,16,0.4)';
    for (let r = 1; r <= 3; r++) {
      g.lineWidth = 1;
      g.beginPath();
      g.ellipse(kx, ky, r * 3.6, r * 1.5, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = 'rgba(60,30,10,0.45)';
    g.fillRect(-hw, y, hw * 2, 1.4);
    g.fillStyle = 'rgba(255,220,165,0.25)';
    g.fillRect(-hw, y + 1.4, hw * 2, 1);
  }

  // Scratches from years of pen fights.
  for (let k = 0; k < 26; k++) {
    const x = -hw + rnd() * hw * 2;
    const y = -hh + rnd() * hh * 2;
    const a = rnd() * Math.PI;
    const len = 6 + rnd() * 26;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(255,230,190,0.35)' : 'rgba(60,28,8,0.3)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }

  // Varnish sheen from the light, and a vignette.
  const s = screenVec(rot, rot ? hh : hw, rot ? hw : hh);
  const sheen = g.createLinearGradient(-s.x, -s.y, s.x, s.y);
  sheen.addColorStop(0, 'rgba(255,236,200,0.22)');
  sheen.addColorStop(0.45, 'rgba(255,236,200,0)');
  sheen.addColorStop(1, 'rgba(40,16,0,0.28)');
  g.fillStyle = sheen;
  g.fillRect(-hw, -hh, hw * 2, hh * 2);
  g.restore();
}

/** Carved doodles on the bare wood rim and corners. */
function paintDoodles(g: CanvasRenderingContext2D, hw: number, hh: number): void {
  g.save();
  g.strokeStyle = 'rgba(62,28,6,0.5)';
  g.lineWidth = 1.2;
  g.lineCap = 'round';
  // Star, top-left rim.
  g.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + i * ((Math.PI * 4) / 5);
    const x = -hw + 11 + Math.cos(a) * 7;
    const y = -hh + 11 + Math.sin(a) * 7;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  // Heart, bottom-right rim.
  const hx = hw - 40;
  const hy = hh - 9;
  g.beginPath();
  g.moveTo(hx, hy + 5);
  g.bezierCurveTo(hx - 10, hy - 2, hx - 4, hy - 9, hx, hy - 3);
  g.bezierCurveTo(hx + 4, hy - 9, hx + 10, hy - 2, hx, hy + 5);
  g.stroke();
  // Tally marks, bottom-left rim.
  g.beginPath();
  for (let i = 0; i < 4; i++) {
    g.moveTo(-hw + 30 + i * 4.5, hh - 14);
    g.lineTo(-hw + 29 + i * 4.5, hh - 4);
  }
  g.moveTo(-hw + 26, hh - 6);
  g.lineTo(-hw + 47, hh - 12);
  g.stroke();
  g.restore();
}

function paintNotebook(g: CanvasRenderingContext2D, hw: number, hh: number, rot: boolean): void {
  const m = 17;
  const x = -hw + m;
  const y = -hh + m;
  const w = hw * 2 - m * 2;
  const h = hh * 2 - m * 2;
  if (w < 40 || h < 30) return;
  const shade = screenVec(rot, 4, 6);

  g.save();
  // Soft shadow.
  for (let i = 3; i >= 1; i--) {
    g.fillStyle = 'rgba(45,20,4,0.11)';
    g.beginPath();
    g.roundRect(x + shade.x - i, y + shade.y - i, w + i * 2, h + i * 2, 5 + i);
    g.fill();
  }
  // Cover, then a stack of page edges.
  g.fillStyle = '#2f5f8a';
  g.beginPath();
  g.roundRect(x - 3.5, y - 3.5, w + 7, h + 7, 6);
  g.fill();
  const lift = screenVec(rot, 1, 1);
  for (let i = 2; i >= 1; i--) {
    g.fillStyle = i === 2 ? '#d9d4c4' : '#ece8da';
    g.beginPath();
    g.roundRect(x + lift.x * i, y + lift.y * i, w, h, 3);
    g.fill();
  }

  // Top page, with its bottom-right corner curled up.
  const curl = Math.min(20, w * 0.08);
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + w, y);
  g.lineTo(x + w, y + h - curl);
  g.lineTo(x + w - curl, y + h);
  g.lineTo(x, y + h);
  g.closePath();
  g.fillStyle = '#fbf9ee';
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(70,120,200,0.34)';
  g.lineWidth = 1;
  g.beginPath();
  for (let ly = y + 24; ly < y + h - 6; ly += 19) {
    g.moveTo(x, ly);
    g.lineTo(x + w, ly);
  }
  g.stroke();
  g.strokeStyle = 'rgba(214,60,60,0.55)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(x + Math.min(28, w * 0.1), y);
  g.lineTo(x + Math.min(28, w * 0.1), y + h);
  g.moveTo(Math.min(22, w * 0.08), y);
  g.lineTo(Math.min(22, w * 0.08), y + h);
  g.stroke();
  // The pages dip into the spine.
  const dip = g.createLinearGradient(-26, 0, 26, 0);
  dip.addColorStop(0, 'rgba(90,70,40,0)');
  dip.addColorStop(0.42, 'rgba(90,70,40,0.16)');
  dip.addColorStop(0.5, 'rgba(60,44,20,0.34)');
  dip.addColorStop(0.58, 'rgba(255,255,255,0.5)');
  dip.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = dip;
  g.fillRect(-26, y, 52, h);
  // Scribbles.
  g.strokeStyle = 'rgba(50,60,90,0.28)';
  g.lineWidth = 1.3;
  g.beginPath();
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const sx = x + w * 0.62 + Math.cos(t * 19) * (2 + t * 11);
    const sy = y + h * 0.2 + Math.sin(t * 19) * (2 + t * 11);
    if (i === 0) g.moveTo(sx, sy);
    else g.lineTo(sx, sy);
  }
  const bx = x + w * 0.16;
  const by = y + h * 0.78;
  for (const d of [0, 11]) {
    g.moveTo(bx, by + d);
    g.lineTo(bx + 34, by + d);
    g.moveTo(bx + 11 + d, by - 11);
    g.lineTo(bx + 11 + d, by + 22);
  }
  g.stroke();
  g.restore();

  // The curl itself.
  g.fillStyle = 'rgba(60,40,10,0.18)';
  g.beginPath();
  g.moveTo(x + w, y + h - curl);
  g.lineTo(x + w - curl, y + h);
  g.lineTo(x + w - curl * 1.25, y + h - curl * 0.8);
  g.closePath();
  g.fill();
  g.fillStyle = '#fffef8';
  g.strokeStyle = 'rgba(90,75,45,0.45)';
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(x + w, y + h - curl);
  g.quadraticCurveTo(x + w - curl * 0.9, y + h - curl * 0.95, x + w - curl, y + h);
  g.quadraticCurveTo(x + w - curl * 0.35, y + h - curl * 0.35, x + w, y + h - curl);
  g.fill();
  g.stroke();

  // Spiral binding.
  for (let ry = y + 14; ry <= y + h - 10; ry += 17) {
    g.fillStyle = 'rgba(40,30,15,0.55)';
    g.beginPath();
    g.arc(-5.5, ry, 2, 0, Math.PI * 2);
    g.arc(5.5, ry, 2, 0, Math.PI * 2);
    g.fill();
    g.lineCap = 'round';
    g.strokeStyle = '#5d6470';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-5.5, ry);
    g.quadraticCurveTo(0, ry - 6, 5.5, ry);
    g.stroke();
    g.strokeStyle = '#e3e8ef';
    g.lineWidth = 1;
    g.stroke();
  }
  g.restore();
}

/** Sudden-death hazard tape just inside the (shrinking) edge. */
function paintTape(g: CanvasRenderingContext2D, hw: number, hh: number): void {
  const t = 9;
  g.save();
  g.beginPath();
  g.rect(-hw, -hh, hw * 2, hh * 2);
  g.rect(-hw + t, -hh + t, hw * 2 - t * 2, hh * 2 - t * 2);
  g.clip('evenodd');
  g.fillStyle = '#ffd60a';
  g.fillRect(-hw, -hh, hw * 2, hh * 2);
  g.fillStyle = '#c81e1e';
  g.beginPath();
  for (let x = -hw - hh * 2; x < hw; x += 22) {
    g.moveTo(x, -hh);
    g.lineTo(x + 11, -hh);
    g.lineTo(x + 11 + hh * 2, hh);
    g.lineTo(x + hh * 2, hh);
    g.closePath();
  }
  g.fill();
  g.restore();
  g.strokeStyle = 'rgba(40,10,0,0.7)';
  g.lineWidth = 1.2;
  g.strokeRect(-hw + t, -hh + t, hw * 2 - t * 2, hh * 2 - t * 2);
}
