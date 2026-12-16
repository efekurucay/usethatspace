import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Artifact, LinkPreview } from '../src/model.js';
import { captureCover, jpegCover } from '../src/cover.js';
import { Frame } from './Preview.js';
import { Editor } from './editors/index.js';
import './link-preview.css';

function Screenshot({ artifact, done }: { artifact: Artifact; done: (image: string) => void }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current!;
    let active = true;
    const timeout = setTimeout(() => done(''), 8000);
    const timer = setInterval(async () => {
      if (artifact.kind === 'html' || el.querySelector('[role=status]')) return;
      clearInterval(timer);
      const image = await captureCover(el, jpegCover).catch(() => '');
      if (active) done(image);
    }, 300);
    return () => {
      active = false;
      clearInterval(timer);
      clearTimeout(timeout);
    };
  }, [artifact, done]);
  return (
    <div className="cover-source" inert aria-hidden="true">
      <div ref={root} style={{ width: 1200, height: 630 }}>
        {artifact.kind === 'html' ? (
          <Frame artifact={artifact} capabilities={false} onCover={done} />
        ) : (
          <Editor artifact={artifact} readOnly onChange={() => {}} />
        )}
      </div>
    </div>
  );
}

export function LinkCard({ preview, origin }: { preview: LinkPreview; origin: string }) {
  return (
    <div className="link-card">
      {preview.image && <img alt="Link cover" src={'data:image/jpeg;base64,' + preview.image} />}
      <strong>{preview.title}</strong>
      <span>{preview.description || 'Open a shared artifact in Use That Space.'}</span>
      <small>{new URL(origin).host}</small>
    </div>
  );
}

export function incomplete(preview?: LinkPreview) {
  return !!preview && (!preview.title.trim() || !preview.image);
}

export function PreviewFields({
  artifact,
  origin,
  locked,
  preview,
  change,
}: {
  artifact: Artifact;
  origin: string;
  locked: boolean;
  preview?: LinkPreview;
  change: Dispatch<SetStateAction<LinkPreview | undefined>>;
}) {
  const [source, setSource] = useState<File | 'auto' | 'failed'>('auto');
  const done = useCallback(
    (image: string) => {
      if (!image) setSource('failed');
      change((value) => value && { ...value, image });
    },
    [change],
  );

  const uploading = !!preview && !preview.image && !locked;
  useEffect(() => {
    if (!uploading || typeof source === 'string') return;
    if (source.size > 10 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(source.type)) {
      done('');
      return;
    }
    const url = URL.createObjectURL(source);
    const img = new Image();
    let active = true;
    img.src = url;
    img
      .decode()
      .then(() => {
        if (active) done(jpegCover(img));
      })
      .catch(() => {
        if (active) done('');
      });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [source, uploading, done]);

  if (locked) return <small className="quiet">Password protection keeps the link preview generic.</small>;
  function choose(next: File | 'auto') {
    setSource(next);
    change((value) => value && { ...value, image: '' });
  }
  return (
    <div className="form-stack preview-fields">
      <label className="row">
        <input
          type="checkbox"
          checked={!!preview}
          onChange={(e) => {
            setSource('auto');
            change(
              e.target.checked
                ? { title: artifact.title, description: artifact.summary.slice(0, 300), image: '' }
                : undefined,
            );
          }}
        />
        Customize link preview
      </label>
      {!preview ? (
        <small className="quiet">Use the standard Use That Space card.</small>
      ) : (
        <>
          <small>
            Anyone with the preview address can see this card without opening the artifact. Messaging apps can
            cache it. Check the text and cover before sharing.
          </small>
          <label className="field">
            Preview title
            <input
              required
              maxLength={160}
              value={preview.title}
              onChange={(e) => change({ ...preview, title: e.target.value })}
            />
          </label>
          <label className="field">
            Preview description
            <textarea
              rows={2}
              maxLength={300}
              value={preview.description}
              onChange={(e) => change({ ...preview, description: e.target.value })}
            />
          </label>
          <div className="row">
            <label className="btn small upload-cover">
              Upload cover
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) choose(file);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              className="btn small"
              disabled={source === 'auto' && !preview.image}
              onClick={() => choose('auto')}
            >
              Capture again
            </button>
          </div>
          {source === 'failed' ? (
            <small role="alert">Could not create a cover. Upload a JPEG, PNG or WebP up to 10 MiB.</small>
          ) : (
            !preview.image && <small role="status">Preparing cover…</small>
          )}
          {!preview.image && source === 'auto' && <Screenshot artifact={artifact} done={done} />}
          <LinkCard preview={preview} origin={origin} />
        </>
      )}
    </div>
  );
}
