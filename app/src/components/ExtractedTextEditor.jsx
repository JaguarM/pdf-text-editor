import React, { useMemo } from 'react';
import { usePdfStore } from '../store/pdfStore';

function groupItemsIntoLines(items) {
  if (!items || items.length === 0) return [];

  const grouped = [];
  let currentRow = [];
  let currentTop = null;

  const avgHeight = items.reduce((sum, item) => sum + item.height, 0) / items.length;

  const sortedItems = [...items].sort((a, b) => {
    if (Math.abs(a.top - b.top) > 5) {
      return a.top - b.top;
    }
    return a.left - b.left;
  });

  sortedItems.forEach(item => {
    if (currentTop === null) {
      currentTop = item.top;
      currentRow.push(item);
    } else if (Math.abs(item.top - currentTop) <= 5) {
      currentRow.push(item);
    } else {
      grouped.push(currentRow);
      
      const deltaY = item.top - currentTop;
      const skippedLines = Math.max(0, Math.round(deltaY / avgHeight) - 1);
      for (let i = 0; i < skippedLines; i++) {
        grouped.push([{ isSpacer: true, top: currentTop + (avgHeight * (i + 1)), id: `spacer-${currentTop}-${i}` }]); 
      }

      currentRow = [item];
      currentTop = item.top;
    }
  });
  if (currentRow.length > 0) grouped.push(currentRow);

  return grouped;
}

export default function ExtractedTextEditor({ side }) {
  const {
    globalTextItems,
    pageNumber,
    highlightIds,
    activeId,
    handleFocus,
    handleTextChange
  } = usePdfStore();

  const currentPageItems = globalTextItems[pageNumber] || [];
  const lines = useMemo(() => groupItemsIntoLines(currentPageItems), [currentPageItems]);

  // Map<itemId, Set<charIndex>> — rebuilt only when highlightIds changes
  const highlightedCharIndices = useMemo(() => {
    const map = new Map();
    for (const cid of highlightIds) {
      const colonIdx = cid.lastIndexOf(':');
      if (colonIdx === -1) continue;
      const itemId = cid.slice(0, colonIdx);
      const charIdx = parseInt(cid.slice(colonIdx + 1), 10);
      if (isNaN(charIdx)) continue;
      if (!map.has(itemId)) map.set(itemId, new Set());
      map.get(itemId).add(charIdx);
    }
    return map;
  }, [highlightIds]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, paddingTop: '5px', overflow: 'auto' }}>
      {lines.map((lineItems, index) => {
        const isRowActive = lineItems.some(item => highlightedCharIndices.has(item.id));
        return (
          <div 
            key={`line-${index}`} 
            style={{ 
              display: 'flex', 
              alignItems: 'center',
              backgroundColor: isRowActive ? '#3e3d32' : 'transparent',
              transition: 'background-color 0.1s',
              minHeight: '24px'
            }}
          >
            {/* Gutter (Line Number) */}
            <div style={{
              width: '45px',
              minWidth: '45px',
              backgroundColor: '#252525',
              color: isRowActive ? '#fff' : '#888',
              textAlign: 'right',
              paddingRight: '10px',
              userSelect: 'none',
              fontSize: '13px',
              boxSizing: 'border-box',
              height: '100%',
              minHeight: '24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              borderRight: isRowActive ? '1px solid #ff8c00' : '1px solid #444'
            }}>
              {index + 1}
            </div>
            {/* Text Inputs inline */}
            <div style={{ display: 'flex', flex: 1, padding: '0 10px', alignItems: 'center', flexWrap: 'wrap' }}>
              {lineItems[0]?.isSpacer ? (
                <input
                  type="text"
                  placeholder="Click to write on this line..."
                  value=""
                  onChange={(e) => {
                    const newItem = {
                      str: e.target.value,
                      left: 20,
                      top: lineItems[0].top,
                      width: 20,
                      height: 12,
                      fontSize: 12,
                      fontFamily: 'monospace, sans-serif',
                      dir: 'ltr',
                      scaleX: 1,
                      id: 'new-' + Math.random().toString(36).substr(2, 9)
                    };
                    const sort = (arr) => arr.sort((a, b) => {
                      if (Math.abs(a.top - b.top) > 5) return a.top - b.top;
                      return a.left - b.left;
                    });
                    const pg = usePdfStore.getState().pageNumber;
                    usePdfStore.getState().setGlobalTextItems(prev => {
                      const pageItems = prev[pg] || [];
                      return { ...prev, [pg]: sort([...pageItems, newItem]) };
                    });
                    usePdfStore.getState().setTextItems(prev => sort([...prev, newItem]));
                  }}
                  style={{
                    flex: 1,
                    height: '24px',
                    padding: '0 2px',
                    border: 'none',
                    outline: 'none',
                    backgroundColor: 'transparent',
                    color: '#888',
                    fontStyle: 'italic',
                    fontFamily: "'Consolas', 'Courier New', monospace",
                    fontSize: '14px'
                  }}
                />
              ) : (
                lineItems.map(item => {
                  const charSet = highlightedCharIndices.get(item.id);
                  const isEditing = activeId === item.id;
                  const showOverlay = charSet !== undefined && !isEditing;
                  return (
                    <div key={`${side}-${item.id}`} style={{ position: 'relative', display: 'inline-block' }}>
                      {showOverlay && (
                        <div
                          aria-hidden="true"
                          style={{
                            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                            pointerEvents: 'none',
                            fontFamily: "'Consolas', 'Courier New', monospace",
                            fontSize: '14px',
                            padding: '0 2px',
                            height: '24px',
                            lineHeight: '24px',
                            whiteSpace: 'pre',
                            boxSizing: 'content-box',
                            overflow: 'hidden',
                            zIndex: 1,
                          }}
                        >
                          {item.str.split('').map((ch, i) => (
                            <span key={i} style={{ color: charSet.has(i) ? '#ff8c00' : '#f8f8f2' }}>
                              {ch === ' ' ? ' ' : ch}
                            </span>
                          ))}
                        </div>
                      )}
                      <input
                        id={`${side}-item-${item.id}`}
                        type="text"
                        value={item.str}
                        onFocus={() => {
                          const allIds = item.str.split('').map((_, i) => `${item.id}:${i}`);
                          handleFocus(item.id, side, allIds);
                        }}
                        onChange={(e) => handleTextChange(item.id, e.target.value)}
                        style={{
                          width: `${Math.max(10, item.str.length * 8)}px`,
                          height: '24px',
                          padding: '0 2px',
                          border: 'none',
                          outline: 'none',
                          backgroundColor: 'transparent',
                          color: showOverlay ? 'transparent' : '#f8f8f2',
                          caretColor: 'black',
                          fontFamily: "'Consolas', 'Courier New', monospace",
                          fontSize: '14px',
                          transition: 'color 0.1s',
                          position: 'relative',
                          zIndex: 0,
                        }}
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
