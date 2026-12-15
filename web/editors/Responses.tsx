import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CalendarDays, Check, Clock, ListChecks, Plus, X } from 'lucide-react';
import { readForm, slots, type Form, type Results } from '../../src/responses.js';
import { Invalid, parseResult, type ViewProps } from './common.js';
import './responses.css';

type Availability = Extract<Form, { type: 'availability' }>;
type BallotProps = {
  form: Form;
  results?: Results;
  choices: number[];
  onChange?: (choices: number[]) => void;
  disabled?: boolean;
};

function toggle(choices: number[], index: number) {
  return choices.includes(index)
    ? choices.filter((i) => i !== index)
    : [...choices, index].sort((a, b) => a - b);
}

export function Ballot({ form, choices, results, onChange, disabled }: BallotProps) {
  const group = useId();
  return (
    <section className="uts-ballot" aria-labelledby={group}>
      <h3 id={group}>{form.question}</h3>
      <div className="uts-ballot-meta">
        {form.type === 'poll'
          ? form.multiple
            ? 'Multiple choices'
            : 'Single choice'
          : form.duration + ' min meeting'}
        {results && ' · ' + results.total + (results.total === 1 ? ' response' : ' responses')}
      </div>
      {form.type === 'poll' ? (
        <div className="uts-poll-options">
          {form.options.map((option, i) => {
            const count = results?.counts[i] ?? 0;
            const percent = results?.total ? Math.round((count * 100) / results.total) : 0;
            const selected = choices.includes(i);
            return (
              <label className="uts-poll-option" key={i} data-selected={selected}>
                {results && <i aria-hidden style={{ width: percent + '%' }} />}
                {onChange ? (
                  <input
                    type={form.multiple ? 'checkbox' : 'radio'}
                    name={group}
                    aria-label={option}
                    disabled={disabled}
                    checked={selected}
                    onChange={() => onChange(form.multiple ? toggle(choices, i) : [i])}
                  />
                ) : selected ? (
                  <Check size={16} aria-label="Your choice" />
                ) : null}
                <span>{option}</span>
                {results && (
                  <strong>
                    {count} · {percent}%
                  </strong>
                )}
              </label>
            );
          })}
        </div>
      ) : (
        <Schedule form={form} choices={choices} results={results} onChange={onChange} disabled={disabled} />
      )}
    </section>
  );
}

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = Intl.supportedValuesOf('timeZone');

function Zone({
  zone,
  change,
  organizer,
}: {
  zone: string;
  change: (value: string) => void;
  organizer?: string;
}) {
  const options = organizer ? [localZone, organizer, 'UTC'] : ['UTC', ...zones, zone];
  return (
    <select
      aria-label={organizer ? 'Display time zone' : 'Time zone'}
      value={zone}
      onChange={(e) => change(e.target.value)}
    >
      {[...new Set(options)].map((name) => (
        <option key={name} value={name}>
          {name.replaceAll('_', ' ')}
        </option>
      ))}
    </select>
  );
}

// Keep the organizer's slot indexes even when the viewer sees a different calendar day.
function calendar(form: Availability, zone: string) {
  const times = slots(form).map((iso) => new Date(iso));
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
  const offset = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  });
  const columns = new Map<string, Map<string, number>>();
  const rows = new Map<string, string>();
  let latest = '';
  times.forEach((t, i) => {
    const day = date.format(t);
    const column = columns.get(day) ?? new Map<string, number>();
    const time = clock.format(t);
    // Keep a repeated hour after the first one so dragging selects consecutive instants.
    const repeated = column.size > 0 && time <= latest;
    const key = repeated ? latest + ' ' + time : time;
    if (!repeated) latest = time;
    column.set(key, i);
    columns.set(day, column);
    rows.set(key, repeated ? offset.format(t) : time);
  });
  function windowLabel(start: Date) {
    const end = new Date(start.getTime() + form.duration * 60000);
    const finalDay = date.format(start) === date.format(end) ? '' : date.format(end) + ' ';
    return date.format(start) + ' · ' + offset.format(start) + ' – ' + finalDay + offset.format(end);
  }
  return {
    columns: [...columns],
    rows: [...rows].sort(([a], [b]) => a.localeCompare(b)),
    times,
    windowLabel,
  };
}

function navigate(event: KeyboardEvent<HTMLTableElement>) {
  if (!(event.target instanceof HTMLButtonElement)) return;
  const x = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
  const y = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
  if (!x && !y) return;
  event.preventDefault();
  const cell = event.target.closest('td')!;
  let col = cell.cellIndex;
  let row = cell.closest('tr')!.rowIndex;
  // The viewer's date and time zone can leave some rows with no slot in a column.
  for (;;) {
    row += y;
    col += x;
    const next = event.currentTarget.rows[row]?.cells[col];
    if (!next) return;
    const button = next.querySelector('button');
    if (button) return button.focus();
  }
}

function Schedule({ form, choices, onChange, disabled, results }: BallotProps & { form: Availability }) {
  const [zone, setZone] = useState(localZone);
  const [focused, setFocused] = useState(0);
  const { columns, rows, times, windowLabel } = useMemo(() => calendar(form, zone), [form, zone]);
  const drag = useRef<{ anchor: number; day: string; initial: number[]; moved: boolean } | null>(null);
  const selected = new Set(choices);
  const most = results && Math.max(...results.best);
  const best = results && most && most > 0 ? times[results.best.indexOf(most)] : undefined;
  return (
    <div className="uts-schedule">
      <div className="uts-schedule-header">
        <Zone zone={zone} organizer={form.timeZone} change={setZone} />
        {onChange && !disabled && <span>{choices.length * 15} min selected</span>}
      </div>
      {results && results.total > 0 && (
        <div className="uts-best">
          <Clock size={16} />
          {best ? (
            <span>
              <b>
                Best time · {most} of {results.total} available
              </b>
              {windowLabel(best)}
            </span>
          ) : (
            'No one is available for the full meeting yet.'
          )}
        </div>
      )}
      {onChange && !disabled && (
        <span className="quiet">
          Mark 15-minute blocks. Click, drag within a day or use arrow keys and Space.
        </span>
      )}
      <div className="uts-time-grid">
        <table
          aria-label={'Availability in ' + zone}
          onKeyDown={navigate}
          onPointerLeave={() => {
            drag.current = null;
          }}
        >
          <thead>
            <tr>
              <th scope="col">Time</th>
              {columns.map(([day]) => (
                <th key={day} scope="col">
                  <span>{day.split(',')[0]}</span>
                  {day.split(',')[1]}
                  <small>{day.split(',')[2]}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([key, row]) => (
              <tr key={key}>
                <th scope="row">{row}</th>
                {columns.map(([day, column]) => {
                  const i = column.get(key);
                  if (i === undefined) return <td key={day} />;
                  const count = results?.counts[i] ?? 0;
                  const fraction = results?.total ? count / results.total : 0;
                  const label = day + ' ' + row + (results ? ' · ' + count + ' available' : '');
                  const style = {
                    backgroundColor: 'rgba(8,106,112,' + (0.07 + 0.93 * fraction) + ')',
                    color: fraction > 0.58 ? 'white' : '#123b3b',
                  };
                  const content = (
                    <>
                      {selected.has(i) && <Check size={14} strokeWidth={3} />}
                      {results && count}
                    </>
                  );
                  return (
                    <td key={day} data-selected={selected.has(i)}>
                      {onChange ? (
                        <button
                          type="button"
                          aria-label={label}
                          aria-pressed={selected.has(i)}
                          tabIndex={i === (focused < times.length ? focused : 0) ? 0 : -1}
                          onFocus={() => setFocused(i)}
                          title={label}
                          disabled={disabled}
                          style={style}
                          onClick={(e) => {
                            if (e.detail === 0 || !drag.current?.moved) onChange(toggle(choices, i));
                          }}
                          onPointerDown={(e) => {
                            drag.current =
                              e.pointerType === 'mouse' && e.button === 0
                                ? { day, anchor: i, initial: choices, moved: false }
                                : null;
                          }}
                          onPointerEnter={(e) => {
                            const start = drag.current;
                            if (
                              disabled ||
                              e.pointerType !== 'mouse' ||
                              e.buttons !== 1 ||
                              !start ||
                              start.day !== day
                            )
                              return;
                            start.moved = true;
                            const range = new Set(start.initial);
                            const remove = range.has(start.anchor);
                            for (const slot of column.values()) {
                              if (slot < Math.min(i, start.anchor) || slot > Math.max(i, start.anchor))
                                continue;
                              if (remove) range.delete(slot);
                              else range.add(slot);
                            }
                            onChange([...range].sort((a, b) => a - b));
                          }}
                        >
                          {content}
                        </button>
                      ) : (
                        <span title={label} style={style}>
                          {content}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {results && <span className="quiet">Each cell counts people available for those 15 minutes.</span>}
    </div>
  );
}

function MeetingSettings({ form, change }: { form: Availability; change: (next: Form) => void }) {
  const [date, setDate] = useState('');
  return (
    <>
      <label className="field">
        Time zone
        <Zone zone={form.timeZone} change={(timeZone) => change({ ...form, timeZone })} />
      </label>
      <div className="field">
        Dates
        <div className="uts-dates">
          {form.dates.map((day) => (
            <button
              type="button"
              key={day}
              aria-label={'Remove ' + day}
              disabled={form.dates.length === 1}
              onClick={() => change({ ...form, dates: form.dates.filter((d) => d !== day) })}
            >
              {new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
                timeZone: 'UTC',
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
              <X size={13} />
            </button>
          ))}
        </div>
        {form.dates.length < 14 && (
          <div className="uts-form-row">
            <input
              type="date"
              aria-label="New date"
              min="1970-01-01"
              max="9999-12-31"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <button
              type="button"
              disabled={!date || date < '1970-01-01' || date.length !== 10 || form.dates.includes(date)}
              onClick={() => {
                change({ ...form, dates: [...form.dates, date].sort() });
                setDate('');
              }}
            >
              <Plus size={14} />
              Add date
            </button>
          </div>
        )}
      </div>
      <div className="uts-form-row">
        {(['start', 'end'] as const).map((key) => (
          <label key={key} className="field">
            {key === 'start' ? 'Start' : 'End'}
            <input
              type="time"
              step={900}
              max="23:45"
              value={form[key]}
              onChange={(e) => change({ ...form, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <label className="field">
        Meeting length
        <select
          aria-label="Meeting length"
          value={form.duration}
          onChange={(e) => change({ ...form, duration: Number(e.target.value) })}
        >
          {Array.from({ length: 16 }, (_, i) => (
            <option key={i} value={(i + 1) * 15}>
              {(i + 1) * 15} minutes
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function PollSettings({
  form,
  change,
}: {
  form: Extract<Form, { type: 'poll' }>;
  change: (next: Form) => void;
}) {
  function add(group: HTMLElement) {
    let index = form.options.length + 1;
    const labels = form.options.map((option) => option.trim().toLowerCase());
    while (labels.includes('choice ' + index)) index++;
    change({ ...form, options: [...form.options, 'Choice ' + index] });
    requestAnimationFrame(() => group.querySelectorAll('input')[form.options.length]?.select());
  }
  return (
    <>
      <label className="uts-multiple">
        <input
          type="checkbox"
          checked={form.multiple}
          onChange={(e) => change({ ...form, multiple: e.target.checked })}
        />
        Allow multiple choices
      </label>
      <div className="field">
        Options
        {form.options.map((option, i) => (
          <div className="uts-form-row" key={i}>
            <input
              aria-label={'Option ' + (i + 1)}
              value={option}
              placeholder={'Option ' + (i + 1)}
              maxLength={120}
              onChange={(e) => change({ ...form, options: form.options.with(i, e.target.value) })}
            />
            <button
              type="button"
              aria-label={'Remove option ' + (i + 1)}
              disabled={form.options.length <= 2}
              onClick={() => change({ ...form, options: form.options.filter((_, j) => i !== j) })}
            >
              <X size={15} />
            </button>
          </div>
        ))}
        {form.options.length < 20 && (
          <button type="button" onClick={(e) => add(e.currentTarget.parentElement!)}>
            <Plus size={15} /> Add option
          </button>
        )}
      </div>
    </>
  );
}

export default function Responses({ text, artifact, write, readOnly }: ViewProps) {
  const parsed = useMemo(() => parseResult(() => readForm(text, artifact.kind)), [text, artifact.kind]);
  // Keep incomplete inputs editable while validation prevents them from becoming a ballot.
  const [draft, setDraft] = useState<{ text: string; form: Form }>();
  const [choices, setChoices] = useState<number[]>([]);
  const form = !readOnly && draft?.text === text ? draft.form : parsed.value;
  if (!form) return <Invalid reason={parsed.error} />;
  function change(next: Form) {
    const value = JSON.stringify(next, null, 2);
    setDraft({ text: value, form: next });
    setChoices([]);
    write(value);
  }
  return (
    <div className="uts-response-editor">
      {!readOnly && (
        <aside className="uts-form-settings">
          <strong>
            {form.type === 'poll' ? <ListChecks size={17} /> : <CalendarDays size={17} />}
            {form.type === 'poll' ? 'Poll settings' : 'Meeting settings'}
          </strong>
          <label className="field">
            Question
            <textarea
              rows={2}
              maxLength={240}
              value={form.question}
              onChange={(e) => change({ ...form, question: e.target.value })}
            />
          </label>
          {form.type === 'poll' ? (
            <PollSettings form={form} change={change} />
          ) : (
            <MeetingSettings form={form} change={change} />
          )}
        </aside>
      )}
      <div className="uts-form-preview">
        <div>
          {!readOnly && <p className="quiet">Preview · Test selections stay on this screen.</p>}
          {parsed.value ? (
            <Ballot
              form={parsed.value}
              choices={readOnly ? [] : choices}
              onChange={readOnly ? undefined : setChoices}
            />
          ) : (
            <Invalid reason={parsed.error} />
          )}
        </div>
      </div>
    </div>
  );
}
