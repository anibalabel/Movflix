import { NextRequest, NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/db';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';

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
  fallbackUrl: string | null;
  thumbnail: string | null;
} {
  let hls4Url: string | null = null;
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

  return { hls4Url, fallbackUrl, thumbnail };
}

async function isReachableManifest(url: string, referer: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        Referer: referer,
      },
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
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
    if (extracted.fallbackUrl && !fallbackUrl) {
      fallbackUrl = extracted.fallbackUrl;
    }
    if (hls4Url) break;
  }

  let streamingUrl: string | null = null;
  if (hls4Url) {
    const embedHostOrigin = new URL(finalUrl).origin;
    const hls4Origin = new URL(hls4Url).origin;
    if (hls4Origin !== embedHostOrigin) {
      streamingUrl = hls4Url;
    } else if (await isReachableManifest(hls4Url, finalUrl)) {
      streamingUrl = buildSignedManifestProxyUrl(hls4Url, finalUrl);
    }
  }

  if (!streamingUrl && fallbackUrl) {
    if (
      fallbackUrl.startsWith('https://') &&
      (await isReachableManifest(fallbackUrl, finalUrl))
    ) {
      // hls2 va firmado al ASN/IP del servidor: proxeándolo vía /api/earnvids/manifest se evita 403/CORS en el navegador
      streamingUrl = buildSignedManifestProxyUrl(fallbackUrl, finalUrl);
    } else {
      streamingUrl = fallbackUrl;
    }
  }

  return { streamingUrl, thumbnail, finalUrl };
}

export async function resolveStreamWishUrl(
  targetUrl?: string,
  rawFilecode?: string
) {
  let filecode = (rawFilecode || '').trim();
  if (!filecode && targetUrl) {
    const match = targetUrl.match(
      /\/(?:e|v|f|d|embed)\/([a-zA-Z0-9_-]+)/i
    );
    if (match?.[1]) {
      filecode = match[1];
    }
  }

  const canonicalEmbedUrl = filecode
    ? `https://streamwish.fun/e/${filecode}`
    : (targetUrl || '').trim();

  const candidateUrls: string[] = [];
  const pushUnique = (u?: string) => {
    const clean = (u || '').trim();
    if (clean && !candidateUrls.includes(clean)) {
      candidateUrls.push(clean);
    }
  };

  pushUnique(canonicalEmbedUrl);
  if (filecode) {
    pushUnique(`https://asnwish.com/e/${filecode}`);
  }
  pushUnique(targetUrl);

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
    fallback_embed: canonicalEmbedUrl || usedEmbed,
  };
}

export async function GET(request: NextRequest) {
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
