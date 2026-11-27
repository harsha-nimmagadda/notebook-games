import { HAND_FONT, penColor, PENCIL } from '../../paper/pen';
import { clear, h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { CATEGORY_LABELS } from './dictionary';
import type { NPATAction, NPATSettings, NPATView } from './engine';

const STYLE_ID = 'npat-game-styles';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .npat-container {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      padding: 12px;
      box-sizing: border-box;
      font-family: ${HAND_FONT};
      color: ${PENCIL};
      overflow-y: auto;
      gap: 12px;
    }
    .npat-header-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      padding: 10px 14px;
      background: #faf8f2;
      border: 1px solid #e0ded4;
      border-radius: 8px;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    }
    .npat-letter-badge {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-size: 1.25rem;
      font-weight: bold;
    }
    .npat-letter-stamp {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 46px;
      height: 46px;
      border-radius: 6px;
      border: 2.5px solid #d32f2f;
      color: #d32f2f;
      font-size: 2rem;
      font-weight: bold;
      background: rgba(211, 47, 47, 0.08);
      transform: rotate(-2deg);
    }
    .npat-timer-pill {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 1.15rem;
      padding: 4px 10px;
      border-radius: 16px;
      background: rgba(59, 59, 59, 0.08);
    }
    .npat-timer-pill.urgent {
      background: rgba(211, 47, 47, 0.15);
      color: #d32f2f;
      font-weight: bold;
      animation: npat-pulse 1s infinite alternate;
    }
    @keyframes npat-pulse {
      0% { transform: scale(1); }
      100% { transform: scale(1.04); }
    }
    .npat-sheet {
      flex: 1;
      display: flex;
      flex-direction: column;
      background: #fffefb;
      border: 1px solid #e2ded5;
      border-radius: 8px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
      padding: 14px;
      overflow-x: auto;
      gap: 14px;
    }
    .npat-table {
      width: 100%;
      border-collapse: collapse;
      min-width: 520px;
    }
    .npat-table th {
      padding: 8px 10px;
      text-align: left;
      border-bottom: 2px solid ${PENCIL};
      font-size: 1.2rem;
      color: ${PENCIL};
    }
    .npat-table td {
      padding: 10px;
      border-bottom: 1px solid rgba(80, 130, 200, 0.3);
      font-size: 1.25rem;
      vertical-align: middle;
    }
    .npat-input {
      width: 100%;
      font-family: ${HAND_FONT};
      font-size: 1.3rem;
      border: none;
      border-bottom: 1.5px solid rgba(59, 59, 59, 0.35);
      background: transparent;
      outline: none;
      padding: 4px 2px;
      box-sizing: border-box;
      transition: border-bottom-color 0.15s ease;
    }
    .npat-input:focus {
      border-bottom-color: currentColor;
    }
    .npat-actions-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 8px;
      flex-wrap: wrap;
    }
    .npat-btn {
      font-family: ${HAND_FONT};
      font-size: 1.25rem;
      font-weight: bold;
      padding: 8px 18px;
      border-radius: 8px;
      border: 2px solid currentColor;
      background: transparent;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: transform 0.1s ease, background-color 0.15s ease;
    }
    .npat-btn:active {
      transform: scale(0.96);
    }
    .npat-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
      transform: none;
    }
    .npat-btn-stop {
      font-size: 1.45rem;
      padding: 10px 24px;
      border-color: #d32f2f;
      color: #d32f2f;
      background: rgba(211, 47, 47, 0.08);
    }
    .npat-btn-stop:not(:disabled):hover {
      background: #d32f2f;
      color: #ffffff;
    }
    .npat-btn-ready {
      border-color: #15803d;
      color: #15803d;
      background: rgba(21, 128, 61, 0.08);
    }
    .npat-btn-ready:hover {
      background: #15803d;
      color: #ffffff;
    }
    .npat-badge-tag {
      font-size: 0.85rem;
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid rgba(59, 59, 59, 0.3);
      color: rgba(59, 59, 59, 0.7);
      margin-left: 6px;
      vertical-align: middle;
    }
    .npat-challenge-btn {
      font-family: ${HAND_FONT};
      font-size: 0.95rem;
      padding: 2px 8px;
      border: 1px solid currentColor;
      border-radius: 4px;
      background: transparent;
      cursor: pointer;
      margin-left: 6px;
    }
    .npat-challenge-btn:hover {
      background: rgba(211, 47, 47, 0.12);
    }
    .npat-cell-invalid {
      text-decoration: line-through;
      opacity: 0.55;
    }
    .npat-pts-bubble {
      display: inline-block;
      font-size: 0.9rem;
      font-weight: bold;
      padding: 1px 6px;
      border-radius: 10px;
      background: rgba(21, 128, 61, 0.14);
      color: #15803d;
      margin-left: 6px;
    }
    .npat-pts-zero {
      background: rgba(211, 47, 47, 0.12);
      color: #d32f2f;
    }
    .npat-active-challenge-card {
      padding: 14px;
      border-radius: 8px;
      border: 2px dashed #ea580c;
      background: #fff7ed;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .npat-vote-btn-group {
      display: flex;
      gap: 12px;
      margin-top: 6px;
    }
    .npat-progress-bar-bg {
      width: 100%;
      height: 6px;
      background: rgba(59, 59, 59, 0.15);
      border-radius: 3px;
      overflow: hidden;
      margin-top: 4px;
    }
    .npat-progress-bar-fill {
      height: 100%;
      background: #1d4ed8;
      border-radius: 3px;
      transition: width 0.2s linear;
    }
    .npat-progress-bar-fill.danger {
      background: #d32f2f;
    }
  `;
  document.head.append(style);
}

export function createUI(ctx: UICtx<NPATAction, NPATSettings>): GameUI<NPATView> {
  ensureStyles();

  let view: NPATView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let destroyed = false;

  // Local draft inputs for the active player
  let localDraft: Record<string, string> = {};
  let draftTimeout: ReturnType<typeof setTimeout> | null = null;
  let lastDraftSent = '';
  let lastSoundPlayedAt = 0;

  // Timers seen
  let roundSeenAt = performance.now();
  let lastRoundSeq = -1;
  let stopSeenAt = performance.now();
  let lastStopSeq = -1;
  let reviewSeenAt = performance.now();
  let lastReviewSeq = -1;
  let challengeSeenAt = performance.now();
  let lastChallengeSeq = -1;

  let animRaf = 0;

  const container = h('div', { class: 'npat-container' });
  ctx.mount.replaceChildren(container);

  const sendDraft = () => {
    if (!canAct || viewer === null) return;
    const str = JSON.stringify(localDraft);
    if (str === lastDraftSent) return;
    lastDraftSent = str;
    ctx.act({ t: 'draft', answers: { ...localDraft } });
  };

  const scheduleDraft = () => {
    if (draftTimeout) clearTimeout(draftTimeout);
    draftTimeout = setTimeout(sendDraft, 180);
  };

  const render = () => {
    if (destroyed || !view) return;
    clear(container);

    const v = view;
    const mySeat = viewer ?? (ctx.localSeats.length > 0 ? ctx.localSeats[0]! : 0);

    // 1. Top Header Bar
    const letterStamp = h('div', { class: 'npat-letter-stamp', text: v.letter });
    const letterBox = h('div', { class: 'npat-letter-badge' }, h('span', { text: `Letter:` }), letterStamp);

    const statusPill = h('div', { class: 'npat-timer-pill' });
    if (v.phase === 'writing') {
      if (v.stopper !== null) {
        statusPill.classList.add('urgent');
        const elapsed = (performance.now() - stopSeenAt) / 1000;
        const total = (v.stopCountdownMs || 5000) / 1000;
        const remain = Math.max(0, Math.ceil(total - elapsed));
        const stopperName = ctx.players[v.stopper]?.name ?? `P${v.stopper}`;
        statusPill.textContent = `🛑 ${stopperName} called STOP! ${remain}s left`;
      } else if (v.roundTimerMs > 0) {
        const elapsed = (performance.now() - roundSeenAt) / 1000;
        const total = v.roundTimerMs / 1000;
        const remain = Math.max(0, Math.ceil(total - elapsed));
        statusPill.textContent = `⏳ Round time: ${remain}s`;
        if (remain <= 10) statusPill.classList.add('urgent');
      } else {
        statusPill.textContent = `✍️ Writing Phase`;
      }
    } else if (v.phase === 'review') {
      if (v.activeChallenge !== null) {
        statusPill.classList.add('urgent');
        const elapsed = (performance.now() - challengeSeenAt) / 1000;
        const total = (v.activeChallenge.challengeTimerMs || 8000) / 1000;
        const remain = Math.max(0, Math.ceil(total - elapsed));
        statusPill.textContent = `⚖️ Vote time: ${remain}s`;
      } else if (v.reviewTimerMs > 0) {
        const elapsed = (performance.now() - reviewSeenAt) / 1000;
        const total = v.reviewTimerMs / 1000;
        const remain = Math.max(0, Math.ceil(total - elapsed));
        statusPill.textContent = `⏱️ Next round in: ${remain}s`;
      } else {
        statusPill.textContent = `📋 Review Phase`;
      }
    } else {
      statusPill.textContent = `🏆 Match Over`;
    }

    const roundText = h('div', {
      text: `Round ${v.round + 1} of ${v.totalRounds}`,
      attrs: { style: 'font-weight: bold; font-size: 1.15rem;' },
    });

    const headerBar = h('div', { class: 'npat-header-bar' }, letterBox, roundText, statusPill);
    container.append(headerBar);

    // Timer Progress Bar
    if (v.phase === 'writing' && v.stopper !== null) {
      const elapsed = performance.now() - stopSeenAt;
      const pct = Math.max(0, Math.min(100, 100 - (elapsed / (v.stopCountdownMs || 5000)) * 100));
      const fill = h('div', { class: 'npat-progress-bar-fill danger', attrs: { style: `width: ${pct}%;` } });
      const bar = h('div', { class: 'npat-progress-bar-bg' }, fill);
      container.append(bar);
    } else if (v.phase === 'writing' && v.roundTimerMs > 0) {
      const elapsed = performance.now() - roundSeenAt;
      const pct = Math.max(0, Math.min(100, 100 - (elapsed / v.roundTimerMs) * 100));
      const fill = h('div', {
        class: `npat-progress-bar-fill${pct < 20 ? ' danger' : ''}`,
        attrs: { style: `width: ${pct}%;` },
      });
      const bar = h('div', { class: 'npat-progress-bar-bg' }, fill);
      container.append(bar);
    } else if (v.phase === 'review' && v.activeChallenge === null && v.reviewTimerMs > 0) {
      const elapsed = performance.now() - reviewSeenAt;
      const pct = Math.max(0, Math.min(100, 100 - (elapsed / v.reviewTimerMs) * 100));
      const fill = h('div', { class: 'npat-progress-bar-fill', attrs: { style: `width: ${pct}%;` } });
      const bar = h('div', { class: 'npat-progress-bar-bg' }, fill);
      container.append(bar);
    }

    // 2. Active Challenge Banner (if present in review)
    if (v.phase === 'review' && v.activeChallenge !== null) {
      const ch = v.activeChallenge;
      const targetName = ctx.players[ch.targetSeat]?.name ?? `Player ${ch.targetSeat}`;
      const challengerName = ctx.players[ch.challengerSeat]?.name ?? `Player ${ch.challengerSeat}`;
      const catLabel = CATEGORY_LABELS[ch.category] ?? ch.category;

      const card = h(
        'div',
        { class: 'npat-active-challenge-card' },
        h(
          'div',
          { attrs: { style: 'font-size: 1.25rem; font-weight: bold; color: #ea580c;' } },
          `⚡ Challenge by ${challengerName}!`,
        ),
        h(
          'div',
          { attrs: { style: 'font-size: 1.2rem;' } },
          `Is `,
          h('b', { text: `"${ch.word}"` }),
          ` a valid `,
          h('b', { text: catLabel }),
          ` starting with `,
          h('b', { text: v.letter }),
          ` for ${targetName}?`,
        ),
      );

      const hasVoted = ch.votedSeats.includes(mySeat);
      const isTarget = ch.targetSeat === mySeat;

      if (!isTarget && !hasVoted && canAct) {
        const voteValidBtn = h(
          'button',
          {
            class: 'npat-btn npat-btn-ready',
            text: '✓ Valid',
            attrs: { type: 'button' },
            on: {
              click: () => {
                ctx.sound('click');
                ctx.act({ t: 'vote', valid: true });
              },
            },
          },
        );
        const voteInvalidBtn = h(
          'button',
          {
            class: 'npat-btn npat-btn-stop',
            text: '✗ Invalid',
            attrs: { type: 'button' },
            on: {
              click: () => {
                ctx.sound('click');
                ctx.act({ t: 'vote', valid: false });
              },
            },
          },
        );
        card.append(h('div', { class: 'npat-vote-btn-group' }, voteValidBtn, voteInvalidBtn));
      } else {
        const note = isTarget
          ? `(Waiting for other players to vote on your answer...)`
          : `(You have cast your vote. Waiting for others...)`;
        card.append(h('div', { text: note, attrs: { style: 'font-size: 1.05rem; opacity: 0.7;' } }));
      }

      container.append(card);
    }

    // 3. Main Notebook Sheet
    const sheet = h('div', { class: 'npat-sheet' });
    const table = h('table', { class: 'npat-table' });

    // Table Header
    const ths: HTMLElement[] = [h('th', { text: 'Player' })];
    for (const cat of v.categories) {
      ths.push(h('th', { text: CATEGORY_LABELS[cat] ?? cat }));
    }
    ths.push(h('th', { text: 'Score' }));
    table.append(h('thead', null, h('tr', null, ...ths)));

    const tbody = h('tbody');

    if (v.phase === 'writing') {
      // Writing phase: show rows for all players.
      // Viewer player has editable inputs; others show status.
      for (let s = 0; s < v.n; s++) {
        const p = ctx.players[s];
        const isMe = s === mySeat;
        const color = penColor(s);

        const tds: HTMLElement[] = [];
        // Player name cell
        const pName = h(
          'td',
          { attrs: { style: `color: ${color}; font-weight: bold;` } },
          p?.name ?? `Player ${s}`,
          isMe ? ' (You)' : '',
        );
        tds.push(pName);

        if (isMe) {
          const isSubmitted = v.submitted[s];
          for (const cat of v.categories) {
            if (isSubmitted) {
              const val = localDraft[cat] ?? '';
              tds.push(h('td', { text: val || '—', attrs: { style: `color: ${color};` } }));
            } else {
              const input = h('input', {
                class: 'npat-input',
                attrs: {
                  type: 'text',
                  placeholder: `${v.letter}...`,
                  value: localDraft[cat] ?? '',
                  style: `color: ${color};`,
                  maxlength: '40',
                },
                on: {
                  input: (e) => {
                    const target = e.target as HTMLInputElement;
                    localDraft[cat] = target.value;
                    const now = performance.now();
                    if (now - lastSoundPlayedAt > 200) {
                      ctx.sound('pen');
                      lastSoundPlayedAt = now;
                    }
                    scheduleDraft();
                    updateButtonStates();
                  },
                },
              }) as HTMLInputElement;
              tds.push(h('td', null, input));
            }
          }
          // Score cell
          tds.push(h('td', { text: String(v.scores[s] ?? 0), attrs: { style: `color: ${color};` } }));
        } else {
          // Other players
          const isSubmitted = v.submitted[s];
          for (let i = 0; i < v.categories.length; i++) {
            tds.push(
              h('td', {
                text: isSubmitted ? '✓ Done' : 'Writing...',
                attrs: { style: `color: ${color}; font-style: italic; opacity: 0.7;` },
              }),
            );
          }
          tds.push(h('td', { text: String(v.scores[s] ?? 0), attrs: { style: `color: ${color};` } }));
        }

        tbody.append(h('tr', null, ...tds));
      }
    } else {
      // Review or Gameover phase: show all players' actual answers and decisions
      for (let s = 0; s < v.n; s++) {
        const p = ctx.players[s];
        const color = penColor(s);
        const tds: HTMLElement[] = [];

        // Player cell
        tds.push(
          h(
            'td',
            { attrs: { style: `color: ${color}; font-weight: bold;` } },
            p?.name ?? `Player ${s}`,
            s === mySeat ? ' (You)' : '',
          ),
        );

        // Categories
        for (const cat of v.categories) {
          const dec = v.decisions?.[s]?.[cat];
          const text = dec?.text ?? v.answers[s]?.[cat] ?? '';
          const cell = h('td', { attrs: { style: `color: ${color};` } });

          if (!text) {
            cell.textContent = '—';
            cell.style.opacity = '0.5';
          } else {
            const wordSpan = h('span', { text });
            if (dec && !dec.valid) {
              wordSpan.classList.add('npat-cell-invalid');
            }
            cell.append(wordSpan);

            // Points bubble
            if (dec) {
              if (dec.valid && dec.score > 0) {
                cell.append(h('span', { class: 'npat-pts-bubble', text: `+${dec.score}` }));
              } else if (!dec.valid) {
                cell.append(h('span', { class: 'npat-pts-bubble npat-pts-zero', text: `0` }));
              }

              // Flagged badge if not recognized in dictionary
              if (dec.flagged && dec.valid && !dec.challenged) {
                cell.append(h('span', { class: 'npat-badge-tag', text: 'new?' }));
              }

              // Challenge button
              const canChallenge =
                v.phase === 'review' &&
                v.activeChallenge === null &&
                canAct &&
                s !== mySeat &&
                dec.valid &&
                !dec.challenged &&
                text.trim().length > 0;

              if (canChallenge) {
                const chalBtn = h('button', {
                  class: 'npat-challenge-btn',
                  text: '❓ Challenge',
                  attrs: { type: 'button', title: 'Challenge this word' },
                  on: {
                    click: () => {
                      ctx.sound('click');
                      ctx.act({ t: 'challenge', targetSeat: s, category: cat });
                    },
                  },
                });
                cell.append(chalBtn);
              }
            }
          }
          tds.push(cell);
        }

        // Total score & round score
        const roundPts = v.roundScores?.[s] !== undefined ? ` (+${v.roundScores[s]})` : '';
        tds.push(
          h(
            'td',
            { attrs: { style: `color: ${color}; font-weight: bold;` } },
            `${v.scores[s] ?? 0}${roundPts}`,
          ),
        );

        tbody.append(h('tr', null, ...tds));
      }
    }

    table.append(tbody);
    sheet.append(table);

    // 4. Action buttons at the bottom of the sheet
    const actionsRow = h('div', { class: 'npat-actions-row' });

    let stopBtn: HTMLButtonElement | null = null;
    let submitBtn: HTMLButtonElement | null = null;

    const updateButtonStates = () => {
      if (stopBtn) {
        const allFilled = v.categories.every((c) => (localDraft[c] ?? '').trim().length > 0);
        stopBtn.disabled = !allFilled || v.stopper !== null || !canAct || v.submitted[mySeat];
      }
      if (submitBtn) {
        submitBtn.disabled = !canAct || v.submitted[mySeat];
      }
    };

    if (v.phase === 'writing') {
      const isSubmitted = v.submitted[mySeat];
      if (isSubmitted) {
        actionsRow.append(
          h(
            'div',
            { attrs: { style: 'font-size: 1.2rem; color: #15803d; font-weight: bold;' } },
            '✓ Answers submitted! Waiting for other players...',
          ),
        );
      } else {
        const allFilled = v.categories.every((c) => (localDraft[c] ?? '').trim().length > 0);

        stopBtn = h(
          'button',
          {
            class: 'npat-btn npat-btn-stop',
            text: '🛑 STOP!',
            attrs: { type: 'button' },
            on: {
              click: () => {
                if (draftTimeout) clearTimeout(draftTimeout);
                ctx.sound('claim');
                ctx.act({ t: 'stop', answers: { ...localDraft } });
              },
            },
          },
        ) as HTMLButtonElement;
        stopBtn.disabled = !allFilled || v.stopper !== null || !canAct;

        submitBtn = h(
          'button',
          {
            class: 'npat-btn',
            text: 'Submit Answers',
            attrs: { type: 'button' },
            on: {
              click: () => {
                if (draftTimeout) clearTimeout(draftTimeout);
                ctx.sound('pen');
                ctx.act({ t: 'submit', answers: { ...localDraft } });
              },
            },
          },
        ) as HTMLButtonElement;
        submitBtn.disabled = !canAct;

        actionsRow.append(
          h('div', { attrs: { style: 'font-size: 1.1rem; opacity: 0.75;' } }, 'Fill every category to shout STOP!'),
          h('div', { attrs: { style: 'display: flex; gap: 10px;' } }, submitBtn, stopBtn),
        );
      }
    } else if (v.phase === 'review' && v.activeChallenge === null) {
      const isReady = v.ready[mySeat];
      const readyBtn = h(
        'button',
        {
          class: 'npat-btn npat-btn-ready',
          text: isReady ? '✓ Ready (Waiting for others...)' : 'Ready for Next Round →',
          attrs: { type: 'button' },
          on: {
            click: () => {
              if (isReady || !canAct) return;
              ctx.sound('click');
              ctx.act({ t: 'ready' });
            },
          },
        },
      ) as HTMLButtonElement;
      readyBtn.disabled = isReady || !canAct;

      actionsRow.append(
        h('div', { attrs: { style: 'font-size: 1.1rem; opacity: 0.8;' } }, 'Challenge any questionable answers, or click Ready.'),
        readyBtn,
      );
    }

    sheet.append(actionsRow);
    container.append(sheet);
  };

  // Timer animation loop
  const animFrame = () => {
    if (destroyed) return;
    if (view && (view.phase === 'writing' || (view.phase === 'review' && view.activeChallenge === null))) {
      render();
    }
    animRaf = requestAnimationFrame(animFrame);
  };

  const update = (newView: NPATView, newViewer: Seat | null, newCanAct: boolean): void => {
    view = newView;
    viewer = newViewer;
    canAct = newCanAct;

    // Detect new round -> reset local draft
    if (newView.roundSeq !== lastRoundSeq) {
      lastRoundSeq = newView.roundSeq;
      roundSeenAt = performance.now();
      localDraft = {};
      const seat = viewer ?? (ctx.localSeats.length > 0 ? ctx.localSeats[0]! : 0);
      if (newView.answers[seat]) {
        localDraft = { ...(newView.answers[seat] ?? {}) };
      }
      lastDraftSent = JSON.stringify(localDraft);
    }

    if (newView.stopSeq !== lastStopSeq) {
      lastStopSeq = newView.stopSeq;
      stopSeenAt = performance.now();
      if (newView.stopper !== null) {
        ctx.sound('claim');
      }
    }

    if (newView.reviewSeq !== lastReviewSeq) {
      lastReviewSeq = newView.reviewSeq;
      reviewSeenAt = performance.now();
    }

    if (newView.activeChallenge?.challengeSeq !== lastChallengeSeq) {
      lastChallengeSeq = newView.activeChallenge?.challengeSeq ?? -1;
      challengeSeenAt = performance.now();
    }

    // Keep localDraft in sync if incoming view has our answers and we have none
    const mySeat = viewer ?? (ctx.localSeats.length > 0 ? ctx.localSeats[0]! : 0);
    if (newView.answers[mySeat]) {
      for (const [k, v] of Object.entries(newView.answers[mySeat]!)) {
        if (!localDraft[k] && v) {
          localDraft[k] = v;
        }
      }
    }

    render();

    // Start timer RAF if not already running
    if (!animRaf) {
      animRaf = requestAnimationFrame(animFrame);
    }
  };

  const destroy = (): void => {
    destroyed = true;
    if (draftTimeout) clearTimeout(draftTimeout);
    if (animRaf) cancelAnimationFrame(animRaf);
    clear(container);
    container.remove();
  };

  return { update, destroy };
}
