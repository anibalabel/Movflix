import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedForStreamExtractor } from '@/lib/db';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';

const VIDMOLY_MIRROR_DOMAINS = [
  'vidmoly.biz',
  'vidmoly.to',
  'vidmoly.net',
  'vidmoly.me',
];

function extractVidmolyCode(rawUrl?: string, rawFilecode?: string): string {
  const fc = (rawFilecode || '').trim();
  if (fc) return fc.replace(/^embed-/i, '').replace(/\.html$/i, '');
  if (!rawUrl) return '';

  const trimmed = rawUrl.trim();
  const embedMatch = trimmed.match(/\/embed-([a-zA-Z0-9_-]+)(?:\.html)?/i);
  if (embedMatch?.[1]) return embedMatch[1];

  const pathMatch = trimmed.match(/\/(?:e|v|d|w)\/([a-zA-Z0-9_-]+)(?:\.html)?/i);
  if (pathMatch?.[1]) return pathMatch[1];

  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last) {
      return last.replace(/^embed-/i, '').replace(/\.html$/i, '');
    }
  } catch {
    // ignore
  }
  return '';
}

function buildVidmolyCandidates(rawUrl?: string, filecode?: string): string[] {
  const list: string[] = [];
  const add = (u: string) => {
    const clean = u.trim();
    if (clean && !list.includes(clean)) list.push(clean);
  };

  if (rawUrl && /^https?:\/\//i.test(rawUrl.trim())) {
    add(rawUrl.trim());
  }

  if (filecode) {
    for (const domain of VIDMOLY_MIRROR_DOMAINS) {
      add(`https://${domain}/embed-${filecode}.html`);
    }
  }

  return list;
}

function extractM3u8FromHtml(html: string): string | null {
  const patterns = [
    /sources\s*:\s*\[\s*\{\s*file\s*:\s*['"](https?:\/\/[^'"]+\.m3u8[^'"]*)['"]/i,
    /file\s*:\s*['"](https?:\/\/[^'"]+\.m3u8[^'"]*)['"]/i,
    /(https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*)/i,
  ];
  for (const rx of patterns) {
    const m = html.match(rx);
    if (m?.[1]) return m[1].replace(/\\\//g, '/').trim();
  }
  return null;
}

function extractThumbnailFromHtml(html: string): string | null {
  const m =
    html.match(/image\s*:\s*['"](https?:\/\/[^'"]+)['"]/i) ||
    html.match(/poster\s*:\s*['"](https?:\/\/[^'"]+)['"]/i);
  return m?.[1] ? m[1].replace(/\\\//g, '/').trim() : null;
}

function extractTitleFromHtml(html: string): string | null {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m?.[1]) return null;
  const clean = m[1].replace(/\s+/g, ' ').trim();
  return clean || null;
}

async function resolveVidmolyUrl(rawUrl?: string, rawFilecode?: string) {
  const filecode = extractVidmolyCode(rawUrl, rawFilecode);
  const candidates = buildVidmolyCandidates(rawUrl, filecode);
  const primaryEmbed =
    candidates[0] ||
    (filecode ? `https://vidmoly.biz/embed-${filecode}.html` : '');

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
      const foundM3u8 = extractM3u8FromHtml(html);
      if (!foundM3u8) continue;

      directUrl = foundM3u8;
      thumbnail = extractThumbnailFromHtml(html);
      title = extractTitleFromHtml(html);
      usedEmbed = finalUrl;

      // Comprobar si la CDN permite CORS directo (ACAO: *) sin Referer
      let canPlayDirectly = false;
      try {
        const checkRes = await fetch(foundM3u8, {
          headers: { 'User-Agent': EARNVIDS_USER_AGENT },
          redirect: 'follow',
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        });
        const acao = (
          checkRes.headers.get('access-control-allow-origin') || ''
        ).trim();
        if (checkRes.ok && (acao === '*' || acao.length > 0)) {
          canPlayDirectly = true;
        }
      } catch {
        // Si falla la verificación, proxificamos
      }

      const refOrigin = new URL(finalUrl).origin;
      streamingUrl = canPlayDirectly
        ? foundM3u8
        : buildSignedManifestProxyUrl(foundM3u8, `${refOrigin}/`);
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

async function handleVidmolyRequest(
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

    const result = await resolveVidmolyUrl(rawUrl, filecode);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in /api/vidmoly:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer el enlace HLS de Vidmoly',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleVidmolyRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      rawUrl: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
    };
  });
}

export async function POST(request: NextRequest) {
  return handleVidmolyRequest(request, async () => {
    const body = await request.json();
    return {
      rawUrl: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
    };
  });
}
