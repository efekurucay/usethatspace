import { lazy, Suspense } from 'react';
import type { Kind } from '../../src/model.js';
import { type EditorProps } from './common.js';
import './editors.css';
export { templates } from './templates.js';

const Responses = lazy(() => import('./Responses.js'));
const views = {
  poll: Responses,
  availability: Responses,
  docs: lazy(() => import('./Documents.js').then((m) => ({ default: m.DocumentView }))),
  slides: lazy(() => import('./Documents.js').then((m) => ({ default: m.Slides }))),
  mindmap: lazy(() => import('./Documents.js').then((m) => ({ default: m.MindMap }))),
  dashboard: lazy(() => import('./Tables.js').then((m) => ({ default: m.Dashboard }))),
  sheets: lazy(() => import('./Tables.js').then((m) => ({ default: m.Sheets }))),
  data: lazy(() => import('./DataView.js')),
  design: lazy(() => import('./Visual.js').then((m) => ({ default: m.Canvas }))),
  whiteboard: lazy(() => import('./Whiteboard.js')),
  'design-system': lazy(() => import('./Visual.js').then((m) => ({ default: m.DesignSystem }))),
} satisfies Record<Exclude<Kind, 'html'>, unknown>;

export function Editor(props: EditorProps) {
  const { artifact, onChange, readOnly } = props;
  const { files, entry, kind } = artifact;
  if (kind === 'html') return null;
  const View = views[kind];
  const write = (value: string) => {
    if (!readOnly) onChange({ ...files, [entry]: value });
  };
  return (
    <div className={'uts-editor uts-kind-' + kind}>
      <Suspense fallback={<div role="status">Loading preview…</div>}>
        <View {...props} text={files[entry]} write={write} />
      </Suspense>
    </div>
  );
}
