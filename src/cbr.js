import { createExtractorFromData } from 'node-unrar-js/esm/index.esm.js';

let cachedWasmBinary = null;

async function getUnrarWasmBinary() {
  if (cachedWasmBinary) return cachedWasmBinary;
  const res = await fetch('/wasm/unrar.wasm');
  if (!res.ok) {
    throw new Error('Não foi possível carregar o módulo de descompactação .CBR (unrar.wasm).');
  }
  cachedWasmBinary = await res.arrayBuffer();
  return cachedWasmBinary;
}

/**
 * Inspects file header magic bytes so misnamed .cbr (actually ZIP) or .cbz (actually RAR)
 * files still open seamlessly.
 */
export function detectArchiveFormat(arrayBuffer, fileName = '') {
  const bytes = new Uint8Array(arrayBuffer, 0, Math.min(1024, arrayBuffer.byteLength));
  // ZIP: PK\x03\x04 or PK\x05\x06 or PK\x07\x08
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
    return 'zip';
  }
  // RAR4 (Rar!\x1a\x07\x00) or RAR5 (Rar!\x1a\x07\x01\x00)
  if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) {
    return 'rar';
  }
  // PDF: %PDF- anywhere in first 1024 bytes
  const head = new TextDecoder('latin1').decode(bytes);
  if (head.includes('%PDF-')) {
    return 'pdf';
  }
  // Detect accidental HTML error/login page returned instead of binary comic
  const trimmedHead = head.trimStart().toLowerCase();
  if (trimmedHead.startsWith('<!doctype html') || trimmedHead.startsWith('<html')) {
    return 'html';
  }
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.cbr') || lower.endsWith('.rar')) return 'rar';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.cbz') || lower.endsWith('.zip')) return 'zip';
  return 'unknown';
}

/**
 * Extracts entries from a RAR4/RAR5 (.cbr / .rar) archive in memory using WASM.
 * Returns { entries, readEntryBytes } matching the same shape as extractZipEntries.
 */
export async function extractRarEntries(arrayBuffer) {
  const wasmBinary = await getUnrarWasmBinary();
  const extractor = await createExtractorFromData({
    wasmBinary,
    data: arrayBuffer
  });

  const extracted = extractor.extract();
  const fileMap = new Map();
  const entries = [];

  for (const item of extracted.files) {
    const header = item.fileHeader;
    if (!header || header.flags?.directory) continue;
    const name = (header.name || '').replace(/\\/g, '/');
    if (!name || name.includes('__MACOSX/') || name.split('/').pop().startsWith('._')) continue;
    if (item.extraction) {
      entries.push({ name, size: header.unpSize || item.extraction.byteLength });
      fileMap.set(name, item.extraction);
    }
  }

  async function readEntryBytes(entry) {
    const data = fileMap.get(entry.name);
    if (!data) throw new Error(`Não foi possível extrair ${entry.name} do arquivo .CBR.`);
    return data;
  }

  return { entries, readEntryBytes };
}
