import { NextRequest, NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/db';
import { unpackAllDeanEdwards } from '@/app/api/streamwish/route';
import {
  buildSignedManifestProxyUrl,
  buildSignedProxyUrl,
  isAllowedHttpsUrl,
} from '@/lib/earnvids-manifest';
import { STREAM_PROXY_USER_AGENT } from '@/lib/stream-proxy';

const MIXDROP_ALLOWED_HOSTS = [
  'mixdrop',
  'mxdrop',
  'mdy48tn97',
  'mdfx9dc8n',
  'mdzsmutpcvykb',
];

function isAllowedMixdropUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return MIXDROP_ALLOWED_HOSTS.some((kw) => host.includes(kw));
  } catch {
    return false;
  }
}

function normalizeProtocolUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function extractMixdropFromSource(source: string): {
  mediaUrl: string | null;
  thumbnail: string | null;
  decodedReferer: string | null;
} {
  let mediaUrl: string | null = null;
  let thumbnail: string | null = null;
  let decodedReferer: string | null = null;

  const wurlMatch = source.match(
    /MDCore\.wurl\s*=\s*["']([^"']+)["']/i
  );
  const furlMatch = source.match(
    /MDCore\.furl\s*=\s*["']([^"']+)["']/i
  );
  const mxContentMatch = source.match(
    /["']((?:https?:)?\/\/[^"']*mxcontent\.net\/(?:v2|stream|files)\/[^"']+\.(?:mp4|m3u8)[^"']*)["']/i
  );

  for (const rawCandidate of [
    wurlMatch?.[1],
    furlMatch?.[1],
    mxContentMatch?.[1],
  ]) {
    if (!rawCandidate) continue;
    const normalized = normalizeProtocolUrl(rawCandidate);
    if (normalized) {
      mediaUrl = normalized;
      break;
    }
  }

  const posterMatch = source.match(
    /MDCore\.poster\s*=\s*["']([^"']+)["']/i
  );
  if (posterMatch?.[1]) {
    thumbnail = normalizeProtocolUrl(posterMatch[1]);
  }

  const refMatch = source.match(
    /MDCore\.referrer\s*=\s*["']([^"']+)["']/i
  );
  if (refMatch?.[1]) {
    try {
      const candidate = decodeURIComponent(refMatch[1].trim());
      if (/^https?:\/\//i.test(candidate)) {
        decodedReferer = candidate;
      }
    } catch {
      // ignore malformed URI encoding
    }
  }

  return { mediaUrl, thumbnail, decodedReferer };
}

async function probeWorkingMixdropReferer(
  mediaUrl: string,
  referers: Array<string | null | undefined>
): Promise<string | null> {
  if (!isAllowedHttpsUrl(mediaUrl)) return null;

  const uniqueReferers: string[] = [];
  for (const r of referers) {
    const clean = (r || '').trim();
    if (clean && isAllowedHttpsUrl(clean) && !uniqueReferers.includes(clean)) {
      uniqueReferers.push(clean);
    }
  }

  for (const ref of uniqueReferers) {
    try {
      const res = await fetch(mediaUrl, {
        method: 'GET',
        headers: {
          'User-Agent': STREAM_PROXY_USER_AGENT,
          Referer: ref,
          Range: 'bytes=0-1',
          Accept: '*/*',
        },
        redirect: 'follow',
        cache: 'no-store',
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      res.body?.cancel().catch(() => {});
      if (
        res.ok &&
        !contentType.includes('text/html') &&
        !contentType.includes('application/json')
      ) {
        return ref;
      }
    } catch {
      // Try next candidate referer
    }
  }

  return null;
}

async function fetchMixdropPage(embedUrl: string): Promise<{
  streamingUrl: string | null;
  directUrl: string | null;
  thumbnail: string | null;
  finalUrl: string;
}> {
  const parsed = new URL(embedUrl);
  const response = await fetch(embedUrl, {
    method: 'GET',
    headers: {
      'User-Agent': STREAM_PROXY_USER_AGENT,
      Referer: `${parsed.origin}/`,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    },
    redirect: 'follow',
    cache: 'no-store',
  });

  const finalUrl = response.url || embedUrl;
  if (!response.ok) {
    return { streamingUrl: null, directUrl: null, thumbnail: null, finalUrl };
  }

  const html = await response.text();
  let { mediaUrl, thumbnail, decodedReferer } = extractMixdropFromSource(html);

  if (!mediaUrl) {
    for (const unpacked of unpackAllDeanEdwards(html)) {
      const extracted = extractMixdropFromSource(unpacked);
      if (extracted.thumbnail && !thumbnail) {
        thumbnail = extracted.thumbnail;
      }
      if (extracted.decodedReferer && !decodedReferer) {
        decodedReferer = extracted.decodedReferer;
      }
      if (extracted.mediaUrl) {
        mediaUrl = extracted.mediaUrl;
        break;
      }
    }
  }

  if (!mediaUrl) {
    return { streamingUrl: null, directUrl: null, thumbnail, finalUrl };
  }

  const finalOriginReferer = `${new URL(finalUrl).origin}/`;
  const embedOriginReferer = `${parsed.origin}/`;

  const isHls = /\.m3u8(\?|$)/i.test(mediaUrl);
  if (isHls) {
    return {
      streamingUrl: buildSignedManifestProxyUrl(mediaUrl, finalOriginReferer),
      directUrl: mediaUrl,
      thumbnail,
      finalUrl,
    };
  }

  const workingReferer = await probeWorkingMixdropReferer(mediaUrl, [
    finalOriginReferer,
    decodedReferer,
    embedOriginReferer,
  ]);

  if (!workingReferer) {
    return { streamingUrl: null, directUrl: mediaUrl, thumbnail, finalUrl };
  }

  return {
    streamingUrl: buildSignedProxyUrl(
      '/api/mixdrop/stream',
      mediaUrl,
      workingReferer,
      21600
    ),
    directUrl: mediaUrl,
    thumbnail,
    finalUrl,
  };
}

async function resolveMixdropUrl(targetUrl?: string, rawFilecode?: string) {
  let filecode = (rawFilecode || '').trim();

  if (!filecode && targetUrl) {
    const match = targetUrl.match(/\/(?:e|f|v|embed|d)\/([a-zA-Z0-9_-]+)/i);
    if (match?.[1]) {
      filecode = match[1];
    }
  }

  const normalizedTarget = targetUrl
    ? targetUrl.trim().replace(/\/f\/([^/?#]+)/i, '/e/$1')
    : '';
  const primaryEmbed = filecode
    ? `https://mixdrop.ps/e/${filecode}`
    : normalizedTarget;

  const candidateUrls: string[] = [];
  const pushUnique = (u?: string) => {
    const clean = (u || '').trim();
    if (clean && isAllowedMixdropUrl(clean) && !candidateUrls.includes(clean)) {
      candidateUrls.push(clean);
    }
  };

  pushUnique(normalizedTarget);
  pushUnique(primaryEmbed);
  if (filecode) {
    pushUnique(`https://mxdrop.click/e/${filecode}`);
    pushUnique(`https://mixdrop.ag/e/${filecode}`);
    pushUnique(`https://mixdrop.sb/e/${filecode}`);
  }

  let streamingUrl: string | null = null;
  let directUrl: string | null = null;
  let thumbnail: string | null = null;
  let usedEmbed = primaryEmbed;

  for (const candidate of candidateUrls) {
    try {
      const res = await fetchMixdropPage(candidate);
      if (res.thumbnail && !thumbnail) {
        thumbnail = res.thumbnail;
      }
      if (res.streamingUrl) {
        streamingUrl = res.streamingUrl;
        directUrl = res.directUrl;
        usedEmbed = res.finalUrl || candidate;
        break;
      }
    } catch {
      // Continuar con el siguiente dominio espejo
    }
  }

  return {
    filecode: filecode || null,
    embed_url: usedEmbed,
    streaming_url: streamingUrl,
    ...(directUrl ? { direct_url: directUrl } : {}),
    thumbnail,
    fallback_embed: primaryEmbed || usedEmbed,
  };
}

async function handleMixdropRequest(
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

    const result = await resolveMixdropUrl(rawUrl, filecode);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in /api/mixdrop:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer el stream de MixDrop',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleMixdropRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      rawUrl: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
    };
  });
}

export async function POST(request: NextRequest) {
  return handleMixdropRequest(request, async () => {
    const body = await request.json();
    return {
      rawUrl: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
    };
  });
}
