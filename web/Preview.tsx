import { useEffect, useRef, useState } from 'react';
import type { Artifact } from '../src/model.js';

function Frame({ artifact }: { artifact: Artifact }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.data !== 'uts-frame-ready' ||
        event.origin !== 'null' ||
        event.source !== frame.current?.contentWindow ||
        !event.ports[0]
      )
        return;
      window.removeEventListener('message', receive);
      event.ports[0].postMessage({ entry: artifact.entry, files: artifact.files });
      event.ports[0].close();
    };
    window.addEventListener('message', receive);
    if (frame.current) frame.current.src = '/frame';
    return () => window.removeEventListener('message', receive);
  }, []);
  return (
    <iframe
      ref={frame}
      style={{ width: '100%', height: '100%', border: 0, display: 'block', background: 'white' }}
      title="Artifact preview"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
    />
  );
}
export function Preview({ artifact }: { artifact: Artifact }) {
  const [snapshot, setSnapshot] = useState({ artifact, key: 0 });
  useEffect(() => {
    if (artifact.files === snapshot.artifact.files && artifact.entry === snapshot.artifact.entry) return;
    const timer = setTimeout(() => setSnapshot((v) => ({ artifact, key: v.key + 1 })), 250);
    return () => clearTimeout(timer);
  }, [artifact, snapshot]);
  return <Frame key={snapshot.key} artifact={snapshot.artifact} />;
}
