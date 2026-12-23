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
  chalkLine,
  drawCachedChalkLetter,
  drawChalkboardStatic,
  getBoardMetrics,
} from './chalk';
import type { HangmanAction, HangmanSettings, HangmanView } from './engine';
import { validateSecret, WORDS } from './words';

const STROKE_DRAW_MS = 250;

export function createUI(ctx: UICtx<HangmanAction, HangmanSettings>): GameUI<HangmanView> {
  let view: HangmanView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let gone = false;
  let fontGen = 0;

  const strokeAt = new Map<number, number>();
  const glyphCache = new ChalkGlyphCache();
  const finishedLayer = new ChalkFinishedLayer();

  // Mount container
  const wrap = document.createElement('div');
  wrap.className = 'hangman-wrap';

  // Temporary scoped layout styles (expanded into theme.css in Step 2)
  const style = document.createElement('style');
  style.textContent = `
    .hangman-wrap {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      position: relative;
      font-family: ${CHALK_HAND_FONT};
      color: ${CHALK_WHITE};
      background: #1b3128;
      padding: 4px 8px 8px;
      overflow-x: hidden;
      overflow-y: auto;
      max-width: 920px;
      margin: 0 auto;
      width: 100%;
    }
    .hangman-hud {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 4px 8px;
      padding: 4px 8px;
      font-size: 1.05rem;
      border-bottom: 1px dashed rgba(244, 241, 232, 0.25);
      flex: none;
    }
    .hangman-hud-round { font-weight: 700; color: ${CHALK_WHITE}; }
    .hangman-hud-category {
      background: rgba(255, 209, 102, 0.16);
      border: 1px solid rgba(255, 209, 102, 0.45);
      color: ${CHALK_YELLOW};
      padding: 2px 10px;
      border-radius: 999px;
      font-weight: 600;
    }
    .hangman-hud-status {
      font-weight: 600;
      color: #d6e2db;
    }
    .hangman-canvas-area {
      flex: 1;
      min-height: 220px;
      max-height: 480px;
      position: relative;
      display: flex;
    }
    .hangman-controls {
      flex: none;
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 6px;
    }
    .hangman-setting-card {
      display: flex;
      flex-direction: column;
      gap: 8px;
      background: #fbf7ea;
      color: #232a25;
      border: 1px solid #c9bea2;
      border-radius: 12px;
      padding: 12px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.24);
    }
    .hangman-setting-title {
      font-size: 1.15rem;
      font-weight: 700;
      margin: 0;
    }
    .hangman-setting-input {
      width: 100%;
      min-height: 40px;
      padding: 6px 12px;
      border-radius: 10px;
      border: 1px solid #c9bea2;
      font: inherit;
      font-size: 1.1rem;
      text-transform: uppercase;
      background: #fff;
      color: #232a25;
    }
    .hangman-setting-btns {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .hangman-keyboard {
      display: flex;
      flex-direction: column;
      gap: 4px;
      align-items: center;
      width: 100%;
    }
    .hangman-kb-row {
      display: flex;
      gap: 3px;
      width: 100%;
      max-width: 520px;
      justify-content: center;
    }
    .hangman-key {
      flex: 1;
      min-width: 0;
      height: 42px;
      border-radius: 8px;
      border: 1.5px solid rgba(244, 241, 232, 0.35);
      background: rgba(34, 59, 48, 0.92);
      font-family: ${CHALK_HAND_FONT};
      font-size: 1.25rem;
      font-weight: 700;
      color: ${CHALK_WHITE};
      position: relative;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 0 rgba(0, 0, 0, 0.3);
      transition: transform .06s, background .1s;
    }
    .hangman-key:active:not(:disabled) {
      transform: translateY(1px);
    }
    .hangman-key:disabled {
      background: rgba(24, 43, 35, 0.65);
      cursor: not-allowed;
    }
    .hangman-key.used span {
      opacity: 0.65;
    }
    .hangman-solve-box {
      display: flex;
      align-items: center;
      gap: 6px;
      max-width: 520px;
      margin: 2px auto 0;
      width: 100%;
    }
    .hangman-solve-input {
      flex: 1;
      min-height: 38px;
      padding: 4px 10px;
      border-radius: 10px;
      border: 1.5px solid rgba(244, 241, 232, 0.35);
      font: inherit;
      font-size: 1.05rem;
      text-transform: uppercase;
      background: rgba(23, 42, 34, 0.92);
      color: ${CHALK_WHITE};
    }
    .hangman-solve-input::placeholder {
      color: rgba(244, 241, 232, 0.62);
    }
    .hangman-solve-hint {
      font-size: 0.85rem;
      color: #c5d4cb;
      text-align: center;
    }
    .hangman-reveal-banner {
      background: rgba(27, 49, 40, 0.95);
      border: 1.5px solid rgba(244, 241, 232, 0.4);
      border-radius: 12px;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      color: ${CHALK_WHITE};
    }
    .hangman-reveal-text {
      font-size: 1.15rem;
      font-weight: 700;
    }
    .hangman-error {
      color: #b91c1c;
      font-size: 0.9rem;
      font-weight: 600;
    }
    @media (max-width: 480px) {
      .hangman-key { height: 42px; font-size: 1.1rem; }
      .hangman-hud { font-size: 0.95rem; }
      .hangman-canvas-area { min-height: 190px; }
    }
  `;
  wrap.append(style);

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

  // Canvas area
  const canvasBox = document.createElement('div');
  canvasBox.className = 'hangman-canvas-area';
  wrap.append(canvasBox);

  // Controls area
  const controls = document.createElement('div');
  controls.className = 'hangman-controls';
  wrap.append(controls);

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
      const gallowsW = Math.round(innerW * 0.42);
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

  // Draws one gallows/figure part (0..9)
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
  ) => {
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

    switch (partIdx) {
      case 0: // Base & braces
        chalkLine(g, gx + gw * 0.06, baseLineY, gx + gw * 0.54, baseLineY, {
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
        chalkLine(g, postX, baseLineY, postX, postTopY, {
          color,
          width: strokeW * 1.2,
          seed: 20,
          progress: prog,
        });
        break;
      case 2: // Top beam & strut
        chalkLine(g, postX - gw * 0.04, postTopY, beamRightX, postTopY, {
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
        chalkLine(g, ropeX, postTopY, ropeX, ropeBottomY, {
          color,
          width: strokeW * 0.9,
          seed: 40,
          progress: prog,
        });
        break;
      case 4: // Head (gentle cartoonish expression)
        chalkCircle(g, ropeX, headCenterY, r, { color, width: strokeW, seed: 50, progress: prog });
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
        chalkLine(g, ropeX, torsoTopY, ropeX, torsoBottomY, { color, width: strokeW, seed: 60, progress: prog });
        break;
      case 6: // Left arm
        chalkLine(g, ropeX, armY, ropeX - armDx, armY + armDy, { color, width: strokeW * 0.95, seed: 70, progress: prog });
        break;
      case 7: // Right arm
        chalkLine(g, ropeX, armY, ropeX + armDx, armY + armDy, { color, width: strokeW * 0.95, seed: 80, progress: prog });
        break;
      case 8: // Left leg
        chalkLine(g, ropeX, torsoBottomY, ropeX - legDx, torsoBottomY + legDy, {
          color,
          width: strokeW * 0.95,
          seed: 90,
          progress: prog,
        });
        break;
      case 9: // Right leg
        chalkLine(g, ropeX, torsoBottomY, ropeX + legDx, torsoBottomY + legDy, {
          color,
          width: strokeW * 0.95,
          seed: 100,
          progress: prog,
        });
        break;
    }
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

  const drawWordBlanksAndLetters = (
    g: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    ww: number,
    wh: number,
    v: HangmanView,
  ) => {
    const wordOrPattern = v.word ?? v.pattern;
    if (!wordOrPattern) return;

    const { lines, letterW, letterGap, wordGap, lineHeight } = layoutWordLines(wordOrPattern, ww, wh);
    const totalLinesH = lines.length * lineHeight;
    const startY = wy + (wh - totalLinesH) / 2 + letterW * 0.92;

    // Map each revealed letter to its guesser's chalk colour
    const letterSeat = new Map<string, Seat>();
    for (const lg of v.letterGuesses) {
      letterSeat.set(lg.letter, lg.seat);
    }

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

          // Chalk underscore blank
          chalkLine(g, curX, curY, curX + letterW, curY, {
            color: CHALK_WHITE,
            width: Math.max(2, letterW * 0.1),
            wobble: 0.7,
            seed: charGlobalIdx * 3 + 5,
            alpha: 0.88,
          });

          if (isGuessed) {
            const seat = letterSeat.get(ch);
            const col = seat !== undefined ? chalkColor(seat) : CHALK_WHITE;
            drawCachedChalkLetter(g, glyphCache, {
              letter: ch,
              color: col,
              cx: curX + letterW / 2,
              cy: curY - letterW * 0.46,
              size: letterW * 0.96,
              seed: charGlobalIdx * 7 + 1,
              font: CHALK_DISPLAY_FONT,
            });
          } else if (isRevealedAnswer) {
            drawCachedChalkLetter(g, glyphCache, {
              letter: ch,
              color: CHALK_PINK,
              cx: curX + letterW / 2,
              cy: curY - letterW * 0.46,
              size: letterW * 0.96,
              seed: charGlobalIdx * 7 + 1,
              font: CHALK_DISPLAY_FONT,
            });
          }

          curX += letterW + letterGap;
          charGlobalIdx++;
        }
        curX += wordGap - letterGap;
        charGlobalIdx++;
      }
    }
  };

  const drawStatic = (g: CanvasRenderingContext2D, w: number, h: number) => {
    drawChalkboardStatic(g, w, h, 42);
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const { gallows, word } = boardRegions(w, h);
    const dpr = Math.min(2, window.devicePixelRatio || 1);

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

    const cacheKey = [
      v.round,
      v.maxStrokes,
      v.revealReason ?? '',
      v.pattern,
      v.word ?? '',
      finishedCount,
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
      drawWordBlanksAndLetters(fg, word.x, word.y, word.w, word.h, v);
    });

    for (const st of activeStrokes) {
      drawPart(g, gallows.x, gallows.y, gallows.w, gallows.h, st.partIdx, st.color, st.prog, v);
    }
  };

  const pc = new PaperCanvas(canvasBox, draw, drawStatic);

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

  // Render controls according to phase
  const renderControls = () => {
    controls.innerHTML = '';
    const v = view;
    if (!v) return;

    // 1. Setting phase
    if (v.phase === 'setting') {
      const isSetter = viewer !== null && viewer === v.setter;
      if (isSetter && canAct) {
        const card = document.createElement('div');
        card.className = 'hangman-setting-card';

        const title = document.createElement('h3');
        title.className = 'hangman-setting-title';
        title.textContent = 'Pick a Secret Word or Phrase';

        const wordInput = document.createElement('input');
        wordInput.type = 'text';
        wordInput.className = 'hangman-setting-input';
        wordInput.placeholder = 'Secret word (3-24 letters)';
        wordInput.maxLength = 24;

        const catInput = document.createElement('input');
        catInput.type = 'text';
        catInput.className = 'hangman-setting-input';
        catInput.placeholder = 'Category hint (optional, e.g. Animals)';
        catInput.maxLength = 30;

        const errDiv = document.createElement('div');
        errDiv.className = 'hangman-error';

        const btns = document.createElement('div');
        btns.className = 'hangman-setting-btns';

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

        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'btn primary';
        playBtn.textContent = 'Set Secret Word';
        playBtn.onclick = () => {
          const res = validateSecret(wordInput.value, catInput.value);
          if (!res.valid) {
            errDiv.textContent = res.error ?? 'Invalid secret word.';
            return;
          }
          ctx.sound('pen');
          ctx.act({ type: 'setWord', word: res.word!, category: res.category });
        };

        btns.append(randomBtn, playBtn);
        card.append(title, wordInput, catInput, errDiv, btns);
        controls.append(card);
      } else {
        const waiting = document.createElement('div');
        waiting.className = 'hangman-setting-card';
        const setterName = ctx.players[v.setter]?.name ?? `Player ${v.setter + 1}`;
        const waitP = document.createElement('p');
        waitP.style.cssText = 'margin:0;font-size:1.15rem;font-weight:600;';
        waitP.textContent = `Waiting for ${setterName} to set a secret word...`;
        waiting.append(waitP);
        controls.append(waiting);
      }
      return;
    }

    // 2. Guessing phase
    if (v.phase === 'guessing') {
      const kb = document.createElement('div');
      kb.className = 'hangman-keyboard';

      const rows = [
        ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'],
        ['J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'],
        ['S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'],
      ];

      const isMyTurn = canAct && viewer !== null && viewer === v.currentGuesser;

      for (const row of rows) {
        const rowDiv = document.createElement('div');
        rowDiv.className = 'hangman-kb-row';
        for (const letter of row) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'hangman-key';

          const span = document.createElement('span');
          span.textContent = letter;
          btn.append(span);

          const isGuessed = v.guessedLetters.includes(letter);
          if (isGuessed) {
            btn.disabled = true;
            btn.classList.add('used');
            const record = v.letterGuesses.find((lg) => lg.letter === letter);
            const guesserSeat = record ? record.seat : 0;
            const ink = chalkColor(guesserSeat);

            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 32 32');
            svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', 'M7 7 L25 25 M25 7 L7 25');
            path.setAttribute('stroke', ink);
            path.setAttribute('stroke-width', '3');
            path.setAttribute('stroke-linecap', 'round');
            svg.append(path);
            btn.append(svg);
          } else {
            btn.disabled = !isMyTurn;
            btn.onclick = () => {
              if (isMyTurn) {
                ctx.sound('pen');
                ctx.act({ type: 'guessLetter', letter });
              }
            };
          }
          rowDiv.append(btn);
        }
        kb.append(rowDiv);
      }
      controls.append(kb);

      // Solve box
      const solveRow = document.createElement('div');
      solveRow.className = 'hangman-solve-box';

      const solveInput = document.createElement('input');
      solveInput.type = 'text';
      solveInput.className = 'hangman-solve-input';
      solveInput.placeholder = isMyTurn ? 'Solve whole word (wrong solve costs 2 strokes)...' : 'Waiting for turn...';
      solveInput.disabled = !isMyTurn;

      const solveBtn = document.createElement('button');
      solveBtn.type = 'button';
      solveBtn.className = 'btn small';
      solveBtn.textContent = 'Solve';
      solveBtn.disabled = !isMyTurn;

      const doSolve = () => {
        const val = solveInput.value.trim();
        if (val && isMyTurn) {
          ctx.sound('pen');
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
      controls.append(solveRow);

      const hint = document.createElement('div');
      hint.className = 'hangman-solve-hint';
      hint.textContent = 'Tip: You can also press keys A–Z on your physical keyboard to guess';
      controls.append(hint);

      return;
    }

    // 3. Reveal phase
    if (v.phase === 'reveal') {
      const banner = document.createElement('div');
      banner.className = 'hangman-reveal-banner';

      const text = document.createElement('div');
      text.className = 'hangman-reveal-text';
      if (v.revealReason === 'solved') {
        const solverName = v.solver !== null ? (ctx.players[v.solver]?.name ?? `Player ${v.solver + 1}`) : 'Someone';
        text.textContent = `${solverName} solved the word! (+3 bonus)`;
      } else {
        const setterName = ctx.players[v.setter]?.name ?? `Player ${v.setter + 1}`;
        text.textContent = `The figure was completed! Setter ${setterName} scores ${v.maxStrokes} points!`;
      }

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn primary';
      nextBtn.textContent = v.round + 1 < v.totalRounds ? 'Next Round' : 'Finish Game';
      nextBtn.disabled = !(canAct && viewer !== null && viewer === v.setter);
      nextBtn.onclick = () => {
        if (nextBtn.disabled) return;
        ctx.act({ type: 'nextRound' });
      };

      banner.append(text, nextBtn);
      controls.append(banner);
      return;
    }

    // 4. Over phase
    if (v.phase === 'over') {
      const overCard = document.createElement('div');
      overCard.className = 'hangman-reveal-banner';
      const overText = document.createElement('div');
      overText.className = 'hangman-reveal-text';
      overText.textContent = 'Game Over! Final scores are in.';
      overCard.append(overText);
      controls.append(overCard);
    }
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
      ctx.sound('pen');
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
        strokeAt.clear();
      }

      for (let s = 0; s < v.strokes; s++) {
        if (!strokeAt.has(s)) {
          strokeAt.set(s, fresh ? 0 : now);
        }
      }

      if (!fresh && prev && v.moves > prev.moves) {
        if (v.phase === 'reveal') {
          ctx.sound(v.revealReason === 'solved' ? 'win' : 'lose');
        } else if (v.strokes > prev.strokes) {
          ctx.sound('miss');
        } else if (v.scores.some((sc, i) => sc > (prev.scores[i] ?? 0))) {
          ctx.sound('hit');
        } else {
          ctx.sound('pen');
        }
      }

      view = v;
      viewer = who;
      canAct = act;

      hudRound.textContent = `Round ${v.round + 1} of ${v.totalRounds}`;
      hudCategory.textContent = v.category ? `Category: ${v.category}` : '';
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

      renderControls();
      pc.animate(STROKE_DRAW_MS + 80);
    },
    destroy() {
      gone = true;
      window.removeEventListener('keydown', onKeyDown);
      glyphCache.clear();
      finishedLayer.dispose();
      pc.destroy();
      wrap.remove();
    },
  };
}
