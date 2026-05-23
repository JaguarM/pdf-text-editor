import React, { useEffect, useMemo } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { usePdfStore } from '../store/pdfStore';
import { extractTextItems } from '../utils/extractTextItems';

export default function PDFViewer({ side }) {
  const {
    pdfPage, scale,
    textItems, setTextItems,
    extractedImageUrl, setExtractedImageUrl,
    pdfDimensions, setPdfDimensions,
    highlightIds, activeId, handleFocus, handleTextChange,
    isAddingText, setIsAddingText,
    pageNumber
  } = usePdfStore();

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

  useEffect(() => {
    if (!pdfPage) return;

    // Clear previous page's data to prevent stale images/text when changing files or pages
    setExtractedImageUrl(null);
    setTextItems([]);
    usePdfStore.getState().setActiveId(null);
    usePdfStore.getState().setHighlightIds([]);

    const renderPage = async () => {
      const viewport = pdfPage.getViewport({ scale });
      setPdfDimensions({ width: viewport.width, height: viewport.height });

      try {
        // Render to an off-screen canvas to force PDF.js to decode and cache image objects
        const dummyCanvas = document.createElement('canvas');
        dummyCanvas.width = viewport.width;
        dummyCanvas.height = viewport.height;
        const renderContext = {
          canvasContext: dummyCanvas.getContext('2d'),
          viewport: viewport,
        };
        await pdfPage.render(renderContext).promise;

        // --- TRUE RAW IMAGE EXTRACTION ---
        try {
          const opList = await pdfPage.getOperatorList();
          
          let largestImgId = null;
          let maxArea = 0;
          let largestImgObj = null;

          // Find the largest embedded image
          for (let i = 0; i < opList.fnArray.length; i++) {
            const fn = opList.fnArray[i];
            if (
              fn === pdfjsLib.OPS.paintImageXObject || 
              fn === pdfjsLib.OPS.paintJpegXObject || 
              fn === pdfjsLib.OPS.paintImageMaskXObject
            ) {
              const currentImgId = opList.argsArray[i][0];
              try {
                const img = await pdfPage.objs.get(currentImgId);
                if (img) {
                  let w = img.width || (img.bitmap && img.bitmap.width) || 0;
                  let h = img.height || (img.bitmap && img.bitmap.height) || 0;
                  
                  if (img instanceof HTMLImageElement || img instanceof HTMLCanvasElement) {
                    w = img.width;
                    h = img.height;
                  }

                  const area = w * h;
                  if (area > maxArea) {
                    maxArea = area;
                    largestImgId = currentImgId;
                    largestImgObj = img;
                  }
                }
              } catch (e) {
                console.warn("Failed to get image obj during scan", currentImgId, e);
              }
            }
          }

          if (largestImgObj) {
            const img = largestImgObj;
            let w = img.width || (img.bitmap && img.bitmap.width) || maxArea;
            let h = img.height || (img.bitmap && img.bitmap.height) || maxArea;
            
            if (img instanceof HTMLImageElement || img instanceof HTMLCanvasElement) {
              w = img.width;
              h = img.height;
            }

            const imgCanvas = document.createElement('canvas');
            imgCanvas.width = w;
            imgCanvas.height = h;
            const imgCtx = imgCanvas.getContext('2d');
            
            if (img instanceof HTMLImageElement || img instanceof HTMLCanvasElement || img instanceof ImageBitmap) {
              imgCtx.drawImage(img, 0, 0);
            } else if (img.bitmap) {
              imgCtx.drawImage(img.bitmap, 0, 0);
            } else if (img.data) {
              try {
                let finalData = img.data;
                const expectedRgbaLength = w * h * 4;
                
                if (img.data.length === w * h * 3) {
                  finalData = new Uint8ClampedArray(expectedRgbaLength);
                  let j = 0;
                  for (let i = 0; i < img.data.length; i += 3) {
                    finalData[j++] = img.data[i];     
                    finalData[j++] = img.data[i + 1]; 
                    finalData[j++] = img.data[i + 2]; 
                    finalData[j++] = 255;             
                  }
                } else if (img.data.length === w * h) {
                  finalData = new Uint8ClampedArray(expectedRgbaLength);
                  let j = 0;
                  for (let i = 0; i < img.data.length; i++) {
                    const val = img.data[i];
                    finalData[j++] = val; 
                    finalData[j++] = val; 
                    finalData[j++] = val; 
                    finalData[j++] = 255; 
                  }
                }

                const imgData = new ImageData(new Uint8ClampedArray(finalData), w, h);
                imgCtx.putImageData(imgData, 0, 0);
              } catch (e) {
                console.error("Could not construct ImageData", e);
              }
            }
            
            setExtractedImageUrl(imgCanvas.toDataURL('image/png', 1.0));
          } else {
             // Fallback
             console.warn("No raw images found, falling back to rendered canvas");
             setExtractedImageUrl(dummyCanvas.toDataURL('image/png', 1.0));
          }
        } catch (e) {
          console.error("Error extracting raw image:", e);
        }

        // --- EXTRACT TEXT LAYER (using PDF.js-accurate positioning) ---
        const items = await extractTextItems(pdfPage, viewport, pageNumber);
        setTextItems(items);
      } catch (error) {
        if (error.name !== 'RenderingCancelledException') {
          console.error('Error rendering page:', error);
        }
      }
    };

    renderPage();
  }, [pdfPage, scale]); // pageNumber is implied since pdfPage changes per page

  // Scroll to active element when textItems or activeId changes
  useEffect(() => {
    if (activeId) {
      const el = document.getElementById(`${side}-${activeId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [textItems, activeId, side]);

  const handleCanvasClick = (e) => {
    if (!isAddingText) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / scale;
    let y = (e.clientY - rect.top) / scale;
    
    // Simplistic snap to existing text items if nearby
    for (const item of textItems) {
      if (Math.abs(item.top - y) < 8) {
        y = item.top;
        break;
      }
    }
    
    const newItem = {
      str: '',
      left: x,
      top: y,
      width: 20,
      height: 12,
      fontSize: 12,
      fontFamily: 'monospace, sans-serif',
      dir: 'ltr',
      scaleX: 1,
      id: 'new-' + Math.random().toString(36).substr(2, 9)
    };
    
    setTextItems((prev) => [...prev, newItem]);
    setIsAddingText(false);
    setTimeout(() => {
      const el = document.getElementById(`${side}-${newItem.id}`);
      if (el) el.focus();
      handleFocus(newItem.id, side);
    }, 50);
  };

  return (
    <div style={{ 
      width: `100%`, 
      overflow: 'auto', 
      position: 'relative',
      backgroundColor: '#111',
      display: 'flex',
      justifyContent: 'flex-start',
      alignItems: 'flex-start'
    }}>
      <div className="pdf-wrapper" 
        onClick={handleCanvasClick}
        style={{ 
        position: 'relative', 
        display: 'inline-block',
        width: pdfDimensions.width ? `${pdfDimensions.width}px` : 'auto',
        height: pdfDimensions.height ? `${pdfDimensions.height}px` : 'auto',
        minWidth: pdfDimensions.width ? `${pdfDimensions.width}px` : 'auto',
        margin: '20px',
        boxShadow: '0 0 20px rgba(0,0,0,0.8)',
        cursor: isAddingText ? 'crosshair' : 'default'
      }}>
        {extractedImageUrl && (
          <img 
            src={extractedImageUrl} 
            alt="Raw Embedded PNG"
            style={{
              position: 'absolute', top: 0, left: 0,
              width: '100%', height: 'auto',
              imageRendering: 'pixelated',
              pointerEvents: 'none', zIndex: 5
            }}
          />
        )}
        <div className="text-overlay" style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          pointerEvents: 'none'
        }}>
          {textItems.map((item) => {
            const charSet = highlightedCharIndices.get(item.id);
            const isEditing = activeId === item.id;
            const showOverlay = charSet !== undefined && !isEditing;

            const baseStyle = {
              position: 'absolute', left: `${item.left}px`, top: `${item.top}px`,
              minWidth: `${item.width}px`, fontSize: `${item.fontSize}px`,
              fontFamily: `${item.fontFamily}, monospace, sans-serif`, whiteSpace: 'pre',
              margin: 0, padding: 0, lineHeight: 1,
              transform: `scaleX(${item.scaleX})`,
              transformOrigin: 'left top',
            };

            return (
              <React.Fragment key={item.id}>
                {showOverlay && (
                  <div
                    aria-hidden="true"
                    style={{ ...baseStyle, pointerEvents: 'none', zIndex: 11, userSelect: 'none' }}
                  >
                    {item.str.split('').map((ch, i) => (
                      <span key={i} style={{ color: charSet.has(i) ? '#ff8c00' : 'transparent' }}>
                        {ch}
                      </span>
                    ))}
                  </div>
                )}
                <span
                  id={`${side}-${item.id}`}
                  className="editable-text-layer"
                  contentEditable
                  suppressContentEditableWarning
                  onFocus={() => {
                    const allIds = item.str.split('').map((_, i) => `${item.id}:${i}`);
                    handleFocus(item.id, side, allIds);
                  }}
                  onBlur={(e) => handleTextChange(item.id, e.target.textContent)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.target.blur();
                    }
                  }}
                  style={{
                    ...baseStyle,
                    pointerEvents: 'auto', zIndex: 10,
                    color: showOverlay ? 'transparent' : (charSet ? 'black' : 'rgba(0,0,0,0.8)'),
                    caretColor: 'black',
                    mixBlendMode: 'multiply',
                    backgroundColor: charSet ? 'rgba(255, 255, 255, 0.95)' : undefined,
                    outline: charSet ? '2px solid #ff8c00' : undefined,
                    boxShadow: charSet ? '0 0 0 2px rgba(59, 130, 246, 0.5)' : undefined,
                  }}
                >
                  {item.str}
                </span>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
