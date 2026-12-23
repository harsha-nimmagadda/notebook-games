import { PaperCanvas, progress } from '../../paper/canvas';
import type { GameUI, Seat, UICtx } from '../types';
import {
  CHALK_DISPLAY_FONT,
  CHALK_HAND_FONT,
  CHALK_PINK,
  CHALK_WHITE,
  CHALK_YELLOW,
  ChalkFinishedLayer,
  ChalkGlyphCache,
  chalkCircle,
  chalkColor,
  chalkDot,
  chalkFlourish,
  chalkLine,
  chalkStar,
  drawCachedChalkLetter,
  drawChalkEraser,
  drawChalkboardStatic,
  getBoardMetrics,
} from './chalk';
import type { HangmanAction, HangmanSettings, HangmanView } from './engine';
import { sounds } from './sounds';
import { validateSecret, WORDS } from './words';

const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const STROKE_DRAW_MS = REDUCED ? 0 : 320;
const LETTER_STAGGER_MS = REDUCED ? 0 : 90;
const LETTER_POP_MS = REDUCED ? 0 : 200;
const FLOURISH_MS = REDUCED ? 0 : 480;
const STARS_MS = REDUCED ? 0 : 950;
const WIPE_DELAY_MS = REDUCED ? 0 : 1450;
const WIPE_DUR_MS = REDUCED ? 0 : 1150;
const MAX_DUST = 64;

interface DustParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  born: number;
  life: number;
}

export function createUI(ctx: UICtx<HangmanAction, HangmanSettings>): GameUI<HangmanView> {
  let view: HangmanView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let gone = false;
  let fontGen = 0;

  const strokeAt = new Map<number, number>();
  const charAt = new Map<number, number>();
  let solveAt = 0;
  let wipeAt = 0;
  let lastDrawNow = 0;
  let lastEmitAt = 0;
  const timers: number[] = [];
  const dustPool: DustParticle[] = Array.from({ length: MAX_DUST }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    r: 1.5,
    color: CHALK_WHITE,
    born: 0,
    life: 400,
  }));
  let dustCursor = 0;

  const spawnDust = (x: number, y: number, color: string, count: number, now: number, spread = 28) => {
    if (REDUCED) return;
    for (let i = 0; i < count; i++) {
      const p = dustPool[dustCursor]!;
      dustCursor = (dustCursor + 1) % MAX_DUST;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 6;
      p.y = y + (Math.random() - 0.5) * 6;
      p.vx = (Math.random() - 0.5) * spread * 2;
      p.vy = 10 + Math.random() * 26;
      p.r = 1 + Math.random() * 1.9;
      p.color = color;
      p.born = now;
      p.life = 320 + Math.random() * 240;
    }
  };

  const clearTimers = () => {
    while (timers.length > 0) {
      clearTimeout(timers.pop());
    }
  };

  const glyphCache = new ChalkGlyphCache();
  const finishedLayer = new ChalkFinishedLayer();

  // Mount container
  const wrap = document.createElement('div');
  wrap.className = 'hangman-wrap';

  // HUD elements
  const hud = document.createElement('div');
  hud.className = 'hangman-hud';
  const hudRound = document.createElement('div');
  hudRound.className = 'hangman-hud-round';
  const hudCategory = document.createElement('div');
  hudCategory.className = 'hangman-hud-category';
  const hudStatus = document.createElement('div');
  hudStatus.className = 'hangman-hud-status';
  hud.append(hudRound, hudCategory, hudStatus);
  wrap.append(hud);

  // Main split area (stacked in portrait, side-by-side in short landscape)
  const mainArea = document.createElement('div');
  mainArea.className = 'hangman-main';

  // Canvas area
  const canvasBox = document.createElement('div');
  canvasBox.className = 'hangman-canvas-area';
  mainArea.append(canvasBox);

  // Controls area
  const controls = document.createElement('div');
  controls.className = 'hangman-controls';
  mainArea.append(controls);

  wrap.append(mainArea);

  ctx.mount.append(wrap);

  // Computes gallows & word bounds inside the green slate area
  const boardRegions = (w: number, h: number) => {
    const m = getBoardMetrics(w, h);
    const padX = Math.max(8, Math.round(m.slateW * 0.035));
    const padY = Math.max(6, Math.round(m.slateH * 0.04));
    const innerX = m.slateX + padX;
    const innerY = m.slateY + padY;
    const innerW = Math.max(40, m.slateW - padX * 2);
    const innerH = Math.max(40, m.slateH - padY * 2);

    const isWide = w >= 540 || w > h * 1.25;
    if (isWide) {
      const gallowsW = Math.round(innerW * (w >= 540 ? 0.42 : 0.33)); // phone landscape: favour the word
      const wordW = innerW - gallowsW - 8;
      return {
        m,
        gallows: { x: innerX, y: innerY, w: gallowsW, h: innerH },
        word: { x: innerX + gallowsW + 8, y: innerY, w: wordW, h: innerH },
      };
    }
    const gallowsH = Math.round(innerH * 0.54);
    const wordH = innerH - gallowsH - 4;
    return {
      m,
      gallows: { x: innerX, y: innerY, w: innerW, h: gallowsH },
      word: { x: innerX, y: innerY + gallowsH + 4, w: innerW, h: wordH },
    };
  };

  // Draws one gallows/figure part (0..9) and returns its active stroke tip
  const drawPart = (
    g: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    gw: number,
    gh: number,
    partIdx: number,
    color: string,
    prog: number,
    v: HangmanView,
  ): { x: number; y: number } => {
    const baseLineY = gy + gh * 0.92;
    const postX = gx + gw * 0.28;
    const postTopY = gy + gh * 0.08;
    const beamRightX = gx + gw * 0.78;
    const ropeX = gx + gw * 0.72;
    const ropeBottomY = gy + gh * 0.23;

    const r = Math.min(22, gh * 0.095, gw * 0.12);
    const headCenterY = ropeBottomY + r;
    const torsoTopY = headCenterY + r;
    const torsoBottomY = torsoTopY + gh * 0.24;
    const armY = torsoTopY + gh * 0.06;
    const armDx = Math.min(gw * 0.14, gh * 0.18);
    const armDy = gh * 0.09;
    const legDx = Math.min(gw * 0.13, gh * 0.16);
    const legDy = gh * 0.16;
    const strokeW = Math.max(2.4, Math.min(3.8, Math.min(gw, gh) * 0.017));

    let tip = { x: ropeX, y: headCenterY };

    switch (partIdx) {
      case 0: // Base & braces
        tip = chalkLine(g, gx + gw * 0.06, baseLineY, gx + gw * 0.54, baseLineY, {
          color,
          width: strokeW * 1.15,
          seed: 10,
          progress: prog,
        });
        chalkLine(g, gx + gw * 0.16, baseLineY, postX, baseLineY - gh * 0.08, {
          color,
          width: strokeW * 0.85,
          seed: 11,
          progress: prog,
        });
        chalkLine(g, gx + gw * 0.4, baseLineY, postX, baseLineY - gh * 0.08, {
          color,
          width: strokeW * 0.85,
          seed: 12,
          progress: prog,
        });
        break;
      case 1: // Upright post
        tip = chalkLine(g, postX, baseLineY, postX, postTopY, {
          color,
          width: strokeW * 1.2,
          seed: 20,
          progress: prog,
        });
        break;
      case 2: // Top beam & strut
        tip = chalkLine(g, postX - gw * 0.04, postTopY, beamRightX, postTopY, {
          color,
          width: strokeW * 1.15,
          seed: 30,
          progress: prog,
        });
        chalkLine(g, postX, postTopY + gh * 0.18, postX + gw * 0.18, postTopY, {
          color,
          width: strokeW * 0.85,
          seed: 31,
          progress: prog,
        });
        break;
      case 3: // Rope
        tip = chalkLine(g, ropeX, postTopY, ropeX, ropeBottomY, {
          color,
          width: strokeW * 0.9,
          seed: 40,
          progress: prog,
        });
        break;
      case 4: // Head (gentle cartoonish expression)
        tip = chalkCircle(g, ropeX, headCenterY, r, { color, width: strokeW, seed: 50, progress: prog });
        if (v.strokes >= v.maxStrokes && prog > 0.85) {
          // Cartoonish dizzy/wince eyes (kid-friendly, nothing gory)
          chalkCircle(g, ropeX - r * 0.34, headCenterY - r * 0.1, r * 0.13, { color: CHALK_WHITE, width: 1.4, seed: 51 });
          chalkCircle(g, ropeX + r * 0.34, headCenterY - r * 0.1, r * 0.13, { color: CHALK_WHITE, width: 1.4, seed: 52 });
          chalkLine(g, ropeX - r * 0.28, headCenterY + r * 0.38, ropeX + r * 0.28, headCenterY + r * 0.32, {
            color: CHALK_WHITE,
            width: 1.8,
            wobble: 1.6,
            seed: 53,
          });
        } else if (v.revealReason === 'solved' && prog > 0.85) {
          // Happy smile
          chalkDot(g, ropeX - r * 0.32, headCenterY - r * 0.08, 2.2, CHALK_WHITE, 54);
          chalkDot(g, ropeX + r * 0.32, headCenterY - r * 0.08, 2.2, CHALK_WHITE, 55);
          chalkLine(g, ropeX - r * 0.3, headCenterY + r * 0.3, ropeX, headCenterY + r * 0.44, {
            color: CHALK_WHITE,
            width: 1.8,
            seed: 56,
          });
          chalkLine(g, ropeX, headCenterY + r * 0.44, ropeX + r * 0.3, headCenterY + r * 0.3, {
            color: CHALK_WHITE,
            width: 1.8,
            seed: 57,
          });
        }
        break;
      case 5: // Torso
        tip = chalkLine(g, ropeX, torsoTopY, ropeX, torsoBottomY, { color, width: strokeW, seed: 60, progress: prog });
        break;
      case 6: // Left arm
        tip = chalkLine(g, ropeX, armY, ropeX - armDx, armY + armDy, {
          color,
          width: strokeW * 0.95,
          seed: 70,
          progress: prog,
        });
        break;
      case 7: // Right arm
        tip = chalkLine(g, ropeX, armY, ropeX + armDx, armY + armDy, {
          color,
          width: strokeW * 0.95,
          seed: 80,
          progress: prog,
        });
        break;
      case 8: // Left leg
        tip = chalkLine(g, ropeX, torsoBottomY, ropeX - legDx, torsoBottomY + legDy, {
          color,
          width: strokeW * 0.95,
          seed: 90,
          progress: prog,
        });
        break;
      case 9: // Right leg
        tip = chalkLine(g, ropeX, torsoBottomY, ropeX + legDx, torsoBottomY + legDy, {
          color,
          width: strokeW * 0.95,
          seed: 100,
          progress: prog,
        });
        break;
    }
    return tip;
  };

  /** Computes word-wrapped lines and letter box sizing so words up to 24 chars wrap at spaces cleanly at 360px. */
  const layoutWordLines = (wordOrPattern: string, ww: number, wh: number) => {
    const words = wordOrPattern.split(' ');
    const availW = Math.max(40, ww - 16);
    const availH = Math.max(30, wh - 12);

    const maxCandidate = Math.min(38, Math.floor(availH * 0.44));
    let bestSize = 11;
    let bestLines: string[][] = [words];

    for (let sz = Math.max(11, maxCandidate); sz >= 11; sz--) {
      const gap = Math.max(2, sz * 0.18);
      const wGap = Math.max(6, sz * 0.72);
      const lineH = Math.max(22, sz * 1.48);

      const singleTooWide = words.some((word) => word.length * (sz + gap) - gap > availW);
      if (singleTooWide) continue;

      const lines: string[][] = [[]];
      let curW = 0;
      for (const word of words) {
        const wWidth = word.length * (sz + gap) - gap;
        if (curW > 0 && curW + wGap + wWidth > availW) {
          lines.push([word]);
          curW = wWidth;
        } else {
          lines[lines.length - 1]!.push(word);
          curW += (curW > 0 ? wGap : 0) + wWidth;
        }
      }

      if (lines.length * lineH <= availH) {
        bestSize = sz;
        bestLines = lines;
        break;
      }
    }

    const letterW = bestSize;
    const letterGap = Math.max(2, letterW * 0.18);
    const wordGap = Math.max(6, letterW * 0.72);
    const lineHeight = Math.max(22, letterW * 1.48);

    return { lines: bestLines, letterW, letterGap, wordGap, lineHeight };
  };

  interface WordCellPos {
    idx: number;
    ch: string;
    x: number;
    y: number;
    isGuessed: boolean;
    isRevealedAnswer: boolean;
    color: string;
  }

  const computeWordSlots = (wx: number, wy: number, ww: number, wh: number, v: HangmanView) => {
    const wordOrPattern = v.word ?? v.pattern;
    if (!wordOrPattern) {
      return { slots: [] as WordCellPos[], letterW: 24, minX: wx, maxX: wx, topY: wy, bottomY: wy };
    }
    const { lines, letterW, letterGap, wordGap, lineHeight } = layoutWordLines(wordOrPattern, ww, wh);
    const totalLinesH = lines.length * lineHeight;
    const startY = wy + (wh - totalLinesH) / 2 + letterW * 0.92;

    const letterSeat = new Map<string, Seat>();
    for (const lg of v.letterGuesses) {
      letterSeat.set(lg.letter, lg.seat);
    }

    const slots: WordCellPos[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let topY = Infinity;
    let bottomY = -Infinity;

    let charGlobalIdx = 0;
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const lineWords = lines[lineIdx]!;
      const lineWidth = lineWords.reduce(
        (sum, word, i) => sum + word.length * (letterW + letterGap) - letterGap + (i > 0 ? wordGap : 0),
        0,
      );
      let curX = wx + (ww - lineWidth) / 2;
      const curY = startY + lineIdx * lineHeight;

      for (let wi = 0; wi < lineWords.length; wi++) {
        const wordStr = lineWords[wi]!;
        for (let ci = 0; ci < wordStr.length; ci++) {
          const ch = wordStr[ci]!;
          const patternCh = v.pattern[charGlobalIdx] ?? '_';
          const isGuessed = patternCh !== '_' && patternCh !== ' ';
          const isRevealedAnswer = !isGuessed && v.word !== null && ch !== ' ';
          const seat = letterSeat.get(ch);
          const color = isGuessed
            ? seat !== undefined
              ? chalkColor(seat)
              : CHALK_WHITE
            : isRevealedAnswer
              ? CHALK_PINK
              : CHALK_WHITE;

          slots.push({
            idx: charGlobalIdx,
            ch,
            x: curX,
            y: curY,
            isGuessed,
            isRevealedAnswer,
            color,
          });
          minX = Math.min(minX, curX);
          maxX = Math.max(maxX, curX + letterW);
          topY = Math.min(topY, curY - letterW);
          bottomY = Math.max(bottomY, curY);

          curX += letterW + letterGap;
          charGlobalIdx++;
        }
        curX += wordGap - letterGap;
        charGlobalIdx++;
      }
    }

    return { slots, letterW, minX, maxX, topY, bottomY };
  };

  const drawStatic = (g: CanvasRenderingContext2D, w: number, h: number) => {
    drawChalkboardStatic(g, w, h, 42);
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const { m, gallows, word } = boardRegions(w, h);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const dt = lastDrawNow > 0 ? Math.min(0.05, Math.max(0, (now - lastDrawNow) / 1000)) : 0.016;
    lastDrawNow = now;

    const strokeSeats: Seat[] = [];
    for (const sh of v.strokeHistory) {
      for (let k = 0; k < sh.count; k++) {
        strokeSeats.push(sh.seat);
      }
    }
    const preDrawnCount = v.maxStrokes === 6 ? 4 : v.maxStrokes === 8 ? 2 : 0;

    // Partition strokes into finished (cached offscreen) and active (animating)
    const activeStrokes: { idx: number; partIdx: number; color: string; prog: number }[] = [];
    let finishedCount = 0;
    for (let s = 0; s < v.strokes; s++) {
      const partIdx = preDrawnCount + s;
      if (partIdx > 9) break;
      const startT = strokeAt.get(s) ?? 0;
      const p = progress(now, startT, STROKE_DRAW_MS);
      const seat = strokeSeats[s] ?? 0;
      const col = chalkColor(seat);
      if (p < 1) {
        activeStrokes.push({ idx: s, partIdx, color: col, prog: p });
      } else {
        finishedCount++;
      }
    }

    // Partition word letters into finished (baked into cache) and animating
    const wordLayout = computeWordSlots(word.x, word.y, word.w, word.h, v);
    const animatingSlots: { slot: WordCellPos; scale: number; alpha: number }[] = [];
    let finishedLettersSig = '';
    for (const slot of wordLayout.slots) {
      if (!slot.isGuessed && !slot.isRevealedAnswer) continue;
      const startT = charAt.get(slot.idx) ?? 0;
      if (LETTER_POP_MS <= 0 || startT === 0) {
        finishedLettersSig += `${slot.idx},`;
      } else if (now < startT) {
        continue; // Waiting for turn in stagger
      } else if (now - startT < LETTER_POP_MS) {
        const t = (now - startT) / LETTER_POP_MS;
        const scale = t < 0.65 ? 0.65 + (t / 0.65) * 0.48 : 1.13 - ((t - 0.65) / 0.35) * 0.13;
        animatingSlots.push({ slot, scale, alpha: Math.min(1, t * 2) });
      } else {
        finishedLettersSig += `${slot.idx},`;
      }
    }

    const cacheKey = [
      v.round,
      v.maxStrokes,
      v.revealReason ?? '',
      v.pattern,
      v.word ?? '',
      finishedCount,
      finishedLettersSig,
      strokeSeats.slice(0, v.strokes).join(','),
      v.letterGuesses.map((lg) => `${lg.letter}${lg.seat}`).join(','),
      fontGen,
    ].join('|');

    finishedLayer.draw(g, w, h, dpr, cacheKey, (fg) => {
      for (let p = 0; p < preDrawnCount; p++) {
        drawPart(fg, gallows.x, gallows.y, gallows.w, gallows.h, p, CHALK_WHITE, 1, v);
      }
      for (let s = 0; s < v.strokes; s++) {
        const partIdx = preDrawnCount + s;
        if (partIdx > 9) break;
        const startT = strokeAt.get(s) ?? 0;
        if (progress(now, startT, STROKE_DRAW_MS) < 1) continue;
        const seat = strokeSeats[s] ?? 0;
        drawPart(fg, gallows.x, gallows.y, gallows.w, gallows.h, partIdx, chalkColor(seat), 1, v);
      }
      for (const slot of wordLayout.slots) {
        chalkLine(fg, slot.x, slot.y, slot.x + wordLayout.letterW, slot.y, {
          color: CHALK_WHITE,
          width: Math.max(2, wordLayout.letterW * 0.1),
          wobble: 0.7,
          seed: slot.idx * 3 + 5,
          alpha: 0.88,
        });
        if (!slot.isGuessed && !slot.isRevealedAnswer) continue;
        const startT = charAt.get(slot.idx) ?? 0;
        if (LETTER_POP_MS > 0 && startT > 0 && now - startT < LETTER_POP_MS) continue;
        drawCachedChalkLetter(fg, glyphCache, {
          letter: slot.ch,
          color: slot.color,
          cx: slot.x + wordLayout.letterW / 2,
          cy: slot.y - wordLayout.letterW * 0.46,
          size: wordLayout.letterW * 0.96,
          seed: slot.idx * 7 + 1,
          font: CHALK_DISPLAY_FONT,
        });
      }
    });

    // Draw actively animating gallows/figure strokes + emit dust along tip
    for (const st of activeStrokes) {
      const tip = drawPart(g, gallows.x, gallows.y, gallows.w, gallows.h, st.partIdx, st.color, st.prog, v);
      if (now - lastEmitAt > 32) {
        spawnDust(tip.x, tip.y, st.color, 2, now, 22);
        lastEmitAt = now;
      }
    }

    // Draw actively popping letters in turn
    for (const item of animatingSlots) {
      const { slot, scale, alpha } = item;
      drawCachedChalkLetter(g, glyphCache, {
        letter: slot.ch,
        color: slot.color,
        cx: slot.x + wordLayout.letterW / 2,
        cy: slot.y - wordLayout.letterW * 0.46,
        size: wordLayout.letterW * 0.96,
        seed: slot.idx * 7 + 1,
        font: CHALK_DISPLAY_FONT,
        scale,
        alpha,
      });
    }

    // Solving flourish & twinkling chalk stars
    if (v.phase === 'reveal' && v.revealReason === 'solved' && wordLayout.slots.length > 0) {
      const fProg = solveAt > 0 && FLOURISH_MS > 0 ? progress(now, solveAt, FLOURISH_MS) : 1;
      chalkFlourish(g, wordLayout.minX - 6, wordLayout.bottomY + 8, wordLayout.maxX + 6, fProg, CHALK_YELLOW, 707);

      const cx = (wordLayout.minX + wordLayout.maxX) / 2;
      const starPts = [
        { x: wordLayout.minX - 10, y: wordLayout.topY + 4, r: 9 },
        { x: wordLayout.maxX + 12, y: wordLayout.topY + 6, r: 10 },
        { x: cx - 26, y: wordLayout.topY - 6, r: 7 },
        { x: cx + 28, y: wordLayout.bottomY + 14, r: 7 },
        { x: wordLayout.maxX + 6, y: wordLayout.bottomY + 10, r: 8 },
      ];
      for (let i = 0; i < starPts.length; i++) {
        const sp = starPts[i]!;
        const sx = Math.max(m.slateX + 10, Math.min(m.slateX + m.slateW - 10, sp.x));
        const sy = Math.max(m.slateY + 10, Math.min(m.slateY + m.slateH - 10, sp.y));
        let sc = 1;
        let alpha = 0.85;
        if (solveAt > 0 && STARS_MS > 0) {
          const stStart = solveAt + 90 + i * 75;
          if (now < stStart) continue;
          const q = Math.min(1, (now - stStart) / 420);
          sc = q < 0.5 ? (q / 0.5) * 1.25 : 1.25 - ((q - 0.5) / 0.5) * 0.25;
          alpha = Math.min(0.92, q * 1.2);
        }
        chalkStar(g, sx, sy, sp.r, i % 2 === 0 ? CHALK_YELLOW : CHALK_WHITE, i * 19 + 3, sc, alpha);
      }
    }

    // Completed figure eraser wipe across the slate before the next round
    if (v.phase === 'reveal' && v.revealReason === 'hanged' && wipeAt > 0 && WIPE_DUR_MS > 0 && now >= wipeAt) {
      const wt = Math.min(1, (now - wipeAt) / WIPE_DUR_MS);
      const passes = 4;
      const totalSweeps = passes;
      const rawSweep = wt * totalSweeps;
      const passIdx = Math.min(passes - 1, Math.floor(rawSweep));
      const passFrac = rawSweep - passIdx;
      const passH = m.slateH / passes;

      g.save();
      g.beginPath();
      g.rect(m.slateX, m.slateY, m.slateW, m.slateH);
      g.clip();

      // Wiped rows behind the eraser
      g.fillStyle = 'rgba(37, 66, 54, 0.86)';
      for (let p = 0; p < passIdx; p++) {
        g.fillRect(m.slateX, m.slateY + p * passH - 4, m.slateW, passH + 8);
      }
      // Active wiping band
      const even = passIdx % 2 === 0;
      const curBandY = m.slateY + passIdx * passH;
      const curX = even ? m.slateX + passFrac * m.slateW : m.slateX + (1 - passFrac) * m.slateW;
      if (even) {
        g.fillRect(m.slateX, curBandY - 4, curX - m.slateX, passH + 10);
      } else {
        g.fillRect(curX, curBandY - 4, m.slateX + m.slateW - curX, passH + 10);
      }
      // Chalky wipe streak along eraser edge
      g.fillStyle = 'rgba(244, 241, 232, 0.09)';
      g.fillRect(m.slateX, curBandY + passH * 0.35, m.slateW, 4);

      if (wt < 0.99) {
        const ey = curBandY + passH * 0.5;
        drawChalkEraser(g, curX, ey, 50, 22, even ? -0.14 : 0.14);
        if (now - lastEmitAt > 40) {
          spawnDust(curX, ey + 6, CHALK_WHITE, 2, now, 34);
          lastEmitAt = now;
        }
      }
      g.restore();
    }

    // Update and draw chalk dust particles
    if (!REDUCED) {
      g.save();
      for (let i = 0; i < MAX_DUST; i++) {
        const p = dustPool[i]!;
        if (!p.active) continue;
        const age = now - p.born;
        if (age >= p.life) {
          p.active = false;
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 28 * dt;
        const a = (1 - age / p.life) * 0.72;
        g.globalAlpha = a;
        g.fillStyle = p.color;
        g.beginPath();
        g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
  };

  const pc = new PaperCanvas(canvasBox, draw, drawStatic);

  // ---- coach marks (first open; reopenable with ? button; inside chalkboard area above keyboard) ----
  const COACH_KEY = 'nb.hangman.coach';
  const COACH = [
    "The setter writes a secret word on the teacher's card (or taps Pick for me) with an optional hint.",
    'Tap chalk letters or type A–Z to guess. Found letters are circled; misses are struck through and draw a stroke.',
    'Know the whole word? Type it in Solve for +3 bonus points — careful, a wrong solve costs 2 strokes!',
  ];
  const coachSeen = (): boolean => {
    try {
      return localStorage.getItem(COACH_KEY) === '1';
    } catch {
      return false;
    }
  };
  const coachDone = () => {
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {
      /* ignore */
    }
  };
  const coach = document.createElement('div');
  coach.className = 'hangman-coach';
  coach.hidden = true;
  const helpBtn = document.createElement('button');
  helpBtn.className = 'hangman-help';
  helpBtn.type = 'button';
  helpBtn.textContent = '?';
  helpBtn.setAttribute('aria-label', 'How to play: show hints');
  canvasBox.append(coach, helpBtn);

  let coachStep = 0;
  const showCoach = (i: number) => {
    coachStep = i;
    coach.hidden = false;
    coach.replaceChildren();
    const txt = document.createElement('div');
    txt.className = 'hangman-coach-text';
    txt.textContent = COACH[i]!;
    const row = document.createElement('div');
    row.className = 'hangman-coach-row';
    const count = document.createElement('span');
    count.textContent = `${i + 1} / ${COACH.length}`;
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.textContent = 'Skip';
    skip.onclick = () => {
      coach.hidden = true;
      coachDone();
    };
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'primary';
    next.textContent = i + 1 < COACH.length ? 'Next' : 'Got it';
    next.onclick = () => {
      if (coachStep + 1 < COACH.length) showCoach(coachStep + 1);
      else {
        coach.hidden = true;
        coachDone();
      }
    };
    row.append(count, skip, next);
    coach.append(txt, row);
  };
  helpBtn.onclick = () => {
    sounds.chalkClick();
    showCoach(0);
  };
  if (!coachSeen()) showCoach(0);

  // Redraw cached chalk art once the web fonts finish loading
  void Promise.all([
    document.fonts?.load(`400 32px ${CHALK_DISPLAY_FONT}`, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
    document.fonts?.load(`400 24px ${CHALK_HAND_FONT}`, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'),
  ])
    .then(() => {
      if (gone) return;
      fontGen++;
      glyphCache.clear();
      finishedLayer.clear();
      pc.invalidateStatic();
    })
    .catch(() => undefined);

  // Persistent phase controls (never rebuild inputs while they exist in the same phase)
  // 1. Teacher's notebook card for secret word entry
  const settingCard = document.createElement('div');
  settingCard.className = 'hangman-setting-card';
  settingCard.hidden = true;

  const settingHead = document.createElement('div');
  settingHead.className = 'hangman-setting-head';
  const settingTitle = document.createElement('h3');
  settingTitle.className = 'hangman-setting-title';
  settingTitle.textContent = 'Pick a Secret Word or Phrase';
  const settingBadge = document.createElement('span');
  settingBadge.className = 'hangman-setting-badge';
  settingBadge.textContent = "Teacher's Card";
  settingHead.append(settingTitle, settingBadge);

  const wordLabel = document.createElement('label');
  wordLabel.className = 'hangman-setting-label';
  wordLabel.textContent = 'Secret word or phrase';
  const wordInput = document.createElement('input');
  wordInput.type = 'text';
  wordInput.className = 'hangman-setting-input';
  wordInput.placeholder = '3–24 letters (spaces allowed)';
  wordInput.maxLength = 28;
  wordInput.autocomplete = 'off';
  wordInput.spellcheck = false;
  wordInput.setAttribute('enterkeyhint', 'done');
  wordLabel.append(wordInput);

  const catLabel = document.createElement('label');
  catLabel.className = 'hangman-setting-label';
  catLabel.textContent = 'Category hint (optional)';
  const catInput = document.createElement('input');
  catInput.type = 'text';
  catInput.className = 'hangman-setting-input';
  catInput.placeholder = 'e.g. Animals, Food & Drink';
  catInput.maxLength = 30;
  catInput.autocomplete = 'off';
  catInput.setAttribute('enterkeyhint', 'done');
  catLabel.append(catInput);

  const errDiv = document.createElement('div');
  errDiv.className = 'hangman-error';
  errDiv.setAttribute('role', 'alert');

  const settingBtns = document.createElement('div');
  settingBtns.className = 'hangman-setting-btns';

  const randomBtn = document.createElement('button');
  randomBtn.type = 'button';
  randomBtn.className = 'btn';
  randomBtn.textContent = 'Pick for me';
  randomBtn.onclick = () => {
    const entry = WORDS[Math.floor(Math.random() * WORDS.length)]!;
    wordInput.value = entry.word;
    catInput.value = entry.category;
    errDiv.textContent = '';
  };

  const submitSecret = () => {
    if (!view || view.phase !== 'setting' || !canAct || viewer !== view.setter) return;
    const res = validateSecret(wordInput.value, catInput.value);
    if (!res.valid) {
      errDiv.textContent = res.error ?? 'Invalid secret word.';
      return;
    }
    errDiv.textContent = '';
    wordInput.value = '';
    catInput.value = '';
    sounds.chalkClick();
    ctx.act({ type: 'setWord', word: res.word!, category: res.category });
  };

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'btn primary';
  playBtn.textContent = 'Set Secret Word';
  playBtn.onclick = submitSecret;

  wordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitSecret();
    }
  });
  catInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitSecret();
    }
  });

  settingBtns.append(randomBtn, playBtn);
  settingCard.append(settingHead, wordLabel, catLabel, errDiv, settingBtns);

  // Waiting card (for non-setter seats during setting phase)
  const waitingCard = document.createElement('div');
  waitingCard.className = 'hangman-wait-card';
  waitingCard.hidden = true;
  const waitingText = document.createElement('p');
  waitingText.style.margin = '0';
  waitingCard.append(waitingText);

  // 2. Guessing panel (A-Z chalk keyboard + solve box)
  const guessingPanel = document.createElement('div');
  guessingPanel.className = 'hangman-controls';
  guessingPanel.hidden = true;

  const kb = document.createElement('div');
  kb.className = 'hangman-keyboard';
  const rows = [
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'],
    ['J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'],
    ['S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'],
  ];

  interface KeySlot {
    btn: HTMLButtonElement;
    circle: SVGCircleElement;
    strike: SVGPathElement;
  }
  const keySlots = new Map<string, KeySlot>();
  const SVG_NS = 'http://www.w3.org/2000/svg';

  for (const row of rows) {
    const rowDiv = document.createElement('div');
    rowDiv.className = 'hangman-kb-row';
    for (const letter of row) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hangman-key';
      btn.setAttribute('aria-label', `Guess letter ${letter}`);

      const span = document.createElement('span');
      span.textContent = letter;

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 32 32');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('class', 'hangman-key-mark');

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', '16');
      circle.setAttribute('cy', '16');
      circle.setAttribute('r', '12.5');
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke-width', '2.6');
      circle.setAttribute('stroke-dasharray', '56 3 16 2');
      circle.setAttribute('stroke-linecap', 'round');
      circle.style.display = 'none';

      const strike = document.createElementNS(SVG_NS, 'path');
      strike.setAttribute('d', 'M5 24 L27 8');
      strike.setAttribute('stroke-width', '3');
      strike.setAttribute('stroke-linecap', 'round');
      strike.style.display = 'none';

      svg.append(circle, strike);
      btn.append(span, svg);

      btn.onclick = () => {
        if (!view || view.phase !== 'guessing' || !canAct || viewer === null || viewer !== view.currentGuesser) return;
        if (view.guessedLetters.includes(letter)) return;
        sounds.chalkClick();
        ctx.act({ type: 'guessLetter', letter });
      };

      keySlots.set(letter, { btn, circle, strike });
      rowDiv.append(btn);
    }
    kb.append(rowDiv);
  }

  const solveRow = document.createElement('div');
  solveRow.className = 'hangman-solve-box';

  const solveInput = document.createElement('input');
  solveInput.type = 'text';
  solveInput.className = 'hangman-solve-input';
  solveInput.maxLength = 50;
  solveInput.autocomplete = 'off';
  solveInput.spellcheck = false;
  solveInput.setAttribute('aria-label', 'Solve whole word');
  solveInput.setAttribute('enterkeyhint', 'send');

  const solveBtn = document.createElement('button');
  solveBtn.type = 'button';
  solveBtn.className = 'btn small';
  solveBtn.textContent = 'Solve';

  const doSolve = () => {
    if (!view || view.phase !== 'guessing' || !canAct || viewer === null || viewer !== view.currentGuesser) return;
    const val = solveInput.value.trim();
    if (val) {
      sounds.chalkClick();
      ctx.act({ type: 'solve', solution: val });
      solveInput.value = '';
    }
  };

  solveBtn.onclick = doSolve;
  solveInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      doSolve();
    }
  });

  solveRow.append(solveInput, solveBtn);

  const solveHint = document.createElement('div');
  solveHint.className = 'hangman-solve-hint';
  solveHint.textContent = 'Tip: You can also press keys A–Z on your physical keyboard to guess';

  guessingPanel.append(kb, solveRow, solveHint);

  // 3. Reveal banner
  const revealBanner = document.createElement('div');
  revealBanner.className = 'hangman-reveal-banner';
  revealBanner.hidden = true;
  const revealText = document.createElement('div');
  revealText.className = 'hangman-reveal-text';
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'btn primary';
  nextBtn.onclick = () => {
    if (!view || view.phase !== 'reveal' || !canAct || viewer === null || viewer !== view.setter) return;
    ctx.act({ type: 'nextRound' });
  };
  revealBanner.append(revealText, nextBtn);

  // 4. Over banner
  const overBanner = document.createElement('div');
  overBanner.className = 'hangman-reveal-banner';
  overBanner.hidden = true;
  const overText = document.createElement('div');
  overText.className = 'hangman-reveal-text';
  overText.textContent = 'Game Over! Final scores are in.';
  overBanner.append(overText);

  controls.append(settingCard, waitingCard, guessingPanel, revealBanner, overBanner);

  // Patch persistent controls in place without replacing focused inputs
  const syncControls = (v: HangmanView, fresh: boolean) => {
    const isSetterCard = v.phase === 'setting' && canAct && viewer !== null && viewer === v.setter;
    const isSettingWait = v.phase === 'setting' && !isSetterCard;

    settingCard.hidden = !isSetterCard;
    if (!isSetterCard || fresh) {
      wordInput.value = '';
      catInput.value = '';
      errDiv.textContent = '';
    }

    waitingCard.hidden = !isSettingWait;
    if (isSettingWait) {
      const setterName = ctx.players[v.setter]?.name ?? `Player ${v.setter + 1}`;
      waitingText.textContent = `Waiting for ${setterName} to set a secret word...`;
    }

    const isGuessing = v.phase === 'guessing';
    guessingPanel.hidden = !isGuessing;
    if (fresh) {
      solveInput.value = '';
    }
    if (isGuessing) {
      const isMyTurn = canAct && viewer !== null && viewer === v.currentGuesser;
      for (const [letter, slot] of keySlots) {
        const isGuessed = v.guessedLetters.includes(letter);
        const isWrong = v.wrongLetters.includes(letter);
        if (isGuessed) {
          slot.btn.disabled = true;
          slot.btn.className = `hangman-key used ${isWrong ? 'wrong' : 'found'}`;
          slot.btn.setAttribute('aria-label', `${letter}, ${isWrong ? 'wrong' : 'found'}`);
          const record = v.letterGuesses.find((lg) => lg.letter === letter);
          const ink = chalkColor(record ? record.seat : 0);
          slot.btn.style.setProperty('--key-chalk', ink);
          slot.circle.style.display = isWrong ? 'none' : '';
          slot.circle.setAttribute('stroke', ink);
          slot.strike.style.display = isWrong ? '' : 'none';
          slot.strike.setAttribute('stroke', ink);
        } else {
          slot.btn.disabled = !isMyTurn;
          slot.btn.className = 'hangman-key';
          slot.btn.setAttribute('aria-label', `Guess letter ${letter}`);
          slot.btn.style.removeProperty('--key-chalk');
          slot.circle.style.display = 'none';
          slot.strike.style.display = 'none';
        }
      }

      solveInput.disabled = !isMyTurn;
      const nextPlaceholder = isMyTurn ? 'Solve it (miss = 2 strokes)' : 'Waiting for turn...';
      if (solveInput.placeholder !== nextPlaceholder) solveInput.placeholder = nextPlaceholder;
      solveBtn.disabled = !isMyTurn;
    }

    const isReveal = v.phase === 'reveal';
    revealBanner.hidden = !isReveal;
    if (isReveal) {
      if (v.revealReason === 'solved') {
        const solverName = v.solver !== null ? (ctx.players[v.solver]?.name ?? `Player ${v.solver + 1}`) : 'Someone';
        revealText.textContent = `${solverName} solved the word! (+3 bonus)`;
      } else {
        const setterName = ctx.players[v.setter]?.name ?? `Player ${v.setter + 1}`;
        revealText.textContent = `The figure was completed! Setter ${setterName} scores ${v.maxStrokes} points!`;
      }
      nextBtn.textContent = v.round + 1 < v.totalRounds ? 'Next Round' : 'Finish Game';
      nextBtn.disabled = !(canAct && viewer !== null && viewer === v.setter);
    }

    overBanner.hidden = v.phase !== 'over';
  };

  // Physical keyboard listener
  const onKeyDown = (e: KeyboardEvent) => {
    if (!canAct || !view || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (view.phase !== 'guessing' || viewer === null || viewer !== view.currentGuesser) {
      return;
    }
    const key = e.key.toUpperCase();
    if (/^[A-Z]$/.test(key) && !view.guessedLetters.includes(key)) {
      sounds.chalkClick();
      ctx.act({ type: 'guessLetter', letter: key });
    }
  };
  window.addEventListener('keydown', onKeyDown);

  return {
    update(v, who, act) {
      const prev = view;
      const now = performance.now();
      const fresh = !prev || prev.round !== v.round || v.moves < prev.moves;

      if (fresh) {
        clearTimers();
        strokeAt.clear();
        charAt.clear();
        solveAt = 0;
        wipeAt = 0;
        for (const p of dustPool) p.active = false;
      }

      let animMs = 0;

      for (let s = 0; s < v.strokes; s++) {
        if (!strokeAt.has(s)) {
          strokeAt.set(s, fresh ? 0 : now);
          if (!fresh && STROKE_DRAW_MS > 0) {
            animMs = Math.max(animMs, STROKE_DRAW_MS + 420);
          }
        }
      }

      // Stagger newly revealed letters into each blank in turn
      const displayStr = v.word ?? v.pattern;
      const newlyRevealed: number[] = [];
      for (let i = 0; i < displayStr.length; i++) {
        const ch = displayStr[i]!;
        if (ch === ' ') continue;
        const isPatternRevealed = v.pattern[i] !== undefined && v.pattern[i] !== '_' && v.pattern[i] !== ' ';
        const isEndReveal = v.phase === 'reveal' && v.word !== null && prev?.phase !== 'reveal';
        const isSetterPreview = !isPatternRevealed && v.phase !== 'reveal' && v.word !== null;

        if (isSetterPreview) {
          if (!charAt.has(i)) charAt.set(i, 0);
        } else if ((isPatternRevealed || isEndReveal) && !charAt.has(i)) {
          if (fresh) {
            charAt.set(i, 0);
          } else {
            newlyRevealed.push(i);
          }
        }
      }

      if (newlyRevealed.length > 0 && !fresh) {
        newlyRevealed.forEach((idx, k) => {
          const t = now + k * LETTER_STAGGER_MS;
          charAt.set(idx, t);
          timers.push(window.setTimeout(() => sounds.chalkTap(k), k * LETTER_STAGGER_MS));
        });
        const lastLetterEnd = (newlyRevealed.length - 1) * LETTER_STAGGER_MS + LETTER_POP_MS;
        animMs = Math.max(animMs, lastLetterEnd);
      }

      if (!fresh && prev && v.moves > prev.moves) {
        if (v.strokes > prev.strokes) {
          sounds.chalkScreech();
          try {
            navigator.vibrate?.(20);
          } catch {
            /* not supported */
          }
        }
        if (v.phase === 'reveal' && prev.phase !== 'reveal') {
          if (v.revealReason === 'solved') {
            const delay = Math.max(0, (newlyRevealed.length - 1) * LETTER_STAGGER_MS) + (REDUCED ? 0 : 120);
            solveAt = now + delay;
            timers.push(window.setTimeout(() => sounds.flourish(), delay));
            animMs = Math.max(animMs, delay + Math.max(FLOURISH_MS, STARS_MS));
          } else if (v.revealReason === 'hanged') {
            if (!REDUCED && WIPE_DUR_MS > 0) {
              wipeAt = now + WIPE_DELAY_MS;
              timers.push(window.setTimeout(() => sounds.eraserWipe(), WIPE_DELAY_MS));
              animMs = Math.max(animMs, WIPE_DELAY_MS + WIPE_DUR_MS + 120);
            }
          }
        }
      }

      view = v;
      viewer = who;
      canAct = act;
      wrap.classList.toggle('phase-guessing', v.phase === 'guessing');

      hudRound.textContent = `Round ${v.round + 1} of ${v.totalRounds}`;
      hudCategory.textContent = v.category ? `Hint: ${v.category}` : '';
      hudCategory.style.display = v.category ? 'inline-block' : 'none';

      if (v.phase === 'setting') {
        const setterName = ctx.players[v.setter]?.name ?? `Player ${v.setter + 1}`;
        hudStatus.textContent = viewer === v.setter ? 'Your turn to pick a word' : `${setterName} is picking a word...`;
      } else if (v.phase === 'guessing') {
        const guesserName = ctx.players[v.currentGuesser]?.name ?? `Player ${v.currentGuesser + 1}`;
        hudStatus.textContent = viewer === v.currentGuesser ? 'Your turn to guess!' : `${guesserName}'s turn`;
      } else if (v.phase === 'reveal') {
        hudStatus.textContent = v.revealReason === 'solved' ? 'Word solved!' : 'Figure completed!';
      } else {
        hudStatus.textContent = 'Game over';
      }

      syncControls(v, fresh);
      if (REDUCED || fresh || animMs <= 0) pc.redraw();
      else pc.animate(animMs + 60);
    },
    destroy() {
      gone = true;
      clearTimers();
      window.removeEventListener('keydown', onKeyDown);
      glyphCache.clear();
      finishedLayer.dispose();
      coach.remove();
      helpBtn.remove();
      pc.destroy();
      wrap.remove();
    },
  };
}
