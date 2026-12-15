import { lazy, Suspense, useEffect, useState } from 'react';
import { Check, CircleStop, RefreshCw, Vote } from 'lucide-react';
import { type Artifact, type Share } from '../src/model.js';
import { responseForm, type Participation, type Report, type Settings } from '../src/responses.js';
import { Notice, request, root } from './ui.js';
import './participation.css';

const Ballot = lazy(() => import('./editors/Responses.js').then((m) => ({ default: m.Ballot })));

function keyFor(id: string, rev: number) {
  const name = 'uts:response:' + id + ':' + rev;
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
  try {
    const saved = localStorage.getItem(name);
    if (saved && /^[a-f0-9]{64}$/.test(saved)) return { key: saved, temporary: false };
    localStorage.setItem(name, key);
    return { key, temporary: false };
  } catch {
    return { key, temporary: true };
  }
}

export function Respond({ artifact, proof }: { artifact: Artifact; proof: string }) {
  const [identity] = useState(() => keyFor(artifact.id, artifact.rev));
  const [data, setData] = useState<Participation>();
  const [choices, setChoices] = useState<number[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [form] = useState(() => responseForm(artifact));
  const dirty = JSON.stringify(choices) !== JSON.stringify(data?.mine.choices);
  async function sync(write = false) {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const result = await request<Participation>('/api/responses', write ? 'PUT' : 'POST', {
        token: location.hash.slice(1),
        proof,
        participant: identity.key,
        ...(write && data ? { vote: { expected: data.mine.version, choices } } : {}),
      });
      setData(result);
      setChoices(result.mine.choices);
      setSaved(write);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to check responses.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void sync();
  }, []);
  const submitted = !!data?.mine.version;
  const none = form.type === 'availability' && choices.length === 0;
  return (
    <div className="participation">
      <section className="response-sheet form-stack" aria-label="Responses">
        <div className="response-heading">
          <span>
            <Vote size={16} />
            {form.type === 'poll' ? 'Poll' : 'Availability'}
          </span>
          <button
            className="btn small"
            disabled={busy}
            onClick={() => {
              if (!dirty || !data || window.confirm('Discard your unsent changes and reload responses?'))
                void sync();
            }}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
        <Notice message={error} />
        {!data && busy && <span role="status">Loading responses…</span>}
        {data && (
          <>
            {!data.open && <p className="disclosure">Responses are closed.</p>}
            <Suspense fallback={<span>Loading form…</span>}>
              <Ballot
                form={form}
                results={data.results}
                choices={choices}
                disabled={busy || !data.open}
                onChange={
                  data.open
                    ? (next) => {
                        setChoices([...next].sort((a, b) => a - b));
                        setSaved(false);
                      }
                    : undefined
                }
              />
            </Suspense>
            <div className="response-footer">
              <small className="quiet">
                {data.showResults
                  ? 'Everyone with this link can see totals.'
                  : 'Only the owner can see totals.'}{' '}
                No name required.
                {identity.temporary
                  ? ' Browser storage is unavailable. You can edit only until you leave this page.'
                  : ' Return in this browser to edit your response while open.'}
              </small>
              {submitted && !dirty && (
                <span role="status">
                  <Check size={16} />
                  {saved ? 'Response saved' : 'Your response is recorded'}
                </span>
              )}
              {data.open && (
                <button
                  className="btn primary"
                  disabled={busy || (submitted && !dirty) || (!choices.length && !none)}
                  onClick={() => void sync(true)}
                >
                  {none ? 'No times work for me' : submitted ? 'Update response' : 'Submit response'}
                </button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export function ResponseControls({
  artifactId,
  share,
  desktop,
  initial = false,
}: {
  artifactId: string;
  share: Share;
  desktop?: { origin: string };
  initial?: boolean;
}) {
  const [expanded, setExpanded] = useState(initial);
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showResults, setShowResults] = useState(false);
  const expired = !!share.expiresAt && Date.parse(share.expiresAt) <= Date.now();
  async function load(rev: number, settings?: Settings) {
    setBusy(true);
    setError('');
    try {
      const input = { rev, expectedTag: share.accessTag, settings };
      const result = desktop
        ? await request<Report>('/api/desktop/publication', 'POST', {
            action: 'responses',
            origin: desktop.origin,
            id: artifactId,
            expectedShareId: share.id,
            ...input,
          })
        : await request<Report>(root + '/' + artifactId + '/responses/' + share.id, 'POST', input);
      setReport(result);
      setShowResults(result.showResults);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load responses.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (expanded) void load(share.rev);
  }, [expanded]);
  const active = report?.rev === share.rev;
  const change = (open: boolean) =>
    report &&
    void load(share.rev, {
      expected: report.version,
      open,
      showResults,
    });
  return (
    <section className="response-controls">
      <button
        className="btn small"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        disabled={busy}
      >
        <Vote size={15} /> Responses
      </button>
      {expanded && (
        <div className="form-stack">
          <Notice message={error} />
          {!report &&
            (busy ? (
              <small>Loading…</small>
            ) : (
              <button className="btn" onClick={() => void load(share.rev)}>
                Retry
              </button>
            ))}
          {report && (
            <>
              <div className="response-heading">
                <span>
                  {report.results.total} {report.results.total === 1 ? 'response' : 'responses'} ·{' '}
                  {expired ? 'Expired' : report.results.open ? 'Open' : report.version ? 'Closed' : 'Off'}
                </span>
                <button className="btn small" disabled={busy} onClick={() => void load(report.rev)}>
                  <RefreshCw size={14} />
                  Refresh
                </button>
              </div>
              {report.revisions.some((rev) => rev !== share.rev) && (
                <label className="field">
                  Response history
                  <select
                    value={report.rev}
                    disabled={busy}
                    onChange={(e) => void load(Number(e.target.value))}
                  >
                    <option value={share.rev}>Revision {share.rev} · Current</option>
                    {report.revisions
                      .filter((rev) => rev !== share.rev)
                      .map((rev) => (
                        <option value={rev} key={rev}>
                          Revision {rev}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {report.form ? (
                <Suspense fallback={<span>Loading results…</span>}>
                  <Ballot form={report.form} results={report.results} choices={[]} />
                </Suspense>
              ) : (
                <small className="quiet">
                  To collect responses, include a valid poll or availability form in responses.json and share
                  that revision.
                </small>
              )}
              {report.form && active && !expired && (
                <>
                  <small className="quiet">
                    Anyone with access can respond without a name. A browser key lets them edit their answer.
                    Revoking this link deletes its responses across revisions.
                  </small>
                  <label className="row">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={showResults}
                      onChange={(e) => setShowResults(e.target.checked)}
                    />
                    Show totals to participants
                  </label>
                  <div className="row">
                    {!report.results.open && (
                      <button className="btn primary" disabled={busy} onClick={() => change(true)}>
                        {report.version ? 'Reopen responses' : 'Start collecting'}
                      </button>
                    )}
                    {!!report.version && report.showResults !== showResults && (
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          void load(share.rev, {
                            expected: report.version,
                            open: report.results.open,
                            showResults,
                          })
                        }
                      >
                        Save visibility
                      </button>
                    )}
                    {report.results.open && (
                      <button className="btn" disabled={busy} onClick={() => change(false)}>
                        <CircleStop size={15} />
                        Close responses
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
