import { useState } from 'react';
import { ArrowUpRight, File, Globe, Upload } from 'lucide-react';
import { Problem, type Artifact, type LinkPreview, type Publication } from '../src/model.js';
import { hasForm, supportsResponses } from '../src/responses.js';
import { ResponseControls } from './Responses.js';
import { openServer, Servers, useDesktop } from './Desktop.js';
import { Copy, Modal, Notice, reason, request } from './ui.js';
import { incomplete, PreviewFields } from './LinkPreview.js';
import { AccessForm, describeAccess, type AccessSettings } from './LinkAccess.js';

type Result = { publication: Publication | null; url?: string; cacheError?: boolean };
type Action = 'inspect' | 'publish' | 'revoke' | 'protect';

export function Publish({ artifact, close }: { artifact: Artifact; close: () => void }) {
  const { config, update: refresh } = useDesktop()!;
  const [origin, setOrigin] = useState(
    config.publications?.find((p) => p.id === artifact.id)?.origin ?? config.servers[0] ?? '',
  );
  const [connecting, setConnecting] = useState(false);
  const [result, setResult] = useState<Result>();
  const [preview, setPreview] = useState<LinkPreview>();
  const [confirm, setConfirm] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const current = result?.publication;
  const files = Object.keys(artifact.files).sort();
  const target = origin || config.servers[0] || '';
  const update = current && current.sourceRev !== artifact.rev;

  async function run(action: Action | 'open', settings?: AccessSettings) {
    if (!target || busy || !config.servers.includes(target)) return;
    setOrigin(target);
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (action === 'open') {
        await openServer(target);
        setMessage('Sign in on the server, then return here and check the server.');
        return;
      }
      const next = await request<Result>('/api/desktop/publication', 'POST', {
        action,
        origin: target,
        id: artifact.id,
        ...(action !== 'inspect'
          ? {
              expected: current?.rev ?? 0,
              expectedShareId: current?.shareId,
              expectedTag: current?.accessTag,
            }
          : {}),
        ...(action === 'publish' && current ? { preview } : {}),
        ...settings,
        ...(action === 'publish' ? { sourceRev: artifact.rev } : {}),
      });
      setResult(next);
      if (next.cacheError)
        setError('Server action succeeded. Could not save the publication badge on this device.');
      const items = (config.publications ?? []).filter((p) => p.origin !== target || p.id !== artifact.id);
      if (next.publication)
        items.push({
          origin: target,
          id: artifact.id,
          sourceRev: next.publication.sourceRev,
          expiresAt: next.publication.expiresAt,
        });
      refresh({ ...config, publications: items });
      if (action === 'publish' && !next.url)
        setMessage('Published revision ' + artifact.rev + ' to the same link.');
      if (action === 'protect') setMessage('Updated access for the existing link.');
      if (action === 'revoke') setMessage('Link revoked. The remote copy remains in the server library.');
    } catch (e) {
      setResult(undefined);
      if (e instanceof Problem && e.status === 401)
        setError('Open the server, sign in as the owner and check again.');
      else setError(reason(e));
    } finally {
      setConfirm(undefined);
      setPreview(undefined);
      setBusy(false);
    }
  }
  if (connecting) return <Servers adding close={() => setConnecting(false)} />;
  return (
    <Modal
      title="Publish to a server"
      large={supportsResponses(artifact)}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="form-stack publishing">
        {target && !config.servers.includes(target) && !result?.url ? (
          <Notice message="This destination was removed. Reopen Publish to choose a saved server." />
        ) : !target ? (
          <>
            <p>
              Connect to a trusted Use That Space server to publish this revision. The local library stays on
              your device.
            </p>
            <button className="btn primary" onClick={() => setConnecting(true)}>
              Connect to a server
            </button>
          </>
        ) : (
          <>
            <label className="field">
              Destination
              <select
                disabled={busy || !!result?.url}
                value={target}
                onChange={(e) => {
                  setOrigin(e.target.value);
                  setPreview(undefined);
                  setResult(undefined);
                  setConfirm(undefined);
                  setError('');
                  setMessage('');
                }}
              >
                {config.servers.map((server) => (
                  <option key={server} value={server}>
                    {server}
                  </option>
                ))}
              </select>
            </label>
            <Notice message={error} />
            {message && (
              <span role="status" className="quiet">
                {message}
              </span>
            )}
            {!result ? (
              <>
                <small className="quiet">
                  {config.remembered?.includes(target)
                    ? 'Saved sign-in · '
                    : 'Sign in to your server in the desktop app. '}
                  Check for a published copy before sending files.
                </small>
                <div className="row">
                  <button className="btn" disabled={busy} onClick={() => run('open')}>
                    Open server
                    <ArrowUpRight size={15} />
                  </button>
                  <button className="btn primary" disabled={busy} onClick={() => run('inspect')}>
                    Check server
                  </button>
                </div>
              </>
            ) : (
              <>
                {current && (
                  <div>
                    <strong className="row">
                      <Globe size={17} />
                      Published · Local r{current.sourceRev} → server r{current.rev}
                    </strong>
                    <small className="quiet">{describeAccess(current)}</small>
                  </div>
                )}
                {current && supportsResponses(artifact) && (
                  <ResponseControls
                    key={target + current.accessTag}
                    artifactId={artifact.id}
                    share={{ ...current, id: current.shareId }}
                    desktop={{ origin: target }}
                    initial={hasForm(artifact) && !!result.url}
                  />
                )}
                {result.url ? (
                  <>
                    <label className="field">
                      Copy this link now. It is shown only once.
                      <input
                        readOnly
                        aria-label="Published URL"
                        value={result.url}
                        onFocus={(e) => e.target.select()}
                      />
                    </label>
                    <div className="row">
                      <Copy text={result.url} label="Copy link" />
                      <button className="btn" onClick={close}>
                        Done
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {(!current || (update && confirm !== 'protect' && confirm !== 'revoke')) && (
                      <div className="disclosure">
                        <strong>
                          <File size={16} />
                          {artifact.title} · Local r{artifact.rev}
                        </strong>
                        <p>
                          The title and all{' '}
                          {files.length === 1 ? 'files in this revision' : files.length + ' files'} will go to{' '}
                          <b>{target}</b>. Anyone with access can read and copy them.
                        </p>
                        <ul aria-label="Included files">
                          {files.map((name) => (
                            <li key={name}>
                              <bdi>{name}</bdi>
                            </li>
                          ))}
                        </ul>
                        <p>
                          Check for secrets in every file. Comments, handoff notes and source references stay
                          local.
                        </p>
                      </div>
                    )}
                    {!current ? (
                      <AccessForm
                        busy={busy}
                        artifact={artifact}
                        origin={target}
                        publish={'Publish r' + artifact.rev + ' to ' + target + '?'}
                        save={(settings) => run('publish', settings)}
                      />
                    ) : confirm === 'protect' ? (
                      <AccessForm
                        busy={busy}
                        current={current}
                        save={(settings) => run('protect', settings)}
                        cancel={() => setConfirm(undefined)}
                      />
                    ) : confirm ? (
                      <>
                        <strong>
                          {confirm === 'revoke'
                            ? 'Revoke the link on ' + target + '?'
                            : 'Publish r' + artifact.rev + ' to ' + target + '?'}
                        </strong>
                        <small className="quiet">
                          {confirm === 'revoke'
                            ? 'This stops new reads through this link. The server copy, history and any downloads remain.'
                            : 'This replaces the linked revision and keeps the current access settings.'}
                        </small>
                        {supportsResponses(artifact) && (
                          <small className="quiet">
                            {confirm === 'revoke'
                              ? 'Revoking deletes all responses to this link.'
                              : 'A new revision closes collection. Review the form to start a new round.'}
                          </small>
                        )}
                        {confirm === 'publish' && (
                          <PreviewFields
                            artifact={artifact}
                            origin={target}
                            locked={current.protected}
                            preview={preview}
                            change={setPreview}
                          />
                        )}
                        <div className="row">
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() => {
                              setConfirm(undefined);
                              setPreview(undefined);
                            }}
                          >
                            Cancel
                          </button>
                          <button
                            className={'btn ' + (confirm === 'revoke' ? 'danger' : 'primary')}
                            disabled={busy || incomplete(preview)}
                            onClick={() => run(confirm)}
                          >
                            {confirm === 'revoke' ? 'Confirm revoke' : 'Confirm update'}
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="row">
                        <button className="btn" disabled={busy} onClick={() => setConfirm('protect')}>
                          Edit access
                        </button>
                        <button className="btn danger" disabled={busy} onClick={() => setConfirm('revoke')}>
                          Revoke link
                        </button>
                        {update && (
                          <button
                            className="btn primary"
                            disabled={busy}
                            onClick={() => setConfirm('publish')}
                          >
                            <Upload size={15} />
                            Update link
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
