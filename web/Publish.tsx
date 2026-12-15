import { useState } from 'react';
import { ArrowUpRight, File, Globe, Upload } from 'lucide-react';
import { Problem, type Artifact } from '../src/model.js';
import { openServer, Servers, useDesktop } from './Desktop.js';
import { Copy, Modal, Notice, reason, request } from './ui.js';

type Publication = { artifactId: string; shareId: string; rev: number; sourceRev: number };
type Result = { publication: Publication | null; url?: string };
type Action = 'inspect' | 'publish' | 'revoke';

export function Publish({ artifact, close }: { artifact: Artifact; close: () => void }) {
  const { config } = useDesktop()!;
  const [origin, setOrigin] = useState(config.servers[0] ?? '');
  const [connecting, setConnecting] = useState(false);
  const [result, setResult] = useState<Result>();
  const [confirm, setConfirm] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const current = result?.publication;
  const files = Object.keys(artifact.files).sort();
  const target = origin || config.servers[0] || '';
  const label = current ? 'Update link' : 'Publish revision';

  async function run(action: Action | 'open') {
    if (!target || busy || !config.servers.includes(target)) return;
    setOrigin(target);
    setBusy(true);
    setConfirm(undefined);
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
        ...(action !== 'inspect' ? { expected: current?.rev ?? 0, expectedShareId: current?.shareId } : {}),
        ...(action === 'publish' ? { sourceRev: artifact.rev } : {}),
      });
      setResult(next);
      if (action === 'publish' && !next.url)
        setMessage('Published revision ' + artifact.rev + ' to the same link.');
      if (action === 'revoke') setMessage('Link revoked. The remote copy remains in the server library.');
    } catch (e) {
      setResult(undefined);
      if (e instanceof Problem && e.status === 401)
        setError('Open the server, sign in as the owner and check again.');
      else setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  if (connecting) return <Servers adding close={() => setConnecting(false)} />;
  return (
    <Modal
      title="Publish to a server"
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
                  Sign in to your server in the desktop app. Check for a published copy before sending files.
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
                  <strong className="row">
                    <Globe size={17} />
                    Published · Local r{current.sourceRev} → server r{current.rev}
                  </strong>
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
                    <div className="disclosure">
                      <strong>
                        <File size={16} />
                        {artifact.title} · Local r{artifact.rev}
                      </strong>
                      <p>
                        The title and all{' '}
                        {files.length === 1 ? 'files in this revision' : files.length + ' files'} will go to{' '}
                        <b>{target}</b>. Anyone with the link can read and copy them.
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
                    {confirm ? (
                      <>
                        <strong>
                          {confirm === 'revoke'
                            ? 'Revoke the link on ' + target + '?'
                            : 'Publish r' + artifact.rev + ' to ' + target + '?'}
                        </strong>
                        <small className="quiet">
                          {confirm === 'revoke'
                            ? 'This stops new reads through this link. The server copy, history and any downloads remain.'
                            : current
                              ? 'This replaces the version everyone sees at the existing link.'
                              : 'This creates a read-only link without a password or expiration.'}
                        </small>
                        <div className="row">
                          <button className="btn" disabled={busy} onClick={() => setConfirm(undefined)}>
                            Cancel
                          </button>
                          <button
                            className={'btn ' + (confirm === 'revoke' ? 'danger' : 'primary')}
                            disabled={busy}
                            onClick={() => run(confirm)}
                          >
                            {confirm === 'revoke'
                              ? 'Confirm revoke'
                              : current
                                ? 'Confirm update'
                                : 'Confirm publish'}
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="row">
                        {current && (
                          <button className="btn danger" disabled={busy} onClick={() => setConfirm('revoke')}>
                            Revoke link
                          </button>
                        )}
                        {current?.sourceRev !== artifact.rev && (
                          <button
                            className="btn primary"
                            disabled={busy}
                            onClick={() => setConfirm('publish')}
                          >
                            <Upload size={15} />
                            {label}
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
