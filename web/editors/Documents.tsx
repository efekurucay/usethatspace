import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Maximize2,
  PanelLeft,
  Plus,
  Printer,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Files } from '../../src/model.js';
import { Invalid, parseResult, Source, Toolbar, type ViewProps } from './common.js';
import { diagramImage } from './diagram.js';
import { outline, splitSlides, type Branch } from './outline.js';

function Diagram({ text }: { text: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () =>
        void diagramImage(text).then((url) => {
          if (active) setSrc(url);
        }),
      150,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [text]);
  return src ? <img src={src} alt="Mermaid diagram" onError={() => setSrc(null)} /> : <code>{text}</code>;
}

const TaskStart = createContext<number | undefined>(undefined);

function Task({ text, write, checked }: { text: string; write?: ViewProps['write']; checked: boolean }) {
  const start = useContext(TaskStart);
  const item =
    start === undefined
      ? undefined
      : /^(?:[-*+]|\d+[.)])[ \t]+\[([ xX])\][ \t]+([^\r\n]+)/.exec(text.slice(start));
  if (!write || !item || start === undefined || checked !== (item[1] !== ' '))
    return <input type="checkbox" checked={checked} disabled />;
  const mark = start + item[0].indexOf('[') + 1;
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={item[2]}
      onChange={() => write(text.slice(0, mark) + (checked ? ' ' : 'x') + text.slice(mark + 1))}
    />
  );
}

function RenderText({ text, files, write }: { text: string; files: Files; write?: ViewProps['write'] }) {
  if (text.length > 100_000)
    return <Invalid reason={Error('Use the source view for documents over 100,000 characters.')} />;
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      components={{
        li: ({ node, className, children }) => (
          <li className={className}>
            <TaskStart.Provider value={node?.position?.start.offset}>{children}</TaskStart.Provider>
          </li>
        ),
        input: ({ checked }) => <Task text={text} write={write} checked={!!checked} />,
        code: ({ className, children }) =>
          className === 'language-mermaid' && typeof children === 'string' ? (
            <Diagram key={children} text={children} />
          ) : (
            <code>{children}</code>
          ),
        a: ({ href, children }) =>
          href && /^https?:\/\//i.test(href) ? (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ) : (
            <span>{children}</span>
          ),
        img: ({ src, alt }) => {
          const image = typeof src === 'string' ? files[src.replace(/^\.\//, '')] : '';
          return typeof image === 'string' && /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(image) ? (
            <img alt={alt ?? ''} src={image} />
          ) : (
            <span>{alt}</span>
          );
        },
      }}
    >
      {text}
    </Markdown>
  );
}

export function DocumentView({ artifact, readOnly, text, write }: ViewProps) {
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState('');
  const tabs = [
    artifact.entry,
    ...Object.keys(artifact.files).filter((f) => f !== artifact.entry && /\.md$/i.test(f)),
  ];
  const file = tabs.includes(active) ? active : artifact.entry;
  const doc = file === artifact.entry ? text : artifact.files[file];
  return (
    <>
      <Toolbar>
        {tabs.length > 1 && (
          <select
            aria-label="Document"
            value={file}
            onChange={(e) => {
              setActive(e.target.value);
              setEditing(false);
            }}
          >
            {tabs.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
        {!readOnly && file === artifact.entry && (
          <button aria-pressed={editing} onClick={() => setEditing(!editing)}>
            <PanelLeft size={15} /> {editing ? 'Hide editor' : 'Edit Markdown'}
          </button>
        )}
        <span>{doc.trim() ? doc.trim().split(/\s+/).length.toLocaleString() : 0} words</span>
        <button className="uts-end" onClick={() => window.print()}>
          <Printer size={15} /> Print
        </button>
      </Toolbar>
      <div className="uts-split">
        {editing && !readOnly && file === artifact.entry && (
          <Source label="Markdown" text={text} write={write} />
        )}
        <div className="uts-scroll">
          <article className="uts-prose uts-page">
            <RenderText
              text={doc}
              files={artifact.files}
              write={!readOnly && file === artifact.entry ? write : undefined}
            />
          </article>
        </div>
      </div>
    </>
  );
}

export function Slides({ artifact, text, write, readOnly }: ViewProps) {
  const slides = useMemo(() => splitSlides(text), [text]);
  const [current, setCurrent] = useState(0);
  const index = Math.min(current, slides.length - 1);
  const [editing, setEditing] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const deck = useRef<HTMLDivElement>(null);
  const goto = (slide: number) => setCurrent(Math.max(0, Math.min(slides.length - 1, slide)));
  useEffect(() => {
    const leave = () => {
      if (!document.fullscreenElement) setPresenting(false);
    };
    document.addEventListener('fullscreenchange', leave);
    return () => document.removeEventListener('fullscreenchange', leave);
  }, []);
  const act = (content: string[], next: number) => {
    setCurrent(next);
    write(content.join('\n---\n'));
  };
  const move = (to: number) => {
    const next = [...slides];
    next.splice(to, 0, ...next.splice(index, 1));
    act(next, to);
  };
  if (slides.length > 150)
    return <Invalid reason={Error('Split this deck into sections of up to 150 slides.')} />;
  const adding = (content: string) => {
    const next = [...slides];
    next.splice(index + 1, 0, content);
    act(next, index + 1);
    setEditing(true);
  };
  const slide = (content: string) => (
    <article className="uts-prose uts-slide">
      <RenderText text={content} files={artifact.files} />
    </article>
  );
  return (
    <div
      className={'uts-deck' + (presenting ? ' is-presenting' : '')}
      ref={deck}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLTextAreaElement) return;
        if (e.key === 'ArrowRight') goto(index + 1);
        else if (e.key === 'ArrowLeft') goto(index - 1);
        else if (e.key === 'Escape') setPresenting(false);
      }}
    >
      <Toolbar>
        <button title="Previous slide" disabled={index === 0} onClick={() => goto(index - 1)}>
          <ChevronLeft size={16} />
        </button>
        <span>
          {index + 1} / {slides.length}
        </span>
        <button title="Next slide" disabled={index === slides.length - 1} onClick={() => goto(index + 1)}>
          <ChevronRight size={16} />
        </button>
        {!readOnly && !presenting && (
          <>
            <button aria-pressed={editing} onClick={() => setEditing(!editing)}>
              <PanelLeft size={15} /> Edit slide
            </button>
            <button
              onClick={() => adding('# New slide\n\nAdd your message.')}
              disabled={slides.length === 150}
            >
              <Plus size={15} /> Slide
            </button>
            <button
              title="Duplicate slide"
              onClick={() => adding(slides[index])}
              disabled={slides.length === 150}
            >
              <Copy size={15} />
            </button>
            <button title="Move earlier" disabled={!index} onClick={() => move(index - 1)}>
              <ArrowUp size={15} />
            </button>
            <button title="Move later" disabled={index === slides.length - 1} onClick={() => move(index + 1)}>
              <ArrowDown size={15} />
            </button>
            <button
              title="Delete slide"
              disabled={slides.length === 1}
              onClick={() => {
                if (window.confirm('Remove this slide?'))
                  act(
                    slides.filter((_, i) => i !== index),
                    Math.max(0, index - 1),
                  );
              }}
            >
              <Trash2 size={15} />
            </button>
          </>
        )}
        {!presenting && (
          <button title="Print deck" className="uts-end" onClick={() => window.print()}>
            <Printer size={15} />
          </button>
        )}
        <button
          onClick={() => {
            if (presenting) {
              if (document.fullscreenElement) void document.exitFullscreen();
              setPresenting(false);
            } else {
              setPresenting(true);
              deck.current?.focus();
              void deck.current?.requestFullscreen?.().catch(() => {});
            }
          }}
        >
          <Maximize2 size={15} />
          {presenting ? 'Exit' : 'Present'}
        </button>
      </Toolbar>
      <div className="uts-split">
        {!readOnly && editing && !presenting && (
          <Source
            label="Slide Markdown"
            text={slides[index]}
            write={(value) =>
              act(
                slides.map((s, i) => (i === index ? value : s)),
                index,
              )
            }
          />
        )}
        <div className="uts-stage">{slide(slides[index])}</div>
      </div>
      {!presenting && (
        <div className="uts-rail">
          {slides.map((s, i) => (
            <button key={i} onClick={() => goto(i)} aria-pressed={i === index}>
              <small>{String(i + 1).padStart(2, '0')}</small>
              {s
                .trim()
                .split('\n')[0]
                .replace(/^#+\s*/, '') || 'Untitled'}
            </button>
          ))}
        </div>
      )}
      <div className="uts-print-deck">
        {slides.map((s, i) => (
          <section key={i}>{slide(s)}</section>
        ))}
      </div>
    </div>
  );
}

function Node({ item }: { item: Branch }) {
  const [open, setOpen] = useState(true);
  if (!item.children.length)
    return (
      <li>
        <span>{item.name}</span>
      </li>
    );
  return (
    <li>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        {item.name}
        <small>{open ? '−' : '+'}</small>
      </button>
      {open && <Tree branches={item.children} />}
    </li>
  );
}
function Tree({ branches }: { branches: Branch[] }) {
  return (
    <ul>
      {branches.map((item) => (
        <Node key={item.line} item={item} />
      ))}
    </ul>
  );
}

export function MindMap({ text, write, readOnly }: ViewProps) {
  const [editing, setEditing] = useState(false);
  const [scale, setScale] = useState(1);
  const map = useMemo(() => parseResult(() => outline(text)), [text]);
  return (
    <>
      <Toolbar>
        {!readOnly && (
          <button aria-pressed={editing} onClick={() => setEditing(!editing)}>
            <PanelLeft size={15} /> Edit outline
          </button>
        )}
        <button title="Zoom out" className="uts-end" onClick={() => setScale(Math.max(0.5, scale - 0.25))}>
          <ZoomOut size={15} />
        </button>
        <button title="Reset zoom" onClick={() => setScale(1)}>
          {Math.round(scale * 100)}%
        </button>
        <button title="Zoom in" onClick={() => setScale(Math.min(2.5, scale + 0.25))}>
          <ZoomIn size={15} />
        </button>
      </Toolbar>
      <div className="uts-split">
        {editing && !readOnly && <Source label="Mind map outline" text={text} write={write} />}
        <div className="uts-scroll uts-grid">
          {map.error ? (
            <Invalid reason={map.error} />
          ) : (
            <div className="uts-map" style={{ fontSize: scale * 15 }}>
              {map.value?.length ? (
                <Tree branches={map.value} />
              ) : (
                'Add a heading and a list to your outline.'
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
