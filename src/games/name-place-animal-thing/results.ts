/** Results panel: a report card with each player's total, letter grade and number of unique answers. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { NPATView } from './engine';
import { penColor } from './inks';

/** Grade from the share of the maximum possible score (10 points per category per round). */
export function letterGrade(score: number, max: number): string {
  const pct = max > 0 ? score / max : 0;
  if (pct >= 0.85) return 'A+';
  if (pct >= 0.7) return 'A';
  if (pct >= 0.55) return 'B';
  if (pct >= 0.4) return 'C';
  if (pct >= 0.25) return 'D';
  return 'E';
}

export function renderResults({ view: v, players }: ResultsCtx<NPATView>): HTMLElement {
  const max = v.totalRounds * v.categories.length * 10;
  const rows = players
    .map((p) => ({ p, score: v.scores[p.seat] ?? 0 }))
    .sort((a, b) => b.score - a.score)
    .map(({ p, score }) => {
      const uniques = v.uniques?.[p.seat];
      const detail = `${score} of ${max} points` + (uniques === undefined ? '' : ` · ${uniques} unique`);
      const name = h('b', { text: p.name });
      name.style.color = penColor(p.seat);
      const grade = letterGrade(score, max);
      return h(
        'li',
        null,
        h('div', { class: 'npat-report-who' }, name, h('span', { text: detail })),
        h('div', { class: 'npat-grade', text: grade, attrs: { role: 'img', 'aria-label': `Grade ${grade}` } }),
      );
    });
  return h('div', { class: 'npat-report' }, h('ul', null, ...rows), h('p', { text: 'Grade: share of all possible points.' }));
}
