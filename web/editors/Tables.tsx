import { useMemo, useState, type ClipboardEvent } from 'react';
import { ChartColumn, ChartLine, ChevronLeft, ChevronRight, Plus, Table2 } from 'lucide-react';
import { Invalid, parseResult, Toolbar, type ViewProps } from './common.js';
import { parseGrid, printGrid, tableFor } from './data.js';
import { binaryDataUrl, calculator, columnName } from './formula.js';

function visibleLines(value: string) {
  return value.split(/\r\n?|\n/, 5).length;
}

function Pages({
  count,
  start,
  size,
  change,
}: {
  count: number;
  start: number;
  size: number;
  change: (n: number) => void;
}) {
  if (count <= size) return null;
  return (
    <>
      <button title="Previous rows" disabled={start === 0} onClick={() => change(Math.max(0, start - size))}>
        <ChevronLeft size={15} />
      </button>
      <span>
        {start + 1}–{Math.min(start + size, count)} of {count}
      </span>
      <button title="Next rows" disabled={start + size >= count} onClick={() => change(start + size)}>
        <ChevronRight size={15} />
      </button>
    </>
  );
}

export function Sheets({ artifact, onChange, readOnly }: ViewProps) {
  const [name, setName] = useState(artifact.entry);
  const [rowStart, setRowStart] = useState(0);
  const [active, setActive] = useState([0, 0]);
  const [focus, setFocus] = useState('');
  const [error, setError] = useState('');
  const tabs = [
    artifact.entry,
    ...Object.keys(artifact.files).filter((f) => f !== artifact.entry && /\.(csv|tsv)$/i.test(f)),
  ];
  const file = tabs.includes(name) ? name : artifact.entry;
  const delimiter = /\.tsv$/i.test(file) ? '\t' : ',';
  const content = artifact.files[file];
  function open(tab: string) {
    setName(tab);
    setRowStart(0);
    setActive([0, 0]);
    setError('');
    setFocus('');
  }
  function addTab() {
    let i = tabs.length + 1;
    while (Object.hasOwn(artifact.files, 'Sheet ' + i + '.csv')) i++;
    const tab = 'Sheet ' + i + '.csv';
    onChange({ ...artifact.files, [tab]: ',,,\n,,,\n,,,' });
    open(tab);
  }
  const parsed = useMemo(
    () =>
      parseResult(() => {
        if (binaryDataUrl.test(content))
          throw Error('Select a plain text CSV or TSV file. This file is Base64 encoded.');
        return parseGrid(content, delimiter);
      }),
    [content, delimiter],
  );
  const rows = parsed.value;
  const compute = useMemo(() => calculator(rows ?? [], file, artifact.files), [rows, file, artifact.files]);
  const width = rows?.reduce((n, r) => Math.max(n, r.length), 0) ?? 0;
  const [r, c] = active;
  const cell = columnName(c) + (r + 1);
  const selected = rows?.[r]?.[c] ?? '';
  const offset = rows && rowStart < rows.length ? rowStart : 0;
  const pageSize = Math.max(10, Math.min(80, Math.floor(2000 / width)));
  function save(next: string[][]) {
    if (next.length > 10000 || next.some((row) => row.length > 256)) {
      setError('Sheets support 10,000 rows and 256 columns.');
      return;
    }
    const output = printGrid(next, delimiter);
    if (binaryDataUrl.test(output)) {
      setError('A sheet cannot start with a binary data URL.');
      return;
    }
    if (output.length > 2_000_000) {
      setError('A sheet can contain up to 2M characters.');
      return;
    }
    setError('');
    onChange({ ...artifact.files, [file]: output });
  }
  function insert(row: number, col: number, values: string[][]) {
    if (!rows || readOnly) return;
    const next = rows.slice();
    values.forEach((data, i) => {
      const line = [...(next[row + i] ?? [])];
      while (line.length < col) line.push('');
      data.forEach((value, j) => {
        line[col + j] = value;
      });
      next[row + i] = line;
    });
    save(next);
  }
  function paste(event: ClipboardEvent, row: number, col: number) {
    const value = event.clipboardData.getData('text/plain');
    if (!value.includes('\t')) return;
    event.preventDefault();
    try {
      insert(row, col, parseGrid(value, '\t'));
    } catch {
      setError('Paste a tab-separated table of up to 10,000 rows and 256 columns.');
    }
  }
  return (
    <>
      {rows && (
        <Toolbar>
          {!readOnly && (
            <>
              <button
                disabled={rows.length >= 10000}
                onClick={() => {
                  save([...rows, Array(width).fill('')]);
                  setRowStart(Math.floor(rows.length / pageSize) * pageSize);
                  setActive([rows.length, 0]);
                }}
              >
                <Plus size={15} /> Row
              </button>
              <button
                disabled={width >= 256}
                onClick={() => {
                  const next = rows.slice();
                  next[0] = [...next[0], ...Array(width - next[0].length + 1).fill('')];
                  save(next);
                }}
              >
                <Plus size={15} /> Column
              </button>
            </>
          )}
          <span>
            {rows.length} × {width}
          </span>
          <div className="uts-end" />
          <Pages count={rows.length} start={offset} size={pageSize} change={setRowStart} />
        </Toolbar>
      )}
      {!readOnly && rows && (
        <label className="uts-formula">
          <b>{cell}</b>
          <i>ƒx</i>
          <textarea
            rows={visibleLines(selected)}
            value={selected}
            aria-label="Formula"
            placeholder="Type text or a formula like =SUM('Sales.csv'!B2:B5)"
            onChange={(e) => insert(r, c, [[e.target.value]])}
          />
        </label>
      )}
      {error && (
        <div role="alert" className="uts-invalid">
          {error}
        </div>
      )}
      {parsed.error && <Invalid reason={parsed.error} />}
      {rows && (
        <div className="uts-scroll">
          <table className="uts-table uts-cells">
            <thead>
              <tr>
                <th />
                <>
                  {Array.from({ length: width }, (_, i) => (
                    <th key={i}>{columnName(i)}</th>
                  ))}
                </>
              </tr>
            </thead>
            <tbody>
              {rows.slice(offset, offset + pageSize).map((row, ii) => {
                const i = ii + offset;
                return (
                  <tr key={i}>
                    <th>{i + 1}</th>
                    {Array.from({ length: width }, (_, j) => {
                      const label = columnName(j) + (i + 1);
                      const raw = row[j] ?? '';
                      const result = compute(i, j);
                      const shown =
                        typeof result === 'number' ? Number(result.toPrecision(12)).toString() : result;
                      const value = focus === label ? raw : shown;
                      return (
                        <td key={j} data-number={!!shown && Number.isFinite(Number(shown))}>
                          {readOnly ? (
                            <span>{shown}</span>
                          ) : (
                            <textarea
                              rows={visibleLines(value)}
                              spellCheck={false}
                              aria-label={label}
                              title={raw.startsWith('=') ? raw : 'Shift+Enter for a line break'}
                              value={value}
                              onChange={(e) => insert(i, j, [[e.target.value]])}
                              onPaste={(e) => paste(e, i, j)}
                              onFocus={() => {
                                setActive([i, j]);
                                setFocus(label);
                              }}
                              onBlur={() => setFocus('')}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  const next = e.currentTarget.closest('tr')?.nextElementSibling;
                                  (next?.querySelectorAll('textarea')[j] ?? e.currentTarget).focus();
                                }
                              }}
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Toolbar>
        {tabs.map((tab) => (
          <button key={tab} title={tab} aria-pressed={tab === file} onClick={() => open(tab)}>
            {tab.replace(/\.(csv|tsv)$/i, '')}
          </button>
        ))}
        {!readOnly && (
          <button title="Add sheet" onClick={addTab}>
            <Plus size={15} /> Sheet
          </button>
        )}
      </Toolbar>
    </>
  );
}

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
function chartLabel(value: string) {
  return value.length > 20 ? value.slice(0, 19) + '…' : value;
}

function Chart({ values, labels, line }: { values: number[]; labels: string[]; line: boolean }) {
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const step = 720 / values.length;
  const point = (value: number) => 205 - ((value - min) / (max - min || 1)) * 175;
  return (
    <svg viewBox="0 0 830 250" className="uts-chart" aria-label="Filtered data chart" role="img">
      {[0, 0.5, 1].map((ratio) => {
        const value = min + (max - min) * ratio;
        return (
          <g key={ratio}>
            <text x={68} y={point(value) + 4} fontSize={12} textAnchor="end" fill="currentColor">
              {numberFormat.format(value)}
            </text>
            <line x1={78} x2={798} y1={point(value)} y2={point(value)} stroke="currentColor" opacity=".12" />
          </g>
        );
      })}
      {line && (
        <polyline
          fill="none"
          stroke="#208573"
          strokeWidth="3"
          points={values.map((value, i) => 78 + step * (i + 0.5) + ',' + point(value)).join(' ')}
        />
      )}
      {values.map((value, i) => {
        const x = 78 + step * (i + 0.5);
        const y = point(value);
        const w = Math.min(step * 0.67, 75);
        return (
          <g key={i}>
            <title>
              {labels[i]} · {numberFormat.format(value)}
            </title>
            {line ? (
              <circle cx={x} cy={y} r={4} fill="#208573" />
            ) : (
              <rect
                x={x - w / 2}
                width={w}
                rx={Math.min(5, w / 3)}
                height={Math.abs(point(0) - y)}
                y={Math.min(y, point(0))}
                fill={value < 0 ? '#bc7153' : '#208573'}
              />
            )}
            {values.length <= 8 && (
              <text
                x={x}
                y={y + (value >= 0 ? -9 : 15)}
                fontSize={12}
                textAnchor="middle"
                fill="currentColor"
              >
                {numberFormat.format(value)}
              </text>
            )}
            {i % Math.ceil(values.length / 8) === 0 && (
              <text x={x} y={238} fontSize={12} textAnchor="middle" fill="currentColor">
                {chartLabel(labels[i]).slice(0, 12)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function Dashboard({ artifact, text }: ViewProps) {
  const [metric, setMetric] = useState(-1);
  const [label, setLabel] = useState(0);
  const [term, setTerm] = useState('');
  const [line, setLine] = useState(false);
  const [start, setStart] = useState(0);
  const [sort, setSort] = useState<{ index: number; dir: number }>();
  const parsed = useMemo(() => parseResult(() => tableFor(artifact.entry, text)), [artifact.entry, text]);
  if (!parsed.value) return <Invalid reason={parsed.error} />;
  const [headers, ...rows] = parsed.value;
  const indices = headers
    .map((_, i) => i)
    .filter(
      (i) =>
        rows.some((row) => row[i].trim()) &&
        rows.every((row) => !row[i].trim() || Number.isFinite(Number(row[i]))),
    );
  const active = indices.includes(metric) ? metric : indices.at(-1);
  const group = label < headers.length ? label : 0;
  const q = term.toLowerCase().trim();
  const filtered = q ? rows.filter((row) => row.some((cell) => cell.toLowerCase().includes(q))) : rows;
  if (sort && sort.index < headers.length)
    filtered.sort(
      (a, b) =>
        sort.dir *
        (indices.includes(sort.index)
          ? Number(a[sort.index]) - Number(b[sort.index])
          : a[sort.index].localeCompare(b[sort.index])),
    );
  const offset = start < filtered.length ? start : 0;
  const page = filtered.slice(offset, offset + 30);
  const amounts =
    active !== undefined
      ? filtered.filter((row) => row[active].trim()).map((row) => Number(row[active]))
      : [];
  const total = amounts.reduce((n, v) => n + v, 0);
  return (
    <>
      <Toolbar>
        <input
          aria-label="Filter dashboard"
          type="search"
          placeholder="Filter rows…"
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setStart(0);
          }}
        />
        {active !== undefined && (
          <>
            <label>
              Label
              <select value={group} onChange={(e) => setLabel(Number(e.target.value))}>
                {headers.map((name, i) => (
                  <option key={i} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Metric
              <select value={active} onChange={(e) => setMetric(Number(e.target.value))}>
                {indices.map((i) => (
                  <option key={i} value={i}>
                    {headers[i]}
                  </option>
                ))}
              </select>
            </label>
            <button title="Bar chart" aria-pressed={!line} onClick={() => setLine(false)}>
              <ChartColumn size={16} />
            </button>
            <button title="Line chart" aria-pressed={line} onClick={() => setLine(true)}>
              <ChartLine size={16} />
            </button>
          </>
        )}
      </Toolbar>
      <div className="uts-scroll">
        <div className="uts-dashboard">
          {active !== undefined && filtered.length > 0 && (
            <>
              <div className="uts-metrics">
                {[
                  ['Rows', filtered.length],
                  ['Total', total],
                  ['Average', amounts.length ? total / amounts.length : 0],
                  ['Peak', amounts.length ? Math.max(...amounts) : 0],
                ].map(([name, value]) => (
                  <div key={name}>
                    <span>{name}</span>
                    <strong>{numberFormat.format(Number(value))}</strong>
                  </div>
                ))}
              </div>
              <section>
                <b>
                  {headers[active]} by {headers[group]}
                </b>
                <Chart
                  values={page.map((row) => Number(row[active]))}
                  labels={page.map((row) => row[group])}
                  line={line}
                />
              </section>
            </>
          )}
          <section>
            <Toolbar>
              <Table2 size={16} />
              <b>{artifact.entry}</b>
              <span>{filtered.length} rows</span>
              <div className="uts-end" />
              <Pages count={filtered.length} start={offset} size={30} change={setStart} />
            </Toolbar>
            {filtered.length === 0 ? (
              <p>No matching rows.</p>
            ) : (
              <div className="uts-table-wrap">
                <table className="uts-table">
                  <thead>
                    <tr>
                      {headers.map((header, i) => (
                        <th key={i}>
                          <button
                            onClick={() => {
                              setSort({ index: i, dir: sort?.index === i ? -sort.dir : 1 });
                              setStart(0);
                            }}
                          >
                            {header}
                            {sort?.index === i ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {page.map((row, i) => (
                      <tr key={i}>
                        {row.map((value, j) => (
                          <td key={j}>{value}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
