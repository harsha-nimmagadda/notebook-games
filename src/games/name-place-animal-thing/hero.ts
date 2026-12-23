/** Title art: a typed quiz sheet on a clipboard, one answer filled in and graded. */
export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'npat-hero';
  const rows = ['Name', 'Place', 'Animal', 'Thing']
    .map(
      (label, i) => `<text x="24" y="${62 + i * 17}" font-family="'Special Elite',monospace" font-size="8.5" fill="#222">${label}</text>
    <line x1="56" y1="${64 + i * 17}" x2="114" y2="${64 + i * 17}" stroke="#7d93b8"/>`,
    )
    .join('');
  el.innerHTML = `<svg viewBox="0 0 140 140" width="100%" height="100%" aria-hidden="true">
    <rect x="10" y="12" width="120" height="124" rx="8" fill="#a9784e" stroke="#5b3b20" stroke-width="2"/>
    <rect x="18" y="22" width="104" height="106" fill="#fffef9"/>
    <rect x="50" y="6" width="40" height="18" rx="4" fill="#b9c0c9" stroke="#50565f" stroke-width="1.5"/>
    <circle cx="70" cy="9" r="5" fill="none" stroke="#50565f" stroke-width="2.5"/>
    <text x="24" y="41" font-family="'Special Elite',monospace" font-size="11" fill="#222">POP QUIZ</text>
    <g transform="rotate(-6 105 38)">
      <rect x="95" y="27" width="21" height="22" rx="3" fill="none" stroke="#b3261e" stroke-width="2.2"/>
      <text x="105.5" y="44" text-anchor="middle" font-family="'Permanent Marker',cursive" font-size="17" fill="#b3261e">B</text>
    </g>
    ${rows}
    <g font-family="Kalam,cursive" font-size="11" fill="#1b3fb6"><text x="59" y="61">Bharat</text><text x="59" y="78">Berlin</text><text x="59" y="95">Bear</text></g>
    <path d="M97 57l4 5 9-11" fill="none" stroke="#d62828" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M104 68l3 7 8 .5-6 5 2 8-7-4.500-7 4.500 2-8-6-5 8-.5z" fill="#f7c948" stroke="#8a6400" stroke-width="1"/>
  </svg>`;
  return el;
}
