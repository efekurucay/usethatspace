import { useEffect, useState, type FormEvent } from 'react';
import { Check, CircleCheck, LockKeyhole, RefreshCw, RotateCcw, Send, ShieldCheck, X } from 'lucide-react';
import {
  Problem,
  type Artifact,
  type LinkPreview,
  type Comment,
  type Note,
  type Revision,
  type Share,
} from '../src/model.js';
import { Age, Copy, dateText, Modal, Notice, reason, request, root } from './ui.js';
import { incomplete, PreviewFields } from './LinkPreview.js';
import { AccessForm, describeAccess, type AccessSettings } from './LinkAccess.js';
import { hasForm, supportsResponses } from '../src/responses.js';
import { ResponseControls } from './Responses.js';
import { Comparison } from './Comparison.js';

export function InfoPanel({
  artifact,
  readOnly,
  change,
}: {
  artifact: Artifact;
  readOnly: boolean;
  change: (patch: Partial<Artifact>) => void;
}) {
  return (
    <div className="form-stack">
      <label className="field">
        Space
        <input
          value={artifact.space}
          readOnly={readOnly}
          maxLength={80}
          onChange={(e) => change({ space: e.target.value })}
        />
      </label>
      <label className="field">
        Description
        <textarea
          value={artifact.summary}
          readOnly={readOnly}
          maxLength={1200}
          rows={5}
          placeholder="Purpose, editing instructions and next steps"
          onChange={(e) => change({ summary: e.target.value })}
        />
      </label>
      <label className="field">
        Sources
        <textarea
          readOnly={readOnly}
          rows={4}
          value={artifact.sources.join('\n')}
          onChange={(e) => change({ sources: e.target.value.split('\n') })}
          placeholder="One source per line"
        />
        <small>Up to 32 links or references. Keep secrets out.</small>
      </label>
      <dl className="metadata">
        <dt>Last edit</dt>
        <dd>
          {dateText(artifact.updatedAt)} · {artifact.author}
        </dd>
        <dt>Entry file</dt>
        <dd>{artifact.entry}</dd>
        <dt>Artifact ID</dt>
        <dd>{artifact.id}</dd>
      </dl>
      <Copy text={artifact.id} label="Copy ID for agent" />
    </div>
  );
}

function Checkpoint({
  id,
  revision,
  onClose,
  onCheckpoint,
}: {
  id: string;
  revision: Revision;
  onClose: () => void;
  onCheckpoint: (entry: Revision) => void;
}) {
  const [label, setLabel] = useState(revision.label ?? '');
  const [expected, setExpected] = useState(revision.label ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  async function save(value: string) {
    if (busy || conflict) return;
    setBusy(true);
    try {
      const updated = await request<Revision>(root + '/' + id + '/checkpoints/' + revision.rev, 'PUT', {
        label: value.trim(),
        expected,
      });
      onCheckpoint(updated);
      onClose();
    } catch (e) {
      if (e instanceof Problem && e.status === 409) {
        setConflict(true);
        setError('Another edit changed this label. Reload the saved label before editing again.');
      } else setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  async function reload() {
    setBusy(true);
    try {
      const entries = await request<Revision[]>(root + '/' + id + '/history');
      const saved = entries.find((entry) => entry.rev === revision.rev);
      if (!saved) throw new Error('Revision unavailable.');
      onCheckpoint(saved);
      setExpected(saved.label ?? '');
      setLabel(saved.label ?? '');
      setConflict(false);
      setError('');
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={'Checkpoint · r' + revision.rev}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (label.trim()) void save(label);
        }}
      >
        <label className="field">
          Checkpoint label
          <input
            data-focus
            required
            maxLength={80}
            value={label}
            disabled={busy || conflict}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <Notice message={error} />
        {conflict ? (
          <button type="button" className="btn" disabled={busy} onClick={reload}>
            Reload label
          </button>
        ) : (
          <div className="row">
            <button className="btn primary" disabled={busy || !label.trim() || label.trim() === expected}>
              Save label
            </button>
            {expected && (
              <button className="btn danger" type="button" disabled={busy} onClick={() => save('')}>
                Remove label
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

export function History({
  history,
  current,
  active,
  choose,
  restore,
  onCheckpoint,
  disabled,
}: {
  history: Revision[];
  current: Artifact;
  active: Artifact;
  onCheckpoint: (entry: Revision) => void;
  choose: (rev: number) => void;
  restore: (rev: number) => void;
  disabled: boolean;
}) {
  const [checkpoint, setCheckpoint] = useState<Revision>();
  const [compare, setCompare] = useState(false);
  return (
    <div className="revision-list">
      {history.map((entry) => (
        <div key={entry.rev} className={'revision' + (entry.rev === active.rev ? ' selected' : '')}>
          <button className="revision-select" disabled={disabled} onClick={() => choose(entry.rev)}>
            <strong>
              Revision {entry.rev}
              {entry.rev === current.rev ? ' · Current' : ''}
            </strong>
            {entry.label && <span className="checkpoint">{entry.label}</span>}
            <span>{dateText(entry.createdAt)}</span>
            <span>By {entry.author}</span>
            {entry.changed.length > 0 && <small>{entry.changed.join(', ')}</small>}
          </button>
          {entry.rev === active.rev && (
            <button className="btn small" disabled={disabled} onClick={() => setCheckpoint(entry)}>
              {entry.label ? 'Rename checkpoint' : 'Name checkpoint'}
            </button>
          )}
          {entry.rev === active.rev && active.rev !== current.rev && (
            <>
              <button className="btn" disabled={disabled} onClick={() => setCompare(true)}>
                Compare with current
              </button>
              <button className="btn" disabled={disabled} onClick={() => restore(active.rev)}>
                <RotateCcw size={15} />
                Restore revision
              </button>
            </>
          )}
        </div>
      ))}
      {!history.length && <p>Loading revisions…</p>}
      {checkpoint && (
        <Checkpoint
          id={current.id}
          revision={checkpoint}
          onCheckpoint={onCheckpoint}
          onClose={() => setCheckpoint(undefined)}
        />
      )}
      {compare && <Comparison before={active} after={current} onClose={() => setCompare(false)} />}
    </div>
  );
}

type SelectionTarget = { anchor: string; rev: number };
function Composer({
  selection,
  reply,
  disabled,
  post,
  onCancel,
}: {
  selection?: SelectionTarget;
  reply?: Comment;
  disabled: boolean;
  post: (note: Note) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [ask, setAsk] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const text = String(fields.get('text')).trim();
    if (!text) return;
    const note: Note = {
      text,
      agent: String(fields.get('agent') || '').trim(),
      anchor: String(fields.get('anchor') || '').trim(),
      parentId: reply?.id || null,
    };
    if (await post(note)) {
      form.reset();
      setAsk(false);
    }
  }
  return (
    <form className="form-stack compose" onSubmit={submit}>
      {!reply && (
        <div className="switcher">
          <button type="button" aria-pressed={!ask} onClick={() => setAsk(false)}>
            Comment
          </button>
          <button type="button" aria-pressed={ask} onClick={() => setAsk(true)}>
            Ask an agent
          </button>
        </div>
      )}
      {selection && <small>Selected in revision {selection.rev}</small>}
      {ask && (
        <label className="field">
          Agent name
          <input name="agent" required maxLength={80} placeholder="e.g. Codex" />
          <small>
            Use the configured name, such as default. Your agent can check its inbox for questions on active
            artifacts.
          </small>
        </label>
      )}
      {!reply && (
        <input
          key={selection?.anchor}
          defaultValue={selection?.anchor}
          aria-label="Comment location"
          name="anchor"
          maxLength={256}
          placeholder="Section or file (optional)"
        />
      )}
      <textarea
        required
        maxLength={4000}
        rows={3}
        name="text"
        aria-label={reply ? 'Reply text' : 'Comment text'}
        placeholder={reply ? 'Write a reply…' : ask ? 'Ask a question…' : 'Leave a comment…'}
      />
      <div className="row">
        {onCancel && (
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" disabled={disabled} className="btn primary">
          <Send size={14} />
          {reply ? 'Post reply' : ask ? 'Send question' : 'Post comment'}
        </button>
      </div>
    </form>
  );
}

export function Comments({
  id,
  selection,
  clearSelection,
}: {
  id: string;
  selection?: SelectionTarget;
  clearSelection: () => void;
}) {
  const url = root + '/' + id + '/comments';
  const [notes, setNotes] = useState<Comment[]>([]);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await request<Comment[]>(url);
        if (!cancelled) setNotes(data);
      } catch (e) {
        if (!cancelled) setError(reason(e));
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [url, epoch]);

  async function send(note: Note | Comment) {
    setBusy(true);
    setError('');
    try {
      if ('id' in note) await request(url + '/' + note.id, 'PATCH', { resolved: !note.resolved });
      else {
        await request(url, 'POST', { ...note, rev: note.parentId ? undefined : selection?.rev });
        if (!note.parentId) clearSelection();
      }
      setEpoch((i) => i + 1);
      setReply('');
      return true;
    } catch (e) {
      setError(reason(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  // Notes arrive in insertion order. A reply's parent is already in the map.
  const groups = new Map<string, Comment[]>();
  for (const note of notes) {
    const group = note.parentId ? (groups.get(note.parentId) ?? []) : [];
    group.push(note);
    groups.set(note.id, group);
  }
  return (
    <>
      <Notice message={error} onClose={() => setError('')} />
      <Composer selection={selection} disabled={busy} post={send} />
      {notes
        .filter((n) => !n.parentId)
        .reverse()
        .map((note) => (
          <article key={note.id} className="thread">
            {groups.get(note.id)?.map((n) => (
              <div key={n.id} className={n.parentId ? 'reply' : ''}>
                <div className="note-author">
                  <strong>{n.author}</strong> · r{n.rev} · <Age date={n.createdAt} />
                </div>
                {(n.agent || n.anchor) && (
                  <small>
                    {n.agent && '@' + n.agent + ' '}
                    {n.anchor}
                  </small>
                )}
                <p>{n.text}</p>
              </div>
            ))}
            {reply === note.id ? (
              <Composer reply={note} disabled={busy} post={send} onCancel={() => setReply('')} />
            ) : (
              <div className="row">
                <button className="btn small" disabled={busy} onClick={() => setReply(note.id)}>
                  Reply
                </button>
                <button className="btn small" disabled={busy} onClick={() => send(note)}>
                  {note.resolved ? (
                    <>
                      <CircleCheck size={14} />
                      Reopen
                    </>
                  ) : (
                    <>
                      <Check size={14} />
                      Resolve
                    </>
                  )}
                </button>
              </div>
            )}
          </article>
        ))}
      {!notes.length && <p className="quiet">Comments are private to your workspace.</p>}
    </>
  );
}

export function Sharing({ artifact }: { artifact: Artifact }) {
  const url = root + '/' + artifact.id + '/shares';
  const [shares, setShares] = useState<Share[]>([]);
  const [link, setLink] = useState<{ value: string; id: string }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [epoch, setEpoch] = useState(0);
  const [pending, setPending] = useState('');
  const [preview, setPreview] = useState<LinkPreview>();
  const count = Object.keys(artifact.files).length;
  useEffect(() => {
    let cancelled = false;
    request<Share[]>(url)
      .then((data) => {
        if (!cancelled) setShares(data);
      })
      .catch((e) => {
        if (!cancelled) setError(reason(e));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [url, epoch]);

  async function change(share?: Share, access?: AccessSettings, revoke = false) {
    setBusy(true);
    setError('');
    try {
      if (!share) {
        const created = await request<Share & { token: string }>(url, 'POST', {
          rev: artifact.rev,
          ...access,
        });
        setLink({ id: created.id, value: location.origin + '/s/' + created.id + '#' + created.token });
      } else {
        await request(url + '/' + share.id, revoke ? 'DELETE' : 'PATCH', {
          expectedTag: share.accessTag,
          ...(revoke ? {} : (access ?? { rev: artifact.rev, preview })),
        });
        if (revoke && link?.id === share.id) setLink(undefined);
      }
      setPending('');
      setEpoch((i) => i + 1);
    } catch (e) {
      setError(reason(e));
      if (e instanceof Problem && (e.status === 409 || e.status === 404)) {
        setPending('');
        setEpoch((i) => i + 1);
      } else setBusy(false);
    }
  }

  function edit(share: Share, operation: 'PATCH' | 'DELETE') {
    const confirmId = operation + share.id;
    if (pending !== confirmId) {
      setPreview(undefined);
      setPending(confirmId);
    } else void change(share, undefined, operation === 'DELETE');
  }

  return (
    <div className="form-stack">
      <div className="disclosure">
        <strong>
          <ShieldCheck size={17} />
          {hasForm(artifact) ? 'Responses off by default' : 'Read-only link'} · Revision {artifact.rev}
        </strong>
        <p>
          Anyone with access can read and copy {count === 1 ? 'the file' : `all ${count} files`} in this
          revision. Future edits stay private until you update the link.
        </p>
        <details>
          <summary>Review included files</summary>
          <ul>
            {Object.keys(artifact.files).map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </details>
      </div>
      <Notice message={error} onClose={() => setError('')} />
      {link ? (
        <div className="form-stack">
          <label className="field">
            Copy now. This URL is shown only once.
            <input aria-label="Share URL" readOnly value={link.value} onFocus={(e) => e.target.select()} />
          </label>
          <div className="row">
            <Copy text={link.value} label="Copy link" />
            <button className="btn" onClick={() => setLink(undefined)}>
              New link
            </button>
          </div>
        </div>
      ) : (
        !pending.startsWith('access') &&
        !pending.startsWith('PATCH') && (
          <AccessForm artifact={artifact} busy={busy} save={(settings) => change(undefined, settings)} />
        )
      )}
      {shares.length > 0 && (
        <div>
          <strong>Shared revisions</strong>
          {shares.map((share) => {
            const expired = !!share.expiresAt && Date.parse(share.expiresAt) <= Date.now();
            return (
              <div className="share-item" key={share.id}>
                <strong>
                  Revision {share.rev} · {share.id.slice(0, 8)} {share.protected && <LockKeyhole size={13} />}
                </strong>
                <small>{describeAccess(share)}</small>
                {supportsResponses(artifact) && (
                  <ResponseControls
                    key={share.accessTag}
                    artifactId={artifact.id}
                    share={share}
                    initial={hasForm(artifact) && link?.id === share.id}
                  />
                )}
                {supportsResponses(artifact) && pending === 'DELETE' + share.id && (
                  <small>Revoking this link deletes all its responses.</small>
                )}
                {supportsResponses(artifact) && pending === 'PATCH' + share.id && (
                  <small>Changing revisions closes collection. Review the new form before reopening.</small>
                )}
                {pending === 'PATCH' + share.id && (
                  <PreviewFields
                    artifact={artifact}
                    origin={location.origin}
                    locked={share.protected}
                    preview={preview}
                    change={setPreview}
                  />
                )}
                {pending === 'access' + share.id ? (
                  <AccessForm
                    current={share}
                    busy={busy}
                    save={(settings) => change(share, settings)}
                    cancel={() => setPending('')}
                  />
                ) : (
                  <div className="row">
                    <button
                      className="btn small"
                      disabled={busy}
                      onClick={() => setPending('access' + share.id)}
                    >
                      Edit access
                    </button>
                    {artifact.rev !== share.rev && !expired && (
                      <button
                        className="btn small"
                        disabled={busy || (pending === 'PATCH' + share.id && incomplete(preview))}
                        onClick={() => edit(share, 'PATCH')}
                      >
                        <RefreshCw size={13} />
                        {pending === 'PATCH' + share.id ? 'Confirm update' : 'Update to r' + artifact.rev}
                      </button>
                    )}
                    <button
                      className="btn small danger"
                      disabled={busy}
                      onClick={() => edit(share, 'DELETE')}
                    >
                      {pending === 'DELETE' + share.id ? 'Confirm revoke' : 'Revoke'}
                    </button>
                    {pending.endsWith(share.id) && (
                      <button className="icon" aria-label="Cancel" onClick={() => setPending('')}>
                        <X size={15} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
