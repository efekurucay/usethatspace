import { useState } from 'react';
import type { Artifact } from '../src/model.js';
import { Modal } from './ui.js';

const fields = [
  ['title', 'Title'],
  ['space', 'Space'],
  ['entry', 'Entry file'],
  ['summary', 'Description'],
  ['sources', 'Sources'],
  ['archived', 'Archived'],
  ['favorite', 'Favorite'],
] as const;

function describe(value: string | boolean | string[]) {
  if (Array.isArray(value)) return value.map((source) => JSON.stringify(source)).join('\n');
  return String(value);
}

function summarize(value: string | undefined) {
  if (value === undefined) return 'Absent';
  const binary = /^data:[^,]{0,256};base64,/i.exec(value);
  if (binary) return 'Binary asset · ' + value.length.toLocaleString() + ' encoded characters';
  if (value.length > 65536) return 'Large text · ' + value.length.toLocaleString() + ' characters';
  if (value.split('\n').some((line) => line.length > 320))
    return 'Long lines · ' + value.length.toLocaleString() + ' characters';
  return '';
}

// Summarize a single changed range so unrelated edits cannot trigger quadratic diff work.
function excerptPair(before: string | undefined, after: string | undefined) {
  const left = summarize(before),
    right = summarize(after);
  if ((before !== undefined && left) || (after !== undefined && right)) {
    return [
      left || 'Text · ' + before!.length.toLocaleString() + ' characters',
      right || 'Text · ' + after!.length.toLocaleString() + ' characters',
    ];
  }
  const a = before?.split('\n') ?? [],
    b = after?.split('\n') ?? [];
  const min = Math.min(a.length, b.length);
  let start = 0,
    end = 0;
  while (start < min && a[start] === b[start]) start++;
  while (end < min - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  function excerpt(lines: string[]) {
    if (!lines.length) return 'Absent';
    const count = lines.length - start - end;
    if (!count) return 'No lines here';
    const preview = lines
      .slice(start, start + Math.min(count, 8))
      .map((line, i) => `${start + i + 1}  ${line || '↵'}`)
      .join('\n');
    return preview + (count > 8 ? '\n… ' + (count - 8) + ' more lines' : '');
  }
  return [excerpt(a), excerpt(b)];
}

function Change({ name, before, after }: { name: string; before?: string; after?: string }) {
  const [left, right] = excerptPair(before, after);
  return (
    <section className="comparison-field">
      <strong>{name}</strong>
      <div>
        <pre>
          <b>Before</b>
          {left}
        </pre>
        <pre>
          <b>After</b>
          {right}
        </pre>
      </div>
    </section>
  );
}

function file(artifact: Artifact, name: string) {
  return Object.hasOwn(artifact.files, name) ? artifact.files[name] : undefined;
}

export function Comparison({
  before,
  after,
  onClose,
}: {
  before: Artifact;
  after: Artifact;
  onClose: () => void;
}) {
  const changed = fields.filter(([field]) => describe(before[field]) !== describe(after[field]));
  const paths = [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])]
    .filter((name) => file(before, name) !== file(after, name))
    .sort();
  const [selected, setSelected] = useState(paths[0]);
  return (
    <Modal title={`Compare r${before.rev} → r${after.rev}`} onClose={onClose} large>
      <div className="form-stack">
        {!paths.length && !changed.length ? (
          <p>Files and metadata are identical.</p>
        ) : (
          <>
            <small className="quiet">
              Showing the first eight lines of each differing range, including any unchanged lines between
              edits.
            </small>
            {changed.map(([field, name]) => (
              <Change
                key={field}
                name={name}
                before={describe(before[field])}
                after={describe(after[field])}
              />
            ))}
            {paths.length > 0 && (
              <>
                <label className="field">
                  Changed files ({paths.length})
                  <select
                    aria-label="Changed file"
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    {paths.map((name) => (
                      <option value={name} key={name}>
                        {file(before, name) === undefined
                          ? 'Added'
                          : file(after, name) === undefined
                            ? 'Removed'
                            : 'Edited'}{' '}
                        · {name}
                      </option>
                    ))}
                  </select>
                </label>
                <Change name={selected} before={file(before, selected)} after={file(after, selected)} />
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
