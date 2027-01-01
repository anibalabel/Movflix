import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedForStreamExtractor } from '@/lib/db';
import {
  classifyVideoLink,
  NormalizedVideoLink,
} from '@/lib/video-utils';
import { POST as postStreamwish } from '@/app/api/streamwish/route';
import { POST as postEarnvids } from '@/app/api/earnvids/route';
import { POST as postVidara } from '@/app/api/vidara/route';
import { POST as postFlyfile } from '@/app/api/flyfile/route';
import { POST as postStreamcash } from '@/app/api/streamcash/route';
import { POST as postDropload } from '@/app/api/dropload/route';
import { POST as postVidsonic } from '@/app/api/vidsonic/route';
import { POST as postMixdrop } from '@/app/api/mixdrop/route';
import { POST as postStreamtape } from '@/app/api/streamtape/route';
import { POST as postUqload } from '@/app/api/uqload/route';
import { POST as postVidmoly } from '@/app/api/vidmoly/route';
import { POST as postLulustream } from '@/app/api/lulustream/route';

type ExtractorHandlerKey =
  | 'streamwish'
  | 'earnvids'
  | 'vidara'
  | 'flyfile'
  | 'streamcash'
  | 'dropload'
  | 'vidsonic'
  | 'mixdrop'
  | 'streamtape'
  | 'uqload'
  | 'vidmoly'
  | 'lulustream';

interface ExtractorEntry {
  name: string;
  post: (req: NextRequest) => Promise<Response>;
  getFilecode: (v: NormalizedVideoLink) => string | null;
  defaultSkipHeaders?: boolean;
}

const EXTRACTOR_MAP: Record<ExtractorHandlerKey, ExtractorEntry> = {
  streamwish: {
    name: 'StreamWish',
    post: postStreamwish,
    getFilecode: (v) => v.streamwishFilecode,
  },
  earnvids: {
    name: 'EarnVids',
    post: postEarnvids,
    getFilecode: (v) => v.earnvidsFilecode,
  },
  vidara: {
    name: 'Vidara',
    post: postVidara,
    getFilecode: (v) => v.vidaraFilecode,
  },
  flyfile: {
    name: 'FlyFile',
    post: postFlyfile,
    getFilecode: (v) => v.flyfileFilecode,
    defaultSkipHeaders: true,
  },
  streamcash: {
    name: 'StreamCash',
    post: postStreamcash,
    getFilecode: (v) => v.streamcashFilecode,
    defaultSkipHeaders: true,
  },
  dropload: {
    name: 'DropLoad',
    post: postDropload,
    getFilecode: (v) => v.droploadFilecode,
  },
  vidsonic: {
    name: 'Vidsonic',
    post: postVidsonic,
    getFilecode: (v) => v.vidsonicFilecode,
  },
  mixdrop: {
    name: 'MixDrop',
    post: postMixdrop,
    getFilecode: (v) => v.mixdropFilecode,
  },
  streamtape: {
    name: 'Streamtape',
    post: postStreamtape,
    getFilecode: (v) => v.streamtapeFilecode,
  },
  uqload: {
    name: 'Uqload',
    post: postUqload,
    getFilecode: (v) => v.uqloadFilecode,
    defaultSkipHeaders: true,
  },
  vidmoly: {
    name: 'Vidmoly',
    post: postVidmoly,
    getFilecode: (v) => v.vidmolyFilecode,
    defaultSkipHeaders: true,
  },
  lulustream: {
    name: 'LuluStream',
    post: postLulustream,
    getFilecode: (v) => v.lulustreamFilecode,
    defaultSkipHeaders: true,
  },
};

function isExtractorHandlerKey(value: string): value is ExtractorHandlerKey {
  return value in EXTRACTOR_MAP;
}

function detectIsHls(
  url: string | null | undefined,
  handler: ExtractorHandlerKey
): boolean {
  if (!url) {
    return !['uqload', 'mixdrop', 'streamtape'].includes(handler);
  }
  const lower = url.toLowerCase();
  if (
    lower.includes('.m3u8') ||
    lower.includes('/api/earnvids/manifest') ||
    /master\.txt(?:\?|$|&|%26)/i.test(lower)
  ) {
    return true;
  }
  if (
    lower.includes('.mp4') ||
    lower.includes('/api/mixdrop/stream') ||
    lower.includes('/api/streamtape/stream')
  ) {
    return false;
  }
  return !['uqload', 'mixdrop', 'streamtape'].includes(handler);
}

function shouldSkipHeaders(
  streamingUrl: string | null | undefined,
  entry: ExtractorEntry
): boolean {
  if (entry.defaultSkipHeaders) return true;
  if (!streamingUrl) return false;
  const trimmed = streamingUrl.trim();
  if (trimmed.startsWith('/api/')) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname.startsWith('/api/')) return true;
  } catch {
    // ignore
  }
  return false;
}

function buildForwardedRequest(
  original: NextRequest,
  handler: ExtractorHandlerKey,
  payload: { url: string; filecode: string }
): NextRequest {
  const targetUrl = new URL(`/api/${handler}`, original.url);
  const headers = new Headers();
  headers.set('content-type', 'application/json');
  headers.set('accept', 'application/json');

  const passthroughHeaders = [
    'x-app-key',
    'authorization',
    'cookie',
    'user-agent',
    'x-forwarded-for',
    'x-real-ip',
    'cf-connecting-ip',
  ];
  for (const h of passthroughHeaders) {
    const val = original.headers.get(h);
    if (val) headers.set(h, val);
  }

  return new NextRequest(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
}

async function handleExtractRequest(
  request: NextRequest,
  getParams: () => Promise<{
    url: string;
    filecode: string;
    server: string;
    header: string;
  }>
) {
  if (!isAuthorizedForStreamExtractor(request)) {
    return NextResponse.json(
      {
        success: false,
        requiresAuth: true,
        error:
          'Debes iniciar sesión con tu cuenta o enviar X-App-Key para usar /api/extract.',
      },
      { status: 401 }
    );
  }

  try {
    const { url, filecode, server, header } = await getParams();

    if (!url && !filecode) {
      return NextResponse.json(
        { success: false, error: 'Se requiere el campo url o filecode' },
        { status: 400 }
      );
    }

    const classified = classifyVideoLink({
      id: 0,
      server: server || null,
      header: header || null,
      link: url || (filecode ? `https://placeholder.local/e/${filecode}` : ''),
      lang: null,
      embed: 0,
      youtubelink: 0,
      hls: 0,
      supported_hosts: 1,
    });

    if (!isExtractorHandlerKey(classified.playerType)) {
      return NextResponse.json(
        {
          success: false,
          extractor: null,
          handler: null,
          streaming_url: null,
          direct_url: null,
          is_hls: false,
          skip_headers: false,
          thumbnail: null,
          fallback_embed: url || null,
          error: 'unsupported_host',
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const handlerKey = classified.playerType;
    const entry = EXTRACTOR_MAP[handlerKey];
    const resolvedFilecode = filecode || entry.getFilecode(classified) || '';

    const subRequest = buildForwardedRequest(request, handlerKey, {
      url,
      filecode: resolvedFilecode,
    });

    const subResponse = await entry.post(subRequest);
    const rawData = (await subResponse.json()) as Record<string, unknown>;

    const streamingUrl =
      typeof rawData.streaming_url === 'string' && rawData.streaming_url.trim()
        ? rawData.streaming_url.trim()
        : null;
    const directUrl =
      typeof rawData.direct_url === 'string' && rawData.direct_url.trim()
        ? rawData.direct_url.trim()
        : streamingUrl && streamingUrl.startsWith('http')
          ? streamingUrl
          : null;

    const isHls = detectIsHls(streamingUrl, handlerKey);
    const skipHeaders = shouldSkipHeaders(streamingUrl, entry);

    return NextResponse.json(
      {
        ...rawData,
        success: Boolean(rawData.success && streamingUrl),
        extractor: entry.name,
        handler: handlerKey,
        streaming_url: streamingUrl,
        direct_url: directUrl,
        is_hls: isHls,
        skip_headers: skipHeaders,
        fallback_embed:
          (typeof rawData.fallback_embed === 'string' &&
            rawData.fallback_embed) ||
          url ||
          null,
      },
      {
        status: subResponse.status,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (error: unknown) {
    console.error('Error in /api/extract:', error);
    return NextResponse.json(
      {
        success: false,
        extractor: null,
        handler: null,
        streaming_url: null,
        direct_url: null,
        is_hls: false,
        skip_headers: false,
        error:
          error instanceof Error
            ? error.message
            : 'Error interno en el extractor unificado',
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  return handleExtractRequest(request, async () => {
    const body = await request.json();
    return {
      url: String(body.url || '').trim(),
      filecode: String(body.filecode || '').trim(),
      server: String(body.server || '').trim(),
      header: String(body.header || '').trim(),
    };
  });
}

export async function GET(request: NextRequest) {
  return handleExtractRequest(request, async () => {
    const { searchParams } = new URL(request.url);
    return {
      url: (searchParams.get('url') || '').trim(),
      filecode: (searchParams.get('filecode') || '').trim(),
      server: (searchParams.get('server') || '').trim(),
      header: (searchParams.get('header') || '').trim(),
    };
  });
}
