/**
 * Review / game-over sheet, graded like a teacher's red pen: one card per category, every player's answer on it.
 * The DOM is built once per grading state; `patch` updates the rest so buttons never move under a finger.
 */
import { h } from '../../ui/dom';
import type { Seat, UICtx } from '../types';
import { CATEGORY_LABELS, checkFirstLetter } from './dictionary';
import type { AnswerDecision, NPATAction, NPATSettings, NPATView } from './engine';
import { penColor } from './inks';

export interface ReviewEnv {
  ctx: UICtx<NPATAction, NPATSettings>;
  v: NPATView;
  me: Seat;
  canAct: boolean;
  /** Marks already written on the sheet; only new or changed ones are animated. */
  written: Map<string, string>;
  reducedMotion: boolean;
}

export interface Review {
  nodes: HTMLElement[];
  patch(v: NPATView, canAct: boolean): void;
  /** Delays (ms) of the marks being written now, and of the gold stars among them. */
  ticks: number[];
  stars: number[];
}

const svg = (body: string, box = '0 0 24 24') => `<svg viewBox="${box}" aria-hidden="true">${body}</svg>`;
const line = 'fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"';
const TICK = svg(`<path d="M3 13l6 7L21 3" ${line}/>`);
const CROSS = svg(`<path d="M5 5l14 15M19 4L5 20" ${line}/>`);
const STAR = svg('<path d="M12 1.500l3.200 6.700 7.300 1-5.300 5.100 1.300 7.300L12 18.100l-6.500 3.500 1.300-7.300L1.500 9.200l7.300-1z" fill="#f7c948" stroke="#8a6400" stroke-width="1.400" stroke-linejoin="round"/>');
const HAND = svg('<path d="M7 13V6a1.500 1.500 0 013 0v5V3.500a1.500 1.500 0 013 0V11V4.500a1.500 1.500 0 013 0V12V7.500a1.500 1.500 0 013 0V15c0 5-3 7.500-6.500 7.500S7.500 21 3 14c-.800-1.800 1.500-3 4-1z" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linejoin="round"/>');
const thumb = (down: boolean) =>
  svg(`<path ${down ? 'transform="rotate(180 12 12)"' : ''} d="M2 11h4v10H2zM8 11l4-9c2 0 3 1.500 2.500 4L14 9h6c1.500 0 2.200 1.200 2 2.500l-1.700 8c-.300 1-1 1.500-2 1.500H8z" fill="currentColor"/>`);

const icon = (markup: string, cls: string): HTMLElement => {
  const el = h('span', { class: cls });
  el.innerHTML = markup;
  return el;
};

export function renderReview({ ctx, v, me, canAct, written, reducedMotion }: ReviewEnv): Review {
  const nodes: HTMLElement[] = [];
  const ticks: number[] = [];
  const stars: number[] = [];
  const name = (s: Seat) => ctx.players[s]?.name ?? `Player ${s + 1}`;
  const button = (cls: string, markup: string, text: string, onClick: () => void) => {
    const b = h('button', { class: cls, attrs: { type: 'button' }, on: { click: () => (ctx.sound('click'), onClick()) } });
    b.append(icon(markup, 'npat-ico'), h('span', { text }));
    return b;
  };

  const ch = v.activeChallenge;
  let votes: HTMLElement | null = null;
  if (ch) {
    const card = h(
      'div',
      { class: 'npat-active-challenge-card' },
      h('strong', { text: `${name(ch.challengerSeat)} raised a hand!` }),
      h('div', { text: `Is "${ch.word}" a valid ${CATEGORY_LABELS[ch.category]} starting with ${v.letter}? (${name(ch.targetSeat)})` }),
    );
    if (ch.targetSeat !== me && !ch.votedSeats.includes(me) && canAct) {
      card.append(
        h(
          'div',
          { class: 'npat-vote-btn-group' },
          button('npat-btn npat-btn-ready', thumb(false), 'Counts', () => ctx.act({ t: 'vote', valid: true })),
          button('npat-btn npat-btn-no', thumb(true), "Doesn't count", () => ctx.act({ t: 'vote', valid: false })),
        ),
      );
    }
    votes = h('div', { class: 'npat-votes' });
    card.append(votes);
    nodes.push(card);
  }

  // This round's points per player
  nodes.push(
    h(
      'div',
      { class: 'npat-others' },
      ...ctx.players.slice(0, v.n).map((_, s) => {
        const chip = h('span', { class: 'npat-who' }, h('b', { text: name(s) }), ` +${v.roundScores?.[s] ?? 0}`, h('span', { attrs: { 'data-ready-seat': String(s) } }));
        chip.style.color = penColor(s);
        return chip;
      }),
    ),
  );

  const hands: HTMLButtonElement[] = [];
  let order = 0;

  const mark = (s: Seat, cat: string, dec: AnswerDecision): HTMLElement => {
    const unique = dec.valid && dec.score === 10;
    const el = h(
      'div',
      { class: `npat-mark ${dec.valid ? 'ok' : 'no'}` },
      icon(dec.valid ? TICK : CROSS, 'npat-ico'),
      h('b', { text: dec.valid ? `+${dec.score}` : '0' }),
      unique ? icon(STAR, 'npat-star') : null,
    );
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `${dec.valid ? 'Correct' : 'Wrong'}, ${dec.score} points${unique ? ', gold star' : ''}`);
    const id = `${v.roundSeq}:${s}:${cat}`;
    const sig = `${dec.valid}:${dec.score}`;
    if (written.get(id) !== sig) {
      written.set(id, sig);
      if (!reducedMotion) {
        const delay = Math.min(1800, order++ * 90);
        el.classList.add('fresh');
        el.style.setProperty('--delay', `${delay}ms`);
        ticks.push(delay);
        if (unique) stars.push(delay + 120);
      }
    }
    return el;
  };

  const cards = v.categories.map((cat) => {
    const card = h('section', { class: 'npat-card' }, h('h3', { text: CATEGORY_LABELS[cat] }));
    for (let s = 0; s < v.n; s++) {
      const dec = v.decisions?.[s]?.[cat];
      if (!dec) continue;
      const word = h('span', { class: `npat-word${dec.valid || !dec.text ? '' : ' npat-cell-invalid'}`, text: dec.text || '—' });
      word.style.color = penColor(s);
      let why: string;
      if (!dec.text) why = 'no answer';
      else if (dec.valid) why = (dec.score === 10 ? 'unique' : 'shared') + (dec.challenged ? ', upheld' : dec.flagged ? ', new word?' : '');
      else why = dec.challenged ? 'voted out' : checkFirstLetter(dec.text, v.letter) ? 'not allowed' : `does not start with ${v.letter}`;

      const meta = h('div', { class: 'npat-meta' }, h('span', { text: why }));
      if (v.phase === 'review' && s !== me && dec.text && dec.valid && !dec.challenged) {
        const b = button('npat-challenge-btn', HAND, 'Raise hand', () => ctx.act({ t: 'challenge', targetSeat: s, category: cat }));
        b.setAttribute('aria-label', `Raise hand: challenge ${dec.text} by ${name(s)}`);
        hands.push(b);
        meta.append(b);
      }
      card.append(
        h(
          'div',
          { class: 'npat-answer' },
          h('div', { class: 'npat-answer-text' }, h('small', { text: name(s) + (s === me ? ' (you)' : '') }), word),
          mark(s, cat, dec),
          meta,
        ),
      );
    }
    return card;
  });
  nodes.push(h('div', { class: 'npat-cards' }, ...cards));

  let readyBtn: HTMLButtonElement | null = null;
  if (v.phase === 'review') {
    readyBtn = h('button', { class: 'npat-btn npat-btn-ready', attrs: { type: 'button' }, on: { click: () => (ctx.sound('click'), ctx.act({ t: 'ready' })) } });
    nodes.push(h('div', { class: 'npat-footer' }, h('div', { class: 'npat-hint', text: 'Doubt an answer? Raise your hand.' }), readyBtn));
  }

  const patch = (nv: NPATView, can: boolean) => {
    const busy = nv.activeChallenge !== null;
    for (const b of hands) b.disabled = !can || busy;
    if (readyBtn) {
      const ready = !!nv.ready[me];
      const txt = ready ? '✓ Ready, waiting' : 'Ready for next round';
      if (readyBtn.textContent !== txt) readyBtn.textContent = txt;
      readyBtn.disabled = ready || busy || !can;
    }
    for (const n of nodes) {
      for (const el of n.querySelectorAll<HTMLElement>('[data-ready-seat]')) {
        el.textContent = nv.phase === 'review' && nv.ready[Number(el.dataset.readySeat)] ? ' · ready' : '';
      }
    }
    if (votes && nv.activeChallenge) {
      votes.textContent = `${nv.activeChallenge.votedSeats.length} of ${nv.activeChallenge.totalVoters} votes in`;
    }
  };
  patch(v, canAct);

  return { nodes, patch, ticks, stars };
}
