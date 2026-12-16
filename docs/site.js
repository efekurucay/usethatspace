// @ts-check
// The demo uses only these built-in examples and keeps changes in this tab.
const deck = [
  '<span class="coast">Pacific<br>Light</span>',
  '<span class="chapter">01 / COLOR STUDY<strong>Borrow the palette<br>of the coast.</strong><i></i></span>',
  '<span class="chapter closing">02 / ART DIRECTION<strong>Let the horizon<br>lead the eye.</strong></span>',
];
const metrics = [
  [
    'Active users',
    '12,480',
    '24%',
    'M0 84 15 78 26 80 40 69 52 71 63 62 78 66 92 54 106 55 125 35 143 40 156 33 172 41 190 23 204 26 219 13 231 16 248 3',
  ],
  [
    'Signups',
    '2,103',
    '18%',
    'M0 90 18 68 31 72 52 51 71 64 83 49 102 54 122 28 140 47 161 44 180 26 191 31 206 11 222 29 248 3',
  ],
  [
    'Page views',
    '36,402',
    '42%',
    'M0 85 22 82 32 73 43 80 66 61 87 67 98 72 119 50 137 40 149 52 163 36 180 40 195 30 213 31 228 18 248 3',
  ],
];
function graph(index = 0) {
  const [metric, total, delta, line] = metrics[index];
  return `<span class="metric">${metric}<strong>${total}<small>↗ ${delta}</small></strong>
    <svg viewBox="0 0 248 108" aria-hidden="true">
      <path d="M0 26H248M0 55H248M0 84H248" stroke="#145549" opacity=".16" stroke-width="1" stroke-dasharray="3 5"/>
      <path d="${line} V100H0Z" stroke="none" fill="#45ca9670"/>
      <path d="${line}" stroke="#087c60" stroke-width="3"/>
      <circle cx="248" cy="3" r="5" fill="#087c60" stroke="#edfff4" stroke-width="2"/>
    </svg></span>`;
}
const board = `<svg class="sketch" viewBox="0 0 300 170" role="img" aria-label="Sketch an idea, build a prototype, then test it. Loop back to the sketch.">
  <g stroke-width="2">
    <path fill="#ffe274" d="m20 48 72-11 7 55-72 9z"/><path fill="#ffba92" d="m113 97 70-3 2 50-70 3z"/>
    <path fill="#d2bdff" d="m209 38 71 10-9 57-70-10z"/>
    <path d="M61 108q12 20 45 17m-10-8 11 8-11 7M194 126q26 1 38-16m-12 1 12-3-1 12M197 57Q149 14 104 50m5-12-6 12 13 1"/>
    <path d="m143 57 5 11 12-2-10 8 6 12-12-8-11 9 5-13-10-6 11 1Z" fill="#fff"/>
  </g>
  <g text-anchor="middle" stroke="none" fill="#292124" font-family="Caveat" font-size="23" font-weight="600">
    <text transform="translate(59 76) rotate(-7)">Sketch</text><text x="149" y="128">Build</text>
    <text transform="translate(240 80) rotate(7)">Test!</text>
  </g></svg>`;
function orbit(count = 39) {
  return `<svg class="orbit" viewBox="0 0 300 170" role="img" aria-label="Orbital pattern with ${count} rings">
    ${Array.from({ length: count }, (_, i) => `<ellipse transform="rotate(${(i * 160) / count - 80} 150 85)" cx="150" cy="85" rx="${54 + i * 0.5}" ry="27"/>`).join('')}
  </svg>`;
}
const swatches = ['#E55337', '#FFBE64', '#F3EADD', '#183A33', '#91B9CA'];
const colors = `<span class="palette">Forma<span>${swatches.map((color) => `<i style="background:${color}"></i>`).join('')}</span></span>`;
const trails = ['Forest', 'Coast', 'City'];
let choice = -1;
function poll() {
  return `<span class="poll">Where to next?${trails.map((name, i) => `<span>${choice === i ? '●' : '○'} &nbsp; ${name}</span>`).join('')}</span>`;
}
/** @typedef {{ name: string, type: string, space: string, favorite: boolean, recent?: boolean,
 * draw: (index?: number) => string, options?: string[] }} Sample */
/** @type {Sample[]} */
const samples = [
  {
    recent: true,
    name: 'Pacific Light',
    type: 'Slides',
    space: 'Studio',
    favorite: true,
    draw: (i = 0) => deck[i],
    options: ['Slide 1', 'Slide 2', 'Slide 3'],
  },
  {
    recent: true,
    name: 'Audience',
    type: 'Dashboard',
    space: 'Product',
    favorite: false,
    draw: graph,
    options: metrics.map((m) => m[0]),
  },
  {
    recent: true,
    name: 'Design sprint',
    type: 'Whiteboard',
    space: 'Studio',
    favorite: false,
    draw: () => board,
  },
  { name: 'Orbit generator', type: 'Web app', space: 'Personal', favorite: true, draw: orbit },
  { name: 'Forma colors', type: 'Design system', space: 'Studio', favorite: false, draw: () => colors },
  { name: 'Weekend trip', type: 'Poll', space: 'Personal', favorite: false, draw: poll, options: trails },
];
/**
 * @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {string} [suffix]
 * @param {ParentNode} [root]
 */
function get(tag, suffix = '', root = document) {
  const element = root.querySelector(tag + suffix);
  if (!element) throw new Error('Missing site element: ' + tag + suffix);
  return /** @type {HTMLElementTagNameMap[T]} */ (element);
}
const app = get('div', '.app');
const items = get('div', '.items');
const empty = get('div', '.empty');
const search = get('input', '[type=search]');
const filter = get('select');
const filters = get('aside').querySelectorAll('button');
const dialog = get('dialog');
const stage = get('div', '.stage');
const controls = get('div', '.controls');
const favorite = get('button', '.favorite');

function renderLibrary() {
  const scope = filter.value;
  get('h2', '.scope').textContent = scope;
  for (const button of filters) button.setAttribute('aria-pressed', String(button.dataset.filter === scope));
  const query = search.value.toLowerCase().trim();
  const matching = samples.filter((sample) => {
    const { space, name, type, favorite } = sample;
    return (
      (scope === 'Library' ||
        (scope === 'Recent' && sample.recent) ||
        scope === space ||
        (scope === 'Favorites' && favorite)) &&
      [name, type, space].join(' ').toLowerCase().includes(query)
    );
  });
  empty.hidden = matching.length > 0;
  items.hidden = !matching.length;
  get('span', '', empty).textContent = query ? 'No matching artifacts.' : 'Star an artifact to save it here.';
  items.replaceChildren(
    ...matching.map((sample) => {
      const button = document.createElement('button');
      button.className = 'item';
      button.innerHTML = `<span aria-hidden="true" class="cover">${sample.draw()}</span>
      <span class="item-label"><b>${sample.name}</b><small>${sample.type} &nbsp;·&nbsp; ${sample.space}</small></span><span class="open" aria-hidden="true"><svg><use href="#external"/></svg></span>`;
      button.onclick = () => openSample(sample, button);
      return button;
    }),
  );
}
function switchFilter(value = 'Library') {
  filter.value = value;
  search.value = '';
  renderLibrary();
}
for (const button of filters) button.onclick = () => switchFilter(button.dataset.filter);
get('button', '', empty).onclick = () => {
  switchFilter('Library');
  search.focus();
};
search.oninput = renderLibrary;
filter.onchange = () => switchFilter(filter.value);
const views = get('div', '.views').querySelectorAll('button');
views.forEach(
  (button, index) =>
    (button.onclick = () => {
      items.classList.toggle('list', index === 1);
      views.forEach((b) => b.setAttribute('aria-pressed', String(button === b)));
    }),
);

/**
 * @param {Sample} sample
 * @param {HTMLButtonElement} trigger
 */
function openSample(sample, trigger) {
  get('small', '', dialog).textContent = sample.type + ' · Demo';
  get('h2', '#viewer-title').textContent = sample.name;
  favorite.setAttribute('aria-pressed', String(sample.favorite));
  favorite.onclick = () => {
    sample.favorite = !sample.favorite;
    favorite.setAttribute('aria-pressed', String(sample.favorite));
  };
  controls.replaceChildren();
  function draw(index = 0) {
    stage.innerHTML = sample.draw(index);
    controls
      .querySelectorAll('button')
      .forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  }
  if (sample.options) {
    if (sample.draw === poll) controls.append('Your vote stays in this tab.');
    sample.options.forEach((option, i) => {
      const button = document.createElement('button');
      button.textContent = option;
      button.onclick = () => {
        if (sample.draw === poll) choice = i;
        draw(i);
        if (sample.draw === poll) get('span', '.cover', trigger).innerHTML = poll();
      };
      controls.append(button);
    });
    draw(sample.draw === poll ? choice : 0);
  } else if (sample.draw === orbit) {
    controls.innerHTML =
      '<label>Rings <input type="range" min="3" max="64" value="39"><output></output></label>';
    const slider = get('input', '', controls);
    const change = () => {
      draw(slider.valueAsNumber);
      get('output', '', controls).value = slider.value;
    };
    slider.oninput = change;
    change();
  } else if (sample.type === 'Design system') {
    draw(0);
    for (const color of swatches) {
      const button = document.createElement('button');
      button.className = 'color';
      button.style.setProperty('--swatch', color);
      button.textContent = color;
      button.setAttribute('aria-label', 'Copy ' + color);
      button.onclick = () => copyText(color, button);
      controls.append(button);
    }
  } else {
    draw(0);
    controls.textContent = 'Sketch → Build → Test → Repeat';
  }
  dialog.onclose = () => {
    if (filter.value === 'Favorites' && !sample.favorite) {
      renderLibrary();
      search.focus({ preventScroll: true });
    }
  };
  dialog.showModal();
}
get('button', '.exit').onclick = () => dialog.close();
dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
    dialog.close();
});
renderLibrary();
app.hidden = false;

const menu = get('button', '.menu');
const mast = get('header', '.mast');
/** @param {boolean} open */
function toggleMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  mast.classList.toggle('expanded', open);
}
menu.onclick = () => toggleMenu(!mast.classList.contains('expanded'));
document.addEventListener('click', (event) => {
  if (!event.composedPath().includes(menu)) toggleMenu(false);
});
mast.addEventListener('focusout', (event) => {
  if (event.relatedTarget instanceof Node && !mast.contains(event.relatedTarget)) toggleMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && mast.classList.contains('expanded')) {
    toggleMenu(false);
    menu.focus();
  }
});
/**
 * @param {string} value
 * @param {HTMLElement} label
 * @param {HTMLElement} [fallback]
 */
async function copyText(value, label, fallback = label) {
  const initial = label.textContent;
  if (initial === 'Copied') return;
  try {
    await navigator.clipboard.writeText(value);
    label.textContent = 'Copied';
    setTimeout(() => (label.textContent = initial), 1800);
  } catch {
    window.getSelection()?.selectAllChildren(fallback);
  }
}
for (const step of document.querySelectorAll('.timeline li')) {
  const text = step.querySelector('blockquote');
  if (!text) continue;
  const button = get('button', '.copy', step);
  button.onclick = () => copyText(text.innerText.trim(), get('span', '', button), text);
}
