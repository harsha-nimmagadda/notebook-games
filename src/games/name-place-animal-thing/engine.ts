import { makeRng, type SeededRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { clampInt, isInt, isIntArray, isObj, pick } from '../util';
import { botAction } from './bot';
import {
  CATEGORY_LABELS,
  CLASSIC_CATEGORIES,
  EXTENDED_CATEGORIES,
  checkFirstLetter,
  isWordInDictionary,
  normalizeWord,
  type CategoryId,
} from './dictionary';

export interface NPATSettings {
  categorySet: 'classic' | 'extended';
  rounds: number; // 3, 5, 8, 10
  roundSec: number; // 0, 30, 60, 90
  rareLetters: boolean; // allow Q, X, Z
}

export const ROUNDS = [3, 5, 8, 10] as const;
export const ROUND_SECS = [0, 30, 60, 90] as const;
export const CATEGORY_SETS = ['classic', 'extended'] as const;

export const DEFAULT_SETTINGS: NPATSettings = {
  categorySet: 'classic',
  rounds: 5,
  roundSec: 60,
  rareLetters: false,
};

export function parseSettings(x: unknown): NPATSettings {
  const o = isObj(x) ? x : {};
  const catSet = pick(o.categorySet as string, CATEGORY_SETS, DEFAULT_SETTINGS.categorySet);
  const r = clampInt(o.rounds, 3, 10, DEFAULT_SETTINGS.rounds);
  const rounds = (ROUNDS as readonly number[]).includes(r) ? r : DEFAULT_SETTINGS.rounds;
  const s = clampInt(o.roundSec, 0, 90, DEFAULT_SETTINGS.roundSec);
  const roundSec = (ROUND_SECS as readonly number[]).includes(s) ? s : DEFAULT_SETTINGS.roundSec;
  const rareLetters = typeof o.rareLetters === 'boolean' ? o.rareLetters : DEFAULT_SETTINGS.rareLetters;

  return {
    categorySet: catSet,
    rounds,
    roundSec,
    rareLetters,
  };
}

export const COMMON_LETTERS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'R', 'S', 'T', 'U', 'V', 'W', 'Y',
];

export const ALL_LETTERS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
];

export type Phase = 'writing' | 'review' | 'gameover';

export interface AnswerDecision {
  text: string;
  valid: boolean;
  flagged: boolean;
  challenged: boolean;
  score: number;
}

export interface ActiveChallenge {
  targetSeat: Seat;
  category: CategoryId;
  challengerSeat: Seat;
  votes: Record<Seat, boolean>;
  voteStart: number;
  voteTimeoutMs: number;
}

export interface BotSeatPlan {
  targetCategories: CategoryId[];
  plannedAnswers: Record<CategoryId, string>;
  draftedCount: number;
}

export interface NPATState {
  players: PlayerInfo[];
  settings: NPATSettings;
  n: number;
  round: number;
  totalRounds: number;
  letter: string;
  usedLetters: string[];
  categories: CategoryId[];
  phase: Phase;

  drafts: Record<CategoryId, string>[];
  submitted: boolean[];
  stopper: Seat | null;
  stopStart: number;
  stopCountdownMs: number;
  stopSeq: number;

  roundStart: number;
  roundTimerMs: number;
  roundSeq: number;

  reviewStart: number;
  reviewTimerMs: number;
  reviewSeq: number;
  decisions: Record<CategoryId, AnswerDecision>[];
  roundScores: number[];
  totalScores: number[];
  ready: boolean[];
  activeChallenge: ActiveChallenge | null;
  challengeSeq: number;

  botPlans: Record<Seat, BotSeatPlan>;
  rng: number;
}

export interface ChallengeView {
  targetSeat: Seat;
  category: CategoryId;
  challengerSeat: Seat;
  word: string;
  votedSeats: Seat[];
  totalVoters: number;
  challengeTimerMs: number;
  challengeSeq: number;
}

export interface NPATView {
  n: number;
  round: number;
  totalRounds: number;
  letter: string;
  categories: CategoryId[];
  phase: Phase;
  scores: number[];
  roundScores: number[] | null;
  submitted: boolean[];
  stopper: Seat | null;
  stopCountdownMs: number;
  stopSeq: number;
  roundTimerMs: number;
  roundSeq: number;
  reviewTimerMs: number;
  reviewSeq: number;
  ready: boolean[];
  activeChallenge: ChallengeView | null;
  // During 'writing': answers[seat] is populated for the viewer seat; others are null.
  // During 'review' or 'gameover': all seats' answers are populated.
  answers: (Record<CategoryId, string> | null)[];
  decisions: Record<CategoryId, AnswerDecision>[] | null;
}

export type NPATAction =
  | { t: 'draft'; answers: Record<string, string> }
  | { t: 'submit'; answers: Record<string, string> }
  | { t: 'stop'; answers: Record<string, string> }
  | { t: 'ready' }
  | { t: 'challenge'; targetSeat: Seat; category: CategoryId }
  | { t: 'vote'; valid: boolean };

export const STOP_COUNTDOWN_MS = 5000;
export const AUTO_ACCEPT_MS = 15000;
export const VOTE_TIMEOUT_MS = 8000;

export function pickNextLetter(usedLetters: string[], rareLetters: boolean, rng: SeededRng): { letter: string; usedLetters: string[] } {
  const pool = rareLetters ? ALL_LETTERS : COMMON_LETTERS;
  let available = pool.filter((l) => !usedLetters.includes(l));
  let updatedUsed = usedLetters.slice();
  if (available.length === 0) {
    available = pool.slice();
    updatedUsed = [];
  }
  const letter = available[rng.int(available.length)]!;
  updatedUsed.push(letter);
  return { letter, usedLetters: updatedUsed };
}

function emptyAnswers(categories: CategoryId[]): Record<CategoryId, string> {
  const ans = {} as Record<CategoryId, string>;
  for (const c of categories) ans[c] = '';
  return ans;
}

function emptyDecisions(categories: CategoryId[]): Record<CategoryId, AnswerDecision> {
  const dec = {} as Record<CategoryId, AnswerDecision>;
  for (const c of categories) {
    dec[c] = { text: '', valid: false, flagged: false, challenged: false, score: 0 };
  }
  return dec;
}

export function computeCategoryScores(
  decisions: Record<CategoryId, AnswerDecision>[],
  category: CategoryId,
  playersCount: number,
): void {
  const groups = new Map<string, Seat[]>();
  for (let seat = 0; seat < playersCount; seat++) {
    const d = decisions[seat]?.[category];
    if (d && d.valid && d.text.trim().length > 0) {
      const norm = normalizeWord(d.text);
      const list = groups.get(norm) ?? [];
      list.push(seat);
      groups.set(norm, list);
    } else if (d) {
      d.score = 0;
    }
  }

  for (const seats of groups.values()) {
    const pts = seats.length === 1 ? 10 : 5;
    for (const seat of seats) {
      decisions[seat]![category]!.score = pts;
    }
  }
}

export function computeRoundScores(
  decisions: Record<CategoryId, AnswerDecision>[],
  categories: CategoryId[],
  playersCount: number,
): number[] {
  for (const cat of categories) {
    computeCategoryScores(decisions, cat, playersCount);
  }
  const scores = new Array<number>(playersCount).fill(0);
  for (let seat = 0; seat < playersCount; seat++) {
    let sum = 0;
    for (const cat of categories) {
      sum += decisions[seat]?.[cat]?.score ?? 0;
    }
    scores[seat] = sum;
  }
  return scores;
}

export function enterReviewPhase(s: NPATState, now: number): NPATState {
  const decisions: Record<CategoryId, AnswerDecision>[] = [];

  for (let seat = 0; seat < s.n; seat++) {
    const dec = emptyDecisions(s.categories);
    const draft = s.drafts[seat] ?? emptyAnswers(s.categories);
    for (const cat of s.categories) {
      const text = (draft[cat] ?? '').trim();
      if (!text) {
        dec[cat] = { text: '', valid: false, flagged: false, challenged: false, score: 0 };
      } else if (!checkFirstLetter(text, s.letter)) {
        dec[cat] = { text, valid: false, flagged: false, challenged: false, score: 0 };
      } else {
        const inDict = isWordInDictionary(cat, text);
        dec[cat] = {
          text,
          valid: true,
          flagged: !inDict,
          challenged: false,
          score: 0,
        };
      }
    }
    decisions.push(dec);
  }

  const roundScores = computeRoundScores(decisions, s.categories, s.n);

  return {
    ...s,
    phase: 'review',
    decisions,
    roundScores,
    ready: new Array<boolean>(s.n).fill(false),
    activeChallenge: null,
    reviewStart: now,
    reviewTimerMs: AUTO_ACCEPT_MS,
    reviewSeq: s.reviewSeq + 1,
    stopper: s.stopper,
    stopStart: 0,
    stopCountdownMs: 0,
  };
}

export function startNextRoundOrEnd(s: NPATState, now: number): NPATState {
  // Commit round scores to total scores
  const totalScores = s.totalScores.map((prev, i) => prev + (s.roundScores[i] ?? 0));

  if (s.round + 1 >= s.totalRounds) {
    return {
      ...s,
      phase: 'gameover',
      totalScores,
      reviewTimerMs: 0,
    };
  }

  // Next round
  const rng = makeRng(s.rng);
  const { letter, usedLetters } = pickNextLetter(s.usedLetters, s.settings.rareLetters, rng);

  return {
    ...s,
    round: s.round + 1,
    letter,
    usedLetters,
    phase: 'writing',
    drafts: Array.from({ length: s.n }, () => emptyAnswers(s.categories)),
    submitted: new Array<boolean>(s.n).fill(false),
    stopper: null,
    stopStart: 0,
    stopCountdownMs: 0,
    stopSeq: s.stopSeq,
    roundStart: now,
    roundSeq: s.roundSeq + 1,
    reviewStart: 0,
    reviewTimerMs: 0,
    decisions: [],
    roundScores: new Array<number>(s.n).fill(0),
    totalScores,
    ready: new Array<boolean>(s.n).fill(false),
    activeChallenge: null,
    botPlans: {} as any,
    rng: rng.state(),
  };
}

export function init(players: PlayerInfo[], settings: NPATSettings, seed: number, now: number): NPATState {
  const rng = makeRng(seed);
  const categories = settings.categorySet === 'extended' ? EXTENDED_CATEGORIES : CLASSIC_CATEGORIES;
  const { letter, usedLetters } = pickNextLetter([], settings.rareLetters, rng);
  const n = players.length;

  return {
    players,
    settings,
    n,
    round: 0,
    totalRounds: settings.rounds,
    letter,
    usedLetters,
    categories,
    phase: 'writing',
    drafts: Array.from({ length: n }, () => emptyAnswers(categories)),
    submitted: new Array<boolean>(n).fill(false),
    stopper: null,
    stopStart: 0,
    stopCountdownMs: 0,
    stopSeq: 0,
    roundStart: now,
    roundTimerMs: settings.roundSec * 1000,
    roundSeq: 1,
    reviewStart: 0,
    reviewTimerMs: 0,
    reviewSeq: 0,
    decisions: [],
    roundScores: new Array<number>(n).fill(0),
    totalScores: new Array<number>(n).fill(0),
    ready: new Array<boolean>(n).fill(false),
    activeChallenge: null,
    challengeSeq: 0,
    botPlans: {} as any,
    rng: rng.state(),
  };
}

export function sanitizeAnswers(raw: unknown, categories: CategoryId[]): Record<CategoryId, string> | null {
  if (!isObj(raw)) return null;
  const out = {} as Record<CategoryId, string>;
  for (const c of categories) {
    const val = raw[c];
    if (typeof val === 'string') {
      out[c] = val.slice(0, 50);
    } else {
      out[c] = '';
    }
  }
  return out;
}

export function parseAction(x: unknown): NPATAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;

  if (x.t === 'draft' || x.t === 'submit' || x.t === 'stop') {
    if (!isObj(x.answers)) return null;
    const ans: Record<string, string> = {};
    for (const [k, v] of Object.entries(x.answers)) {
      if (typeof v === 'string') ans[k] = v.slice(0, 50);
    }
    return { t: x.t, answers: ans };
  }

  if (x.t === 'ready') {
    return { t: 'ready' };
  }

  if (x.t === 'challenge') {
    if (!isInt(x.targetSeat, 0, 10) || typeof x.category !== 'string') return null;
    return { t: 'challenge', targetSeat: x.targetSeat, category: x.category as CategoryId };
  }

  if (x.t === 'vote') {
    if (typeof x.valid !== 'boolean') return null;
    return { t: 'vote', valid: x.valid };
  }

  return null;
}

export function apply(s: NPATState, seat: Seat, a: NPATAction, now: number): NPATState | null {
  if (seat < 0 || seat >= s.n) return null;

  if (s.phase === 'writing') {
    if (s.submitted[seat]) return null;

    if (a.t === 'draft') {
      const clean = sanitizeAnswers(a.answers, s.categories);
      if (!clean) return null;
      const drafts = s.drafts.slice();
      drafts[seat] = clean;
      return { ...s, drafts };
    }

    if (a.t === 'submit') {
      const clean = sanitizeAnswers(a.answers, s.categories) ?? s.drafts[seat]!;
      const drafts = s.drafts.slice();
      drafts[seat] = clean;
      const submitted = s.submitted.slice();
      submitted[seat] = true;

      const nextState: NPATState = { ...s, drafts, submitted };
      if (submitted.every(Boolean)) {
        return enterReviewPhase(nextState, now);
      }
      return nextState;
    }

    if (a.t === 'stop') {
      const clean = sanitizeAnswers(a.answers, s.categories) ?? s.drafts[seat]!;
      // Player must have filled all categories to call STOP
      const allFilled = s.categories.every((c) => (clean[c] ?? '').trim().length > 0);
      if (!allFilled) return null;
      if (s.stopper !== null) return null; // already stopped

      const drafts = s.drafts.slice();
      drafts[seat] = clean;
      const submitted = s.submitted.slice();
      submitted[seat] = true;

      const nextState: NPATState = {
        ...s,
        drafts,
        submitted,
        stopper: seat,
        stopStart: now,
        stopCountdownMs: STOP_COUNTDOWN_MS,
        stopSeq: s.stopSeq + 1,
      };

      if (submitted.every(Boolean)) {
        return enterReviewPhase(nextState, now);
      }
      return nextState;
    }

    return null;
  }

  if (s.phase === 'review') {
    if (s.activeChallenge !== null) {
      if (a.t === 'vote') {
        const ch = s.activeChallenge;
        if (seat === ch.targetSeat) return null; // Can't vote on your own challenged answer
        if (ch.votes[seat] !== undefined) return null; // Already voted

        const votes = { ...ch.votes, [seat]: a.valid };
        const updatedChallenge = { ...ch, votes };

        // Check if all eligible voters have voted
        const eligibleCount = s.n - 1;
        if (Object.keys(votes).length >= eligibleCount) {
          // Resolve challenge
          let validVotes = 0;
          let invalidVotes = 0;
          for (const v of Object.values(votes)) {
            if (v) validVotes++;
            else invalidVotes++;
          }
          const isFinalValid = invalidVotes <= validVotes; // tie favors valid

          const decisions = s.decisions.map((seatDecs, st) => {
            if (st !== ch.targetSeat) return seatDecs;
            const updated = { ...seatDecs };
            const cur = updated[ch.category];
            if (cur) {
              updated[ch.category] = {
                ...cur,
                valid: isFinalValid,
                challenged: true,
              };
            }
            return updated;
          });

          computeCategoryScores(decisions, ch.category, s.n);
          const roundScores = computeRoundScores(decisions, s.categories, s.n);

          return {
            ...s,
            decisions,
            roundScores,
            activeChallenge: null,
            reviewStart: now,
            reviewTimerMs: AUTO_ACCEPT_MS,
            reviewSeq: s.reviewSeq + 1,
            ready: new Array<boolean>(s.n).fill(false),
          };
        }

        return { ...s, activeChallenge: updatedChallenge };
      }
      return null;
    }

    // No active challenge
    if (a.t === 'challenge') {
      if (a.targetSeat === seat || a.targetSeat < 0 || a.targetSeat >= s.n) return null;
      if (!s.categories.includes(a.category)) return null;

      const targetDec = s.decisions[a.targetSeat]?.[a.category];
      if (!targetDec || !targetDec.text.trim()) return null;
      if (targetDec.challenged) return null; // already challenged

      const activeChallenge: ActiveChallenge = {
        targetSeat: a.targetSeat,
        category: a.category,
        challengerSeat: seat,
        votes: { [seat]: false }, // Challenger automatically votes invalid
        voteStart: now,
        voteTimeoutMs: VOTE_TIMEOUT_MS,
      };

      // Check if 2-player game: challenger was the only eligible voter!
      if (s.n - 1 === 1) {
        // Immediately resolved!
        const decisions = s.decisions.map((seatDecs, st) => {
          if (st !== a.targetSeat) return seatDecs;
          const updated = { ...seatDecs };
          const cur = updated[a.category];
          if (cur) {
            updated[a.category] = { ...cur, valid: false, challenged: true };
          }
          return updated;
        });
        computeCategoryScores(decisions, a.category, s.n);
        const roundScores = computeRoundScores(decisions, s.categories, s.n);

        return {
          ...s,
          decisions,
          roundScores,
          activeChallenge: null,
          reviewStart: now,
          reviewTimerMs: AUTO_ACCEPT_MS,
          reviewSeq: s.reviewSeq + 1,
          ready: new Array<boolean>(s.n).fill(false),
        };
      }

      return {
        ...s,
        activeChallenge,
        challengeSeq: s.challengeSeq + 1,
        ready: new Array<boolean>(s.n).fill(false),
      };
    }

    if (a.t === 'ready') {
      if (s.ready[seat]) return null;
      const ready = s.ready.slice();
      ready[seat] = true;

      if (ready.every(Boolean)) {
        return startNextRoundOrEnd(s, now);
      }
      return { ...s, ready };
    }

    return null;
  }

  return null;
}

export function tick(s: NPATState, now: number): NPATState | null {
  if (s.phase === 'writing') {
    // Check round timer
    if (s.roundTimerMs > 0 && now - s.roundStart >= s.roundTimerMs) {
      return enterReviewPhase(s, now);
    }
    // Check stop timer
    if (s.stopStart > 0 && now - s.stopStart >= s.stopCountdownMs) {
      return enterReviewPhase(s, now);
    }
    // Check if everyone submitted
    if (s.submitted.every(Boolean)) {
      return enterReviewPhase(s, now);
    }
    return null;
  }

  if (s.phase === 'review') {
    if (s.activeChallenge !== null) {
      // Check vote timeout
      if (now - s.activeChallenge.voteStart >= s.activeChallenge.voteTimeoutMs) {
        const ch = s.activeChallenge;
        let validVotes = 0;
        let invalidVotes = 0;
        for (const v of Object.values(ch.votes)) {
          if (v) validVotes++;
          else invalidVotes++;
        }
        const isFinalValid = invalidVotes <= validVotes;

        const decisions = s.decisions.map((seatDecs, st) => {
          if (st !== ch.targetSeat) return seatDecs;
          const updated = { ...seatDecs };
          const cur = updated[ch.category];
          if (cur) {
            updated[ch.category] = {
              ...cur,
              valid: isFinalValid,
              challenged: true,
            };
          }
          return updated;
        });

        computeCategoryScores(decisions, ch.category, s.n);
        const roundScores = computeRoundScores(decisions, s.categories, s.n);

        return {
          ...s,
          decisions,
          roundScores,
          activeChallenge: null,
          reviewStart: now,
          reviewTimerMs: AUTO_ACCEPT_MS,
          reviewSeq: s.reviewSeq + 1,
          ready: new Array<boolean>(s.n).fill(false),
        };
      }
      return null;
    }

    // Auto-accept review timer
    if (s.reviewTimerMs > 0 && now - s.reviewStart >= s.reviewTimerMs) {
      return startNextRoundOrEnd(s, now);
    }
    if (s.ready.every(Boolean)) {
      return startNextRoundOrEnd(s, now);
    }
    return null;
  }

  return null;
}

export function view(s: NPATState, seat: Seat | null): NPATView {
  const isOmniscient = seat === null || s.phase === 'review' || s.phase === 'gameover';

  let answers: (Record<CategoryId, string> | null)[];
  if (isOmniscient) {
    answers = s.drafts.map((d) => ({ ...d }));
  } else {
    // Redact other seats' answers!
    answers = s.drafts.map((d, i) => (i === seat ? { ...d } : null));
  }

  let activeChallenge: ChallengeView | null = null;
  if (s.activeChallenge) {
    const word = s.decisions[s.activeChallenge.targetSeat]?.[s.activeChallenge.category]?.text ?? '';
    activeChallenge = {
      targetSeat: s.activeChallenge.targetSeat,
      category: s.activeChallenge.category,
      challengerSeat: s.activeChallenge.challengerSeat,
      word,
      votedSeats: Object.keys(s.activeChallenge.votes).map(Number),
      totalVoters: s.n - 1,
      challengeTimerMs: s.activeChallenge.voteTimeoutMs,
      challengeSeq: s.challengeSeq,
    };
  }

  return {
    n: s.n,
    round: s.round,
    totalRounds: s.totalRounds,
    letter: s.letter,
    categories: s.categories.slice(),
    phase: s.phase,
    scores: s.totalScores.slice(),
    roundScores: s.phase === 'writing' ? null : s.roundScores.slice(),
    submitted: s.submitted.slice(),
    stopper: s.stopper,
    stopCountdownMs: s.stopCountdownMs,
    stopSeq: s.stopSeq,
    roundTimerMs: s.roundTimerMs,
    roundSeq: s.roundSeq,
    reviewTimerMs: s.reviewTimerMs,
    reviewSeq: s.reviewSeq,
    ready: s.ready.slice(),
    activeChallenge,
    answers,
    decisions: s.phase === 'writing' ? null : s.decisions.map((d) => ({ ...d })),
  };
}

export function parseView(x: unknown): NPATView | null {
  if (!isObj(x)) return null;
  const { n, round, totalRounds, letter, phase } = x;
  if (!isInt(n, 2, 6) || !isInt(round, 0, 20) || !isInt(totalRounds, 1, 20)) return null;
  if (typeof letter !== 'string' || letter.length !== 1) return null;
  if (phase !== 'writing' && phase !== 'review' && phase !== 'gameover') return null;

  if (!Array.isArray(x.categories) || !x.categories.every((c) => typeof c === 'string')) return null;
  const categories = x.categories as CategoryId[];

  if (!isIntArray(x.scores, n, 0, 100_000)) return null;
  if (phase !== 'writing' && !isIntArray(x.roundScores, n, 0, 100_000)) return null;

  if (!Array.isArray(x.submitted) || x.submitted.length !== n || !x.submitted.every((b) => typeof b === 'boolean')) return null;
  if (x.stopper !== null && !isInt(x.stopper, 0, n - 1)) return null;
  if (!isInt(x.stopCountdownMs, 0, 60_000) || !isInt(x.stopSeq, 0, 100_000)) return null;
  if (!isInt(x.roundTimerMs, 0, 300_000) || !isInt(x.roundSeq, 0, 100_000)) return null;
  if (!isInt(x.reviewTimerMs, 0, 60_000) || !isInt(x.reviewSeq, 0, 100_000)) return null;
  if (!Array.isArray(x.ready) || x.ready.length !== n || !x.ready.every((b) => typeof b === 'boolean')) return null;

  if (!Array.isArray(x.answers) || x.answers.length !== n) return null;
  for (const ans of x.answers) {
    if (ans !== null && !isObj(ans)) return null;
  }

  let activeChallenge: ChallengeView | null = null;
  if (x.activeChallenge !== null) {
    if (!isObj(x.activeChallenge)) return null;
    const ac = x.activeChallenge;
    if (
      !isInt(ac.targetSeat, 0, n - 1) ||
      typeof ac.category !== 'string' ||
      !isInt(ac.challengerSeat, 0, n - 1) ||
      typeof ac.word !== 'string' ||
      !Array.isArray(ac.votedSeats) ||
      !isInt(ac.totalVoters, 1, n) ||
      !isInt(ac.challengeTimerMs, 0, 60_000) ||
      !isInt(ac.challengeSeq, 0, 100_000)
    ) {
      return null;
    }
    activeChallenge = {
      targetSeat: ac.targetSeat,
      category: ac.category as CategoryId,
      challengerSeat: ac.challengerSeat,
      word: ac.word,
      votedSeats: ac.votedSeats as Seat[],
      totalVoters: ac.totalVoters,
      challengeTimerMs: ac.challengeTimerMs,
      challengeSeq: ac.challengeSeq,
    };
  }

  return {
    n,
    round,
    totalRounds,
    letter,
    categories,
    phase,
    scores: x.scores,
    roundScores: x.roundScores as number[] | null,
    submitted: x.submitted,
    stopper: x.stopper,
    stopCountdownMs: x.stopCountdownMs,
    stopSeq: x.stopSeq,
    roundTimerMs: x.roundTimerMs,
    roundSeq: x.roundSeq,
    reviewTimerMs: x.reviewTimerMs,
    reviewSeq: x.reviewSeq,
    ready: x.ready,
    activeChallenge,
    answers: x.answers as (Record<CategoryId, string> | null)[],
    decisions: (x.decisions as Record<CategoryId, AnswerDecision>[] | null) ?? null,
  };
}

export function summary(v: NPATView): ViewSummary {
  if (v.phase === 'gameover') {
    const maxScore = Math.max(...v.scores);
    const winners = v.scores.flatMap((sc, i) => (sc === maxScore ? [i] : []));
    const ranked = v.scores
      .map((sc, i) => ({ sc, i }))
      .sort((a, b) => b.sc - a.sc)
      .map((p) => `P${p.i}: ${p.sc}`)
      .join(' · ');

    return {
      toAct: [],
      scores: v.scores,
      status: 'Game over',
      outcome: {
        winners: winners.length === v.n ? [] : winners,
        text: `Final scores: ${ranked}`,
      },
    };
  }

  if (v.phase === 'writing') {
    const toAct = Array.from({ length: v.n }, (_, i) => i).filter((i) => !v.submitted[i]);
    let status = `Round ${v.round + 1} of ${v.totalRounds} · Letter ${v.letter}`;
    if (v.stopper !== null) {
      status += ` · P${v.stopper} called STOP!`;
    }
    return {
      toAct,
      scores: v.scores,
      status,
      outcome: null,
    };
  }

  // review phase
  if (v.activeChallenge !== null) {
    const ch = v.activeChallenge;
    const voted = new Set(ch.votedSeats);
    const toAct = Array.from({ length: v.n }, (_, i) => i).filter(
      (i) => i !== ch.targetSeat && !voted.has(i),
    );
    return {
      toAct,
      scores: v.scores,
      status: `Vote: is "${ch.word}" a valid ${CATEGORY_LABELS[ch.category]}?`,
      outcome: null,
    };
  }

  const toAct = Array.from({ length: v.n }, (_, i) => i).filter((i) => !v.ready[i]);
  return {
    toAct,
    scores: v.scores,
    status: `Round ${v.round + 1} Review · Letter ${v.letter}`,
    outcome: null,
  };
}

export const engine: GameEngine<NPATState, NPATAction, NPATView, NPATSettings> = {
  init,
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: (s, seat, level, rng, now) => botAction(s, seat, level, rng, now),
  botDelayMs: 400,
};
