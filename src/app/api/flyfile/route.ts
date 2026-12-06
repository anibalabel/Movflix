import { NextRequest, NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/db';

const FLYFILE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FLYFILE_REFERER = 'https://flyf.lat/';
const FLYFILE_ORIGIN = 'https://flyf.lat';
const GENERIC_SEGMENTS = new Set(['v', 'e', 'embed', 'd']);

function extractFlyfileCode(rawUrl?: string, rawFilecode?: string): string {
  const explicit = (rawFilecode || '').trim();
  if (
    explicit &&
    !GENERIC_SEGMENTS.has(explicit.toLowerCase()) &&
    /^[a-zA-Z0-9_-]+$/.test(explicit)
  ) {
    return explicit;
  }

  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  const pathMatch = trimmed.match(/\/(?:v|e|embed|d)\/([a-zA-Z0-9_-]+)/i);
  if (
    pathMatch?.[1] &&
    !GENERIC_SEGMENTS.has(pathMatch[1].toLowerCase())
  ) {
    return pathMatch[1];
  }

  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    if (
      last &&
      !GENERIC_SEGMENTS.has(last.toLowerCase()) &&
      /^[a-zA-Z0-9_-]+$/.test(last)
    ) {
      return last;
    }
  } catch {
    // ignore URL parse error
  }

  return '';
}

async function resolveFlyfileUrl(targetUrl?: string, rawFilecode?: string) {
  const filecode = extractFlyfileCode(targetUrl, rawFilecode);
  const fallbackEmbed =
    targetUrl && /^https?:\/\//i.test(targetUrl.trim())
      ? targetUrl.trim()
      : filecode
      ? `https://flyf.lat/v/${filecode}`
      : '';

  if (!filecode) {
    return {
      filecode: null,
      embed_url: fallbackEmbed,
      streaming_url: null,
      thumbnail: null,
      title: null,
      fallback_embed: fallbackEmbed,
    };
  }

  const assignUrl = `https://api.flyfile.app/api/streaming/assign/${encodeURIComponent(
    filecode
  )}`;

  const response = await fetch(assignUrl, {
    method: 'GET',
    headers: {
      'User-Agent': FLYFILE_USER_AGENT,
      Accept: 'application/json, text/plain, */*',
      Origin: FLYFILE_ORIGIN,
      Referer: FLYFILE_REFERER,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`FlyFile API respondió con estado ${response.status}`);
  }

  const data = (await response.json()) as {
    url?: string;
    token?: string;
  };

  const baseUrl = String(data?.url || '').trim().replace(/\/+$/, '');
  const token = String(data?.token || '').trim().replace(/^\/+|\/+$/g, '');

  const isValidBase = /^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/i.test(baseUrl);
  const streamingUrl =
    isValidBase && token ? `${baseUrl}/hls/${token}/master.m3u8` : null;

  return {
    filecode,
    embed_url: fallbackEmbed,
    streaming_url: streamingUrl,
    thumbnail: null,
    title: null,
    fallback_embed: fallbackEmbed,
  };
}

async function handleFlyfileRequest(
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

    const result = await resolveFlyfileUrl(rawUrl, filecode);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in /api/flyfile:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error al extraer stream HLS de FlyFile',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleFlyfileRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      rawUrl: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
    };
  });
}

export async function POST(request: NextRequest) {
  return handleFlyfileRequest(request, async () => {
    const body = await request.json();
    return {
      rawUrl: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
    };
  });
}
