import * as pdfjsLib from 'pdfjs-dist';

/**
 * Replicate PDF.js TextLayer's exact text positioning algorithm.
 *
 * PDF.js TextLayer internally:
 *   1. Computes `fontHeight = Math.hypot(tx[2], tx[3])`
 *   2. Computes `fontAscent = fontHeight * ascent_ratio`  where ascent_ratio
 *      comes from `ctx.measureText("").fontBoundingBoxAscent / (ascent + descent)`.
 *   3. Sets `left = tx[4]`, `top = tx[5] - fontAscent` (for angle === 0).
 *   4. Stores positions as **percentages** of pageWidth/pageHeight, but since we
 *      render at a known scale we convert back to absolute pixels.
 *   5. Computes `scaleX = canvasWidth * scaleFactor / measuredTextWidth`.
 *
 * This function reproduces all five steps exactly, producing an array of
 * item descriptors ready for absolute-pixel positioning in our overlay.
 *
 * @param {Object}  page      – A PDFPageProxy from pdfjs-dist
 * @param {Object}  viewport  – The viewport obtained via page.getViewport({ scale })
 * @param {number}  pageNum   – 1-based page number (used to build item IDs)
 * @returns {Promise<Array>}  – Array of text-item objects
 */

// ─── Ascent cache (mirrors TextLayer.#ascentCache) ───
const ascentCache = new Map();

function getAscent(fontFamily, style, ctx) {
  const cached = ascentCache.get(fontFamily);
  if (cached !== undefined) return cached;

  // Measure the font bounding box to derive ascent ratio
  const testSize = 30;
  ctx.font = `${testSize}px ${fontFamily}`;
  const metrics = ctx.measureText('');

  let ratio = 0.8; // PDF.js default fallback
  const ascent = metrics.fontBoundingBoxAscent;
  const descent = Math.abs(metrics.fontBoundingBoxDescent);
  if (ascent) {
    ratio = ascent / (ascent + descent);
  } else if (style && style.ascent) {
    ratio = style.ascent;
  } else if (style && style.descent) {
    ratio = 1 + style.descent;
  }

  ascentCache.set(fontFamily, ratio);
  return ratio;
}

export async function extractTextItems(page, viewport, pageNum) {
  const textContent = await page.getTextContent();

  // PDF.js uses a transform that flips Y: [1, 0, 0, -1, -pageX, pageY + pageHeight]
  const { pageWidth, pageHeight, pageX, pageY } = viewport.rawDims;
  const pdfTransform = [1, 0, 0, -1, -pageX, pageY + pageHeight];

  // Canvas context for measuring text widths (mirrors TextLayer.#getCtx)
  const measureCanvas = document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d', { alpha: false });

  const scaleFactor = viewport.scale * (window.devicePixelRatio || 1);

  const items = textContent.items.map((item, index) => {
    if (item.str === undefined) return null; // skip marked-content entries

    const tx = pdfjsLib.Util.transform(pdfTransform, item.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]);

    const style = textContent.styles[item.fontName];
    let fontFamily = (style && style.fontFamily) ? style.fontFamily : 'serif';

    // Apply PDF.js's platform font-family mapping
    const isWindows = navigator.platform?.includes('Win');
    const isFirefox = navigator.userAgent?.includes('Firefox');
    if (fontFamily === 'sans-serif' && isWindows && isFirefox) {
      fontFamily = `Calibri, sans-serif`;
    } else if (fontFamily === 'monospace' && isWindows && isFirefox) {
      fontFamily = `Lucida Console, monospace`;
    }

    const ascentRatio = getAscent(fontFamily, style, ctx);
    const fontAscent = fontHeight * ascentRatio;

    // Position in PDF-space (unscaled page units)
    let angle = Math.atan2(tx[1], tx[0]);
    if (style && style.vertical) angle += Math.PI / 2;

    let leftPdf, topPdf;
    if (angle === 0) {
      leftPdf = tx[4];
      topPdf = tx[5] - fontAscent;
    } else {
      leftPdf = tx[4] + fontAscent * Math.sin(angle);
      topPdf = tx[5] - fontAscent * Math.cos(angle);
    }

    // Convert percentage-of-page to absolute pixels at our viewport scale
    const left = (leftPdf / pageWidth) * viewport.width;
    const top = (topPdf / pageHeight) * viewport.height;

    // ─── scaleX calculation (mirrors TextLayer.#layout) ───
    const canvasWidth = (style && style.vertical) ? item.height : item.width;
    let scaleX = 1;
    if (item.str.length > 1 || (item.str !== ' ' && item.transform[0] !== item.transform[3])) {
      // Need to compute scaleX
      const fontSize = fontHeight * scaleFactor;
      ctx.font = `${fontSize}px ${fontFamily}`;
      const measured = ctx.measureText(item.str);
      if (measured.width > 0 && canvasWidth > 0) {
        scaleX = (canvasWidth * scaleFactor) / measured.width;
      }
    }

    // Font size in viewport pixels
    const fontSizePx = (fontHeight / pageHeight) * viewport.height;

    return {
      str: item.str,
      left,
      top,
      width: canvasWidth * viewport.scale,
      height: fontSizePx,
      fontSize: fontSizePx,
      fontFamily,
      dir: item.dir,
      scaleX,
      angle: angle !== 0 ? angle * (180 / Math.PI) : 0,
      id: `page-${pageNum}-item-${index}`
    };
  }).filter(Boolean); // Remove nulls (marked-content entries)

  measureCanvas.remove();
  return items;
}
