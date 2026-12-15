# Artifact editors

## Contract

[Editor](../../web/editors/index.tsx) chooses a lazy-loaded view from the artifact kind. [Templates](../../web/editors/templates.ts) contain editable examples for each kind. Each draft names an `entry` in a map of file paths to text. A write replaces the map in the browser's active draft while retaining unrelated files. Only saving the draft commits a revision.

Use **Source** to edit a file directly or recover a file that fails to render. History and public previews disable writes. Selections, slide position, branch expansion, dashboard filters, chart type and zoom are temporary viewer state.

**Sharing exposes all files of the selected revision.** Never keep private notes, credentials or hidden source tables in a bundle intended for public viewing. A collapsed branch, chart filter or visually hidden layer provides no access control.

## Authoring guide

| Kind                   | Entry                       | Reader and interactions                                                                                                                                                                                                                                                                                       |
| ---------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `html`                 | `index.html`, JSX or TSX    | The [isolated preview](../../web/Preview.tsx) displays an HTML page or a [React entry with bundled npm packages](react.md).                                                                                                                                                                                   |
| `docs`                 | Markdown                    | [DocumentView](../../web/editors/Documents.tsx) supports headings, lists, tables, fenced code, links, task lists with direct checkbox editing in the owner entry, local raster images, diagrams and browser print. Switch between additional Markdown files in the document menu. Use Source for those files. |
| `slides`               | Markdown                    | [Slides](../../web/editors/Documents.tsx) uses a standalone `---` line between slides. Fenced code can include that line. Add, duplicate, reorder, delete, present with arrow keys or print the deck. Maximum 150 slides.                                                                                     |
| `mindmap`              | Markdown outline            | [MindMap](../../web/editors/Documents.tsx) renders a heading and bullet hierarchy. Use two spaces per indentation level. Branches collapse independently. Up to 500 nonblank lines and 12 displayed levels.                                                                                                   |
| `dashboard`            | CSV, TSV or JSON            | [Dashboard](../../web/editors/Tables.tsx) accepts a table with headers or a JSON array of flat records. Sort and filter, select a label and numeric metric, then switch between bar and line views. Totals cover all matching rows. The chart and table show the current 30-row page.                         |
| `sheets`               | CSV or TSV                  | [Sheets](../../web/editors/Tables.tsx) treats each tabular file as a tab. Edit cells, paste tab-separated ranges, add rows, columns or tabs and calculate in the formula bar.                                                                                                                                 |
| `data`                 | JSON, YAML, XML, CSV or TSV | [DataView](../../web/editors/DataView.tsx) shows a collapsible tree with validation and source editing. Export the parsed value as JSON or YAML. CSV export requires tabular data. Conversion can lose comments, attribute conventions and type details. Preserve the source for lossless interchange.        |
| `poll`, `availability` | JSON | [Responses](responses.md) provides single or multiple choice, a time zone aware availability grid and optional visitor submissions. |
| `whiteboard`           | Excalidraw scene JSON       | [Whiteboard](../../web/editors/Whiteboard.tsx) provides an infinite canvas, arrows, labels, freehand strokes, images and Excalidraw, PNG and SVG downloads. |
| `design`               | JSON shape array            | [Canvas](../../web/editors/Visual.tsx) supports dragging, labeling, resizing via dimensions, coloring and reordering layers, freehand strokes, duplicate, remove, SVG and PNG export.                                                                                                                         |
| `design-system`        | JSON token object           | [DesignSystem](../../web/editors/Visual.tsx) previews color, typography, radius, spacing and contrast ratios. Export CSS custom properties for use in other bundles.                                                                                                                                          |

## Invariants and failures

### Markdown

The Markdown reader ignores raw HTML. External HTTP and HTTPS links open in a separate tab with referrer suppressed. Images resolve only to PNG, JPEG, GIF or WebP data URLs in the file map. Reference the bundle-relative filename, for example `![Map](assets/map.png)`. Documents and individual slides over 100,000 UTF-16 code units require Source.

A fenced `mermaid` block renders locally via [beautiful-mermaid](https://github.com/lukilabs/beautiful-mermaid) when its syntax is supported. [diagramImage](../../web/editors/diagram.ts) limits the input to 4,000 code units and 80 segments delimited by newlines or semicolons. It rejects style, click and initialization directives and removes the font import. The result is an [SVG image](https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image), never inline markup. Rejected blocks and failed renders stay readable as source.

```mermaid
flowchart LR
  Draft --> Review
  Review --> Release
```

### Tables and data

[Grid parsing](../../src/grid.ts) preserves quoted fields, embedded newlines and leading zeros. Grid edits serialize with LF and may normalize CSV quoting. In a cell, Shift+Enter inserts a line break and Enter moves down. Pasting text without tabs preserves line breaks in the cell. The formula bar accepts multiline text including tabs. Sheets reject Base64 data URLs on both read and write. Limits are 10,000 rows and 256 columns.

The [data reader](../../web/editors/data.ts) limits interactive data files to two million UTF-16 code units and record-array dashboards to 250,000 cells. YAML aliases, XML document types and custom entity declarations are disabled. The tree limits display depth to 32 and expands large collections in batches.

[calculator](../../web/editors/formula.ts) accepts formulas beginning with `=`. Use cell references, parentheses, `+`, `-`, `*`, `/`, or a rectangular range passed to `SUM`, `MIN`, `MAX`, `AVERAGE` or `COUNT`. Examples include `=B2*C2` and `=SUM(D2:D5)`.

To reference a UTF-8 CSV or TSV tab in the same artifact, quote its exact case-sensitive path including the extension. Use `='Sales 2026.csv'!B2` for one cell and `=SUM('Sales 2026.csv'!B2:B4)` for a range. Double an apostrophe inside the path, as in `='Q1/İpek''s.tsv'!A1`. Unqualified references resolve inside the tab containing the formula. Update references by hand when renaming files.

The parser reads referenced tabs on demand from the displayed revision or draft. It cannot fetch URLs or execute arbitrary code. Missing, invalid and binary tabs return `#REF!`. Cycles across tabs return `#CYCLE!`. Formula limits are 512 characters, 64 nested formulas, 128 nested operands, 4,096 characters per text result and 10,000 cell reads per result. Exceeding a limit returns `#LIMIT!`.

The data viewer escapes formula-like values in converted CSV downloads. Source files and the original ZIP retain the author's formulas. Check any untrusted file before opening it in external spreadsheet software.

### Whiteboard

**New artifact → Whiteboard** accepts a UTF-8 `.excalidraw` file or starts from an editable example. Use **Source** to edit JSON, replace the entry or repair an invalid file. [Scene validation](../../web/editors/board.ts) accepts Excalidraw version 2 with up to 3,000 elements and embedded PNG, JPEG, GIF and WebP files. **Add image** accepts files up to 7 MiB each. The entire bundle including base64 data must fit in 10 MiB.

Agents can supply a compact array of up to 300 [shapes](#canvas-and-themes) in `board.json`. Signed arrow displacements and relative pen points are preserved. The first drawing edit writes native scene JSON to the same draft entry. Read the entry before patching it. Keep element IDs, bindings, original text, displayed text and referenced images consistent.

Opening, panning, zooming and exporting leave the source untouched. Save commits the current draft while retaining the other files and the original revision. History and share links allow navigation and downloads. There is no live co-editing. Export as `.excalidraw` for editing or PNG for a fixed appearance. SVG export strips clickable links and relies on the viewer's fonts.

### Canvas and themes

[Shape validation](../../web/editors/shapes.ts) accepts an array of up to 300 layers on a 1024 × 600 surface. Later elements appear above earlier ones. Coordinates and dimensions are numbers from −4096 through 4096. Width and height must be positive for shapes other than arrows and pen strokes. Arrows use signed dimensions as a displacement. Pen points are offsets from the stroke origin, with at most 1,500 pairs per stroke. Supported types are `rect`, `ellipse`, `text`, `note`, `diamond`, `arrow` and `pen`. Colors use six hex digits. Optional text is limited to 1,000 characters and type size to 8–120. Keep important content inside the visible bounds when exporting.

```json
[
  { "type": "note", "x": 60, "y": 80, "width": 190, "height": 110, "text": "Review", "color": "#f7df95" },
  { "type": "arrow", "x": 260, "y": 135, "width": 115, "height": 0, "color": "#343645" }
]
```

Themes require the four named colors below, a generic font family (`serif`, `sans-serif` or `monospace`) and numeric pixel values from 0 to 64 for spacing and corner radius. The sample uses [relative luminance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) to display contrast. It does not certify an entire design.

```json
{
  "colors": { "ink": "#0f3937", "surface": "#faf6e9", "accent": "#126857", "highlight": "#ffcf84" },
  "font": "serif",
  "radius": 12,
  "spacing": 20
}
```

## Verification

[Unit tests](../../tests/editors.test.ts) cover templates, parsing, formulas, validation and diagram isolation. [Editor browser tests](../../e2e/editors.spec.ts) exercise authoring, persistence, exports and interactive charts. [Whiteboard tests](../../e2e/whiteboard.spec.ts) cover import, local font loading, scene revisions, downloads and reader controls. [Workspace tests](../../e2e/workspace.spec.ts) check the shared and owner views at phone width and exercise the HTML sandbox.

Run `npm run check`, `npm test`, `npm run build` and `npm run e2e` from the repository root. Future interoperability work belongs in the [roadmap](../roadmap.md).
