import { NextRequest, NextResponse } from 'next/server';
import {
  EARNVIDS_USER_AGENT,
  verifySignedManifestParams,
  rewriteHlsManifest,
} from '@/lib/earnvids-manifest';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const targetUrl = (searchParams.get('url') || '').trim();
    const referer = (searchParams.get('ref') || '').trim();
    const exp = (searchParams.get('exp') || '').trim();
    const sig = (searchParams.get('sig') || '').trim();

    if (!verifySignedManifestParams(targetUrl, referer, exp, sig)) {
      return NextResponse.json(
        { error: 'Enlace de manifiesto inválido o expirado' },
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const rangeHeader = request.headers.get('range');
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': EARNVIDS_USER_AGENT,
      Referer: referer,
      Accept: '*/*',
    };
    if (rangeHeader) {
      upstreamHeaders.Range = rangeHeader;
    }

    const upstream = await fetch(targetUrl, {
      method: 'GET',
      headers: upstreamHeaders,
      cache: 'no-store',
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Upstream respondió HTTP ${upstream.status}` },
        { status: upstream.status, headers: CORS_HEADERS }
      );
    }

    const finalUrl = upstream.url || targetUrl;
    const contentType = upstream.headers.get('content-type') || '';
    const isPlaylistUrl = /\.m3u8(\?|$)/i.test(finalUrl);
    const isPlaylistType =
      contentType.toLowerCase().includes('mpegurl') ||
      contentType.toLowerCase().includes('text/plain');

    if (isPlaylistUrl || isPlaylistType) {
      const text = await upstream.text();
      if (text.trimStart().startsWith('#EXTM3U') || isPlaylistUrl) {
        const rewritten = rewriteHlsManifest(text, finalUrl, referer);
        return new NextResponse(rewritten, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      }
      return new NextResponse(text, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': contentType || 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    // Algunos CDNs (p. ej. Vidara) sirven segmentos MPEG-TS camuflados como .css o .js
    const lowerCt = contentType.toLowerCase();
    const isDisguisedSegment =
      lowerCt.includes('text/css') ||
      lowerCt.includes('javascript');
    const responseHeaders: Record<string, string> = {
      ...CORS_HEADERS,
      'Content-Type': isDisguisedSegment
        ? 'video/mp2t'
        : contentType || 'application/octet-stream',
      'Cache-Control': 'no-store',
    };

    // Solo reenviar cabeceras de longitud/rango si el upstream no llegó comprimido (undici ya descomprime gzip/br)
    if (!upstream.headers.get('content-encoding')) {
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges');
      const contentLength = upstream.headers.get('content-length');
      if (contentRange) responseHeaders['Content-Range'] = contentRange;
      if (acceptRanges) responseHeaders['Accept-Ranges'] = acceptRanges;
      if (contentLength) responseHeaders['Content-Length'] = contentLength;
    }

    return new NextResponse(upstream.body, {
      status: upstream.status === 206 ? 206 : 200,
      headers: responseHeaders,
    });
  } catch (error: unknown) {
    console.error('Error in GET /api/earnvids/manifest:', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Error al obtener manifiesto HLS',
      },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
