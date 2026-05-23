/**
 * Save / Export a modified PDF using raw incremental PDF updates.
 *
 * Instead of pdf-lib's full load+save (which rewrites the entire file),
 * this appends only the *changed* content as an incremental update —
 * identical to how Adobe Acrobat saves.
 *
 * When nothing is edited, the output is byte-identical to the input.
 */

/**
 * @param {string} fileUrl             – URL (or blob URL) of the original PDF
 * @param {Object} globalTextItems     – Current (edited) text items, keyed by page number
 * @param {Object} originalTextItems   – Frozen snapshot at load time
 */
export async function savePdf(fileUrl, globalTextItems, originalTextItems) {
  // ─── 1. Fetch original bytes ───
  const response = await fetch(fileUrl);
  const existingPdfBytes = new Uint8Array(await response.arrayBuffer());

  // ─── 2. Compute diffs across ALL pages ───
  const allEdits = new Map();
  const pageNums = new Set([
    ...Object.keys(globalTextItems).map(Number),
    ...Object.keys(originalTextItems).map(Number),
  ]);

  for (const pageNum of pageNums) {
    const currentItems = globalTextItems[pageNum];
    const originalItems = originalTextItems[pageNum];
    if (!currentItems || !originalItems) continue;

    const edits = [];
    for (let i = 0; i < currentItems.length; i++) {
      const curr = currentItems[i];
      const orig = originalItems[i];
      if (!orig || curr.str !== orig.str) {
        edits.push({ curr, orig: orig || null, index: i });
      }
    }
    if (edits.length > 0) {
      allEdits.set(pageNum, edits);
    }
  }

  // ─── 3. Parse the original PDF structure ───
  const pdfStr = latin1Decode(existingPdfBytes);
  const { oldXrefOffset, trailerSize, rootRef, infoRef } = parseTrailer(pdfStr);
  const pageObjRefs = findPageObjects(pdfStr, rootRef);

  // ─── 4. Build overlay objects ───
  let nextObjNum = trailerSize;
  const newObjects = [];
  const overlayFontName = '/F_Overlay';
  let fontObjNum = null;

  for (const [pageNum, edits] of allEdits) {
    const pageIdx = pageNum - 1;
    if (pageIdx >= pageObjRefs.length) continue;

    // Lazily embed the font object only if we have actual edits
    if (fontObjNum === null) {
      fontObjNum = nextObjNum++;
      newObjects.push({
        objNum: fontObjNum, gen: 0,
        data: `${fontObjNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj`
      });
    }

    const pageObjNum = pageObjRefs[pageIdx].objNum;
    const pageHeight = getPageHeight(pdfStr, pageObjNum);

    // Build overlay content stream
    let sc = 'q\n';
    for (const edit of edits) {
      const item = edit.curr;
      if (!item.str && !edit.orig?.str) continue;

      // Cover old text with white rectangle
      if (edit.orig && edit.orig.str) {
        const origX = edit.orig.left;
        const origY = pageHeight - edit.orig.top - edit.orig.fontSize;
        const rectW = Math.max(edit.orig.width || 0, edit.orig.fontSize * edit.orig.str.length * 0.6);
        const rectH = edit.orig.fontSize * 1.3;
        sc += `1 1 1 rg\n`;
        sc += `${fmt(origX)} ${fmt(origY - (rectH - edit.orig.fontSize) / 2)} ${fmt(rectW)} ${fmt(rectH)} re f\n`;
      }

      // Draw replacement text
      if (item.str) {
        const fontSize = Math.max(item.fontSize, 4);
        const pdfX = item.left;
        const pdfY = pageHeight - item.top - item.fontSize;
        sc += `BT\n`;
        sc += `${overlayFontName} ${fmt(fontSize)} Tf\n`;
        sc += `0 0 0 rg\n`;
        sc += `${fmt(pdfX)} ${fmt(pdfY)} Td\n`;
        sc += `(${pdfEscape(item.str)}) Tj\n`;
        sc += `ET\n`;
      }
    }
    sc += 'Q\n';

    const streamObjNum = nextObjNum++;
    newObjects.push({
      objNum: streamObjNum, gen: 0,
      data: `${streamObjNum} 0 obj\n<< /Length ${sc.length} >>\nstream\n${sc}endstream\nendobj`
    });

    // Resolve what /Contents currently points to
    const pageObjBody = getObjBody(pdfStr, pageObjNum);

    const directArrayMatch = pageObjBody.match(/\/Contents\s*\[([\s\S]*?)\]/);
    if (directArrayMatch) {
      const origRefs = directArrayMatch[1].trim();
      const newPageObj = rebuildPageObject(
        pdfStr, pageObjNum,
        directArrayMatch[0],
        `/Contents [${origRefs} ${streamObjNum} 0 R]`,
        overlayFontName, `${fontObjNum} 0 R`
      );
      newObjects.push({ objNum: pageObjNum, gen: 0, data: newPageObj });
    } else {
      const singleRefMatch = pageObjBody.match(/\/Contents\s+(\d+)\s+(\d+)\s+R/);
      if (singleRefMatch) {
        const contentsObjNum = parseInt(singleRefMatch[1], 10);
        const contentsObjBody = getObjBody(pdfStr, contentsObjNum);

        if (contentsObjBody.trim().startsWith('[')) {
          const arrayContent = contentsObjBody.trim().match(/\[([\s\S]*)\]/);
          if (arrayContent) {
            const origArrayRefs = arrayContent[1].trim();
            const newArrayObj = `${contentsObjNum} 0 obj\n[${origArrayRefs} ${streamObjNum} 0 R]\nendobj`;
            newObjects.push({ objNum: contentsObjNum, gen: 0, data: newArrayObj });
          }
          const newPageObj = rebuildPageObject(
            pdfStr, pageObjNum,
            null, null,
            overlayFontName, `${fontObjNum} 0 R`
          );
          newObjects.push({ objNum: pageObjNum, gen: 0, data: newPageObj });
        } else {
          const newPageObj = rebuildPageObject(
            pdfStr, pageObjNum,
            singleRefMatch[0],
            `/Contents [${singleRefMatch[1]} ${singleRefMatch[2]} R ${streamObjNum} 0 R]`,
            overlayFontName, `${fontObjNum} 0 R`
          );
          newObjects.push({ objNum: pageObjNum, gen: 0, data: newPageObj });
        }
      }
    }
  }

  // ─── 5. Build incremental update (if any) ───
  let finalPdf = existingPdfBytes;
  if (newObjects.length > 0) {
    const incrementalBytes = buildIncrementalUpdate(
      existingPdfBytes, newObjects, nextObjNum, oldXrefOffset, rootRef, infoRef
    );
    finalPdf = new Uint8Array(existingPdfBytes.length + incrementalBytes.length);
    finalPdf.set(existingPdfBytes, 0);
    finalPdf.set(incrementalBytes, existingPdfBytes.length);
  }

  // ─── 6. Download ───
  triggerDownload(finalPdf, 'edited-document.pdf');
}


// ═══════════════════════════════════════════════════
//  Low-level PDF helpers
// ═══════════════════════════════════════════════════

function latin1Decode(bytes) {
  // Use TextDecoder for better performance on large files
  const decoder = new TextDecoder('latin1');
  return decoder.decode(bytes);
}

function latin1Encode(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xFF;
  return bytes;
}

function fmt(n) {
  return Number.isInteger(n) ? n.toString() : n.toFixed(4).replace(/\.?0+$/, '');
}

function pdfEscape(str) {
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function parseTrailer(pdfStr) {
  const startxrefIdx = pdfStr.lastIndexOf('startxref');
  if (startxrefIdx === -1) throw new Error('Could not find startxref in PDF');
  const startxrefMatch = pdfStr.slice(startxrefIdx).match(/startxref\s+(\d+)/);
  
  const trailerIdx = pdfStr.lastIndexOf('trailer', startxrefIdx);
  const trailerBlock = trailerIdx !== -1 ? pdfStr.slice(trailerIdx, startxrefIdx) : '';
  
  let trailerSize = 0, rootRef = '', infoRef = '';
  const s = trailerBlock.match(/\/Size\s+(\d+)/); if (s) trailerSize = parseInt(s[1], 10);
  const r = trailerBlock.match(/\/Root\s+(\d+\s+\d+\s+R)/); if (r) rootRef = r[1];
  const inf = trailerBlock.match(/\/Info\s+(\d+\s+\d+\s+R)/); if (inf) infoRef = inf[1];
  
  // If Root is not in this trailer (could happen in some incremental updates), we'd need to trace /Prev.
  // For simplicity, we assume Root is present or we can find it in the entire file.
  if (!rootRef) {
    const backupR = pdfStr.match(/\/Root\s+(\d+\s+\d+\s+R)/);
    if (backupR) rootRef = backupR[1];
  }

  return { oldXrefOffset: parseInt(startxrefMatch[1], 10), trailerSize, rootRef, infoRef };
}

/**
 * Get the body of a PDF object (everything between `N 0 obj` and `endobj`).
 */
function getObjBody(pdfStr, objNum) {
  const re = new RegExp(`${objNum}\\s+0\\s+obj([\\s\\S]*?)endobj`);
  const m = pdfStr.match(re);
  return m ? m[1] : '';
}

/**
 * Find all page object numbers via the page tree.
 */
function findPageObjects(pdfStr, rootRef) {
  const rootObjNum = parseInt(rootRef.match(/(\d+)/)[1], 10);
  const rootBody = getObjBody(pdfStr, rootObjNum);
  const pagesMatch = rootBody.match(/\/Pages\s+(\d+)\s+0\s+R/);
  if (!pagesMatch) return [];
  return collectPages(pdfStr, parseInt(pagesMatch[1], 10));
}

function collectPages(pdfStr, objNum) {
  const body = getObjBody(pdfStr, objNum);
  if (!body) return [];
  // If this is a /Pages node (has /Kids), recurse
  if (body.match(/\/Type\s*\/Pages/)) {
    const kidsMatch = body.match(/\/Kids\s*\[([\s\S]*?)\]/);
    if (!kidsMatch) return [];
    const refs = [...kidsMatch[1].matchAll(/(\d+)\s+0\s+R/g)];
    const pages = [];
    for (const r of refs) pages.push(...collectPages(pdfStr, parseInt(r[1], 10)));
    return pages;
  }
  // Otherwise it's a /Page leaf
  return [{ objNum }];
}

function getPageHeight(pdfStr, pageObjNum) {
  const body = getObjBody(pdfStr, pageObjNum);
  const m = body.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
  if (m) return parseFloat(m[4]);
  const parentMatch = body.match(/\/Parent\s+(\d+)\s+0\s+R/);
  if (parentMatch) return getPageHeight(pdfStr, parseInt(parentMatch[1], 10));
  return 842;
}

/**
 * Rebuild a page object with optional /Contents replacement and font addition.
 *
 * @param {string} pdfStr        – Full PDF as latin1 string
 * @param {number} pageObjNum    – Object number of the page
 * @param {string|null} oldContents – Text to find and replace (e.g., "/Contents 23 0 R"), or null to not change
 * @param {string|null} newContents – Replacement text, or null
 * @param {string} fontName      – e.g., "/F_Overlay"
 * @param {string} fontRef       – e.g., "303 0 R"
 */
function rebuildPageObject(pdfStr, pageObjNum, oldContents, newContents, fontName, fontRef) {
  let body = getObjBody(pdfStr, pageObjNum).trim();
  // Strip outer << >>
  if (body.startsWith('<<')) body = body.slice(2);
  if (body.endsWith('>>')) body = body.slice(0, -2);

  // Replace /Contents if requested
  if (oldContents && newContents) {
    body = body.replace(oldContents, newContents);
  }

  // Add font to /Resources /Font
  const fontEntry = `${fontName} ${fontRef}`;
  const fontDictMatch = body.match(/\/Font\s*<<((?:[^<>]|<<[^>]*>>)*)>>/);
  if (fontDictMatch) {
    body = body.replace(fontDictMatch[0], `/Font <<${fontDictMatch[1]} ${fontEntry} >>`);
  } else {
    // Look for /Resources <<...>>
    const resMatch = body.match(/\/Resources\s*<<((?:[^<>]|<<(?:[^<>]|<<[^>]*>>)*>>)*)>>/);
    if (resMatch) {
      const newRes = `/Resources <<${resMatch[1]} /Font << ${fontEntry} >> >>`;
      body = body.replace(resMatch[0], newRes);
    } else {
      body += `\n/Resources << /Font << ${fontEntry} >> >>`;
    }
  }

  return `${pageObjNum} 0 obj\n<<${body}>>\nendobj`;
}

function buildIncrementalUpdate(originalBytes, newObjects, newSize, prevXrefOffset, rootRef, infoRef) {
  const baseOffset = originalBytes.length;
  let u = '\n';

  const offsets = new Map();
  for (const obj of newObjects) {
    offsets.set(obj.objNum, baseOffset + u.length);
    u += obj.data + '\n';
  }

  const xrefOffset = baseOffset + u.length;
  u += 'xref\n';

  const sorted = [...offsets.keys()].sort((a, b) => a - b);
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i];
    let end = start;
    while (i + 1 < sorted.length && sorted[i + 1] === end + 1) { i++; end = sorted[i]; }
    u += `${start} ${end - start + 1}\n`;
    for (let n = start; n <= end; n++) {
      u += `${offsets.get(n).toString().padStart(10, '0')} 00000 n \n`;
    }
    i++;
  }

  u += `trailer\n<<\n  /Size ${newSize}\n`;
  if (rootRef) u += `  /Root ${rootRef}\n`;
  if (infoRef) u += `  /Info ${infoRef}\n`;
  u += `  /Prev ${prevXrefOffset}\n>>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return latin1Encode(u);
}

function triggerDownload(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
