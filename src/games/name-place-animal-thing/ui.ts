import { clear, h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { createCoach } from './coach';
import { CATEGORY_LABELS, type CategoryId } from './dictionary';
import { MAX_ANSWER_LEN, type NPATAction, type NPATSettings, type NPATView } from './engine';
import { penColor } from './inks';
import { renderReview, type Review } from './review';
import { sounds } from './sounds';

const CLIP = `<svg viewBox="0 0 160 46" width="160" height="46" aria-hidden="true">
  <rect x="62" y="2" width="36" height="24" rx="12" fill="none" stroke="#6f7680" stroke-width="5"/>
  <path d="M22 18h116l12 24H10z" fill="#b9c0c9" stroke="#50565f" stroke-width="2"/>
  <path d="M24 22h112" stroke="#eef1f5" stroke-width="3"/>
  <circle cx="34" cy="33" r="3.5" fill="#50565f"/><circle cx="126" cy="33" r="3.5" fill="#50565f"/>
</svg>`;

const TYPING = 'npat-typing';
const ROLL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function createUI(ctx: UICtx<NPATAction, NPATSettings>): GameUI<NPATView> {
  let view: NPATView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let destroyed = false;
  let updates = 0;

  // Local draft inputs for the active player
  let localDraft: Record<string, string> = {};
  let draftsBySeat: Record<number, Record<string, string>> = {};
  let lastSeat = -1;
  let draftTimeout: ReturnType<typeof setTimeout> | null = null;
  let lastDraftSent = '';
  let lastSoundPlayedAt = 0;

  // When each countdown was first seen on this device
  let roundSeenAt = 0;
  let lastRoundSeq = -1;
  let stopSeenAt = 0;
  let lastStopSeq = -1;
  let reviewSeenAt = 0;
  let lastReviewSeq = -1;
  let challengeSeenAt = 0;
  let lastChallengeSeq = -1;
  let clock: ReturnType<typeof setInterval> | null = null;

  let lastTickAt = -1;
  let revealedRound = -1;
  let rollTimer: ReturnType<typeof setTimeout> | null = null;

  let pillEl: HTMLElement | null = null;
  let fillEl: HTMLElement | null = null;
  let stopBtn: HTMLButtonElement | null = null;
  let review: Review | null = null;
  let lastSheet = '';
  const written = new Map<string, string>();
  /** Layout key of the last render. While it is unchanged, updates patch the DOM in place instead of
   *  rebuilding it: removing a focused input closes the phone keyboard (and focus() cannot reopen it). */
  let lastLayoutKey: string | null = null;

  // Persistent skeleton: desk > clipboard > sheet. Only the sheet's contents are ever re-rendered.
  const container = h('div', { class: 'npat-container' });
  const clip = h('div', { class: 'npat-clip' });
  clip.innerHTML = CLIP;
  const desk = h('div', { class: 'npat-desk' }, h('div', { class: 'npat-board' }, clip, container));
  const coach = createCoach();
  ctx.mount.replaceChildren(desk, coach.el);

  const mySeat = (): Seat => viewer ?? ctx.localSeats[0] ?? 0;
  const playerName = (s: Seat) => ctx.players[s]?.name ?? `Player ${s + 1}`;
  const filled = (c: CategoryId) => (localDraft[c] ?? '').trim().length > 0;
  const inputs = () => Array.from(container.querySelectorAll<HTMLInputElement>('input.npat-input'));

  // ---- compact layout while the phone keyboard is open ----
  const root = document.documentElement;
  const vv = window.visualViewport;
  const fitViewport = () => {
    if (!vv || !root.classList.contains(TYPING)) return;
    root.style.setProperty('--npat-vvh', `${Math.round(vv.height)}px`);
    window.scrollTo(0, 0);
  };
  const setTyping = (on: boolean) => {
    if (root.classList.contains(TYPING) === on) return;
    root.classList.toggle(TYPING, on);
    if (on) fitViewport();
    else root.style.removeProperty('--npat-vvh');
  };
  let blurTimer: ReturnType<typeof setTimeout> | null = null;
  container.addEventListener('focusin', (e) => {
    if (e.target instanceof HTMLInputElement) setTyping(true);
  });
  container.addEventListener('focusout', () => {
    if (blurTimer) clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (!inputs().includes(document.activeElement as HTMLInputElement)) setTyping(false);
    }, 120);
  });
  // Tapping the paper or a button must not blur the answer being written (that would close the keyboard).
  container.addEventListener('mousedown', (e) => {
    if (inputs().includes(document.activeElement as HTMLInputElement) && !(e.target as Element).closest('input, label')) {
      e.preventDefault();
    }
  });
  vv?.addEventListener('resize', fitViewport);
  vv?.addEventListener('scroll', fitViewport);

  // ---- drafts ----
  const sendDraft = () => {
    if (!canAct || viewer === null) return;
    const str = JSON.stringify(localDraft);
    if (str === lastDraftSent) return;
    lastDraftSent = str;
    ctx.act({ t: 'draft', answers: { ...localDraft } });
  };
  const cancelDraft = () => {
    if (draftTimeout) clearTimeout(draftTimeout);
    draftTimeout = null;
  };
  const scheduleDraft = () => {
    cancelDraft();
    draftTimeout = setTimeout(sendDraft, 180);
  };

  // ---- countdowns ----
  const countdown = (): { text: (s: number) => string; urgent: (s: number) => boolean; totalMs: number; seenAt: number } => {
    const v = view!;
    const still = (t: string) => ({ text: () => t, urgent: () => false, totalMs: 0, seenAt: 0 });
    if (v.phase === 'writing') {
      if (v.stopper !== null) {
        const who = playerName(v.stopper);
        return { text: (r) => `${who} called STOP! ${r}s left`, urgent: () => true, totalMs: v.stopCountdownMs || 5000, seenAt: stopSeenAt };
      }
      if (v.roundTimerMs > 0) return { text: (r) => `Time ${r}s`, urgent: (r) => r <= 10, totalMs: v.roundTimerMs, seenAt: roundSeenAt };
      return still('No time limit');
    }
    if (v.phase === 'review') {
      if (v.activeChallenge) {
        return { text: (r) => `Vote: ${r}s`, urgent: () => true, totalMs: v.activeChallenge.challengeTimerMs || 8000, seenAt: challengeSeenAt };
      }
      if (v.reviewTimerMs > 0) return { text: (r) => `Next round in ${r}s`, urgent: () => false, totalMs: v.reviewTimerMs, seenAt: reviewSeenAt };
      return still('Grading');
    }
    return still('Class dismissed');
  };

  const updateTimers = () => {
    if (!view || !pillEl) return;
    const info = countdown();
    const elapsed = info.totalMs > 0 ? performance.now() - info.seenAt : 0;
    const remain = Math.max(0, Math.ceil((info.totalMs - elapsed) / 1000));
    const txt = info.text(remain);
    if (pillEl.textContent !== txt) pillEl.textContent = txt;
    pillEl.classList.toggle('urgent', info.urgent(remain));
    const stopping = view.phase === 'writing' && view.stopper !== null;
    pillEl.classList.toggle('stopped', stopping);
    if (stopping && remain > 0 && remain < 5 && remain !== lastTickAt) sounds.tick();
    lastTickAt = stopping ? remain : -1;
    if (fillEl) {
      fillEl.parentElement!.style.visibility = info.totalMs > 0 ? '' : 'hidden';
      if (info.totalMs > 0) {
        const left = Math.max(0, Math.min(1, 1 - elapsed / info.totalMs));
        fillEl.style.transform = `scaleX(${left.toFixed(3)})`;
        fillEl.classList.toggle('danger', info.urgent(remain) || left < 0.2);
      }
    }
  };

  /** The round letter rolls like a slot machine, then stamps down. Only the tile changes: typing is never blocked. */
  const reveal = () => {
    if (rollTimer) clearTimeout(rollTimer);
    sounds.roll();
    let step = 0;
    const spin = () => {
      const tile = container.querySelector<HTMLElement>('.npat-letter-stamp');
      if (!tile || !view) return;
      if (step < 9) {
        tile.textContent = ROLL_LETTERS[Math.floor(Math.random() * ROLL_LETTERS.length)]!;
        tile.classList.add('rolling');
        rollTimer = setTimeout(spin, 45 + step++ * 6);
        return;
      }
      tile.textContent = view.letter;
      tile.classList.remove('rolling');
      tile.classList.add('stamped');
      sounds.stamp();
    };
    spin();
  };

  /** Someone hit STOP: shake the sheet, ring the bell. A transform only, so the focused input stays put. */
  const slam = () => {
    sounds.bell();
    try {
      navigator.vibrate?.(20);
    } catch {
      /* not supported */
    }
    container.classList.remove('npat-slam');
    void container.offsetWidth;
    container.classList.add('npat-slam');
  };

  const header = (v: NPATView): HTMLElement[] => {
    pillEl = h('div', { class: 'npat-timer-pill' });
    fillEl = h('div', { class: 'npat-progress-bar-fill' });
    return [
      h(
        'div',
        { class: 'npat-header-bar' },
        h('div', { class: 'npat-letter-stamp', text: v.letter, attrs: { role: 'img', 'aria-label': `Letter ${v.letter}` } }),
        h('div', { class: 'npat-head-mid' }, h('div', { class: 'npat-round', text: `Round ${v.round + 1} of ${v.totalRounds}` }), pillEl),
        v.phase !== 'writing' && v.stopper !== null
          ? h('div', { class: 'npat-stopped-by', text: `STOP: ${playerName(v.stopper)}` })
          : null,
        coach.help,
      ),
      h('div', { class: 'npat-progress-bar-bg' }, fillEl),
    ];
  };

  // ---- writing sheet ----
  const updateStop = () => {
    if (!view || !stopBtn) return;
    const on = canAct && view.stopper === null && view.categories.every(filled);
    stopBtn.setAttribute('aria-disabled', on ? 'false' : 'true');
  };

  /** Enter / "next": move on inside the key handler itself so the keyboard stays open. */
  const nextRow = (from: HTMLInputElement) => {
    const all = inputs();
    const i = all.indexOf(from);
    const empty = [...all.slice(i + 1), ...all.slice(0, i)].find((el) => !el.value.trim());
    const next = empty ?? all[i + 1];
    if (next) next.focus();
    else from.blur();
  };

  const answerRow = (v: NPATView, cat: CategoryId, i: number): HTMLElement => {
    const input = h('input', {
      class: 'npat-input',
      attrs: {
        type: 'text',
        placeholder: `${v.letter}...`,
        maxlength: String(MAX_ANSWER_LEN),
        autocomplete: 'off',
        autocapitalize: 'words',
        spellcheck: 'false',
        enterkeyhint: i + 1 < v.categories.length ? 'next' : 'done',
        'data-cat': cat,
      },
    });
    input.value = localDraft[cat] ?? '';
    input.style.color = penColor(mySeat());
    input.addEventListener('input', () => {
      localDraft[cat] = input.value;
      const now = performance.now();
      if (now - lastSoundPlayedAt > 200) {
        ctx.sound('pen');
        lastSoundPlayedAt = now;
      }
      scheduleDraft();
      updateStop();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      nextRow(input);
    });
    return h('label', { class: 'npat-row' }, h('span', { class: 'npat-row-label', text: CATEGORY_LABELS[cat] }), input);
  };

  const writing = (v: NPATView): HTMLElement[] => {
    const me = mySeat();
    const others = h('div', { class: 'npat-others' });
    for (let s = 0; s < v.n; s++) {
      if (s === me) continue;
      const chip = h(
        'span',
        { class: 'npat-who' },
        h('b', { text: playerName(s) }),
        ' ',
        h('span', { attrs: { 'data-status-seat': String(s) } }),
      );
      chip.style.color = penColor(s);
      others.append(chip);
    }

    if (v.submitted[me]) {
      const list = v.categories.map((cat) => {
        const val = h('span', { class: 'npat-row-final', text: localDraft[cat] || '—' });
        val.style.color = penColor(me);
        return h('div', { class: 'npat-row' }, h('span', { class: 'npat-row-label', text: CATEGORY_LABELS[cat] }), val);
      });
      return [others, h('div', { class: 'npat-form' }, ...list), h('div', { class: 'npat-handed', text: '✓ Handed in. Waiting for the others...' })];
    }

    const submit = h('button', {
      class: 'npat-btn npat-btn-submit',
      text: 'Hand in',
      attrs: { type: 'button' },
      on: {
        click: () => {
          if (!canAct) return;
          cancelDraft();
          ctx.sound('pen');
          ctx.act({ t: 'submit', answers: { ...localDraft } });
        },
      },
    });
    stopBtn = h('button', {
      class: 'npat-stop',
      text: 'STOP!',
      attrs: { type: 'button' },
      on: {
        click: () => {
          if (stopBtn?.getAttribute('aria-disabled') === 'true') {
            // A nudge: take the player to the first empty row.
            if (view?.stopper === null) inputs().find((el) => !el.value.trim())?.focus();
            return;
          }
          cancelDraft();
          ctx.act({ t: 'stop', answers: { ...localDraft } });
        },
      },
    });
    return [
      others,
      h('div', { class: 'npat-form' }, ...v.categories.map((c, i) => answerRow(v, c, i))),
      h('div', { class: 'npat-footer' }, h('div', { class: 'npat-hint', text: 'Fill every row to unlock STOP' }), submit, stopBtn),
    ];
  };

  /** Writing phase, same layout: refresh other players' status and buttons without touching the inputs. */
  const patchWriting = (v: NPATView) => {
    for (const el of container.querySelectorAll<HTMLElement>('[data-status-seat]')) {
      const txt = v.submitted[Number(el.dataset.statusSeat)] ? '✓ done' : 'writing';
      if (el.textContent !== txt) el.textContent = txt;
    }
    updateStop();
    updateTimers();
  };

  /** Everything that changes the structure of the sheet; anything else is patched into the existing DOM. */
  const layoutKey = (v: NPATView, me: Seat): string => {
    if (v.phase === 'writing') return ['w', v.roundSeq, me, v.submitted[me] ? 1 : 0, v.categories.join()].join('|');
    const ch = v.activeChallenge;
    const iCanVote = ch !== null && ch.targetSeat !== me && !ch.votedSeats.includes(me) && canAct;
    return [v.phase, v.roundSeq, me, ch?.challengeSeq ?? '', iCanVote, JSON.stringify(v.decisions)].join('|');
  };

  const render = () => {
    if (destroyed || !view) return;
    const v = view;
    const me = mySeat();
    const key = layoutKey(v, me);
    if (key === lastLayoutKey) {
      if (v.phase === 'writing') patchWriting(v);
      else {
        review?.patch(v, canAct);
        updateTimers();
      }
      return;
    }
    const freshRound = v.phase === 'writing' && v.roundSeq !== revealedRound;
    const sheet = `${v.phase}|${v.roundSeq}`;
    lastLayoutKey = key;
    stopBtn = null;
    review = null;
    let body: HTMLElement[];
    if (v.phase === 'writing') body = writing(v);
    else {
      review = renderReview({ ctx, v, me, canAct, written, reducedMotion: reducedMotion() });
      body = review.nodes;
      sounds.grade(review.ticks, review.stars);
    }
    clear(container);
    container.append(...header(v), ...body);
    if (sheet !== lastSheet) desk.scrollTop = 0;
    lastSheet = sheet;
    if (!inputs().includes(document.activeElement as HTMLInputElement)) setTyping(false);
    if (v.phase === 'writing') patchWriting(v);
    else updateTimers();
    if (freshRound) {
      revealedRound = v.roundSeq;
      if (!reducedMotion()) reveal();
    }
  };

  const update = (newView: NPATView, newViewer: Seat | null, newCanAct: boolean): void => {
    const mine = ++updates;
    // Flush an unsent draft for the previous viewer before the seat or view changes under it.
    if (draftTimeout) {
      cancelDraft();
      sendDraft();
      // act() may re-enter update() with a newer view; this one is then stale.
      if (mine !== updates) return;
    }
    view = newView;
    viewer = newViewer;
    canAct = newCanAct;

    // New round -> forget all local drafts
    if (newView.roundSeq !== lastRoundSeq) {
      lastRoundSeq = newView.roundSeq;
      roundSeenAt = performance.now();
      draftsBySeat = {};
      lastSeat = -1;
    }

    // Per-seat local draft (pass & play shares one UI between several seats)
    const seat = mySeat();
    if (seat !== lastSeat || !draftsBySeat[seat]) {
      lastSeat = seat;
      draftsBySeat[seat] ??= { ...(newView.answers[seat] ?? {}) };
      localDraft = draftsBySeat[seat]!;
      lastDraftSent = JSON.stringify(localDraft);
    }

    const votedBefore = view?.activeChallenge?.votedSeats.length ?? 0;
    const challengeBefore = view?.activeChallenge?.challengeSeq;
    let stopped = false;
    if (newView.stopSeq !== lastStopSeq) {
      lastStopSeq = newView.stopSeq;
      stopSeenAt = performance.now();
      stopped = newView.stopper !== null;
    }
    if (newView.reviewSeq !== lastReviewSeq) {
      lastReviewSeq = newView.reviewSeq;
      reviewSeenAt = performance.now();
    }
    if (newView.activeChallenge?.challengeSeq !== lastChallengeSeq) {
      lastChallengeSeq = newView.activeChallenge?.challengeSeq ?? -1;
      challengeSeenAt = performance.now();
    }

    render();
    if (stopped) slam();
    const ch = newView.activeChallenge;
    if (ch && (ch.challengeSeq !== challengeBefore || ch.votedSeats.length > votedBefore)) sounds.vote();
    clock ??= setInterval(updateTimers, 200);
  };

  const destroy = (): void => {
    destroyed = true;
    lastLayoutKey = null;
    cancelDraft();
    if (blurTimer) clearTimeout(blurTimer);
    if (clock) clearInterval(clock);
    if (rollTimer) clearTimeout(rollTimer);
    vv?.removeEventListener('resize', fitViewport);
    vv?.removeEventListener('scroll', fitViewport);
    setTyping(false);
    desk.remove();
    coach.el.remove();
  };

  return { update, destroy };
}
