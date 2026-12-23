/** Results panel: class report card with final chalkboard snapshot, scores, letters found, and words solved. */
import type { ResultsCtx, Seat } from '../types';
import {
  CHALK_DISPLAY_FONT,
  CHALK_PINK,
  CHALK_WHITE,
  CHALK_YELLOW,
  ChalkGlyphCache,
  chalkCircle,
  chalkColor,
  chalkLine,
  drawCachedChalkLetter,
  drawChalkboardStatic,
} from './chalk';
import type { HangmanView } from './engine';

export function renderResults(rc: ResultsCtx<HangmanView>): HTMLElement {
  const v = rc.view;
  const root = document.createElement('div');
  root.className = 'hangman-results';

  // Mini final-round chalkboard snapshot
  const cw = 248;
  const ch = 104;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.className = 'hangman-mini';
  cv.width = Math.round(cw * dpr);
  cv.height = Math.round(ch * dpr);
  cv.style.width = `${cw}px`;
  cv.style.height = `${ch}px`;
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', 'Final chalkboard');

  const g = cv.getContext('2d');
  if (g) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const m = drawChalkboardStatic(g, cw, ch, 99);

    // Mini gallows on left
    const gx = m.slateX + 6;
    const gy = m.slateY + 6;
    const gw = 72;
    const gh = m.slateH - 12;
    const baseY = gy + gh * 0.92;
    const postX = gx + gw * 0.28;
    const topY = gy + gh * 0.1;
    const ropeX = gx + gw * 0.72;
    const ropeY = gy + gh * 0.26;
    const r = 7;

    const strokeSeats: Seat[] = [];
    for (const sh of v.strokeHistory) {
      for (let k = 0; k < sh.count; k++) strokeSeats.push(sh.seat);
    }
    const pre = v.maxStrokes === 6 ? 4 : v.maxStrokes === 8 ? 2 : 0;
    const partColor = (idx: number) =>
      idx < pre ? CHALK_WHITE : chalkColor(strokeSeats[idx - pre] ?? 0);

    const drawnParts = pre + v.strokes;
    if (drawnParts > 0) chalkLine(g, gx + 4, baseY, gx + 40, baseY, { color: partColor(0), width: 2, seed: 10 });
    if (drawnParts > 1) chalkLine(g, postX, baseY, postX, topY, { color: partColor(1), width: 2, seed: 20 });
    if (drawnParts > 2) chalkLine(g, postX - 2, topY, gx + gw * 0.78, topY, { color: partColor(2), width: 2, seed: 30 });
    if (drawnParts > 3) chalkLine(g, ropeX, topY, ropeX, ropeY, { color: partColor(3), width: 1.6, seed: 40 });
    if (drawnParts > 4) chalkCircle(g, ropeX, ropeY + r, r, { color: partColor(4), width: 1.7, seed: 50 });
    if (drawnParts > 5) chalkLine(g, ropeX, ropeY + r * 2, ropeX, ropeY + r * 2 + 16, { color: partColor(5), width: 1.7, seed: 60 });
    if (drawnParts > 6) chalkLine(g, ropeX, ropeY + r * 2 + 4, ropeX - 10, ropeY + r * 2 + 11, { color: partColor(6), width: 1.6, seed: 70 });
    if (drawnParts > 7) chalkLine(g, ropeX, ropeY + r * 2 + 4, ropeX + 10, ropeY + r * 2 + 11, { color: partColor(7), width: 1.6, seed: 80 });
    if (drawnParts > 8) chalkLine(g, ropeX, ropeY + r * 2 + 16, ropeX - 9, ropeY + r * 2 + 27, { color: partColor(8), width: 1.6, seed: 90 });
    if (drawnParts > 9) chalkLine(g, ropeX, ropeY + r * 2 + 16, ropeX + 9, ropeY + r * 2 + 27, { color: partColor(9), width: 1.6, seed: 100 });

    // Final word on right
    const finalText = (v.word ?? v.pattern).trim();
    if (finalText) {
      const cache = new ChalkGlyphCache();
      const wx = gx + gw + 8;
      const ww = m.slateX + m.slateW - wx - 6;
      const words = finalText.split(' ');
      const maxLen = Math.max(words.reduce((s, w) => s + w.length, 0) + words.length - 1, 1);
      const sz = Math.max(9, Math.min(18, Math.floor(ww / (maxLen * 1.05))));
      const step = sz * 1.02;
      const totalW = finalText.length * step;
      let cx = wx + Math.max(4, (ww - totalW) / 2) + sz * 0.45;
      const cy = m.slateY + m.slateH * 0.56;
      for (let i = 0; i < finalText.length && cx < m.slateX + m.slateW - 8; i++) {
        const ch = finalText[i]!;
        if (ch !== ' ') {
          const guessed = v.pattern[i] !== '_' && v.pattern[i] !== undefined;
          drawCachedChalkLetter(g, cache, {
            letter: ch,
            color: guessed ? CHALK_YELLOW : CHALK_PINK,
            cx,
            cy,
            size: sz,
            seed: i + 11,
            font: CHALK_DISPLAY_FONT,
          });
        }
        cx += step;
      }
      cache.clear();
    }
  }

  // Class Report card table
  const card = document.createElement('div');
  card.className = 'hangman-report';

  const header = document.createElement('div');
  header.className = 'hangman-report-head';
  const title = document.createElement('span');
  title.className = 'hangman-report-title';
  title.textContent = 'Class Report';
  const meta = document.createElement('span');
  meta.className = 'hangman-report-meta';
  meta.textContent = `${v.totalRounds} round${v.totalRounds === 1 ? '' : 's'} · ${v.maxStrokes} strokes`;
  header.append(title, meta);

  const table = document.createElement('table');
  table.className = 'hangman-report-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of ['Student', 'Letters', 'Solved', 'Score']) {
    const th = document.createElement('th');
    th.textContent = col;
    headRow.append(th);
  }
  thead.append(headRow);

  const tbody = document.createElement('tbody');
  const winnerSet = new Set(rc.outcome.winners);
  const rows = rc.players
    .map((p) => ({
      p,
      score: v.scores[p.seat] ?? 0,
      letters: v.lettersFound ? v.lettersFound[p.seat] : undefined,
      solved: v.wordsSolved ? v.wordsSolved[p.seat] : undefined,
    }))
    .sort((a, b) => b.score - a.score || a.p.seat - b.p.seat);

  for (const { p, score, letters, solved } of rows) {
    const tr = document.createElement('tr');
    if (winnerSet.has(p.seat)) tr.className = 'winner';

    const tdName = document.createElement('td');
    const nameWrap = document.createElement('span');
    nameWrap.className = 'hangman-report-name';
    const badge = document.createElement('span');
    badge.className = 'hangman-report-dot';
    badge.style.background = chalkColor(p.seat);
    badge.setAttribute('aria-hidden', 'true');
    const nm = document.createElement('span');
    nm.textContent = winnerSet.has(p.seat) ? `★ ${p.name}` : p.name;
    nameWrap.append(badge, nm);
    tdName.append(nameWrap);

    const tdLetters = document.createElement('td');
    tdLetters.textContent = letters !== undefined ? String(letters) : '—';

    const tdSolved = document.createElement('td');
    tdSolved.textContent = solved !== undefined ? String(solved) : '—';

    const tdScore = document.createElement('td');
    tdScore.className = 'hangman-report-score';
    tdScore.textContent = String(score);

    tr.append(tdName, tdLetters, tdSolved, tdScore);
    tbody.append(tr);
  }

  table.append(thead, tbody);
  card.append(header, table);
  root.append(cv, card);
  return root;
}
