/* =========================================================================
   Vercel Node.js Function: /api/gdrive
   Zero-config public/shared Google Drive folder lister & streaming downloader.
   No Google Cloud account, Client ID, or API Key required!
   ========================================================================= */

const VALID_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/;
const VALID_RK_RE = /^[a-zA-Z0-9_-]{1,120}$/;
const SUPPORTED_EXT_RE = /\.(cbz|cbr|zip|rar|pdf|jpg|jpeg|png|webp|gif|avif)$/i;
const SUPPORTED_MIME_RE = /^(image\/|application\/pdf|application\/zip|application\/x-zip|application\/x-rar|application\/vnd\.rar|application\/x-cb[zr]|application\/vnd\.comicbook)/i;
const SKIP_GOOGLE_APPS_RE = /^application\/vnd\.google-apps\.(document|spreadsheet|presentation|form|drawing|script|site|map|jam|shortcut)/i;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .trim();
}

function parseFilenameFromDisposition(disposition) {
  if (!disposition) return '';
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;\r\n]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {}
  }
  const quotedMatch = disposition.match(/filename="([^"]+)"/i);
  if (quotedMatch) return quotedMatch[1].trim();
  const bareMatch = disposition.match(/filename=([^;\r\n]+)/i);
  if (bareMatch) return bareMatch[1].trim();
  return '';
}

function ensureExtension(name, mimeType) {
  if (SUPPORTED_EXT_RE.test(name)) return name;
  const mime = (mimeType || '').toLowerCase();
  if (mime === 'application/pdf') return `${name}.pdf`;
  if (mime === 'image/jpeg') return `${name}.jpg`;
  if (mime === 'image/png') return `${name}.png`;
  if (mime === 'image/webp') return `${name}.webp`;
  if (mime === 'image/gif') return `${name}.gif`;
  if (mime.includes('rar') || mime.includes('cbr')) return `${name}.cbr`;
  if (mime.includes('zip') || mime.includes('cbz')) return `${name}.cbz`;
  return name;
}

function parseEmbeddedFolderHtml(html) {
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const folderName = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s*-\s*Google Drive$/i, '') : 'Pasta do Google Drive';

  const items = [];
  const seen = new Set();

  // Split by flip-entry blocks to parse each entry accurately
  const blocks = html.split(/<div class="flip-entry"[^>]*id="entry-([^"]+)"/g);
  for (let i = 1; i < blocks.length; i += 2) {
    const id = (blocks[i] || '').trim();
    const body = blocks[i + 1] || '';
    if (!id || seen.has(id)) continue;

    const hrefMatch = body.match(/href="([^"]+)"/);
    const href = hrefMatch ? decodeHtmlEntities(hrefMatch[1]) : '';
    const rkMatch = href.match(/[?&]resourcekey=([a-zA-Z0-9_-]+)/i);
    const resourceKey = rkMatch ? rkMatch[1] : '';

    const mimeMatch = body.match(/drive-thirdparty\.googleusercontent\.com\/\d+\/type\/([^"?]+)/);
    const mimeType = mimeMatch ? decodeURIComponent(mimeMatch[1]) : '';

    const nameMatch = body.match(/class="flip-entry-title">([\s\S]*?)<\/div>/);
    const rawName = nameMatch ? decodeHtmlEntities(nameMatch[1].replace(/<[^>]+>/g, '')) : '';
    if (!rawName) continue;

    const isFolder = href.includes('/folders/') || mimeType === 'application/vnd.google-apps.folder';
    if (!isFolder) {
      if (SKIP_GOOGLE_APPS_RE.test(mimeType)) continue;
      const isSupported =
        SUPPORTED_EXT_RE.test(rawName) ||
        SUPPORTED_MIME_RE.test(mimeType) ||
        mimeType === 'application/octet-stream';
      if (!isSupported) continue;
    }

    seen.add(id);
    items.push({
      id,
      name: isFolder ? rawName : ensureExtension(rawName, mimeType),
      displayName: rawName,
      mimeType,
      isFolder,
      resourceKey
    });
  }

  // Sort folders first, then natural alphabetical order
  items.sort((a, b) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
    return a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });
  });

  return { folderName, items };
}

async function handleList(id, resourceKey) {
  let url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`;
  if (resourceKey) url += `&resourcekey=${encodeURIComponent(resourceKey)}`;
  url += '#list';

  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8' }
  });

  const finalUrl = res.url || '';
  const html = await res.text();

  if (
    res.status === 401 ||
    res.status === 403 ||
    finalUrl.includes('accounts.google.com') ||
    html.includes('accounts.google.com/ServiceLogin') ||
    html.includes('Você precisa de acesso') ||
    html.includes('You need access')
  ) {
    return Response.json(
      {
        error:
          'Esta pasta está privada ("Restrito") no Google Drive. No Google Drive, clique na pasta → Compartilhar → mude Acesso geral para "Qualquer pessoa com o link (Leitor)" e tente novamente.'
      },
      { status: 403 }
    );
  }

  if (res.status === 404 || html.includes('Error 404')) {
    return Response.json(
      { error: 'Pasta não encontrada no Google Drive. Verifique se o link está completo e compartilhado.' },
      { status: 404 }
    );
  }

  const parsed = parseEmbeddedFolderHtml(html);
  return Response.json(parsed, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' }
  });
}

async function handleDownload(id, resourceKey) {
  const buildUrl = (extra = '') => {
    let u = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
    if (resourceKey) u += `&resourcekey=${encodeURIComponent(resourceKey)}`;
    if (extra) u += `&${extra}`;
    return u;
  };

  let res = await fetch(buildUrl(), {
    redirect: 'follow',
    headers: { 'User-Agent': UA }
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  // Handle Google virus-scan interstitial HTML if Google requires a dynamic uuid/confirm token
  if (contentType.includes('text/html')) {
    const html = await res.text();
    if (html.includes('accounts.google.com') || html.includes('ServiceLogin') || res.status === 403) {
      return Response.json(
        {
          error:
            'Este arquivo está privado no Google Drive. Compartilhe a pasta como "Qualquer pessoa com o link (Leitor)" e tente novamente.'
        },
        { status: 403 }
      );
    }
    const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
    const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i);
    if (uuidMatch) {
      const extra = `uuid=${encodeURIComponent(uuidMatch[1])}${confirmMatch ? `&confirm=${encodeURIComponent(confirmMatch[1])}` : ''}`;
      res = await fetch(buildUrl(extra), {
        redirect: 'follow',
        headers: { 'User-Agent': UA }
      });
    } else {
      return Response.json(
        { error: 'O Google Drive não liberou o download direto deste arquivo. Verifique se a pasta está como "Qualquer pessoa com o link".' },
        { status: 403 }
      );
    }
  }

  if (!res.ok || !res.body) {
    return Response.json({ error: `Erro ao baixar arquivo do Google Drive (HTTP ${res.status}).` }, { status: res.status || 502 });
  }

  const outHeaders = new Headers();
  outHeaders.set('Content-Type', res.headers.get('content-type') || 'application/octet-stream');
  const len = res.headers.get('content-length');
  if (len) outHeaders.set('Content-Length', len);
  const disp = res.headers.get('content-disposition');
  if (disp) {
    outHeaders.set('Content-Disposition', disp);
    const fname = parseFilenameFromDisposition(disp);
    if (fname) outHeaders.set('X-Drive-Filename', encodeURIComponent(fname));
  }
  outHeaders.set('Cache-Control', 'no-store');

  // Stream upstream body directly so large comic files (> 4.5 MB) pass through without hitting buffered payload limits!
  return new Response(res.body, {
    status: 200,
    headers: outHeaders
  });
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || 'list';
    const id = (url.searchParams.get('id') || '').trim();
    const rkRaw = (url.searchParams.get('resourcekey') || '').trim();
    const resourceKey = VALID_RK_RE.test(rkRaw) ? rkRaw : '';

    if (!VALID_ID_RE.test(id)) {
      return Response.json({ error: 'Link ou ID do Google Drive inválido.' }, { status: 400 });
    }

    if (action === 'download') {
      return await handleDownload(id, resourceKey);
    }
    return await handleList(id, resourceKey);
  } catch (err) {
    return Response.json(
      { error: `Falha ao comunicar com o Google Drive: ${err?.message || 'erro desconhecido'}` },
      { status: 500 }
    );
  }
}
