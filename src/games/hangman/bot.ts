import type { BotLevel, Rng, Seat } from '../types';
import { buildPattern, type HangmanAction, type HangmanState } from './engine';
import { WORDS, type WordEntry } from './words';

const ALL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const ENGLISH_FREQ = [
  'E', 'T', 'A', 'O', 'I', 'N', 'S', 'H', 'R', 'D',
  'L', 'C', 'U', 'M', 'W', 'F', 'G', 'Y', 'P', 'B',
  'V', 'K', 'J', 'X', 'Q', 'Z',
];

/** Check if candidate matches the revealed pattern and wrong letters. */
export function matchesPattern(
  candidate: string,
  pattern: string,
  wrongLetters: readonly string[],
  revealedLetters: ReadonlySet<string>,
): boolean {
  if (candidate.length !== pattern.length) return false;

  const wrongSet = new Set(wrongLetters);
  // Candidate cannot contain any wrong letters
  for (let i = 0; i < candidate.length; i++) {
    if (wrongSet.has(candidate[i]!)) return false;
  }

  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i]!;
    const c = candidate[i]!;

    if (p === ' ') {
      if (c !== ' ') return false;
    } else if (p !== '_') {
      if (c !== p) return false;
    } else {
      // p === '_'
      if (c === ' ') return false;
      // If c is an already revealed letter elsewhere, it should have been revealed at this position too
      if (revealedLetters.has(c)) return false;
    }
  }

  return true;
}

export function filterCandidates(
  words: readonly WordEntry[],
  pattern: string,
  wrongLetters: readonly string[],
  category?: string,
): WordEntry[] {
  const revealedLetters = new Set<string>();
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch !== '_' && ch !== ' ') {
      revealedLetters.add(ch);
    }
  }

  // If category matches known category, try filtering by category first
  const pool = category ? words.filter((w) => w.category.toLowerCase() === category.toLowerCase()) : words;
  const filtered = pool.filter((w) => matchesPattern(w.word, pattern, wrongLetters, revealedLetters));

  if (filtered.length > 0) return filtered;
  if (pool !== words) {
    // Fall back to all words if category filter had no matches
    return words.filter((w) => matchesPattern(w.word, pattern, wrongLetters, revealedLetters));
  }
  return [];
}

export function botMove(
  s: HangmanState,
  seat: Seat,
  level: BotLevel,
  rng: Rng,
  _now: number,
): HangmanAction | null {
  if (s.phase === 'setting') {
    if (seat !== s.setter) return null;
    const entry = WORDS[rng.int(WORDS.length)]!;
    return { type: 'setWord', word: entry.word, category: entry.category };
  }

  if (s.phase === 'reveal') {
    return { type: 'nextRound' };
  }

  if (s.phase !== 'guessing' || seat !== s.currentGuesser) {
    return null;
  }

  const guessedSet = new Set(s.guessedLetters);
  const remaining = ALL_LETTERS.filter((l) => !guessedSet.has(l));
  if (remaining.length === 0) return null;

  if (level === 'easy') {
    const letter = remaining[rng.int(remaining.length)]!;
    return { type: 'guessLetter', letter };
  }

  if (level === 'normal') {
    // Pick the most frequent remaining letter in the English language
    const ranked = ENGLISH_FREQ.filter((l) => !guessedSet.has(l));
    if (ranked.length > 0) {
      // 90% pick top, 10% pick from top 3 for realistic human-like variation
      const pickLimit = Math.min(ranked.length, rng.next() < 0.9 ? 1 : 3);
      const letter = ranked[rng.int(pickLimit)]!;
      return { type: 'guessLetter', letter };
    }
    const letter = remaining[rng.int(remaining.length)]!;
    return { type: 'guessLetter', letter };
  }

  // Level: 'hard'
  const pattern = buildPattern(s.secretWord, s.guessedLetters);
  const candidates = filterCandidates(WORDS, pattern, s.wrongLetters, s.category);

  // If exactly one word remains, solve immediately!
  if (candidates.length === 1) {
    return { type: 'solve', solution: candidates[0]!.word };
  }

  if (candidates.length > 1) {
    // Count how many candidates contain each remaining letter
    const counts = new Map<string, number>();
    for (const letter of remaining) {
      let count = 0;
      for (const cand of candidates) {
        if (cand.word.includes(letter)) {
          count++;
        }
      }
      counts.set(letter, count);
    }

    let bestCount = -1;
    let bestLetters: string[] = [];
    for (const letter of remaining) {
      const c = counts.get(letter) ?? 0;
      if (c > bestCount) {
        bestCount = c;
        bestLetters = [letter];
      } else if (c === bestCount) {
        bestLetters.push(letter);
      }
    }

    if (bestCount > 0 && bestLetters.length > 0) {
      const letter = bestLetters[rng.int(bestLetters.length)]!;
      return { type: 'guessLetter', letter };
    }
  }

  // Fallback if no matching candidates in dictionary (e.g. custom word by human setter)
  const ranked = ENGLISH_FREQ.filter((l) => !guessedSet.has(l));
  const letter = ranked.length > 0 ? ranked[0]! : remaining[0]!;
  return { type: 'guessLetter', letter };
}
