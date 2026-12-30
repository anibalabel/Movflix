import crypto from 'crypto';
import {
  EARNVIDS_USER_AGENT,
  buildSignedManifestProxyUrl,
} from '@/lib/earnvids-manifest';

// Clave AES-128-CBC y prefijo IV usados por los reproductores SPA de VidHigh (vidhigh-player.com) y FileSunny (filesunny-play.com)
const SPA_TRACKING_AES_KEY = Buffer.from(
  '1d54a1d53c1d56e1d6811d53c1d6831d',
  'hex'
);
const SPA_TRACKING_IV_SALT_HEX = '1f5101f5dd1f5111f6aa1f6e126a1';

function buildTrackingIv(host: string): Buffer {
  const hostHex = Buffer.from(host, 'utf8').toString('hex');
  const ivHex = (SPA_TRACKING_IV_SALT_HEX + hostHex)
    .slice(0, 32)
    .padEnd(32, '0');
  return Buffer.from(ivHex, 'hex');
}

function encryptTrackingToken(plaintext: string, host: string): string {
  const cipher = crypto.createCipheriv(
    'aes-128-cbc',
    SPA_TRACKING_AES_KEY,
    buildTrackingIv(host)
  );
  return Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]).toString('hex');
}

function decryptTrackingPayload(cipherHex: string, host: string): string {
  const decipher = crypto.createDecipheriv(
    'aes-128-cbc',
    SPA_TRACKING_AES_KEY,
    buildTrackingIv(host)
  );
  return Buffer.concat([
    decipher.update(Buffer.from(cipherHex.trim(), 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

export async function isReachableUrl(
  url: string,
  referer: string
): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: {
        'User-Agent': EARNVIDS_USER_AGENT,
        Referer: referer,
      },
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Comprueba que un manifiesto HLS (especialmente hls4 con segmentos en tiktokcdn.com)
 * tenga realmente segmentos accesibles y no devuelva 404 en el primer o tercer segmento.
 */
export async function isHlsStreamHealthy(
  masterUrl: string,
  referer: string
): Promise<boolean> {
  try {
    const masterRes = await fetch(masterUrl, {
      method: 'GET',
      headers: {
        'User-Agent': EARNVIDS_USER_AGENT,
        Referer: referer,
        Accept: '*/*',
      },
      cache: 'no-store',
    });
    if (!masterRes.ok) return false;
    const masterText = await masterRes.text();
    if (!masterText.trimStart().startsWith('#EXTM3U')) return false;

    const firstUri = masterText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#'));
    if (!firstUri) return false;

    let mediaText = masterText;
    let mediaBaseUrl = masterRes.url || masterUrl;

    if (masterText.includes('#EXT-X-STREAM-INF')) {
      const variantUrl = new URL(firstUri, mediaBaseUrl).toString();
      const variantRes = await fetch(variantUrl, {
        method: 'GET',
        headers: {
          'User-Agent': EARNVIDS_USER_AGENT,
          Referer: referer,
          Accept: '*/*',
        },
        cache: 'no-store',
      });
      if (!variantRes.ok) return false;
      mediaText = await variantRes.text();
      if (!mediaText.trimStart().startsWith('#EXTM3U')) return false;
      mediaBaseUrl = variantRes.url || variantUrl;
    }

    const segmentUris = mediaText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    if (segmentUris.length === 0) return false;

    const sampleIndices = segmentUris.length > 2 ? [0, 2] : [0];
    const checks = await Promise.all(
      sampleIndices.map(async (idx) => {
        const segUrl = new URL(segmentUris[idx], mediaBaseUrl).toString();
        const segRes = await fetch(segUrl, {
          method: 'GET',
          headers: {
            'User-Agent': EARNVIDS_USER_AGENT,
            Referer: referer,
            Range: 'bytes=0-31',
          },
          cache: 'no-store',
        });
        const ct = (segRes.headers.get('content-type') || '').toLowerCase();
        return (
          segRes.ok &&
          !ct.includes('application/json') &&
          !ct.includes('text/html')
        );
      })
    );

    return checks.every(Boolean);
  } catch {
    return false;
  }
}

export function isTrackingSpaPage(resolvedUrl: string, html: string): boolean {
  if (/^https?:\/\/[^/]*(?:vidhigh|filesunny)/i.test(resolvedUrl)) {
    return true;
  }
  return (
    html.includes('__PRV_AH') ||
    html.includes('sf-boot') ||
    (html.includes('brand-player') && html.includes('/assets/index-')) ||
    (html.includes('/assets/index-') &&
      !html.includes('eval(function(p,a,c,k,e,d)'))
  );
}

export async function fetchTrackingSpaStream(
  resolvedOrigin: string
): Promise<{ streamingUrl: string | null; thumbnail: string | null }> {
  try {
    const resolvedUri = new URL(resolvedOrigin);
    const host = resolvedUri.host;
    const segments = resolvedUri.pathname.split('/').filter(Boolean);
    const slug = segments[segments.length - 1] || '';
    if (!host || !slug) {
      return { streamingUrl: null, thumbnail: null };
    }

    const originReferer = `${resolvedUri.origin}/`;
    const encSlugHex = encryptTrackingToken(slug, host);
    const commonHeaders = {
      'User-Agent': EARNVIDS_USER_AGENT,
      Referer: resolvedOrigin,
      Origin: resolvedUri.origin,
      Accept: 'application/json, text/plain, */*',
    };

    const [metaRes, trackingRes] = await Promise.all([
      fetch(`${resolvedUri.origin}/api/stream?s=${encodeURIComponent(slug)}`, {
        method: 'GET',
        headers: commonHeaders,
        cache: 'no-store',
      }).catch(() => null),
      fetch(
        `${resolvedUri.origin}/api/stream/tracking?c=${encodeURIComponent(encSlugHex)}&transport=body`,
        {
          method: 'GET',
          headers: commonHeaders,
          cache: 'no-store',
        }
      ),
    ]);

    let thumbnail: string | null = null;
    if (metaRes && metaRes.ok) {
      try {
        const metaJson = (await metaRes.json()) as {
          data?: { poster?: string };
        };
        const rawPoster = metaJson?.data?.poster;
        if (typeof rawPoster === 'string' && rawPoster.trim()) {
          thumbnail = rawPoster.startsWith('http')
            ? rawPoster.trim()
            : new URL(rawPoster.trim(), resolvedUri.origin).toString();
        }
      } catch {
        // Ignorar si la metadata no trae JSON válido
      }
    }

    let encryptedTracking = trackingRes.headers.get('x-tracking')?.trim() || '';
    if (!encryptedTracking && trackingRes.ok) {
      try {
        const trackingJson = (await trackingRes.json()) as {
          tracking?: string;
          data?: string;
        };
        const candidate = trackingJson?.tracking || trackingJson?.data;
        if (typeof candidate === 'string') {
          encryptedTracking = candidate.trim();
        }
      } catch {
        // Ignorar si el cuerpo no es JSON
      }
    }

    if (!encryptedTracking) {
      return { streamingUrl: null, thumbnail };
    }

    const decrypted = decryptTrackingPayload(encryptedTracking, host);
    const parsed = JSON.parse(decrypted) as {
      stream?: { hls?: string };
    };
    const streamHls = parsed?.stream?.hls?.trim();
    if (!streamHls || !streamHls.startsWith('http')) {
      return { streamingUrl: null, thumbnail };
    }

    // Servir vía /api/earnvids/manifest para inyectar User-Agent + Referer y CORS `*`
    if (await isReachableUrl(streamHls, originReferer)) {
      return {
        streamingUrl: buildSignedManifestProxyUrl(streamHls, originReferer),
        thumbnail,
      };
    }

    return { streamingUrl: null, thumbnail };
  } catch {
    return { streamingUrl: null, thumbnail: null };
  }
}
