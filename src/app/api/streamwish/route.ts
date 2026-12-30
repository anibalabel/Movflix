import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedForStreamExtractor } from '@/lib/db';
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

const BROWSER_USER_AGENT = EARNVIDS_USER_AGENT;

function decodeDeanEdwardsMatch(
  rawPayload: string,
  radix: number,
  countInput: number,
  rawSymtab: string
): string {
  let payload = rawPayload.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  let count = countInput;
  const symtab = rawSymtab.split('|');

  const encodeBase = (num: number, base: number): string => {
    if (base <= 36) return num.toString(base);
    const chars =
      '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let out = '';
    let n = num;
    do {
      out = chars[n % base] + out;
      n = Math.floor(n / base);
    } while (n > 0);
    return out;
  };

  while (count--) {
    if (symtab[count]) {
      const token = encodeBase(count, radix);
      payload = payload.replace(new RegExp(`\\b${token}\\b`, 'g'), symtab[count]);
    }
  }

  return payload;
}

/**
 * Desempaqueta todos los bloques ofuscados con Dean Edwards Packer presentes en el HTML
 * (soporta variantes con o sin argumentos finales `,0,{}`).
 */
export function unpackAllDeanEdwards(html: string): string[] {
  const packedRegex =
    /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)(?:\s*,\s*\d+\s*,\s*\{\s*\})?\s*\)\s*\)/gi;
  const results: string[] = [];
  for (const match of html.matchAll(packedRegex)) {
    results.push(
      decodeDeanEdwardsMatch(
        match[1],
        parseInt(match[2], 10),
        parseInt(match[3], 10),
        match[4]
      )
    );
  }
  return results;
}

/**
 * Desempaqueta el primer bloque ofuscado con Dean Edwards Packer.
 * Funciona 100% en puro JavaScript (compatible con Cloudflare Workers donde eval() está bloqueado).
 */
export function unpackDeanEdwards(html: string): string | null {
  const unpacked = unpackAllDeanEdwards(html);
  return unpacked[0] ?? null;
}

function extractM3u8AndMetaFromSource(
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

  const normalized = source.replace(/\\\//g, '/');

  // 1. hls4 puede venir relativo (/stream/.../master.m3u8) o absoluto; no está bloqueado por ASN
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

  const hls2Match = normalized.match(
    /["']?hls2["']?\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i
  );
  const fileMatch = normalized.match(
    /file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i
  );
  const genericM3u8Match = normalized.match(
    /(https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*)/i
  );

  const rawFallback =
    hls2Match?.[1] || fileMatch?.[1] || genericM3u8Match?.[1] || null;

  if (rawFallback) {
    fallbackUrl = rawFallback;
  } else {
    const relMatch = normalized.match(/["'](\/[^"']+\.m3u8[^"']*)["']/i);
    if (relMatch?.[1]) {
      try {
        fallbackUrl = new URL(relMatch[1], originUrl).toString();
      } catch {
        fallbackUrl = null;
      }
    }
  }

  // Extraer imagen/poster del reproductor si existe (`image: "https://..."`)
  const imgMatch = normalized.match(
    /(?:image|poster)\s*:\s*["'](https?:\/\/[^"']+)["']/i
  );
  if (imgMatch?.[1]) {
    thumbnail = imgMatch[1];
  }

  return { hls4Url, hls3Url, fallbackUrl, thumbnail };
}

async function fetchAndExtractFromEmbedUrl(embedUrl: string) {
  const parsedOrigin = new URL(embedUrl);
  const response = await fetch(embedUrl, {
    method: 'GET',
    headers: {
      'User-Agent': BROWSER_USER_AGENT,
      Referer: `${parsedOrigin.origin}/`,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    },
    cache: 'no-store',
  });

  const finalUrl = response.url || embedUrl;
  if (!response.ok) {
    return { streamingUrl: null, thumbnail: null, finalUrl };
  }

  const html = await response.text();
  const blocksToScan = [...unpackAllDeanEdwards(html), html];

  let hls4Url: string | null = null;
  let hls3Url: string | null = null;
  let fallbackUrl: string | null = null;
  let thumbnail: string | null = null;

  for (const block of blocksToScan) {
    const extracted = extractM3u8AndMetaFromSource(block, finalUrl);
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
  if (hls4Url && (await isHlsStreamHealthy(hls4Url, finalUrl))) {
    const embedHostOrigin = new URL(finalUrl).origin;
    const hls4Origin = new URL(hls4Url).origin;
    if (hls4Origin !== embedHostOrigin) {
      streamingUrl = hls4Url;
    } else {
      streamingUrl = buildSignedManifestProxyUrl(hls4Url, finalUrl);
    }
  }

  if (!streamingUrl) {
    const backupCandidates = [hls3Url, fallbackUrl].filter(
      (u): u is string => Boolean(u)
    );
    for (const candidate of backupCandidates) {
      if (
        candidate.startsWith('https://') &&
        (await isReachableUrl(candidate, finalUrl))
      ) {
        streamingUrl = buildSignedManifestProxyUrl(candidate, finalUrl);
        break;
      }
    }
  }

  if (
    !streamingUrl &&
    !hls4Url &&
    !hls3Url &&
    !fallbackUrl &&
    isTrackingSpaPage(finalUrl, html)
  ) {
    const spaResult = await fetchTrackingSpaStream(finalUrl);
    if (spaResult.thumbnail && !thumbnail) {
      thumbnail = spaResult.thumbnail;
    }
    if (spaResult.streamingUrl) {
      streamingUrl = spaResult.streamingUrl;
    }
  }

  return { streamingUrl, thumbnail, finalUrl };
}

export async function resolveStreamWishUrl(
  targetUrl?: string,
  rawFilecode?: string
) {
  let filecode = (rawFilecode || '').trim();
  const cleanTargetUrl = (targetUrl || '').trim();
  const isFileSunnyTarget = /^https?:\/\/[^/]*filesunny/i.test(cleanTargetUrl);

  if (!filecode && cleanTargetUrl) {
    const match = cleanTargetUrl.match(/\/(?:e|v|f|d|embed)\/([a-zA-Z0-9_-]+)/i);
    if (match?.[1]) {
      filecode = match[1];
    } else {
      try {
        const segments = new URL(cleanTargetUrl).pathname
          .split('/')
          .filter(Boolean);
        const last = segments[segments.length - 1];
        if (last && last.toLowerCase() !== 'embed' && last.toLowerCase() !== 'e') {
          filecode = last;
        }
      } catch {
        // ignore
      }
    }
  }

  const canonicalEmbedUrl = isFileSunnyTarget
    ? cleanTargetUrl
    : filecode
      ? `https://streamwish.fun/e/${filecode}`
      : cleanTargetUrl;

  const candidateUrls: string[] = [];
  const pushUnique = (u?: string) => {
    const clean = (u || '').trim();
    if (clean && !candidateUrls.includes(clean)) {
      candidateUrls.push(clean);
    }
  };

  if (isFileSunnyTarget) {
    pushUnique(cleanTargetUrl);
    if (filecode) {
      pushUnique(`https://filesunny-play.com/${filecode}`);
    }
  } else {
    pushUnique(canonicalEmbedUrl);
    if (filecode) {
      pushUnique(`https://asnwish.com/e/${filecode}`);
    }
    pushUnique(cleanTargetUrl);
  }

  let streamingUrl: string | null = null;
  let thumbnail: string | null = null;
  let usedEmbed = canonicalEmbedUrl;

  for (const candidate of candidateUrls) {
    try {
      const res = await fetchAndExtractFromEmbedUrl(candidate);
      if (res.thumbnail && !thumbnail) {
        thumbnail = res.thumbnail;
      }
      if (res.streamingUrl) {
        streamingUrl = res.streamingUrl;
        usedEmbed = res.finalUrl || candidate;
        break;
      }
    } catch {
      // Continuar con el siguiente espejo
    }
  }

  return {
    filecode: filecode || null,
    embed_url: usedEmbed,
    streaming_url: streamingUrl,
    thumbnail,
    fallback_embed: streamingUrl ? usedEmbed : canonicalEmbedUrl || usedEmbed,
  };
}

export async function GET(request: NextRequest) {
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
    const { searchParams } = new URL(request.url);
    const rawUrl = (searchParams.get('url') || '').trim();
    const filecode = (searchParams.get('filecode') || '').trim();

    if (!rawUrl && !filecode) {
      return NextResponse.json(
        { success: false, error: 'Se requiere el parámetro url o filecode' },
        { status: 400 }
      );
    }

    const result = await resolveStreamWishUrl(rawUrl, filecode);
    return NextResponse.json({
      success: Boolean(result.streaming_url),
      ...result,
    });
  } catch (error: unknown) {
    console.error('Error in GET /api/streamwish:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer el enlace .m3u8 de StreamWish',
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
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
    const body = await request.json();
    const rawUrl = String(body.url || '').trim();
    const filecode = String(body.filecode || '').trim();

    if (!rawUrl && !filecode) {
      return NextResponse.json(
        { success: false, error: 'Se requiere el campo url o filecode' },
        { status: 400 }
      );
    }

    const result = await resolveStreamWishUrl(rawUrl, filecode);
    return NextResponse.json({
      success: Boolean(result.streaming_url),
      ...result,
    });
  } catch (error: unknown) {
    console.error('Error in POST /api/streamwish:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer el enlace .m3u8 de StreamWish',
      },
      { status: 500 }
    );
  }
}
