import { describe, expect, it } from 'vitest';
import hangman from '../src/games/hangman';
import { botMove, matchesPattern } from '../src/games/hangman/bot';
import {
  advanceRound,
  apply,
  buildPattern,
  countOccurrences,
  DEFAULT_SETTINGS,
  init,
  isWordFullyRevealed,
  parseAction,
  parseSettings,
  parseView,
  REVEAL_AUTO_ADVANCE_MS,
  summary,
  view,
  type HangmanState,
} from '../src/games/hangman/engine';
import { validateSecret } from '../src/games/hangman/words';
import { makeRng } from '../src/games/rng';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const makePlayers = (n: number, bot = false, botLevel: 'easy' | 'normal' | 'hard' = 'normal'): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot ? botLevel : undefined,
  }));

describe('Hangman: word and settings validation', () => {
  it('validates correct secret words and normalizes them', () => {
    const v1 = validateSecret('apple');
    expect(v1.valid).toBe(true);
    expect(v1.word).toBe('APPLE');

    const v2 = validateSecret('  ice   cream  ', 'Dessert');
    expect(v2.valid).toBe(true);
    expect(v2.word).toBe('ICE CREAM');
    expect(v2.category).toBe('Dessert');

    const v3 = validateSecret('a b c');
    expect(v3.valid).toBe(true);
    expect(v3.word).toBe('A B C');
  });

  it('rejects invalid secret words', () => {
    expect(validateSecret('').valid).toBe(false);
    expect(validateSecret('   ').valid).toBe(false);
    expect(validateSecret('hi').valid).toBe(false); // < 3 letters
    expect(validateSecret('a').valid).toBe(false);
    expect(validateSecret('abcdefghijklmnopqrstuvwxyz').valid).toBe(false); // > 24 letters
    expect(validateSecret('cat123').valid).toBe(false); // digits
    expect(validateSecret("don't").valid).toBe(false); // apostrophe
    expect(validateSecret('hello-world').valid).toBe(false); // hyphen
    expect(validateSecret(123).valid).toBe(false);
    expect(validateSecret(null).valid).toBe(false);
  });

  it('parses settings safely with clamp and fallback', () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ rotations: 2, maxStrokes: 6 })).toEqual({ rotations: 2, maxStrokes: 6 });
    expect(parseSettings({ rotations: 5, maxStrokes: 100 })).toEqual({ rotations: 2, maxStrokes: 10 });
    expect(parseSettings({ rotations: 'invalid', maxStrokes: null })).toEqual(DEFAULT_SETTINGS);
  });
});

describe('Hangman: view redaction and hidden information', () => {
  const setupState = (): HangmanState => {
    let s = init(makePlayers(3), { rotations: 1, maxStrokes: 8 }, 42, 0);
    // Setter (seat 0) sets "CHEETAH"
    s = apply(s, 0, { type: 'setWord', word: 'CHEETAH', category: 'Animals' }, 100)!;
    return s;
  };

  it('strictly redacts secret word from guessers during setting and guessing', () => {
    const s = setupState();
    expect(s.phase).toBe('guessing');

    // Guesser 1
    const vGuesser1 = view(s, 1);
    expect(vGuesser1.word).toBeNull();
    expect(vGuesser1.pattern).toBe('_______');
    const json1 = JSON.stringify(vGuesser1);
    expect(json1).not.toContain('CHEETAH');

    // Guesser 2
    const vGuesser2 = view(s, 2);
    expect(vGuesser2.word).toBeNull();
    expect(vGuesser2.pattern).toBe('_______');
    const json2 = JSON.stringify(vGuesser2);
    expect(json2).not.toContain('CHEETAH');
  });

  it('reveals secret word to the setter and to omniscient view', () => {
    const s = setupState();

    // Setter (seat 0)
    const vSetter = view(s, 0);
    expect(vSetter.word).toBe('CHEETAH');

    // Omniscient (seat null)
    const vAll = view(s, null);
    expect(vAll.word).toBe('CHEETAH');
  });

  it('reveals pattern accurately as letters are guessed without leaking unrevealed letters', () => {
    let s = setupState();
    // Current guesser is seat 1. Guess 'E' (occurs twice in CHEETAH)
    s = apply(s, 1, { type: 'guessLetter', letter: 'E' }, 200)!;

    const vGuesser = view(s, 1);
    expect(vGuesser.word).toBeNull();
    expect(vGuesser.pattern).toBe('__EE___');

    // Make sure other unrevealed letters ('C', 'H', 'T', 'A') are not in JSON
    const json = JSON.stringify(vGuesser);
    expect(json).not.toContain('CHEETAH');
  });

  it('reveals the secret word to all players when round ends (reveal phase)', () => {
    let s = setupState();
    // Guess correct letters to solve
    s = apply(s, 1, { type: 'solve', solution: 'CHEETAH' }, 300)!;
    expect(s.phase).toBe('reveal');

    // Guesser 1 now sees the word
    const vGuesser1 = view(s, 1);
    expect(vGuesser1.word).toBe('CHEETAH');

    // Guesser 2 now sees the word
    const vGuesser2 = view(s, 2);
    expect(vGuesser2.word).toBe('CHEETAH');
  });
});

describe('Hangman: scoring, wrong solves, and turns', () => {
  it('correct letter guess scores 1 point per occurrence and keeps the turn', () => {
    let s = init(makePlayers(3), { rotations: 1, maxStrokes: 8 }, 1, 0);
    s = apply(s, 0, { type: 'setWord', word: 'BANANA', category: 'Fruit' }, 100)!;
    expect(s.currentGuesser).toBe(1);

    // Guess 'A' (appears 3 times)
    s = apply(s, 1, { type: 'guessLetter', letter: 'A' }, 200)!;
    expect(s.scores[1]).toBe(3);
    // Keeps turn!
    expect(s.currentGuesser).toBe(1);
    expect(s.strokes).toBe(0);

    // Guess 'N' (appears 2 times)
    s = apply(s, 1, { type: 'guessLetter', letter: 'N' }, 300)!;
    expect(s.scores[1]).toBe(5);
    expect(s.currentGuesser).toBe(1);

    // Guess 'B' (appears 1 time, solves the word!)
    s = apply(s, 1, { type: 'guessLetter', letter: 'B' }, 400)!;
    // 5 + 1 (letter B) + 3 (solve bonus) = 9
    expect(s.scores[1]).toBe(9);
    expect(s.phase).toBe('reveal');
    expect(s.revealReason).toBe('solved');
    expect(s.solver).toBe(1);
  });

  it('wrong letter adds 1 stroke and passes the turn to next guesser', () => {
    let s = init(makePlayers(3), { rotations: 1, maxStrokes: 8 }, 1, 0);
    s = apply(s, 0, { type: 'setWord', word: 'CAT' }, 100)!;
    expect(s.currentGuesser).toBe(1);

    // Guesser 1 guesses 'Z' (wrong)
    s = apply(s, 1, { type: 'guessLetter', letter: 'Z' }, 200)!;
    expect(s.strokes).toBe(1);
    expect(s.scores[1]).toBe(0);
    // Turn passes to guesser 2
    expect(s.currentGuesser).toBe(2);

    // Guesser 2 guesses 'X' (wrong)
    s = apply(s, 2, { type: 'guessLetter', letter: 'X' }, 300)!;
    expect(s.strokes).toBe(2);
    // Turn passes back to guesser 1 (skipping setter 0)
    expect(s.currentGuesser).toBe(1);
  });

  it('wrong solve costs 2 strokes and passes the turn', () => {
    let s = init(makePlayers(3), { rotations: 1, maxStrokes: 8 }, 1, 0);
    s = apply(s, 0, { type: 'setWord', word: 'ELEPHANT' }, 100)!;
    expect(s.currentGuesser).toBe(1);

    // Guesser 1 attempts wrong solve
    s = apply(s, 1, { type: 'solve', solution: 'GIRAFFES' }, 200)!;
    expect(s.strokes).toBe(2);
    expect(s.currentGuesser).toBe(2);
    expect(s.strokeHistory).toEqual([{ seat: 1, count: 2 }]);
  });

  it('correct solve scores remaining unrevealed letters plus 3-point solve bonus', () => {
    let s = init(makePlayers(2), { rotations: 1, maxStrokes: 8 }, 1, 0);
    // Secret: "LION" (4 letters)
    s = apply(s, 0, { type: 'setWord', word: 'LION' }, 100)!;

    // Guesser 1 guesses 'L' (1 point)
    s = apply(s, 1, { type: 'guessLetter', letter: 'L' }, 200)!;
    expect(s.scores[1]).toBe(1);

    // Guesser 1 solves "LION": 3 remaining letters ('I', 'O', 'N') + 3 bonus = 6 points added
    s = apply(s, 1, { type: 'solve', solution: 'LION' }, 300)!;
    expect(s.scores[1]).toBe(1 + 3 + 3); // 7 points
    expect(s.phase).toBe('reveal');
    expect(s.revealReason).toBe('solved');
    expect(s.solver).toBe(1);
  });

  it('setter scores maxStrokes when the figure is completed', () => {
    let s = init(makePlayers(2), { rotations: 1, maxStrokes: 6 }, 1, 0);
    s = apply(s, 0, { type: 'setWord', word: 'DOG' }, 100)!;

    // 3 wrong solves = 6 strokes
    s = apply(s, 1, { type: 'solve', solution: 'CAT' }, 200)!;
    expect(s.strokes).toBe(2);
    s = apply(s, 1, { type: 'solve', solution: 'FOX' }, 300)!;
    expect(s.strokes).toBe(4);
    s = apply(s, 1, { type: 'solve', solution: 'PIG' }, 400)!;
    expect(s.strokes).toBe(6);

    // Figure is completed: setter (seat 0) scores maxStrokes (6)
    expect(s.scores[0]).toBe(6);
    expect(s.scores[1]).toBe(0);
    expect(s.phase).toBe('reveal');
    expect(s.revealReason).toBe('hanged');
  });
});

describe('Hangman: round rotation and game progression', () => {
  it('rotates setter role through all seats across rounds', () => {
    // 3 players, 1 rotation = 3 rounds
    let s = init(makePlayers(3), { rotations: 1, maxStrokes: 6 }, 1, 0);
    expect(s.round).toBe(0);
    expect(s.setter).toBe(0);

    // Round 0
    s = apply(s, 0, { type: 'setWord', word: 'COW' }, 100)!;
    s = apply(s, 1, { type: 'solve', solution: 'COW' }, 200)!;
    expect(s.phase).toBe('reveal');

    // Advance to round 1
    s = advanceRound(s, 300);
    expect(s.round).toBe(1);
    expect(s.setter).toBe(1);
    expect(s.phase).toBe('setting');
    expect(s.currentGuesser).toBe(2);

    // Round 1
    s = apply(s, 1, { type: 'setWord', word: 'OWL' }, 400)!;
    s = apply(s, 2, { type: 'solve', solution: 'OWL' }, 500)!;
    expect(s.phase).toBe('reveal');

    // Advance to round 2
    s = advanceRound(s, 600);
    expect(s.round).toBe(2);
    expect(s.setter).toBe(2);
    expect(s.phase).toBe('setting');
    expect(s.currentGuesser).toBe(0);

    // Round 2
    s = apply(s, 2, { type: 'setWord', word: 'FOX' }, 700)!;
    s = apply(s, 0, { type: 'solve', solution: 'FOX' }, 800)!;
    expect(s.phase).toBe('reveal');

    // Advance after final round -> game over!
    s = advanceRound(s, 900);
    expect(s.phase).toBe('over');
    const sum = summary(view(s, null));
    expect(sum.outcome).not.toBeNull();
  });

  it('supports 2 rotations', () => {
    const s = init(makePlayers(2), { rotations: 2, maxStrokes: 6 }, 1, 0);
    expect(s.totalRounds).toBe(4);
  });

  it('tick auto-advances reveal phase after delay', () => {
    let s = init(makePlayers(2), { rotations: 1, maxStrokes: 6 }, 1, 0);
    s = apply(s, 0, { type: 'setWord', word: 'BEE' }, 100)!;
    s = apply(s, 1, { type: 'solve', solution: 'BEE' }, 200)!;
    expect(s.phase).toBe('reveal');

    // Tick before delay -> no change
    expect(hangman.engine.tick!(s, 200 + 1000)).toBeNull();

    // Tick after delay -> advances round
    const next = hangman.engine.tick!(s, 200 + REVEAL_AUTO_ADVANCE_MS + 100);
    expect(next).not.toBeNull();
    expect(next!.round).toBe(1);
    expect(next!.phase).toBe('setting');
  });
});

describe('Hangman: parseAction and parseView', () => {
  it('parses and validates actions', () => {
    expect(parseAction({ type: 'setWord', word: 'TIGER', category: 'Animals' })).toEqual({
      type: 'setWord',
      word: 'TIGER',
      category: 'Animals',
    });
    expect(parseAction({ type: 'guessLetter', letter: 'e' })).toEqual({ type: 'guessLetter', letter: 'E' });
    expect(parseAction({ type: 'solve', solution: '  lion  ' })).toEqual({ type: 'solve', solution: 'LION' });
    expect(parseAction({ type: 'nextRound' })).toEqual({ type: 'nextRound' });

    // Rejections
    expect(parseAction(null)).toBeNull();
    expect(parseAction({})).toBeNull();
    expect(parseAction({ type: 'guessLetter', letter: '1' })).toBeNull();
    expect(parseAction({ type: 'guessLetter', letter: 'AB' })).toBeNull();
    expect(parseAction({ type: 'setWord', word: 'NO' })).toBeNull(); // < 3 letters
    expect(parseAction({ type: 'unknown' })).toBeNull();
  });

  it('round-trips and validates views with parseView', () => {
    const s = init(makePlayers(2), { rotations: 1, maxStrokes: 8 }, 5, 0);
    const v = view(s, null);
    const raw = JSON.parse(JSON.stringify(v));
    const parsed = parseView(raw);
    expect(parsed).toEqual(v);

    // Corrupted view rejections
    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v, n: 1 })).toBeNull(); // min 2
    expect(parseView({ ...v, phase: 'corrupted' })).toBeNull();
    expect(parseView({ ...v, scores: [1] })).toBeNull(); // length mismatch
    expect(parseView({ ...v, strokes: -1 })).toBeNull();
    expect(parseView({ ...v, maxStrokes: 5 })).toBeNull();
    expect(parseView({ ...v, guessedLetters: [123] })).toBeNull();
  });

  it('rejects illegal moves out of turn or invalid phase', () => {
    const s = init(makePlayers(2), { rotations: 1, maxStrokes: 8 }, 5, 0);
    // Guesser 1 cannot set word (setter is 0)
    expect(apply(s, 1, { type: 'setWord', word: 'TIGER' }, 0)).toBeNull();

    const sGuessing = apply(s, 0, { type: 'setWord', word: 'TIGER' }, 0)!;
    // Setter 0 cannot guess letter during guessing
    expect(apply(sGuessing, 0, { type: 'guessLetter', letter: 'T' }, 0)).toBeNull();
    // Guessing same letter twice rejected
    const sGuessed = apply(sGuessing, 1, { type: 'guessLetter', letter: 'T' }, 0)!;
    expect(apply(sGuessed, 1, { type: 'guessLetter', letter: 'T' }, 0)).toBeNull();
  });
});

describe('Hangman: helper and bot logic', () => {
  it('correctly calculates occurrences and patterns', () => {
    expect(countOccurrences('BANANA', 'A')).toBe(3);
    expect(countOccurrences('BANANA', 'B')).toBe(1);
    expect(countOccurrences('BANANA', 'Z')).toBe(0);
    expect(buildPattern('ICE CREAM', ['C', 'E'])).toBe('_CE C_E__');
    expect(isWordFullyRevealed('ICE', ['I', 'C', 'E'])).toBe(true);
    expect(isWordFullyRevealed('ICE', ['I', 'C'])).toBe(false);
  });

  it('correctly matches pattern and wrong letters in dictionary filter', () => {
    const revealed = new Set(['E']);
    expect(matchesPattern('CHEETAH', '__EE___', ['Z'], revealed)).toBe(true);
    expect(matchesPattern('ELEPHANT', '__EE___', [], revealed)).toBe(false);
    expect(matchesPattern('CHEETAH', '__EE___', ['C'], revealed)).toBe(false); // contains wrong letter
  });

  it('hard bot filters dictionary and solves when candidate is unique', () => {
    let s = init(makePlayers(2), { rotations: 1, maxStrokes: 8 }, 12, 0);
    s = apply(s, 0, { type: 'setWord', word: 'CHAMELEON', category: 'Animals' }, 100)!;

    // Simulate several revealed letters
    s = apply(s, 1, { type: 'guessLetter', letter: 'C' }, 200)!;
    s = apply(s, 1, { type: 'guessLetter', letter: 'H' }, 300)!;
    s = apply(s, 1, { type: 'guessLetter', letter: 'A' }, 400)!;
    s = apply(s, 1, { type: 'guessLetter', letter: 'M' }, 500)!;

    const rng = makeRng(99);
    const move = botMove(s, 1, 'hard', rng, 600);
    expect(move).not.toBeNull();
    // With CHAME___, only CHAMELEON matches in Animals/dictionary, so hard bot solves!
    expect(move).toEqual({ type: 'solve', solution: 'CHAMELEON' });
  });

  it('easy bot makes legal random guesses', () => {
    let s = init(makePlayers(2), { rotations: 1, maxStrokes: 8 }, 12, 0);
    s = apply(s, 0, { type: 'setWord', word: 'PENGUIN', category: 'Animals' }, 100)!;
    const rng = makeRng(1234);
    const move = botMove(s, 1, 'easy', rng, 200);
    expect(move).not.toBeNull();
    expect(move!.type).toBe('guessLetter');
  });

  it('normal bot picks top English frequency letter', () => {
    let s = init(makePlayers(2), { rotations: 1, maxStrokes: 8 }, 12, 0);
    s = apply(s, 0, { type: 'setWord', word: 'PENGUIN', category: 'Animals' }, 100)!;
    const rng = makeRng(42);
    const move = botMove(s, 1, 'normal', rng, 200);
    expect(move).not.toBeNull();
    expect(move!.type).toBe('guessLetter');
    // 'E', 'T', 'A', etc.
    if (move && move.type === 'guessLetter') {
      expect(['E', 'T', 'A']).toContain(move.letter);
    }
  });
});

describe('Hangman: full bot-vs-bot games', () => {
  it('finishes a 2-player bot-vs-bot game', async () => {
    const r = new MatchRunner(hangman, makePlayers(2, true, 'normal'), { rotations: 1, maxStrokes: 8 }, { manual: true });
    for (let i = 0; i < 600 && !r.over; i++) {
      await Promise.resolve();
    }
    expect(r.over).toBe(true);
    const st = r.state as HangmanState;
    expect(st.phase).toBe('over');
    expect(st.scores.some((sc) => sc > 0)).toBe(true);
    r.stop();
  });

  it('finishes a 4-player bot-vs-bot game', async () => {
    const r = new MatchRunner(hangman, makePlayers(4, true, 'hard'), { rotations: 1, maxStrokes: 8 }, { manual: true });
    for (let i = 0; i < 1000 && !r.over; i++) {
      await Promise.resolve();
    }
    expect(r.over).toBe(true);
    const st = r.state as HangmanState;
    expect(st.phase).toBe('over');
    expect(st.scores.length).toBe(4);
    r.stop();
  });
});

describe('Hangman: review regressions', () => {
  const start = () => {
    let s = init(makePlayers(3), { rotations: 1, maxStrokes: 8 }, 1, 0);
    s = apply(s, 0, { type: 'setWord', word: 'planet' }, 0)!;
    return s;
  };

  it('status uses player names, not internal ids', () => {
    const s0 = init(
      [0, 1].map((i) => ({ seat: i, name: i ? 'Bo' : 'Ann', kind: 'human' as const })),
      { rotations: 1, maxStrokes: 8 },
      1,
      0,
    );
    const st = summary(view(s0, 1)).status!;
    expect(st).toContain('Ann');
    expect(st).not.toMatch(/P\d/);
  });

  it('guesser views never contain the word while guessing', () => {
    const s = start();
    for (const seat of [1, 2]) {
      const json = JSON.stringify(view(s, seat));
      expect(json).not.toContain('PLANET');
      expect(view(s, seat).word).toBeNull();
    }
  });

  it('rejects multi-character and non-ASCII letters', () => {
    const s = start();
    expect(apply(s, 1, { type: 'guessLetter', letter: 'AB' }, 0)).toBeNull();
    expect(apply(s, 1, { type: 'guessLetter', letter: '1' }, 0)).toBeNull();
    expect(parseAction({ type: 'guessLetter', letter: '\u0131' })).toBeNull();
    expect(validateSecret('\u017fun').valid).toBe(false);
  });

  it('only the setter can advance the reveal', () => {
    let s = start();
    s = apply(s, 1, { type: 'solve', solution: 'planet' }, 5)!;
    expect(s.phase).toBe('reveal');
    expect(apply(s, 1, { type: 'nextRound' }, 6)).toBeNull();
    expect(apply(s, 0, { type: 'nextRound' }, 6)!.phase).toBe('setting');
  });

  it('parseView rejects malformed letters, lengths and stroke counts', () => {
    const good = JSON.parse(JSON.stringify(view(start(), 1)));
    expect(parseView(good)).not.toBeNull();
    expect(parseView({ ...good, guessedLetters: ['AB'] })).toBeNull();
    expect(parseView({ ...good, guessedLetters: ['a'] })).toBeNull();
    expect(parseView({ ...good, strokes: good.maxStrokes + 1 })).toBeNull();
    expect(parseView({ ...good, pattern: '<b>' })).toBeNull();
    expect(parseView({ ...good, names: ['x'] })).toBeNull();
    expect(parseView({ ...good, round: good.totalRounds })).toBeNull();
  });

  it('tracks exact lettersFound and wordsSolved across rounds without leaking secret', () => {
    let s = init(makePlayers(3), { rotations: 1, maxStrokes: 6 }, 1, 0);
    // Round 0: seat 0 sets BEE
    s = apply(s, 0, { type: 'setWord', word: 'BEE' }, 10)!;
    // Seat 1 finds 'E' (1 letter found, 2 occurrences)
    s = apply(s, 1, { type: 'guessLetter', letter: 'E' }, 20)!;
    // Seat 1 guesses 'Z' (wrong -> passes to seat 2)
    s = apply(s, 1, { type: 'guessLetter', letter: 'Z' }, 30)!;
    // Seat 2 finds 'B' -> completes word!
    s = apply(s, 2, { type: 'guessLetter', letter: 'B' }, 40)!;
    expect(s.lettersFound).toEqual([0, 1, 1]);
    expect(s.wordsSolved).toEqual([0, 0, 1]);

    // Round 1: seat 1 sets OWL, seat 2 solves directly
    s = advanceRound(s, 50);
    s = apply(s, 1, { type: 'setWord', word: 'OWL' }, 60)!;
    s = apply(s, 2, { type: 'solve', solution: 'OWL' }, 70)!;
    expect(s.lettersFound).toEqual([0, 1, 1]);
    expect(s.wordsSolved).toEqual([0, 0, 2]);

    // Round 2: seat 2 sets FOX, seat 0 fails 3 wrong solves -> hanged (0 words solved)
    s = advanceRound(s, 80);
    s = apply(s, 2, { type: 'setWord', word: 'FOX' }, 90)!;
    s = apply(s, 0, { type: 'solve', solution: 'CAT' }, 100)!;
    s = apply(s, 1, { type: 'solve', solution: 'DOG' }, 110)!;
    s = apply(s, 0, { type: 'solve', solution: 'PIG' }, 120)!;
    s = advanceRound(s, 130);
    expect(s.phase).toBe('over');

    const finalView = view(s, null);
    expect(finalView.lettersFound).toEqual([0, 1, 1]);
    expect(finalView.wordsSolved).toEqual([0, 0, 2]);
  });

  it('parseView tolerates absence of lettersFound/wordsSolved and rejects malformed ones', () => {
    const full = JSON.parse(JSON.stringify(view(start(), 1))) as Record<string, unknown>;
    const legacy = { ...full };
    delete legacy.lettersFound;
    delete legacy.wordsSolved;

    const parsedLegacy = parseView(legacy);
    expect(parsedLegacy).not.toBeNull();
    expect(parsedLegacy!.lettersFound).toBeUndefined();
    expect(parsedLegacy!.wordsSolved).toBeUndefined();

    expect(parseView({ ...full, lettersFound: [1] })).toBeNull();
    expect(parseView({ ...full, lettersFound: [1, -1, 0] })).toBeNull();
    expect(parseView({ ...full, wordsSolved: [1, 2, 'x'] })).toBeNull();
  });
});
