/** Review / game-over sheet: everyone's answers, with challenge, vote and ready buttons. */
import { h } from '../../ui/dom';
import type { Seat, UICtx } from '../types';
import { CATEGORY_LABELS } from './dictionary';
import type { NPATAction, NPATSettings, NPATView } from './engine';
import { penColor } from './inks';

export interface ReviewEnv {
  ctx: UICtx<NPATAction, NPATSettings>;
  v: NPATView;
  me: Seat;
  canAct: boolean;
}

export function renderReview({ ctx, v, me, canAct }: ReviewEnv): HTMLElement[] {
  const out: HTMLElement[] = [];
  const name = (s: Seat) => ctx.players[s]?.name ?? `Player ${s + 1}`;
  const button = (cls: string, text: string, onClick: () => void) =>
    h('button', { class: cls, text, attrs: { type: 'button' }, on: { click: () => (ctx.sound('click'), onClick()) } });

  const ch = v.activeChallenge;
  if (ch) {
    const card = h(
      'div',
      { class: 'npat-active-challenge-card' },
      h('strong', { text: `${name(ch.challengerSeat)} raised a hand!` }),
      h('div', { text: `Is "${ch.word}" a valid ${CATEGORY_LABELS[ch.category]} starting with ${v.letter} (${name(ch.targetSeat)})?` }),
    );
    if (ch.targetSeat !== me && !ch.votedSeats.includes(me) && canAct) {
      card.append(
        h(
          'div',
          { class: 'npat-vote-btn-group' },
          button('npat-btn npat-btn-ready', '✓ Valid', () => ctx.act({ t: 'vote', valid: true })),
          button('npat-btn npat-btn-stop', '✗ Invalid', () => ctx.act({ t: 'vote', valid: false })),
        ),
      );
    } else {
      card.append(h('div', { text: 'Waiting for votes...' }));
    }
    out.push(card);
  }

  const table = h('table', { class: 'npat-table', attrs: { style: `min-width: ${130 + 120 * v.categories.length}px;` } });
  table.append(
    h('thead', null, h('tr', null, h('th', { text: 'Player' }), ...v.categories.map((c) => h('th', { text: CATEGORY_LABELS[c] })), h('th', { text: 'Score' }))),
  );
  const tbody = h('tbody');
  for (let s = 0; s < v.n; s++) {
    const color = `color: ${penColor(s)};`;
    const tds = [h('td', { text: name(s) + (s === me ? ' (You)' : ''), attrs: { style: color } })];
    for (const cat of v.categories) {
      const dec = v.decisions?.[s]?.[cat];
      const text = dec?.text ?? '';
      const cell = h('td', { attrs: { style: color } }, h('span', { class: dec && !dec.valid ? 'npat-cell-invalid' : '', text: text || '—' }));
      if (dec && text) {
        cell.append(h('span', { class: 'npat-pts-bubble', text: dec.valid ? `+${dec.score}` : '0' }));
        if (v.phase === 'review' && !ch && canAct && s !== me && dec.valid && !dec.challenged) {
          cell.append(button('npat-challenge-btn', 'Challenge', () => ctx.act({ t: 'challenge', targetSeat: s, category: cat })));
        }
      }
      tds.push(cell);
    }
    tds.push(h('td', { text: `${v.scores[s] ?? 0} (+${v.roundScores?.[s] ?? 0})`, attrs: { style: color } }));
    tbody.append(h('tr', null, ...tds));
  }
  table.append(tbody);
  out.push(h('div', { class: 'npat-sheet' }, table));

  if (v.phase === 'review' && !ch) {
    const ready = !!v.ready[me];
    const btn = button('npat-btn npat-btn-ready', ready ? '✓ Ready (waiting)' : 'Ready for next round', () => ctx.act({ t: 'ready' }));
    btn.disabled = ready || !canAct;
    out.push(h('div', { class: 'npat-actions-row' }, btn));
  }
  return out;
}
