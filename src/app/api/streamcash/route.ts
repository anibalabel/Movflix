import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedForStreamExtractor } from '@/lib/db';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';

interface StreamCashSub {
  src?: string;
  srclang?: string;
  label?: string;
  default?: boolean;
}

interface StreamCashConfig {
  vid?: string;
  src?: string;
  typ?: string;
  pst?: string;
  subs?: StreamCashSub[];
}

function extractStreamCashCodeFromUrl(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  const match = clean.match(/\/(?:embed|e|v|d)\/([a-zA-Z0-9_-]+)/i);
  if (match?.[1]) return match[1];
  try {
    const segments = new URL(clean).pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    if (last && last.toLowerCase() !== 'embed' && last.toLowerCase() !== 'e') {
      return last;
    }
  } catch {
    // ignore
  }
  return '';
}

function parseStreamCashConfigFromHtml(
  html: string
): StreamCashConfig | null {
  const match = html.match(
    /window\.__PCr\s*=\s*['"]([A-Za-z0-9+/=_-]{40,})['"]/
  );
  if (!match?.[1]) return null;
  try {
    const decoded = Buffer.from(match[1], 'base64').toString('utf8');
    return JSON.parse(decoded) as StreamCashConfig;
  } catch {
    return null;
  }
}

function extractTitleFromHtml(html: string): string | null {
  const m = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = m?.[1]?.trim();
  return title || null;
}

async function resolveStreamCashUrl(targetUrl?: string, rawFilecode?: string) {
  const cleanTargetUrl = (targetUrl || '').trim();
  const filecode =
    (rawFilecode || '').trim() || extractStreamCashCodeFromUrl(cleanTargetUrl);

  const primaryEmbed = filecode
    ? `https://streamcash.to/embed/${filecode}`
    : cleanTargetUrl;

  const candidateUrls: string[] = [];
  const pushUnique = (u?: string) => {
    const clean = (u || '').trim();
    if (clean && !candidateUrls.includes(clean)) {
      candidateUrls.push(clean);
    }
  };

  if (cleanTargetUrl && /^https?:\/\/[^/]*streamcash/i.test(cleanTargetUrl)) {
    pushUnique(cleanTargetUrl);
  }
  pushUnique(primaryEmbed);

  let streamingUrl: string | null = null;
  let thumbnail: string | null = null;
  let title: string | null = null;
  let subtitles: Array<{
    file: string;
    label: string;
    language: string;
    type: number;
  }> | null = null;
  let defaultSubLang: string | null = null;
  let usedEmbed = primaryEmbed;

  for (const candidate of candidateUrls) {
    try {
      const uri = new URL(candidate);
      const response = await fetch(candidate, {
        method: 'GET',
        headers: {
          'User-Agent': EARNVIDS_USER_AGENT,
          Referer: `${uri.origin}/`,
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        cache: 'no-store',
      });

      if (!response.ok) continue;
      const html = await response.text();
      const finalUrl = response.url || candidate;
      const config = parseStreamCashConfigFromHtml(html);

      if (!config?.src) continue;

      const absSrc = new URL(config.src, finalUrl).toString();
      const checkRes = await fetch(absSrc, {
        method: 'GET',
        headers: {
          'User-Agent': EARNVIDS_USER_AGENT,
          Referer: `${new URL(finalUrl).origin}/`,
          Origin: 'https://movflix.live',
          Accept: '*/*',
        },
        cache: 'no-store',
      });

      if (!checkRes.ok) continue;

      const acao = (
        checkRes.headers.get('access-control-allow-origin') || ''
      ).trim();
      // Si el CDN devuelve CORS `*` (caso estándar cdn.streamcash.to), entregar directo sin consumir ancho de banda del VPS
      streamingUrl =
        acao === '*'
          ? absSrc
          : buildSignedManifestProxyUrl(absSrc, `${new URL(finalUrl).origin}/`);

      if (config.pst) {
        try {
          thumbnail = new URL(config.pst, finalUrl).toString();
        } catch {
          thumbnail = null;
        }
      }

      title = extractTitleFromHtml(html);

      if (Array.isArray(config.subs) && config.subs.length > 0) {
        const mapped = config.subs
          .filter((s) => typeof s?.src === 'string' && s.src.trim())
          .map((s, idx) => {
            const absSub = new URL(s.src!.trim(), finalUrl).toString();
            const label = (s.label || s.srclang || `Subtítulo ${idx + 1}`).trim();
            if (s.default && !defaultSubLang) {
              defaultSubLang = label;
            }
            return {
              file: buildSignedManifestProxyUrl(absSub, finalUrl),
              label,
              language: label,
              type: 0,
            };
          });
        if (mapped.length > 0) {
          subtitles = mapped;
        }
      }

      usedEmbed = finalUrl;
      break;
    } catch {
      // Probar siguiente candidato
    }
  }

  return {
    filecode: filecode || null,
    embed_url: usedEmbed,
    streaming_url: streamingUrl,
    thumbnail,
    title,
    subtitles,
    default_sub_lang: defaultSubLang,
    fallback_embed: primaryEmbed || usedEmbed,
  };
}

async function handleStreamCashRequest(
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

    const result = await resolveStreamCashUrl(rawUrl, filecode);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in /api/streamcash:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer stream de StreamCash',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleStreamCashRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      rawUrl: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
    };
  });
}

export async function POST(request: NextRequest) {
  return handleStreamCashRequest(request, async () => {
    const body = await request.json();
    return {
      rawUrl: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
    };
  });
}
