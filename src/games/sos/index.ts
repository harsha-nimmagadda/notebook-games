import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  SIZES,
  TURN_SECS,
  engine,
  parseSettings,
  type SOSAction,
  type SOSSettings,
  type SOSState,
  type SOSView,
} from './engine';
import { createUI } from './ui';

const icon = `
  <path d="${svgPenLine(18, 38, 82, 38, 1)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <path d="${svgPenLine(18, 62, 82, 62, 2)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <path d="${svgPenLine(38, 18, 38, 82, 3)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <path d="${svgPenLine(62, 18, 62, 82, 4)}" stroke="rgba(59,59,59,0.35)" stroke-width="2.5"/>
  <text x="28" y="55" font-family="'Patrick Hand', cursive" font-size="28" font-weight="bold" fill="#1d4ed8" text-anchor="middle">S</text>
  <text x="50" y="55" font-family="'Patrick Hand', cursive" font-size="28" font-weight="bold" fill="#1d4ed8" text-anchor="middle">O</text>
  <text x="72" y="55" font-family="'Patrick Hand', cursive" font-size="28" font-weight="bold" fill="#1d4ed8" text-anchor="middle">S</text>
  <path d="${svgPenLine(16, 50, 84, 50, 5)}" stroke="#d32f2f" stroke-width="4"/>
`;

const game: GameDef<SOSState, SOSAction, SOSView, SOSSettings> = {
  id: 'sos',
  name: 'SOS',
  blurb: 'Write S or O. Form S-O-S in any direction to score and move again.',
  rules: [
    'Take turns writing an S or an O in any empty grid cell.',
    'Form an S-O-S in any direction (across, down, or diagonal) to score 1 point.',
    'Scoring an SOS grants an extra turn (when enabled).',
    'One letter can complete multiple SOS lines at once.',
    'When the grid is full, whoever scored the most SOS points wins.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 20,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.size}×${s.size} grid${s.extraTurn ? '' : ' · no extra turn'}${s.turnSec ? ` · ${s.turnSec}s` : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Grid size',
          SIZES.map((n) => ({ value: n, text: `${n}×${n}` })),
          () => get().size,
          (n) => set({ ...get(), size: n }),
          { disabled },
        ),
        toggle(
          'Extra turn after scoring',
          () => get().extraTurn,
          (v) => set({ ...get(), extraTurn: v }),
          { disabled, hint: 'Scoring an SOS grants another move' },
        ),
        segmented(
          'Time per move',
          TURN_SECS.map((t) => ({ value: t, text: t === 0 ? 'Off' : `${t}s` })),
          () => get().turnSec,
          (t) => set({ ...get(), turnSec: t }),
          { disabled },
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
