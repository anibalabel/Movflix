import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedForStreamExtractor } from '@/lib/db';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';

const LULUSTREAM_MIRROR_DOMAINS = [
  'luplaylu.com',
  'luluvdo.com',
  'lulustream.com',
  'luluvid.com',
];

function unpackDeanEdwards(p: string, a: number, c: number, k: string[]): string {
  const encodeBase = (num: number): string => {
    const prefix = num < a ? '' : encodeBase(Math.floor(num / a));
    const rem = num % a;
    const suffix = rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36);
    return prefix + suffix;
  };

  let out = p;
  for (let i = c - 1; i >= 0; i--) {
    if (k[i]) {
      out = out.replace(new RegExp(`\\b${encodeBase(i)}\\b`, 'g'), k[i]);
    }
  }
  return out;
}

function unpackAllPackedScripts(html: string): string {
  const rx =
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([\s\S]*?)'\.split\('\|'\)/g;
  const chunks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = rx.exec(html)) !== null) {
    try {
      const payload = match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      const radix = parseInt(match[2], 10);
      const count = parseInt(match[3], 10);
      const dict = match[4].split('|');
      chunks.push(unpackDeanEdwards(payload, radix, count, dict));
    } catch {
      // ignore malformed block
    }
  }
  return chunks.join('\n');
}

function extractLulustreamCode(rawUrl?: string, rawFilecode?: string): string {
  const fc = (rawFilecode || '').trim();
  if (fc) return fc.replace(/^embed-/i, '').replace(/\.html$/i, '');
  if (!rawUrl) return '';

  const trimmed = rawUrl.trim();
  const embedMatch = trimmed.match(/\/embed-([a-zA-Z0-9_-]+)(?:\.html)?/i);
  if (embedMatch?.[1]) return embedMatch[1];

  const pathMatch = trimmed.match(/\/(?:e|d|v|w|embed)\/([a-zA-Z0-9_-]+)(?:\.html)?/i);
  if (pathMatch?.[1]) return pathMatch[1];

  try {
    const segments = new URL(trimmed).pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && !['e', 'd', 'v', 'w', 'embed'].includes(last.toLowerCase())) {
      return last.replace(/^embed-/i, '').replace(/\.html$/i, '');
    }
  } catch {
    // ignore
  }
  return '';
}

function buildLulustreamCandidates(rawUrl?: string, filecode?: string): string[] {
  const list: string[] = [];
  const add = (u: string) => {
    const clean = u.trim();
    if (clean && !list.includes(clean)) list.push(clean);
  };

  if (rawUrl && /^https?:\/\//i.test(rawUrl.trim())) {
    const trimmed = rawUrl.trim();
    add(trimmed);
    try {
      const parsed = new URL(trimmed);
      if (filecode && !trimmed.includes(`/e/${filecode}`)) {
        add(`${parsed.origin}/e/${filecode}`);
      }
    } catch {
      // ignore
    }
  }

  if (filecode) {
    for (const domain of LULUSTREAM_MIRROR_DOMAINS) {
      add(`https://${domain}/e/${filecode}`);
    }
  }

  return list;
}

function extractM3u8FromText(text: string): string | null {
  const patterns = [
    /sources\s*:\s*\[\s*\{\s*file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i,
    /file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i,
    /(https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*)/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m?.[1]) return m[1].replace(/\\\//g, '/').trim();
  }
  return null;
}

function extractThumbnailFromText(text: string): string | null {
  const m =
    text.match(/image\s*:\s*["'](https?:\/\/[^"']+)["']/i) ||
    text.match(/poster\s*:\s*["'](https?:\/\/[^"']+)["']/i);
  return m?.[1] ? m[1].replace(/\\\//g, '/').trim() : null;
}

function extractTitleFromText(unpacked: string, html: string): string | null {
  const unpackedTitle = unpacked.match(/title\s*:\s*["']([^"']+)["']/i);
  if (unpackedTitle?.[1]?.trim()) return unpackedTitle[1].trim();

  const htmlTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const clean = htmlTitle?.[1]?.replace(/\s+/g, ' ').trim();
  if (clean && clean.toLowerCase() !== 'loading...') return clean;
  return null;
}

async function resolveLulustreamUrl(rawUrl?: string, rawFilecode?: string) {
  const filecode = extractLulustreamCode(rawUrl, rawFilecode);
  const candidates = buildLulustreamCandidates(rawUrl, filecode);
  const primaryEmbed =
    candidates[0] || (filecode ? `https://luplaylu.com/e/${filecode}` : '');

  let streamingUrl: string | null = null;
  let directUrl: string | null = null;
  let thumbnail: string | null = null;
  let title: string | null = null;
  let usedEmbed = primaryEmbed;

  for (const candidateUrl of candidates) {
    try {
      const origin = new URL(candidateUrl).origin;
      const res = await fetch(candidateUrl, {
        headers: {
          'User-Agent': EARNVIDS_USER_AGENT,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          Referer: `${origin}/`,
        },
        redirect: 'follow',
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });

      if (!res.ok) continue;

      const finalUrl = res.url || candidateUrl;
      const html = await res.text();
      const unpacked = unpackAllPackedScripts(html);
      const searchSpace = `${unpacked}\n${html}`;

      const foundM3u8 = extractM3u8FromText(searchSpace);
      if (!foundM3u8) continue;

      directUrl = foundM3u8;
      thumbnail = extractThumbnailFromText(searchSpace);
      title = extractTitleFromText(unpacked, html);
      usedEmbed = finalUrl;

      // El token de LuluStream (cdn-tnmr.org) lleva parámetro &i=0.3 ligado a la IP del servidor.
      // Servirlo vía /api/earnvids/manifest proxifica master, variantes, claves y segmentos del mismo origen.
      const refOrigin = new URL(finalUrl).origin;
      streamingUrl = buildSignedManifestProxyUrl(foundM3u8, `${refOrigin}/`);
      break;
    } catch {
      // Probar siguiente espejo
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

async function handleLulustreamRequest(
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

    const result = await resolveLulustreamUrl(rawUrl, filecode);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in /api/lulustream:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer el enlace HLS de LuluStream',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleLulustreamRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      rawUrl: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
    };
  });
}

export async function POST(request: NextRequest) {
  return handleLulustreamRequest(request, async () => {
    const body = await request.json();
    return {
      rawUrl: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
    };
  });
}
