import '@fontsource/caveat/700.css';
import './theme.css';
import { svgPenLine } from '../../paper/pen';
import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, SIZES, TURN_SECS, engine, parseSettings, type DBAction, type DBSettings, type DBState, type DBView } from './engine';
import { renderResults } from './results';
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

/** Title panel: a small drawn board on graph paper. */
function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'db-hero';
  const grid = Array.from({ length: 13 }, (_, i) => `<path d="M${i * 10 + 5} 5V125M5 ${i * 10 + 5}H125" stroke="rgba(70,120,200,.28)" stroke-width="1"/>`).join('');
  const P = [25, 65, 105];
  const dotsSvg = P.flatMap((y) => P.map((x) => `<circle cx="${x}" cy="${y}" r="4.5" fill="#26262e"/>`)).join('');
  el.innerHTML = `<svg viewBox="0 0 130 130" width="100%" height="100%" aria-hidden="true">
    <rect x="3" y="3" width="124" height="124" rx="2" fill="#fbf8ee" stroke="rgba(120,100,60,.35)"/>${grid}
    <path d="M26 27 L64 26 L65 64 L26 65 Z" fill="#7dd3fc" opacity=".6"/>
    <text x="45" y="55" text-anchor="middle" font-family="Caveat, cursive" font-weight="700" font-size="34" fill="#1d4ed8">H</text>
    <path d="${svgPenLine(25, 25, 65, 25, 1)}" stroke="#1d4ed8" stroke-width="3.4" fill="none"/>
    <path d="${svgPenLine(25, 25, 25, 65, 2)}" stroke="#1d4ed8" stroke-width="3.4" fill="none"/>
    <path d="${svgPenLine(65, 25, 65, 65, 3)}" stroke="#1d4ed8" stroke-width="3.4" fill="none"/>
    <path d="${svgPenLine(25, 65, 65, 65, 4)}" stroke="#1d4ed8" stroke-width="3.4" fill="none"/>
    <path d="${svgPenLine(65, 25, 105, 25, 5)}" stroke="#d32f2f" stroke-width="3.4" fill="none"/>
    <path d="${svgPenLine(105, 25, 105, 65, 6)}" stroke="#d32f2f" stroke-width="3.4" fill="none"/>
    <path d="${svgPenLine(65, 65, 65, 105, 7)}" stroke="#d32f2f" stroke-width="3.4" fill="none"/>
    ${dotsSvg}</svg>`;
  return el;
}

const sizeText =(s: DBSettings) => `${s.cols}×${s.rows}`;

const game: GameDef<DBState, DBAction, DBView, DBSettings> = {
  id: 'dots-and-boxes',
  name: 'Dots and Boxes',
  blurb: 'Join the dots, close the boxes, steal the chains.',
  rules: [
    'Take turns drawing one line between two neighbouring dots (across or down): swipe from a dot to the next one. With a mouse you can also click the gap.',
    'Draw the fourth side of a box and it is yours: your letter goes in it and you move again.',
    'Watch out: drawing the third side of a box hands it to the next player.',
    'When every box is closed, whoever owns the most boxes wins.',
    'Hints: tap the ? in the corner of the board to see the three quick tips again.',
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
  renderHero,
  renderResults,
};

export default game;
