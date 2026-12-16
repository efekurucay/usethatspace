import { Component, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Code2,
  Copy as Duplicate,
  Download,
  Eye,
  History as HistoryIcon,
  Info,
  LoaderCircle,
  MessageSquare,
  Share2,
  Upload,
  Star,
  X,
} from 'lucide-react';
import { Problem, type Artifact, type Draft, type Files, type Revision, type Share } from '../src/model.js';
import { Brand, Modal, Notice, reason, request, root } from './ui.js';
import { FormatIcon, formats } from './artwork.js';
import { downloadFile } from './editors/common.js';
import { Editor } from './editors/index.js';
import { Respond } from './Responses.js';
import { supportsResponses } from '../src/responses.js';
import { Preview } from './Preview.js';
import { Published, useDesktop } from './Desktop.js';
import { Publish } from './Publish.js';
import { Source } from './Source.js';
import { Comments, History, InfoPanel, Sharing } from './Panels.js';

class RenderBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <Notice message="This revision could not be displayed. Check the format of its entry file." />
    ) : (
      this.props.children
    );
  }
}

function Surface({
  a,
  onChange,
  readOnly = false,
  capabilities = false,
}: {
  capabilities?: boolean;
  a: Artifact;
  onChange?: (files: Files) => void;
  readOnly?: boolean;
}) {
  return (
    <RenderBoundary key={a.rev + '-' + a.entry}>
      {a.kind === 'html' ? (
        <Preview artifact={a} capabilities={capabilities && !readOnly} />
      ) : (
        <Editor artifact={a} onChange={onChange ?? (() => {})} readOnly={readOnly} />
      )}
    </RenderBoundary>
  );
}

export function Viewer({ artifact }: { artifact: Artifact & { responseProof?: string } }) {
  const [responding, setResponding] = useState(artifact.kind !== 'html');
  const proof = artifact.responseProof;
  return (
    <main className="studio view-only">
      <header className="studio-header">
        <Brand />
        <strong>{artifact.title}</strong>
        {proof && artifact.kind === 'html' ? (
          <button className="btn primary" onClick={() => setResponding(!responding)}>
            {responding ? 'View app' : 'Respond'}
          </button>
        ) : (
          <span className="revision-badge">
            {proof ? 'Responses' : 'Read only'} · r{artifact.rev}
          </span>
        )}
      </header>
      <div className="canvas">
        {(!proof || artifact.kind === 'html') && (
          <div style={{ display: proof && responding ? 'none' : 'contents' }}>
            <Surface a={artifact} readOnly />
          </div>
        )}
        {proof && (
          <div style={{ display: responding ? 'contents' : 'none' }}>
            <RenderBoundary>
              <Respond artifact={artifact} proof={proof} />
            </RenderBoundary>
          </div>
        )}
      </div>
    </main>
  );
}

const panels = [
  { name: 'Details', icon: Info },
  { name: 'Comments', icon: MessageSquare },
  { name: 'History', icon: HistoryIcon },
] as const;
type Panel = (typeof panels)[number]['name'];

function content({ kind, title, space, summary, sources, entry, files }: Artifact): Draft {
  return {
    kind,
    title: title.trim(),
    space: space.trim(),
    summary,
    sources: sources.map((s) => s.trim()).filter(Boolean),
    entry,
    files,
  };
}

function changes(draft: Artifact, base: Artifact) {
  const patch: Record<string, string | null> = {};
  for (const name of new Set([...Object.keys(draft.files), ...Object.keys(base.files)])) {
    if (draft.files[name] !== base.files[name]) patch[name] = draft.files[name] ?? null;
  }
  const { kind, ...fields } = content(draft);
  return { ...fields, baseRev: base.rev, files: patch };
}

export function Studio({
  id,
  onExit,
  onDirty,
  onOpen,
}: {
  id: string;
  onExit: () => void;
  onDirty: (dirty: boolean) => void;
  onOpen: (id: string) => void;
}) {
  const [artifact, setArtifact] = useState<Artifact>();
  const [error, setError] = useState('');
  useEffect(() => {
    request<Artifact>(root + '/' + id)
      .then((a) => {
        document.title = a.title + ' · Use That Space';
        setArtifact(a);
      })
      .catch((e) => setError(reason(e)));
  }, [id]);
  if (!artifact)
    return (
      <main className="gate">
        {error ? (
          <div className="gate-card">
            <Notice message={error} />
            <button className="btn" onClick={onExit}>
              Back to library
            </button>
          </div>
        ) : (
          <LoaderCircle className="spinner" />
        )}
      </main>
    );
  return <Workspace initial={artifact} onExit={onExit} onDirty={onDirty} onOpen={onOpen} />;
}

function Workspace({
  initial,
  onExit,
  onDirty,
  onOpen,
}: {
  initial: Artifact;
  onExit: () => void;
  onDirty: (dirty: boolean) => void;
  onOpen: (id: string) => void;
}) {
  const desktop = useDesktop();
  const url = root + '/' + initial.id;
  const [base, setBase] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [snapshot, setSnapshot] = useState<Artifact>();
  const [history, setHistory] = useState<Revision[]>([]);
  const [selection, setSelection] = useState<{ anchor: string; rev: number }>();
  const [panel, setPanel] = useState<Panel>();
  const [source, setSource] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [publishedRev, setPublishedRev] = useState<number>();
  useEffect(() => {
    if (desktop || sharing) return;
    let cancelled = false;
    request<Share[]>(url + '/shares')
      .then((links) => {
        if (!cancelled)
          setPublishedRev(
            Math.max(
              0,
              ...links
                .filter((link) => !link.expiresAt || Date.parse(link.expiresAt) > Date.now())
                .map((link) => link.rev),
            ),
          );
      })
      .catch(() => {
        if (!cancelled) setPublishedRev(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [desktop, sharing, url]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const dirty = draft !== base;
  const current = snapshot ?? draft;
  const disabled = busy || !!snapshot;
  const saveAction = useEffectEvent(() => save());
  const acceptRemote = useEffectEvent((latest: Artifact) => {
    if (!dirty && !snapshot && !sharing && !busy && !conflict && latest.rev > base.rev) apply(latest);
  });

  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveAction();
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  useEffect(() => {
    if (snapshot || sharing || busy || conflict) return;
    let cancelled = false;
    let loading = false;
    async function poll() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const head = await request<{ rev: number }>(url + '/head');
        if (cancelled || head.rev === base.rev) return;
        if (dirty) {
          setConflict(true);
          return;
        }
        const latest = await request<Artifact>(url);
        if (!cancelled) acceptRemote(latest);
      } catch (e) {
        if (!cancelled && e instanceof Problem && e.status === 401) setError(reason(e));
      } finally {
        loading = false;
      }
    }
    const timer = setInterval(poll, 5000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [url, base.rev, dirty, busy, conflict, sharing, snapshot]);

  useEffect(() => {
    if (panel !== 'History') return;
    let cancelled = false;
    request<Revision[]>(url + '/history')
      .then((entries) => {
        if (!cancelled) setHistory(entries);
      })
      .catch((e) => setError(reason(e)));
    return () => {
      cancelled = true;
    };
  }, [panel, url, base.rev]);

  function change(patch: Partial<Artifact>) {
    if (!disabled) setDraft((d) => ({ ...d, ...patch }));
  }
  function toggle(next?: Panel) {
    setSelection(undefined);
    setSnapshot(undefined);
    setPanel(next === panel ? undefined : next);
  }
  function apply(next: Artifact) {
    setBase(next);
    setDraft(next);
    setSnapshot(undefined);
    setConflict(false);
    document.title = next.title + ' · Use That Space';
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      if (e instanceof Problem && e.status === 409) setConflict(true);
      else setError(reason(e));
    } finally {
      setBusy(false);
    }
  }

  function save(patch?: { favorite?: boolean; archived?: boolean }) {
    if (conflict || (!patch && (!dirty || disabled || sharing))) return;
    if (!draft.title.trim() || !draft.space.trim()) {
      setError('Title and space are required.');
      return;
    }
    void run(async () => {
      const updated = await request<Artifact>(url, 'PATCH', { ...changes(draft, base), ...patch });
      apply(updated);
    });
  }

  function exportLocal() {
    void run(async () => {
      // The desktop host authenticates API fetches only from the main frame.
      const response = await fetch(url + '/export?rev=' + current.rev);
      if (!response.ok || response.headers.get('content-type') !== 'application/zip')
        throw new Error('Unable to export this revision. Try again.');
      downloadFile('artifact-' + current.id + '-r' + current.rev + '.zip', await response.blob());
    });
  }
  function duplicate() {
    void run(async () => {
      const data = content(current);
      const result = await request<Artifact>(root, 'POST', {
        ...data,
        title: (data.title.slice(0, 153) + ' (copy)').trim(),
      });
      onOpen(result.id);
    });
  }
  function reload() {
    if (dirty && !window.confirm('Discard this draft and reload the most recent saved revision?')) return;
    void run(async () => apply(await request<Artifact>(url)));
  }
  function pickRevision(rev: number) {
    if (rev === base.rev) {
      setSnapshot(undefined);
      return;
    }
    void run(async () => setSnapshot(await request<Artifact>(url + '?rev=' + rev)));
  }
  function restore(rev: number) {
    if (!window.confirm(`Restore revision ${rev} as a new revision? This keeps the full history.`)) return;
    void run(async () =>
      apply(await request<Artifact>(url + '/restore', 'POST', { rev, baseRev: base.rev })),
    );
  }

  return (
    <main className="studio">
      <header className="studio-header">
        <button
          className="icon"
          aria-label="Back to library"
          title="Library"
          onClick={onExit}
          disabled={busy}
        >
          <ArrowLeft size={20} />
        </button>
        <FormatIcon kind={current.kind} size={19} />
        <input
          aria-label="Artifact title"
          className="studio-title"
          value={current.title}
          maxLength={160}
          readOnly={disabled}
          onChange={(e) => change({ title: e.target.value })}
        />
        <Published id={base.id} rev={base.rev} dirty={dirty} hosted={publishedRev} />
        <span className="save-status">
          {busy ? 'Working…' : snapshot ? 'Preview' : dirty ? 'Unsaved' : 'Saved'} · r{current.rev}
        </span>
        <button
          className="btn"
          disabled={!dirty || disabled || conflict}
          title="Save (⌘/Ctrl S)"
          onClick={() => save()}
        >
          <Check size={16} />
          Save
        </button>
        <button
          className="btn primary"
          disabled={busy || dirty || (!desktop && !!snapshot)}
          title={dirty ? 'Save before sharing' : desktop ? 'Publish this revision' : 'Share this revision'}
          onClick={() => setSharing(true)}
        >
          {desktop ? (
            <>
              <Upload size={16} /> Publish
            </>
          ) : (
            <>
              <Share2 size={16} /> Share
            </>
          )}
        </button>
      </header>
      <div className="toolbar">
        <div className="switcher">
          <button aria-pressed={!source} onClick={() => setSource(false)}>
            <Eye size={15} />
            {current.kind === 'html' ? 'Preview' : 'Editor'}
          </button>
          <button aria-pressed={source} onClick={() => setSource(true)}>
            <Code2 size={15} />
            Source
          </button>
        </div>
        {dirty ? (
          <span className="draft-hint">
            <span>Unsaved</span>
            <button className="btn small" disabled={busy} onClick={reload}>
              Discard
            </button>
          </span>
        ) : (
          <span className="type-label">
            {formats[current.kind].label} / {current.space}
          </span>
        )}
        <div className="toolbar-actions">
          <button
            className="icon"
            aria-label="Favorite"
            title={dirty ? 'Save before favoriting' : 'Favorite'}
            disabled={dirty || disabled || conflict}
            aria-pressed={base.favorite}
            onClick={() => save({ favorite: !base.favorite })}
          >
            <Star size={17} fill={base.favorite ? 'currentColor' : 'none'} />
          </button>
          <button
            className="icon"
            aria-label={base.archived ? 'Unarchive' : 'Archive'}
            title={dirty ? 'Save before archiving' : base.archived ? 'Unarchive' : 'Archive'}
            disabled={dirty || disabled || conflict}
            onClick={() => save({ archived: !base.archived })}
          >
            {base.archived ? <ArchiveRestore size={17} /> : <Archive size={17} />}
          </button>
          <button
            className="icon"
            aria-label="Duplicate"
            title="Save a separate copy"
            disabled={busy}
            onClick={duplicate}
          >
            <Duplicate size={17} />
          </button>
          {!dirty &&
            (desktop ? (
              <button
                className="icon"
                aria-label="Export ZIP"
                title="Export ZIP"
                disabled={busy}
                onClick={exportLocal}
              >
                <Download size={17} />
              </button>
            ) : (
              <a
                className="icon"
                aria-label="Export ZIP"
                title="Export ZIP"
                href={url + '/export?rev=' + current.rev}
                download
              >
                <Download size={17} />
              </a>
            ))}
          {panels.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className="icon"
              aria-label={name}
              title={name}
              disabled={busy || (name === 'History' && dirty)}
              aria-pressed={panel === name}
              onClick={() => toggle(name)}
            >
              <Icon size={17} />
              {name === 'Comments' && <span>Comments</span>}
            </button>
          ))}
        </div>
      </div>
      {snapshot && (
        <div className="bar-message">
          <Eye size={16} />
          Viewing revision {snapshot.rev} in read-only mode
          <button className="btn small" disabled={busy} onClick={() => setSnapshot(undefined)}>
            Back to current
          </button>
        </div>
      )}
      {conflict && (
        <div className="bar-message" role="alert">
          <span>
            Another edit was saved. Your changes are still here. Save a copy or reload the latest revision.
          </span>
          <button className="btn small" disabled={busy} onClick={duplicate}>
            Save a copy
          </button>
          <button className="btn small" disabled={busy} onClick={reload}>
            Reload
          </button>
        </div>
      )}
      <Notice message={error} onClose={() => setError('')} />
      <div className="studio-body">
        <div className="canvas" inert={busy}>
          {source ? (
            <Source
              artifact={current}
              onChange={change}
              readOnly={disabled}
              onComment={
                dirty || panel === 'Comments' || disabled
                  ? undefined
                  : (anchor) => {
                      setSelection({ anchor, rev: base.rev });
                      setPanel('Comments');
                    }
              }
            />
          ) : (
            <Surface
              a={current}
              readOnly={!!snapshot}
              capabilities={!dirty && !conflict && !snapshot}
              onChange={(files) => change({ files })}
            />
          )}
        </div>
        {panel && (
          <aside className="panel" aria-label={panel}>
            <div className="panel-head">
              <h2>{panel}</h2>
              <button className="icon" disabled={busy} aria-label="Close panel" onClick={() => toggle()}>
                <X size={16} />
              </button>
            </div>
            {panel === 'Details' && <InfoPanel artifact={current} change={change} readOnly={disabled} />}
            {panel === 'Comments' && (
              <Comments id={base.id} selection={selection} clearSelection={() => setSelection(undefined)} />
            )}
            {panel === 'History' && (
              <History
                history={history}
                current={base}
                active={current}
                onCheckpoint={(updated) =>
                  setHistory((entries) =>
                    entries.map((entry) => (entry.rev === updated.rev ? updated : entry)),
                  )
                }
                disabled={busy || dirty}
                choose={pickRevision}
                restore={restore}
              />
            )}
          </aside>
        )}
      </div>
      {sharing &&
        (desktop ? (
          <Publish artifact={current} close={() => setSharing(false)} />
        ) : (
          <Modal large={supportsResponses(base)} title="Share artifact" onClose={() => setSharing(false)}>
            <Sharing artifact={base} />
          </Modal>
        ))}
    </main>
  );
}
