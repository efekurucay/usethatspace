import type { Draft, Kind } from '../../src/model.js';

function template(title: string, entry: string, text: string) {
  return { title, entry, files: { [entry]: text } };
}

export const reactStarter = template(
  'Counter',
  'App.tsx',
  `import { useState } from 'react';

export default function Counter() {
  const [count, setCount] = useState<number>(0);
  const [version, setVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function sync(save: boolean) {
    setBusy(true);
    try {
      const storage = window.space.storage;
      const data = save && version !== null
        ? await storage.write({ count }, version)
        : await storage.read();
      if (data.version > 0 && (!Number.isSafeInteger(data.value?.count) || Object.keys(data.value).length !== 1))
        throw new Error('This app already has different data. Use a new artifact for the counter.');
      setCount(data.value?.count ?? 0);
      setVersion(data.version);
      setMessage(save ? 'Count saved.' : 'Count loaded.');
    } catch (error) {
      setVersion(null);
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ font: '16px system-ui', textAlign: 'center', marginTop: '12vh' }}>
      <p>React playground</p>
      <h1 style={{ fontSize: 64, margin: '12px 0' }}>{count}</h1>
      <button disabled={busy} style={{ font: 'inherit', padding: '8px 20px' }}
        onClick={() => { setCount(count + 1); setMessage(''); }}>Add one</button>
      {window.space.canUseServices && (
        <p>
          <button disabled={busy} onClick={() => sync(false)}>Load saved count</button>{' '}
          <button disabled={busy || version === null} onClick={() => sync(true)}>Save count</button>
        </p>
      )}
      <p role="status">{message}</p>
    </main>
  );
}
`,
);

function meeting() {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  const dates: string[] = [];
  while (dates.length < 3) {
    date.setDate(date.getDate() + 1);
    if (date.getDay() === 0 || date.getDay() === 6) continue;
    dates.push(
      [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-'),
    );
  }
  return {
    type: 'availability',
    question: 'When can we meet?',
    dates,
    start: '09:00',
    end: '12:00',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    duration: 45,
  };
}

export const templates: Record<Kind, Pick<Draft, 'title' | 'entry' | 'files'>> = {
  poll: template(
    'Team poll',
    'responses.json',
    JSON.stringify(
      {
        type: 'poll',
        question: 'What should we explore next?',
        options: ['New features', 'Usability', 'Performance'],
        multiple: false,
      },
      null,
      2,
    ),
  ),
  get availability() {
    return template('Team meeting', 'responses.json', JSON.stringify(meeting(), null, 2));
  },
  html: template(
    'Field notes',
    'index.html',
    `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Field notes</title>
<style>
  body{margin:0;background:#f9f6ed;color:#1e352d;font:16px/1.5 system-ui}
  main{max-width:720px;margin:12vh auto;padding:32px}
  small{letter-spacing:.18em}h1{font:normal clamp(48px,9vw,104px)/.95 Georgia;margin:32px 0}
  button{font:inherit;padding:12px 22px;background:#1e352d;color:white;border:0;border-radius:30px;cursor:pointer}
</style>
<main>
  <small>FIELD NOTES &nbsp; / &nbsp; 01</small>
  <h1>A place to<br>grow ideas.</h1>
  <p id="note">Try swapping the headline or styling this page.</p>
  <button id="next">Next prompt →</button>
</main>
<script>
  const notes=['What do you want to explore?', 'What would change your mind?', 'What could you try today?'];
  let index=0;
  document.getElementById('next').onclick=()=>{document.getElementById('note').textContent=notes[index++ % notes.length]};
</script>
</html>`,
  ),
  docs: template(
    'Project brief',
    'brief.md',
    `# Project brief

Use this page to align on who the work serves and how to tell if it helps.

## The question

What slows people down when they return to an unfinished project?

## Research plan

- [ ] Observe a handoff
- [ ] Identify missing context
- [ ] Test a smaller workflow

## Evidence

| Source | What to look for |
| --- | --- |
| Interview | Decisions people repeat |
| Prototype | Time to resume work |

> Keep assumptions separate from observations.
`,
  ),
  slides: template(
    'From idea to field test',
    'slides.md',
    `# From idea to field test

A short guide to learning from a prototype

---

# 01 / Choose one question

Which part of the workflow takes the longest?

- Observe the work
- Write down where people pause
- Check your interpretation

---

# 02 / Build the smallest test

Make one change, repeat the task and compare the results.

---

# Next steps

Share the evidence. Decide what to keep.
`,
  ),
  dashboard: template(
    'Studio overview',
    'activity.csv',
    `Month,Projects,Hours,Revenue
January,4,142,9400
February,5,153,11400
March,4,138,10400
April,7,195,14600
May,6,184,13400
June,8,210,16900`,
  ),
  sheets: template(
    'Project budget',
    'Budget.csv',
    `Item,Rate,Units,Total
Research,100,8,=B2*C2
Design,120,14,=B3*C3
Build,150,24,=B4*C4
Total,,,=SUM(D2:D4)`,
  ),
  mindmap: template(
    'Launch map',
    'outline.md',
    `# Launch
- Discover
  - Interviews
  - Positioning
- Build
  - Prototype
  - Field test
- Share
  - Release notes
  - Demo`,
  ),
  data: template(
    'Field observations',
    'observations.json',
    JSON.stringify(
      [
        { station: 'Forest', temperature: 16.4, shaded: true },
        { station: 'Meadow', temperature: 19.2, shaded: false },
        { station: 'Lake', temperature: 17.9, shaded: false },
      ],
      null,
      2,
    ),
  ),
  'design-system': template(
    'Alpine identity',
    'tokens.json',
    JSON.stringify(
      {
        colors: { ink: '#0f3937', surface: '#faf6e9', accent: '#126857', highlight: '#ffcf84' },
        radius: 12,
        spacing: 20,
        font: 'serif',
      },
      null,
      2,
    ),
  ),
  whiteboard: template('Discovery workshop', 'board.excalidraw', workshop()),
  design: template(
    'Studio home',
    'design.json',
    JSON.stringify(
      [
        { type: 'rect', x: 0, y: 0, width: 1024, height: 600, color: '#faf6e9' },
        {
          type: 'text',
          x: 56,
          y: 42,
          width: 320,
          height: 40,
          size: 22,
          text: 'Alpine Studio',
          color: '#1f4341',
        },
        {
          type: 'text',
          x: 56,
          y: 180,
          width: 490,
          height: 156,
          size: 56,
          text: 'Made for the\nmountains.',
          color: '#1f4341',
        },
        {
          type: 'rect',
          x: 56,
          y: 394,
          width: 210,
          height: 56,
          size: 18,
          color: '#1f4341',
          text: 'Explore the range',
        },
        { type: 'ellipse', x: 602, y: 98, width: 350, height: 350, color: '#ffcf84' },
        { type: 'diamond', x: 450, y: 320, width: 570, height: 560, color: '#73ac9d' },
        { type: 'diamond', x: 585, y: 250, width: 715, height: 850, color: '#126857' },
        { type: 'diamond', x: 402, y: 444, width: 565, height: 423, color: '#1f4341' },
      ],
      null,
      2,
    ),
  ),
};

function workshop() {
  const notes = [
    { id: 'observe', color: '#ffec99', text: 'What do we\nknow?' },
    { id: 'test', color: '#a5d8ff', text: 'What can we\ntest?' },
    { id: 'measure', color: '#b2f2bb', text: 'How will we\nknow?' },
  ];
  const elements: Record<string, unknown>[] = [];
  notes.forEach(({ id, color, text }, i) => {
    const x = i * 320;
    const label = id + '-text';
    const boundElements = [{ type: 'text', id: label }];
    if (i) boundElements.push({ type: 'arrow', id: 'step-' + i });
    if (i + 1 < notes.length) boundElements.push({ type: 'arrow', id: 'step-' + (i + 1) });
    elements.push(
      {
        type: 'rectangle',
        id,
        x,
        y: 0,
        width: 220,
        height: 158,
        backgroundColor: color,
        fillStyle: 'solid',
        strokeColor: '#343a40',
        strokeWidth: 1.5,
        roughness: 1,
        roundness: { type: 3 },
        boundElements,
      },
      {
        type: 'text',
        id: label,
        x: x + 10,
        y: 49,
        width: 200,
        height: 60,
        strokeColor: '#212529',
        fontFamily: 5,
        fontSize: 24,
        lineHeight: 1.25,
        text,
        originalText: text,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: id,
      },
    );
    if (i + 1 < notes.length) {
      elements.push({
        type: 'arrow',
        id: 'step-' + (i + 1),
        x: x + 234,
        y: 79,
        width: 72,
        height: 0,
        strokeColor: '#495057',
        points: [
          [0, 0],
          [72, 0],
        ],
        endArrowhead: 'arrow',
        startBinding: { elementId: id, focus: 0, gap: 14 },
        endBinding: { elementId: notes[i + 1].id, focus: 0, gap: 14 },
      });
    }
  });
  return JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: 'Use That Space',
      elements: elements.map((element, i) => ({ ...element, version: 1, seed: 100 + i })),
      appState: { viewBackgroundColor: '#ffffff' },
      files: {},
    },
    null,
    2,
  );
}
