import { useRef, useState, type MouseEvent } from 'react';
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  Excalidraw,
  exportToBlob,
  exportToSvg,
  getDataURL,
  hashElementsVersion,
  MainMenu,
  serializeAsJSON,
} from '@excalidraw/excalidraw';
import type { FileId } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, ExcalidrawImperativeAPI, ExcalidrawProps } from '@excalidraw/excalidraw/types';
import { Download, ImagePlus, Maximize } from 'lucide-react';
import { assertBoard, readBoard } from './board.js';
import { downloadFile, Invalid, parseResult, Toolbar, type ViewProps } from './common.js';
import '@excalidraw/excalidraw/index.css';
import './whiteboard.css';

const options: ExcalidrawProps['UIOptions'] = {
  canvasActions: {
    export: false,
    loadScene: false,
    saveAsImage: false,
    saveToActiveFile: false,
    toggleTheme: false,
  },
  // The native tool also imports SVG, embedded scenes and remote images from HTML paste.
  tools: { image: false },
};

function blockLink(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('a[href]')) event.preventDefault();
}

function load(text: string, key: number) {
  return { text, key, initial: parseResult(() => readBoard(text)) };
}

export default function Whiteboard({ text, artifact, write, readOnly }: ViewProps) {
  const [board, setBoard] = useState(() => load(text, 0));
  const [error, setError] = useState('');
  // A discard can replace the source without advancing the revision. Only external changes reset undo.
  if (text !== board.text) {
    setBoard(load(text, board.key + 1));
    setError('');
  }
  if (!board.initial.value) return <Invalid reason={board.initial.error} />;
  return (
    <>
      {error && (
        <div role="alert" className="bar-message">
          {error}
        </div>
      )}
      <Scene
        key={board.key}
        initial={board.initial.value}
        title={artifact.title}
        readOnly={readOnly}
        warn={setError}
        save={(value) => {
          try {
            const files = { ...artifact.files, [artifact.entry]: value };
            if (new Blob(Object.values(files)).size > 10 * 1024 * 1024)
              throw Error('This edit exceeds the 10 MiB artifact limit. The last valid draft is shown.');
            assertBoard(JSON.parse(value));
            setError('');
            setBoard({ ...board, text: value });
            write(value);
          } catch (e) {
            setError(
              e instanceof Error ? e.message : 'Cannot save this edit. The last valid draft is shown.',
            );
            setBoard(load(text, board.key + 1));
          }
        }}
      />
    </>
  );
}

function Scene({
  initial,
  title,
  readOnly,
  save,
  warn,
}: {
  initial: ReturnType<typeof readBoard>;
  title: string;
  readOnly: boolean;
  save: (value: string) => void;
  warn: (message: string) => void;
}) {
  const editor = useRef<ExcalidrawImperativeAPI | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const previous = useRef<string | null>(null);
  const onChange: ExcalidrawProps['onChange'] = (elements, state, files) => {
    if (state.cursorButton === 'down') return;
    // onChange also reports selection, pan, layout and zoom. Persist only the exported scene.
    const version = [
      hashElementsVersion(elements),
      state.viewBackgroundColor,
      state.gridModeEnabled,
      state.gridSize,
      state.gridStep,
    ].join('/');
    const last = previous.current;
    previous.current = version;
    if (last === null) {
      editor.current?.scrollToContent(undefined, { fitToContent: true, maxZoom: 1 });
    } else if (!readOnly && last !== version) {
      save(serializeAsJSON(elements, state, files, 'local'));
    }
  };
  const onPaste: ExcalidrawProps['onPaste'] = (data) => {
    if (readOnly) return false;
    if (data.elements) {
      try {
        assertBoard({
          type: 'excalidraw',
          version: 2,
          elements: data.elements,
          appState: {},
          files: data.files ?? {},
        });
      } catch {
        warn('Paste a valid drawing, local raster image or plain text.');
        return false;
      }
    }
    return true;
  };

  async function addImage(file?: File) {
    const api = editor.current;
    if (!file || !api || readOnly) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 7 * 1024 * 1024) {
      return warn('Choose a PNG, JPEG, WebP or GIF up to 7 MiB.');
    }
    try {
      const dataURL = await getDataURL(file);
      const image = new Image();
      image.src = dataURL;
      await image.decode();
      if (!picker.current || api !== editor.current) return;
      const { width, height, scrollX, scrollY, zoom } = api.getAppState();
      const scale = Math.min(1, (width * 0.6) / image.width, (height * 0.6) / image.height) / zoom.value;
      const w = image.width * scale;
      const h = image.height * scale;
      const fileId = crypto.randomUUID() as FileId;
      const [item] = convertToExcalidrawElements([
        {
          type: 'image',
          fileId,
          status: 'saved',
          width: w,
          height: h,
          x: (width / zoom.value - w) / 2 - scrollX,
          y: (height / zoom.value - h) / 2 - scrollY,
        },
      ]);
      api.addFiles([
        { id: fileId, mimeType: file.type as BinaryFileData['mimeType'], dataURL, created: Date.now() },
      ]);
      api.updateScene({
        elements: [...api.getSceneElementsIncludingDeleted(), item],
        appState: { selectedElementIds: { [item.id]: true } },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    } catch {
      warn('Unable to insert this image.');
    }
  }

  async function download(format: 'svg' | 'png' | 'excalidraw') {
    const api = editor.current;
    if (!api) return;
    try {
      const elements = api.getSceneElements();
      const files = api.getFiles();
      const { viewBackgroundColor } = api.getAppState();
      const scene = { elements, files, appState: { viewBackgroundColor, exportBackground: true } };
      if (format === 'excalidraw') {
        const json = serializeAsJSON(elements, api.getAppState(), files, 'local');
        downloadFile('board.excalidraw', new Blob([json], { type: 'application/json' }));
      } else if (!elements.length) {
        warn('This board has no shapes to export.');
      } else if (format === 'png') {
        downloadFile('board.png', await exportToBlob({ ...scene, maxWidthOrHeight: 4096 }));
      } else {
        const svg: SVGSVGElement = await exportToSvg({ ...scene, skipInliningFonts: true });
        svg.querySelectorAll('a').forEach((link) => link.replaceWith(...link.childNodes));
        downloadFile('board.svg', new Blob([svg.outerHTML], { type: 'image/svg+xml' }));
      }
    } catch {
      warn('Unable to export this drawing. Try downloading the Excalidraw file.');
    }
  }

  return (
    <>
      <Toolbar>
        <button
          aria-label="Fit to content"
          title="Fit to content"
          onClick={() => editor.current?.scrollToContent(undefined, { fitToContent: true, maxZoom: 1 })}
        >
          <Maximize size={15} />
        </button>
        {!readOnly && (
          <>
            <input
              hidden
              type="file"
              ref={picker}
              accept="image/png,image/jpeg,image/gif,image/webp"
              aria-label="Whiteboard image"
              onChange={(e) => {
                void addImage(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button onClick={() => picker.current?.click()}>
              <ImagePlus size={15} /> Add image
            </button>
          </>
        )}
        <button className="uts-end" onClick={() => void download('excalidraw')}>
          <Download size={15} /> Excalidraw
        </button>
        <button onClick={() => void download('svg')}>SVG</button>
        <button onClick={() => void download('png')}>PNG</button>
      </Toolbar>
      <div
        className="uts-board"
        role="region"
        aria-label={title}
        onDropCapture={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void addImage(event.dataTransfer.files[0]);
        }}
        onPasteCapture={(event) => {
          const file = event.clipboardData.files[0];
          if (!file) return;
          event.preventDefault();
          event.stopPropagation();
          void addImage(file);
        }}
        onClickCapture={blockLink}
        onAuxClickCapture={blockLink}
      >
        <Excalidraw
          initialData={initial}
          excalidrawAPI={(api) => {
            editor.current = api;
          }}
          viewModeEnabled={readOnly}
          UIOptions={options}
          onChange={onChange}
          onPaste={onPaste}
          validateEmbeddable={false}
          renderEmbeddable={() => <span>Embedded content is disabled.</span>}
          onLinkOpen={(_, event) => event.preventDefault()}
          aiEnabled={false}
        >
          <MainMenu>
            <MainMenu.DefaultItems.SearchMenu />
            {!readOnly && <MainMenu.DefaultItems.ChangeCanvasBackground />}
            {!readOnly && <MainMenu.DefaultItems.ClearCanvas />}
          </MainMenu>
        </Excalidraw>
      </div>
    </>
  );
}
