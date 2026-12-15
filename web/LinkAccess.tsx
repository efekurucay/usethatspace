import { useState, type FormEvent } from 'react';
import type { LinkAccess } from '../src/model.js';
import { dateText, Notice } from './ui.js';

export type AccessSettings = { password?: string | null; expiresAt: string | null };

export function describeAccess({
  protected: locked,
  expiresAt,
}: Pick<LinkAccess, 'protected' | 'expiresAt'>) {
  const when = expiresAt
    ? (Date.parse(expiresAt) <= Date.now() ? 'Expired ' : 'Expires ') + dateText(expiresAt)
    : 'No expiration';
  return (locked ? 'Password required' : 'No password') + ' · ' + when;
}

function localDate(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function AccessForm({
  current,
  busy,
  publish,
  save,
  cancel,
}: {
  current?: LinkAccess;
  busy: boolean;
  publish?: string;
  save: (settings: AccessSettings) => void;
  cancel?: () => void;
}) {
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<AccessSettings>();
  const initial = localDate(current?.expiresAt);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || review) return;
    const data = new FormData(event.currentTarget);
    const date = String(data.get('expiresAt') || '');
    // Keep sub-minute precision and timezone offsets on password-only edits.
    const value = current && date === initial ? current.expiresAt : date;
    if (value && !(Date.parse(value) > Date.now())) {
      setError('Select a future expiration or clear the date to remove the limit.');
      return;
    }
    const expiresAt = !value ? null : value === current?.expiresAt ? value : new Date(value).toISOString();
    const password = remove ? null : String(data.get('password') || '') || undefined;
    if (current && password === undefined && expiresAt === current.expiresAt) {
      setError('Change the password or expiration first.');
      return;
    }
    setError('');
    const settings = { password, expiresAt };
    if (current || publish) setReview(settings);
    else save(settings);
  }

  return (
    <>
      <div hidden={!!review}>
        <form className="form-stack" onSubmit={submit}>
          <Notice message={error} />
          {current?.protected && (
            <label className="row">
              <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
              Remove password
            </label>
          )}
          {!remove && (
            <label className="field">
              {current?.protected ? 'New password (leave blank to keep)' : 'Password (optional)'}
              <input
                type="password"
                name="password"
                placeholder="At least 8 characters"
                minLength={8}
                maxLength={256}
                autoComplete="new-password"
              />
            </label>
          )}
          <label className="field">
            Expires (optional, local time)
            <input type="datetime-local" name="expiresAt" defaultValue={initial} />
            {current?.expiresAt && <small>Clear the date to remove the expiration.</small>}
          </label>
          <div className="row">
            {cancel && (
              <button type="button" className="btn" disabled={busy} onClick={cancel}>
                Cancel
              </button>
            )}
            <button disabled={busy} className="btn primary">
              {current ? 'Review access' : publish ? 'Publish revision' : 'Create link'}
            </button>
          </div>
        </form>
      </div>
      {review && (
        <div className="form-stack">
          <strong>{publish || 'Change access to the same link and revision?'}</strong>
          <small className="quiet">
            {describeAccess({
              protected: review.password === undefined ? !!current?.protected : !!review.password,
              expiresAt: review.expiresAt,
            })}
            {current?.expiresAt &&
              Date.parse(current.expiresAt) <= Date.now() &&
              ' · This reactivates the expired link.'}
          </small>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => setReview(undefined)}>
              Back
            </button>
            <button className="btn primary" disabled={busy} onClick={() => save(review)}>
              {publish ? 'Confirm publish' : 'Confirm access'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
