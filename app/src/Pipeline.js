// Modular Text Transformation Pipeline
import { rules } from './corrections/rules';


// Flatten all items into a single character stream
export function buildCharacterStream(globalTextItems, totalPages) {
  const stream = [];
  
  for (let page = 1; page <= totalPages; page++) {
    const items = globalTextItems[page] || [];
    
    // Sort items vertically then horizontally to ensure reading order
    const sortedItems = [...items].sort((a, b) => {
      if (Math.abs(a.top - b.top) > 5) {
        return a.top - b.top;
      }
      return a.left - b.left;
    });

    let currentTop = null;
    for (const item of sortedItems) {
      if (item.isSpacer) continue; // Skip physical UI spacers
      
      if (currentTop !== null && Math.abs(item.top - currentTop) > 5) {
        stream.push({ char: '\n', isNewline: true, page, itemId: item.id, index: 0 });
      }
      currentTop = item.top;

      const text = item.str;
      for (let i = 0; i < text.length; i++) {
        stream.push({
          char: text[i],
          page,
          itemId: item.id,
          index: i
        });
      }
      
      // We will add a space between items just in case they were separated in the PDF.
      stream.push({ char: ' ', isSpace: true, page, itemId: item.id, index: text.length });
    }
  }
  return stream;
}

// Stage 1 & 2: Find JVBER, remove non-base64, return filtered stream
export function applyBase64Filter(stream) {
  // Join the stream to a string to easily search for JVBER
  const fullText = stream.map(s => s.char).join('');
  const startIndex = fullText.indexOf('JVBER');
  
  if (startIndex === -1) {
    return []; // JVBER not found
  }
  
  // Cut off everything before JVBER
  const afterJVBER = stream.slice(startIndex);
  
  // Filter out lines containing EFTA + 8 numbers
  const cleanAfterJVBER = [];
  let currentLine = [];
  for (const obj of afterJVBER) {
    currentLine.push(obj);
    if (obj.char === '\n') {
      const lineText = currentLine.map(c => c.char).join('');
      if (!/EFTA\d{8}/.test(lineText)) {
        cleanAfterJVBER.push(...currentLine);
      }
      currentLine = [];
    }
  }
  if (currentLine.length > 0) {
    const lineText = currentLine.map(c => c.char).join('');
    if (!/EFTA\d{8}/.test(lineText)) {
      cleanAfterJVBER.push(...currentLine);
    }
  }
  
  // Filter to only valid base64 characters AND newlines so we preserve lines
  const validBase64 = /^[A-Za-z0-9+/=\n]$/;
  const filtered = cleanAfterJVBER.filter(s => {
    return validBase64.test(s.char);
  });
  
  return filtered;
}

const LONG_SUBS = [
  { pat: 'rm', rep: 'm' },
  { pat: 'Ic', rep: 'k' },
  { pat: 'lc', rep: 'k' },
  { pat: 'IC', rep: 'K' },
  { pat: 'lC', rep: 'K' },
  { pat: 'vv', rep: 'w' },
  { pat: 'VV', rep: 'W' }
];

// Stage 3: Preserve physical lines and fix lengths to 76
export function applyLineFixes(filteredStream) {
  // Split into physical lines based on '\n'
  const rawLines = [];
  let currentLine = [];
  for (const obj of filteredStream) {
    if (obj.char === '\n') {
      rawLines.push(currentLine);
      currentLine = [];
    } else {
      currentLine.push(obj);
    }
  }
  if (currentLine.length > 0) rawLines.push(currentLine);

  // Merge lines < 40 chars into the previous line
  const mergedLines = [];
  for (let i = 0; i < rawLines.length; i++) {
    if (i > 0 && rawLines[i].length < 40 && rawLines[i].length > 0) {
      mergedLines[mergedLines.length - 1] = mergedLines[mergedLines.length - 1].concat(rawLines[i]);
    } else {
      mergedLines.push(rawLines[i]);
    }
  }

  const fixedLines = [];

  for (let i = 0; i < mergedLines.length; i++) {
    let line = [...mergedLines[i]];
    let isRed = false;

    // Last line may be short padding — leave untouched
    if (i === mergedLines.length - 1) {
      fixedLines.push({ charObjs: line, isRed: false, isYellow: false, originalLineIdx: i });
      continue;
    }

    // A line is 'red' if its length before fixing is not exactly 76
    // This inherently covers lines that had invalid base64 characters stripped out earlier.
    if (line.length !== 76) {
      isRed = true;
    }

    // Fix too-long lines
    while (line.length > 76) {
      let substituted = false;
      for (const { pat, rep } of LONG_SUBS) {
        // Find last occurrence (rfind)
        let pos = -1;
        for (let k = line.length - 2; k >= 0; k--) {
          if (line[k].char === pat[0] && line[k + 1].char === pat[1]) {
            pos = k;
            break;
          }
        }
        if (pos !== -1) {
          const replacementObj = { ...line[pos], char: rep, synthetic: true };
          line.splice(pos, 2, replacementObj);
          substituted = true;
          break;
        }
      }
      if (!substituted) {
        line.pop(); // remove last char
      }
    }

    // Fix too-short lines
    let mDone = false;
    while (line.length < 76) {
      if (!mDone) {
        let pos = -1;
        for (let k = line.length - 1; k >= 0; k--) {
          if (line[k].char === 'm') {
            pos = k;
            break;
          }
        }
        if (pos !== -1) {
          const rObj = { ...line[pos], char: 'r', synthetic: true };
          const mObj = { ...line[pos], char: 'm', synthetic: true };
          line.splice(pos, 1, rObj, mObj);
          mDone = true;
          continue;
        }
      }
      
      // Append '1'
      const lastObj = line.length > 0 ? line[line.length - 1] : { page: 1, itemId: 'synthetic-pad', index: 0 };
      line.push({ ...lastObj, char: '1', synthetic: true });
    }

    // Check for yellow indicators: contains known suspect characters
    let isYellow = false;
    if (!isRed) {
      const lineText = line.map(c => c.char).join('');
      for (const rule of rules) {
        const regex = new RegExp(rule.match);
        if (regex.test(lineText)) {
          isYellow = true;
          break;
        }
      }
    }

    fixedLines.push({ charObjs: line, isRed, isYellow, originalLineIdx: i });
  }

  return fixedLines;
}

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_MAP = {};
for (let i = 0; i < 64; i++) {
  B64_MAP[BASE64_CHARS[i]] = i;
}

// Stage 4: Decode base64 to bytes while maintaining a 3-to-4 provenance map
export function decodeBase64WithProvenance(fixedLines) {
  const stream = fixedLines.map(l => l.charObjs).flat();
  const byteObjs = [];
  
  for (let i = 0; i < stream.length; i += 4) {
    const chunk = stream.slice(i, i + 4);
    if (chunk.length < 4) {
      // Ignore trailing incomplete chunks if the file was truncated
      break; 
    }
    
    const c1 = chunk[0];
    const c2 = chunk[1];
    const c3 = chunk[2];
    const c4 = chunk[3];
    
    const i1 = B64_MAP[c1.char] !== undefined ? B64_MAP[c1.char] : 0;
    const i2 = B64_MAP[c2.char] !== undefined ? B64_MAP[c2.char] : 0;
    const i3 = c3.char === '=' ? 0 : (B64_MAP[c3.char] !== undefined ? B64_MAP[c3.char] : 0);
    const i4 = c4.char === '=' ? 0 : (B64_MAP[c4.char] !== undefined ? B64_MAP[c4.char] : 0);
    
    const n = (i1 << 18) | (i2 << 12) | (i3 << 6) | i4;
    
    const b1 = (n >> 16) & 255;
    const b2 = (n >> 8) & 255;
    const b3 = n & 255;
    
    // Every byte generated points back to all 4 parent base64 charObjs
    byteObjs.push({ byteValue: b1, charObjs: chunk, byteIndexInChunk: 0 });
    
    if (c3.char !== '=') {
      byteObjs.push({ byteValue: b2, charObjs: chunk, byteIndexInChunk: 1 });
    }
    if (c4.char !== '=') {
      byteObjs.push({ byteValue: b3, charObjs: chunk, byteIndexInChunk: 2 });
    }
  }
  
  return byteObjs;
}
