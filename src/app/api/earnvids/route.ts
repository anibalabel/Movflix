import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedForStreamExtractor } from '@/lib/db';
import { unpackAllDeanEdwards } from '@/app/api/streamwish/route';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';
import {
  isReachableUrl,
  isHlsStreamHealthy,
  isTrackingSpaPage,
  fetchTrackingSpaStream,
} from '@/lib/spa-stream-extractor';

function extractEarnVidsStreamAndMeta(
  source: string,
  originUrl: string
): {
  hls4Url: string | null;
  hls3Url: string | null;
  fallbackUrl: string | null;
  thumbnail: string | null;
} {
  let hls4Url: string | null = null;
  let hls3Url: string | null = null;
  let fallbackUrl: string | null = null;
  let thumbnail: string | null = null;

  // Normalizar barras escapadas (`https:\/\/...`) presentes en respuestas JSON/ofuscadas
  const normalized = source.replace(/\\\//g, '/');

  // EarnVids / VidHide entrega las fuentes en un objeto `links`:
  //   hls4: "/stream/<token>/.../master.m3u8" -> NO tiene bloqueo por ASN/IP, pero le falta cabecera CORS.
  //         Sus segmentos reales en index-v1-a1.m3u8 apuntan a tiktokcdn.com con CORS `*`.
  //         Al servir los manifiestos vía /api/earnvids/manifest, hls.js reproduce directo sin bloqueo por ASN.
  //   hls2: "https://<cdn>/hls2/.../master.m3u8?t=...&asn=..." -> Firmado al ASN del servidor (403 en el cliente).
  const embedOrigin = (() => {
    try {
      return new URL(originUrl).origin;
    } catch {
      return '';
    }
  })();
  const isCrossOrigin = (candidate: string) => {
    try {
      return new URL(candidate).origin !== embedOrigin;
    } catch {
      return false;
    }
  };

  const hls4Match = normalized.match(
    /["']?hls4["']?\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i
  );
  if (hls4Match?.[1]) {
    try {
      hls4Url = new URL(hls4Match[1], originUrl).toString();
    } catch {
      hls4Url = null;
    }
  }

  const hls3Match = normalized.match(
    /["']?hls3["']?\s*:\s*["'](https?:\/\/[^"']+(?:\.m3u8|\.txt)[^"']*)["']/i
  );
  if (hls3Match?.[1]) {
    hls3Url = hls3Match[1];
  }

  const fileM3u8Match = normalized.match(
    /file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i
  );
  const hls2Match = normalized.match(
    /["']?hls2["']?\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i
  );
  const genericM3u8Match = normalized.match(
    /(https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*)/i
  );

  if (fileM3u8Match?.[1] && isCrossOrigin(fileM3u8Match[1])) {
    fallbackUrl = fileM3u8Match[1];
  } else if (hls2Match?.[1] && isCrossOrigin(hls2Match[1])) {
    fallbackUrl = hls2Match[1];
  } else if (genericM3u8Match?.[1] && isCrossOrigin(genericM3u8Match[1])) {
    fallbackUrl = genericM3u8Match[1];
  }

  // Extraer miniatura / póster
  const imgMatch = normalized.match(
    /(?:image|poster)\s*:\s*["'](https?:\/\/[^"']+)["']/i
  );
  if (imgMatch?.[1]) {
    thumbnail = imgMatch[1];
  }

  return { hls4Url, hls3Url, fallbackUrl, thumbnail };
}

async function fetchEarnVidsFromUrl(embedUrl: string): Promise<{
  streamingUrl: string | null;
  thumbnail: string | null;
  status: number;
  finalUrl: string;
}> {
  const uri = new URL(embedUrl);

  const response = await fetch(embedUrl, {
    method: 'GET',
    headers: {
      'User-Agent': EARNVIDS_USER_AGENT,
      Referer: `${uri.origin}/`,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    return {
      streamingUrl: null,
      thumbnail: null,
      status: response.status,
      finalUrl: response.url || embedUrl,
    };
  }

  const html = await response.text();
  const resolvedOrigin = response.url || embedUrl;

  const blocksToScan = [...unpackAllDeanEdwards(html), html];
  let hls4Url: string | null = null;
  let hls3Url: string | null = null;
  let fallbackUrl: string | null = null;
  let thumbnail: string | null = null;

  for (const block of blocksToScan) {
    const extracted = extractEarnVidsStreamAndMeta(block, resolvedOrigin);
    if (extracted.thumbnail && !thumbnail) {
      thumbnail = extracted.thumbnail;
    }
    if (extracted.hls4Url && !hls4Url) {
      hls4Url = extracted.hls4Url;
    }
    if (extracted.hls3Url && !hls3Url) {
      hls3Url = extracted.hls3Url;
    }
    if (extracted.fallbackUrl && !fallbackUrl) {
      fallbackUrl = extracted.fallbackUrl;
    }
    if (hls4Url && hls3Url && fallbackUrl) break;
  }

  let streamingUrl: string | null = null;
  if (hls4Url && (await isHlsStreamHealthy(hls4Url, resolvedOrigin))) {
    const embedHostOrigin = new URL(resolvedOrigin).origin;
    const hls4Origin = new URL(hls4Url).origin;
    if (hls4Origin !== embedHostOrigin) {
      streamingUrl = hls4Url;
    } else {
      streamingUrl = buildSignedManifestProxyUrl(hls4Url, resolvedOrigin);
    }
  }

  if (!streamingUrl) {
    // Priorizar hls3 (sin límite sp=500) frente a hls2 (acek-cdn.com con throttling)
    const backupCandidates = [hls3Url, fallbackUrl].filter(
      (u): u is string => Boolean(u)
    );
    for (const candidate of backupCandidates) {
      if (
        candidate.startsWith('https://') &&
        (await isReachableUrl(candidate, resolvedOrigin))
      ) {
        // hls2/hls3 van ligados al ASN o al Origin de morencius: servirlos por /api/earnvids/manifest evita 403/CORS
        streamingUrl = buildSignedManifestProxyUrl(candidate, resolvedOrigin);
        break;
      }
    }
  }

  if (
    !streamingUrl &&
    !hls4Url &&
    !hls3Url &&
    !fallbackUrl &&
    isTrackingSpaPage(resolvedOrigin, html)
  ) {
    const spaResult = await fetchTrackingSpaStream(resolvedOrigin);
    if (spaResult.thumbnail && !thumbnail) {
      thumbnail = spaResult.thumbnail;
    }
    if (spaResult.streamingUrl) {
      streamingUrl = spaResult.streamingUrl;
    }
  }

  return {
    streamingUrl,
    thumbnail,
    status: response.status,
    finalUrl: resolvedOrigin,
  };
}

async function resolveEarnVidsUrl(
  targetUrl?: string,
  rawFilecode?: string
) {
  let filecode = (rawFilecode || '').trim();
  if (filecode.toLowerCase() === 'embed') {
    filecode = '';
  }

  if (!filecode && targetUrl) {
    const pathMatch = targetUrl.match(/\/(?:embed|e|v|d)\/([a-zA-Z0-9_-]+)/i);
    if (pathMatch && pathMatch[1] && pathMatch[1].toLowerCase() !== 'embed') {
      filecode = pathMatch[1];
    } else {
      try {
        const parsed = new URL(targetUrl.trim());
        const segments = parsed.pathname.split('/').filter(Boolean);
        const last = segments[segments.length - 1];
        if (last && last.toLowerCase() !== 'embed' && last.toLowerCase() !== 'e') {
          filecode = last;
        }
      } catch {
        // ignore
      }
    }
  }

  const cleanTargetUrl = (targetUrl || '').trim();
  const isVidHighTarget = /^https?:\/\/[^/]*vidhigh/i.test(cleanTargetUrl);

  const primaryEmbed = isVidHighTarget
    ? cleanTargetUrl
    : filecode
      ? `https://morencius.com/embed/${filecode}`
      : cleanTargetUrl;

  // Lista ordenada de espejos para tolerar bloqueos por IP o caídas de un dominio concreto
  const candidateUrls: string[] = [];
  const pushUnique = (u?: string) => {
    const clean = (u || '').trim();
    if (clean && !candidateUrls.includes(clean)) {
      candidateUrls.push(clean);
    }
  };

  if (isVidHighTarget) {
    pushUnique(cleanTargetUrl);
    if (filecode) {
      pushUnique(`https://vidhigh-player.com/${filecode}`);
      pushUnique(`https://vidhigh-embed.com/${filecode}`);
      pushUnique(`https://vidhigh-stream.com/${filecode}`);
    }
  } else {
    pushUnique(primaryEmbed);
    pushUnique(cleanTargetUrl);
    if (filecode) {
      pushUnique(`https://smoothpre.com/embed/${filecode}`);
      pushUnique(`https://callistanise.com/embed/${filecode}`);
      pushUnique(`https://vidhigh-player.com/${filecode}`);
    }
  }

  let streamingUrl: string | null = null;
  let thumbnail: string | null = null;
  let usedEmbed = primaryEmbed;
  const attempts: Array<{ url: string; status: number }> = [];

  for (const candidate of candidateUrls) {
    try {
      const res = await fetchEarnVidsFromUrl(candidate);
      attempts.push({ url: candidate, status: res.status });
      if (res.thumbnail && !thumbnail) {
        thumbnail = res.thumbnail;
      }
      if (res.streamingUrl) {
        streamingUrl = res.streamingUrl;
        usedEmbed = res.finalUrl || candidate;
        break;
      }
    } catch {
      attempts.push({ url: candidate, status: 0 });
    }
  }

  return {
    filecode: filecode || null,
    embed_url: usedEmbed,
    streaming_url: streamingUrl,
    thumbnail,
    fallback_embed: streamingUrl ? usedEmbed : primaryEmbed || usedEmbed,
    ...(streamingUrl ? {} : { attempts }),
  };
}

async function handleEarnVidsRequest(
  request: NextRequest,
  getParams: () => Promise<{ rawUrl: string; filecode: string }>
) {
  if (!isAuthorizedForStreamExtractor(request)) {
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

    const result = await resolveEarnVidsUrl(rawUrl, filecode);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in /api/earnvids:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer stream de EarnVids',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleEarnVidsRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      rawUrl: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
    };
  });
}

export async function POST(request: NextRequest) {
  return handleEarnVidsRequest(request, async () => {
    const body = await request.json();
    return {
      rawUrl: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
    };
  });
}
