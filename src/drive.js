/* =========================================================================
   PANELS HQ — Google Drive Cloud Browser (REST API v3 + GIS OAuth 2.0)
   Supports browsing private Drive folders (OAuth Client ID) or shared
   public folders (API Key + Folder Link), with deep recursive subfolder scan.
   ========================================================================= */

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SUPPORTED_EXT_RE = /\.(cbz|cbr|zip|rar|pdf|jpg|jpeg|png|webp|gif|avif)$/i;

const STORAGE_KEY_CLIENT_ID = 'panels-hq-gdrive-client-id';
const STORAGE_KEY_API_KEY = 'panels-hq-gdrive-api-key';

let gisScriptPromise = null;
let accessToken = null;
let tokenExpiresAt = 0;

export function getSavedDriveConfig() {
  let clientId = '';
  let apiKey = '';
  try {
    clientId = localStorage.getItem(STORAGE_KEY_CLIENT_ID) || import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
    apiKey = localStorage.getItem(STORAGE_KEY_API_KEY) || import.meta.env.VITE_GOOGLE_API_KEY || '';
  } catch {}
  return { clientId: clientId.trim(), apiKey: apiKey.trim() };
}

export function saveDriveConfig({ clientId, apiKey }) {
  try {
    if (clientId !== undefined) localStorage.setItem(STORAGE_KEY_CLIENT_ID, clientId.trim());
    if (apiKey !== undefined) localStorage.setItem(STORAGE_KEY_API_KEY, apiKey.trim());
  } catch {}
}

export function isDriveSignedIn() {
  return Boolean(accessToken && Date.now() < tokenExpiresAt - 15000);
}

export function signOutDrive() {
  if (accessToken && window.google?.accounts?.oauth2) {
    try {
      window.google.accounts.oauth2.revoke(accessToken);
    } catch {}
  }
  accessToken = null;
  tokenExpiresAt = 0;
}

export function extractDriveFolderId(input) {
  const raw = (input || '').trim();
  if (!raw) return '';
  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) return idMatch[1];
  if (/^[a-zA-Z0-9_-]{15,}$/.test(raw)) return raw;
  return '';
}

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisScriptPromise) return gisScriptPromise;
  gisScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Não foi possível carregar o login do Google (verifique sua conexão).'));
    document.head.appendChild(script);
  });
  return gisScriptPromise;
}

export async function signInWithGoogleDrive(clientId) {
  const cleanId = (clientId || '').trim();
  if (!cleanId) {
    throw new Error('Informe o Google OAuth Client ID para conectar sua conta Google Drive.');
  }
  await loadGoogleIdentityScript();
  return new Promise((resolve, reject) => {
    try {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: cleanId,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        callback: (resp) => {
          if (resp.error) {
            reject(new Error(resp.error_description || resp.error));
            return;
          }
          accessToken = resp.access_token;
          tokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3500) * 1000;
          resolve(accessToken);
        }
      });
      tokenClient.requestAccessToken({ prompt: isDriveSignedIn() ? '' : 'consent' });
    } catch (err) {
      reject(err);
    }
  });
}

async function driveFetch(path, { apiKey = '', responseType = 'json' } = {}) {
  const headers = {};
  let url = `${DRIVE_API_BASE}${path}`;
  if (isDriveSignedIn()) {
    headers.Authorization = `Bearer ${accessToken}`;
  } else if (apiKey) {
    url += (url.includes('?') ? '&' : '?') + `key=${encodeURIComponent(apiKey)}`;
  } else {
    throw new Error('Conecte sua conta Google Drive ou informe uma Google API Key para pastas públicas.');
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    let detail = `Erro HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) detail = errJson.error.message;
    } catch {}
    if (res.status === 401) {
      accessToken = null;
      tokenExpiresAt = 0;
      throw new Error('Sessão do Google Drive expirou. Clique em "Conectar Google Drive" novamente.');
    }
    throw new Error(detail);
  }
  return responseType === 'arrayBuffer' ? res.arrayBuffer() : res.json();
}

export async function listDriveFolder(folderId = 'root', { sharedWithMe = false, apiKey = '' } = {}) {
  const items = [];
  let pageToken = '';

  const q = sharedWithMe
    ? 'sharedWithMe = true and trashed = false'
    : `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`;

  do {
    const params = new URLSearchParams({
      q,
      pageSize: '200',
      orderBy: 'folder,name_natural',
      fields: 'nextPageToken,files(id,name,mimeType,size)',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true'
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await driveFetch(`/files?${params.toString()}`, { apiKey });
    for (const f of data.files || []) {
      const isFolder = f.mimeType === FOLDER_MIME;
      if (isFolder || SUPPORTED_EXT_RE.test(f.name || '')) {
        items.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          size: Number(f.size) || 0,
          isFolder
        });
      }
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return items;
}

/**
 * Recursively walks a Google Drive folder and all nested subfolders, collecting
 * every supported comic/image file together with its relative folder path.
 */
export async function collectDriveFolderFilesRecursive(folderId, basePath = '', { apiKey = '', onProgress = () => {} } = {}) {
  const collected = [];
  const queue = [{ id: folderId, path: basePath }];
  let foldersVisited = 0;

  while (queue.length > 0) {
    const current = queue.shift();
    foldersVisited++;
    onProgress({ foldersVisited, filesFound: collected.length, currentPath: current.path || 'Pasta selecionada' });

    const children = await listDriveFolder(current.id, { apiKey });
    for (const child of children) {
      const relPath = current.path ? `${current.path}/${child.name}` : child.name;
      if (child.isFolder) {
        queue.push({ id: child.id, path: relPath });
      } else {
        collected.push({ ...child, relativePath: relPath });
      }
    }
  }

  return collected;
}

export async function downloadDriveFileAsEntry(driveFile, { apiKey = '' } = {}) {
  const buf = await driveFetch(`/files/${encodeURIComponent(driveFile.id)}?alt=media&supportsAllDrives=true`, {
    apiKey,
    responseType: 'arrayBuffer'
  });
  const file = new File([buf], driveFile.name, { type: driveFile.mimeType || 'application/octet-stream' });
  return {
    file,
    relativePath: driveFile.relativePath || driveFile.name
  };
}
