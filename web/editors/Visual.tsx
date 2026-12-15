import { useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Circle,
  Copy,
  Diamond,
  Download,
  MousePointer2,
  PenLine,
  Square,
  StickyNote,
  Trash2,
  Type,
} from 'lucide-react';
import { contrast, parseShapes, parseTheme, type Shape } from './shapes.js';
import { downloadFile, Invalid, parseResult, Toolbar, type ViewProps } from './common.js';

export function DesignSystem({ readOnly, text, write }: ViewProps) {
  const result = parseResult(() => parseTheme(text));
  if (!result.value) return <Invalid reason={result.error} />;
  const tokens = result.value;
  const { colors, font, spacing, radius } = tokens;
  const update = (changes: Partial<typeof tokens>) =>
    write(JSON.stringify({ ...tokens, ...changes }, null, 2));
  function css() {
    const fields = { ...colors, spacing: spacing + 'px', radius: radius + 'px', font };
    return (
      ':root {\n' +
      Object.entries(fields)
        .map(([key, value]) => '  --' + key + ': ' + value + ';')
        .join('\n') +
      '\n}\n'
    );
  }
  return (
    <div className="uts-scroll">
      <div className="uts-theme">
        <Toolbar>
          <b>Colors</b>
          <button className="uts-end" onClick={() => downloadFile('tokens.css', css())}>
            <Download size={15} /> Export CSS
          </button>
        </Toolbar>
        <div className="uts-swatches">
          {Object.entries(colors).map(([key, value]) => (
            <label key={key}>
              <span style={{ backgroundColor: value }}>
                {!readOnly && (
                  <input
                    type="color"
                    aria-label={key + ' color'}
                    value={value}
                    onChange={(e) => update({ colors: { ...colors, [key]: e.target.value } })}
                  />
                )}
              </span>
              <b>{key}</b>
              <code>{value}</code>
            </label>
          ))}
        </div>
        <Toolbar>
          <label>
            Type{' '}
            <select
              aria-label="Font family"
              disabled={readOnly}
              value={font}
              onChange={(e) => update({ font: e.target.value as typeof font })}
            >
              <option value="serif">Serif</option>
              <option value="sans-serif">Sans serif</option>
              <option value="monospace">Monospace</option>
            </select>
          </label>
          {(['spacing', 'radius'] as const).map((key) => (
            <label key={key}>
              {key === 'radius' ? 'Radius' : 'Spacing'}
              <input
                type="range"
                disabled={readOnly}
                min="0"
                max="64"
                value={tokens[key]}
                onChange={(e) => update({ [key]: Number(e.target.value) })}
              />
              {tokens[key]}px
            </label>
          ))}
        </Toolbar>
        <div
          className="uts-type-sample"
          style={{
            backgroundColor: colors.surface,
            fontFamily: font,
            color: colors.ink,
            gap: spacing,
            borderRadius: radius,
          }}
        >
          <strong>Alpine journal</strong>
          <p>Notes from the trails, valleys and forests of the high country.</p>
          <div>
            <span style={{ backgroundColor: colors.accent, borderRadius: radius, color: colors.surface }}>
              Read journal
            </span>
            <span style={{ backgroundColor: colors.highlight, borderRadius: radius }}>Field notes</span>
          </div>
        </div>
        <div className="uts-ratios">
          <b>Contrast</b>
          {(
            [
              ['ink', 'surface'],
              ['surface', 'accent'],
              ['ink', 'highlight'],
            ] as const
          ).map(([a, b]) => (
            <span key={b}>
              {a} on {b} <b>{contrast(colors[a], colors[b]).toFixed(2)}:1</b>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const items = [
  ['note', 'Note', StickyNote],
  ['text', 'Text', Type],
  ['rect', 'Rectangle', Square],
  ['ellipse', 'Ellipse', Circle],
  ['diamond', 'Diamond', Diamond],
  ['arrow', 'Arrow', ArrowRight],
] as const;

function Vector({ shape }: { shape: Shape }) {
  const { width: w, height: h, type, color, text = '', size = 22 } = shape;
  if (type === 'pen')
    return (
      <polyline
        points={shape.points?.map((p) => p.join(',')).join(' ')}
        stroke={color}
        strokeWidth={4}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
    );
  if (type === 'arrow')
    return (
      <>
        <line x1="0" y1="0" x2={w} y2={h} stroke={color} strokeWidth={4} />
        <path
          transform={`translate(${w} ${h}) rotate(${(Math.atan2(h, w) * 180) / Math.PI})`}
          d="M0 0 L-15 -7 L-15 7 Z"
          fill={color}
        />
      </>
    );
  const lines = text.split('\n');
  const ink =
    type === 'text' ? color : contrast('#ffffff', color) > contrast('#1d2730', color) ? '#ffffff' : '#1d2730';
  return (
    <>
      {type === 'ellipse' ? (
        <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill={color} />
      ) : type === 'diamond' ? (
        <polygon points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`} fill={color} />
      ) : (
        type !== 'text' && <rect width={w} height={h} rx={type === 'note' ? 4 : 10} fill={color} />
      )}
      {type === 'note' && <path d={`M${w - 24} ${h} l24 -24 h-24 Z`} fill="#000" opacity=".08" />}
      <text
        fill={ink}
        textAnchor={type === 'text' ? 'start' : 'middle'}
        fontFamily="system-ui, sans-serif"
        fontSize={size}
        fontWeight={type === 'text' ? 650 : 500}
      >
        {lines.map((line, i) => (
          <tspan
            key={i}
            x={type === 'text' ? 0 : w / 2}
            y={h / 2 + (i - (lines.length - 1) / 2) * size * 1.15 + size * 0.32}
          >
            {line}
          </tspan>
        ))}
      </text>
    </>
  );
}

type Gesture = { origin: number[]; index: number; shape: Shape; pen: boolean };

export function Canvas({ text, write, readOnly, artifact }: ViewProps) {
  const [current, setCurrent] = useState(-1);
  const [pen, setPen] = useState(false);
  const [drag, setDrag] = useState<Gesture | null>(null);
  const [penColor, setPenColor] = useState('#263246');
  const [exportError, setExportError] = useState(false);
  const art = useRef<SVGSVGElement>(null);
  const board = artifact.kind === 'whiteboard';
  const result = useMemo(() => parseResult(() => parseShapes(text)), [text]);
  if (!result.value) return <Invalid reason={result.error} />;
  const shapes = result.value;
  const selected = !readOnly && !pen ? shapes[current] : undefined;
  const apply = (next: Shape[]) => write(JSON.stringify(next, null, 2));
  const patch = (fields: Partial<Shape>) =>
    apply(shapes.map((s, i) => (i === current ? { ...s, ...fields } : s)));
  function add(shape: Shape) {
    setCurrent(shapes.length);
    setPen(false);
    apply([...shapes, shape]);
  }
  function addShape(type: Shape['type']) {
    const offset = (shapes.length % 8) * 15;
    const label = type === 'note' ? 'New note' : type === 'text' ? 'New text' : undefined;
    add({
      type,
      x: 340 + offset,
      y: 200 + offset,
      width: 185,
      height: type === 'arrow' ? 0 : 125,
      text: label,
      color: type === 'text' || type === 'arrow' ? '#263246' : type === 'note' ? '#ffe9ac' : '#b1c6ff',
    });
  }
  function reorder(to: number) {
    const next = shapes.slice();
    next.splice(to, 0, ...next.splice(current, 1));
    apply(next);
    setCurrent(to);
  }
  function point(e: PointerEvent<SVGSVGElement>) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse());
    return [Math.round(p.x), Math.round(p.y)];
  }
  function start(e: PointerEvent<SVGSVGElement>) {
    if (readOnly || e.button !== 0) return;
    const origin = point(e);
    if (pen && shapes.length < 300) {
      setDrag({
        index: shapes.length,
        origin,
        pen: true,
        shape: {
          type: 'pen',
          x: origin[0],
          y: origin[1],
          width: 0,
          height: 0,
          color: penColor,
          points: [[0, 0]],
        },
      });
    } else {
      const index = (e.target as Element).closest('[data-layer]')?.getAttribute('data-layer');
      if (!index) {
        setCurrent(-1);
        return;
      }
      setDrag({ index: Number(index), origin, pen: false, shape: shapes[Number(index)] });
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function motion(e: PointerEvent<SVGSVGElement>) {
    if (!drag || readOnly) return;
    const [px, py] = point(e);
    const dx = px - drag.origin[0],
      dy = py - drag.origin[1];
    const shape = { ...drag.shape };
    if (drag.pen) {
      if (shape.points!.length >= 1500) return;
      const x = Math.max(-4096, Math.min(4096, dx)),
        y = Math.max(-4096, Math.min(4096, dy));
      shape.points = [...shape.points!, [x, y]];
      shape.width = Math.max(shape.width, x);
      shape.height = Math.max(shape.height, y);
    } else {
      shape.x = Math.min(1020, Math.max(-1024, shapes[drag.index].x + dx));
      shape.y = Math.min(596, Math.max(-600, shapes[drag.index].y + dy));
    }
    setDrag({ ...drag, shape });
  }
  async function download(format: 'svg' | 'png') {
    setExportError(false);
    const clone = art.current!.cloneNode(true) as SVGSVGElement;
    clone.querySelector('[data-overlay]')?.remove();
    clone.setAttribute('width', '1024');
    clone.setAttribute('height', '600');
    const svg = new XMLSerializer().serializeToString(clone);
    const vector = new Blob([svg], { type: 'image/svg+xml' });
    if (format === 'svg') return downloadFile('artboard.svg', vector);
    const url = URL.createObjectURL(vector);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 2048;
      canvas.height = 1200;
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => (blob ? downloadFile('artboard.png', blob) : setExportError(true)));
    } catch {
      setExportError(true);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scene = shapes.slice();
  if (drag) scene[drag.index] = drag.shape;
  return (
    <>
      <Toolbar>
        {!readOnly && (
          <>
            <button aria-pressed={!pen} title="Select and move" onClick={() => setPen(false)}>
              <MousePointer2 size={16} />
            </button>
            {items.map(([type, label, Icon]) => (
              <button
                key={type}
                disabled={shapes.length >= 300}
                title={'Add ' + label}
                onClick={() => addShape(type)}
              >
                <Icon size={16} />
                {type === 'note' || type === 'text' ? label : null}
              </button>
            ))}
            <button
              title="Freehand"
              disabled={shapes.length >= 300}
              aria-pressed={pen}
              onClick={() => setPen(!pen)}
            >
              <PenLine size={16} />
            </button>
            {pen && (
              <input
                type="color"
                aria-label="Pen color"
                value={penColor}
                onChange={(e) => setPenColor(e.target.value)}
              />
            )}
            {!pen && (
              <select aria-label="Layer" value={current} onChange={(e) => setCurrent(Number(e.target.value))}>
                <option value={-1}>{shapes.length} layers</option>
                {shapes.map((shape, i) => (
                  <option value={i} key={i}>
                    {i + 1}. {shape.text || shape.type}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
        <button className="uts-end" onClick={() => void download('svg')}>
          <Download size={15} /> SVG
        </button>
        <button onClick={() => void download('png')}>
          <Download size={15} /> PNG
        </button>
      </Toolbar>
      {exportError && <Invalid reason={Error('Unable to export this canvas as PNG. Try SVG instead.')} />}
      <div className="uts-split">
        <div className="uts-stage uts-grid">
          <svg
            ref={art}
            viewBox="0 0 1024 600"
            role="img"
            aria-label={artifact.title}
            className={
              'uts-canvas' +
              (board ? '' : ' uts-artboard') +
              (readOnly ? '' : ' is-editable') +
              (pen ? ' is-pen' : '')
            }
            onPointerDown={start}
            onPointerMove={motion}
            onPointerCancel={() => setDrag(null)}
            onPointerUp={() => {
              if (drag && !readOnly) {
                const initial = shapes[drag.index];
                if (!drag.pen) setCurrent(drag.index);
                if (drag.pen || initial.x !== drag.shape.x || initial.y !== drag.shape.y) apply(scene);
              }
              setDrag(null);
            }}
          >
            {!board && <rect width="1024" height="600" fill="#fff" />}
            {scene.map((s, i) => (
              <g key={i} transform={`translate(${s.x} ${s.y})`} data-layer={i}>
                <Vector shape={s} />
              </g>
            ))}
            {selected && (
              <rect
                data-overlay=""
                x={scene[current].x + Math.min(0, selected.width) - 5}
                y={scene[current].y + Math.min(0, selected.height) - 5}
                width={Math.abs(selected.width) + 10}
                height={Math.abs(selected.height) + 10}
                fill="none"
                stroke="#374edf"
                pointerEvents="none"
                strokeDasharray="5 4"
                strokeWidth={2}
              />
            )}
          </svg>
        </div>
        {selected && (
          <aside className="uts-properties">
            <Toolbar>
              <b>{selected.type}</b>
              <button
                title="Bring forward"
                className="uts-end"
                disabled={current === shapes.length - 1}
                onClick={() => reorder(current + 1)}
              >
                <ArrowUp size={15} />
              </button>
              <button title="Send backward" disabled={current === 0} onClick={() => reorder(current - 1)}>
                <ArrowDown size={15} />
              </button>
            </Toolbar>
            {selected.type !== 'pen' && selected.type !== 'arrow' && (
              <>
                <label>
                  Label
                  <textarea
                    maxLength={1000}
                    value={selected.text ?? ''}
                    onChange={(e) => patch({ text: e.target.value })}
                  />
                </label>
                <label>
                  Type size{' '}
                  <input
                    type="range"
                    min={8}
                    max={120}
                    value={selected.size ?? 22}
                    onChange={(e) => patch({ size: Number(e.target.value) })}
                  />
                </label>
              </>
            )}
            <label>
              Color{' '}
              <input type="color" value={selected.color} onChange={(e) => patch({ color: e.target.value })} />
            </label>
            <div className="uts-coordinates">
              {(['x', 'y', 'width', 'height'] as const).map((key) => {
                const min = key === 'x' || key === 'y' || selected.type === 'arrow' ? -4096 : 1;
                if (selected.type === 'pen' && min === 1) return null;
                return (
                  <label key={key}>
                    {key}
                    <input
                      type="number"
                      min={min}
                      max={4096}
                      value={selected[key]}
                      onChange={(e) =>
                        patch({ [key]: Math.max(min, Math.min(4096, Number(e.target.value))) })
                      }
                    />
                  </label>
                );
              })}
            </div>
            <Toolbar>
              <button
                title="Duplicate layer"
                disabled={shapes.length >= 300}
                onClick={() =>
                  add({ ...selected, x: Math.min(1020, selected.x + 20), y: Math.min(596, selected.y + 20) })
                }
              >
                <Copy size={15} />
              </button>
              <button
                onClick={() => {
                  apply(shapes.filter((_, i) => i !== current));
                  setCurrent(-1);
                }}
              >
                <Trash2 size={15} /> Delete
              </button>
            </Toolbar>
          </aside>
        )}
      </div>
    </>
  );
}
