import React, { useMemo, useRef, useState, useEffect, memo } from 'react';
import { List } from 'react-window';
import { usePdfStore } from '../store/pdfStore';
import { buildCharacterStream, applyBase64Filter, applyLineFixes } from '../Pipeline';

const ROW_HEIGHT = 24;

// react-window v2 spreads rowProps directly onto the row component
// and passes `index` (not `rowIndex`) and `style`
const Base64Row = memo(function Base64Row({ index, style, base64Data, highlightSet, handleFocus, handleBase64Change, gutterWidth, side }) {
  const item = base64Data[index];
  if (!item) return null;

  const isRowActive = item.charObjs.some(c => highlightSet.has(`${c.itemId}:${c.index}`));

  return (
    <div
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        backgroundColor: isRowActive ? '#3e3d32' : 'transparent',
        transition: 'background-color 0.1s'
      }}
    >
      {/* Gutter (Line Number) */}
      <div style={{
        width: `${gutterWidth}px`,
        minWidth: `${gutterWidth}px`,
        backgroundColor: '#252525',
        color: isRowActive ? '#fff' : '#888',
        textAlign: 'right',
        paddingRight: '10px',
        userSelect: 'none',
        fontSize: '13px',
        boxSizing: 'border-box',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        borderRight: isRowActive ? '1px solid #ff8c00' : '1px solid #444'
      }}>
        {index + 1}
      </div>
      {/* Text Input */}
      <div style={{ display: 'flex', flex: 1, padding: '0 10px', alignItems: 'center' }}>
        <input
          id={item.charObjs[0] ? `${side}-item-${item.charObjs[0].itemId}` : undefined}
          type="text"
          value={item.text}
          onFocus={() => {
            if (item.charObjs.length > 0) {
              const allIds = Array.from(new Set(
                item.charObjs
                  .filter(c => !c.synthetic && c.itemId)
                  .map(c => `${c.itemId}:${c.index}`)
              ));
              handleFocus(item.charObjs[0].itemId, side, allIds);
            }
          }}
          onChange={(e) => handleBase64Change(index, e.target.value, base64Data)}
          style={{
            flex: 1,
            height: '22px',
            padding: '0 2px',
            border: 'none',
            outline: 'none',
            backgroundColor: 'transparent',
            color: '#f8f8f2',
            fontFamily: "'Consolas', 'Courier New', monospace",
            fontSize: '14px'
          }}
        />
      </div>
    </div>
  );
});

export default function Base64Editor({ side }) {
  const {
    pdfDoc,
    globalTextItems,
    highlightIds,
    handleFocus,
    handleBase64Change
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

  const base64Data = useMemo(() => {
    if (!pdfDoc || Object.keys(globalTextItems).length === 0) return [];
    const stream = buildCharacterStream(globalTextItems, pdfDoc.numPages);
    const filteredStream = applyBase64Filter(stream);
    const lines = applyLineFixes(filteredStream);
    return lines.map((charObjs, index) => {
      const text = charObjs.map(c => c.char).join('');
      return { text, charObjs, originalLineIdx: index };
    });
  }, [globalTextItems, pdfDoc]);

  // O(1) highlight lookups
  const highlightSet = useMemo(() => new Set(highlightIds), [highlightIds]);

  const gutterWidth = useMemo(() => {
    const digits = String(base64Data.length).length;
    return Math.max(45, digits * 10 + 15);
  }, [base64Data.length]);

  if (base64Data.length === 0) {
    return (
      <div style={{ padding: '20px', color: '#888', fontStyle: 'italic', flex: 1 }}>
        No JVBER base64 data found in the document. Ensure it contains an embedded file payload.
      </div>
    );
  }

  return (
    <div ref={containerRef} style={{ flex: 1, overflow: 'hidden', paddingTop: '5px' }}>
      <List
        height={containerHeight}
        rowCount={base64Data.length}
        rowHeight={ROW_HEIGHT}
        rowComponent={Base64Row}
        rowProps={{ base64Data, highlightSet, handleFocus, handleBase64Change, gutterWidth, side }}
        overscanCount={15}
        style={{ width: '100%' }}
      />
    </div>
  );
}
