import type { ReactNode } from 'react';
import type { Artifact, Files } from '../../src/model.js';

export interface EditorProps {
  artifact: Artifact;
  readOnly: boolean;
  onChange: (files: Files) => void;
}

export interface ViewProps extends EditorProps {
  text: string;
  write: (next: string) => void;
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="uts-tools">{children}</div>;
}

export function Invalid({ reason }: { reason: unknown }) {
  return (
    <div role="alert" className="uts-invalid">
      {reason instanceof Error ? reason.message : 'This file cannot be displayed.'}
    </div>
  );
}

export function Source({ text, write, label }: Pick<ViewProps, 'text' | 'write'> & { label: string }) {
  return (
    <textarea
      className="uts-source"
      aria-label={label}
      spellCheck={false}
      value={text}
      onChange={(event) => write(event.target.value)}
    />
  );
}

export function parseResult<T>(read: () => T) {
  try {
    return { value: read(), error: null };
  } catch (reason) {
    return { error: reason instanceof Error ? reason : Error('Unable to read this file.') };
  }
}

export function downloadFile(name: string, data: string | Blob) {
  const blob = typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
