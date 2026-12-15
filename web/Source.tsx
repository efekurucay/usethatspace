import { useEffect, useRef, useState } from 'react';
import { File, FilePlus2, Trash2, Upload } from 'lucide-react';
import type { Artifact } from '../src/model.js';
import { Modal, Notice, reason } from './ui.js';
import { reactStarter } from './editors/templates.js';

const isBinary = (value: string) => /^data:[^,]*;base64,/i.test(value);

async function readData(file: File) {
  if (
    file.type.startsWith('text/') ||
    /\.(?:md|json|excalidraw|css|[jt]sx?|csv|ya?ml|xml|html|mjs|tsv)$/i.test(file.name)
  ) {
    const bytes = await file.arrayBuffer();
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new Error(file.name + ' must be UTF-8 text. Convert it before uploading.');
    }
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Unable to read ' + file.name));
    reader.readAsDataURL(file);
  });
}

export function Source({
  artifact,
  onChange,
  readOnly,
  onComment,
}: {
  onComment?: (anchor: string) => void;
  artifact: Artifact;
  onChange: (patch: Partial<Artifact>) => void;
  readOnly: boolean;
}) {
  const [selected, setSelected] = useState(artifact.entry);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState<{ file: string; rev: number; start: number; end: number }>();
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  useEffect(
    () => () => {
      pending.current = false;
    },
    [artifact.files],
  );
  const { files, entry } = artifact;
  const current = Object.hasOwn(files, selected) ? selected : entry;
  const value = files[current];
  const binary = isBinary(value);

  function add(name: string, starter = false) {
    if (!name || Object.hasOwn(files, name)) {
      setError('Choose a unique file path.');
      return;
    }
    setError('');
    setSelected(name);
    setAdding(false);
    if (starter) onChange({ files: { ...files, ...reactStarter.files }, entry: name });
    else onChange({ files: { ...files, [name]: '' } });
  }

  function remove() {
    if (current === entry || !window.confirm('Remove ' + current + ' from the draft?')) return;
    const next = { ...files };
    delete next[current];
    onChange({ files: next });
    setSelected(entry);
  }

  async function upload(chosen: File[]) {
    if (!chosen.length) return;
    setBusy(true);
    setError('');
    pending.current = true;
    try {
      if (chosen.length + Object.keys(files).length > 100)
        throw new Error('Up to 100 files can be stored in one artifact.');
      if (chosen.reduce((size, f) => size + f.size, 0) > 10 * 1024 * 1024)
        throw new Error('These files exceed 10 MiB.');
      const next = { ...files };
      for (const file of chosen) {
        if (Object.hasOwn(next, file.name))
          throw new Error(file.name + ' already exists. Rename it before uploading.');
        next[file.name] = await readData(file);
      }
      if (!pending.current) throw new Error('The files changed during upload. Please select them again.');
      onChange({ files: next });
      setSelected(chosen[0].name);
    } catch (e) {
      setError(reason(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="source" aria-label="Artifact source">
      <aside className="file-rail">
        <div className="file-head">
          <strong>Files</strong>
          <span>{Object.keys(files).length}</span>
          {!readOnly && (
            <>
              <button
                className="icon"
                aria-label="New file"
                title="New file"
                disabled={busy}
                onClick={() => setAdding(true)}
              >
                <FilePlus2 size={16} />
              </button>
              <button
                className="icon"
                aria-label="Upload files"
                title="Upload files"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                <Upload size={16} />
              </button>
              <input
                type="file"
                multiple
                hidden
                ref={input}
                onChange={(e) => {
                  void upload(Array.from(e.target.files || []));
                  e.target.value = '';
                }}
              />
            </>
          )}
        </div>
        <div className="file-list">
          {Object.keys(files)
            .sort()
            .map((name) => (
              <button
                key={name}
                className="side-link"
                title={name}
                aria-current={name === current ? 'true' : undefined}
                onClick={() => setSelected(name)}
              >
                <File size={15} />
                <span>{name}</span>
                {name === entry && <small>Entry</small>}
              </button>
            ))}
        </div>
      </aside>
      <div className="source-main">
        <div className="file-head">
          <strong title={current}>{current}</strong>
          {onComment && !binary && range?.file === current && range.rev === artifact.rev && (
            <button
              className="btn small"
              disabled={busy}
              onClick={() => {
                const text = value.replace(/\r\n?/g, '\n');
                const first = 1 + (text.slice(0, range.start).match(/\n/g)?.length ?? 0);
                const last = first + (text.slice(range.start, range.end - 1).match(/\n/g)?.length ?? 0);
                const location = current + '#L' + first + (first === last ? '' : '-L' + last);
                onComment(location.length <= 256 ? location : current + '#L' + first);
              }}
            >
              Comment on selection
            </button>
          )}
          {!readOnly && current !== entry && (
            <>
              <button className="btn small" disabled={busy} onClick={() => onChange({ entry: current })}>
                Set as entry
              </button>
              <button className="icon danger" disabled={busy} aria-label="Remove file" onClick={remove}>
                <Trash2 size={16} />
              </button>
            </>
          )}
        </div>
        {!adding && <Notice message={error} onClose={() => setError('')} />}
        {binary ? (
          <div className="binary">
            {/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(value) && <img src={value} alt={current} />}
            <span>Binary asset · {Math.ceil(value.length / 1024)} KiB encoded</span>
          </div>
        ) : (
          <textarea
            key={current}
            aria-label="File content"
            onSelect={(e) => {
              const { selectionStart: start, selectionEnd: end } = e.currentTarget;
              setRange(start === end ? undefined : { file: current, rev: artifact.rev, start, end });
            }}
            readOnly={readOnly || busy}
            value={value}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => onChange({ files: { ...files, [current]: e.target.value } })}
          />
        )}
      </div>
      {adding && (
        <Modal
          title="New file"
          onClose={() => {
            setAdding(false);
            setError('');
          }}
        >
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              add(String(new FormData(e.currentTarget).get('name')).trim());
            }}
          >
            <label className="field">
              Relative path
              <input data-focus name="name" required maxLength={240} placeholder="assets/styles.css" />
            </label>
            <Notice message={error} />
            <button className="btn primary">Add file</button>
            {artifact.kind === 'html' && (
              <>
                <small className="quiet">
                  For React, set a .jsx or .tsx file with a default component export as the entry.
                </small>
                {!Object.hasOwn(files, reactStarter.entry) && (
                  <button type="button" className="btn" onClick={() => add(reactStarter.entry, true)}>
                    Add React starter and set App.tsx as entry
                  </button>
                )}
              </>
            )}
          </form>
        </Modal>
      )}
    </section>
  );
}
