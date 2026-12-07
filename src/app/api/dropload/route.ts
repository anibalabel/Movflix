import { NextRequest, NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/db';
import { unpackAllDeanEdwards } from '@/app/api/streamwish/route';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';

const DROPLOAD_HOST_PATTERNS = ['dropload', 'dr0pstream'];
const PARKED_DROPLOAD_HOSTS = new Set(['dropload.io', 'www.dropload.io']);

function isAllowedDropLoadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return DROPLOAD_HOST_PATTERNS.some((kw) => host.includes(kw));
  } catch {
    return false;
  }
}

function extractFilecodeFromUrl(targetUrl: string): string {
  const clean = targetUrl.trim();
  if (!clean) return '';

  const embedHtmlMatch = clean.match(/\/embed-([a-zA-Z0-9_-]+)(?:\.html)?/i);
  if (embedHtmlMatch?.[1]) {
    return embedHtmlMatch[1];
  }

  const pathMatch = clean.match(/\/(?:e|f|v|embed|d)\/([a-zA-Z0-9_-]+)/i);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  try {
    const parsed = new URL(clean);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = (segments[segments.length - 1] || '').replace(/\.html$/i, '');
    if (
      last &&
      !/^(?:e|f|v|embed|d)$/i.test(last) &&
      /^[a-zA-Z0-9_-]+$/.test(last)
    ) {
      return last;
    }
  } catch {
    // ignore
  }

  return '';
}

function normalizeDropLoadEmbedUrl(rawUrl: string, filecode: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return filecode ? `https://dr0pstream.com/e/${filecode}` : '';
  }

  try {
    const parsed = new URL(trimmed);
    const protocol = 'https:';
    const host = PARKED_DROPLOAD_HOSTS.has(parsed.hostname.toLowerCase())
      ? 'dr0pstream.com'
      : parsed.hostname;
    if (filecode) {
      return `${protocol}//${host}/e/${filecode}`;
    }
    parsed.protocol = protocol;
    parsed.hostname = host;
    return parsed.toString();
  } catch {
    return filecode ? `https://dr0pstream.com/e/${filecode}` : trimmed;
  }
}

function extractMediaFromText(text: string): {
  hlsUrl: string | null;
  thumbnail: string | null;
  title: string | null;
} {
  let hlsUrl: string | null = null;
  let thumbnail: string | null = null;
  let title: string | null = null;

  const sourcesMatch = text.match(
    /sources\s*:\s*\[\s*\{[^}]*?file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i
  );
  if (sourcesMatch?.[1]) {
    hlsUrl = sourcesMatch[1];
  }

  if (!hlsUrl) {
    const fileMatch = text.match(
      /file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i
    );
    if (fileMatch?.[1]) {
      hlsUrl = fileMatch[1];
    }
  }

  if (!hlsUrl) {
    const genericM3u8 = text.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i);
    if (genericM3u8?.[0]) {
      hlsUrl = genericM3u8[0];
    }
  }

  const imageMatch =
    text.match(/image\s*:\s*["'](https?:\/\/[^"']+)["']/i) ||
    text.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    text.match(/<img[^>]+src=["'](https?:\/\/[^"']*dropcdn[^"']+)["']/i);
  if (imageMatch?.[1]) {
    thumbnail = imageMatch[1].trim();
  }

  const titleMatch =
    text.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    text.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (titleMatch?.[1]) {
    const cleaned = titleMatch[1].trim();
    if (cleaned && !/^(dropload|dr0pstream)$/i.test(cleaned)) {
      title = cleaned;
    }
  }

  return { hlsUrl, thumbnail, title };
}

async function fetchDropLoadPage(embedUrl: string): Promise<{
  streamingUrl: string | null;
  directUrl: string | null;
  thumbnail: string | null;
  title: string | null;
  finalUrl: string;
}> {
  // No enviar Accept-Language aquí: dr0pstream firma el token `t=` con ese header y luego /api/earnvids/manifest no lo envía
  const res = await fetch(embedUrl, {
    headers: {
      'User-Agent': EARNVIDS_USER_AGENT,
      Referer: `${new URL(embedUrl).origin}/`,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`DropLoad respondió HTTP ${res.status}`);
  }

  const finalUrl = res.url || embedUrl;
  const html = await res.text();

  const unpackedBlocks = unpackAllDeanEdwards(html);
  const textsToScan = [...unpackedBlocks, html];

  let hlsUrl: string | null = null;
  let thumbnail: string | null = null;
  let title: string | null = null;

  for (const block of textsToScan) {
    const extracted = extractMediaFromText(block);
    if (extracted.thumbnail && !thumbnail) {
      thumbnail = extracted.thumbnail;
    }
    if (extracted.title && !title) {
      title = extracted.title;
    }
    if (extracted.hlsUrl && !hlsUrl) {
      hlsUrl = extracted.hlsUrl;
    }
  }

  if (!hlsUrl) {
    return {
      streamingUrl: null,
      directUrl: null,
      thumbnail,
      title,
      finalUrl,
    };
  }

  const referer = `${new URL(finalUrl).origin}/`;
  return {
    // DropLoad CDN (r1.dropcdn.io) valida Referer y User-Agent tanto en .m3u8 como en segmentos .ts
    streamingUrl: buildSignedManifestProxyUrl(hlsUrl, referer),
    directUrl: hlsUrl,
    thumbnail,
    title,
    finalUrl,
  };
}

async function resolveDropLoadUrl(targetUrl?: string, rawFilecode?: string) {
  const filecode =
    (rawFilecode || '').trim() ||
    (targetUrl ? extractFilecodeFromUrl(targetUrl) : '');

  const normalizedTarget = targetUrl
    ? normalizeDropLoadEmbedUrl(targetUrl, filecode)
    : '';
  const primaryEmbed = filecode
    ? `https://dr0pstream.com/e/${filecode}`
    : normalizedTarget;

  const candidateUrls: string[] = [];
  const pushUnique = (u?: string) => {
    const clean = (u || '').trim();
    if (clean && isAllowedDropLoadUrl(clean) && !candidateUrls.includes(clean)) {
      candidateUrls.push(clean);
    }
  };

  pushUnique(normalizedTarget);
  pushUnique(primaryEmbed);
  if (filecode) {
    pushUnique(`https://dr0pstream.com/embed-${filecode}.html`);
    pushUnique(`https://dropload.io/e/${filecode}`);
  }
  pushUnique(targetUrl);

  let streamingUrl: string | null = null;
  let directUrl: string | null = null;
  let thumbnail: string | null = null;
  let title: string | null = null;
  let usedEmbed = primaryEmbed;

  for (const candidate of candidateUrls) {
    try {
      const res = await fetchDropLoadPage(candidate);
      if (res.thumbnail && !thumbnail) {
        thumbnail = res.thumbnail;
      }
      if (res.title && !title) {
        title = res.title;
      }
      if (res.streamingUrl) {
        streamingUrl = res.streamingUrl;
        directUrl = res.directUrl;
        usedEmbed = res.finalUrl || candidate;
        break;
      }
    } catch {
      // Continuar con el siguiente dominio o formato espejo
    }
  }

  return {
    filecode: filecode || null,
    embed_url: usedEmbed,
    streaming_url: streamingUrl,
    ...(directUrl ? { direct_url: directUrl } : {}),
    thumbnail,
    title,
    fallback_embed: primaryEmbed || usedEmbed,
  };
}

async function handleDropLoadRequest(
  request: NextRequest,
  getParams: () => Promise<{ rawUrl: string; filecode: string }>
) {
  const sessionUser = getSessionUserFromRequest(request);
  if (!sessionUser || !sessionUser.id) {
    return NextResponse.json(
      {
        success: false,
        requiresAuth: true,
        error:
          'Debes iniciar sesión con tu cuenta para reproducir servidores en Stream Directo (Sin Anuncios).',
      },
      { status: 401 }
    );
  }

  try {
    const { rawUrl, filecode } = await getParams();

    if (!rawUrl && !filecode) {
      return NextResponse.json(
        { success: false, error: 'Se requiere el parámetro url o filecode' },
        { status: 400 }
      );
    }

    const result = await resolveDropLoadUrl(rawUrl, filecode);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in /api/dropload:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer el stream de DropLoad',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleDropLoadRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      rawUrl: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
    };
  });
}

export async function POST(request: NextRequest) {
  return handleDropLoadRequest(request, async () => {
    const body = await request.json();
    return {
      rawUrl: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
    };
  });
}
