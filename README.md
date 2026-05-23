# PDF Text Editor & Payload Inspector

A React/Vite tool for inspecting and correcting OCR errors in PDFs that contain embedded base64 payloads. See [`../architecture.md`](../architecture.md) for the full system design.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## Usage

1. Click **Choose File** in the toolbar and open a PDF.
2. Use **Previous / Next** or type a page number to navigate.
3. Four tabs are available in each pane:
   - **PDF.pdf** — The raw embedded image with an editable text overlay.
   - **Extracted_Text.txt** — The PDF's text items grouped into lines.
   - **base64.txt** — The `JVBER…` base64 payload extracted from the text, normalised to 76-char lines.
   - **decoded.txt** — The payload decoded to raw bytes (printable chars shown as-is, others as `[HH]` hex).
4. Click any character in **base64.txt** or **decoded.txt** to highlight the exact source character(s) in the PDF overlay and extracted text — and vice versa.
5. Text items are editable inline in both **PDF.pdf** and **Extracted_Text.txt**.
6. Click **Save PDF** to write your edits back to a new PDF file.

## Project Structure

```
app/
├── src/
│   ├── App.jsx                      # Orchestrator: PDF loading, global text extraction
│   ├── Pipeline.js                  # 4-stage text → base64 → bytes pipeline
│   ├── components/
│   │   ├── PaneWorkspace.jsx        # Tab host (left & right panes)
│   │   ├── Toolbar.jsx              # File upload, pagination, save
│   │   ├── PDFViewer.jsx            # Raster image + contentEditable text overlay
│   │   ├── ExtractedTextEditor.jsx  # Line-grouped text inputs with ghost highlights
│   │   ├── Base64Editor.jsx         # Virtualised base64 row viewer
│   │   └── DecodedEditor.jsx        # Virtualised decoded byte viewer
│   ├── store/
│   │   └── pdfStore.js              # Zustand + Immer global store
│   └── utils/
│       ├── extractTextItems.js      # Accurate PDF text positioning (mirrors PDF.js TextLayer)
│       └── savePdf.js               # Diff-based PDF export
```

## Testing & Utilities

The app includes utility scripts to verify PDF export integrity:

```bash
# Compare the saved PDF against the original to see exactly what bytes changed
node compare_pdfs.cjs <original.pdf> <downloaded.pdf>
```

This utility will perform a byte-for-byte binary diff and tell you if the two files are:
- Perfectly **byte-identical** (e.g., you saved without making edits).
- A pure **incremental update** (the new file starts exactly like the original, and prints the size and contents of the appended data).
- Modified destructively (e.g., missing prefix or different sizes entirely).
