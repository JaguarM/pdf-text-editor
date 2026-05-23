import React, { useEffect, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { usePdfStore } from './store/pdfStore';
import { extractTextItems } from './utils/extractTextItems';
import Toolbar from './components/Toolbar';
import PaneWorkspace from './components/PaneWorkspace';
import './App.css';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.mjs',
  import.meta.url
).toString();

function App() {
  const {
    fileUrl, pdfDoc,
    setPdfDoc, setPdfPage, setGlobalTextItems, setOriginalTextItems,
    leftPaneWidth, setLeftPaneWidth,
    isResizing, setIsResizing,
    pageNumber
  } = usePdfStore();

  // --- PDF DOCUMENT LOADING ---
  useEffect(() => {
    if (!fileUrl) return;
    const loadPdf = async () => {
      try {
        const loadingTask = pdfjsLib.getDocument(fileUrl);
        const pdf = await loadingTask.promise;
        setPdfDoc(pdf);
      } catch (error) {
        console.error('Error loading PDF:', error);
      }
    };
    loadPdf();
  }, [fileUrl, setPdfDoc]);

  // --- PDF CURRENT PAGE LOADING ---
  useEffect(() => {
    if (!pdfDoc) return;
    const loadPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        setPdfPage(page);
      } catch (error) {
        console.error('Error loading page:', error);
      }
    };
    loadPage();
  }, [pdfDoc, pageNumber, setPdfPage]);

  // --- GLOBAL TEXT EXTRACTION ---
  useEffect(() => {
    if (!pdfDoc) {
      setGlobalTextItems({});
      return;
    }
    const extractAllText = async () => {
      try {
        const itemsMap = {};
        for (let i = 1; i <= pdfDoc.numPages; i++) {
          const page = await pdfDoc.getPage(i);
          const viewport = page.getViewport({ scale: 1.0 });
          const items = await extractTextItems(page, viewport, i);
          itemsMap[i] = items;
        }
        setGlobalTextItems(itemsMap);
        // Snapshot original text for diffing during export
        const snapshot = {};
        for (const [page, items] of Object.entries(itemsMap)) {
          snapshot[page] = items.map(item => ({ ...item }));
        }
        setOriginalTextItems(snapshot);
      } catch (error) {
        console.error('Error extracting global text:', error);
      }
    };
    extractAllText();
  }, [pdfDoc, setGlobalTextItems]);

  // --- SPLIT SCREEN RESIZING LOGIC ---
  const handleMouseDown = useCallback((e) => {
    e.preventDefault();
    setIsResizing(true);
  }, [setIsResizing]);

  const handleMouseMove = useCallback((e) => {
    if (!isResizing) return;
    const newLeftWidth = (e.clientX / window.innerWidth) * 100;
    if (newLeftWidth > 20 && newLeftWidth < 80) {
      setLeftPaneWidth(newLeftWidth);
    }
  }, [isResizing, setLeftPaneWidth]);

  const handleMouseUp = useCallback(() => {
    setIsResizing(false);
  }, [setIsResizing]);

  useEffect(() => {
    if (isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, handleMouseMove, handleMouseUp]);

  return (
    <div className="app-container" style={{ 
      display: 'flex', 
      flexDirection: 'column', 
      height: '100vh', 
      width: '100vw',
      alignItems: 'stretch',
      overflow: 'hidden' 
    }}>
      <Toolbar />

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <div style={{ width: `${leftPaneWidth}%`, display: 'flex', overflow: 'hidden' }}>
          <PaneWorkspace side="left" />
        </div>
        
        {/* Draggable Divider */}
        <div 
          onMouseDown={handleMouseDown}
          style={{
            width: '10px',
            cursor: 'col-resize',
            backgroundColor: '#1e1e1e',
            borderLeft: '1px solid #333',
            borderRight: '1px solid #000',
            zIndex: 50,
            transition: 'background-color 0.2s'
          }}
          onMouseEnter={(e) => e.target.style.backgroundColor = '#333'}
          onMouseLeave={(e) => e.target.style.backgroundColor = '#1e1e1e'}
        />

        <div style={{ width: `${100 - leftPaneWidth}%`, display: 'flex', overflow: 'hidden' }}>
          <PaneWorkspace side="right" />
        </div>
      </div>
    </div>
  );
}

export default App;
