import { useEffect, useRef, useState } from 'react';
import { Problem, type Artifact } from '../src/model.js';
import { Modal, Notice, reason, request, root } from './ui.js';
import { useApiAccess } from './ApiAccess.js';

type Props = { artifact: Artifact; capabilities: boolean };

export function Frame({ artifact, capabilities, onCover }: Props & { onCover?: (jpeg: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { request: apiRequest, dialog } = useApiAccess();
  const ask = useRef<((allow: boolean) => void) | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  function answer(allow: boolean) {
    ask.current?.(allow);
    ask.current = undefined;
    setAsking(false);
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const route = root + '/' + artifact.id + '/state';
    let port: MessagePort | undefined;
    let approval: Promise<boolean> | undefined;
    async function operate(op: string, input: unknown) {
      if (!capabilities || signal.aborted)
        throw new Problem(403, 'Open the saved owner preview to use app services.');
      if (document.querySelector('dialog[open]') || (ask.current && op === 'request'))
        throw new Problem(409, 'Finish the open dialog first.');
      if (op === 'request') {
        return apiRequest(input, async () => {
          const { rev } = await request<{ rev: number }>(root + '/' + artifact.id + '/head');
          if (rev !== artifact.rev || signal.aborted) throw new Problem(409, 'Reopen the latest revision.');
        });
      }
      if (op !== 'read' && op !== 'write') throw new Problem(400, 'Unknown operation');
      approval ??= new Promise<boolean>((resolve) => {
        ask.current = resolve;
        setAsking(true);
      });
      if (!(await approval) || signal.aborted)
        throw new Problem(403, 'Private app data is disabled for this preview.');
      if (op === 'read') return request(route + '?rev=' + artifact.rev);
      if (!input || typeof input !== 'object' || !('value' in input) || !('expected' in input))
        throw new Problem(400, 'Provide JSON data and its last read version.');
      return request(route, 'PUT', { rev: artifact.rev, expected: input.expected, value: input.value });
    }
    const receive = async (event: MessageEvent) => {
      if (
        event.data !== 'uts-frame-ready' ||
        event.origin !== 'null' ||
        event.source !== frame.current?.contentWindow ||
        !event.ports[0]
      )
        return;
      window.removeEventListener('message', receive);
      const peer = event.ports[0];
      port = peer;
      peer.onmessage = async ({ data }) => {
        if (onCover && !signal.aborted && typeof data?.cover === 'string') {
          peer.close();
          onCover(
            data.cover.length <= 512 * 1024 && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(data.cover) ? data.cover : '',
          );
          return;
        }
        if (!Number.isSafeInteger(data?.id) || signal.aborted) return;
        try {
          const result = await operate(data.op, data.input);
          if (!signal.aborted) peer.postMessage({ id: data.id, result });
        } catch (e) {
          if (!signal.aborted)
            peer.postMessage({
              id: data.id,
              error: reason(e),
              status: e instanceof Problem ? e.status : 400,
            });
        }
      };
      try {
        const bundle = /\.[jt]sx$/i.test(artifact.entry)
          ? await (await import('./bundle.js')).preparePreview(artifact, signal)
          : { entry: artifact.entry, files: artifact.files };
        if (!signal.aborted) peer.postMessage({ ...bundle, capabilities, cover: !!onCover });
      } catch (e) {
        if (!signal.aborted) setError(reason(e));
      }
    };
    window.addEventListener('message', receive);
    if (frame.current) frame.current.src = '/frame';
    return () => {
      controller.abort();
      ask.current?.(false);
      port?.close();
      window.removeEventListener('message', receive);
    };
  }, [artifact, capabilities, apiRequest, onCover]);
  if (error) return <Notice message={error} />;
  return (
    <>
      <iframe
        ref={frame}
        style={{ width: '100%', height: '100%', border: 0, display: 'block', background: 'white' }}
        title="Artifact preview"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
      />
      {asking && (
        <Modal title="Allow private app data?" onClose={() => answer(false)}>
          <div className="form-stack">
            <p>
              <strong>
                {artifact.title} · r{artifact.rev}
              </strong>{' '}
              wants to read and replace its saved data for this preview.
            </p>
            <p>
              This includes data saved by other revisions of this app. Shared links and exports exclude it.
              Only allow code you trust.
            </p>
            <div className="row">
              <button className="btn" data-focus onClick={() => answer(false)}>
                Deny
              </button>
              <button className="btn primary" onClick={() => answer(true)}>
                Allow for this preview
              </button>
            </div>
          </div>
        </Modal>
      )}
      {dialog}
    </>
  );
}

function LivePreview({ artifact, capabilities }: Props) {
  const [snapshot, setSnapshot] = useState({ artifact, key: 0 });
  useEffect(() => {
    if (artifact.files === snapshot.artifact.files && artifact.entry === snapshot.artifact.entry) return;
    const timer = setTimeout(() => setSnapshot((v) => ({ artifact, key: v.key + 1 })), 250);
    return () => clearTimeout(timer);
  }, [artifact, snapshot]);
  return <Frame key={snapshot.key} artifact={snapshot.artifact} capabilities={capabilities} />;
}

export function Preview(props: Props) {
  // Revoke the port immediately at every trust boundary, before debouncing draft edits.
  return (
    <LivePreview key={[props.artifact.id, props.artifact.rev, props.capabilities].join(':')} {...props} />
  );
}
