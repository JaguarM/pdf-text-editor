import React from 'react';
import { usePdfStore } from '../store/pdfStore';
import { savePdf } from '../utils/savePdf';

export default function Toolbar() {
  const { 
    fileUrl, setFileUrl, 
    numPages, pageNumber, setPageNumber,
    isAddingText, setIsAddingText,
    globalTextItems, originalTextItems
  } = usePdfStore();

  const [pageInput, setPageInput] = React.useState(pageNumber.toString());
  const [isSaving, setIsSaving] = React.useState(false);

  // Sync input with page number when it changes externally
  React.useEffect(() => {
    setPageInput(pageNumber.toString());
  }, [pageNumber]);

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setFileUrl(url);
    }
  };

  const handleSavePdf = async () => {
    if (!fileUrl || isSaving) return;
    setIsSaving(true);
    try {
      await savePdf(fileUrl, globalTextItems, originalTextItems);
    } catch (error) {
      console.error('Error saving PDF:', error);
      alert('Failed to save PDF. See console for details.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="toolbar" style={{
      flex: '0 0 60px',
      backgroundColor: '#1e1e1e', 
      borderBottom: '1px solid #000',
      display: 'flex', 
      alignItems: 'center', 
      padding: '0 20px',
      zIndex: 100, 
      boxShadow: '0 2px 10px rgba(0,0,0,0.5)',
      color: '#eee'
    }}>
      <input type="file" accept=".pdf" onChange={handleFileUpload} className="dark-file-input" style={{ marginRight: '10px' }} />
      
      <button
        onClick={() => setIsAddingText(!isAddingText)}
        className="dark-button"
        style={{
          marginRight: '10px',
          backgroundColor: isAddingText ? '#ff8c00' : '#333',
          color: isAddingText ? '#111' : '#fff'
        }}
      >
        {isAddingText ? 'Cancel Add Text' : 'Add Text'}
      </button>

      <button
        id="save-pdf-button"
        onClick={handleSavePdf}
        disabled={isSaving || !fileUrl}
        className="dark-button"
        style={{
          marginRight: 'auto',
          backgroundColor: isSaving ? '#555' : '#2563eb',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          transition: 'background-color 0.2s',
        }}
      >
        {isSaving ? (
          <>
            <span style={{
              display: 'inline-block',
              width: '14px',
              height: '14px',
              border: '2px solid rgba(255,255,255,0.3)',
              borderTopColor: '#fff',
              borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }} />
            Saving…
          </>
        ) : (
          <>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
              <polyline points="17 21 17 13 7 13 7 21"/>
              <polyline points="7 3 7 8 15 8"/>
            </svg>
            Save PDF
          </>
        )}
      </button>

      <div className="pagination" style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
        <button onClick={() => setPageNumber(Math.max(1, pageNumber - 1))} disabled={pageNumber <= 1} className="dark-button">Previous</button>
        
        <span style={{ fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          Page 
          <input 
            type="text" 
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={() => {
              let num = parseInt(pageInput, 10);
              if (isNaN(num) || num < 1) num = 1;
              if (num > numPages && numPages > 0) num = numPages;
              setPageNumber(num);
              setPageInput(num.toString());
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.target.blur();
            }}
            style={{
              width: '40px',
              backgroundColor: '#333',
              color: '#fff',
              border: '1px solid #555',
              borderRadius: '3px',
              textAlign: 'center',
              padding: '2px 5px',
              fontFamily: 'inherit',
              fontSize: '14px'
            }}
          /> 
          of {numPages || '-'}
        </span>

        <button onClick={() => setPageNumber(Math.min(numPages, pageNumber + 1))} disabled={pageNumber >= numPages} className="dark-button">Next</button>
      </div>
    </div>
  );
}
