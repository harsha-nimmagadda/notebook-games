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

/** Seconds a bot "spends" writing each category (so bots feel human, but never outlast the round timer). */
const PACE_MS: Record<BotLevel, number> = { easy: 7000, normal: 5000, hard: 3500 };

export function botAction(
  s: NPATState,
  seat: Seat,
  level: BotLevel,
  _rng: Rng,
  now: number,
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
    // Categories still to write (a category with no known word is skipped, never retried).
    const pending = targetCategories.filter((c) => !(currentDraft[c] ?? '') && (words[c] ?? '') !== '');
    const filledCount = targetCategories.length - pending.length;

    // Someone else called STOP: react after a short human-like pause, then hand in whatever is planned.
    if (s.stopper !== null) {
      if (now - s.stopStart < 700 + seat * 250) return null;
      for (const c of targetCategories) {
        if (!currentDraft[c]) currentDraft[c] = words[c] ?? '';
      }
      return { t: 'submit', answers: currentDraft };
    }

    const roundMs = s.roundTimerMs > 0 ? s.roundTimerMs : Infinity;
    const perCat = Math.min(PACE_MS[level] * (0.85 + ((seat * 37) % 30) / 100), (roundMs * 0.7) / Math.max(1, targetCategories.length));
    const elapsed = now - s.roundStart;

    if (pending.length > 0) {
      // Not "written" yet: wait (null = asked again on the next tick).
      if (elapsed < perCat * (filledCount + 1)) return null;
      const nextCategory = pending[0]!;
      currentDraft[nextCategory] = words[nextCategory] ?? '';
      return { t: 'draft', answers: currentDraft };
    }

    // All planned categories are drafted: finish.
    const allFilled = s.categories.every((c) => (currentDraft[c] ?? '').trim().length > 0);
    if (allFilled && (level === 'hard' || level === 'normal')) {
      return { t: 'stop', answers: currentDraft };
    }
    if (elapsed < perCat * (targetCategories.length + 0.5)) return null;
    return { t: 'submit', answers: currentDraft };
  }

  if (s.phase === 'review') {
    if (s.activeChallenge !== null) {
      const ch = s.activeChallenge;
      if (seat === ch.targetSeat) return null;
      if (ch.votes[seat] !== undefined) return null;

      // Bots vote 'valid' if the answer is in their dictionary.
      const targetWord = s.decisions[ch.targetSeat]?.[ch.category]?.text ?? '';
      const valid = isWordInDictionary(ch.category, targetWord);
      return { t: 'vote', valid };
    }

    if (!s.ready[seat]) {
      // Give humans a moment to read the table before bots click ready.
      if (now - s.reviewStart < 2500 + seat * 400) return null;
      return { t: 'ready' };
    }
    return null;
  }

  return null;
}
