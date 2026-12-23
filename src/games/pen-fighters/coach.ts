/** Three hint cards on first open, reopenable with "?". */
const COACH_KEY = 'nb.pens.coach';
const COACH = [
  'Drag back from your pen and let go to flick. Slide back to the start to cancel.',
  'Grab near an end of your pen to add SPIN: great for whipping rivals.',
  'Knock the others off the desk, and don’t fall off yourself!',
];

function seen(): boolean {
  try {
    return localStorage.getItem(COACH_KEY) === '1';
  } catch {
    return false;
  }
}

function remember(): void {
  try {
    localStorage.setItem(COACH_KEY, '1');
  } catch {
    /* private mode */
  }
}

export function addCoach(wrap: HTMLElement): void {
  const card = document.createElement('div');
  card.className = 'pf-coach';
  card.hidden = true;
  const help = document.createElement('button');
  help.type = 'button';
  help.className = 'pf-help';
  help.textContent = '?';
  help.setAttribute('aria-label', 'How to play: show hints');

  const close = () => {
    card.hidden = true;
    remember();
  };
  const button = (text: string, onClick: () => void, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = text;
    b.onclick = onClick;
    return b;
  };
  const show = (i: number) => {
    const text = document.createElement('div');
    text.textContent = COACH[i]!;
    const row = document.createElement('div');
    row.className = 'pf-coach-row';
    const count = document.createElement('span');
    count.textContent = `${i + 1} / ${COACH.length}`;
    const last = i + 1 === COACH.length;
    row.append(count, button('Skip', close), button(last ? 'Got it' : 'Next', () => (last ? close() : show(i + 1)), 'primary'));
    card.replaceChildren(text, row);
    card.hidden = false;
  };

  help.onclick = () => show(0);
  wrap.append(card, help);
  if (!seen()) show(0);
}
