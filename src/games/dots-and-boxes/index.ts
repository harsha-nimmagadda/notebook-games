import '@fontsource/caveat/700.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, SIZES, TURN_SECS, engine, parseSettings, type DBAction, type DBSettings, type DBState, type DBView } from './engine';
import { createUI } from './ui';

const dots = [20, 50, 80].flatMap((y) => [20, 50, 80].map((x) => `<circle cx="${x}" cy="${y}" r="4" fill="#3b3b3b" stroke="none"/>`)).join('');
const icon = `
  <path d="M22 22h56v56h-56z" fill="none" stroke="none"/>
  <path d="M24 24 L46 46 M30 22 L22 30 M40 22 L22 40 M48 24 L24 48 M48 34 L34 48 M48 44 L44 48" stroke="rgba(29,78,216,.45)" stroke-width="2.4"/>
  <path d="${svgPenLine(20, 20, 50, 20, 1)}" stroke="#1d4ed8" stroke-width="4"/>
  <path d="${svgPenLine(20, 20, 20, 50, 2)}" stroke="#d32f2f" stroke-width="4"/>
  <path d="${svgPenLine(50, 20, 50, 50, 3)}" stroke="#1d4ed8" stroke-width="4"/>
  <path d="${svgPenLine(20, 50, 50, 50, 4)}" stroke="#1d4ed8" stroke-width="4"/>
  <path d="${svgPenLine(50, 50, 80, 50, 5)}" stroke="#d32f2f" stroke-width="4"/>
  <path d="${svgPenLine(80, 50, 80, 80, 6)}" stroke="#1d4ed8" stroke-width="4"/>
  <path d="${svgPenLine(50, 20, 80, 20, 7)}" stroke="#d32f2f" stroke-width="4"/>
  ${dots}`;

const sizeText = (s: DBSettings) => `${s.cols}×${s.rows}`;

const game: GameDef<DBState, DBAction, DBView, DBSettings> = {
  id: 'dots-and-boxes',
  name: 'Dots and Boxes',
  blurb: 'Join the dots, close the boxes, steal the chains.',
  rules: [
    'Take turns drawing one line between two neighbouring dots (across or down): swipe from a dot to the next one. With a mouse you can also click the gap.',
    'Draw the fourth side of a box and it is yours: your letter goes in it and you move again.',
    'Watch out: drawing the third side of a box hands it to the next player.',
    'When every box is closed, whoever owns the most boxes wins.',
    'Tip: near the end, leaving the last two boxes of a long chain to your opponent can win you the next chain.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 10,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${sizeText(s)} boxes${s.turnSec ? ` · ${s.turnSec}s per move` : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented(
          'Board (boxes)',
          SIZES.map((n) => ({ value: n, text: `${n}×${n}` })),
          () => (get().cols === get().rows ? get().cols : (-1 as number)),
          (n) => set({ ...get(), cols: n, rows: n }),
          { disabled },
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
