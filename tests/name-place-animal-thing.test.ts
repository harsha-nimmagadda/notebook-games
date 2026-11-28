import { describe, expect, it } from 'vitest';
import game from '../src/games/name-place-animal-thing';
import {
  checkFirstLetter,
  isWordInDictionary,
  normalizeWord,
  type CategoryId,
} from '../src/games/name-place-animal-thing/dictionary';
import {
  computeCategoryScores,
  computeRoundScores,
  enterReviewPhase,
  init,
  parseAction,
  parseSettings,
  type AnswerDecision,
  type NPATState,
} from '../src/games/name-place-animal-thing/engine';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot = false): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot ? 'normal' : undefined,
  }));

describe('Name, Place, Animal, Thing', () => {
  describe('Settings and normalization', () => {
    it('parses settings with sensible defaults and clamps', () => {
      expect(parseSettings({})).toEqual({
        categorySet: 'classic',
        rounds: 5,
        roundSec: 60,
        rareLetters: false,
      });

      expect(parseSettings({ categorySet: 'extended', rounds: 8, roundSec: 90, rareLetters: true })).toEqual({
        categorySet: 'extended',
        rounds: 8,
        roundSec: 90,
        rareLetters: true,
      });

      // Clamps out-of-range values to valid bounds
      expect(parseSettings({ rounds: 99, roundSec: -50, categorySet: 'invalid' })).toEqual({
        categorySet: 'classic',
        rounds: 10,
        roundSec: 0,
        rareLetters: false,
      });

      // Falls back to defaults for non-number inputs
      expect(parseSettings({ rounds: 'invalid', roundSec: null })).toEqual({
        categorySet: 'classic',
        rounds: 5,
        roundSec: 60,
        rareLetters: false,
      });
    });

    it('normalizes words and checks starting letters correctly', () => {
      expect(normalizeWord('  Elephant  ')).toBe('elephant');
      expect(normalizeWord('Éléphant')).toBe('elephant');
      expect(normalizeWord('München')).toBe('munchen');

      expect(checkFirstLetter('Éléphant', 'E')).toBe(true);
      expect(checkFirstLetter('elephant', 'e')).toBe(true);
      expect(checkFirstLetter('  Dog  ', 'D')).toBe(true);
      expect(checkFirstLetter('Cat', 'D')).toBe(false);
      expect(checkFirstLetter('', 'D')).toBe(false);
    });

    it('built-in dictionary recognizes entries', () => {
      expect(isWordInDictionary('animal', 'Tiger')).toBe(true);
      expect(isWordInDictionary('place', 'Paris')).toBe(true);
      expect(isWordInDictionary('food', 'Pizza')).toBe(true);
      expect(isWordInDictionary('animal', 'NonExistentCreature123')).toBe(false);
    });
  });

  describe('View redaction (hiddenInfo)', () => {
    it('redacts other players answers during writing phase', () => {
      let s = init(players(3), { categorySet: 'classic', rounds: 3, roundSec: 60, rareLetters: false }, 101, 1000);

      // P0 drafts answers
      s = game.engine.apply(s, 0, {
        t: 'draft',
        answers: { name: 'Alice', place: 'Amsterdam', animal: 'Ant', thing: 'Apple' },
      }, 1050)!;

      // P1 drafts answers
      s = game.engine.apply(s, 1, {
        t: 'draft',
        answers: { name: 'Arthur', place: 'Athens', animal: 'Ape', thing: 'Axe' },
      }, 1100)!;

      // Check view from P0 perspective
      const v0 = game.engine.view(s, 0);
      expect(v0.answers[0]).toEqual({ name: 'Alice', place: 'Amsterdam', animal: 'Ant', thing: 'Apple' });
      expect(v0.answers[1]).toBeNull();
      expect(v0.answers[2]).toBeNull();
      expect(v0.decisions).toBeNull();
      expect(v0.roundScores).toBeNull();

      // Check view from P1 perspective
      const v1 = game.engine.view(s, 1);
      expect(v1.answers[0]).toBeNull();
      expect(v1.answers[1]).toEqual({ name: 'Arthur', place: 'Athens', animal: 'Ape', thing: 'Axe' });
      expect(v1.answers[2]).toBeNull();

      // Check omniscient view (seat = null)
      const vAll = game.engine.view(s, null);
      expect(vAll.answers[0]).not.toBeNull();
      expect(vAll.answers[1]).not.toBeNull();
    });

    it('reveals all answers once in review phase', () => {
      let s = init(players(2), { categorySet: 'classic', rounds: 3, roundSec: 60, rareLetters: false }, 101, 1000);
      s = { ...s, letter: 'A' };

      // Both submit
      s = game.engine.apply(s, 0, {
        t: 'submit',
        answers: { name: 'Alice', place: 'Amsterdam', animal: 'Ant', thing: 'Apple' },
      }, 1100)!;
      s = game.engine.apply(s, 1, {
        t: 'submit',
        answers: { name: 'Arthur', place: 'Athens', animal: 'Ape', thing: 'Axe' },
      }, 1200)!;

      expect(s.phase).toBe('review');

      const v0 = game.engine.view(s, 0);
      expect(v0.answers[0]).not.toBeNull();
      expect(v0.answers[1]).not.toBeNull();
      expect(v0.decisions).not.toBeNull();
      expect(v0.roundScores).not.toBeNull();
    });
  });

  describe('Scoring rules: unique vs shared vs invalid', () => {
    it('scores 10 for unique valid, 5 for shared, 0 for invalid or empty', () => {
      const cats: CategoryId[] = ['name', 'place', 'animal', 'thing'];
      const decisions: Record<CategoryId, AnswerDecision>[] = [
        // Player 0
        {
          name: { text: 'Alice', valid: true, flagged: false, challenged: false, score: 0 }, // unique -> 10
          place: { text: 'Paris', valid: true, flagged: false, challenged: false, score: 0 }, // shared -> 5
          animal: { text: 'Tiger', valid: true, flagged: false, challenged: false, score: 0 }, // unique -> 10 (P1 invalid)
          thing: { text: '', valid: false, flagged: false, challenged: false, score: 0 }, // empty -> 0
        } as any,
        // Player 1
        {
          name: { text: 'Alex', valid: true, flagged: false, challenged: false, score: 0 }, // unique -> 10
          place: { text: '  paris  ', valid: true, flagged: false, challenged: false, score: 0 }, // shared -> 5
          animal: { text: 'Lion', valid: false, flagged: false, challenged: false, score: 0 }, // invalid -> 0
          thing: { text: 'Table', valid: true, flagged: false, challenged: false, score: 0 }, // unique -> 10
        } as any,
      ];

      computeCategoryScores(decisions, 'name', 2);
      expect(decisions[0]!.name.score).toBe(10);
      expect(decisions[1]!.name.score).toBe(10);

      computeCategoryScores(decisions, 'place', 2);
      expect(decisions[0]!.place.score).toBe(5);
      expect(decisions[1]!.place.score).toBe(5);

      computeCategoryScores(decisions, 'animal', 2);
      expect(decisions[0]!.animal.score).toBe(10);
      expect(decisions[1]!.animal.score).toBe(0);

      computeCategoryScores(decisions, 'thing', 2);
      expect(decisions[0]!.thing.score).toBe(0);
      expect(decisions[1]!.thing.score).toBe(10);

      const totals = computeRoundScores(decisions, cats, 2);
      expect(totals[0]).toBe(10 + 5 + 10 + 0); // 25
      expect(totals[1]).toBe(10 + 5 + 0 + 10); // 25
    });

    it('treats accented words as shared with unaccented variants', () => {
      const decisions: Record<CategoryId, AnswerDecision>[] = [
        {
          place: { text: 'Montréal', valid: true, flagged: false, challenged: false, score: 0 },
          name: { text: '', valid: false, flagged: false, challenged: false, score: 0 },
          animal: { text: '', valid: false, flagged: false, challenged: false, score: 0 },
          thing: { text: '', valid: false, flagged: false, challenged: false, score: 0 },
        } as any,
        {
          place: { text: 'Montreal', valid: true, flagged: false, challenged: false, score: 0 },
          name: { text: '', valid: false, flagged: false, challenged: false, score: 0 },
          animal: { text: '', valid: false, flagged: false, challenged: false, score: 0 },
          thing: { text: '', valid: false, flagged: false, challenged: false, score: 0 },
        } as any,
      ];
      computeCategoryScores(decisions, 'place', 2);
      expect(decisions[0]!.place.score).toBe(5);
      expect(decisions[1]!.place.score).toBe(5);
    });
  });

  describe('STOP countdown and timeout', () => {
    it('requires all categories to be filled to call STOP', () => {
      let s = init(players(2), { categorySet: 'classic', rounds: 3, roundSec: 60, rareLetters: false }, 10, 1000);
      s = { ...s, letter: 'A' };

      // Incomplete categories (only 3 of 4)
      const res = game.engine.apply(s, 0, {
        t: 'stop',
        answers: { name: 'Alice', place: 'Amsterdam', animal: 'Ant', thing: '' },
      }, 1050);
      expect(res).toBeNull(); // rejected!

      // All categories filled
      const validStop = game.engine.apply(s, 0, {
        t: 'stop',
        answers: { name: 'Alice', place: 'Amsterdam', animal: 'Ant', thing: 'Apple' },
      }, 1050);
      expect(validStop).not.toBeNull();
      expect(validStop!.stopper).toBe(0);
      expect(validStop!.stopCountdownMs).toBe(5000);
      expect(validStop!.submitted[0]).toBe(true);
    });

    it('transitions to review when STOP countdown expires', () => {
      let s = init(players(2), { categorySet: 'classic', rounds: 3, roundSec: 60, rareLetters: false }, 10, 1000);
      s = { ...s, letter: 'B' };

      s = game.engine.apply(s, 0, {
        t: 'stop',
        answers: { name: 'Ben', place: 'Berlin', animal: 'Bear', thing: 'Book' },
      }, 2000)!;

      // Tick before countdown ends (only 3s elapsed)
      expect(game.engine.tick!(s, 4000)).toBeNull();

      // Tick after countdown ends (5s elapsed)
      const after = game.engine.tick!(s, 7100);
      expect(after).not.toBeNull();
      expect(after!.phase).toBe('review');
    });

    it('locks in drafts on round timer expiration', () => {
      let s = init(players(2), { categorySet: 'classic', rounds: 3, roundSec: 30, rareLetters: false }, 20, 1000);
      s = { ...s, letter: 'C' };

      // Player 0 drafts partially
      s = game.engine.apply(s, 0, {
        t: 'draft',
        answers: { name: 'Charlie', place: 'Cairo', animal: '', thing: '' },
      }, 5000)!;

      // Timer expires at 1000 + 30000 = 31000
      expect(game.engine.tick!(s, 25000)).toBeNull();
      const timedOut = game.engine.tick!(s, 31500)!;
      expect(timedOut.phase).toBe('review');
      expect(timedOut.decisions[0]!.name.text).toBe('Charlie');
      expect(timedOut.decisions[0]!.place.text).toBe('Cairo');
      expect(timedOut.decisions[0]!.name.valid).toBe(true);
      expect(timedOut.decisions[0]!.animal.valid).toBe(false); // empty
    });
  });

  describe('Challenge and voting', () => {
    it('handles challenge and majority voting in review phase', () => {
      let s = init(players(3), { categorySet: 'classic', rounds: 3, roundSec: 60, rareLetters: false }, 42, 1000);
      s = { ...s, letter: 'D' };

      // Submit answers
      s = game.engine.apply(s, 0, {
        t: 'submit',
        answers: { name: 'David', place: 'Dublin', animal: 'Dog', thing: 'Door' },
      }, 1100)!;
      s = game.engine.apply(s, 1, {
        t: 'submit',
        answers: { name: 'Daniel', place: 'Dallas', animal: 'DinosaurX', thing: 'Drum' },
      }, 1200)!;
      s = game.engine.apply(s, 2, {
        t: 'submit',
        answers: { name: 'Diana', place: 'Delhi', animal: 'Duck', thing: 'Desk' },
      }, 1300)!;

      expect(s.phase).toBe('review');
      expect(s.decisions[1]!.animal.valid).toBe(true); // initially valid

      // Player 0 challenges Player 1's animal "DinosaurX"
      s = game.engine.apply(s, 0, {
        t: 'challenge',
        targetSeat: 1,
        category: 'animal',
      }, 1400)!;

      expect(s.activeChallenge).not.toBeNull();
      expect(s.activeChallenge!.targetSeat).toBe(1);
      expect(s.activeChallenge!.challengerSeat).toBe(0);

      // Challenger (P0) voted invalid automatically. Now P2 votes.
      // If P2 votes invalid:
      const resolved = game.engine.apply(s, 2, {
        t: 'vote',
        valid: false,
      }, 1500)!;

      // 2 invalid vs 0 valid -> ruled invalid!
      expect(resolved.activeChallenge).toBeNull();
      expect(resolved.decisions[1]!.animal.valid).toBe(false);
      expect(resolved.decisions[1]!.animal.score).toBe(0);
    });

    it('upholds answer on tie vote or majority valid', () => {
      let s = init(players(3), { categorySet: 'classic', rounds: 3, roundSec: 60, rareLetters: false }, 42, 1000);
      s = { ...s, letter: 'D' };

      s = game.engine.apply(s, 0, {
        t: 'submit',
        answers: { name: 'David', place: 'Dublin', animal: 'Dog', thing: 'Door' },
      }, 1100)!;
      s = game.engine.apply(s, 1, {
        t: 'submit',
        answers: { name: 'Daniel', place: 'Dallas', animal: 'Dingo', thing: 'Drum' },
      }, 1200)!;
      s = game.engine.apply(s, 2, {
        t: 'submit',
        answers: { name: 'Diana', place: 'Delhi', animal: 'Duck', thing: 'Desk' },
      }, 1300)!;

      // P0 challenges P1's animal
      s = game.engine.apply(s, 0, {
        t: 'challenge',
        targetSeat: 1,
        category: 'animal',
      }, 1400)!;

      // P2 votes valid
      const resolved = game.engine.apply(s, 2, {
        t: 'vote',
        valid: true,
      }, 1500)!;

      // 1 valid vs 1 invalid -> tie favors valid
      expect(resolved.activeChallenge).toBeNull();
      expect(resolved.decisions[1]!.animal.valid).toBe(true);
      expect(resolved.decisions[1]!.animal.score).toBe(10);
    });
  });

  describe('parseView and parseAction', () => {
    it('round-trips parseView for all game phases', () => {
      let s = init(players(2), { categorySet: 'classic', rounds: 3, roundSec: 60, rareLetters: false }, 55, 1000);
      const vWriting = game.engine.view(s, 0);
      expect(game.engine.parseView(JSON.parse(JSON.stringify(vWriting)))).toEqual(vWriting);

      s = enterReviewPhase(s, 2000);
      const vReview = game.engine.view(s, 0);
      expect(game.engine.parseView(JSON.parse(JSON.stringify(vReview)))).toEqual(vReview);
    });

    it('rejects corrupted or malicious views', () => {
      expect(game.engine.parseView(null)).toBeNull();
      expect(game.engine.parseView({})).toBeNull();
      expect(game.engine.parseView({ n: 1 })).toBeNull(); // n < 2
      expect(game.engine.parseView({ n: 2, round: -1 })).toBeNull();
      expect(game.engine.parseView({ n: 2, round: 0, totalRounds: 3, letter: 'AA' })).toBeNull(); // multi-letter
    });

    it('parses actions and rejects malformed ones', () => {
      expect(parseAction({ t: 'draft', answers: { name: 'Bob' } })).toEqual({
        t: 'draft',
        answers: { name: 'Bob' },
      });
      expect(parseAction({ t: 'ready' })).toEqual({ t: 'ready' });
      expect(parseAction({ t: 'challenge', targetSeat: 1, category: 'place' })).toEqual({
        t: 'challenge',
        targetSeat: 1,
        category: 'place',
      });
      expect(parseAction({ t: 'vote', valid: true })).toEqual({ t: 'vote', valid: true });

      expect(parseAction({ t: 'unknown' })).toBeNull();
      expect(parseAction({ t: 'vote', valid: 'yes' })).toBeNull();
      expect(parseAction({ t: 'challenge', targetSeat: -1 })).toBeNull();
    });
  });

  describe('Full bot-vs-bot games', () => {
    it.each([2, 5])('bots finish a %i-player match in manual mode', async (n) => {
      const r = new MatchRunner(
        game,
        players(n, true),
        { categorySet: 'classic', rounds: 3, roundSec: 30, rareLetters: false },
        { manual: true },
      );

      for (let i = 0; i < 800 && !r.over; i++) {
        await Promise.resolve();
      }

      expect(r.over).toBe(true);
      const st = r.state as NPATState;
      expect(st.phase).toBe('gameover');
      expect(st.totalScores.length).toBe(n);

      const sum = r.summary();
      expect(sum.outcome).not.toBeNull();
      expect(sum.outcome?.winners).toBeDefined();
      r.stop();
    });

    it('bots finish with extended categories (7 categories)', async () => {
      const r = new MatchRunner(
        game,
        players(3, true),
        { categorySet: 'extended', rounds: 2, roundSec: 30, rareLetters: true },
        { manual: true },
      );

      for (let i = 0; i < 800 && !r.over; i++) {
        await Promise.resolve();
      }

      expect(r.over).toBe(true);
      const st = r.state as NPATState;
      expect(st.phase).toBe('gameover');
      r.stop();
    });
  });
});
