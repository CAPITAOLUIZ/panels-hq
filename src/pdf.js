/* =========================================================================
   PANELS HQ — Native PDF.js Comic Renderer
   Renders PDF comic pages directly onto crisp high-DPI images/canvases so
   PDFs work seamlessly on Android, iOS, iPad, Desktop, and installed PWAs
   (replacing <iframe src="blob:..."> which mobile browsers refuse to open).
   ========================================================================= */

import * as pdfjsLib from 'pdfjs-dist';

// Serve the matching PDF.js worker locally from /public/pdf.worker.min.mjs
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

/**
 * Loads a PDFDocumentProxy from an ArrayBuffer, Uint8Array, or Blob.
 * Always clones bytes so transferring to the PDF.js worker never detaches caller buffers.
 */
export async function loadPdfDocument(input) {
  let rawBytes;
  if (input instanceof Blob) {
    rawBytes = new Uint8Array(await input.arrayBuffer());
  } else if (input instanceof ArrayBuffer) {
    rawBytes = new Uint8Array(input.slice(0));
  } else if (ArrayBuffer.isView(input)) {
    rawBytes = new Uint8Array(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength));
  } else {
    throw new Error('Formato de dados PDF inválido.');
  }

  // Verify %PDF header somewhere in first 1024 bytes (PDF spec allows small preamble)
  const headText = new TextDecoder('latin1').decode(rawBytes.subarray(0, Math.min(1024, rawBytes.length)));
  if (!headText.includes('%PDF-')) {
    throw new Error('O arquivo baixado não é um PDF válido (pode estar corrompido ou restrito no Drive).');
  }

  const loadingTask = pdfjsLib.getDocument({
    data: rawBytes,
    useSystemFonts: true,
    isEvalSupported: false
  });
  return await loadingTask.promise;
}

/**
 * Renders a 1-indexed PDF page onto an offscreen canvas and returns a Blob URL
 * suitable for <img> rendering inside Single, Double, and Vertical Webtoon modes.
 */
export async function renderPdfPageToBlobUrl(pdfDoc, pageNumber, { maxWidth = 1500, quality = 0.9 } = {}) {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetWidth = Math.min(maxWidth * dpr, 2400);
  const scale = Math.max(0.75, Math.min(3, targetWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  page.cleanup();

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error(`Falha ao renderizar página ${pageNumber} do PDF.`);
  return URL.createObjectURL(blob);
}

/**
 * Extracts exact page count and a crisp cover thumbnail DataURL from Page 1 of a PDF.
 */
export async function extractPdfCoverAndPageCount(arrayBuffer) {
  let pdfDoc = null;
  try {
    pdfDoc = await loadPdfDocument(arrayBuffer);
    const pageCount = Math.max(1, pdfDoc.numPages || 1);

    const page = await pdfDoc.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.max(0.25, Math.min(1.5, 380 / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    page.cleanup();

    const coverDataUrl = canvas.toDataURL('image/jpeg', 0.82);
    canvas.width = 0;
    canvas.height = 0;
    return { pageCount, coverDataUrl };
  } finally {
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch {}
    }
  }
}
