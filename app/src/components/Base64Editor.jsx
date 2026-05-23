import React, { useMemo, useRef, useState, useEffect, memo } from 'react';
import { List } from 'react-window';
import { usePdfStore } from '../store/pdfStore';
import { buildCharacterStream, applyBase64Filter, applyLineFixes } from '../Pipeline';
import { rules } from '../corrections/rules';

const ROW_HEIGHT = 24;

function CorrectionPopover({ item, onApply }) {
  if (!item.isRed && !item.isYellow) return null;

  const candidates = [];
  for (const rule of rules) {
    const regex = new RegExp(rule.match, 'g');
    let match;
    while ((match = regex.exec(item.text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      
      const newText = item.text.substring(0, start) + rule.replacement + item.text.substring(end);
      const is76 = newText.length === 76;
      candidates.push({
        rule,
        start,
        matchLength: match[0].length,
        newText,
        is76,
        contextBefore: item.text.substring(Math.max(0, start - 8), start),
        contextAfter: item.text.substring(end, Math.min(item.text.length, end + 8)),
        matchedText: match[0],
        key: `${rule.name}-${start}`
      });
      
      // Avoid infinite loops for zero-length matches
      if (match[0].length === 0) regex.lastIndex++;
    }
  }

  if (candidates.length === 0) return null;

  return (
    <div style={{
      position: 'absolute',
      top: '24px', // directly below the row text
      left: '10px',
      backgroundColor: '#2d2d2d',
      border: '1px solid #555',
      borderRadius: '4px',
      padding: '4px 0',
      zIndex: 10,
      boxShadow: '0 4px 8px rgba(0,0,0,0.3)',
      minWidth: '220px'
    }}>
      <div style={{ padding: '4px 10px', fontSize: '11px', color: '#999', textTransform: 'uppercase', borderBottom: '1px solid #444', marginBottom: '4px' }}>
        Suggestions
      </div>
      {candidates.map(cand => {
        const sameLength = cand.matchLength === cand.rule.replacement.length;
        return (
          <div 
            key={cand.key}
            onClick={(e) => {
               e.stopPropagation();
               onApply(cand);
            }}
            style={{
              padding: '6px 10px',
              cursor: 'pointer',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              color: '#f8f8f2',
              borderBottom: '1px solid #333'
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#3e3d32'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '12px' }}>{cand.rule.description}</span>
              <span style={{ fontFamily: 'monospace', fontSize: '13px', color: '#888', marginTop: '4px', letterSpacing: '1px' }}>
                {cand.contextBefore}
                <span style={{ color: '#f92672', textDecoration: 'line-through' }}>{cand.matchedText}</span>
                <span style={{ color: '#a6e22e', fontWeight: 'bold' }}>{cand.rule.replacement}</span>
                {cand.contextAfter}
              </span>
            </div>
            {cand.is76 && !sameLength && <span style={{ color: '#a6e22e', fontSize: '10px', marginLeft: '8px', whiteSpace: 'nowrap' }}>✓ 76</span>}
          </div>
        );
      })}
    </div>
  );
}

// react-window v2 spreads rowProps directly onto the row component
// and passes `index` (not `rowIndex`) and `style`
const Base64Row = memo(function Base64Row({ index, style, base64Data, highlightSet, handleFocus, handleBase64Change, handleCorrection, gutterWidth, side }) {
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
        transition: 'background-color 0.1s',
        zIndex: isRowActive ? 100 : 1
      }}
    >
      {/* Gutter (Line Number & Indicator) */}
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
        borderRight: isRowActive ? '1px solid #ff8c00' : '1px solid #444',
        position: 'relative'
      }}>
        {(item.isRed || item.isYellow) && (
          <div style={{
            position: 'absolute',
            left: '4px',
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            backgroundColor: item.isRed ? '#f92672' : '#e6db74'
          }} title={item.isRed ? 'Invalid line length or chars' : 'Contains suspect characters'} />
        )}
        {index + 1}
      </div>
      {/* Text Input */}
      <div style={{ display: 'flex', flex: 1, padding: '0 10px', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: 1, display: 'flex' }}>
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
          {isRowActive && <CorrectionPopover item={item} onApply={(cand) => {
            const targetChars = item.charObjs.slice(cand.start, cand.start + cand.matchLength);
            handleCorrection(targetChars, cand.rule.replacement);
          }} />}
        </div>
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
    handleBase64Change,
    handleCorrection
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
    return lines.map((lineObj) => {
      const text = lineObj.charObjs.map(c => c.char).join('');
      return { text, charObjs: lineObj.charObjs, originalLineIdx: lineObj.originalLineIdx, isRed: lineObj.isRed, isYellow: lineObj.isYellow };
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
        rowProps={{ base64Data, highlightSet, handleFocus, handleBase64Change, handleCorrection, gutterWidth, side }}
        overscanCount={15}
        style={{ width: '100%' }}
      />
    </div>
  );
}
