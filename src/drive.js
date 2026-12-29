/* =========================================================================
   PANELS HQ — Zero-Config Google Drive Link Importer
   Uses /api/gdrive on Vercel so users simply paste a shared Google Drive
   folder or file link — NO Google Cloud account, Client ID, or API Key!
   ========================================================================= */

const LAST_LINK_KEY = 'panels-hq-last-gdrive-link';

export function getSavedDriveLink() {
  try {
    return localStorage.getItem(LAST_LINK_KEY) || '';
  } catch {
    return '';
  }
}

export function saveDriveLink(url) {
  try {
    localStorage.setItem(LAST_LINK_KEY, (url || '').trim());
  } catch {}
}

/**
 * Parses any Google Drive folder or file link and detects whether it is a folder or single file.
 */
export function parseDriveLink(input) {
  const raw = (input || '').trim();
  if (!raw) return null;

  const rkMatch = raw.match(/[?&]resourcekey=([a-zA-Z0-9_-]+)/i);
  const resourceKey = rkMatch ? rkMatch[1] : '';

  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) {
    return { kind: 'folder', id: folderMatch[1], resourceKey };
  }

  const fileMatch = raw.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) {
    return { kind: 'file', id: fileMatch[1], resourceKey };
  }

  const idMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    const kind = raw.includes('folder') ? 'folder' : 'file';
    return { kind, id: idMatch[1], resourceKey };
  }

  if (/^[a-zA-Z0-9_-]{15,}$/.test(raw)) {
    return { kind: 'folder', id: raw, resourceKey };
  }

  return null;
}

export async function listPublicDriveFolder(folderId, resourceKey = '') {
  const params = new URLSearchParams({ action: 'list', id: folderId });
  if (resourceKey) params.set('resourcekey', resourceKey);

  const res = await fetch(`/api/gdrive?${params.toString()}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erro ao acessar pasta no Google Drive (HTTP ${res.status}).`);
  }
  return data; // { folderName, items }
}

/**
 * Recursively scans a shared Google Drive folder and all nested subfolders.
 */
export async function collectPublicDriveFolderRecursive(folderId, basePath = '', resourceKey = '', onProgress = () => {}) {
  const collected = [];
  const queue = [{ id: folderId, path: basePath, resourceKey }];
  let foldersVisited = 0;

  while (queue.length > 0) {
    const current = queue.shift();
    foldersVisited++;
    onProgress({
      foldersVisited,
      filesFound: collected.length,
      currentPath: current.path || 'Pasta selecionada'
    });

    const { folderName, items } = await listPublicDriveFolder(current.id, current.resourceKey);
    const effectivePath = current.path || folderName || 'Google Drive';

    for (const child of items || []) {
      const relPath = effectivePath ? `${effectivePath}/${child.name}` : child.name;
      if (child.isFolder) {
        queue.push({ id: child.id, path: relPath, resourceKey: child.resourceKey || '' });
      } else {
        collected.push({ ...child, relativePath: relPath });
      }
    }
  }

  return collected;
}

export async function downloadPublicDriveFile(driveFile) {
  const params = new URLSearchParams({ action: 'download', id: driveFile.id });
  if (driveFile.resourceKey) params.set('resourcekey', driveFile.resourceKey);

  const res = await fetch(`/api/gdrive?${params.toString()}`);
  if (!res.ok) {
    let msg = `Erro ao baixar "${driveFile.name || driveFile.id}" (HTTP ${res.status}).`;
    try {
      const errJson = await res.json();
      if (errJson.error) msg = errJson.error;
    } catch {}
    throw new Error(msg);
  }

  const headerNameRaw = res.headers.get('X-Drive-Filename');
  let finalName = driveFile.name || 'hq-drive.cbz';
  if (headerNameRaw) {
    try {
      finalName = decodeURIComponent(headerNameRaw);
    } catch {}
  }

  const buf = await res.arrayBuffer();
  const mime = res.headers.get('content-type') || driveFile.mimeType || 'application/octet-stream';
  const file = new File([buf], finalName, { type: mime });

  const relDir = driveFile.relativePath && driveFile.relativePath.includes('/')
    ? driveFile.relativePath.split('/').slice(0, -1).join('/')
    : '';

  return {
    file,
    relativePath: relDir ? `${relDir}/${finalName}` : finalName
  };
}
