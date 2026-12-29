import './style.css';
import { detectArchiveFormat, extractRarEntries } from './cbr.js';
import { loadPdfDocument, renderPdfPageToBlobUrl, extractPdfCoverAndPageCount } from './pdf.js';
import { lookupCanonicalArc } from './chronology.js';
import {
  getSavedDriveLink,
  saveDriveLink,
  parseDriveLink,
  listPublicDriveFolder,
  collectPublicDriveFolderRecursive,
  downloadPublicDriveFile
} from './drive.js';

/* =========================================================================
   PANELS HQ PWA — Core Engine
   Offline-First • Pure-JS CBZ/ZIP + ComicInfo.xml • IndexedDB • Telemetry
   ========================================================================= */

// ---------- PWA Service Worker & Install Prompt ----------
let deferredInstallPrompt = null;

function isStandaloneMode() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.getElementById('nativeInstallSection')?.classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  document.getElementById('nativeInstallSection')?.classList.add('hidden');
  document.getElementById('sidebarInstallAppBtn')?.classList.add('hidden');
  document.getElementById('mobileInstallAppBtn')?.classList.add('hidden');
  closeInstallModal();
  showToast('Panels HQ instalado como aplicativo!');
});

// ---------- Theme Switcher (Dark / Light) ----------
function applyAppTheme(theme) {
  const isLight = theme === 'light';
  document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
  const metaTheme = document.getElementById('metaThemeColor');
  if (metaTheme) metaTheme.setAttribute('content', isLight ? '#f5f6f9' : '#0b0d12');
  document.querySelectorAll('.theme-icon-sun').forEach((el) => el.classList.toggle('hidden', !isLight));
  document.querySelectorAll('.theme-icon-moon').forEach((el) => el.classList.toggle('hidden', isLight));
  try {
    localStorage.setItem('panels-hq-theme', isLight ? 'light' : 'dark');
  } catch {}
}

function initTheme() {
  let saved = 'dark';
  try {
    saved = localStorage.getItem('panels-hq-theme') || 'dark';
  } catch {}
  applyAppTheme(saved);
}

// ---------- Publisher Registry & Detection ----------
const PUBLISHER_CATALOG = [
  {
    name: 'DC Comics',
    code: 'DC',
    color: '#0476F2',
    keywords: ['dc comics', 'dc universe', 'detective comics', 'action comics', 'batman', 'superman', 'wonder woman', 'mulher-maravilha', 'flash', 'justice league', 'liga da justica', 'liga da justiça', 'green lantern', 'lanterna verde', 'aquaman', 'watchmen', 'joker', 'coringa', 'titans', 'nightwing', 'asa noturna', 'supergirl', 'shazam', 'batman:', 'cavaleiro das trevas', 'ano um']
  },
  {
    name: 'Marvel Comics',
    code: 'MV',
    color: '#E62429',
    keywords: ['marvel', 'spider-man', 'spiderman', 'homem-aranha', 'homem aranha', 'x-men', 'xmen', 'avengers', 'vingadores', 'iron man', 'homem de ferro', 'thor', 'hulk', 'daredevil', 'demolidor', 'deadpool', 'wolverine', 'fantastic four', 'quarteto fantastico', 'quarteto fantástico', 'captain america', 'capitao america', 'capitão américa', 'civil war', 'guerra civil', 'infinity', 'venom', 'punisher', 'justiceiro', 'dr strange', 'doutor estranho', 'moon knight']
  },
  {
    name: 'Image Comics',
    code: 'IM',
    color: '#D97706',
    keywords: ['image comics', 'image', 'saga', 'invincible', 'invencivel', 'invencível', 'walking dead', 'spawn', 'monstress', 'east of west', 'descender', 'paper girls', 'deadly class', 'radiant black', 'kick-ass', 'department of truth']
  },
  {
    name: 'Dark Horse',
    code: 'DH',
    color: '#10B981',
    keywords: ['dark horse', 'hellboy', 'sin city', 'umbrella academy', 'black hammer', 'b.p.r.d', 'bprd', 'usagi yojimbo', 'mind mgmt', 'grendel']
  },
  {
    name: 'Vertigo',
    code: 'VT',
    color: '#0EA5E9',
    keywords: ['vertigo', 'dc black label', 'black label', 'sandman', 'hellblazer', 'constantine', 'preacher', 'fables', 'fábulas', 'y: the last man', 'transmetropolitan', 'lucifer', 'swamp thing', 'monstro do pantano']
  },
  {
    name: 'Panini / MSP',
    code: 'PN',
    color: '#E11D48',
    keywords: ['panini', 'msp', 'turma da monica', 'turma da mônica', 'graphic msp', 'chico bento', 'astronauta', 'cebolinha', 'cascao', 'cascão', 'magali', 'bidu', 'jeremias', 'laços', 'lacos']
  },
  {
    name: 'Shueisha / Mangá',
    code: 'MG',
    color: '#EA580C',
    keywords: ['shueisha', 'kodansha', 'shogakukan', 'jbc', 'newpop', 'viz', 'one piece', 'naruto', 'dragon ball', 'chainsaw man', 'jujutsu kaisen', 'berserk', 'vagabond', 'akira', 'monster', 'death note', 'hunter x hunter', 'bleach', 'fullmetal', 'demon slayer', 'kimetsu', 'my hero academia', 'vinland saga', 'solo leveling']
  },
  {
    name: 'IDW Publishing',
    code: 'IDW',
    color: '#0284C7',
    keywords: ['idw', 'tmnt', 'teenage mutant ninja turtles', 'tartarugas ninja', 'transformers', 'locke & key', 'locke and key', 'sonic the hedgehog', 'star trek', 'godzilla']
  },
  {
    name: 'Boom! Studios',
    code: 'BM',
    color: '#CA8A04',
    keywords: ['boom! studios', 'boom studios', 'something is killing the children', 'once & future', 'power rangers', 'brzrkr', 'irredeemable', 'lumberjanes']
  }
];

function getPublisherMeta(name) {
  const clean = (name || 'Independente').trim();
  const lower = clean.toLowerCase();
  const found = PUBLISHER_CATALOG.find(
    (p) => p.name.toLowerCase() === lower || p.code.toLowerCase() === lower || lower.includes(p.name.toLowerCase())
  );
  if (found) return found;
  const palette = ['#2563EB', '#059669', '#D97706', '#DC2626', '#0891B2', '#4F46E5', '#BE123C', '#65A30D'];
  let hash = 0;
  for (let i = 0; i < clean.length; i++) hash = (hash << 5) - hash + clean.charCodeAt(i);
  const words = clean.split(/\s+/).filter(Boolean);
  const code = words.length >= 2 ? (words[0][0] + words[1][0]).toUpperCase() : clean.slice(0, 2).toUpperCase();
  return { name: clean, code, color: palette[Math.abs(hash) % palette.length] };
}

function detectPublisherFromText(text) {
  const lower = (text || '').toLowerCase();
  for (const pub of PUBLISHER_CATALOG) {
    for (const kw of pub.keywords) {
      if (lower.includes(kw)) return pub.name;
    }
  }
  return 'Independente';
}

// ---------- Smart Filename & Folder Path Metadata Parser ----------
function parseComicFilename(rawName, relativePath = '') {
  const cleanRel = (relativePath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const pathParts = cleanRel ? cleanRel.split('/').filter(Boolean) : [];
  const parentDirs = pathParts.length > 1 ? pathParts.slice(0, -1) : [];
  const immediateParent = parentDirs.length > 0 ? parentDirs[parentDirs.length - 1] : '';
  const fullContext = [...parentDirs, rawName].join(' ');

  const base = rawName.replace(/\.(cbz|zip|pdf|cbr|rar|jpg|jpeg|png|webp|gif|avif)$/i, '').replace(/[_]+/g, ' ').trim();
  const working = base;

  let year = null;
  const yearMatch = working.match(/(?:\(|\[|\b)(19[3-9]\d|20[0-3]\d)(?:\)|\]|\b)/);
  if (yearMatch) {
    year = parseInt(yearMatch[1], 10);
  } else if (parentDirs.length > 0) {
    for (let i = parentDirs.length - 1; i >= 0; i--) {
      const pm = parentDirs[i].match(/(?:\(|\[|\b)(19[3-9]\d|20[0-3]\d)(?:\)|\]|\b)/);
      if (pm) {
        year = parseInt(pm[1], 10);
        break;
      }
    }
  }

  // Detect publisher from filename first, then fall back to parent folder hierarchy (e.g. "DC Comics/Batman/01.cbr")
  let publisher = detectPublisherFromText(base);
  if (publisher === 'Independente' && parentDirs.length > 0) {
    publisher = detectPublisherFromText(fullContext);
  }

  let volume = 1;
  const volMatch = working.match(/\b(?:vol(?:ume)?\.?\s*|v)(\d{1,3})\b/i) || immediateParent.match(/\b(?:vol(?:ume)?\.?\s*|v)(\d{1,3})\b/i);
  if (volMatch) volume = parseInt(volMatch[1], 10);

  let issueNumber = null;
  const hashMatch = working.match(/(?:#|ed\.?\s*|edi[çc][ãa]o\s*|cap\.?\s*|ch\.?\s*)(\d+(?:\.\d+)?)/i);
  if (hashMatch) {
    issueNumber = parseFloat(hashMatch[1]);
  } else {
    const stripped = working
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\b(?:vol(?:ume)?\.?\s*|v)\d+\b/gi, ' ');
    const numMatches = [...stripped.matchAll(/\b(\d{1,4}(?:\.\d+)?)\b/g)];
    if (numMatches.length > 0) {
      const lastNum = parseFloat(numMatches[numMatches.length - 1][1]);
      if (lastNum !== year && lastNum < 1900) issueNumber = lastNum;
    }
  }

  const cleanSeriesText = (text) =>
    (text || '')
      .replace(/[_]+/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/(?:#|ed\.?\s*|edi[çc][ãa]o\s*|cap\.?\s*|ch\.?\s*)\d+(?:\.\d+)?/gi, ' ')
      .replace(/\b(?:vol(?:ume)?\.?\s*|v)\d+\b/gi, ' ')
      .replace(/\b(19[3-9]\d|20[0-3]\d)\b/g, ' ')
      .replace(/\s+(?:dc comics|marvel comics|image comics|dark horse|idw publishing|boom!?\s*studios|panini|marvel|image|vertigo|shueisha)$/i, '')
      .replace(/\s+-\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();

  let series = cleanSeriesText(working);
  if (issueNumber !== null) {
    const trailingNumRe = new RegExp(`(?:^|\\s)0*${String(issueNumber).replace('.', '\\.')}$`);
    series = series.replace(trailingNumRe, '').trim();
  }

  // If filename was just a number or generic ("01.cbr", "Cap 02.cbz"), use the parent folder name as the series!
  const genericSeries = !series || /^(?:ed|edi[çc][ãa]o|cap|cap[ií]tulo|vol|volume|issue|hq|parte|pt|ch|chapter)?\s*\d*$/i.test(series);
  if (genericSeries && immediateParent) {
    const parentClean = cleanSeriesText(immediateParent);
    if (parentClean) series = parentClean;
  }
  if (!series) series = base;

  const issueStr = issueNumber !== null ? ` #${String(issueNumber).padStart(2, '0')}` : '';
  const title = `${series}${issueStr}`;

  // Consult canonical comic chronology database (for mixed folders without years in filenames!)
  const canon = lookupCanonicalArc(`${series} ${fullContext}`);
  let month = 1;
  let canonRank = 50;
  let era = '';
  if (canon) {
    if (!year) {
      year = canon.year;
      month = canon.month || 1;
    } else if (year === canon.year) {
      month = canon.month || 1;
    }
    canonRank = canon.canonRank ?? 50;
    era = canon.era || '';
    if (publisher === 'Independente' && canon.publisher) {
      publisher = canon.publisher;
    }
  }

  return {
    title,
    series,
    issueNumber: issueNumber !== null ? issueNumber : 1,
    volume,
    year,
    month,
    day: 1,
    canonRank,
    era,
    publisher,
    imprint: '',
    creators: '',
    summary: '',
    rtl: publisher === 'Shueisha / Mangá'
  };
}

// ---------- Automatic Chronological Comparator ----------
function compareChronological(a, b) {
  const hasManualA = typeof a.manualOrder === 'number';
  const hasManualB = typeof b.manualOrder === 'number';
  if (hasManualA && hasManualB && a.manualOrder !== b.manualOrder) {
    return a.manualOrder - b.manualOrder;
  }

  const ya = a.year || 9999;
  const yb = b.year || 9999;
  if (ya !== yb) return ya - yb;

  const ma = a.month || 1;
  const mb = b.month || 1;
  if (ma !== mb) return ma - mb;

  const ra = a.canonRank ?? 50;
  const rb = b.canonRank ?? 50;
  if (ra !== rb) return ra - rb;

  const da = a.day || 1;
  const db = b.day || 1;
  if (da !== db) return da - db;

  const sa = (a.series || a.title || '').localeCompare(b.series || b.title || '', 'pt-BR', { numeric: true, sensitivity: 'base' });
  if (sa !== 0) return sa;

  const va = a.volume || 1;
  const vb = b.volume || 1;
  if (va !== vb) return va - vb;

  const ia = a.issueNumber ?? 0;
  const ib = b.issueNumber ?? 0;
  if (ia !== ib) return ia - ib;

  return (a.title || '').localeCompare(b.title || '', 'pt-BR', { numeric: true, sensitivity: 'base' });
}

// ---------- Pure-JS ZIP / CBZ Extractor ----------
async function decompressDeflateRaw(compressedBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Seu navegador não suporta DecompressionStream para arquivos .CBZ compactados.');
  }
  const stream = new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function extractZipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Arquivo ZIP/CBZ inválido ou corrompido.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const utf8Decoder = new TextDecoder('utf-8');
  const entries = [];

  let ptr = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) break;
    const flags = view.getUint16(ptr + 8, true);
    const compression = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const uncompressedSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen);
    const name = utf8Decoder.decode(nameBytes);
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || name.includes('__MACOSX/') || name.split('/').pop().startsWith('._')) {
      continue;
    }

    entries.push({ name, compression, compressedSize, uncompressedSize, localHeaderOffset, flags });
  }

  async function readEntryBytes(entry) {
    const lh = entry.localHeaderOffset;
    if (view.getUint32(lh, true) !== 0x04034b50) {
      throw new Error(`Cabeçalho local inválido para ${entry.name}`);
    }
    const lhNameLen = view.getUint16(lh + 26, true);
    const lhExtraLen = view.getUint16(lh + 28, true);
    const dataStart = lh + 30 + lhNameLen + lhExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + entry.compressedSize);

    if (entry.compression === 0) return rawSlice.slice();
    if (entry.compression === 8) return await decompressDeflateRaw(rawSlice);
    throw new Error(`Método de compressão ZIP (${entry.compression}) não suportado para ${entry.name}`);
  }

  return { entries, readEntryBytes };
}

function parseComicInfoXml(xmlText) {
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const get = (tag) => {
      const el = doc.querySelector(tag);
      return el ? el.textContent.trim() : '';
    };
    const num = get('Number');
    const yr = get('Year');
    const mo = get('Month');
    const dy = get('Day');
    const vol = get('Volume');
    const writer = get('Writer');
    const penciller = get('Penciller');
    const creators = [writer, penciller].filter(Boolean).join(', ');
    return {
      title: get('Title'),
      series: get('Series'),
      issueNumber: num !== '' && !isNaN(parseFloat(num)) ? parseFloat(num) : null,
      volume: vol !== '' && !isNaN(parseInt(vol, 10)) ? parseInt(vol, 10) : null,
      year: yr !== '' && !isNaN(parseInt(yr, 10)) ? parseInt(yr, 10) : null,
      month: mo !== '' && !isNaN(parseInt(mo, 10)) ? parseInt(mo, 10) : null,
      day: dy !== '' && !isNaN(parseInt(dy, 10)) ? parseInt(dy, 10) : null,
      publisher: get('Publisher'),
      imprint: get('Imprint'),
      creators,
      summary: get('Summary'),
      rtl: get('Manga').toLowerCase().includes('righttoleft')
    };
  } catch {
    return null;
  }
}

function getMimeFromExt(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  const map = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml' };
  return map[ext] || 'image/jpeg';
}

async function createThumbnailDataUrl(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const maxW = 420;
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      try {
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        resolve(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('');
    };
    img.src = url;
  });
}

// ---------- IndexedDB Persistence Layer ----------
const DB_NAME = 'PanelsHQReaderDB';
const DB_VERSION = 1;
let dbInstance = null;

function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('comics')) db.createObjectStore('comics', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(storeName, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbGet(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbDeleteComic(comicId, pageCount) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['comics', 'pages'], 'readwrite');
    tx.objectStore('comics').delete(comicId);
    const pageStore = tx.objectStore('pages');
    pageStore.delete(`${comicId}_pdf`);
    for (let i = 0; i < (pageCount || 0); i++) {
      pageStore.delete(`${comicId}_${i}`);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- Sample Comics Generator (High-Craft SVG Comic Art) ----------
function svgToDataUrl(svg) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.trim());
}

function buildComicCoverSvg({ series, subtitle, issue, year, publisherCode, accent, bg1, bg2, motif }) {
  const motifShapes = {
    bat: `<path d="M200 225 C175 205 140 212 110 190 C130 225 125 250 110 265 C145 255 170 265 200 290 C230 265 255 255 290 265 C275 250 270 225 290 190 C260 212 225 205 200 225 Z" fill="#09090b"/><circle cx="200" cy="245" r="92" fill="none" stroke="${accent}" stroke-width="5" opacity="0.85"/>`,
    web: `<g stroke="#ffffff" stroke-width="2" opacity="0.28" fill="none"><circle cx="200" cy="260" r="40"/><circle cx="200" cy="260" r="80"/><circle cx="200" cy="260" r="120"/><circle cx="200" cy="260" r="160"/><line x1="200" y1="90" x2="200" y2="430"/><line x1="30" y1="260" x2="370" y2="260"/><line x1="80" y1="140" x2="320" y2="380"/><line x1="320" y1="140" x2="80" y2="380"/></g><path d="M165 245 Q200 210 235 245 Q215 280 200 265 Q185 280 165 245 Z" fill="#ffffff"/>`,
    clock: `<circle cx="200" cy="265" r="95" fill="${accent}" stroke="#111" stroke-width="6"/><circle cx="168" cy="235" r="14" fill="#111"/><circle cx="232" cy="235" r="14" fill="#111"/><path d="M150 285 Q200 335 250 285" fill="none" stroke="#111" stroke-width="10" stroke-linecap="round"/><path d="M185 182 L210 232 L175 240 Z" fill="#dc2626" opacity="0.9"/>`,
    star: `<circle cx="200" cy="260" r="88" fill="${accent}" opacity="0.22"/><polygon points="200,170 226,232 294,238 242,282 258,348 200,312 142,348 158,282 106,238 174,232" fill="${accent}" stroke="#09090b" stroke-width="4"/>`,
    horn: `<circle cx="200" cy="265" r="96" fill="#09090b" opacity="0.55"/><path d="M145 210 L170 170 L180 225 L220 225 L230 170 L255 210 L248 315 L200 345 L152 315 Z" fill="${accent}"/><rect x="165" y="252" width="24" height="10" rx="2" fill="#facc15"/><rect x="211" y="252" width="24" height="10" rx="2" fill="#facc15"/>`,
    moon: `<circle cx="200" cy="255" r="90" fill="none" stroke="${accent}" stroke-width="4" opacity="0.8"/><path d="M225 180 A78 78 0 1 0 225 330 A58 58 0 1 1 225 180 Z" fill="${accent}"/><circle cx="150" cy="210" r="4" fill="#fff"/><circle cx="260" cy="200" r="3" fill="#fff"/><circle cx="270" cy="300" r="4" fill="#fff"/>`
  };

  const titleSize = series.length > 16 ? 21 : series.length > 12 ? 25 : 30;
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
      <pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r="1.4" fill="#ffffff" opacity="0.09"/>
      </pattern>
    </defs>
    <rect width="400" height="600" fill="url(#bg)"/>
    <rect width="400" height="600" fill="url(#dots)"/>
    <rect x="14" y="14" width="372" height="572" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2" rx="6"/>
    <rect x="24" y="24" width="66" height="84" rx="4" fill="#09090b" stroke="${accent}" stroke-width="2.5"/>
    <text x="57" y="54" text-anchor="middle" fill="${accent}" font-family="Arial Black, sans-serif" font-size="18" font-weight="900">${publisherCode}</text>
    <line x1="34" y1="64" x2="80" y2="64" stroke="#ffffff" stroke-opacity="0.25" stroke-width="1.5"/>
    <text x="57" y="88" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="18" font-weight="800">#${issue}</text>
    <rect x="306" y="24" width="70" height="28" rx="4" fill="#09090b" fill-opacity="0.7"/>
    <text x="341" y="43" text-anchor="middle" fill="#ffffff" font-family="monospace" font-size="14" font-weight="700">${year}</text>
    ${motifShapes[motif] || motifShapes.star}
    <rect x="0" y="425" width="400" height="175" fill="#09090b" fill-opacity="0.82"/>
    <rect x="24" y="425" width="72" height="4" fill="${accent}"/>
    <text x="26" y="476" fill="#ffffff" font-family="Arial Black, Impact, sans-serif" font-size="${titleSize}" font-weight="900" letter-spacing="0.4">${series}</text>
    <text x="26" y="510" fill="${accent}" font-family="Arial, sans-serif" font-size="16" font-weight="700">${subtitle}</text>
    <text x="26" y="556" fill="#a1a1aa" font-family="monospace" font-size="13">EDIÇÃO DE DEMONSTRAÇÃO • ${year}</text>
  </svg>`;
  return svgToDataUrl(svg);
}

function buildComicPageSvg({ title, issue, pageNum, totalPages, accent, bg1, caption, dialogue1, dialogue2, sceneNote }) {
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1160">
    <rect width="800" height="1160" fill="#f8f6f0"/>
    <g>
      <rect x="36" y="36" width="728" height="360" fill="${bg1}" stroke="#111111" stroke-width="6"/>
      <polygon points="36,396 36,260 110,260 110,200 185,200 185,290 260,290 260,160 350,160 350,250 460,250 460,185 560,185 560,275 645,275 645,215 764,215 764,396" fill="#09090b" opacity="0.72"/>
      <circle cx="630" cy="128" r="48" fill="${accent}" opacity="0.88"/>
      <rect x="56" y="56" width="440" height="64" fill="#fef08a" stroke="#111111" stroke-width="3.5"/>
      <text x="72" y="84" fill="#111111" font-family="Arial, sans-serif" font-size="16" font-weight="800">${caption}</text>
      <text x="72" y="106" fill="#3f3f46" font-family="Arial, sans-serif" font-size="14" font-weight="600">${sceneNote}</text>
    </g>
    <g>
      <rect x="36" y="420" width="352" height="350" fill="#18181b" stroke="#111111" stroke-width="6"/>
      <line x1="36" y1="770" x2="388" y2="420" stroke="${accent}" stroke-width="12" opacity="0.22"/>
      <circle cx="212" cy="625" r="78" fill="${accent}" opacity="0.2"/>
      <rect x="58" y="446" width="290" height="82" rx="28" fill="#ffffff" stroke="#111111" stroke-width="3.5"/>
      <polygon points="150,528 175,528 145,560" fill="#ffffff" stroke="#111111" stroke-width="3.5"/>
      <text x="203" y="482" text-anchor="middle" fill="#111111" font-family="Arial, sans-serif" font-size="15" font-weight="700">${dialogue1}</text>
      <text x="203" y="506" text-anchor="middle" fill="#52525b" font-family="Arial, sans-serif" font-size="13">${title} #${issue}</text>
    </g>
    <g>
      <rect x="412" y="420" width="352" height="350" fill="#27272a" stroke="#111111" stroke-width="6"/>
      <polygon points="412,770 590,520 764,770" fill="${accent}" opacity="0.28"/>
      <rect x="438" y="448" width="296" height="82" rx="28" fill="#ffffff" stroke="#111111" stroke-width="3.5"/>
      <polygon points="620,530 648,530 658,562" fill="#ffffff" stroke="#111111" stroke-width="3.5"/>
      <text x="586" y="484" text-anchor="middle" fill="#111111" font-family="Arial, sans-serif" font-size="15" font-weight="700">${dialogue2}</text>
      <text x="586" y="508" text-anchor="middle" fill="#52525b" font-family="Arial, sans-serif" font-size="13">Cena ${pageNum} de ${totalPages}</text>
    </g>
    <g>
      <rect x="36" y="794" width="728" height="312" fill="${bg1}" stroke="#111111" stroke-width="6"/>
      <polygon points="36,1106 320,794 490,794 240,1106" fill="${accent}" opacity="0.32"/>
      <polygon points="440,1106 620,794 764,794 580,1106" fill="#ffffff" opacity="0.1"/>
      <text x="400" y="968" text-anchor="middle" fill="#ffffff" font-family="Arial Black, Impact, sans-serif" font-size="54" font-weight="900" letter-spacing="4" opacity="0.92">PÁGINA ${pageNum}</text>
      <rect x="540" y="1038" width="200" height="44" fill="#fef08a" stroke="#111111" stroke-width="3"/>
      <text x="640" y="1066" text-anchor="middle" fill="#111111" font-family="Arial, sans-serif" font-size="15" font-weight="800">${pageNum < totalPages ? 'CONTINUA →' : 'FIM DA EDIÇÃO'}</text>
    </g>
    <text x="400" y="1140" text-anchor="middle" fill="#52525b" font-family="monospace" font-size="14" font-weight="700">${title.toUpperCase()} — PÁGINA ${pageNum} / ${totalPages}</text>
  </svg>`;
  return svgToDataUrl(svg);
}

function createSampleComics() {
  const specs = [
    {
      id: 'sample-watchmen-1',
      title: 'Watchmen #01',
      series: 'Watchmen',
      issueNumber: 1,
      volume: 1,
      year: 1986,
      month: 9,
      day: 1,
      publisher: 'DC Comics',
      imprint: 'Clássicos DC',
      creators: 'Alan Moore, Dave Gibbons',
      summary: 'Na madrugada chuvosa de Nova York, o diário de Rorschach inicia a investigação da morte do Comediante.',
      accent: '#facc15',
      bg1: '#1e293b',
      bg2: '#09090b',
      motif: 'clock',
      subtitle: 'À Meia-Noite, Todos os Agentes',
      currentPage: 2,
      readingSeconds: 420,
      lastReadAt: Date.now() - 1000 * 60 * 35
    },
    {
      id: 'sample-batman-yearone-1',
      title: 'Batman: Ano Um #01',
      series: 'Batman: Ano Um',
      issueNumber: 1,
      volume: 1,
      year: 1987,
      month: 2,
      day: 1,
      publisher: 'DC Comics',
      imprint: 'DC Clássico',
      creators: 'Frank Miller, David Mazzucchelli',
      summary: 'Bruce Wayne retorna a Gotham após doze anos enquanto o tenente James Gordon chega a uma cidade corrompida.',
      accent: '#f59e0b',
      bg1: '#27272a',
      bg2: '#09090b',
      motif: 'bat',
      subtitle: 'Quem Ele É e Como Veio a Ser',
      currentPage: 4,
      readingSeconds: 780,
      lastReadAt: Date.now() - 1000 * 60 * 120
    },
    {
      id: 'sample-sandman-1',
      title: 'Sandman #01',
      series: 'Sandman',
      issueNumber: 1,
      volume: 1,
      year: 1989,
      month: 1,
      day: 1,
      publisher: 'Vertigo',
      imprint: 'DC Vertigo',
      creators: 'Neil Gaiman, Sam Kieth',
      summary: 'Um ritual oculto tenta aprisionar a Morte, mas captura Morpheus, o Senhor dos Sonhos.',
      accent: '#38bdf8',
      bg1: '#0f172a',
      bg2: '#020617',
      motif: 'moon',
      subtitle: 'O Sono dos Justos',
      currentPage: 0,
      readingSeconds: 0,
      lastReadAt: null
    },
    {
      id: 'sample-hellboy-1',
      title: 'Hellboy: Semente da Destruição #01',
      series: 'Hellboy',
      issueNumber: 1,
      volume: 1,
      year: 1994,
      month: 3,
      day: 1,
      publisher: 'Dark Horse',
      imprint: 'Mignolaverse',
      creators: 'Mike Mignola, John Byrne',
      summary: 'Invocado em 1944 e criado pelo Professor Bruttenholm, Hellboy enfrenta seu primeiro grande mistério.',
      accent: '#ef4444',
      bg1: '#450a0a',
      bg2: '#09090b',
      motif: 'horn',
      subtitle: 'Semente da Destruição',
      currentPage: 5,
      readingSeconds: 610,
      lastReadAt: Date.now() - 1000 * 60 * 60 * 22
    },
    {
      id: 'sample-spiderman-1',
      title: 'Ultimate Homem-Aranha #01',
      series: 'Ultimate Homem-Aranha',
      issueNumber: 1,
      volume: 1,
      year: 2000,
      month: 10,
      day: 1,
      publisher: 'Marvel Comics',
      imprint: 'Universo Ultimate',
      creators: 'Brian Michael Bendis, Mark Bagley',
      summary: 'Peter Parker visita a Oscorp e tem sua vida transformada para sempre no início do novo milênio.',
      accent: '#ef4444',
      bg1: '#1d4ed8',
      bg2: '#7f1d1d',
      motif: 'web',
      subtitle: 'Poder e Responsabilidade',
      currentPage: 1,
      readingSeconds: 295,
      lastReadAt: Date.now() - 1000 * 60 * 14
    },
    {
      id: 'sample-invincible-1',
      title: 'Invencível #01',
      series: 'Invencível',
      issueNumber: 1,
      volume: 1,
      year: 2003,
      month: 1,
      day: 22,
      publisher: 'Image Comics',
      imprint: 'Skybound',
      creators: 'Robert Kirkman, Cory Walker',
      summary: 'Mark Grayson descobre que finalmente herdou os poderes de seu pai, o maior super-herói da Terra.',
      accent: '#facc15',
      bg1: '#0369a1',
      bg2: '#0f172a',
      motif: 'star',
      subtitle: 'Assunto de Família',
      currentPage: 0,
      readingSeconds: 0,
      lastReadAt: null
    }
  ];

  return specs.map((spec) => {
    const pubMeta = getPublisherMeta(spec.publisher);
    const totalPages = 6;
    const cover = buildComicCoverSvg({
      series: spec.series.toUpperCase(),
      subtitle: spec.subtitle,
      issue: String(spec.issueNumber).padStart(2, '0'),
      year: spec.year,
      publisherCode: pubMeta.code,
      accent: spec.accent,
      bg1: spec.bg1,
      bg2: spec.bg2,
      motif: spec.motif
    });

    const scenes = [
      ['ABERTURA — ' + spec.year, 'A história começa em um ponto decisivo.', 'Você ouviu isso nos telhados?', 'Algo grande está prestes a acontecer.'],
      ['CAPÍTULO 1', 'Enquanto a cidade dorme, pistas emergem.', 'Precisamos conferir os arquivos agora.', 'O tempo está contra nós.'],
      ['INVESTIGAÇÃO', 'Cada quadro revela uma nova peça.', 'Não é coincidência. Olhe a data.', 'Isso muda toda a cronologia!'],
      ['CONFRONTO', 'A tensão atinge o ponto máximo.', 'Eu sabia que você apareceria aqui.', 'Então já sabe como isso termina.'],
      ['REVIRAVOLTA', 'Uma verdade oculta vem à tona.', 'Espere... isso foi planejado há anos?', 'Exatamente. E é só o começo.'],
      ['EPÍLOGO', 'O destino dos personagens está selado.', 'Continue para a próxima edição.', 'Fim desta prévia interativa.']
    ];

    const samplePages = [cover];
    for (let i = 1; i < totalPages; i++) {
      const [cap, note, d1, d2] = scenes[i] || scenes[0];
      samplePages.push(
        buildComicPageSvg({
          title: spec.series,
          issue: String(spec.issueNumber).padStart(2, '0'),
          pageNum: i + 1,
          totalPages,
          accent: spec.accent,
          bg1: spec.bg1,
          caption: cap,
          sceneNote: note,
          dialogue1: d1,
          dialogue2: d2
        })
      );
    }

    return {
      id: spec.id,
      title: spec.title,
      series: spec.series,
      issueNumber: spec.issueNumber,
      volume: spec.volume,
      year: spec.year,
      month: spec.month,
      day: spec.day,
      publisher: spec.publisher,
      imprint: spec.imprint,
      creators: spec.creators,
      summary: spec.summary,
      format: 'SAMPLE',
      pageCount: totalPages,
      currentPage: spec.currentPage,
      completed: spec.currentPage >= totalPages - 1,
      readingSeconds: spec.readingSeconds,
      lastReadAt: spec.lastReadAt,
      addedAt: Date.now() - (2026 - spec.year) * 1000,
      coverDataUrl: cover,
      rtl: false,
      isSample: true,
      samplePages
    };
  });
}

// ---------- Application State ----------
const state = {
  activeTab: 'library',
  comics: [],
  searchQuery: '',
  statusFilter: 'all',
  sortBy: 'chronological',
  selectedPublisher: 'ALL',
  chronoPublisherFilter: 'ALL',
  chronoGrouping: 'era',
  hideSamples: false,
  dailyGoalMinutes: 30,
  dailyStats: {},
  storageInfoText: '',
  reader: {
    isOpen: false,
    comicId: null,
    pageIndex: 0,
    pageUrls: [],
    pdfUrl: null,
    pdfDoc: null,
    pdfRenderPromises: new Map(),
    pdfObserver: null,
    renderToken: 0,
    mode: 'single',
    dir: 'ltr',
    bg: 'black',
    zoom: 100,
    hudVisible: true,
    sessionSeconds: 0,
    isPaused: false,
    lastActivityAt: Date.now(),
    timerId: null
  }
};

// ---------- Helpers ----------
function getTodayKey(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDurationShort(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m} min`;
}

function formatClock(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg, duration = 3200) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('opacity-0', 'pointer-events-none', 'translate-y-2');
  clearTimeout(el._t);
  el._t = setTimeout(() => {
    el.classList.add('opacity-0', 'pointer-events-none', 'translate-y-2');
  }, duration);
}

function getVisibleComics() {
  let list = state.comics.filter((c) => !(state.hideSamples && c.isSample));
  const q = state.searchQuery.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (c) =>
        (c.title || '').toLowerCase().includes(q) ||
        (c.series || '').toLowerCase().includes(q) ||
        (c.publisher || '').toLowerCase().includes(q) ||
        (c.imprint || '').toLowerCase().includes(q) ||
        (c.creators || '').toLowerCase().includes(q) ||
        String(c.year || '').includes(q)
    );
  }
  return list;
}

function getProgressPct(comic) {
  if (comic.completed) return 100;
  if (!comic.pageCount || comic.pageCount <= 1) return comic.currentPage > 0 ? 100 : 0;
  return Math.min(100, Math.round(((comic.currentPage + (comic.currentPage > 0 ? 1 : 0)) / comic.pageCount) * 100));
}

function formatMonthYear(comic) {
  if (!comic.year) return 'Ano não definido';
  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  if (comic.month && comic.month >= 1 && comic.month <= 12) {
    return `${months[comic.month - 1]} ${comic.year}`;
  }
  return String(comic.year);
}

async function refreshStorageEstimate() {
  if (navigator.storage && navigator.storage.estimate) {
    try {
      const { usage, quota } = await navigator.storage.estimate();
      state.storageInfoText = `${formatBytes(usage)} usados de ${formatBytes(quota)} disponíveis neste aparelho`;
    } catch {
      state.storageInfoText = 'Armazenamento local ativo (IndexedDB)';
    }
  }
}

// ---------- Persist Preferences & Stats ----------
async function saveMeta() {
  await dbPut('meta', {
    key: 'settings',
    hideSamples: state.hideSamples,
    dailyGoalMinutes: state.dailyGoalMinutes,
    readerPrefs: {
      mode: state.reader.mode,
      dir: state.reader.dir,
      bg: state.reader.bg,
      zoom: state.reader.zoom
    }
  });
  await dbPut('meta', {
    key: 'dailyStats',
    data: state.dailyStats
  });
}

function seedSampleDailyStatsIfEmpty() {
  if (Object.keys(state.dailyStats).length > 0) return;
  const d0 = getTodayKey(0);
  const d1 = getTodayKey(-1);
  const d2 = getTodayKey(-2);
  const d3 = getTodayKey(-3);
  state.dailyStats[d3] = { seconds: 610, pages: 12, byPublisher: { 'Dark Horse': 610 } };
  state.dailyStats[d2] = { seconds: 780, pages: 18, byPublisher: { 'DC Comics': 780 } };
  state.dailyStats[d1] = { seconds: 420, pages: 9, byPublisher: { 'DC Comics': 420 } };
  state.dailyStats[d0] = { seconds: 295, pages: 6, byPublisher: { 'Marvel Comics': 295 } };
}

async function initStore() {
  const savedComics = await dbGetAll('comics');
  const savedSettings = await dbGet('meta', 'settings');
  const savedStats = await dbGet('meta', 'dailyStats');

  if (savedSettings) {
    state.hideSamples = !!savedSettings.hideSamples;
    state.dailyGoalMinutes = savedSettings.dailyGoalMinutes || 30;
    if (savedSettings.readerPrefs) {
      state.reader.mode = savedSettings.readerPrefs.mode || 'single';
      state.reader.dir = savedSettings.readerPrefs.dir || 'ltr';
      state.reader.bg = savedSettings.readerPrefs.bg || 'black';
      state.reader.zoom = savedSettings.readerPrefs.zoom || 100;
    }
  }

  if (savedStats && savedStats.data) {
    state.dailyStats = savedStats.data;
  }

  if (savedComics.length === 0) {
    const samples = createSampleComics();
    for (const s of samples) {
      await dbPut('comics', s);
    }
    state.comics = samples;
    seedSampleDailyStatsIfEmpty();
    await saveMeta();
  } else {
    state.comics = savedComics;
  }

  await refreshStorageEstimate();
}

// ---------- Export / Import Stats & Metadata Backup ----------
function exportBackupJson() {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    dailyGoalMinutes: state.dailyGoalMinutes,
    dailyStats: state.dailyStats,
    comicsMetadata: state.comics.map(({ samplePages, coverDataUrl, ...rest }) => rest)
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `panels-hq-backup-${getTodayKey(0)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup de tempo de leitura e metadados exportado!');
}

async function importBackupJson(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (data.dailyGoalMinutes) state.dailyGoalMinutes = data.dailyGoalMinutes;
    if (data.dailyStats && typeof data.dailyStats === 'object') {
      for (const [k, v] of Object.entries(data.dailyStats)) {
        state.dailyStats[k] = v;
      }
    }
    if (Array.isArray(data.comicsMetadata)) {
      for (const meta of data.comicsMetadata) {
        const existing = state.comics.find((c) => c.id === meta.id || (meta.fileName && c.fileName === meta.fileName));
        if (existing) {
          Object.assign(existing, {
            title: meta.title ?? existing.title,
            series: meta.series ?? existing.series,
            issueNumber: meta.issueNumber ?? existing.issueNumber,
            volume: meta.volume ?? existing.volume,
            year: meta.year ?? existing.year,
            month: meta.month ?? existing.month,
            publisher: meta.publisher ?? existing.publisher,
            imprint: meta.imprint ?? existing.imprint,
            currentPage: Math.max(existing.currentPage || 0, meta.currentPage || 0),
            readingSeconds: Math.max(existing.readingSeconds || 0, meta.readingSeconds || 0),
            completed: existing.completed || !!meta.completed
          });
          await dbPut('comics', existing);
        }
      }
    }
    await saveMeta();
    renderAll();
    showToast('Backup restaurado com sucesso!');
  } catch {
    showToast('Arquivo de backup inválido.', 4000);
  }
}

// ---------- Recursive Folder Scanners (Drag & Drop + File System Access API) ----------
function readAllDirectoryEntries(dirReader) {
  return new Promise((resolve, reject) => {
    const all = [];
    const readBatch = () => {
      dirReader.readEntries((entries) => {
        if (!entries.length) {
          resolve(all);
        } else {
          all.push(...entries);
          readBatch();
        }
      }, reject);
    };
    readBatch();
  });
}

async function traverseWebkitEntry(entry, prefix = '', out = [], onProgress = () => {}) {
  if (!entry) return;
  if (entry.isFile) {
    await new Promise((resolve) => {
      entry.file(
        (file) => {
          const relativePath = prefix ? `${prefix}/${file.name}` : file.name;
          out.push({ file, relativePath });
          if (out.length % 15 === 0) onProgress(out.length, prefix || file.name);
          resolve();
        },
        () => resolve()
      );
    });
  } else if (entry.isDirectory) {
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    try {
      const children = await readAllDirectoryEntries(entry.createReader());
      for (const child of children) {
        await traverseWebkitEntry(child, nextPrefix, out, onProgress);
      }
    } catch (e) {
      console.warn('Falha ao ler pasta:', nextPrefix, e);
    }
  }
}

async function collectFilesFromDataTransfer(dataTransfer, onProgress = () => {}) {
  const items = Array.from(dataTransfer?.items || []);
  const hasEntries = items.some((it) => typeof it.webkitGetAsEntry === 'function');
  if (hasEntries) {
    const out = [];
    const entries = items.map((it) => it.webkitGetAsEntry()).filter(Boolean);
    for (const entry of entries) {
      await traverseWebkitEntry(entry, '', out, onProgress);
    }
    if (out.length > 0) return out;
  }
  return Array.from(dataTransfer?.files || []).map((file) => ({
    file,
    relativePath: file.webkitRelativePath || file.name
  }));
}

async function walkDirectoryHandle(dirHandle, prefix = '', out = [], onProgress = () => {}) {
  for await (const [name, handle] of dirHandle.entries()) {
    if (name.startsWith('.') || name === '__MACOSX') continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') {
      await walkDirectoryHandle(handle, rel, out, onProgress);
    } else if (handle.kind === 'file') {
      try {
        const file = await handle.getFile();
        out.push({ file, relativePath: rel });
        if (out.length % 15 === 0) onProgress(out.length, rel);
      } catch (e) {
        console.warn('Falha ao abrir arquivo:', rel, e);
      }
    }
  }
}

// ---------- Comic Importer (CBR / CBZ / ZIP / RAR / PDF / Recursive Folders / Images) ----------
function setImportProgress(visible, text = '', pct = 0) {
  const banner = document.getElementById('importBanner');
  if (!visible) {
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');
  document.getElementById('importBannerText').textContent = text;
  document.getElementById('importBannerPct').textContent = `${Math.round(pct)}%`;
}

async function importComicFiles(fileOrEntries) {
  const rawList = Array.from(fileOrEntries || []);
  if (!rawList.length) return;

  const normalized = rawList.map((item) =>
    item && item.file instanceof File
      ? { file: item.file, relativePath: item.relativePath || item.file.webkitRelativePath || item.file.name }
      : { file: item, relativePath: item.webkitRelativePath || item.name }
  );

  closeImportModal();
  setImportProgress(true, `Analisando ${normalized.length} arquivos encontrados...`, 5);

  const imageEntries = [];
  const archiveAndPdfEntries = [];

  for (const item of normalized) {
    const name = item.file.name || '';
    if (!name || name.startsWith('._') || item.relativePath.includes('__MACOSX/')) continue;
    const lower = name.toLowerCase();
    if (lower.endsWith('.cbz') || lower.endsWith('.cbr') || lower.endsWith('.zip') || lower.endsWith('.rar') || lower.endsWith('.pdf')) {
      archiveAndPdfEntries.push(item);
    } else if (/\.(jpg|jpeg|png|webp|gif|avif)$/i.test(lower)) {
      imageEntries.push(item);
    } else if (!/\.(txt|docx?|xlsx?|pptx?|mp4|mkv|avi|mov|mp3|wav|epub|mobi|html?|url|lnk|json|xml|nfo|db|ini)$/i.test(lower)) {
      // Allow extensionless files from Google Drive (e.g. "02.Capitão América-Sam Wilson") to be checked by magic bytes!
      archiveAndPdfEntries.push(item);
    }
  }

  let importedCount = 0;
  let errorCount = 0;

  // Sort archives naturally so chronological/issue order feels clean during import
  archiveAndPdfEntries.sort((a, b) => a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true, sensitivity: 'base' }));

  const totalUnits = archiveAndPdfEntries.length + (imageEntries.length > 0 ? 1 : 0);

  for (let idx = 0; idx < archiveAndPdfEntries.length; idx++) {
    const { file, relativePath } = archiveAndPdfEntries[idx];
    setImportProgress(
      true,
      `Importando ${file.name} (${idx + 1}/${archiveAndPdfEntries.length})...`,
      ((idx + 0.3) / Math.max(1, totalUnits)) * 100
    );

    try {
      const buf = await file.arrayBuffer();
      const format = detectArchiveFormat(buf, file.name);
      if (format === 'html') {
        throw new Error('O Google Drive retornou uma página HTML em vez do arquivo da HQ (verifique se está compartilhado).');
      }
      if (format === 'unknown') {
        continue;
      }
      if (format === 'pdf') {
        await importSinglePdf(file, buf, relativePath);
        importedCount++;
      } else if (format === 'rar') {
        importedCount += await importSingleArchive(file, buf, relativePath, 'CBR', extractRarEntries);
      } else {
        importedCount += await importSingleArchive(file, buf, relativePath, 'CBZ', extractZipEntries);
      }
    } catch (err) {
      errorCount++;
      console.error('Erro ao importar', relativePath, err);
      showToast(`Erro ao importar ${file.name}: ${err.message}`, 4500);
    }
  }

  if (imageEntries.length > 0) {
    // Group images by full parent folder path so nested series never collide
    const groups = new Map();
    for (const item of imageEntries) {
      const rel = (item.relativePath || '').replace(/\\/g, '/');
      const parts = rel.split('/').filter(Boolean);
      const folderKey = parts.length > 1 ? parts.slice(0, -1).join('/') : 'HQ Importada (Imagens)';
      if (!groups.has(folderKey)) groups.set(folderKey, []);
      groups.get(folderKey).push(item);
    }
    let gIdx = 0;
    for (const [folderPath, imgs] of groups.entries()) {
      gIdx++;
      const displayFolder = folderPath.split('/').pop() || folderPath;
      setImportProgress(
        true,
        `Montando HQ "${displayFolder}" (${imgs.length} páginas)...`,
        ((archiveAndPdfEntries.length + gIdx / groups.size) / Math.max(1, archiveAndPdfEntries.length + 1)) * 100
      );
      imgs.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true, sensitivity: 'base' }));
      await importImagesAsComic(folderPath, imgs.map((x) => x.file));
      importedCount++;
    }
  }

  setImportProgress(false);
  await refreshStorageEstimate();

  if (importedCount > 0) {
    const suffix = errorCount > 0 ? ` (${errorCount} com erro)` : '';
    showToast(`${importedCount} ${importedCount === 1 ? 'quadrinho importado' : 'quadrinhos importados'} e ordenado${importedCount === 1 ? '' : 's'} cronologicamente!${suffix}`, 4000);
  } else if (errorCount === 0) {
    showToast('Nenhuma HQ (.CBR, .CBZ, .ZIP, .PDF ou imagens) foi encontrada nas pastas selecionadas.', 5000);
  }

  renderAll();
}

async function importSingleArchive(file, buf, relativePath, formatLabel, extractorFn, depth = 0) {
  const { entries, readEntryBytes } = await extractorFn(buf);

  const imageEntries = entries.filter((e) => /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(e.name));
  imageEntries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  if (imageEntries.length === 0) {
    // Handle comic pack archives (.rar/.zip containing nested .cbr/.cbz/.pdf comics)
    const nestedComics = entries.filter((e) => /\.(cbz|cbr|zip|rar|pdf)$/i.test(e.name));
    if (nestedComics.length > 0 && depth < 2) {
      nestedComics.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      let nestedAdded = 0;
      const baseDir = (relativePath || file.name).replace(/\.(rar|zip|cbr|cbz)$/i, '');
      for (const ne of nestedComics) {
        const innerBytes = await readEntryBytes(ne);
        const innerBuf = innerBytes.buffer.slice(innerBytes.byteOffset, innerBytes.byteOffset + innerBytes.byteLength);
        const innerName = ne.name.split('/').pop() || ne.name;
        const innerRel = `${baseDir}/${ne.name}`;
        const innerFmt = detectArchiveFormat(innerBuf, innerName);
        const innerFile = new File([innerBuf], innerName);
        if (innerFmt === 'pdf') {
          await importSinglePdf(innerFile, innerBuf, innerRel);
          nestedAdded++;
        } else if (innerFmt === 'rar') {
          nestedAdded += await importSingleArchive(innerFile, innerBuf, innerRel, 'CBR', extractRarEntries, depth + 1);
        } else if (innerFmt === 'zip') {
          nestedAdded += await importSingleArchive(innerFile, innerBuf, innerRel, 'CBZ', extractZipEntries, depth + 1);
        }
      }
      if (nestedAdded > 0) return nestedAdded;
    }
    throw new Error('Nenhuma imagem de página encontrada dentro do arquivo.');
  }

  const meta = parseComicFilename(file.name, relativePath);

  const xmlEntry = entries.find((e) => e.name.toLowerCase().endsWith('comicinfo.xml'));
  if (xmlEntry) {
    try {
      const xmlBytes = await readEntryBytes(xmlEntry);
      const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
      const xmlMeta = parseComicInfoXml(xmlText);
      if (xmlMeta) {
        if (xmlMeta.series) meta.series = xmlMeta.series;
        if (xmlMeta.issueNumber !== null) meta.issueNumber = xmlMeta.issueNumber;
        if (xmlMeta.volume !== null) meta.volume = xmlMeta.volume;
        if (xmlMeta.year !== null) meta.year = xmlMeta.year;
        if (xmlMeta.month !== null) meta.month = xmlMeta.month;
        if (xmlMeta.day !== null) meta.day = xmlMeta.day;
        if (xmlMeta.publisher) meta.publisher = xmlMeta.publisher;
        if (xmlMeta.imprint) meta.imprint = xmlMeta.imprint;
        if (xmlMeta.creators) meta.creators = xmlMeta.creators;
        if (xmlMeta.summary) meta.summary = xmlMeta.summary;
        if (xmlMeta.rtl) meta.rtl = true;
        if (xmlMeta.title) {
          meta.title =
            xmlMeta.series && !xmlMeta.title.toLowerCase().includes(xmlMeta.series.toLowerCase())
              ? `${xmlMeta.series} #${String(meta.issueNumber).padStart(2, '0')} — ${xmlMeta.title}`
              : xmlMeta.title;
        } else if (meta.series) {
          meta.title = `${meta.series} #${String(meta.issueNumber).padStart(2, '0')}`;
        }
      }
    } catch (e) {
      console.warn('Falha ao ler ComicInfo.xml:', e);
    }
  }

  const id = 'comic-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  let coverDataUrl = '';

  for (let i = 0; i < imageEntries.length; i++) {
    const pageBytes = await readEntryBytes(imageEntries[i]);
    const blob = new Blob([pageBytes], { type: getMimeFromExt(imageEntries[i].name) });
    if (i === 0) coverDataUrl = await createThumbnailDataUrl(blob);
    await dbPut('pages', { key: `${id}_${i}`, blob });
  }

  const comic = {
    id,
    title: meta.title,
    series: meta.series,
    issueNumber: meta.issueNumber,
    volume: meta.volume,
    year: meta.year,
    month: meta.month,
    day: meta.day,
    canonRank: meta.canonRank ?? 50,
    era: meta.era || '',
    publisher: meta.publisher,
    imprint: meta.imprint,
    creators: meta.creators,
    summary: meta.summary,
    format: formatLabel,
    fileName: file.name,
    relativePath,
    fileSize: file.size,
    pageCount: imageEntries.length,
    currentPage: 0,
    completed: false,
    readingSeconds: 0,
    lastReadAt: null,
    addedAt: Date.now(),
    coverDataUrl,
    rtl: meta.rtl,
    isSample: false,
    isCloudOnly: false
  };

  await dbPut('comics', comic);
  state.comics.push(comic);
  return 1;
}

async function hydrateCloudComic(comic, { force = false } = {}) {
  if (!comic || (!comic.isCloudOnly && !force) || !comic.driveId) return comic;

  setImportProgress(true, `Baixando "${comic.title}" do Google Drive para abrir...`, 20);
  try {
    const entry = await downloadPublicDriveFile({
      id: comic.driveId,
      resourceKey: comic.driveResourceKey || '',
      name: comic.fileName || `${comic.title}.cbz`,
      relativePath: comic.relativePath || comic.fileName || comic.title
    });

    setImportProgress(true, `Preparando páginas de "${comic.title}"...`, 65);
    const buf = await entry.file.arrayBuffer();
    const format = detectArchiveFormat(buf, entry.file.name);

    if (format === 'html') {
      throw new Error('O Google Drive retornou uma página HTML em vez do arquivo da HQ. Verifique se a pasta/arquivo está como "Qualquer pessoa com o link".');
    }
    if (format === 'unknown') {
      throw new Error(`Formato não suportado para "${entry.file.name}". Use arquivos .PDF, .CBR, .CBZ ou .ZIP.`);
    }

    if (format === 'pdf') {
      const blob = new Blob([buf], { type: 'application/pdf' });
      await dbPut('pages', { key: `${comic.id}_pdf`, blob });
      comic.format = 'PDF';
      try {
        const pdfInfo = await extractPdfCoverAndPageCount(buf);
        comic.pageCount = pdfInfo.pageCount;
        if (pdfInfo.coverDataUrl) comic.coverDataUrl = pdfInfo.coverDataUrl;
      } catch (pdfErr) {
        console.warn('Falha ao gerar capa do PDF na hidratação:', pdfErr);
        comic.pageCount = Math.max(1, comic.pageCount || 1);
      }
    } else {
      const extractorFn = format === 'rar' ? extractRarEntries : extractZipEntries;
      const { entries, readEntryBytes } = await extractorFn(buf);
      const imageEntries = entries.filter((e) => /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(e.name));
      imageEntries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      if (imageEntries.length === 0) {
        throw new Error('Nenhuma página de imagem encontrada dentro desta HQ (pode ser um pacote .RAR com várias HQs — use "Importar" para desempacotar).');
      }

      // Enrich from ComicInfo.xml if present inside archive
      const xmlEntry = entries.find((e) => e.name.toLowerCase().endsWith('comicinfo.xml'));
      if (xmlEntry) {
        try {
          const xmlBytes = await readEntryBytes(xmlEntry);
          const xmlMeta = parseComicInfoXml(new TextDecoder('utf-8').decode(xmlBytes));
          if (xmlMeta) {
            if (xmlMeta.series) comic.series = xmlMeta.series;
            if (xmlMeta.issueNumber !== null) comic.issueNumber = xmlMeta.issueNumber;
            if (xmlMeta.year !== null) comic.year = xmlMeta.year;
            if (xmlMeta.month !== null) comic.month = xmlMeta.month;
            if (xmlMeta.publisher) comic.publisher = xmlMeta.publisher;
            if (xmlMeta.imprint) comic.imprint = xmlMeta.imprint;
            if (xmlMeta.creators) comic.creators = xmlMeta.creators;
            if (xmlMeta.summary) comic.summary = xmlMeta.summary;
            if (xmlMeta.rtl) comic.rtl = true;
          }
        } catch {}
      }

      for (let i = 0; i < imageEntries.length; i++) {
        const pageBytes = await readEntryBytes(imageEntries[i]);
        const blob = new Blob([pageBytes], { type: getMimeFromExt(imageEntries[i].name) });
        if (i === 0) comic.coverDataUrl = await createThumbnailDataUrl(blob);
        await dbPut('pages', { key: `${comic.id}_${i}`, blob });
      }
      comic.format = format === 'rar' ? 'CBR' : 'CBZ';
      comic.pageCount = imageEntries.length;
    }

    comic.fileName = entry.file.name;
    comic.fileSize = entry.file.size;
    comic.isCloudOnly = false;
    await dbPut('comics', comic);
    await refreshStorageEstimate();
    setImportProgress(false);
    return comic;
  } catch (err) {
    setImportProgress(false);
    throw err;
  }
}

async function importImagesAsComic(folderPath, imageFiles) {
  const leafName = folderPath.split('/').pop() || folderPath;
  const meta = parseComicFilename(leafName, folderPath);
  const id = 'comic-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  let coverDataUrl = '';

  for (let i = 0; i < imageFiles.length; i++) {
    const f = imageFiles[i];
    const blob = new Blob([await f.arrayBuffer()], { type: f.type || getMimeFromExt(f.name) });
    if (i === 0) coverDataUrl = await createThumbnailDataUrl(blob);
    await dbPut('pages', { key: `${id}_${i}`, blob });
  }

  const comic = {
    id,
    title: meta.title,
    series: meta.series,
    issueNumber: meta.issueNumber,
    volume: meta.volume,
    year: meta.year,
    month: meta.month,
    day: meta.day,
    publisher: meta.publisher,
    imprint: meta.imprint,
    creators: meta.creators,
    summary: meta.summary,
    format: 'IMG',
    fileName: leafName,
    relativePath: folderPath,
    pageCount: imageFiles.length,
    currentPage: 0,
    completed: false,
    readingSeconds: 0,
    lastReadAt: null,
    addedAt: Date.now(),
    coverDataUrl,
    rtl: meta.rtl,
    isSample: false
  };

  await dbPut('comics', comic);
  state.comics.push(comic);
}

async function importSinglePdf(file, existingBuf = null, relativePath = '') {
  const meta = parseComicFilename(file.name, relativePath);
  const pubMeta = getPublisherMeta(meta.publisher);
  const id = 'comic-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const buf = existingBuf || (await file.arrayBuffer());
  const blob = new Blob([buf], { type: 'application/pdf' });
  await dbPut('pages', { key: `${id}_pdf`, blob });

  let pageCount = 1;
  let coverDataUrl = buildComicCoverSvg({
    series: meta.series.slice(0, 18).toUpperCase(),
    subtitle: 'Documento PDF',
    issue: String(meta.issueNumber).padStart(2, '0'),
    year: meta.year || 'PDF',
    publisherCode: pubMeta.code,
    accent: pubMeta.color,
    bg1: '#1f2937',
    bg2: '#09090b',
    motif: 'star'
  });

  try {
    const pdfInfo = await extractPdfCoverAndPageCount(buf);
    pageCount = pdfInfo.pageCount;
    if (pdfInfo.coverDataUrl) coverDataUrl = pdfInfo.coverDataUrl;
  } catch (err) {
    console.warn('Falha ao extrair capa/páginas do PDF na importação:', err);
  }

  const comic = {
    id,
    title: meta.title,
    series: meta.series,
    issueNumber: meta.issueNumber,
    volume: meta.volume,
    year: meta.year,
    month: meta.month,
    day: meta.day,
    publisher: meta.publisher,
    imprint: meta.imprint,
    creators: meta.creators,
    summary: meta.summary,
    format: 'PDF',
    fileName: file.name,
    relativePath,
    fileSize: file.size,
    pageCount,
    currentPage: 0,
    completed: false,
    readingSeconds: 0,
    lastReadAt: null,
    addedAt: Date.now(),
    coverDataUrl,
    rtl: false,
    isSample: false
  };

  await dbPut('comics', comic);
  state.comics.push(comic);
}

// ---------- Reading Time Telemetry ----------
function getTodayReadingSeconds() {
  const key = getTodayKey(0);
  return (state.dailyStats[key] && state.dailyStats[key].seconds) || 0;
}

function getTotalReadingSeconds() {
  let sum = 0;
  for (const day of Object.values(state.dailyStats)) sum += day.seconds || 0;
  const comicSum = state.comics.reduce((acc, c) => acc + (c.readingSeconds || 0), 0);
  return Math.max(sum, comicSum);
}

function getWeekReadingSeconds() {
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const k = getTodayKey(-i);
    if (state.dailyStats[k]) sum += state.dailyStats[k].seconds || 0;
  }
  return sum;
}

function getStreakDays() {
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const k = getTodayKey(-i);
    const sec = (state.dailyStats[k] && state.dailyStats[k].seconds) || 0;
    if (sec >= 30) streak++;
    else if (i === 0) continue;
    else break;
  }
  return streak;
}

function recordReadingTick(comic, secondsDelta, pagesDelta = 0) {
  const todayKey = getTodayKey(0);
  if (!state.dailyStats[todayKey]) {
    state.dailyStats[todayKey] = { seconds: 0, pages: 0, byPublisher: {} };
  }
  state.dailyStats[todayKey].seconds += secondsDelta;
  state.dailyStats[todayKey].pages += pagesDelta;
  const pub = comic.publisher || 'Independente';
  state.dailyStats[todayKey].byPublisher[pub] = (state.dailyStats[todayKey].byPublisher[pub] || 0) + secondsDelta;

  comic.readingSeconds = (comic.readingSeconds || 0) + secondsDelta;
  comic.lastReadAt = Date.now();
}

function updateReadingTimeChrome() {
  const todaySec = getTodayReadingSeconds();
  const totalSec = getTotalReadingSeconds();
  const goalSec = state.dailyGoalMinutes * 60;
  const pct = Math.min(100, Math.round((todaySec / Math.max(1, goalSec)) * 100));

  document.getElementById('sidebarTodayTime').textContent = formatDurationShort(todaySec);
  document.getElementById('sidebarTotalTime').textContent = `Total: ${formatDurationShort(totalSec)}`;
  document.getElementById('sidebarGoalPct').textContent = `${pct}%`;
  document.getElementById('sidebarGoalBar').style.width = `${pct}%`;
  document.getElementById('headerTodayTime').textContent = formatDurationShort(todaySec);
}

// ---------- Rendering: Navigation & Sidebar ----------
function renderNavigation() {
  const visible = state.comics.filter((c) => !(state.hideSamples && c.isSample));
  const publishersMap = new Map();
  for (const c of visible) {
    const pub = c.publisher || 'Independente';
    publishersMap.set(pub, (publishersMap.get(pub) || 0) + 1);
  }

  document.getElementById('navCountLibrary').textContent = visible.length;
  document.getElementById('navCountPublishers').textContent = publishersMap.size;

  const titles = {
    library: 'Biblioteca',
    chronology: 'Ordem Cronológica',
    publishers: 'Editoras & Edições',
    stats: 'Tempo de Leitura'
  };
  document.getElementById('pageTitle').textContent = titles[state.activeTab] || 'Biblioteca';

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    const active = btn.dataset.tab === state.activeTab;
    btn.className = `nav-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
      active
        ? 'bg-[var(--primary)]/12 text-[var(--primary)] font-semibold'
        : 'text-[var(--foreground)]/80 hover:bg-[var(--secondary)]'
    }`;
  });

  document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
    const active = btn.dataset.tab === state.activeTab;
    btn.className = `mobile-nav-btn flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
      active ? 'text-[var(--primary)] font-semibold' : 'text-[var(--muted-foreground)]'
    }`;
  });

  const pubListEl = document.getElementById('sidebarPublishersList');
  const sortedPubs = [...publishersMap.entries()].sort((a, b) => b[1] - a[1]);
  pubListEl.innerHTML = sortedPubs
    .map(([pubName, count]) => {
      const meta = getPublisherMeta(pubName);
      const isSelected = state.activeTab === 'publishers' && state.selectedPublisher === pubName;
      return `
        <button data-quick-pub="${escapeHtml(pubName)}" class="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
          isSelected ? 'bg-[var(--primary)]/12 text-[var(--primary)] font-semibold' : 'text-[var(--foreground)]/80 hover:bg-[var(--secondary)]'
        }">
          <span class="w-5 h-5 rounded-md text-white font-bold flex items-center justify-center shrink-0" style="background:${meta.color}; font-size:10px;">${escapeHtml(meta.code.slice(0, 2))}</span>
          <span class="truncate flex-1 text-left">${escapeHtml(pubName)}</span>
          <span class="text-[var(--muted-foreground)] tabular-nums">${count}</span>
        </button>
      `;
    })
    .join('');

  pubListEl.querySelectorAll('[data-quick-pub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = 'publishers';
      state.selectedPublisher = btn.dataset.quickPub;
      renderAll();
    });
  });

  updateReadingTimeChrome();
}

// ---------- Reusable Comic Card ----------
function renderComicCardHtml(comic, chronoIndex = null) {
  const pct = getProgressPct(comic);
  const pubMeta = getPublisherMeta(comic.publisher);
  const issueLabel = comic.issueNumber != null ? `#${String(comic.issueNumber).padStart(2, '0')}` : '';

  return `
    <article class="comic-card group flex flex-col min-w-0" data-comic-id="${escapeHtml(comic.id)}">
      <div class="comic-cover-wrap relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-[var(--secondary)] cursor-pointer" data-open-comic="${escapeHtml(comic.id)}">
        <img src="${comic.coverDataUrl}" alt="${escapeHtml(comic.title)}" loading="lazy" class="w-full h-full object-cover" />

        <div class="absolute inset-x-0 top-0 p-2 flex items-start justify-between gap-1 bg-gradient-to-b from-black/65 to-transparent">
          <span class="px-1.5 py-0.5 rounded-md text-white font-bold tracking-tight shadow-sm" style="background:${pubMeta.color}; font-size:11px;">
            ${escapeHtml(pubMeta.code)}
          </span>
          ${
            chronoIndex !== null
              ? `<span class="px-1.5 py-0.5 rounded-md bg-black/70 text-white font-mono font-bold backdrop-blur-xs" style="font-size:11px;">${chronoIndex}º</span>`
              : comic.completed
              ? `<span class="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow" title="Concluída"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg></span>`
              : ''
          }
        </div>

        <button data-edit-comic="${escapeHtml(comic.id)}" title="Editar metadados / editora / ano" class="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-lg bg-black/75 text-white hover:bg-black transition cursor-pointer" style="${chronoIndex !== null ? 'top: 32px;' : ''}">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536M9 11l6.5-6.5a2.121 2.121 0 013 3L12 14l-4 1 1-4z"/></svg>
        </button>

        <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pt-5 pb-2 px-2">
          <div class="flex items-center justify-between text-white mb-1" style="font-size:11px;">
            <span class="font-mono font-semibold">${comic.year || '—'}</span>
            <span class="font-mono font-semibold">${issueLabel}</span>
          </div>
          <div class="w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${pct}%; background:${pct >= 100 ? '#10b981' : 'var(--primary)'};"></div>
          </div>
        </div>
      </div>

      <div class="pt-2 px-0.5 min-w-0">
        <h3 class="text-sm font-semibold leading-snug truncate cursor-pointer hover:text-[var(--primary)] transition" data-open-comic="${escapeHtml(comic.id)}" title="${escapeHtml(comic.title)}">
          ${escapeHtml(comic.title)}
        </h3>
        <div class="flex items-center justify-between gap-1 text-xs text-[var(--muted-foreground)] mt-0.5">
          <span class="truncate">${escapeHtml(comic.publisher)}</span>
          ${
            comic.isCloudOnly
              ? `<span class="shrink-0 px-1.5 py-0.5 rounded bg-[var(--primary)]/12 text-[var(--primary)] font-semibold" style="font-size:10px;">Drive</span>`
              : comic.readingSeconds > 0
              ? `<span class="shrink-0 tabular-nums">${formatDurationShort(comic.readingSeconds)}</span>`
              : `<span class="shrink-0">${comic.pageCount} pág</span>`
          }
        </div>
      </div>
    </article>
  `;
}

// ---------- View 1: Library ----------
function renderLibraryView() {
  const visible = getVisibleComics();
  const hasSamples = state.comics.some((c) => c.isSample);
  const userCount = state.comics.filter((c) => !c.isSample).length;

  const continueList = [...visible]
    .filter((c) => (c.currentPage > 0 && !c.completed) || (c.lastReadAt && !c.completed))
    .sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0))
    .slice(0, 6);

  let filtered = [...visible];
  if (state.statusFilter === 'reading') filtered = filtered.filter((c) => c.currentPage > 0 && !c.completed);
  if (state.statusFilter === 'unread') filtered = filtered.filter((c) => c.currentPage === 0 && !c.completed);
  if (state.statusFilter === 'completed') filtered = filtered.filter((c) => c.completed);

  if (state.sortBy === 'chronological') {
    filtered.sort(compareChronological);
  } else if (state.sortBy === 'recent') {
    filtered.sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0));
  } else if (state.sortBy === 'title') {
    filtered.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'pt-BR', { numeric: true }));
  } else if (state.sortBy === 'publisher') {
    filtered.sort((a, b) => (a.publisher || '').localeCompare(b.publisher || '', 'pt-BR') || compareChronological(a, b));
  }

  const main = document.getElementById('mainContent');
  main.innerHTML = `
    ${
      hasSamples
        ? `
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs">
        <div class="flex items-center gap-2 text-[var(--muted-foreground)]">
          <span class="w-2 h-2 rounded-full bg-[var(--primary)] shrink-0"></span>
          <span>${
            userCount === 0
              ? 'HQs de demonstração prontas para testar o leitor. Arraste seus arquivos .CBZ, .ZIP, .PDF ou pastas para adicionar sua coleção!'
              : `Você tem ${userCount} ${userCount === 1 ? 'HQ importada' : 'HQs importadas'} salvas localmente.`
          }</span>
        </div>
        <button id="toggleSamplesBtn" class="font-semibold text-[var(--primary)] hover:underline cursor-pointer">
          ${state.hideSamples ? 'Mostrar demonstração' : 'Ocultar demonstração'}
        </button>
      </div>
    `
        : ''
    }

    ${
      continueList.length > 0 && !state.searchQuery
        ? `
      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-bold tracking-tight">Continuar Lendo</h2>
          <button data-goto-tab="stats" class="text-xs font-medium text-[var(--primary)] hover:underline cursor-pointer">Ver histórico e tempo →</button>
        </div>
        <div class="flex gap-4 overflow-x-auto no-scrollbar pb-1">
          ${continueList
            .map((c) => {
              const pct = getProgressPct(c);
              const pubMeta = getPublisherMeta(c.publisher);
              return `
                <div data-open-comic="${escapeHtml(c.id)}" class="flex items-center gap-3.5 p-3 rounded-2xl bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)]/50 transition cursor-pointer shrink-0 w-72 sm:w-80 shadow-xs">
                  <img src="${c.coverDataUrl}" alt="${escapeHtml(c.title)}" class="w-16 h-24 rounded-lg object-cover shrink-0 shadow-md" />
                  <div class="flex-1 min-w-0 space-y-1.5">
                    <div class="flex items-center gap-1.5">
                      <span class="px-1.5 py-0.5 rounded text-white font-bold" style="background:${pubMeta.color}; font-size:10px;">${escapeHtml(pubMeta.code)}</span>
                      <span class="text-xs text-[var(--muted-foreground)] truncate">${escapeHtml(c.publisher)} • ${c.year || '—'}</span>
                    </div>
                    <div class="font-bold text-sm leading-snug truncate">${escapeHtml(c.title)}</div>
                    <div class="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
                      <span>Pág ${c.currentPage + 1} de ${c.pageCount}</span>
                      <span class="tabular-nums font-medium text-[var(--foreground)]">${formatDurationShort(c.readingSeconds)}</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-[var(--secondary)] overflow-hidden">
                      <div class="h-full rounded-full bg-[var(--primary)]" style="width:${pct}%"></div>
                    </div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    <section class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          ${[
            ['all', 'Todas'],
            ['reading', 'Lendo'],
            ['unread', 'Não lidas'],
            ['completed', 'Concluídas']
          ]
            .map(
              ([val, label]) => `
            <button data-status-filter="${val}" class="px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
              state.statusFilter === val
                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                : 'bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }">${label}</button>
          `
            )
            .join('')}
        </div>

        <div class="flex items-center gap-2">
          <label for="sortSelect" class="text-xs text-[var(--muted-foreground)] hidden sm:inline">Ordenar:</label>
          <select id="sortSelect" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)] focus:outline-none focus:border-[var(--primary)] cursor-pointer">
            <option value="chronological" ${state.sortBy === 'chronological' ? 'selected' : ''}>Ordem Cronológica (Auto)</option>
            <option value="recent" ${state.sortBy === 'recent' ? 'selected' : ''}>Lidas Recentemente</option>
            <option value="publisher" ${state.sortBy === 'publisher' ? 'selected' : ''}>Por Editora + Cronologia</option>
            <option value="title" ${state.sortBy === 'title' ? 'selected' : ''}>Título (A–Z)</option>
          </select>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `
        <div class="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-10 text-center space-y-3">
          <div class="w-12 h-12 rounded-2xl bg-[var(--secondary)] text-[var(--muted-foreground)] flex items-center justify-center mx-auto">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"/></svg>
          </div>
          <div class="font-semibold text-base">Nenhum quadrinho encontrado</div>
          <p class="text-xs text-[var(--muted-foreground)] max-w-sm mx-auto">Importe arquivos .CBZ, .ZIP, .PDF ou pastas de imagens do seu dispositivo para começar a ler.</p>
          <button id="emptyImportBtn" class="px-4 py-2 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold cursor-pointer">Importar HQs Agora</button>
        </div>
      `
          : `
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-5">
          ${filtered.map((c, idx) => renderComicCardHtml(c, state.sortBy === 'chronological' ? idx + 1 : null)).join('')}
        </div>
      `
      }
    </section>
  `;

  document.getElementById('toggleSamplesBtn')?.addEventListener('click', async () => {
    state.hideSamples = !state.hideSamples;
    await saveMeta();
    renderAll();
  });
  document.getElementById('emptyImportBtn')?.addEventListener('click', openImportModal);

  main.querySelectorAll('[data-status-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.statusFilter = btn.dataset.statusFilter;
      renderLibraryView();
    });
  });

  document.getElementById('sortSelect')?.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderLibraryView();
  });

  bindComicCardEvents(main);
}

// ---------- View 2: Automatic Chronological Timeline & Reading Guide ----------
async function reanalyzeLibraryChronology() {
  let updated = 0;
  for (const comic of state.comics) {
    if (comic.isSample) continue;
    const parsed = parseComicFilename(comic.fileName || comic.title, comic.relativePath || '');
    delete comic.manualOrder;
    if (!comic.year && parsed.year) comic.year = parsed.year;
    if (parsed.era) comic.era = parsed.era;
    if (parsed.canonRank !== undefined) comic.canonRank = parsed.canonRank;
    if ((comic.publisher === 'Independente' || !comic.publisher) && parsed.publisher && parsed.publisher !== 'Independente') {
      comic.publisher = parsed.publisher;
    }
    await dbPut('comics', comic);
    updated++;
  }
  showToast(
    updated > 0
      ? `Ordem cronológica reanalisada em ${updated} ${updated === 1 ? 'HQ' : 'HQs'}!`
      : 'Ordem cronológica atualizada!'
  );
  renderAll();
}

async function moveComicInChronology(comicId, delta, currentOrderedList) {
  const idx = currentOrderedList.findIndex((c) => c.id === comicId);
  const targetIdx = idx + delta;
  if (idx < 0 || targetIdx < 0 || targetIdx >= currentOrderedList.length) return;

  const list = [...currentOrderedList];
  const [moved] = list.splice(idx, 1);
  list.splice(targetIdx, 0, moved);

  for (let i = 0; i < list.length; i++) {
    list[i].manualOrder = i + 1;
    await dbPut('comics', list[i]);
  }
  renderChronologyView();
}

function renderChronologyView() {
  const allVisible = getVisibleComics();
  const availablePublishers = [...new Set(allVisible.map((c) => c.publisher || 'Independente'))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR')
  );
  if (state.chronoPublisherFilter !== 'ALL' && !availablePublishers.includes(state.chronoPublisherFilter)) {
    state.chronoPublisherFilter = 'ALL';
  }

  const scoped =
    state.chronoPublisherFilter === 'ALL'
      ? allVisible
      : allVisible.filter((c) => (c.publisher || 'Independente') === state.chronoPublisherFilter);

  const sorted = [...scoped].sort(compareChronological);
  const nextUnread = sorted.find((c) => !c.completed) || sorted[0];
  const missingYearCount = sorted.filter((c) => !c.year).length;

  const groups = new Map();
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    let key = '';
    if (state.chronoGrouping === 'era') {
      key = c.era || (c.year ? `${Math.floor(c.year / 10) * 10}s • ${c.year}` : `Série: ${c.series || c.title} (sem ano)`);
    } else if (state.chronoGrouping === 'year') {
      key = c.year ? String(c.year) : 'Sem Ano Definido (agrupadas por série)';
    } else {
      key = c.series || c.title;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ comic: c, order: i + 1 });
  }

  const main = document.getElementById('mainContent');
  main.innerHTML = `
    <section class="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-4 sm:p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="space-y-1 min-w-0">
          <div class="text-xs font-semibold uppercase tracking-wider text-[var(--primary)]">Guia de Leitura Automático</div>
          <h2 class="text-lg font-bold">Ordem Cronológica para Seguir</h2>
          <p class="text-xs text-[var(--muted-foreground)]">
            Mesmo com pastas misturadas no Drive, o sistema identifica sagas clássicas, anos, volumes e edições para montar a ordem <strong>1º → 2º → 3º</strong>.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="btnReanalyzeChrono" class="px-3 py-2 rounded-xl bg-[var(--secondary)] hover:bg-[var(--accent)] text-xs font-semibold cursor-pointer transition" title="Reanalisar sagas, anos e editoras automaticamente">
            Reanalisar Ordem Auto
          </button>
          ${
            nextUnread
              ? `
            <button data-open-comic="${escapeHtml(nextUnread.id)}" class="px-4 py-2 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold flex items-center gap-2 hover:opacity-90 cursor-pointer shadow-sm">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"/></svg>
              Ler próximo: ${escapeHtml(nextUnread.title)}
            </button>
          `
              : ''
          }
        </div>
      </div>

      <!-- Publisher Filter + Grouping Switcher -->
      <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border)]">
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button data-cpub="ALL" class="px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
            state.chronoPublisherFilter === 'ALL'
              ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
              : 'bg-[var(--background)] border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
          }">Todos (${allVisible.length})</button>
          ${availablePublishers
            .map((pub) => {
              const meta = getPublisherMeta(pub);
              const active = state.chronoPublisherFilter === pub;
              return `
                <button data-cpub="${escapeHtml(pub)}" class="px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition whitespace-nowrap flex items-center gap-1.5 ${
                  active
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'bg-[var(--background)] border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }">
                  <span class="w-2 h-2 rounded-full shrink-0" style="background:${active ? '#ffffff' : meta.color};"></span>
                  ${escapeHtml(pub)}
                </button>
              `;
            })
            .join('')}
        </div>

        <div class="flex rounded-xl bg-[var(--background)] border border-[var(--border)] p-1 text-xs font-semibold">
          <button data-cgroup="era" class="px-3 py-1.5 rounded-lg cursor-pointer transition ${state.chronoGrouping === 'era' ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}">Por Saga / Era</button>
          <button data-cgroup="year" class="px-3 py-1.5 rounded-lg cursor-pointer transition ${state.chronoGrouping === 'year' ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}">Por Ano</button>
          <button data-cgroup="series" class="px-3 py-1.5 rounded-lg cursor-pointer transition ${state.chronoGrouping === 'series' ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}">Por Série</button>
        </div>
      </div>

      ${
        missingYearCount > 0
          ? `
        <div class="rounded-xl bg-[var(--secondary)]/60 px-3.5 py-2 text-xs text-[var(--muted-foreground)]">
          <strong>Dica:</strong> ${missingYearCount} ${missingYearCount === 1 ? 'HQ ainda está' : 'HQs ainda estão'} sem ano identificado no nome do arquivo. Você pode usar as setas <strong>↑ / ↓</strong> ou o ícone de lápis para definir o ano/posição exata.
        </div>
      `
          : ''
      }
    </section>

    ${
      sorted.length === 0
        ? `
      <div class="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-10 text-center text-sm text-[var(--muted-foreground)]">
        Importe ou catalogue uma pasta do Google Drive para gerar seu guia cronológico automaticamente.
      </div>
    `
        : `
      <div class="space-y-6">
        ${[...groups.entries()]
          .map(
            ([groupTitle, items]) => `
          <section class="relative pl-6 sm:pl-8 border-l-2 border-[var(--border)] space-y-3">
            <div class="absolute -left-[9px] top-0.5 w-4 h-4 rounded-full bg-[var(--primary)] border-4 border-[var(--background)]"></div>
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-base font-bold tracking-tight">${escapeHtml(groupTitle)}</h3>
              <span class="text-xs text-[var(--muted-foreground)]">${items.length} ${items.length === 1 ? 'edição' : 'edições'}</span>
            </div>

            <div class="space-y-2.5">
              ${items
                .map(({ comic, order }) => {
                  const pubMeta = getPublisherMeta(comic.publisher);
                  const pct = getProgressPct(comic);
                  const folderHint =
                    comic.relativePath && comic.relativePath.includes('/')
                      ? comic.relativePath.split('/').slice(0, -1).join(' / ')
                      : '';
                  return `
                    <div class="group flex items-center gap-3 p-3 rounded-2xl bg-[var(--card)] border border-[var(--border)] hover:border-[var(--primary)]/50 transition">
                      <div class="flex flex-col items-center gap-1 shrink-0">
                        <div class="w-8 h-8 rounded-xl bg-[var(--secondary)] text-[var(--foreground)] font-mono font-bold text-xs flex items-center justify-center">
                          ${order}º
                        </div>
                        <div class="flex items-center gap-0.5">
                          <button data-move-up="${escapeHtml(comic.id)}" title="Subir na ordem de leitura" class="p-0.5 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer" ${order === 1 ? 'disabled style="opacity:0.3"' : ''}>
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 15l7-7 7 7"/></svg>
                          </button>
                          <button data-move-down="${escapeHtml(comic.id)}" title="Descer na ordem de leitura" class="p-0.5 rounded hover:bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer" ${order === sorted.length ? 'disabled style="opacity:0.3"' : ''}>
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/></svg>
                          </button>
                        </div>
                      </div>

                      <img src="${comic.coverDataUrl}" alt="${escapeHtml(comic.title)}" data-open-comic="${escapeHtml(comic.id)}" class="w-12 rounded-lg object-cover shrink-0 shadow cursor-pointer" style="height: 72px;" />

                      <div class="flex-1 min-w-0">
                        <div class="flex flex-wrap items-center gap-1.5 mb-1">
                          <span class="px-2 py-0.5 rounded-md text-white font-bold" style="background:${pubMeta.color}; font-size:11px;">${escapeHtml(comic.publisher)}</span>
                          <span class="px-2 py-0.5 rounded-md bg-[var(--secondary)] text-[var(--foreground)] font-mono font-semibold" style="font-size:11px;">Edição #${String(comic.issueNumber ?? 1).padStart(2, '0')}</span>
                          <span class="text-xs text-[var(--muted-foreground)]">${formatMonthYear(comic)}</span>
                          ${
                            comic.isCloudOnly
                              ? `<span class="px-1.5 py-0.5 rounded bg-[var(--primary)]/12 text-[var(--primary)] font-semibold" style="font-size:10px;">Nuvem (Drive)</span>`
                              : ''
                          }
                        </div>
                        <div data-open-comic="${escapeHtml(comic.id)}" class="font-bold text-sm truncate cursor-pointer hover:text-[var(--primary)]">${escapeHtml(comic.title)}</div>
                        <div class="text-xs text-[var(--muted-foreground)] truncate mt-0.5">
                          ${folderHint ? `Pasta: ${escapeHtml(folderHint)}` : escapeHtml(comic.creators || comic.summary || `${comic.pageCount} páginas`)}
                        </div>
                      </div>

                      <div class="hidden sm:flex flex-col items-end gap-1.5 shrink-0 w-32">
                        <span class="text-xs font-semibold ${comic.completed ? 'text-[var(--success)]' : 'text-[var(--muted-foreground)]'}">
                          ${comic.isCloudOnly ? 'Baixar ao abrir' : comic.completed ? 'Concluída' : pct > 0 ? `${pct}% lido` : 'Não iniciada'}
                        </span>
                        <div class="w-full h-1.5 rounded-full bg-[var(--secondary)] overflow-hidden">
                          <div class="h-full rounded-full" style="width:${pct}%; background:${comic.completed ? 'var(--success)' : 'var(--primary)'};"></div>
                        </div>
                        <span class="text-xs text-[var(--muted-foreground)] tabular-nums">${comic.readingSeconds > 0 ? formatDurationShort(comic.readingSeconds) : comic.isCloudOnly ? 'Drive' : `${comic.pageCount} pág`}</span>
                      </div>

                      <div class="flex items-center gap-1 shrink-0">
                        <button data-edit-comic="${escapeHtml(comic.id)}" title="Ajustar ano, editora ou edição" class="p-2 rounded-xl hover:bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-pointer">
                          <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536M9 11l6.5-6.5a2.121 2.121 0 013 3L12 14l-4 1 1-4z"/></svg>
                        </button>
                        <button data-open-comic="${escapeHtml(comic.id)}" class="px-3 py-1.5 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold hover:opacity-90 cursor-pointer">
                          ${comic.isCloudOnly ? 'Abrir' : pct > 0 && !comic.completed ? 'Continuar' : 'Ler'}
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
          )
          .join('')}
      </div>
    `
    }
  `;

  document.getElementById('btnReanalyzeChrono')?.addEventListener('click', reanalyzeLibraryChronology);

  main.querySelectorAll('[data-cpub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.chronoPublisherFilter = btn.dataset.cpub;
      renderChronologyView();
    });
  });

  main.querySelectorAll('[data-cgroup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.chronoGrouping = btn.dataset.cgroup;
      renderChronologyView();
    });
  });

  main.querySelectorAll('[data-move-up]').forEach((btn) => {
    btn.addEventListener('click', () => moveComicInChronology(btn.dataset.moveUp, -1, sorted));
  });

  main.querySelectorAll('[data-move-down]').forEach((btn) => {
    btn.addEventListener('click', () => moveComicInChronology(btn.dataset.moveDown, 1, sorted));
  });

  bindComicCardEvents(main);
}

// ---------- View 3: Publishers & Editions Tab ----------
function renderPublishersView() {
  const visible = getVisibleComics();
  const byPublisher = new Map();

  for (const c of visible) {
    const pub = c.publisher || 'Independente';
    if (!byPublisher.has(pub)) byPublisher.set(pub, []);
    byPublisher.get(pub).push(c);
  }
  for (const list of byPublisher.values()) list.sort(compareChronological);

  const publishers = [...byPublisher.entries()].sort((a, b) => b[1].length - a[1].length);
  if (state.selectedPublisher !== 'ALL' && !byPublisher.has(state.selectedPublisher)) {
    state.selectedPublisher = 'ALL';
  }

  const activeGroups = state.selectedPublisher === 'ALL' ? publishers : publishers.filter(([name]) => name === state.selectedPublisher);

  const main = document.getElementById('mainContent');
  main.innerHTML = `
    <section class="space-y-3">
      <div>
        <h2 class="text-base font-bold">Editoras na sua Coleção</h2>
        <p class="text-xs text-[var(--muted-foreground)]">Identificação clara da editora, selo editorial, número de edição e ano de cada HQ.</p>
      </div>

      <div class="flex gap-3 overflow-x-auto no-scrollbar pb-1">
        <button data-select-pub="ALL" class="flex flex-col justify-between p-3.5 rounded-2xl border transition cursor-pointer shrink-0 w-44 text-left ${
          state.selectedPublisher === 'ALL'
            ? 'bg-[var(--primary)]/12 border-[var(--primary)]'
            : 'bg-[var(--card)] border-[var(--border)] hover:border-[var(--primary)]/40'
        }">
          <div class="flex items-center justify-between w-full mb-2">
            <span class="w-8 h-8 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] font-bold text-xs flex items-center justify-center">ALL</span>
            <span class="text-xs font-bold tabular-nums">${visible.length} HQs</span>
          </div>
          <div class="font-bold text-sm">Todas as Editoras</div>
          <div class="text-xs text-[var(--muted-foreground)]">${publishers.length} ${publishers.length === 1 ? 'editora' : 'editoras'}</div>
        </button>

        ${publishers
          .map(([pubName, list]) => {
            const meta = getPublisherMeta(pubName);
            const totalSec = list.reduce((acc, c) => acc + (c.readingSeconds || 0), 0);
            const doneCount = list.filter((c) => c.completed).length;
            const isSelected = state.selectedPublisher === pubName;
            return `
              <button data-select-pub="${escapeHtml(pubName)}" class="flex flex-col justify-between p-3.5 rounded-2xl border transition cursor-pointer shrink-0 w-48 text-left ${
                isSelected
                  ? 'bg-[var(--primary)]/12 border-[var(--primary)]'
                  : 'bg-[var(--card)] border-[var(--border)] hover:border-[var(--primary)]/40'
              }">
                <div class="flex items-center justify-between w-full mb-2">
                  <span class="w-8 h-8 rounded-xl text-white font-black text-xs flex items-center justify-center shadow-xs" style="background:${meta.color};">${escapeHtml(meta.code)}</span>
                  <span class="text-xs font-bold tabular-nums">${list.length} ${list.length === 1 ? 'ed.' : 'eds.'}</span>
                </div>
                <div class="font-bold text-sm truncate w-full">${escapeHtml(pubName)}</div>
                <div class="text-xs text-[var(--muted-foreground)] flex items-center justify-between w-full mt-0.5">
                  <span>${doneCount}/${list.length} lidas</span>
                  <span class="tabular-nums">${formatDurationShort(totalSec)}</span>
                </div>
              </button>
            `;
          })
          .join('')}
      </div>
    </section>

    <div class="space-y-6">
      ${
        activeGroups.length === 0
          ? `<div class="rounded-2xl bg-[var(--card)] border border-[var(--border)] p-10 text-center text-sm text-[var(--muted-foreground)]">Nenhuma editora encontrada para o filtro atual.</div>`
          : activeGroups
              .map(([pubName, list]) => {
                const meta = getPublisherMeta(pubName);
                const totalSec = list.reduce((acc, c) => acc + (c.readingSeconds || 0), 0);
                const minYear = Math.min(...list.map((c) => c.year).filter(Boolean));
                const maxYear = Math.max(...list.map((c) => c.year).filter(Boolean));
                const spanText = isFinite(minYear) ? (minYear === maxYear ? `${minYear}` : `${minYear} – ${maxYear}`) : 'Anos variados';

                return `
                  <section class="rounded-2xl bg-[var(--card)] border border-[var(--border)] overflow-hidden">
                    <div class="px-5 py-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                      <div class="flex items-center gap-3 min-w-0">
                        <div class="w-10 h-10 rounded-xl text-white font-black text-sm flex items-center justify-center shrink-0 shadow-sm" style="background:${meta.color};">
                          ${escapeHtml(meta.code)}
                        </div>
                        <div class="min-w-0">
                          <h3 class="text-base font-bold truncate">${escapeHtml(pubName)}</h3>
                          <div class="text-xs text-[var(--muted-foreground)]">${list.length} ${list.length === 1 ? 'edição catalogada' : 'edições catalogadas'} • Período: ${spanText}</div>
                        </div>
                      </div>
                      <div class="px-3 py-1.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs">
                        <span class="text-[var(--muted-foreground)]">Tempo lido: </span>
                        <strong class="tabular-nums">${formatDurationShort(totalSec)}</strong>
                      </div>
                    </div>

                    <div class="divide-y divide-[var(--border)]">
                      ${list
                        .map((comic) => {
                          const pct = getProgressPct(comic);
                          return `
                            <div class="p-4 flex flex-wrap sm:flex-nowrap items-center gap-4 hover:bg-[var(--background)]/50 transition">
                              <img src="${comic.coverDataUrl}" alt="${escapeHtml(comic.title)}" data-open-comic="${escapeHtml(comic.id)}" class="w-14 rounded-lg object-cover shrink-0 shadow cursor-pointer" style="height: 84px;" />
                              <div class="flex-1 min-w-0 space-y-1">
                                <div class="flex flex-wrap items-center gap-1.5">
                                  <span class="px-2 py-0.5 rounded-md text-white font-bold" style="background:${meta.color}; font-size:11px;">${escapeHtml(pubName)}</span>
                                  ${comic.imprint ? `<span class="px-2 py-0.5 rounded-md bg-[var(--secondary)] text-[var(--foreground)] font-medium" style="font-size:11px;">Selo: ${escapeHtml(comic.imprint)}</span>` : ''}
                                  <span class="px-2 py-0.5 rounded-md bg-[var(--primary)]/12 text-[var(--primary)] font-mono font-bold" style="font-size:11px;">Edição #${String(comic.issueNumber ?? 1).padStart(2, '0')} • Vol. ${comic.volume || 1}</span>
                                  <span class="text-xs text-[var(--muted-foreground)] font-mono">${formatMonthYear(comic)}</span>
                                </div>
                                <div data-open-comic="${escapeHtml(comic.id)}" class="text-sm font-bold truncate cursor-pointer hover:text-[var(--primary)]">${escapeHtml(comic.title)}</div>
                                <div class="text-xs text-[var(--muted-foreground)] truncate">
                                  Série: <strong class="text-[var(--foreground)]/80">${escapeHtml(comic.series || comic.title)}</strong>
                                  ${comic.creators ? ` • ${escapeHtml(comic.creators)}` : ''}
                                </div>
                              </div>

                              <div class="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                                <div class="text-left sm:text-right text-xs">
                                  <div class="font-semibold tabular-nums">${pct}% (${comic.currentPage + (comic.currentPage > 0 || comic.completed ? 1 : 0)}/${comic.pageCount} pág)</div>
                                  <div class="text-[var(--muted-foreground)] tabular-nums">${comic.readingSeconds > 0 ? `Lido por ${formatDurationShort(comic.readingSeconds)}` : 'Ainda não iniciada'}</div>
                                </div>
                                <div class="flex items-center gap-1.5">
                                  <button data-edit-comic="${escapeHtml(comic.id)}" title="Editar editora ou edição" class="p-2 rounded-xl border border-[var(--border)] hover:bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-pointer">
                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536M9 11l6.5-6.5a2.121 2.121 0 013 3L12 14l-4 1 1-4z"/></svg>
                                  </button>
                                  <button data-open-comic="${escapeHtml(comic.id)}" class="px-3.5 py-2 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold hover:opacity-90 cursor-pointer">
                                    Ler
                                  </button>
                                </div>
                              </div>
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  </section>
                `;
              })
              .join('')
      }
    </div>
  `;

  main.querySelectorAll('[data-select-pub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPublisher = btn.dataset.selectPub;
      renderPublishersView();
      renderNavigation();
    });
  });

  bindComicCardEvents(main);
}

// ---------- View 4: Reading Time & Telemetry Stats ----------
function renderStatsView() {
  const todaySec = getTodayReadingSeconds();
  const weekSec = getWeekReadingSeconds();
  const totalSec = getTotalReadingSeconds();
  const streak = getStreakDays();
  const goalSec = state.dailyGoalMinutes * 60;
  const goalPct = Math.min(100, Math.round((todaySec / Math.max(1, goalSec)) * 100));
  const completedCount = state.comics.filter((c) => c.completed && !(state.hideSamples && c.isSample)).length;

  const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const last7 = [];
  let maxDaySec = 60;
  let totalPages7 = 0;
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = getTodayKey(-i);
    const rec = state.dailyStats[key] || { seconds: 0, pages: 0 };
    maxDaySec = Math.max(maxDaySec, rec.seconds || 0);
    totalPages7 += rec.pages || 0;
    last7.push({
      key,
      label: i === 0 ? 'Hoje' : dayNames[d.getDay()],
      dateLabel: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`,
      seconds: rec.seconds || 0,
      pages: rec.pages || 0
    });
  }

  const avgPagesPerHour = weekSec >= 60 ? Math.round(totalPages7 / (weekSec / 3600)) : 0;

  const pubTimeMap = new Map();
  for (const c of state.comics) {
    if (state.hideSamples && c.isSample) continue;
    if ((c.readingSeconds || 0) > 0) {
      const p = c.publisher || 'Independente';
      pubTimeMap.set(p, (pubTimeMap.get(p) || 0) + c.readingSeconds);
    }
  }
  const pubBreakdown = [...pubTimeMap.entries()].sort((a, b) => b[1] - a[1]);
  const maxPubSec = pubBreakdown.length ? pubBreakdown[0][1] : 1;

  const readComics = [...getVisibleComics()]
    .filter((c) => (c.readingSeconds || 0) > 0 || c.currentPage > 0)
    .sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (goalPct / 100) * circumference;

  const main = document.getElementById('mainContent');
  main.innerHTML = `
    <section class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <div class="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)]">
        <div class="text-xs font-medium text-[var(--muted-foreground)] mb-1">Leitura Hoje</div>
        <div class="text-2xl font-bold tabular-nums">${formatDurationShort(todaySec)}</div>
        <div class="text-xs text-[var(--muted-foreground)] mt-1">Meta: ${state.dailyGoalMinutes} min/dia</div>
      </div>

      <div class="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)]">
        <div class="text-xs font-medium text-[var(--muted-foreground)] mb-1">Últimos 7 Dias</div>
        <div class="text-2xl font-bold tabular-nums">${formatDurationShort(weekSec)}</div>
        <div class="text-xs text-[var(--muted-foreground)] mt-1">${totalPages7} páginas viradas</div>
      </div>

      <div class="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)]">
        <div class="text-xs font-medium text-[var(--muted-foreground)] mb-1">Tempo Total</div>
        <div class="text-2xl font-bold tabular-nums">${formatDurationShort(totalSec)}</div>
        <div class="text-xs text-[var(--muted-foreground)] mt-1">${completedCount} ${completedCount === 1 ? 'edição concluída' : 'edições concluídas'}</div>
      </div>

      <div class="p-4 rounded-2xl bg-[var(--card)] border border-[var(--border)]">
        <div class="text-xs font-medium text-[var(--muted-foreground)] mb-1">Sequência &amp; Ritmo</div>
        <div class="text-2xl font-bold tabular-nums">${streak} ${streak === 1 ? 'dia' : 'dias'}</div>
        <div class="text-xs text-[var(--muted-foreground)] mt-1">${avgPagesPerHour > 0 ? `~${avgPagesPerHour} págs/hora` : 'Abra uma HQ para medir'}</div>
      </div>
    </section>

    <section class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex flex-col justify-between gap-4">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-bold">Meta Diária</h3>
          <span class="text-xs font-semibold text-[var(--primary)] tabular-nums">${goalPct}%</span>
        </div>

        <div class="flex items-center gap-5 my-1">
          <div class="relative w-24 h-24 shrink-0">
            <svg class="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
              <circle cx="48" cy="48" r="${radius}" fill="none" stroke="var(--secondary)" stroke-width="8"/>
              <circle cx="48" cy="48" r="${radius}" fill="none" stroke="var(--primary)" stroke-width="8" stroke-linecap="round"
                stroke-dasharray="${circumference}" stroke-dashoffset="${dashOffset}" />
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center">
              <span class="text-sm font-bold tabular-nums">${Math.floor(todaySec / 60)}m</span>
              <span class="text-xs text-[var(--muted-foreground)]">/${state.dailyGoalMinutes}m</span>
            </div>
          </div>
          <div class="space-y-1.5 text-xs">
            <div class="font-semibold text-sm">${goalPct >= 100 ? 'Meta batida hoje!' : `Faltam ${Math.max(1, Math.ceil((goalSec - todaySec) / 60))} min`}</div>
            <p class="text-[var(--muted-foreground)]">O cronômetro conta automaticamente enquanto você lê no modo leitor e pausa ao sair da aba.</p>
          </div>
        </div>

        <div class="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-3 text-xs">
          <label for="goalSelect" class="text-[var(--muted-foreground)]">Ajustar meta:</label>
          <select id="goalSelect" class="px-2.5 py-1 rounded-lg bg-[var(--background)] border border-[var(--border)] font-semibold cursor-pointer">
            ${[15, 20, 30, 45, 60, 90].map((m) => `<option value="${m}" ${state.dailyGoalMinutes === m ? 'selected' : ''}>${m} min / dia</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="lg:col-span-2 p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex flex-col justify-between">
        <div class="flex items-center justify-between mb-4">
          <div>
            <h3 class="text-sm font-bold">Atividade dos Últimos 7 Dias</h3>
            <p class="text-xs text-[var(--muted-foreground)]">Minutos lidos por dia</p>
          </div>
          <span class="text-xs font-mono text-[var(--muted-foreground)] tabular-nums">Média: ${formatDurationShort(weekSec / 7)}/dia</span>
        </div>

        <div class="grid grid-cols-7 gap-2 sm:gap-3 items-end h-44 pt-4">
          ${last7
            .map((day) => {
              const barH = Math.max(6, Math.round((day.seconds / maxDaySec) * 100));
              const mins = Math.floor(day.seconds / 60);
              return `
                <div class="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span class="text-xs font-mono tabular-nums text-[var(--muted-foreground)]">${mins > 0 ? `${mins}m` : '0'}</span>
                  <div class="w-full max-w-[44px] flex-1 flex items-end">
                    <div class="w-full rounded-t-xl transition-all duration-300" style="height:${day.seconds > 0 ? barH : 4}%; background:${day.label === 'Hoje' ? 'var(--primary)' : 'var(--chart-1)'}; opacity:${day.seconds > 0 ? '1' : '0.25'};" title="${day.dateLabel}: ${formatDurationShort(day.seconds)} (${day.pages} págs)"></div>
                  </div>
                  <div class="text-center">
                    <div class="text-xs font-semibold ${day.label === 'Hoje' ? 'text-[var(--primary)]' : ''}">${day.label}</div>
                    <div class="text-xs text-[var(--muted-foreground)] hidden sm:block">${day.dateLabel}</div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    </section>

    <section class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-4">
        <h3 class="text-sm font-bold">Tempo por Editora</h3>
        ${
          pubBreakdown.length === 0
            ? `<p class="text-xs text-[var(--muted-foreground)]">Comece a ler uma HQ para ver a distribuição por editora.</p>`
            : `
          <div class="space-y-3">
            ${pubBreakdown
              .map(([pubName, sec]) => {
                const meta = getPublisherMeta(pubName);
                const wPct = Math.max(8, Math.round((sec / maxPubSec) * 100));
                return `
                  <div class="space-y-1">
                    <div class="flex items-center justify-between text-xs">
                      <span class="font-semibold flex items-center gap-2">
                        <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${meta.color};"></span>
                        ${escapeHtml(pubName)}
                      </span>
                      <span class="font-mono tabular-nums text-[var(--muted-foreground)]">${formatDurationShort(sec)}</span>
                    </div>
                    <div class="w-full h-2 rounded-full bg-[var(--secondary)] overflow-hidden">
                      <div class="h-full rounded-full" style="width:${wPct}%; background:${meta.color};"></div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        }
      </div>

      <div class="lg:col-span-2 p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-bold">Tempo por Edição</h3>
          <span class="text-xs text-[var(--muted-foreground)]">${readComics.length} ${readComics.length === 1 ? 'edição lida' : 'edições lidas'}</span>
        </div>

        ${
          readComics.length === 0
            ? `<p class="text-xs text-[var(--muted-foreground)] py-4">Nenhuma sessão de leitura registrada ainda.</p>`
            : `
          <div class="divide-y divide-[var(--border)]">
            ${readComics
              .map((c) => {
                const meta = getPublisherMeta(c.publisher);
                const pct = getProgressPct(c);
                return `
                  <div class="py-3 flex items-center gap-3">
                    <img src="${c.coverDataUrl}" alt="${escapeHtml(c.title)}" data-open-comic="${escapeHtml(c.id)}" class="w-10 rounded-md object-cover shrink-0 cursor-pointer" style="height: 60px;" />
                    <div class="flex-1 min-w-0">
                      <div data-open-comic="${escapeHtml(c.id)}" class="text-sm font-bold truncate cursor-pointer hover:text-[var(--primary)]">${escapeHtml(c.title)}</div>
                      <div class="flex items-center gap-2 text-xs text-[var(--muted-foreground)] mt-0.5">
                        <span class="px-1.5 py-0.5 rounded text-white font-bold" style="background:${meta.color}; font-size:10px;">${escapeHtml(meta.code)}</span>
                        <span class="truncate">${escapeHtml(c.publisher)} • ${c.year || '—'}</span>
                      </div>
                    </div>
                    <div class="text-right shrink-0">
                      <div class="text-sm font-bold tabular-nums">${formatDurationShort(c.readingSeconds)}</div>
                      <div class="text-xs text-[var(--muted-foreground)] tabular-nums">${pct}% concluído</div>
                    </div>
                    <button data-open-comic="${escapeHtml(c.id)}" class="px-3 py-1.5 rounded-xl bg-[var(--secondary)] hover:bg-[var(--primary)] hover:text-[var(--primary-foreground)] text-xs font-semibold transition cursor-pointer shrink-0">
                      Abrir
                    </button>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        }
      </div>
    </section>

    <!-- Local Storage & Backup Section -->
    <section class="p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-4">
      <div class="space-y-0.5 text-xs">
        <div class="font-bold text-sm">Armazenamento Local &amp; Backup</div>
        <div class="text-[var(--muted-foreground)]">${escapeHtml(state.storageInfoText || 'Suas HQs ficam salvas localmente neste aparelho (offline-first).')}</div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button id="btnExportBackup" class="px-3.5 py-2 rounded-xl bg-[var(--secondary)] hover:bg-[var(--accent)] text-xs font-semibold cursor-pointer transition">
          Exportar Backup (.JSON)
        </button>
        <button id="btnImportBackup" class="px-3.5 py-2 rounded-xl border border-[var(--border)] hover:bg-[var(--secondary)] text-xs font-semibold cursor-pointer transition">
          Restaurar Backup
        </button>
      </div>
    </section>
  `;

  document.getElementById('goalSelect')?.addEventListener('change', async (e) => {
    state.dailyGoalMinutes = parseInt(e.target.value, 10) || 30;
    await saveMeta();
    renderStatsView();
    updateReadingTimeChrome();
  });

  document.getElementById('btnExportBackup')?.addEventListener('click', exportBackupJson);
  document.getElementById('btnImportBackup')?.addEventListener('click', () => {
    document.getElementById('fileInputBackup').click();
  });

  bindComicCardEvents(main);
}

function bindComicCardEvents(container) {
  container.querySelectorAll('[data-open-comic]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-edit-comic]')) return;
      openReader(el.dataset.openComic);
    });
  });
  container.querySelectorAll('[data-edit-comic]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openEditModal(btn.dataset.editComic);
    });
  });
  container.querySelectorAll('[data-goto-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.gotoTab;
      renderAll();
    });
  });
}

function renderAll() {
  renderNavigation();
  if (state.activeTab === 'library') renderLibraryView();
  else if (state.activeTab === 'chronology') renderChronologyView();
  else if (state.activeTab === 'publishers') renderPublishersView();
  else if (state.activeTab === 'stats') renderStatsView();
}

// ---------- Full-Screen Comic Reader Engine ----------
function ensurePdfPageUrl(pageIdx) {
  const docRef = state.reader.pdfDoc;
  if (!docRef || pageIdx < 0 || pageIdx >= docRef.numPages) return Promise.resolve(null);
  if (state.reader.pageUrls[pageIdx]) return Promise.resolve(state.reader.pageUrls[pageIdx]);
  if (state.reader.pdfRenderPromises.has(pageIdx)) {
    return state.reader.pdfRenderPromises.get(pageIdx);
  }
  const promise = renderPdfPageToBlobUrl(docRef, pageIdx + 1)
    .then((url) => {
      if (state.reader.pdfDoc !== docRef) {
        URL.revokeObjectURL(url);
        return null;
      }
      state.reader.pageUrls[pageIdx] = url;
      return url;
    })
    .finally(() => {
      state.reader.pdfRenderPromises.delete(pageIdx);
    });
  state.reader.pdfRenderPromises.set(pageIdx, promise);
  return promise;
}

function prefetchPdfPages(centerIdx) {
  const docRef = state.reader.pdfDoc;
  if (!docRef) return;
  const targets = [centerIdx + 1, centerIdx + 2, centerIdx - 1];
  for (const idx of targets) {
    if (idx >= 0 && idx < docRef.numPages && !state.reader.pageUrls[idx]) {
      ensurePdfPageUrl(idx).catch(() => {});
    }
  }
}

async function openReader(comicId) {
  const comic = state.comics.find((c) => c.id === comicId);
  if (!comic) return;

  if (comic.isCloudOnly) {
    try {
      await hydrateCloudComic(comic);
      renderAll();
    } catch (err) {
      showToast(`Não foi possível baixar "${comic.title}" do Drive: ${err.message}`, 6000);
      return;
    }
  }

  cleanupReaderUrls();

  try {
    if (comic.isSample && comic.samplePages) {
      state.reader.pageUrls = comic.samplePages;
    } else if (comic.format === 'PDF') {
      let rec = await dbGet('pages', `${comic.id}_pdf`);
      if ((!rec || !rec.blob) && comic.driveId) {
        await hydrateCloudComic(comic, { force: true });
        rec = await dbGet('pages', `${comic.id}_pdf`);
      }
      if (!rec || !rec.blob) {
        showToast(`Arquivo PDF de "${comic.title}" não encontrado no armazenamento local. Tente importar novamente.`, 6000);
        return;
      }

      setImportProgress(true, `Abrindo páginas de "${comic.title}"...`, 75);
      let pdfDoc;
      try {
        pdfDoc = await loadPdfDocument(rec.blob);
      } catch (pdfErr) {
        setImportProgress(false);
        // If this was downloaded from Drive earlier with a bad payload, try one fresh re-download!
        if (comic.driveId) {
          try {
            await hydrateCloudComic(comic, { force: true });
            const freshRec = await dbGet('pages', `${comic.id}_pdf`);
            if (freshRec && freshRec.blob) {
              pdfDoc = await loadPdfDocument(freshRec.blob);
            }
          } catch (retryErr) {
            showToast(`Não foi possível abrir o PDF "${comic.title}": ${retryErr.message}`, 6500);
            return;
          }
        }
        if (!pdfDoc) {
          showToast(`Não foi possível abrir o PDF "${comic.title}": ${pdfErr.message}`, 6500);
          return;
        }
      }
      setImportProgress(false);

      state.reader.pdfDoc = pdfDoc;
      state.reader.pdfUrl = URL.createObjectURL(rec.blob);
      state.reader.pageUrls = new Array(pdfDoc.numPages).fill(null);

      // Upgrade page count on older cached PDFs (previously stored as 1)
      if (comic.pageCount !== pdfDoc.numPages) {
        comic.pageCount = pdfDoc.numPages;
        await dbPut('comics', comic);
      }
    } else {
      let urls = [];
      for (let i = 0; i < comic.pageCount; i++) {
        const rec = await dbGet('pages', `${comic.id}_${i}`);
        if (rec && rec.blob) urls.push(URL.createObjectURL(rec.blob));
      }
      if (urls.length === 0 && comic.driveId) {
        await hydrateCloudComic(comic, { force: true });
        if (comic.format === 'PDF') {
          return openReader(comicId);
        }
        urls = [];
        for (let i = 0; i < comic.pageCount; i++) {
          const rec = await dbGet('pages', `${comic.id}_${i}`);
          if (rec && rec.blob) urls.push(URL.createObjectURL(rec.blob));
        }
      }
      if (urls.length === 0) {
        showToast(`Nenhuma página encontrada para "${comic.title}". Tente reimportar o arquivo.`, 6000);
        return;
      }
      state.reader.pageUrls = urls;
    }
  } catch (err) {
    setImportProgress(false);
    console.error('Erro ao abrir HQ:', err);
    showToast(`Erro ao abrir "${comic.title}": ${err.message}`, 6000);
    return;
  }

  state.reader.isOpen = true;
  state.reader.comicId = comicId;
  state.reader.pageIndex = Math.min(comic.currentPage || 0, Math.max(0, state.reader.pageUrls.length - 1));
  state.reader.dir = comic.rtl ? 'rtl' : state.reader.dir || 'ltr';
  state.reader.sessionSeconds = 0;
  state.reader.hudVisible = true;
  state.reader.isPaused = false;
  state.reader.lastActivityAt = Date.now();

  document.getElementById('readerOverlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  const pubMeta = getPublisherMeta(comic.publisher);
  const badge = document.getElementById('readerPublisherBadge');
  badge.textContent = comic.publisher;
  badge.style.background = pubMeta.color;
  document.getElementById('readerTitle').textContent = comic.title;
  document.getElementById('readerSubtitle').textContent = `Edição #${String(comic.issueNumber ?? 1).padStart(2, '0')} • ${formatMonthYear(comic)}${comic.imprint ? ` • ${comic.imprint}` : ''}`;

  applyReaderTheme();
  updateReaderSettingsUI();
  renderReaderPages();
  startReaderTimer(comic);
}

function cleanupReaderUrls() {
  state.reader.renderToken++;
  if (state.reader.pdfObserver) {
    state.reader.pdfObserver.disconnect();
    state.reader.pdfObserver = null;
  }
  state.reader.pdfRenderPromises.clear();
  if (state.reader.pdfDoc) {
    const doc = state.reader.pdfDoc;
    state.reader.pdfDoc = null;
    try {
      doc.destroy();
    } catch {}
  }
  for (const url of state.reader.pageUrls) {
    if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
  state.reader.pageUrls = [];
  if (state.reader.pdfUrl) {
    URL.revokeObjectURL(state.reader.pdfUrl);
    state.reader.pdfUrl = null;
  }
}

async function closeReader() {
  if (!state.reader.isOpen) return;
  stopReaderTimer();
  const comic = state.comics.find((c) => c.id === state.reader.comicId);
  if (comic) {
    await dbPut('comics', comic);
    await saveMeta();
  }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  cleanupReaderUrls();
  state.reader.isOpen = false;
  state.reader.comicId = null;
  document.getElementById('readerOverlay').classList.add('hidden');
  document.getElementById('readerSettingsPanel').classList.add('hidden');
  document.getElementById('nextChronoBanner').classList.add('hidden');
  document.body.style.overflow = '';
  renderAll();
}

function startReaderTimer(comic) {
  stopReaderTimer();
  updateReaderClockUI(comic);
  let unsavedTicks = 0;

  state.reader.timerId = setInterval(async () => {
    if (!state.reader.isOpen) return;
    const idleMs = Date.now() - state.reader.lastActivityAt;
    const shouldPause = document.hidden || idleMs > 120000;

    state.reader.isPaused = shouldPause;
    const dot = document.getElementById('readerTimerDot');
    if (shouldPause) {
      dot.classList.remove('bg-emerald-400', 'timer-dot');
      dot.classList.add('bg-amber-400');
      return;
    }
    dot.classList.add('bg-emerald-400', 'timer-dot');
    dot.classList.remove('bg-amber-400');

    state.reader.sessionSeconds++;
    recordReadingTick(comic, 1, 0);
    updateReaderClockUI(comic);
    updateReadingTimeChrome();

    unsavedTicks++;
    if (unsavedTicks >= 5) {
      unsavedTicks = 0;
      await dbPut('comics', comic);
      await saveMeta();
    }
  }, 1000);
}

function stopReaderTimer() {
  if (state.reader.timerId) {
    clearInterval(state.reader.timerId);
    state.reader.timerId = null;
  }
}

function updateReaderClockUI(comic) {
  document.getElementById('readerSessionClock').textContent = formatClock(state.reader.sessionSeconds);
  document.getElementById('readerComicTotalClock').textContent = `Total ${formatDurationShort(comic.readingSeconds)}`;
}

function applyReaderTheme() {
  const overlay = document.getElementById('readerOverlay');
  overlay.classList.remove('reader-bg-black', 'reader-bg-charcoal', 'reader-bg-paper');
  overlay.classList.add(`reader-bg-${state.reader.bg}`);
}

function updateReaderSettingsUI() {
  document.querySelectorAll('.rmode-btn').forEach((b) => {
    const active = b.dataset.rmode === state.reader.mode;
    b.classList.toggle('bg-white', active);
    b.classList.toggle('text-black', active);
  });
  document.querySelectorAll('.rdir-btn').forEach((b) => {
    const active = b.dataset.rdir === state.reader.dir;
    b.classList.toggle('bg-white', active);
    b.classList.toggle('text-black', active);
  });
  document.querySelectorAll('.rbg-btn').forEach((b) => {
    const active = b.dataset.rbg === state.reader.bg;
    b.style.outline = active ? '2px solid #3b82f6' : 'none';
  });
  document.getElementById('zoomRange').value = state.reader.zoom;
  document.getElementById('zoomLabel').textContent = `${state.reader.zoom}%`;
}

function setReaderHudVisible(visible) {
  state.reader.hudVisible = visible;
  document.getElementById('readerTopHud').classList.toggle('hud-hidden', !visible);
  document.getElementById('readerBottomHud').classList.toggle('hud-bottom-hidden', !visible);
  if (!visible) document.getElementById('readerSettingsPanel').classList.add('hidden');
}

function renderReaderPages() {
  const comic = state.comics.find((c) => c.id === state.reader.comicId);
  if (!comic) return;

  const container = document.getElementById('readerPagesContainer');
  const stage = document.getElementById('readerStage');
  const zonePrev = document.getElementById('zonePrev');
  const zoneNext = document.getElementById('zoneNext');
  const scrubber = document.getElementById('pageScrubber');
  const zoom = state.reader.zoom;

  if (state.reader.pdfObserver) {
    state.reader.pdfObserver.disconnect();
    state.reader.pdfObserver = null;
  }

  const token = ++state.reader.renderToken;
  const urls = state.reader.pageUrls;
  const total = urls.length;
  if (total === 0) {
    container.className = 'w-full h-full flex items-center justify-center p-6 text-center';
    container.innerHTML = `<div class="text-sm text-white/75">Nenhuma página disponível para exibir.</div>`;
    return;
  }

  const idx = Math.max(0, Math.min(total - 1, state.reader.pageIndex));
  state.reader.pageIndex = idx;

  comic.currentPage = idx;
  if (idx >= total - 1) comic.completed = true;
  comic.lastReadAt = Date.now();
  dbPut('comics', comic);

  scrubber.max = Math.max(0, total - 1);
  scrubber.value = idx;
  const pct = Math.round(((idx + 1) / Math.max(1, total)) * 100);
  document.getElementById('readerPageCounter').textContent = `Página ${idx + 1} de ${total}`;
  document.getElementById('readerProgressPct').textContent = `${pct}% lido`;

  const sortedAll = [...getVisibleComics()].sort(compareChronological);
  const pos = sortedAll.findIndex((c) => c.id === comic.id);
  const nextComic = pos >= 0 && pos < sortedAll.length - 1 ? sortedAll[pos + 1] : null;
  const nextBanner = document.getElementById('nextChronoBanner');
  if (idx >= total - 1 && nextComic) {
    document.getElementById('nextChronoTitle').textContent = nextComic.title;
    nextBanner.classList.remove('hidden');
    document.getElementById('nextChronoBtn').onclick = () => openReader(nextComic.id);
  } else {
    nextBanner.classList.add('hidden');
  }

  const isPdf = Boolean(state.reader.pdfDoc);
  const renderPageSlot = (pIdx, imgClass, imgStyle, slotAttrs = '') => {
    const u = urls[pIdx];
    if (u) {
      return `<img src="${u}" data-page-slot="${pIdx}" ${slotAttrs} alt="Página ${pIdx + 1}" class="${imgClass}" style="${imgStyle}" />`;
    }
    return `<div data-page-slot="${pIdx}" ${slotAttrs} class="flex flex-col items-center justify-center gap-2 rounded-xl bg-white/5 border border-white/10 text-white/60 text-xs min-h-[60vh] w-[min(90vw,540px)]"><div class="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin"></div><span>Carregando página ${pIdx + 1}...</span></div>`;
  };

  const hydrateSlot = (pIdx, imgClass, imgStyle, slotAttrs = '') => {
    ensurePdfPageUrl(pIdx)
      .then((u) => {
        if (!u || state.reader.renderToken !== token) return;
        const slot = container.querySelector(`[data-page-slot="${pIdx}"]`);
        if (!slot || slot.tagName === 'IMG') return;
        const img = document.createElement('img');
        img.src = u;
        img.alt = `Página ${pIdx + 1}`;
        img.className = imgClass;
        img.setAttribute('style', imgStyle);
        img.dataset.pageSlot = String(pIdx);
        if (slotAttrs.includes('data-vpage')) img.dataset.vpage = String(pIdx);
        slot.replaceWith(img);
      })
      .catch((err) => {
        if (state.reader.renderToken !== token) return;
        const slot = container.querySelector(`[data-page-slot="${pIdx}"]`);
        if (slot && slot.tagName !== 'IMG') {
          slot.innerHTML = `<span class="text-red-300 px-4 text-center">Erro na página ${pIdx + 1}: ${escapeHtml(err.message)}</span>`;
        }
      });
  };

  if (state.reader.mode === 'vertical') {
    zonePrev.classList.add('hidden');
    zoneNext.classList.add('hidden');
    stage.classList.remove('items-center', 'justify-center');
    container.className = 'w-full max-w-4xl mx-auto py-16 px-2 flex flex-col items-center gap-3';
    const imgClass = 'rounded shadow-lg select-none';
    const imgStyle = `width:${zoom}%; max-width:none; height:auto;`;
    container.innerHTML = urls
      .map((_, i) => renderPageSlot(i, imgClass, imgStyle, `data-vpage="${i}"`))
      .join('');
    const targetEl = container.querySelector(`[data-vpage="${idx}"]`);
    if (targetEl) targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });

    if (isPdf) {
      // Lazy-render PDF pages as the user scrolls in Vertical Webtoon mode
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const pIdx = parseInt(entry.target.dataset.pageSlot || '-1', 10);
            if (pIdx >= 0 && !state.reader.pageUrls[pIdx]) {
              hydrateSlot(pIdx, imgClass, imgStyle, `data-vpage="${pIdx}"`);
            }
          }
        },
        { root: stage, rootMargin: '900px 0px' }
      );
      container.querySelectorAll('[data-page-slot]').forEach((el) => {
        if (el.tagName !== 'IMG') observer.observe(el);
      });
      state.reader.pdfObserver = observer;
      hydrateSlot(idx, imgClass, imgStyle, `data-vpage="${idx}"`);
      if (idx + 1 < total) hydrateSlot(idx + 1, imgClass, imgStyle, `data-vpage="${idx + 1}"`);
    }
  } else if (state.reader.mode === 'double') {
    zonePrev.classList.remove('hidden');
    zoneNext.classList.remove('hidden');
    stage.classList.add('items-center', 'justify-center');
    container.className = 'w-full h-full flex items-center justify-center gap-1 p-2 sm:p-4 overflow-auto';
    let pair = [];
    if (idx === 0 || idx === total - 1) {
      pair = [idx];
    } else {
      const leftIdx = idx % 2 === 1 ? idx : idx - 1;
      const rightIdx = leftIdx + 1 < total ? leftIdx + 1 : null;
      pair = rightIdx !== null ? (state.reader.dir === 'rtl' ? [rightIdx, leftIdx] : [leftIdx, rightIdx]) : [leftIdx];
    }
    const hStyle = zoom === 100 ? 'max-h-[92vh] max-w-[48vw] w-auto h-auto' : '';
    const imgClass = `rounded shadow-2xl object-contain ${hStyle}`;
    const imgStyle = zoom !== 100 ? `height:${Math.round(zoom * 0.9)}vh; width:auto;` : '';
    container.innerHTML = pair.map((pIdx) => renderPageSlot(pIdx, imgClass, imgStyle)).join('');

    if (isPdf) {
      pair.forEach((pIdx) => {
        if (!urls[pIdx]) hydrateSlot(pIdx, imgClass, imgStyle);
      });
      prefetchPdfPages(Math.max(...pair));
    }
  } else {
    zonePrev.classList.remove('hidden');
    zoneNext.classList.remove('hidden');
    stage.classList.add('items-center', 'justify-center');
    container.className = 'w-full h-full flex items-center justify-center p-2 sm:p-4 overflow-auto';
    const hStyle = zoom === 100 ? 'max-h-[92vh] max-w-[96vw] w-auto h-auto' : '';
    const imgClass = `rounded shadow-2xl object-contain ${hStyle}`;
    const imgStyle = zoom !== 100 ? `height:${Math.round(zoom * 0.92)}vh; width:auto;` : '';
    container.innerHTML = renderPageSlot(idx, imgClass, imgStyle);

    if (isPdf) {
      if (!urls[idx]) hydrateSlot(idx, imgClass, imgStyle);
      prefetchPdfPages(idx);
    }
  }
}

function stepPage(delta) {
  const comic = state.comics.find((c) => c.id === state.reader.comicId);
  if (!comic) return;
  const totalPages = state.reader.pageUrls.length || comic.pageCount || 1;
  state.reader.lastActivityAt = Date.now();

  const effectiveDelta = state.reader.dir === 'rtl' ? -delta : delta;
  const stepSize = state.reader.mode === 'double' && state.reader.pageIndex > 0 ? 2 : 1;
  const next = Math.max(0, Math.min(totalPages - 1, state.reader.pageIndex + (effectiveDelta > 0 ? stepSize : -stepSize)));
  if (next !== state.reader.pageIndex) {
    state.reader.pageIndex = next;
    recordReadingTick(comic, 0, 1);
    renderReaderPages();
  }
}

// ---------- Modals ----------
function openImportModal() {
  document.getElementById('importModal').classList.remove('hidden');
}
function closeImportModal() {
  document.getElementById('importModal').classList.add('hidden');
}

function openInstallModal() {
  if (deferredInstallPrompt) {
    document.getElementById('nativeInstallSection').classList.remove('hidden');
  }
  document.getElementById('installModal').classList.remove('hidden');
}
function closeInstallModal() {
  document.getElementById('installModal').classList.add('hidden');
}

function openEditModal(comicId) {
  const comic = state.comics.find((c) => c.id === comicId);
  if (!comic) return;
  document.getElementById('editComicId').value = comic.id;
  document.getElementById('editTitle').value = comic.title || '';
  document.getElementById('editSeries').value = comic.series || '';
  document.getElementById('editIssue').value = comic.issueNumber ?? '';
  document.getElementById('editPublisher').value = comic.publisher || '';
  document.getElementById('editImprint').value = comic.imprint || '';
  document.getElementById('editYear').value = comic.year || '';
  document.getElementById('editMonth').value = comic.month || 1;
  document.getElementById('editVolume').value = comic.volume || 1;
  document.getElementById('editCreators').value = comic.creators || '';
  document.getElementById('editSummary').value = comic.summary || '';
  document.getElementById('editModal').classList.remove('hidden');
}
function closeEditModal() {
  document.getElementById('editModal').classList.add('hidden');
}

// ---------- Event Listeners & Boot ----------
function bindGlobalEvents() {
  if (isStandaloneMode()) {
    document.getElementById('sidebarInstallAppBtn')?.classList.add('hidden');
    document.getElementById('mobileInstallAppBtn')?.classList.add('hidden');
  }

  // Theme toggles
  const toggleTheme = () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyAppTheme(cur === 'light' ? 'dark' : 'light');
  };
  document.getElementById('themeToggleDesktop')?.addEventListener('click', toggleTheme);
  document.getElementById('themeToggleMobile')?.addEventListener('click', toggleTheme);

  // Install modal triggers
  document.getElementById('sidebarInstallAppBtn')?.addEventListener('click', openInstallModal);
  document.getElementById('mobileInstallAppBtn')?.addEventListener('click', openInstallModal);
  document.getElementById('closeInstallModal')?.addEventListener('click', closeInstallModal);
  document.getElementById('installModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'installModal') closeInstallModal();
  });
  document.getElementById('triggerNativeInstallBtn')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    closeInstallModal();
  });

  // Tab navigation
  document.querySelectorAll('.nav-btn, .mobile-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      renderAll();
    });
  });

  document.getElementById('sidebarStatsCard').addEventListener('click', () => {
    state.activeTab = 'stats';
    renderAll();
  });
  document.getElementById('headerTimerPill').addEventListener('click', () => {
    state.activeTab = 'stats';
    renderAll();
  });

  // Search inputs (synced)
  const sDesktop = document.getElementById('searchInput');
  const sMobile = document.getElementById('mobileSearchInput');
  const onSearch = (val) => {
    state.searchQuery = val;
    if (sDesktop.value !== val) sDesktop.value = val;
    if (sMobile.value !== val) sMobile.value = val;
    renderAll();
  };
  sDesktop.addEventListener('input', (e) => onSearch(e.target.value));
  sMobile.addEventListener('input', (e) => onSearch(e.target.value));

  // Import triggers & Import Modal Tabs
  document.getElementById('sidebarImportBtn').addEventListener('click', openImportModal);
  document.getElementById('mobileImportBtn').addEventListener('click', openImportModal);
  document.getElementById('closeImportModal').addEventListener('click', closeImportModal);
  document.getElementById('importModal').addEventListener('click', (e) => {
    if (e.target.id === 'importModal') closeImportModal();
  });

  const setImportTab = (tabName) => {
    const isDrive = tabName === 'gdrive';
    document.getElementById('importTabLocal').classList.toggle('hidden', isDrive);
    document.getElementById('importTabGdrive').classList.toggle('hidden', !isDrive);
    document.querySelectorAll('.import-tab-btn').forEach((btn) => {
      const active = btn.dataset.importTab === tabName;
      btn.className = `import-tab-btn px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
        active
          ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
          : 'bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
      }`;
    });
  };
  document.querySelectorAll('.import-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setImportTab(btn.dataset.importTab));
  });

  const fileComics = document.getElementById('fileInputComics');
  const fileFolder = document.getElementById('fileInputFolder');
  const fileBackup = document.getElementById('fileInputBackup');
  document.getElementById('btnSelectFiles').addEventListener('click', () => fileComics.click());
  document.getElementById('modalDropZone').addEventListener('click', () => fileComics.click());

  // Use File System Access API (recursive subfolder scan, works great with Google Drive Desktop!) with fallback to webkitdirectory
  document.getElementById('btnSelectFolder').addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
        closeImportModal();
        setImportProgress(true, `Escaneando pasta "${dirHandle.name}" e subpastas...`, 5);
        const collected = [];
        await walkDirectoryHandle(dirHandle, dirHandle.name, collected, (count, path) => {
          setImportProgress(true, `Escaneando subpastas... (${count} arquivos encontrados) — ${path}`, 15);
        });
        if (collected.length === 0) {
          setImportProgress(false);
          showToast(`Nenhum arquivo encontrado dentro de "${dirHandle.name}".`, 4500);
          return;
        }
        await importComicFiles(collected);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        console.warn('showDirectoryPicker falhou, usando fallback:', err);
      }
    }
    fileFolder.click();
  });

  fileComics.addEventListener('change', (e) => {
    importComicFiles(e.target.files);
    e.target.value = '';
  });
  fileFolder.addEventListener('change', (e) => {
    importComicFiles(e.target.files);
    e.target.value = '';
  });
  fileBackup.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) importBackupJson(e.target.files[0]);
    e.target.value = '';
  });

  // Zero-Config Google Drive Link Explorer Wiring
  const driveState = {
    currentFolderId: '',
    currentFolderName: 'Google Drive',
    currentResourceKey: '',
    breadcrumbs: []
  };

  const gdriveLinkInput = document.getElementById('gdriveFolderLinkInput');
  if (gdriveLinkInput) gdriveLinkInput.value = getSavedDriveLink();

  async function renderDriveFolder(folderId, folderName = '', { resourceKey = '', resetTrail = false } = {}) {
    const explorer = document.getElementById('gdriveExplorer');
    const listEl = document.getElementById('gdriveList');
    const crumbsEl = document.getElementById('gdriveBreadcrumbs');
    explorer.classList.remove('hidden');
    listEl.innerHTML = `<div class="p-6 text-center text-xs text-[var(--muted-foreground)]">Buscando pastas e HQs no Google Drive...</div>`;

    try {
      const { folderName: remoteName, items } = await listPublicDriveFolder(folderId, resourceKey);
      const resolvedName = folderName || remoteName || 'Pasta do Drive';

      driveState.currentFolderId = folderId;
      driveState.currentFolderName = resolvedName;
      driveState.currentResourceKey = resourceKey;

      if (resetTrail) {
        driveState.breadcrumbs = [{ id: folderId, name: resolvedName, resourceKey }];
      } else {
        const idx = driveState.breadcrumbs.findIndex((b) => b.id === folderId);
        if (idx >= 0) driveState.breadcrumbs = driveState.breadcrumbs.slice(0, idx + 1);
        else driveState.breadcrumbs.push({ id: folderId, name: resolvedName, resourceKey });
      }

      crumbsEl.innerHTML = driveState.breadcrumbs
        .map(
          (b, i) => `
          ${i > 0 ? '<span class="opacity-50">/</span>' : ''}
          <button data-drive-crumb="${i}" class="px-2 py-1 rounded-lg hover:bg-[var(--secondary)] cursor-pointer truncate max-w-[160px] ${
            i === driveState.breadcrumbs.length - 1 ? 'text-[var(--foreground)] font-bold bg-[var(--secondary)]' : ''
          }">${escapeHtml(b.name)}</button>
        `
        )
        .join('');

      crumbsEl.querySelectorAll('[data-drive-crumb]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = driveState.breadcrumbs[parseInt(btn.dataset.driveCrumb, 10)];
          if (target) renderDriveFolder(target.id, target.name, { resourceKey: target.resourceKey });
        });
      });

      if (!items || items.length === 0) {
        listEl.innerHTML = `<div class="p-6 text-center text-xs text-[var(--muted-foreground)]">Nenhuma pasta ou HQ (.CBR, .CBZ, .PDF, imagens) encontrada nesta pasta.</div>`;
        return;
      }

      listEl.innerHTML = items
        .map((item) =>
          item.isFolder
            ? `
          <div class="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--card)] transition">
            <button data-drive-open-folder="${escapeHtml(item.id)}" data-drive-name="${escapeHtml(item.name)}" data-drive-rk="${escapeHtml(item.resourceKey || '')}" class="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer">
              <svg class="w-4 h-4 text-[var(--primary)] shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/></svg>
              <span class="text-xs font-semibold truncate">${escapeHtml(item.displayName || item.name)}</span>
            </button>
            <div class="flex items-center gap-1.5 shrink-0">
              <button data-drive-catalog-folder="${escapeHtml(item.id)}" data-drive-name="${escapeHtml(item.name)}" data-drive-rk="${escapeHtml(item.resourceKey || '')}" class="px-2.5 py-1 rounded-lg bg-[var(--primary)]/15 text-[var(--primary)] hover:bg-[var(--primary)] hover:text-[var(--primary-foreground)] text-xs font-semibold transition cursor-pointer">
                Ordenar (Leve)
              </button>
              <button data-drive-import-folder="${escapeHtml(item.id)}" data-drive-name="${escapeHtml(item.name)}" data-drive-rk="${escapeHtml(item.resourceKey || '')}" class="px-2.5 py-1 rounded-lg bg-[var(--secondary)] hover:bg-[var(--accent)] text-xs font-semibold transition cursor-pointer">
                Baixar
              </button>
            </div>
          </div>
        `
            : `
          <div class="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--card)] transition">
            <div class="flex items-center gap-2.5 flex-1 min-w-0">
              <svg class="w-4 h-4 text-[var(--muted-foreground)] shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
              <span class="text-xs truncate">${escapeHtml(item.displayName || item.name)}</span>
            </div>
            <button data-drive-import-file="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)] text-xs font-semibold hover:opacity-90 cursor-pointer shrink-0">
              Importar
            </button>
          </div>
        `
        )
        .join('');

      listEl.querySelectorAll('[data-drive-open-folder]').forEach((btn) => {
        btn.addEventListener('click', () => {
          renderDriveFolder(btn.dataset.driveOpenFolder, btn.dataset.driveName, { resourceKey: btn.dataset.driveRk || '' });
        });
      });

      listEl.querySelectorAll('[data-drive-catalog-folder]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pathPrefix = driveState.breadcrumbs.map((b) => b.name).join('/');
          const fullFolderPath = pathPrefix ? `${pathPrefix}/${btn.dataset.driveName}` : btn.dataset.driveName;
          catalogDriveFolderRecursive(btn.dataset.driveCatalogFolder, fullFolderPath, btn.dataset.driveRk || '');
        });
      });

      listEl.querySelectorAll('[data-drive-import-folder]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pathPrefix = driveState.breadcrumbs.map((b) => b.name).join('/');
          const fullFolderPath = pathPrefix ? `${pathPrefix}/${btn.dataset.driveName}` : btn.dataset.driveName;
          importDriveFolderRecursive(btn.dataset.driveImportFolder, fullFolderPath, btn.dataset.driveRk || '');
        });
      });

      listEl.querySelectorAll('[data-drive-import-file]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const item = items.find((x) => x.id === btn.dataset.driveImportFile);
          if (!item) return;
          closeImportModal();
          setImportProgress(true, `Baixando ${item.name} do Google Drive...`, 15);
          try {
            const pathPrefix = driveState.breadcrumbs.map((b) => b.name).join('/');
            const entry = await downloadPublicDriveFile({
              ...item,
              relativePath: pathPrefix ? `${pathPrefix}/${item.name}` : item.name
            });
            await importComicFiles([entry]);
          } catch (err) {
            setImportProgress(false);
            showToast(`Erro no Google Drive: ${err.message}`, 5000);
          }
        });
      });
    } catch (err) {
      listEl.innerHTML = `<div class="p-5 text-xs text-[var(--error)] leading-relaxed">${escapeHtml(err.message)}</div>`;
    }
  }

  // Fast on-demand cataloging: un-mixes all nested Drive subfolders into chronological order with ~0 MB downloaded!
  async function catalogDriveFolderRecursive(folderId, folderPath, resourceKey = '') {
    closeImportModal();
    setImportProgress(true, `Analisando pastas misturadas em "${folderPath}" para montar sua ordem de leitura...`, 10);
    try {
      const files = await collectPublicDriveFolderRecursive(folderId, folderPath, resourceKey, ({ foldersVisited, filesFound, currentPath }) => {
        setImportProgress(
          true,
          `Mapeando subpastas do Drive: ${foldersVisited} pastas, ${filesFound} HQs catalogadas (${currentPath})...`,
          35
        );
      });

      // Keep comic archive, PDF, and Google Drive file shortcuts for on-demand catalog
      const comicFiles = files.filter(
        (f) =>
          /\.(cbz|cbr|zip|rar|pdf)$/i.test(f.name) ||
          (f.mimeType || '').includes('pdf') ||
          f.isShortcut ||
          f.mimeType === 'application/vnd.google-apps.shortcut'
      );
      if (comicFiles.length === 0) {
        setImportProgress(false);
        showToast(`Nenhuma HQ (.CBR, .CBZ, .ZIP ou .PDF) encontrada em "${folderPath}".`, 5000);
        return;
      }

      let added = 0;
      for (let i = 0; i < comicFiles.length; i++) {
        const f = comicFiles[i];
        // Avoid duplicating already cataloged Drive files
        if (state.comics.some((c) => c.driveId === f.id)) continue;

        const meta = parseComicFilename(f.name, f.relativePath || f.name);
        const pubMeta = getPublisherMeta(meta.publisher);
        const coverDataUrl = buildComicCoverSvg({
          series: (meta.series || meta.title).slice(0, 22).toUpperCase(),
          subtitle: meta.era || 'Clique para abrir do Drive',
          issue: String(meta.issueNumber ?? 1).padStart(2, '0'),
          year: meta.year || 'DRIVE',
          publisherCode: pubMeta.code,
          accent: pubMeta.color,
          bg1: '#181e2c',
          bg2: '#09090b',
          motif: 'star'
        });

        const comic = {
          id: 'drive-' + f.id,
          driveId: f.id,
          driveResourceKey: f.resourceKey || '',
          isCloudOnly: true,
          title: meta.title,
          series: meta.series,
          issueNumber: meta.issueNumber,
          volume: meta.volume,
          year: meta.year,
          month: meta.month,
          day: meta.day,
          canonRank: meta.canonRank ?? 50,
          era: meta.era || '',
          publisher: meta.publisher,
          imprint: meta.imprint,
          creators: '',
          summary: '',
          format: f.name.toLowerCase().endsWith('.pdf') ? 'PDF' : f.name.toLowerCase().endsWith('.cbr') ? 'CBR' : 'CBZ',
          fileName: f.name,
          relativePath: f.relativePath || f.name,
          pageCount: 1,
          currentPage: 0,
          completed: false,
          readingSeconds: 0,
          lastReadAt: null,
          addedAt: Date.now() + i,
          coverDataUrl,
          rtl: meta.rtl,
          isSample: false
        };

        await dbPut('comics', comic);
        state.comics.push(comic);
        added++;
      }

      setImportProgress(false);
      // Automatically hide demo samples once user catalogs their real Drive!
      if (added > 0 && !state.hideSamples) {
        state.hideSamples = true;
        await saveMeta();
      }
      state.activeTab = 'chronology';
      renderAll();
      showToast(
        added > 0
          ? `${added} ${added === 1 ? 'HQ organizada' : 'HQs organizadas'} em ordem cronológica (sem ocupar espaço até você abrir)!`
          : 'Todas as HQs desta pasta já estavam no seu guia de leitura!',
        5000
      );
    } catch (err) {
      setImportProgress(false);
      showToast(`Erro ao analisar pasta do Google Drive: ${err.message}`, 5500);
    }
  }

  async function importDriveFolderRecursive(folderId, folderPath, resourceKey = '') {
    closeImportModal();
    setImportProgress(true, `Buscando HQs em "${folderPath}" e todas as subpastas no Google Drive...`, 5);
    try {
      const files = await collectPublicDriveFolderRecursive(folderId, folderPath, resourceKey, ({ foldersVisited, filesFound, currentPath }) => {
        setImportProgress(
          true,
          `Escaneando Google Drive: ${foldersVisited} pastas, ${filesFound} HQs encontradas (${currentPath})...`,
          12
        );
      });

      if (files.length === 0) {
        setImportProgress(false);
        showToast(`Nenhuma HQ (.CBR, .CBZ, .PDF ou imagens) encontrada em "${folderPath}".`, 5000);
        return;
      }

      const downloaded = [];
      for (let i = 0; i < files.length; i++) {
        setImportProgress(
          true,
          `Baixando do Drive (${i + 1}/${files.length}): ${files[i].name}...`,
          15 + (i / files.length) * 55
        );
        try {
          const entry = await downloadPublicDriveFile(files[i]);
          downloaded.push(entry);
        } catch (err) {
          console.error('Erro ao baixar do Drive:', files[i].name, err);
        }
      }

      if (downloaded.length > 0) {
        await importComicFiles(downloaded);
      } else {
        setImportProgress(false);
        showToast('Não foi possível baixar os arquivos do Google Drive. Verifique se a pasta está como "Qualquer pessoa com o link".', 5500);
      }
    } catch (err) {
      setImportProgress(false);
      showToast(`Erro ao ler pasta do Google Drive: ${err.message}`, 5500);
    }
  }

  const openFromDriveLink = async () => {
    const linkVal = (gdriveLinkInput?.value || '').trim();
    const parsed = parseDriveLink(linkVal);
    if (!parsed) {
      showToast('Cole um link válido do Google Drive (ex.: https://drive.google.com/drive/folders/...).', 4500);
      return;
    }
    saveDriveLink(linkVal);
    if (parsed.kind === 'file') {
      closeImportModal();
      setImportProgress(true, 'Baixando HQ do Google Drive...', 15);
      try {
        const entry = await downloadPublicDriveFile({ id: parsed.id, resourceKey: parsed.resourceKey, name: 'hq-drive.cbz' });
        await importComicFiles([entry]);
      } catch (err) {
        setImportProgress(false);
        showToast(`Erro no Google Drive: ${err.message}`, 5500);
      }
    } else {
      renderDriveFolder(parsed.id, '', { resourceKey: parsed.resourceKey, resetTrail: true });
    }
  };

  document.getElementById('gdriveOpenLinkBtn')?.addEventListener('click', openFromDriveLink);
  gdriveLinkInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      openFromDriveLink();
    }
  });

  document.getElementById('gdriveCatalogCurrentFolderBtn')?.addEventListener('click', () => {
    if (!driveState.currentFolderId) return;
    const fullPath = driveState.breadcrumbs.map((b) => b.name).join('/') || driveState.currentFolderName;
    catalogDriveFolderRecursive(driveState.currentFolderId, fullPath, driveState.currentResourceKey);
  });

  document.getElementById('gdriveImportCurrentFolderBtn')?.addEventListener('click', () => {
    if (!driveState.currentFolderId) return;
    const fullPath = driveState.breadcrumbs.map((b) => b.name).join('/') || driveState.currentFolderName;
    importDriveFolderRecursive(driveState.currentFolderId, fullPath, driveState.currentResourceKey);
  });

  // Recursive Drag & Drop anywhere (supports dropping nested folders!)
  let dragDepth = 0;
  const dropOverlay = document.getElementById('dropOverlay');
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.add('drop-active');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.remove('drop-active');
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove('drop-active');
    if (!e.dataTransfer) return;
    setImportProgress(true, 'Escaneando pastas arrastadas...', 5);
    const collected = await collectFilesFromDataTransfer(e.dataTransfer, (count, path) => {
      setImportProgress(true, `Escaneando subpastas... (${count} arquivos encontrados) — ${path}`, 15);
    });
    if (collected.length > 0) {
      await importComicFiles(collected);
    } else {
      setImportProgress(false);
      showToast('Nenhum arquivo encontrado na pasta arrastada.', 4000);
    }
  });

  // Metadata Edit Modal
  document.getElementById('closeEditModal').addEventListener('click', closeEditModal);
  document.getElementById('cancelEditBtn').addEventListener('click', closeEditModal);
  document.getElementById('editModal').addEventListener('click', (e) => {
    if (e.target.id === 'editModal') closeEditModal();
  });

  document.getElementById('editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editComicId').value;
    const comic = state.comics.find((c) => c.id === id);
    if (!comic) return;

    comic.title = document.getElementById('editTitle').value.trim() || comic.title;
    comic.series = document.getElementById('editSeries').value.trim() || comic.series;
    const iss = document.getElementById('editIssue').value;
    comic.issueNumber = iss !== '' ? parseFloat(iss) : comic.issueNumber;
    comic.publisher = document.getElementById('editPublisher').value.trim() || 'Independente';
    comic.imprint = document.getElementById('editImprint').value.trim();
    const yr = document.getElementById('editYear').value;
    comic.year = yr !== '' ? parseInt(yr, 10) : null;
    comic.month = parseInt(document.getElementById('editMonth').value, 10) || 1;
    comic.volume = parseInt(document.getElementById('editVolume').value, 10) || 1;
    comic.creators = document.getElementById('editCreators').value.trim();
    comic.summary = document.getElementById('editSummary').value.trim();

    await dbPut('comics', comic);
    closeEditModal();
    showToast('Metadados atualizados e ordem cronológica recalculada!');
    renderAll();
  });

  document.getElementById('deleteComicBtn').addEventListener('click', async () => {
    const id = document.getElementById('editComicId').value;
    const comic = state.comics.find((c) => c.id === id);
    if (!comic) return;
    await dbDeleteComic(comic.id, comic.pageCount);
    state.comics = state.comics.filter((c) => c.id !== id);
    await refreshStorageEstimate();
    closeEditModal();
    showToast(`"${comic.title}" removida da biblioteca.`);
    renderAll();
  });

  // Reader Controls
  document.getElementById('readerCloseBtn').addEventListener('click', closeReader);
  document.getElementById('readerPrevBtn').addEventListener('click', () => stepPage(-1));
  document.getElementById('readerNextBtn').addEventListener('click', () => stepPage(1));
  document.getElementById('zonePrev').addEventListener('click', (e) => {
    e.stopPropagation();
    stepPage(-1);
  });
  document.getElementById('zoneNext').addEventListener('click', (e) => {
    e.stopPropagation();
    stepPage(1);
  });

  document.getElementById('pageScrubber').addEventListener('input', (e) => {
    state.reader.lastActivityAt = Date.now();
    state.reader.pageIndex = parseInt(e.target.value, 10) || 0;
    renderReaderPages();
  });

  // Center tap/click toggles HUD, edge tap turns page
  document.getElementById('readerPagesContainer').addEventListener('click', (e) => {
    state.reader.lastActivityAt = Date.now();
    const rect = document.getElementById('readerStage').getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (state.reader.mode !== 'vertical') {
      if (relX < 0.24) {
        stepPage(-1);
        return;
      }
      if (relX > 0.76) {
        stepPage(1);
        return;
      }
    }
    setReaderHudVisible(!state.reader.hudVisible);
  });

  // Touch swipe navigation on mobile / iPad (Panels iOS style)
  let touchStartX = 0;
  let touchStartY = 0;
  const readerStage = document.getElementById('readerStage');
  readerStage.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }
    },
    { passive: true }
  );
  readerStage.addEventListener(
    'touchend',
    (e) => {
      if (!state.reader.isOpen || state.reader.mode === 'vertical' || state.reader.zoom > 110) return;
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) stepPage(1);
        else stepPage(-1);
      }
    },
    { passive: true }
  );

  // Reader Settings Panel
  document.getElementById('readerSettingsBtn').addEventListener('click', () => {
    document.getElementById('readerSettingsPanel').classList.toggle('hidden');
  });
  document.getElementById('closeSettingsPanel').addEventListener('click', () => {
    document.getElementById('readerSettingsPanel').classList.add('hidden');
  });

  document.querySelectorAll('.rmode-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      state.reader.mode = b.dataset.rmode;
      updateReaderSettingsUI();
      renderReaderPages();
      await saveMeta();
    });
  });

  document.querySelectorAll('.rdir-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      state.reader.dir = b.dataset.rdir;
      updateReaderSettingsUI();
      renderReaderPages();
      await saveMeta();
    });
  });

  document.querySelectorAll('.rbg-btn').forEach((b) => {
    b.addEventListener('click', async () => {
      state.reader.bg = b.dataset.rbg;
      applyReaderTheme();
      updateReaderSettingsUI();
      await saveMeta();
    });
  });

  const applyZoom = async (val) => {
    state.reader.zoom = Math.max(60, Math.min(220, val));
    updateReaderSettingsUI();
    renderReaderPages();
    await saveMeta();
  };
  document.getElementById('zoomRange').addEventListener('input', (e) => applyZoom(parseInt(e.target.value, 10)));
  document.getElementById('zoomInBtn').addEventListener('click', () => applyZoom(state.reader.zoom + 20));
  document.getElementById('zoomOutBtn').addEventListener('click', () => applyZoom(state.reader.zoom - 20));

  document.getElementById('readerFullscreenBtn').addEventListener('click', () => {
    const overlay = document.getElementById('readerOverlay');
    if (!document.fullscreenElement) overlay.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  });

  ['mousemove', 'wheel', 'touchstart'].forEach((evt) => {
    document.getElementById('readerOverlay').addEventListener(
      evt,
      () => {
        state.reader.lastActivityAt = Date.now();
      },
      { passive: true }
    );
  });

  // Vertical scroll page tracker
  let vScrollRaf = null;
  readerStage.addEventListener(
    'scroll',
    () => {
      if (!state.reader.isOpen || state.reader.mode !== 'vertical') return;
      state.reader.lastActivityAt = Date.now();
      if (vScrollRaf) return;
      vScrollRaf = requestAnimationFrame(() => {
        vScrollRaf = null;
        const comic = state.comics.find((c) => c.id === state.reader.comicId);
        if (!comic || comic.format === 'PDF') return;
        const midY = readerStage.getBoundingClientRect().top + readerStage.clientHeight * 0.45;
        const imgs = document.querySelectorAll('#readerPagesContainer [data-vpage]');
        let bestIdx = state.reader.pageIndex;
        for (const img of imgs) {
          const r = img.getBoundingClientRect();
          if (r.top <= midY && r.bottom >= midY) {
            bestIdx = parseInt(img.dataset.vpage, 10);
            break;
          }
        }
        if (bestIdx !== state.reader.pageIndex) {
          state.reader.pageIndex = bestIdx;
          comic.currentPage = bestIdx;
          if (bestIdx >= comic.pageCount - 1) comic.completed = true;
          recordReadingTick(comic, 0, 1);
          dbPut('comics', comic);
          document.getElementById('pageScrubber').value = bestIdx;
          document.getElementById('readerPageCounter').textContent = `Página ${bestIdx + 1} de ${comic.pageCount}`;
          document.getElementById('readerProgressPct').textContent = `${Math.round(((bestIdx + 1) / Math.max(1, comic.pageCount)) * 100)}% lido`;
        }
      });
    },
    { passive: true }
  );

  // Keyboard navigation
  window.addEventListener('keydown', (e) => {
    if (!state.reader.isOpen) return;
    state.reader.lastActivityAt = Date.now();
    if (e.key === 'Escape') closeReader();
    else if (e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      stepPage(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepPage(-1);
    } else if (e.key === 'f' || e.key === 'F') document.getElementById('readerFullscreenBtn').click();
    else if (e.key === '+' || e.key === '=') applyZoom(state.reader.zoom + 20);
    else if (e.key === '-') applyZoom(state.reader.zoom - 20);
    else if (e.key === '1') {
      state.reader.mode = 'single';
      updateReaderSettingsUI();
      renderReaderPages();
    } else if (e.key === '2') {
      state.reader.mode = 'double';
      updateReaderSettingsUI();
      renderReaderPages();
    } else if (e.key === '3') {
      state.reader.mode = 'vertical';
      updateReaderSettingsUI();
      renderReaderPages();
    }
  });
}

// Boot
(async function boot() {
  initTheme();
  bindGlobalEvents();
  await initStore();
  renderAll();
})();
