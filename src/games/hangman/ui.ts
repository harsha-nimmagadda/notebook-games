import { PaperCanvas, progress } from '../../paper/canvas';
import { HAND_FONT, PENCIL, penCircle, penColor, penCross, penDot, penLine, penText } from '../../paper/pen';
import type { GameUI, Seat, UICtx } from '../types';
import type { HangmanAction, HangmanSettings, HangmanView } from './engine';
import { validateSecret, WORDS } from './words';

const STROKE_DRAW_MS = 250;

export function createUI(ctx: UICtx<HangmanAction, HangmanSettings>): GameUI<HangmanView> {
  let view: HangmanView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;

  const strokeAt = new Map<number, number>();

  // Mount container
  const wrap = document.createElement('div');
  wrap.className = 'hangman-wrap';

  // Inject scoped styles for hangman
  const style = document.createElement('style');
  style.textContent = `
    .hangman-wrap {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      position: relative;
      font-family: ${HAND_FONT};
      color: #2b2b2b;
      padding: 4px 8px 8px;
      overflow-x: hidden;
      overflow-y: auto;
      max-width: 900px;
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
      border-bottom: 1px dashed rgba(59, 59, 59, 0.25);
      flex: none;
    }
    .hangman-hud-round { font-weight: 700; }
    .hangman-hud-category {
      background: rgba(29, 78, 216, 0.08);
      padding: 2px 10px;
      border-radius: 999px;
      font-weight: 600;
    }
    .hangman-hud-status {
      font-weight: 600;
      color: #555;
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
      padding-top: 4px;
    }
    .hangman-setting-card {
      display: flex;
      flex-direction: column;
      gap: 8px;
      background: rgba(255, 253, 246, 0.95);
      border: 1px solid #cfc6ad;
      border-radius: 12px;
      padding: 12px;
      box-shadow: 0 4px 12px rgba(60, 50, 30, 0.08);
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
      border: 1px solid #cfc6ad;
      font: inherit;
      font-size: 1.1rem;
      text-transform: uppercase;
      background: #fff;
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
      border: 1px solid #cfc6ad;
      background: #fffdf6;
      font-family: ${HAND_FONT};
      font-size: 1.25rem;
      font-weight: 700;
      color: #2b2b2b;
      position: relative;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 0 rgba(0, 0, 0, 0.06);
      transition: transform .06s, background .1s;
    }
    .hangman-key:active:not(:disabled) {
      transform: translateY(1px);
    }
    .hangman-key:disabled {
      background: rgba(240, 236, 224, 0.6);
      cursor: not-allowed;
    }
    .hangman-key.used span {
      opacity: 0.35;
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
      border: 1px solid #cfc6ad;
      font: inherit;
      font-size: 1.05rem;
      text-transform: uppercase;
      background: #fffdf6;
    }
    .hangman-solve-hint {
      font-size: 0.8rem;
      color: #7a7466;
      text-align: center;
    }
    .hangman-reveal-banner {
      background: rgba(255, 253, 246, 0.95);
      border: 1px solid #cfc6ad;
      border-radius: 12px;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .hangman-reveal-text {
      font-size: 1.15rem;
      font-weight: 700;
    }
    .hangman-error {
      color: #c62828;
      font-size: 0.9rem;
      font-weight: 600;
    }
    @media (max-width: 480px) {
      .hangman-key { height: 38px; font-size: 1.1rem; }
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

  // Drawing helpers
  const drawGallowsAndFigure = (
    g: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    gw: number,
    gh: number,
    v: HangmanView,
    now: number,
  ) => {
    // 10 parts:
    // 0: Base / Hill
    // 1: Upright post
    // 2: Top beam & support strut
    // 3: Rope
    // 4: Head
    // 5: Torso
    // 6: Left arm
    // 7: Right arm
    // 8: Left leg
    // 9: Right leg

    const baseLineY = gy + gh * 0.94;
    const postX = gx + gw * 0.28;
    const postTopY = gy + gh * 0.08;
    const beamRightX = gx + gw * 0.78;
    const ropeX = gx + gw * 0.72;
    const ropeBottomY = gy + gh * 0.23;

    // Head and body geometry
    const r = Math.min(22, gh * 0.085);
    const headCenterY = ropeBottomY + r;
    const torsoTopY = headCenterY + r;
    const torsoBottomY = torsoTopY + gh * 0.24;
    const armY = torsoTopY + gh * 0.06;
    const armDx = gw * 0.14;
    const armDy = gh * 0.08;
    const legDx = gw * 0.13;
    const legDy = gh * 0.15;

    // Build stroke seats
    const strokeSeats: Seat[] = [];
    for (const sh of v.strokeHistory) {
      for (let k = 0; k < sh.count; k++) {
        strokeSeats.push(sh.seat);
      }
    }

    const preDrawnCount = v.maxStrokes === 6 ? 4 : v.maxStrokes === 8 ? 2 : 0;

    // Draw part helper
    const drawPart = (partIdx: number, color: string, prog = 1) => {
      switch (partIdx) {
        case 0: // Base
          penLine(g, gx + gw * 0.06, baseLineY, gx + gw * 0.54, baseLineY, { color, width: 3.2, seed: 10, progress: prog });
          penLine(g, gx + gw * 0.16, baseLineY, postX, baseLineY - gh * 0.08, { color, width: 2.2, seed: 11, progress: prog });
          penLine(g, gx + gw * 0.4, baseLineY, postX, baseLineY - gh * 0.08, { color, width: 2.2, seed: 12, progress: prog });
          break;
        case 1: // Post
          penLine(g, postX, baseLineY, postX, postTopY, { color, width: 3.5, seed: 20, progress: prog });
          break;
        case 2: // Top beam & strut
          penLine(g, postX - gw * 0.04, postTopY, beamRightX, postTopY, { color, width: 3.2, seed: 30, progress: prog });
          penLine(g, postX, postTopY + gh * 0.18, postX + gw * 0.18, postTopY, { color, width: 2.2, seed: 31, progress: prog });
          break;
        case 3: // Rope
          penLine(g, ropeX, postTopY, ropeX, ropeBottomY, { color, width: 2.4, seed: 40, progress: prog });
          break;
        case 4: // Head
          penCircle(g, ropeX, headCenterY, r, { color, width: 2.4, seed: 50, progress: prog });
          if (v.strokes >= v.maxStrokes && prog > 0.8) {
            // Dead eyes (X)
            penCross(g, ropeX - r * 0.35, headCenterY - r * 0.05, r * 0.22, { color: PENCIL, width: 1.8, seed: 51 });
            penCross(g, ropeX + r * 0.35, headCenterY - r * 0.05, r * 0.22, { color: PENCIL, width: 1.8, seed: 52 });
            // Sad / tongue
            penLine(g, ropeX - r * 0.25, headCenterY + r * 0.45, ropeX + r * 0.25, headCenterY + r * 0.42, { color: PENCIL, width: 2, seed: 53 });
          } else if (v.revealReason === 'solved' && prog > 0.8) {
            // Happy face
            penDot(g, ropeX - r * 0.32, headCenterY - r * 0.05, 2.2, PENCIL);
            penDot(g, ropeX + r * 0.32, headCenterY - r * 0.05, 2.2, PENCIL);
            penLine(g, ropeX - r * 0.3, headCenterY + r * 0.35, ropeX + r * 0.3, headCenterY + r * 0.35, { color: PENCIL, width: 1.8, seed: 54 });
          }
          break;
        case 5: // Torso
          penLine(g, ropeX, torsoTopY, ropeX, torsoBottomY, { color, width: 2.6, seed: 60, progress: prog });
          break;
        case 6: // Left arm
          penLine(g, ropeX, armY, ropeX - armDx, armY + armDy, { color, width: 2.4, seed: 70, progress: prog });
          break;
        case 7: // Right arm
          penLine(g, ropeX, armY, ropeX + armDx, armY + armDy, { color, width: 2.4, seed: 80, progress: prog });
          break;
        case 8: // Left leg
          penLine(g, ropeX, torsoBottomY, ropeX - legDx, torsoBottomY + legDy, { color, width: 2.4, seed: 90, progress: prog });
          break;
        case 9: // Right leg
          penLine(g, ropeX, torsoBottomY, ropeX + legDx, torsoBottomY + legDy, { color, width: 2.4, seed: 100, progress: prog });
          break;
      }
    };

    // Pre-drawn parts
    for (let p = 0; p < preDrawnCount; p++) {
      drawPart(p, PENCIL, 1);
    }

    // Guessed strokes
    for (let s = 0; s < v.strokes; s++) {
      const partIdx = preDrawnCount + s;
      if (partIdx > 9) break;
      const seat = strokeSeats[s] ?? 0;
      const col = penColor(seat);
      const startT = strokeAt.get(s) ?? 0;
      const p = progress(now, startT, STROKE_DRAW_MS);
      drawPart(partIdx, col, p);
    }
  };

  const drawWordBlanks = (
    g: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    ww: number,
    wh: number,
    v: HangmanView,
  ) => {
    const wordOrPattern = v.word ?? v.pattern;
    if (!wordOrPattern) return;

    // Split words by space
    const words = wordOrPattern.split(' ');
    const maxLettersInWord = Math.max(...words.map((w) => w.length), 1);
    const maxLettersAcross = words.reduce((acc, w) => acc + w.length, 0);

    // Determine letter box size
    const availableWidth = ww - 24;
    let letterW = Math.min(38, Math.max(16, availableWidth / Math.max(8, maxLettersAcross + words.length * 0.8)));
    if (letterW < 20 && words.length > 1) {
      // Split into multiple lines
      letterW = Math.min(36, Math.max(18, availableWidth / (maxLettersInWord + 2)));
    }
    const letterGap = Math.max(3, letterW * 0.2);
    const wordGap = letterW * 0.9;
    const lineHeight = letterW * 1.5;

    // Build lines of words that fit
    const lines: string[][] = [[]];
    let curLineLen = 0;
    for (const w of words) {
      const wWidth = w.length * (letterW + letterGap);
      if (curLineLen > 0 && curLineLen + wordGap + wWidth > availableWidth) {
        lines.push([w]);
        curLineLen = wWidth;
      } else {
        lines[lines.length - 1]!.push(w);
        curLineLen += (curLineLen > 0 ? wordGap : 0) + wWidth;
      }
    }

    const totalLinesH = lines.length * lineHeight;
    let startY = wy + (wh - totalLinesH) / 2 + letterW * 0.6;

    let charGlobalIdx = 0;
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const lineWords = lines[lineIdx]!;
      const lineWidth = lineWords.reduce((sum, w, i) => sum + w.length * (letterW + letterGap) - letterGap + (i > 0 ? wordGap : 0), 0);
      let curX = wx + (ww - lineWidth) / 2;
      const curY = startY + lineIdx * lineHeight;

      for (let wi = 0; wi < lineWords.length; wi++) {
        const wordStr = lineWords[wi]!;
        for (let ci = 0; ci < wordStr.length; ci++) {
          const ch = wordStr[ci]!;
          const patternCh = v.pattern[charGlobalIdx] ?? '_';
          const isGuessed = patternCh !== '_' && patternCh !== ' ';
          const isRevealedAnswer = !isGuessed && v.word !== null && ch !== ' ';

          // Underscore blank
          penLine(g, curX, curY, curX + letterW, curY, { color: PENCIL, width: 2.6, seed: charGlobalIdx * 3 });

          // Letter
          if (isGuessed) {
            penText(g, ch, curX + letterW / 2, curY - letterW * 0.45, {
              size: letterW * 0.95,
              color: PENCIL,
              seed: charGlobalIdx * 7,
            });
          } else if (isRevealedAnswer) {
            // Missed letter revealed at round end
            penText(g, ch, curX + letterW / 2, curY - letterW * 0.45, {
              size: letterW * 0.95,
              color: '#dc2626',
              seed: charGlobalIdx * 7,
            });
          }

          curX += letterW + letterGap;
          charGlobalIdx++;
        }
        // Account for space
        curX += wordGap - letterGap;
        charGlobalIdx++;
      }
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    // Draw notebook paper ruled margin line lightly
    penLine(g, 20, 0, 20, h, { color: 'rgba(220, 70, 70, 0.2)', width: 1.5, wobble: 0 });

    const isWide = w >= 600;
    if (isWide) {
      // Landscape / wide side-by-side
      const gallowsW = w * 0.42;
      const wordW = w * 0.58;
      drawGallowsAndFigure(g, 10, 10, gallowsW - 15, h - 20, v, now);
      drawWordBlanks(g, gallowsW, 10, wordW - 20, h - 20, v);
    } else {
      // Portrait stacked
      const gallowsH = h * 0.55;
      const wordH = h * 0.45;
      drawGallowsAndFigure(g, 10, 5, w - 20, gallowsH - 10, v, now);
      drawWordBlanks(g, 10, gallowsH, w - 20, wordH - 10, v);
    }
  };

  const pc = new PaperCanvas(canvasBox, draw);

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
      // Keyboard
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
            const ink = penColor(guesserSeat);

            // Cross out in guesser ink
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
      overCard.innerHTML = `<div class="hangman-reveal-text">Game Over! Final scores are in.</div>`;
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

      // Record timestamps for new strokes
      for (let s = 0; s < v.strokes; s++) {
        if (!strokeAt.has(s)) {
          strokeAt.set(s, fresh ? 0 : now);
        }
      }

      // Play sound effects for moves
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

      // Update HUD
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
      window.removeEventListener('keydown', onKeyDown);
      pc.destroy();
      wrap.remove();
    },
  };
}
