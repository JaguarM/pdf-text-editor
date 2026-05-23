import React from 'react';
import { usePdfStore } from '../store/pdfStore';
import ExtractedTextEditor from './ExtractedTextEditor';
import Base64Editor from './Base64Editor';
import DecodedEditor from './DecodedEditor';
import PDFViewer from './PDFViewer';

export default function PaneWorkspace({ side }) {
  const { leftActiveTab, rightActiveTab, setLeftActiveTab, setRightActiveTab } = usePdfStore();
  
  const activeTab = side === 'left' ? leftActiveTab : rightActiveTab;
  const setActiveTab = side === 'left' ? setLeftActiveTab : setRightActiveTab;

  // Render the tab bar items.
  // Left pane includes the PDF tab by default. Right pane gets it too, for full flexibility.
  const tabs = [
    { id: 'pdf', label: 'PDF.pdf' },
    { id: 'extracted', label: 'Extracted_Text.txt' },
    { id: 'base64', label: 'base64.txt' },
    { id: 'decoded', label: 'decoded.txt' }
  ];

  return (
    <div style={{ 
      flex: 1,
      overflow: 'hidden',
      backgroundColor: '#272822',
      boxSizing: 'border-box',
      fontFamily: "'Consolas', 'Courier New', monospace",
      display: 'flex',
      flexDirection: 'column'
    }}>
      {/* Notepad++ Tab Bar Aesthetic */}
      <div style={{ 
        backgroundColor: '#1e1e1e', 
        padding: '5px 10px 0 10px', 
        color: '#aaa',
        fontSize: '12px',
        borderBottom: '1px solid #333',
        display: 'flex',
        gap: '2px',
        flexShrink: 0
      }}>
        {tabs.map(tab => (
          <span 
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{ 
              backgroundColor: activeTab === tab.id ? '#272822' : '#141414', 
              padding: '4px 15px', 
              display: 'inline-block',
              borderTop: activeTab === tab.id ? '2px solid #ff8c00' : '2px solid transparent', 
              borderRight: '1px solid #333', 
              borderLeft: '1px solid #333',
              borderTopLeftRadius: '3px',
              borderTopRightRadius: '3px',
              color: activeTab === tab.id ? '#fff' : '#888',
              cursor: 'pointer',
              userSelect: 'none'
            }}
          >
            {tab.label}
          </span>
        ))}
      </div>

      {/* Editor content area — flex:1 gives the virtualized lists their height */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {activeTab === 'pdf' && <PDFViewer side={side} />}
        {activeTab === 'extracted' && <ExtractedTextEditor side={side} />}
        {activeTab === 'base64' && <Base64Editor side={side} />}
        {activeTab === 'decoded' && <DecodedEditor side={side} />}
      </div>
    </div>
  );
}
