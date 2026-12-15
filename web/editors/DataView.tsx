import { useMemo, useState } from 'react';
import { Download, PanelLeft } from 'lucide-react';
import { convertData, readData } from './data.js';
import { downloadFile, Invalid, parseResult, Source, Toolbar, type ViewProps } from './common.js';

function Branch({ name, value, depth = 0 }: { name: string; value: unknown; depth?: number }) {
  const [shown, setShown] = useState(50);
  const [expanded, setExpanded] = useState(depth === 0 || (depth === 1 && name === '0'));
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    const count = entries.length;
    const label = Array.isArray(value) ? '[' + count + ']' : '{' + count + '}';
    if (depth >= 32) return <div>{name} · Nested further than 32 levels</div>;
    return (
      <details open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>
          {name} <small>{label}</small>
        </summary>
        {expanded && (
          <div>
            {entries.slice(0, shown).map(([key, child]) => (
              <Branch key={key} name={key} value={child} depth={depth + 1} />
            ))}
            {count > shown && <button onClick={() => setShown(shown + 50)}>Show more</button>}
          </div>
        )}
      </details>
    );
  }
  return (
    <div className="uts-leaf">
      {name} <span data-type={typeof value}>{JSON.stringify(value)}</span>
    </div>
  );
}

export default function DataView({ text, write, artifact, readOnly }: ViewProps) {
  const [editing, setEditing] = useState(!readOnly);
  const [error, setError] = useState<unknown>();
  const [format, setFormat] = useState<'json' | 'yaml' | 'csv'>('json');
  const data = useMemo(() => parseResult(() => readData(artifact.entry, text)), [artifact.entry, text]);
  return (
    <>
      <Toolbar>
        {!readOnly && (
          <button aria-pressed={editing} onClick={() => setEditing(!editing)}>
            <PanelLeft size={15} /> {editing ? 'Hide editor' : 'Edit data'}
          </button>
        )}
        <b>{artifact.entry}</b>
        <span>{data.error ? 'Parse error' : 'Valid'}</span>
        <select
          className="uts-end"
          aria-label="Export format"
          value={format}
          onChange={(e) => {
            setFormat(e.target.value as typeof format);
            setError(undefined);
          }}
        >
          <option value="json">JSON</option>
          <option value="yaml">YAML</option>
          <option value="csv">CSV</option>
        </select>
        <button
          disabled={!!data.error}
          onClick={() => {
            try {
              downloadFile('data.' + format, convertData(artifact.entry, text, format));
              setError(undefined);
            } catch (reason) {
              setError(reason);
            }
          }}
        >
          <Download size={15} /> Export
        </button>
      </Toolbar>
      {!!error && <Invalid reason={error} />}
      <div className="uts-split">
        {editing && !readOnly && (
          <Source
            label="Data source"
            text={text}
            write={(value) => {
              setError(undefined);
              write(value);
            }}
          />
        )}
        <div className="uts-scroll uts-tree">
          {data.error ? <Invalid reason={data.error} /> : <Branch name="root" value={data.value} />}
        </div>
      </div>
    </>
  );
}
