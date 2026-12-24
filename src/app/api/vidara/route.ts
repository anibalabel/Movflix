import { NextRequest, NextResponse } from 'next/server';
import { getSessionUserFromRequest } from '@/lib/db';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';

const VIDARA_MIRROR_ORIGINS = [
  'https://vidara.so',
  'https://vidara.to',
  'https://ogbnequ.store',
];

function extractFilecodeFromUrl(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  const match = clean.match(/\/(?:v|e|embed|d)\/([a-zA-Z0-9_-]+)/i);
  if (match && match[1]) return match[1];
  try {
    const segments = new URL(clean).pathname.split('/').filter(Boolean);
    return segments[segments.length - 1] || '';
  } catch {
    return '';
  }
}

async function isMasterManifestReachable(
  masterUrl: string,
  referer: string
): Promise<boolean> {
  try {
    const res = await fetch(masterUrl, {
      method: 'GET',
      headers: {
        'User-Agent': EARNVIDS_USER_AGENT,
        Referer: referer,
        Accept: '*/*',
      },
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const text = await res.text();
    return text.trimStart().startsWith('#EXTM3U');
  } catch {
    return false;
  }
}

async function resolveVidaraStream(rawFilecode: string, targetUrl?: string) {
  const filecode = rawFilecode.trim() || extractFilecodeFromUrl(targetUrl);
  if (!filecode) {
    throw new Error('filecode de Vidara inválido');
  }

  const candidateOrigins: string[] = [];
  const pushOrigin = (origin?: string) => {
    const clean = (origin || '').trim().replace(/\/+$/, '');
    if (clean && !candidateOrigins.includes(clean)) {
      candidateOrigins.push(clean);
    }
  };

  if (targetUrl) {
    try {
      const parsed = new URL(targetUrl.trim());
      const host = parsed.hostname.toLowerCase();
      if (host.includes('vidara') || host.includes('ogbnequ')) {
        pushOrigin(parsed.origin);
      }
    } catch {
      // ignore invalid URL
    }
  }
  for (const origin of VIDARA_MIRROR_ORIGINS) {
    pushOrigin(origin);
  }

  let lastError = 'Vidara API no devolvió stream';

  for (const origin of candidateOrigins) {
    try {
      const embedReferer = `${origin}/e/${filecode}`;
      const response = await fetch(`${origin}/api/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          Referer: embedReferer,
          'User-Agent': EARNVIDS_USER_AGENT,
        },
        body: JSON.stringify({
          filecode,
          device: 'web',
          codecs: [],
        }),
        cache: 'no-store',
      });

      if (!response.ok) {
        lastError = `Vidara (${origin}) respondió con estado ${response.status}`;
        continue;
      }

      const data = await response.json();
      const directUrl =
        typeof data?.streaming_url === 'string'
          ? data.streaming_url.trim()
          : '';

      if (!directUrl || !directUrl.startsWith('http')) {
        lastError = `Vidara (${origin}) no incluyó streaming_url`;
        continue;
      }

      const manifestReferer = `${origin}/`;
      if (!(await isMasterManifestReachable(directUrl, manifestReferer))) {
        lastError = `El CDN de Vidara (${origin}) rechazó el master.m3u8`;
        continue;
      }

      return {
        filecode: data.filecode || filecode,
        // El token de Vidara (97bf1.com) va ligado a la IP del servidor que llama a /api/stream:
        // servir master, variantes y segmentos (.css/.js) vía /api/earnvids/manifest evita HTTP 404 en el cliente.
        streaming_url: buildSignedManifestProxyUrl(directUrl, manifestReferer),
        direct_url: directUrl,
        thumbnail: data.thumbnail || null,
        title: data.title || null,
        subtitles: data.subtitles || null,
        default_sub_lang: data.default_sub_lang || null,
        fallback_embed: embedReferer,
      };
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : `Error consultando ${origin}`;
    }
  }

  return {
    filecode,
    streaming_url: null,
    direct_url: null,
    thumbnail: null,
    title: null,
    subtitles: null,
    default_sub_lang: null,
    fallback_embed: `https://vidara.so/e/${filecode}`,
    error: lastError,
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
    const filecode = (searchParams.get('filecode') || '').trim();
    const rawUrl = (searchParams.get('url') || '').trim();

    if (!filecode && !rawUrl) {
      return NextResponse.json(
        { success: false, error: 'Parámetro filecode o url requerido' },
        { status: 400 }
      );
    }

    const result = await resolveVidaraStream(filecode, rawUrl);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in GET /api/vidara:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Error al extraer stream de Vidara',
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
    const filecode = String(body.filecode || '').trim();
    const rawUrl = String(body.url || '').trim();

    if (!filecode && !rawUrl) {
      return NextResponse.json(
        { success: false, error: 'Campo filecode o url requerido' },
        { status: 400 }
      );
    }

    const result = await resolveVidaraStream(filecode, rawUrl);
    return NextResponse.json(
      {
        success: Boolean(result.streaming_url),
        ...result,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: unknown) {
    console.error('Error in POST /api/vidara:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Error al extraer stream de Vidara',
      },
      { status: 500 }
    );
  }
}

