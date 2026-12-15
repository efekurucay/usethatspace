import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, Check, Copy as Clipboard, X } from 'lucide-react';
import { Problem } from '../src/model.js';
import logo from './mark.svg';

export const root = '/api/artifacts';

export async function request<T>(url: string, method = 'GET', input?: unknown): Promise<T> {
  const response = await fetch(
    url,
    method === 'GET'
      ? {}
      : {
          method,
          body: JSON.stringify(input ?? {}),
          headers: { 'Content-Type': 'application/json' },
        },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Problem(response.status, data?.error || `Request failed (${response.status})`);
  if (data === null) throw new Error('The server returned an unexpected response.');
  return data;
}

export function reason(error: unknown) {
  if (error instanceof Problem && error.status === 401)
    return 'Please sign in again. Keep this tab open to preserve any unsaved edits.';
  return error instanceof Error ? error.message : 'Unable to complete request';
}

export function Brand() {
  return (
    <span className="brand">
      <img src={logo} alt="" />
      Use That Space
    </span>
  );
}

export function Notice({ message, onClose }: { message: string; onClose?: () => void }) {
  if (!message) return null;
  return (
    <div className="notice" role="alert">
      <AlertCircle size={17} />
      <span>{message}</span>
      {onClose && (
        <button type="button" className="icon" aria-label="Dismiss error" onClick={onClose}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function Copy({ text, label, primary = false }: { text: string; label: string; primary?: boolean }) {
  const [manual, setManual] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <>
      <button
        type="button"
        className={primary ? 'btn primary' : 'btn'}
        data-focus={primary || undefined}
        aria-live="polite"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          } catch {
            setManual(true);
          }
        }}
      >
        {copied ? <Check size={15} /> : <Clipboard size={15} />}
        {copied ? (primary ? 'Prompt copied' : 'Copied') : label}
      </button>
      {manual && (
        <Modal title="Copy manually" onClose={() => setManual(false)}>
          <label className="field">
            Clipboard access is unavailable. Press ⌘C or Ctrl+C to copy the selected text.
            <textarea
              readOnly
              data-focus
              rows={5}
              value={text}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
        </Modal>
      )}
    </>
  );
}

export function Modal({
  title,
  children,
  onClose,
  onBack,
  large = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onBack?: () => void;
  large?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>('[data-focus]')?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={'modal' + (large ? ' modal--large' : '')}
      aria-label={title}
      ref={dialog}
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div className="modal-inner">
        <div className="modal-title">
          {onBack && (
            <button className="icon" onClick={onBack} aria-label="Back">
              <ArrowLeft size={18} />
            </button>
          )}
          <h2>{title}</h2>
          <button className="icon" onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function dateText(date: string) {
  return new Date(date).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function Age({ date }: { date: string }) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000));
  return (
    <time dateTime={date} title={dateText(date)}>
      {minutes === 0
        ? 'Just now'
        : minutes < 60
          ? `${minutes}m ago`
          : minutes < 1440
            ? `${Math.floor(minutes / 60)}h ago`
            : minutes < 10080
              ? `${Math.floor(minutes / 1440)}d ago`
              : new Date(date).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
    </time>
  );
}
