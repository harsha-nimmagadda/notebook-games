import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/racing-sans-one/400.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  CRASH_OPTIONS,
  DEFAULT_SETTINGS,
  engine,
  LAPS_OPTIONS,
  parseSettings,
  type PRAction,
  type PRSettings,
  type PRState,
  type PRView,
} from './engine';
import { TRACK_IDS, TRACK_META } from './tracks';
import { createUI } from './ui';

const icon = `
  <path d="M18 32 C18 18, 82 18, 82 36 C82 54, 62 56, 60 66 C58 78, 82 82, 82 68" fill="none" stroke="rgba(59,59,59,0.22)" stroke-width="18" stroke-linecap="round"/>
  <path d="M18 32 C18 18, 82 18, 82 36 C82 54, 62 56, 60 66" fill="none" stroke="#3b3b3b" stroke-width="2.2" stroke-linecap="round"/>
  <path d="${svgPenLine(44, 15, 44, 33, 1)}" stroke="#3b3b3b" stroke-width="3" stroke-dasharray="3 3"/>
  <path d="${svgPenLine(20, 32, 36, 26, 2)}" stroke="#1d4ed8" stroke-width="3" stroke-dasharray="4 4"/>
  <path d="${svgPenLine(36, 26, 56, 24, 3)}" stroke="#1d4ed8" stroke-width="3"/>
  <circle cx="56" cy="24" r="4" fill="#1d4ed8"/>
  <path d="${svgPenLine(22, 36, 40, 34, 4)}" stroke="#d32f2f" stroke-width="3" stroke-dasharray="4 4"/>
  <circle cx="40" cy="34" r="4" fill="#d32f2f"/>
  <circle cx="72" cy="27" r="3" fill="none" stroke="#1d4ed8" stroke-width="2"/>
  <circle cx="72" cy="36" r="3" fill="none" stroke="#1d4ed8" stroke-width="2"/>
  <path d="${svgPenLine(69, 43, 75, 49, 5)}" stroke="#d32f2f" stroke-width="2.2"/>
  <path d="${svgPenLine(75, 43, 69, 49, 6)}" stroke="#d32f2f" stroke-width="2.2"/>
`;

const crashText = (c: number) => (c === 0 ? 'crash = out' : `crash = -${c} turn${c > 1 ? 's' : ''}`);

const game: GameDef<PRState, PRAction, PRView, PRSettings> = {
  id: 'paper-racing',
  name: 'Paper Racing',
  blurb: 'Vector race on graph paper with momentum, skids, and tight corners.',
  rules: [
    'On your turn, your momentum carries you forward by your current velocity, plus up to ±1 step on each axis (9 choices).',
    'The move you pick becomes your new velocity—build speed on straights, brake early before corners!',
    'Every segment must stay strictly inside the track lines, and two cars cannot end on the same grid point.',
    'If all 9 choices crash, you crash: either lose turns and restart at zero speed, or you are out of the race.',
    'Pass the sector checkpoints and be the first across the finish line (ties break by distance past the line).',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 80,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${TRACK_META[s.track].name} · ${s.laps} lap${s.laps > 1 ? 's' : ''} · ${crashText(s.crashTurns)}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Track',
          TRACK_IDS.map((id) => ({ value: id, text: TRACK_META[id].name, sub: TRACK_META[id].sub })),
          () => get().track,
          (track) => set({ ...get(), track }),
          { disabled },
        ),
        segmented(
          'Laps',
          LAPS_OPTIONS.map((n) => ({ value: n, text: `${n} ${n === 1 ? 'Lap' : 'Laps'}` })),
          () => get().laps,
          (laps) => set({ ...get(), laps }),
          { disabled },
        ),
        segmented(
          'On crash',
          CRASH_OPTIONS.map((o) => ({ value: o.value, text: o.text })),
          () => get().crashTurns,
          (crashTurns) => set({ ...get(), crashTurns }),
          { disabled },
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
