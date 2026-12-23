import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { clampInt, isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';
import { validateSecret } from './words';

export interface HangmanSettings {
  /** How many rotations through all seats as setter (1 or 2). */
  rotations: number;
  /** Max wrong strokes before figure completes (6, 8, or 10). */
  maxStrokes: number;
}

export const ROTATIONS = [1, 2] as const;
export const MAX_STROKES = [6, 8, 10] as const;

export const DEFAULT_SETTINGS: HangmanSettings = {
  rotations: 1,
  maxStrokes: 8,
};

export function parseSettings(x: unknown): HangmanSettings {
  const o = isObj(x) ? x : {};
  const rot = clampInt(o.rotations, 1, 2, DEFAULT_SETTINGS.rotations);
  const strokes = clampInt(o.maxStrokes, 6, 10, DEFAULT_SETTINGS.maxStrokes);
  return {
    rotations: rot === 2 ? 2 : 1,
    maxStrokes: (MAX_STROKES as readonly number[]).includes(strokes) ? strokes : 8,
  };
}

export type HangmanPhase = 'setting' | 'guessing' | 'reveal' | 'over';

export interface StrokeRecord {
  seat: Seat;
  count: number;
}

export interface LetterGuessRecord {
  letter: string;
  seat: Seat;
}

export interface HangmanState {
  n: number;
  names: string[];
  settings: HangmanSettings;
  round: number;
  totalRounds: number;
  setter: Seat;
  phase: HangmanPhase;
  scores: number[];
  secretWord: string;
  category: string;
  currentGuesser: Seat;
  guessedLetters: string[];
  letterGuesses: LetterGuessRecord[];
  wrongLetters: string[];
  strokes: number;
  strokeHistory: StrokeRecord[];
  revealReason: 'solved' | 'hanged' | null;
  solver: Seat | null;
  roundEndAt: number;
  moves: number;
  rng: number;
  /** Cumulative number of right letters found per seat across all rounds. */
  lettersFound: number[];
  /** Cumulative number of words solved per seat across all rounds. */
  wordsSolved: number[];
}

export interface HangmanView {
  n: number;
  names: string[];
  round: number;
  totalRounds: number;
  setter: Seat;
  phase: HangmanPhase;
  scores: number[];
  category: string;
  pattern: string;
  word: string | null;
  currentGuesser: Seat;
  guessedLetters: string[];
  letterGuesses: LetterGuessRecord[];
  wrongLetters: string[];
  strokes: number;
  maxStrokes: number;
  strokeHistory: StrokeRecord[];
  revealReason: 'solved' | 'hanged' | null;
  solver: Seat | null;
  moves: number;
  lettersFound?: number[];
  wordsSolved?: number[];
}

export type HangmanAction =
  | { type: 'setWord'; word: string; category?: string }
  | { type: 'guessLetter'; letter: string }
  | { type: 'solve'; solution: string }
  | { type: 'nextRound' };

export const REVEAL_AUTO_ADVANCE_MS = 3500;
export const SOLVE_BONUS = 3;

export function getNextGuesser(current: Seat, setter: Seat, n: number): Seat {
  let next = (current + 1) % n;
  if (next === setter) {
    next = (next + 1) % n;
  }
  return next;
}

export function buildPattern(secretWord: string, guessedLetters: readonly string[]): string {
  const set = new Set(guessedLetters);
  let res = '';
  for (let i = 0; i < secretWord.length; i++) {
    const ch = secretWord[i]!;
    if (ch === ' ') {
      res += ' ';
    } else if (set.has(ch)) {
      res += ch;
    } else {
      res += '_';
    }
  }
  return res;
}

export function isWordFullyRevealed(secretWord: string, guessedLetters: readonly string[]): boolean {
  if (!secretWord) return false;
  const set = new Set(guessedLetters);
  for (let i = 0; i < secretWord.length; i++) {
    const ch = secretWord[i]!;
    if (ch !== ' ' && !set.has(ch)) {
      return false;
    }
  }
  return true;
}

export function countOccurrences(word: string, letter: string): number {
  let count = 0;
  for (let i = 0; i < word.length; i++) {
    if (word[i] === letter) count++;
  }
  return count;
}

export function init(players: PlayerInfo[], settings: HangmanSettings, seed: number, _now: number): HangmanState {
  const n = players.length;
  const totalRounds = n * settings.rotations;
  const setter = 0;
  const currentGuesser = getNextGuesser(setter, setter, n);
  return {
    n,
    names: players.map((p) => String(p.name).slice(0, 40)),
    settings,
    round: 0,
    totalRounds,
    setter,
    phase: 'setting',
    scores: new Array<number>(n).fill(0),
    secretWord: '',
    category: '',
    currentGuesser,
    guessedLetters: [],
    letterGuesses: [],
    wrongLetters: [],
    strokes: 0,
    strokeHistory: [],
    revealReason: null,
    solver: null,
    roundEndAt: 0,
    moves: 0,
    rng: seed,
    lettersFound: new Array<number>(n).fill(0),
    wordsSolved: new Array<number>(n).fill(0),
  };
}

export function advanceRound(s: HangmanState, _now: number): HangmanState {
  if (s.round + 1 < s.totalRounds) {
    const nextRound = s.round + 1;
    const nextSetter = (s.setter + 1) % s.n;
    const nextGuesser = getNextGuesser(nextSetter, nextSetter, s.n);
    return {
      ...s,
      round: nextRound,
      setter: nextSetter,
      phase: 'setting',
      secretWord: '',
      category: '',
      currentGuesser: nextGuesser,
      guessedLetters: [],
      letterGuesses: [],
      wrongLetters: [],
      strokes: 0,
      strokeHistory: [],
      revealReason: null,
      solver: null,
      roundEndAt: 0,
      moves: s.moves + 1,
    };
  }
  return {
    ...s,
    phase: 'over',
    moves: s.moves + 1,
  };
}

export function parseAction(x: unknown): HangmanAction | null {
  if (!isObj(x) || typeof x.type !== 'string') return null;
  switch (x.type) {
    case 'setWord': {
      if (typeof x.word !== 'string') return null;
      const v = validateSecret(x.word, x.category);
      if (!v.valid) return null;
      return { type: 'setWord', word: v.word!, category: v.category };
    }
    case 'guessLetter': {
      if (typeof x.letter !== 'string' || x.letter.length !== 1) return null;
      if (!/^[A-Za-z]$/.test(x.letter)) return null;
      const ch = x.letter.toUpperCase();
      return { type: 'guessLetter', letter: ch };
    }
    case 'solve': {
      if (typeof x.solution !== 'string') return null;
      const trimmed = x.solution.trim().toUpperCase().replace(/\s+/g, ' ');
      if (!trimmed || trimmed.length > 50) return null;
      return { type: 'solve', solution: trimmed };
    }
    case 'nextRound':
      return { type: 'nextRound' };
    default:
      return null;
  }
}

export function apply(s: HangmanState, seat: Seat, a: HangmanAction, now: number): HangmanState | null {
  if (s.phase === 'setting') {
    if (seat !== s.setter || a.type !== 'setWord') return null;
    const v = validateSecret(a.word, a.category);
    if (!v.valid || !v.word) return null;
    const firstGuesser = getNextGuesser(s.setter, s.setter, s.n);
    return {
      ...s,
      secretWord: v.word,
      category: v.category ?? '',
      phase: 'guessing',
      currentGuesser: firstGuesser,
      guessedLetters: [],
      letterGuesses: [],
      wrongLetters: [],
      strokes: 0,
      strokeHistory: [],
      revealReason: null,
      solver: null,
      moves: s.moves + 1,
    };
  }

  if (s.phase === 'guessing') {
    if (seat !== s.currentGuesser) return null;

    if (a.type === 'guessLetter') {
      if (typeof a.letter !== 'string' || !/^[A-Za-z]$/.test(a.letter)) return null;
      const letter = a.letter.toUpperCase();
      if (s.guessedLetters.includes(letter)) return null;

      const newGuessedLetters = [...s.guessedLetters, letter];
      const newLetterGuesses = [...s.letterGuesses, { letter, seat }];
      const occurrences = countOccurrences(s.secretWord, letter);

      if (occurrences > 0) {
        // Correct letter!
        const scores = s.scores.slice();
        scores[seat] = (scores[seat] ?? 0) + occurrences;
        const lettersFound = s.lettersFound.slice();
        lettersFound[seat] = (lettersFound[seat] ?? 0) + 1;

        if (isWordFullyRevealed(s.secretWord, newGuessedLetters)) {
          // Word solved!
          scores[seat] = (scores[seat] ?? 0) + SOLVE_BONUS;
          const wordsSolved = s.wordsSolved.slice();
          wordsSolved[seat] = (wordsSolved[seat] ?? 0) + 1;
          return {
            ...s,
            scores,
            lettersFound,
            wordsSolved,
            guessedLetters: newGuessedLetters,
            letterGuesses: newLetterGuesses,
            phase: 'reveal',
            revealReason: 'solved',
            solver: seat,
            roundEndAt: now,
            moves: s.moves + 1,
          };
        }

        // Guesser scores and keeps the turn
        return {
          ...s,
          scores,
          lettersFound,
          guessedLetters: newGuessedLetters,
          letterGuesses: newLetterGuesses,
          moves: s.moves + 1,
        };
      }

      // Wrong letter: adds a stroke and passes the turn
      const newWrongLetters = [...s.wrongLetters, letter];
      const newStrokes = s.strokes + 1;
      const newStrokeHistory = [...s.strokeHistory, { seat, count: 1 }];

      if (newStrokes >= s.settings.maxStrokes) {
        // Figure completed: setter scores!
        const scores = s.scores.slice();
        scores[s.setter] = (scores[s.setter] ?? 0) + s.settings.maxStrokes;
        return {
          ...s,
          scores,
          guessedLetters: newGuessedLetters,
          letterGuesses: newLetterGuesses,
          wrongLetters: newWrongLetters,
          strokes: newStrokes,
          strokeHistory: newStrokeHistory,
          phase: 'reveal',
          revealReason: 'hanged',
          solver: null,
          roundEndAt: now,
          moves: s.moves + 1,
        };
      }

      const nextGuesser = getNextGuesser(seat, s.setter, s.n);
      return {
        ...s,
        guessedLetters: newGuessedLetters,
        letterGuesses: newLetterGuesses,
        wrongLetters: newWrongLetters,
        strokes: newStrokes,
        strokeHistory: newStrokeHistory,
        currentGuesser: nextGuesser,
        moves: s.moves + 1,
      };
    }

    if (a.type === 'solve') {
      if (typeof a.solution !== 'string') return null;
      const solution = a.solution.trim().toUpperCase().replace(/\s+/g, ' ');
      if (solution === s.secretWord) {
        // Correct solve!
        // Count unrevealed letters in secretWord
        const guessedSet = new Set(s.guessedLetters);
        let unrevealedCount = 0;
        const allLetters = new Set<string>(s.guessedLetters);
        for (let i = 0; i < s.secretWord.length; i++) {
          const ch = s.secretWord[i]!;
          if (ch !== ' ') {
            allLetters.add(ch);
            if (!guessedSet.has(ch)) {
              unrevealedCount++;
              guessedSet.add(ch);
            }
          }
        }
        const scores = s.scores.slice();
        scores[seat] = (scores[seat] ?? 0) + unrevealedCount + SOLVE_BONUS;
        const wordsSolved = s.wordsSolved.slice();
        wordsSolved[seat] = (wordsSolved[seat] ?? 0) + 1;

        return {
          ...s,
          scores,
          wordsSolved,
          guessedLetters: Array.from(allLetters),
          phase: 'reveal',
          revealReason: 'solved',
          solver: seat,
          roundEndAt: now,
          moves: s.moves + 1,
        };
      }

      // Wrong solve costs 2 strokes
      const newStrokes = Math.min(s.settings.maxStrokes, s.strokes + 2);
      const added = newStrokes - s.strokes;
      const newStrokeHistory = added > 0 ? [...s.strokeHistory, { seat, count: added }] : s.strokeHistory;

      if (newStrokes >= s.settings.maxStrokes) {
        // Figure completed: setter scores!
        const scores = s.scores.slice();
        scores[s.setter] = (scores[s.setter] ?? 0) + s.settings.maxStrokes;
        return {
          ...s,
          scores,
          strokes: newStrokes,
          strokeHistory: newStrokeHistory,
          phase: 'reveal',
          revealReason: 'hanged',
          solver: null,
          roundEndAt: now,
          moves: s.moves + 1,
        };
      }

      const nextGuesser = getNextGuesser(seat, s.setter, s.n);
      return {
        ...s,
        strokes: newStrokes,
        strokeHistory: newStrokeHistory,
        currentGuesser: nextGuesser,
        moves: s.moves + 1,
      };
    }

    return null;
  }

  if (s.phase === 'reveal') {
    if (a.type !== 'nextRound' || seat !== s.setter) return null;
    return advanceRound(s, now);
  }

  return null;
}

export function tick(s: HangmanState, now: number): HangmanState | null {
  if (s.phase === 'reveal') {
    if (s.roundEndAt > 0 && now - s.roundEndAt >= REVEAL_AUTO_ADVANCE_MS) {
      return advanceRound(s, now);
    }
  }
  return null;
}

export function view(s: HangmanState, seat: Seat | null): HangmanView {
  const pattern = buildPattern(s.secretWord, s.guessedLetters);
  const isSetter = seat !== null && seat === s.setter;
  const isRevealOrOver = s.phase === 'reveal' || s.phase === 'over';
  const showSecret = seat === null || isSetter || isRevealOrOver;

  return {
    n: s.n,
    names: s.names.slice(),
    round: s.round,
    totalRounds: s.totalRounds,
    setter: s.setter,
    phase: s.phase,
    scores: s.scores.slice(),
    category: s.category,
    pattern,
    word: showSecret ? s.secretWord : null,
    currentGuesser: s.currentGuesser,
    guessedLetters: s.guessedLetters.slice(),
    letterGuesses: s.letterGuesses.map((g) => ({ ...g })),
    wrongLetters: s.wrongLetters.slice(),
    strokes: s.strokes,
    maxStrokes: s.settings.maxStrokes,
    strokeHistory: s.strokeHistory.map((h) => ({ ...h })),
    revealReason: s.revealReason,
    solver: s.solver,
    moves: s.moves,
    lettersFound: s.lettersFound.slice(),
    wordsSolved: s.wordsSolved.slice(),
  };
}

export function parseView(x: unknown): HangmanView | null {
  if (!isObj(x)) return null;
  const { n, round, totalRounds, setter, phase, strokes, maxStrokes, currentGuesser, moves } = x;
  if (!isInt(n, 2, 6)) return null;
  if (!Array.isArray(x.names) || x.names.length !== n || !x.names.every((v) => typeof v === 'string' && v.length <= 40)) {
    return null;
  }
  if (!isInt(round, 0, 100) || !isInt(totalRounds, 1, 100) || round >= totalRounds) return null;
  if (!isInt(setter, 0, n - 1)) return null;
  if (phase !== 'setting' && phase !== 'guessing' && phase !== 'reveal' && phase !== 'over') return null;
  if (!isIntArray(x.scores, n, 0, 100_000)) return null;
  if (typeof x.category !== 'string' || x.category.length > 50) return null;
  if (typeof x.pattern !== 'string' || x.pattern.length > 60 || !/^[A-Z_ ]*$/.test(x.pattern)) return null;
  if (x.word !== null && (typeof x.word !== 'string' || x.word.length > 60 || !/^[A-Z ]*$/.test(x.word))) return null;
  if (x.word !== null && x.word.length !== x.pattern.length) return null;
  if (!isInt(currentGuesser, 0, n - 1)) return null;
  const isLetterList = (l: unknown): l is string[] =>
    Array.isArray(l) && l.length <= 26 && l.every((c) => typeof c === 'string' && /^[A-Z]$/.test(c)) && new Set(l).size === l.length;
  if (!isLetterList(x.guessedLetters) || !isLetterList(x.wrongLetters)) return null;
  const guessedSet = new Set(x.guessedLetters);
  if (!x.wrongLetters.every((l) => guessedSet.has(l))) return null;
  if (!Array.isArray(x.letterGuesses) || x.letterGuesses.length > 26) return null;
  for (const lg of x.letterGuesses) {
    if (!isObj(lg) || typeof lg.letter !== 'string' || !/^[A-Z]$/.test(lg.letter) || !isInt(lg.seat, 0, n - 1)) {
      return null;
    }
  }
  if (!isInt(maxStrokes, 6, 10) || !isInt(strokes, 0, maxStrokes)) return null;
  if (!Array.isArray(x.strokeHistory) || x.strokeHistory.length > 10) return null;
  for (const sh of x.strokeHistory) {
    if (!isObj(sh) || !isInt(sh.seat, 0, n - 1) || !isInt(sh.count, 1, 10)) {
      return null;
    }
  }
  if (x.revealReason !== null && x.revealReason !== 'solved' && x.revealReason !== 'hanged') return null;
  if (x.solver !== null && !isInt(x.solver, 0, n - 1)) return null;
  if (!isInt(moves, 0, 1e7)) return null;
  if (x.lettersFound !== undefined && !isIntArray(x.lettersFound, n, 0, 100_000)) return null;
  if (x.wordsSolved !== undefined && !isIntArray(x.wordsSolved, n, 0, 1000)) return null;

  return {
    n,
    names: x.names as string[],
    round,
    totalRounds,
    setter,
    phase,
    scores: x.scores,
    category: x.category,
    pattern: x.pattern,
    word: x.word,
    currentGuesser,
    guessedLetters: x.guessedLetters,
    letterGuesses: x.letterGuesses as LetterGuessRecord[],
    wrongLetters: x.wrongLetters,
    strokes,
    maxStrokes,
    strokeHistory: x.strokeHistory as StrokeRecord[],
    revealReason: x.revealReason,
    solver: x.solver,
    moves,
    ...(x.lettersFound !== undefined ? { lettersFound: x.lettersFound } : {}),
    ...(x.wordsSolved !== undefined ? { wordsSolved: x.wordsSolved } : {}),
  };
}

export function summary(v: HangmanView): ViewSummary {
  let toAct: Seat[] = [];
  if (v.phase === 'setting') {
    toAct = [v.setter];
  } else if (v.phase === 'guessing') {
    toAct = [v.currentGuesser];
  } else if (v.phase === 'reveal') {
    toAct = [v.setter];
  }

  let outcome = null;
  if (v.phase === 'over') {
    const maxScore = Math.max(...v.scores);
    const winners = v.scores.flatMap((sc, i) => (sc === maxScore ? [i] : []));
    const ranked = v.scores
      .map((sc, i) => ({ sc, i }))
      .sort((a, b) => b.sc - a.sc)
      .map((p) => `${v.names[p.i]}: ${p.sc}`)
      .join(' · ');
    outcome = {
      winners: winners.length === v.n ? [] : winners,
      text: `Final scores: ${ranked}`,
    };
  }

  let status = '';
  if (v.phase === 'setting') {
    status = `Round ${v.round + 1}/${v.totalRounds} · ${v.names[v.setter]} is picking a word`;
  } else if (v.phase === 'guessing') {
    status = `Round ${v.round + 1}/${v.totalRounds} · ${v.names[v.currentGuesser]}'s turn to guess`;
  } else if (v.phase === 'reveal') {
    status = v.revealReason === 'solved' ? `Word solved by ${v.solver !== null ? v.names[v.solver] : 'someone'}!` : `Figure completed!`;
  } else {
    status = 'Game over';
  }

  return {
    toAct,
    scores: v.scores,
    status,
    outcome,
  };
}

export const engine: GameEngine<HangmanState, HangmanAction, HangmanView, HangmanSettings> = {
  init,
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng, now) => botMove(s, seat, level, rng, now),
  botDelayMs: 400,
};
