# PDF Text Editor & Payload Inspector — Architecture

> Single source of truth for the codebase. Supersedes `dx_and_tracing_architecture.md`.

---

## 1. Project Overview

A React/Vite tool for inspecting and correcting OCR errors in PDFs that contain embedded base64 payloads. The interface is a split-pane "Notepad++" editor with four specialised tab views that share a bidirectional, **character-level** provenance link: every displayed byte in the decoded output can be traced back to the exact character on the physical PDF page, and clicking any byte highlights that specific character in every other view simultaneously.

### Technology Stack

| Layer | Library | Version |
|---|---|---|
| UI framework | React | 19.x |
| Build tool | Vite | latest |
| PDF parsing | pdfjs-dist | 5.x |
| State management | Zustand + Immer | 5.x / 11.x |
| Virtualised lists | react-window | 2.x |

---

## 2. Application Layout

```
App.jsx  (orchestrator — no rendering logic)
├── Toolbar.jsx         (file upload, page navigation, save)
├── PaneWorkspace.jsx   (left)   ← each pane is identical
│   ├── PDF.pdf         → PDFViewer.jsx
│   ├── Extracted_Text  → ExtractedTextEditor.jsx
│   ├── base64.txt      → Base64Editor.jsx
│   └── decoded.txt     → DecodedEditor.jsx
└── PaneWorkspace.jsx   (right)
    └── (same four tabs)
```

Both panes share a single global store (`pdfStore.js`). Any highlight or page change made in one pane is immediately reflected in the other.

---

## 3. Component Responsibilities

### `App.jsx` — Orchestrator
- Loads the PDF document via `pdfjsLib.getDocument`.
- Loads the active page into `pdfPage` whenever `pageNumber` changes.
- Runs `extractAllText()` once per document to populate `globalTextItems` (text items for **all** pages at scale 1.0, used by every non-PDF tab).
- Saves a snapshot into `originalTextItems` for diff-based PDF export.
- Manages the draggable split-pane resize logic.

### `PDFViewer.jsx` — Physical Rendering
- Renders the largest embedded raster image extracted from the PDF via `getOperatorList()` (avoids blurry PDF.js canvas scaling).
- Overlays absolutely-positioned `contentEditable <span>` elements on top of the image, one per text item, using PDF.js transform math to match exact glyph positions and `scaleX` values.
- Highlights are **character-level**: a `pointer-events: none` overlay `<div>` is placed at the same coordinates as the editable span. It renders individual `<span>` per character, coloured orange for highlighted characters and transparent otherwise. The editable span's text colour is set to `transparent` while the overlay is visible so the two layers do not visually double-up.

### `ExtractedTextEditor.jsx` — Text Line View
- Reads `globalTextItems[pageNumber]` directly (not `textItems`), so it always reflects the current page even when PDFViewer is not mounted.
- Groups text items into visual lines by their `top` Y-coordinate (items within 5 px are on the same line). Spacer rows are inserted between vertical gaps.
- Each text item is rendered as a `position: relative` wrapper containing a ghost overlay `<div>` (same font/padding/height, `pointer-events: none`) plus an `<input type="text">`. The input becomes `color: transparent` when the overlay is active (character highlights present and item not being edited), making individual character highlights visible through the overlay.
- Has `overflow: auto` for scrolling.

### `Base64Editor.jsx` — Base64 Line View
- Runs the full pipeline (`buildCharacterStream → applyBase64Filter → applyLineFixes`) inside a `useMemo` keyed on `globalTextItems` and `pdfDoc`.
- Renders rows via `react-window` for virtualisation.
- Clicking a row emits compound character IDs (`"page-1-item-42:3"`) to the store — only the characters from that row's `charObjs` are highlighted.

### `DecodedEditor.jsx` — Decoded Binary View
- Extends the pipeline with `decodeBase64WithProvenance`, giving every decoded byte a `charObjs` pointer back to the four base64 characters that encoded it.
- Renders rows via `react-window`. Each byte is a clickable `<span>`.
- Clicking a byte extracts compound character IDs from its `charObjs` and passes the first real `itemId` as the navigation target to `handleFocus`, triggering automatic page switching.

### `Toolbar.jsx` — Controls
- File upload, Previous/Next/direct page number entry, Save PDF button.
- Page navigation calls `setPageNumber`, which App.jsx reacts to by loading the new `pdfPage`.

### `PaneWorkspace.jsx` — Tab Host
- Renders the Notepad++-style tab bar and conditionally mounts the active tab's component.
- Tabs share `side` prop (`"left"` / `"right"`), passed through to all child components so scroll and focus targets are namespaced per pane.

---

## 4. State Management (`pdfStore.js`)

Single Zustand store with Immer-based mutation for all complex updates.

### Key State

```js
{
  // Document
  pdfDoc: null,          // PDFDocumentProxy
  pdfPage: null,         // PDFPageProxy for the current page
  fileUrl: string,
  numPages: number,
  pageNumber: number,    // 1-based current page
  scale: number,         // display scale (default 1.0)

  // Text items
  textItems: [],         // current page items (populated by PDFViewer)
  globalTextItems: {},   // { [pageNum]: Item[] } — all pages, all tabs read from here
  originalTextItems: {}, // snapshot at load time for PDF diff/export

  // Layout
  leftActiveTab: string,
  rightActiveTab: string,
  leftPaneWidth: number, // % of viewport width
  isResizing: boolean,

  // Highlighting
  activeId: string|null, // plain itemId, used for page-navigation regex and scroll-to
  highlightIds: string[], // compound IDs — see §5 below

  // Modes
  isAddingText: boolean,
}
```

### Key Actions

| Action | What it does |
|---|---|
| `handleFocus(id, source, groupOfIds)` | Sets `activeId = id` (plain itemId), `highlightIds = groupOfIds \|\| [id]`, and auto-switches `pageNumber` if `id` matches a different page via `/^page-(\d+)-item/` regex |
| `handleTextChange(id, newText)` | Updates both `textItems` and `globalTextItems[pageNumber]` via Immer |
| `handleBase64Change(index, newValue, base64Data)` | Multi-item text sync: clears all items that contributed to a base64 row, then writes the edited value into the first item |
| `setGlobalTextItems(fn\|map)` | Replaces the entire `globalTextItems` map (accepts updater function) |

---

## 5. Character-Level Provenance Highlighting

### Compound ID Format

`highlightIds` stores strings of the form **`"itemId:charIndex"`**, e.g.:

```
"page-1-item-42:3"   ← character at index 3 within text item page-1-item-42
"page-2-item-5:0"    ← first character of page-2-item-5
```

`activeId` always remains a plain itemId (`"page-1-item-42"`) — it is only used for page-navigation regex matching and scroll-to-element, never for visual highlighting.

### Writing Highlights

| Source | What gets written to `highlightIds` |
|---|---|
| Click in Base64Editor | Compound IDs of every non-synthetic `charObj` in that row |
| Click in DecodedEditor | Compound IDs of the four `charObj`s that encoded the clicked byte |
| Focus in PDFViewer / ExtractedTextEditor | Compound IDs for **all** characters in that text item (block-level selection, visually equivalent to the old whole-block highlight) |

Synthetic characters (injected by `applyLineFixes`) are filtered out before writing to `highlightIds` to avoid spurious highlights.

### Reading Highlights — `highlightedCharIndices` Map

Both PDFViewer and ExtractedTextEditor build a `useMemo`-cached `Map<itemId, Set<charIndex>>` from `highlightIds`:

```js
const highlightedCharIndices = useMemo(() => {
  const map = new Map();
  for (const cid of highlightIds) {
    const colonIdx = cid.lastIndexOf(':');
    if (colonIdx === -1) continue;
    const itemId = cid.slice(0, colonIdx);
    const charIdx = parseInt(cid.slice(colonIdx + 1), 10);
    if (!isNaN(charIdx)) {
      if (!map.has(itemId)) map.set(itemId, new Set());
      map.get(itemId).add(charIdx);
    }
  }
  return map;
}, [highlightIds]);
```

Per-character lookup during render is O(1). The map is only rebuilt when `highlightIds` changes.

Base64Editor and DecodedEditor use a flat `Set(highlightIds)` for simpler membership testing (they only need to know if a row/byte is active, not which specific characters).

---

## 6. The Data Pipeline (`Pipeline.js`)

Four pure functions that transform `globalTextItems` into decoded bytes while maintaining full provenance at every stage. All run inside `useMemo` in Base64Editor and DecodedEditor.

### The `charObj` Node

Every character flowing through the pipeline is a `charObj`:

```js
{
  char: 'k',              // the character
  page: 1,                // origin page number
  itemId: 'page-1-item-5',// parent text item ID
  index: 3,               // character index within item.str
  isNewline?: true,        // injected line break
  isSpace?: true,          // injected inter-item space
  synthetic?: true,        // algorithmically substituted/padded character
}
```

Provenance is never discarded. Synthetic characters carry the `itemId` of the character they replaced or neighbour.

### Stage 0 — `buildCharacterStream(globalTextItems, totalPages)`

Flattens all text items across all pages into a 1D `charObj[]`. Items are sorted top-to-bottom, left-to-right per page. A `\n` charObj is inserted whenever the Y-coordinate jumps by more than 5 px. A synthetic space is appended after each item.

### Stage 1+2 — `applyBase64Filter(stream)`

1. Joins the stream to a plain string, finds the `JVBER` marker (start of a base64-encoded PDF payload).
2. Slices the stream from that position and filters to `/^[A-Za-z0-9+/=\n]$/`, preserving `\n` characters for line-boundary tracking.

Returns a filtered `charObj[]` with full provenance intact.

### Stage 3 — `applyLineFixes(filteredStream)`

Repairs OCR line-length errors to produce strict 76-character lines:

| Rule | Condition | Action |
|---|---|---|
| Short-line merging | Line < 40 chars | Concatenate into previous line |
| Long-line reduction | Line > 76 chars | Apply `LONG_SUBS` substitutions (e.g. `rm → m`, `vv → w`) from last occurrence first; fall back to dropping the last character |
| Short-line padding | Line < 76 chars | Expand last `m` to `rm`; if still short, append synthetic `1` characters |

The last physical line (padding/terminator) is left untouched. Substituted/padded characters have `synthetic: true` set.

Returns `charObj[][]` — an array of 76-character line arrays.

### Stage 4 — `decodeBase64WithProvenance(fixedLines)`

Standard base64 4-to-3 decode. Every output byte object carries:

```js
{
  byteValue: number,      // 0–255
  charObjs: charObj[4],   // the four base64 characters that encoded this byte
  byteIndexInChunk: 0|1|2 // which of the three output bytes within the quad
}
```

This is the key provenance link: clicking a decoded byte gives you its four `charObjs`, each with an `itemId:index` compound address pointing back to the exact PDF text character.

---

## 7. Accurate Text Extraction (`extractTextItems.js`)

`extractTextItems(page, viewport, pageNum)` replicates PDF.js TextLayer's internal positioning algorithm to produce pixel-accurate overlays:

1. Applies the PDF viewport transform to each text item's transform matrix.
2. Computes `fontHeight = Math.hypot(tx[2], tx[3])` and derives an `ascentRatio` from `canvas.measureText` (cached per font family).
3. Calculates `left` and `top` in absolute viewport pixels by converting from PDF page-unit coordinates.
4. Computes `scaleX` by measuring the rendered text width via canvas and dividing the PDF-specified width by it — this corrects for font-metric differences between the PDF's font and the browser's rendering.

Items are assigned IDs as `page-${pageNum}-item-${index}` where `index` is the original position in `textContent.items`. This index is stable across calls (the PDF text order never changes), so IDs are reproducible and safe for compound ID formation.

App.jsx runs `extractTextItems` at `scale: 1.0` for all pages on document load. PDFViewer runs its own extraction at the display scale to get properly sized overlay spans. Both produce the same IDs — only coordinates/sizes differ between the two.

---

## 8. PDF Export (`savePdf.js`)

Diffs `globalTextItems` against `originalTextItems` to find edited items. Applies the changes to the raw PDF bytes using pdf-lib and triggers a browser download.

---

## 9. Data Flow Summary

```
PDF file
   │
   ▼
pdfDoc (PDFDocumentProxy)
   │
   ├──► App.jsx extractAllText()
   │       └──► globalTextItems { [page]: Item[] }  ◄── all tabs read here
   │                │
   │                ├──► ExtractedTextEditor   (reads globalTextItems[pageNumber])
   │                ├──► Base64Editor          (pipeline → base64 rows)
   │                └──► DecodedEditor         (pipeline → decoded bytes)
   │
   └──► pdfPage (PDFPageProxy, changes per pageNumber)
           │
           └──► PDFViewer
                   ├── renders raster image
                   ├── renders contentEditable text overlay
                   └── textItems (per-page, display-scale coords)

Click event (Base64Editor row / DecodedEditor byte / PDFViewer span / ExtractedTextEditor input)
   │
   ▼
handleFocus(plainItemId, side, compoundIds[])
   │
   ├── activeId = plainItemId         → page navigation, scroll-to
   └── highlightIds = compoundIds[]   → highlightedCharIndices map
                                           │
                                           ├── PDFViewer: per-char overlay spans
                                           └── ExtractedTextEditor: ghost overlay divs
```

---

## 10. ID Conventions

| Format | Example | Used for |
|---|---|---|
| Plain item ID | `page-2-item-7` | `activeId`, page-navigation regex, element IDs |
| Compound char ID | `page-2-item-7:12` | `highlightIds`, all provenance lookups |
| DOM element ID (viewer) | `left-page-2-item-7` | `document.getElementById` scroll target |
| DOM element ID (editor) | `left-item-page-2-item-7` | `document.getElementById` scroll target |
| Synthetic pad ID | `synthetic-pad` | itemId for algorithmically appended characters with no real origin |
