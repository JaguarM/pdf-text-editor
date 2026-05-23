import { create } from 'zustand';
import { produce } from 'immer';

export const usePdfStore = create((set, get) => ({
  pdfDoc: null,
  pdfPage: null,
  textItems: [],
  extractedImageUrl: null,
  pdfDimensions: { width: 0, height: 0 },
  
  fileUrl: '/sample.pdf',
  numPages: 0,
  pageNumber: 1,
  scale: 1.0,
  
  leftActiveTab: 'pdf',
  rightActiveTab: 'extracted',
  globalTextItems: {},
  originalTextItems: {},
  
  // Split Screen State
  leftPaneWidth: 50,
  isResizing: false,
  
  // Active Text Item Sync State
  activeId: null,
  // highlightIds holds compound IDs: "itemId:charIndex", e.g. "page-1-item-42:3"
  // activeId remains a plain itemId for page-navigation regex only.
  highlightIds: [],
  
  isAddingText: false,
  
  // Basic Actions
  setPdfDoc: (doc) => set({ pdfDoc: doc, numPages: doc.numPages, pageNumber: 1 }),
  setPdfPage: (page) => set({ pdfPage: page }),
  setTextItems: (items) => set({ textItems: typeof items === 'function' ? items(get().textItems) : items }),
  setExtractedImageUrl: (url) => set({ extractedImageUrl: url }),
  setPdfDimensions: (dims) => set({ pdfDimensions: dims }),
  setFileUrl: (url) => set({ fileUrl: url }),
  setPageNumber: (num) => set({ pageNumber: num }),
  setScale: (scale) => set({ scale }),
  setLeftActiveTab: (tab) => set({ leftActiveTab: tab }),
  setRightActiveTab: (tab) => set({ rightActiveTab: tab }),
  setGlobalTextItems: (itemsMap) => set({ globalTextItems: typeof itemsMap === 'function' ? itemsMap(get().globalTextItems) : itemsMap }),
  setOriginalTextItems: (itemsMap) => set({ originalTextItems: itemsMap }),
  setLeftPaneWidth: (width) => set({ leftPaneWidth: width }),
  setIsResizing: (resizing) => set({ isResizing: resizing }),
  setActiveId: (id) => set({ activeId: id }),
  setHighlightIds: (ids) => set({ highlightIds: typeof ids === 'function' ? ids(get().highlightIds) : ids }),
  setIsAddingText: (adding) => set({ isAddingText: adding }),
  
  // Complex Actions using Immer for immutable updates
  handleBase64Change: (index, newValue, base64Data) => set(produce((state) => {
    const itemData = base64Data[index];
    if (!itemData) return;
    const charObjs = itemData.charObjs;
    if (charObjs.length === 0) return;
    
    // Find all unique items involved in this chunk
    const involvedItems = Array.from(new Set(charObjs.map(c => JSON.stringify({ page: c.page, id: c.itemId }))));
    const firstItem = JSON.parse(involvedItems[0]);
    
    // Clear all involved items
    involvedItems.forEach(itemStr => {
      const { page, id } = JSON.parse(itemStr);
      if (state.globalTextItems[page]) {
        const item = state.globalTextItems[page].find(it => it.id === id);
        if (item) item.str = "";
      }
      if (page === state.pageNumber) {
        const item = state.textItems.find(it => it.id === id);
        if (item) item.str = "";
      }
    });
    
    // Inject the edited text into the first item
    if (state.globalTextItems[firstItem.page]) {
      const item = state.globalTextItems[firstItem.page].find(it => it.id === firstItem.id);
      if (item) item.str = newValue;
    }
    if (firstItem.page === state.pageNumber) {
      const item = state.textItems.find(it => it.id === firstItem.id);
      if (item) item.str = newValue;
    }
  })),

  handleCorrection: (targetChars, replacement) => set(produce((state) => {
    const realChars = targetChars.filter(c => !c.synthetic && c.itemId && c.itemId !== 'synthetic-pad');
    if (realChars.length === 0) return;
    const firstRealChar = realChars[0];
    
    const itemIds = Array.from(new Set(realChars.map(c => c.itemId)));
    
    for (const itemId of itemIds) {
      let pageNum = null;
      let itemRef = null;
      let itemRefLocal = null;
      
      for (const [p, items] of Object.entries(state.globalTextItems)) {
        const found = items.find(it => it.id === itemId);
        if (found) {
          pageNum = p;
          itemRef = found;
          break;
        }
      }
      
      if (itemRef) {
        if (state.pageNumber === parseInt(pageNum, 10)) {
          itemRefLocal = state.textItems.find(it => it.id === itemId);
        }
        
        let chars = itemRef.str.split('');
        const charsToRemove = realChars.filter(c => c.itemId === itemId);
        
        for (let i = 0; i < charsToRemove.length; i++) {
          const c = charsToRemove[i];
          if (c === firstRealChar) {
            chars[c.index] = replacement;
          } else {
            chars[c.index] = '';
          }
        }
        
        itemRef.str = chars.join('');
        if (itemRefLocal) itemRefLocal.str = itemRef.str;
      }
    }
  })),

  handleTextChange: (id, newText) => set(produce((state) => {
    const textItem = state.textItems.find(item => item.id === id);
    if (textItem) textItem.str = newText;
    
    if (state.globalTextItems[state.pageNumber]) {
      const globalItem = state.globalTextItems[state.pageNumber].find(item => item.id === id);
      if (globalItem) globalItem.str = newText;
    }
  })),

  handleFocus: (id, source, groupOfIds = []) => set(produce((state) => {
    state.activeId = id;
    const newHighlightIds = groupOfIds.length > 0 ? groupOfIds : [id];
    state.highlightIds = newHighlightIds;
    
    // Auto-switch page if needed
    const pageMatch = id.match(/^page-(\d+)-item/);
    if (pageMatch && pageMatch[1]) {
      const itemPageNum = parseInt(pageMatch[1], 10);
      if (itemPageNum !== state.pageNumber) {
        state.pageNumber = itemPageNum;
      }
    }
  }))
}));
