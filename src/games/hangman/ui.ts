import { PaperCanvas, progress } from '../../paper/canvas';
import type { GameUI, Seat, UICtx } from '../types';
import {
  CHALK_DISPLAY_FONT,
  CHALK_HAND_FONT,
  CHALK_PINK,
  CHALK_WHITE,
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
    ctx.sound('pen');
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
        ctx.sound('pen');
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
      const nextPlaceholder = isMyTurn ? 'Solve whole word (wrong = 2 strokes)...' : 'Waiting for turn...';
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
      wrap.classList.toggle('phase-guessing', v.phase === 'guessing');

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

      syncControls(v, fresh);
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
