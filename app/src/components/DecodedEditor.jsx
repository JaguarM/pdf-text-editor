import React, { useMemo, useRef, useState, useEffect, memo } from 'react';
import { List } from 'react-window';
import { usePdfStore } from '../store/pdfStore';
import { buildCharacterStream, applyBase64Filter, applyLineFixes, decodeBase64WithProvenance } from '../Pipeline';

const MAX_LINE_WIDTH = 120;
const ROW_HEIGHT = 21;

// react-window v2 spreads rowProps directly onto the row component
const DecodedRow = memo(function DecodedRow({ index, style, rows, highlightSet, handleFocus, gutterWidth, side }) {
  const row = rows[index];
  if (!row) return null;

  return (
    <div style={{ ...style, display: 'flex', alignItems: 'stretch' }}>
      {/* Gutter */}
      <div style={{
        width: `${gutterWidth}px`,
        minWidth: `${gutterWidth}px`,
        backgroundColor: '#252525',
        color: '#888',
        textAlign: 'right',
        paddingRight: '10px',
        userSelect: 'none',
        fontSize: '13px',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        borderRight: '1px solid #444'
      }}>
        {index + 1}
      </div>
      {/* Byte content */}
      <div style={{
        flex: 1,
        padding: '0 6px',
        display: 'flex',
        alignItems: 'center',
        whiteSpace: 'pre',
        overflow: 'hidden'
      }}>
        {row.bytes.map((byteObj, byteIdx) => {
          const globalIdx = row.startIdx + byteIdx;
          const isPrintable = byteObj.byteValue >= 32 && byteObj.byteValue <= 126;
          const charIds = byteObj.charObjs
            .filter(c => c.itemId && !c.synthetic)
            .map(c => `${c.itemId}:${c.index}`);
          const isHighlighted = charIds.some(id => highlightSet.has(id));

          let displayContent;
          if (isPrintable) {
            displayContent = String.fromCharCode(byteObj.byteValue);
          } else {
            // Non-printable, non-newline bytes shown as hex
            const hex = byteObj.byteValue.toString(16).toUpperCase().padStart(2, '0');
            displayContent = <span style={{ opacity: 0.4, fontSize: '0.85em' }}>[{hex}]</span>;
          }

          return (
            <span
              key={globalIdx}
              onClick={() => {
                const firstItemId = byteObj.charObjs.find(c => c.itemId && !c.synthetic)?.itemId ?? `byte-${globalIdx}`;
                handleFocus(firstItemId, side, charIds);
              }}
              style={{
                backgroundColor: isHighlighted ? '#3b4b5e' : 'transparent',
                outline: isHighlighted ? '1px solid #61afef' : 'none',
                cursor: 'pointer',
                borderRadius: '2px'
              }}
              title={`Byte ${globalIdx}: ${byteObj.byteValue} (0x${byteObj.byteValue.toString(16).toUpperCase().padStart(2, '0')})`}
            >
              {displayContent}
            </span>
          );
        })}
      </div>
    </div>
  );
});

export default function DecodedEditor({ side }) {
  const {
    pdfDoc,
    globalTextItems,
    highlightIds,
    handleFocus
  } = usePdfStore();

  const containerRef = useRef(null);
  const [containerHeight, setContainerHeight] = useState(600);

  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        setContainerHeight(entry.contentRect.height);
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Pipeline: compute decoded bytes (fast ~40ms)
  const decodedBytes = useMemo(() => {
    if (!pdfDoc || Object.keys(globalTextItems).length === 0) return [];
    const stream = buildCharacterStream(globalTextItems, pdfDoc.numPages);
    const filteredStream = applyBase64Filter(stream);
    const lines = applyLineFixes(filteredStream);
    return decodeBase64WithProvenance(lines);
  }, [pdfDoc, globalTextItems]);

  // Split bytes into rows on newline characters (0x0A, 0x0D),
  // also wrap at MAX_LINE_WIDTH to prevent extremely long binary rows.
  // Each row tracks its starting global index for provenance.
  const rows = useMemo(() => {
    const result = [];
    let currentRow = [];
    let rowStartIdx = 0;

    for (let i = 0; i < decodedBytes.length; i++) {
      const b = decodedBytes[i];

      if (b.byteValue === 10 || b.byteValue === 13) {
        // Newline byte: finalize the current row (don't include the newline byte itself)
        result.push({ bytes: currentRow, startIdx: rowStartIdx });
        currentRow = [];
        rowStartIdx = i + 1;
        // Skip \r\n pairs so they don't produce a double blank line
        if (b.byteValue === 13 && i + 1 < decodedBytes.length && decodedBytes[i + 1].byteValue === 10) {
          i++; // skip the \n after \r
          rowStartIdx = i + 1;
        }
      } else {
        currentRow.push(b);
        // Enforce max width to prevent infinite-length binary rows
        if (currentRow.length >= MAX_LINE_WIDTH) {
          result.push({ bytes: currentRow, startIdx: rowStartIdx });
          currentRow = [];
          rowStartIdx = i + 1;
        }
      }
    }
    // Push any remaining bytes
    if (currentRow.length > 0) {
      result.push({ bytes: currentRow, startIdx: rowStartIdx });
    }
    return result;
  }, [decodedBytes]);

  // O(1) highlight lookups
  const highlightSet = useMemo(() => new Set(highlightIds), [highlightIds]);

  const gutterWidth = useMemo(() => {
    const digits = String(rows.length).length;
    return Math.max(45, digits * 10 + 15);
  }, [rows.length]);

  if (decodedBytes.length === 0) {
    return (
      <div style={{ padding: '20px', color: '#888', fontStyle: 'italic', flex: 1 }}>
        No decoded data available. Ensure the PDF contains a JVBER base64 payload.
      </div>
    );
  }

  return (
    <div ref={containerRef} style={{
      flex: 1,
      overflow: 'hidden',
      fontFamily: "'Consolas', 'Courier New', monospace",
      color: '#d4d4d4',
      fontSize: '14px',
      lineHeight: '1.5'
    }}>
      <List
        height={containerHeight}
        rowCount={rows.length}
        rowHeight={ROW_HEIGHT}
        rowComponent={DecodedRow}
        rowProps={{ rows, highlightSet, handleFocus, gutterWidth, side }}
        overscanCount={10}
        style={{ width: '100%' }}
      />
    </div>
  );
}
