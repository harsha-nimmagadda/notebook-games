import { makeRng } from '../rng';
import type { BotLevel, Rng, Seat } from '../types';
import { getBotWord, isWordInDictionary, type CategoryId } from './dictionary';
import type { NPATAction, NPATState } from './engine';

export function getBotPlanForRound(
  categories: CategoryId[],
  letter: string,
  level: BotLevel,
  roundSeq: number,
  seat: Seat,
): { targetCategories: CategoryId[]; words: Record<CategoryId, string> } {
  const planRng = makeRng((roundSeq * 10007 + seat * 1009 + letter.charCodeAt(0) * 97) >>> 0);
  const total = categories.length;

  let count: number;
  if (level === 'easy') {
    // Easy fills 1–2 categories
    count = Math.min(total, 1 + planRng.int(2));
  } else if (level === 'normal') {
    // Normal fills most (e.g. 3 of 4 or 4 of 4; 5 or 6 of 7)
    count = Math.max(1, total - 1 + (planRng.next() < 0.35 ? 1 : 0));
  } else {
    // Hard fills ALL categories
    count = total;
  }

  // Shuffle categories to pick which ones to fill
  const shuffled = categories.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = planRng.int(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const targetCategories = shuffled.slice(0, count);

  const words = {} as Record<CategoryId, string>;
  for (const c of categories) {
    if (targetCategories.includes(c)) {
      const w = getBotWord(c, letter, level, planRng);
      words[c] = w ?? '';
    } else {
      words[c] = '';
    }
  }

  return { targetCategories, words };
}

export function botAction(
  s: NPATState,
  seat: Seat,
  level: BotLevel,
  _rng: Rng,
  _now: number,
): NPATAction | null {
  if (s.phase === 'writing') {
    if (s.submitted[seat]) return null;

    const { targetCategories, words } = getBotPlanForRound(
      s.categories,
      s.letter,
      level,
      s.roundSeq,
      seat,
    );

    const currentDraft = { ...(s.drafts[seat] ?? {}) };
    // How many target categories have been filled in the draft so far?
    const filledCount = targetCategories.filter((c) => (currentDraft[c] ?? '').length > 0).length;

    // If STOP was called by someone else, immediately submit whatever we have
    if (s.stopper !== null) {
      // Put in all planned words up to this point
      for (const c of targetCategories) {
        if (!currentDraft[c]) currentDraft[c] = words[c] ?? '';
      }
      return { t: 'submit', answers: currentDraft };
    }

    // Still drafting one by one
    if (filledCount < targetCategories.length) {
      const nextCategory = targetCategories[filledCount]!;
      currentDraft[nextCategory] = words[nextCategory] ?? '';

      // If this was the last category to fill:
      if (filledCount + 1 >= targetCategories.length) {
        // Can we call STOP?
        const allFilled = s.categories.every((c) => (currentDraft[c] ?? '').trim().length > 0);
        if (allFilled && (level === 'hard' || (level === 'normal' && s.stopper === null))) {
          return { t: 'stop', answers: currentDraft };
        }
        return { t: 'submit', answers: currentDraft };
      }

      return { t: 'draft', answers: currentDraft };
    }

    // All target categories already drafted
    const allFilled = s.categories.every((c) => (currentDraft[c] ?? '').trim().length > 0);
    if (allFilled && s.stopper === null && (level === 'hard' || level === 'normal')) {
      return { t: 'stop', answers: currentDraft };
    }
    return { t: 'submit', answers: currentDraft };
  }

  if (s.phase === 'review') {
    if (s.activeChallenge !== null) {
      const ch = s.activeChallenge;
      if (seat === ch.targetSeat) return null;
      if (ch.votes[seat] !== undefined) return null;

      // "bots vote 'valid' if the answer is in their dictionary"
      const targetWord = s.decisions[ch.targetSeat]?.[ch.category]?.text ?? '';
      const valid = isWordInDictionary(ch.category, targetWord);
      return { t: 'vote', valid };
    }

    if (!s.ready[seat]) {
      return { t: 'ready' };
    }
    return null;
  }

  return null;
}
