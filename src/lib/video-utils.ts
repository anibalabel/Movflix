export interface RawVideoLink {
  id: number;
  server: string | null;
  header: string | null;
  link: string;
  lang: string | null;
  quality?: string | null;
  video_name?: string | null;
  hd?: number | string | null;
  embed: number | string | null;
  youtubelink: number | string | null;
  hls: number | string | null;
  supported_hosts: number | string | null;
}

export type LanguageCode = 'LAT' | 'CAST' | 'SUB' | 'ESP';

export interface NormalizedVideoLink extends RawVideoLink {
  langCode: LanguageCode;
  langLabel: string;
  langFlag: string;
  serverLabel: string;
  playerType:
    | 'vidara'
    | 'streamwish'
    | 'uqload'
    | 'earnvids'
    | 'streamtape'
    | 'vidsonic'
    | 'flyfile'
    | 'mixdrop'
    | 'dropload'
    | 'streamcash'
    | 'vidmoly'
    | 'lulustream'
    | 'hls'
    | 'mp4'
    | 'youtube'
    | 'embed';
  playbackUrl: string;
  vidaraFilecode: string | null;
  streamwishFilecode: string | null;
  uqloadFilecode: string | null;
  earnvidsFilecode: string | null;
  streamtapeFilecode: string | null;
  vidsonicFilecode: string | null;
  flyfileFilecode: string | null;
  mixdropFilecode: string | null;
  droploadFilecode: string | null;
  streamcashFilecode: string | null;
  vidmolyFilecode: string | null;
  lulustreamFilecode: string | null;
  requiresAuth: boolean;
}

const STREAMTAPE_HOST_KEYWORDS = [
  'streamtape',
  'gettapeads',
  'tapewithadblock',
  'tapeadsenjoyer',
  'adblocktape',
  'watchadsontape',
  'shavetapeads',
  'antiadtape',
  'streamta.pe',
  'strtape',
  'stape.',
];

const VIDARA_HOST_KEYWORDS = ['vidara', 'ogbnequ'];

const EARNVIDS_HOST_KEYWORDS = [
  'earnvids',
  'morencius',
  'minochinos',
  'callistanise',
  'vidhide',
  'smoothpre',
  'vidembed',
  'earnv',
  'vidhigh',
];

const STREAMWISH_HOST_KEYWORDS = [
  'streamwish',
  'vibuxer',
  'hanerix',
  'masukestin',
  'hglink',
  'jefferycontrolmodel',
  'audinifer',
  'sfastwish',
  'flaswish',
  'obeywish',
  'cdnwish',
  'asnwish',
  'jodwish',
  'swish',
  'wishembed',
  'hlswish',
  'playerwish',
  'streamhg',
  'filesunny',
  'wishfast',
  'swdyu',
];

const MIXDROP_HOST_KEYWORDS = [
  'mixdrop',
  'mxdrop',
  'mdy48tn97',
  'mdfx9dc8n',
  'mdzsmutpcvykb',
];

const DROPLOAD_HOST_KEYWORDS = ['dropload', 'dr0pstream'];

const STREAMCASH_HOST_KEYWORDS = ['streamcash'];

const VIDMOLY_HOST_KEYWORDS = ['vidmoly'];

const LULUSTREAM_HOST_KEYWORDS = [
  'lulustream',
  'luluvdo',
  'luluvid',
  'lulu.st',
  'luplaylu',
  'lulup',
];

const KNOWN_SERVERS: Record<string, string> = {
  vidara: 'Vidara',
  ogbnequ: 'Vidara',
  streamwish: 'StreamWish',
  vibuxer: 'StreamWish',
  hanerix: 'StreamWish',
  masukestin: 'StreamWish',
  hglink: 'StreamWish',
  jefferycontrolmodel: 'StreamWish',
  audinifer: 'StreamWish',
  'filesunny-play': 'StreamWish',
  'filesunny-embed': 'StreamWish',
  'filesunny-stream': 'StreamWish',
  filesunny: 'StreamWish',
  doodstream: 'Doodstream',
  dood: 'Doodstream',
  playmogo: 'Doodstream',
  supervideo: 'SuperVideo',
  earnvids: 'EarnVids',
  vidhide: 'VidHide',
  morencius: 'EarnVids',
  minochinos: 'EarnVids',
  callistanise: 'EarnVids',
  smoothpre: 'EarnVids',
  'vidhigh-player': 'EarnVids',
  'vidhigh-embed': 'EarnVids',
  'vidhigh-stream': 'EarnVids',
  vidhigh: 'EarnVids',
  byse: 'Byse.sx',
  voe: 'VOE',
  uqload: 'Uqload',
  mixdrop: 'MixDrop',
  mxdrop: 'MixDrop',
  mdy48tn97: 'MixDrop',
  mdfx9dc8n: 'MixDrop',
  mdzsmutpcvykb: 'MixDrop',
  dropload: 'DropLoad',
  dr0pstream: 'DropLoad',
  streamcash: 'StreamCash',
  player4me: 'Player4Me',
  streamtape: 'Streamtape',
  gettapeads: 'Streamtape',
  tapewithadblock: 'Streamtape',
  tapeadsenjoyer: 'Streamtape',
  adblocktape: 'Streamtape',
  watchadsontape: 'Streamtape',
  shavetapeads: 'Streamtape',
  antiadtape: 'Streamtape',
  'streamta.pe': 'Streamtape',
  'stape.': 'Streamtape',
  vidsonic: 'Vidsonic',
  flyfile: 'FlyFile',
  'flyf.lat': 'FlyFile',
  vidsrc: 'VidSrc',
  moviepire: 'VidSrc',
  solidfiles: 'Solidfiles',
  'ok.ru': 'OK.ru',
  hxfile: 'HXFile',
  vidmoly: 'Vidmoly',
  lulustream: 'LuluStream',
  luluvdo: 'LuluStream',
  luluvid: 'LuluStream',
  luplaylu: 'LuluStream',
  'lulu.st': 'LuluStream',
  goodstream: 'Goodstream',
  bigwarp: 'Bigwarp',
  savefiles: 'Savefiles',
  docines: 'Docines',
  filemoon: 'FileMoon',
  vidoza: 'Vidoza',
  fembed: 'Fembed',
  mp4upload: 'Mp4Upload',
  yourupload: 'YourUpload',
};

const GENERIC_SERVER_TAGS = new Set([
  'LAT',
  'CAST',
  'SUB',
  'SPANISH',
  'ESPANOL LATINO',
  'ESPAÑOL LATINO',
  '480P',
  '720P',
  '1080P',
  '1080P HD',
  '4K',
  'AUTO',
  'HD',
  'CAM',
  'BR SCREENER',
  'OTROS',
]);

export function normalizeLanguage(
  rawLang: string | null | undefined,
  rawServer: string | null | undefined
): { code: LanguageCode; label: string; flag: string } {
  const combined = `${rawLang || ''} ${rawServer || ''}`.toUpperCase();

  if (
    combined.includes('LAT') ||
    combined.includes('LATINO') ||
    combined.includes('MEX')
  ) {
    return { code: 'LAT', label: 'Latino', flag: '🇲🇽' };
  }

  if (
    combined.includes('CAST') ||
    combined.includes('CASTELLANO') ||
    combined.includes('ESPAÑA') ||
    combined.includes('SPANISH')
  ) {
    return { code: 'CAST', label: 'Castellano', flag: '🇪🇸' };
  }

  if (
    combined.includes('SUB') ||
    combined.includes('VOS') ||
    combined.includes('ENG') ||
    combined.includes('JAP') ||
    combined.includes('ORIGINAL')
  ) {
    return { code: 'SUB', label: 'Subtitulado', flag: '🇺🇸' };
  }

  return { code: 'LAT', label: 'Latino / Español', flag: '🇲🇽' };
}

export function extractCleanServerName(
  rawServer: string | null | undefined,
  rawHeader: string | null | undefined,
  link: string
): string {
  const s = (rawServer || '').trim();
  const h = (rawHeader || '').trim();

  // First check if the link domain itself matches a known server (handles cases where header='Vidara' but link is streamwish.fun)
  try {
    const url = new URL(link);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();
    for (const [key, friendly] of Object.entries(KNOWN_SERVERS)) {
      if (host.includes(key)) {
        return friendly;
      }
    }
  } catch {
    // ignore URL parse error
  }

  const candidates = [h, s].filter(Boolean);

  for (const candidate of candidates) {
    if (GENERIC_SERVER_TAGS.has(candidate.toUpperCase())) {
      continue;
    }
    const cleanPart = candidate.split('=')[0].trim();
    const lowerPart = cleanPart.toLowerCase();
    for (const [key, friendly] of Object.entries(KNOWN_SERVERS)) {
      if (lowerPart.includes(key)) {
        return friendly;
      }
    }
    return cleanPart.replace(/\.(com|io|cc|fun|to|net|org|bz|is|sx|so|vc|ps)$/i, '');
  }

  return h || s || 'Servidor Principal';
}

export function getYouTubeEmbedUrl(url: string): string | null {
  const trimmed = (url || '').trim();
  if (!trimmed) return null;

  // ID directo de YouTube (11 caracteres)
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return `https://www.youtube.com/embed/${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtu.be')) {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      if (parsed.pathname.startsWith('/embed/')) {
        return trimmed;
      }
      const v = parsed.searchParams.get('v');
      if (v) {
        return `https://www.youtube.com/embed/${v}`;
      }
      const pathMatch = parsed.pathname.match(
        /^\/(?:shorts|live|v)\/([a-zA-Z0-9_-]+)/i
      );
      if (pathMatch?.[1]) {
        return `https://www.youtube.com/embed/${pathMatch[1]}`;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Extrae el filecode de Vidara si el enlace pertenece a un dominio de Vidara
 * (ej. https://vidara.so/v/bqNlDdazNYOEt o https://vidara.to/e/dkTOmUUzGpzv -> "bqNlDdazNYOEt")
 */
export function extractVidaraFilecode(link: string): string | null {
  try {
    const url = new URL(link.trim());
    const host = url.hostname.toLowerCase();
    if (!VIDARA_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      return null;
    }
    const match = url.pathname.match(/\/(?:v|e|embed|d)\/([a-zA-Z0-9_-]+)/i);
    if (match && match[1]) {
      return match[1];
    }
  } catch {
    // Fallback regex
    const lower = link.toLowerCase();
    if (VIDARA_HOST_KEYWORDS.some((kw) => lower.includes(kw))) {
      const match = link.match(/\/(?:v|e|embed|d)\/([a-zA-Z0-9_-]+)/i);
      if (match && match[1]) return match[1];
    }
  }
  return null;
}

/**
 * Extrae el filecode de StreamWish (o de cualquiera de sus dominios espejo en la BD)
 * (ej. https://streamwish.fun/e/dpvxt82avem2 o https://masukestin.com/e/xudxdrmuetyg -> "dpvxt82avem2")
 */
export function extractStreamWishFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isStreamWishDomain = false;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (STREAMWISH_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isStreamWishDomain = true;
    }
  } catch {
    // ignore
  }

  const meta = `${rawServer || ''} ${rawHeader || ''}`.toLowerCase();
  const isStreamWishMeta =
    meta.includes('streamwish') || meta.includes('vibuxer');

  // Excluir dominios que pertenecen a otros servidores (como minochinos que a veces tiene header StreamWish pero ruta /embed/)
  if (!isStreamWishDomain && !isStreamWishMeta) {
    return null;
  }

  if (!isStreamWishDomain && trimmed.toLowerCase().includes('minochinos')) {
    return null;
  }

  const match = trimmed.match(/\/(?:e|v|f|d|embed)\/([a-zA-Z0-9_-]+)/i);
  if (match && match[1]) {
    return match[1];
  }

  if (isStreamWishDomain) {
    try {
      const segments = new URL(trimmed).pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1];
      if (last && last.toLowerCase() !== 'embed' && last.toLowerCase() !== 'e') {
        return last;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Extrae el filecode de Uqload (ej. https://uqload.is/embed-ech9olnz8v3i.html o https://uqload.vc/e/gp47l81u4694 -> "ech9olnz8v3i")
 */
export function extractUqloadFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  const combined = `${rawServer || ''} ${rawHeader || ''} ${trimmed}`.toLowerCase();
  if (!combined.includes('uqload')) {
    return null;
  }

  const match = trimmed.match(
    /(?:embed-|\/(?:e|v|d|embed)\/)([a-zA-Z0-9_-]+)/i
  );
  if (match && match[1]) {
    return match[1];
  }

  const htmlMatch = trimmed.match(/\/([a-zA-Z0-9_-]+)\.html/i);
  if (htmlMatch && htmlMatch[1]) {
    return htmlMatch[1].replace(/^embed-/i, '');
  }

  return null;
}

/**
 * Extrae el filecode de EarnVids / VidHide / Morencius
 * (ej. https://morencius.com/embed/hkfu8o6gimjm o https://earnvids.com/e/hkfu8o6gimjm -> "hkfu8o6gimjm")
 */
export function extractEarnVidsFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isEarnVidsDomain = false;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (EARNVIDS_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isEarnVidsDomain = true;
    }
  } catch {
    // ignore
  }

  const combined = `${rawHeader || ''} ${rawServer || ''} ${trimmed}`.toLowerCase();
  if (!isEarnVidsDomain && !EARNVIDS_HOST_KEYWORDS.some((kw) => combined.includes(kw))) {
    return null;
  }

  // 1. Probar ruta estándar /embed/code, /e/code, /v/code, /d/code
  const pathMatch = trimmed.match(/\/(?:embed|e|v|d)\/([a-zA-Z0-9_-]+)/i);
  if (pathMatch && pathMatch[1] && pathMatch[1].toLowerCase() !== 'embed') {
    return pathMatch[1];
  }

  // 2. Probar último segmento del path si no es 'embed'
  try {
    const url = new URL(trimmed);
    const segments = url.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && last.toLowerCase() !== 'embed' && last.toLowerCase() !== 'e') {
      return last;
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Extrae el filecode de Streamtape o cualquiera de sus dominios espejo
 * (ej. https://streamtape.com/e/ABCD1234 o https://gettapeads.com/v/ABCD1234 -> "ABCD1234")
 */
export function extractStreamtapeFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isStreamtapeDomain = false;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (STREAMTAPE_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isStreamtapeDomain = true;
    }
  } catch {
    // ignore
  }

  const combined = `${rawHeader || ''} ${rawServer || ''} ${trimmed}`.toLowerCase();
  if (
    !isStreamtapeDomain &&
    !STREAMTAPE_HOST_KEYWORDS.some((kw) => combined.includes(kw))
  ) {
    return null;
  }

  const pathMatch = trimmed.match(/\/(?:e|v|embed|d)\/([a-zA-Z0-9_-]+)/i);
  if (pathMatch?.[1] && pathMatch[1].toLowerCase() !== 'e') {
    return pathMatch[1];
  }

  return null;
}

/**
 * Extrae el filecode de Vidsonic (ej. https://vidsonic.net/e/abc123 o https://vidsonic.org/embed-abc123.html)
 */
export function extractVidsonicFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  const combined = `${rawHeader || ''} ${rawServer || ''} ${trimmed}`.toLowerCase();
  if (!combined.includes('vidsonic')) {
    return null;
  }

  const pathMatch = trimmed.match(
    /(?:embed-|\/(?:e|v|d|embed)\/)([a-zA-Z0-9_-]+)(?:\.html)?/i
  );
  if (pathMatch?.[1] && pathMatch[1].toLowerCase() !== 'embed') {
    return pathMatch[1];
  }

  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1]?.replace(/\.html$/i, '');
    if (last && last.toLowerCase() !== 'embed' && last.toLowerCase() !== 'e') {
      return last;
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Extrae el filecode de FlyFile soportando rutas `/v/`, `/e/` y `/embed/`
 * (ej. https://flyf.lat/v/eexZHl8yJ5flFcX, https://flyf.lat/e/..., https://flyf.lat/embed/YUTnU0OrhJJP7eA)
 */
export function extractFlyfileFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isFlyfileDomain = false;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (host.includes('flyfile') || host.includes('flyf.')) {
      isFlyfileDomain = true;
    }
  } catch {
    // ignore
  }

  const meta = `${rawHeader || ''} ${rawServer || ''}`.toLowerCase();
  const isFlyfileMeta =
    meta.includes('flyfile') || meta.includes('flyf.lat');

  if (!isFlyfileDomain && !isFlyfileMeta) {
    return null;
  }

  const generic = new Set(['v', 'e', 'embed', 'd']);
  const pathMatch = trimmed.match(/\/(?:v|e|embed|d)\/([a-zA-Z0-9_-]+)/i);
  if (pathMatch?.[1] && !generic.has(pathMatch[1].toLowerCase())) {
    return pathMatch[1];
  }

  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    if (last && !generic.has(last.toLowerCase()) && /^[a-zA-Z0-9_-]+$/.test(last)) {
      return last;
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Construye la URL HLS master.m3u8 de FlyFile a partir de la respuesta JSON de /api/streaming/assign.
 */
export function buildFlyfileMasterUrl(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const inner =
    root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : root;

  const direct =
    typeof inner.streaming_url === 'string'
      ? inner.streaming_url.trim()
      : typeof inner.streamUrl === 'string'
      ? inner.streamUrl.trim()
      : '';
  if (/^https?:\/\/.+\.m3u8/i.test(direct)) {
    return direct;
  }

  const rawBase = String(inner.url || '').trim().replace(/\/+$/, '');
  const token = String(inner.token || '').trim().replace(/^\/+|\/+$/g, '');
  if (!rawBase || !token) return null;

  try {
    const parsed = new URL(rawBase);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return `${rawBase}/hls/${token}/master.m3u8`;
  } catch {
    return null;
  }
}

/**
 * Extrae el filecode de MixDrop o de sus dominios espejo
 * (ej. https://mixdrop.ps/e/z11kz3kdb37w1x -> "z11kz3kdb37w1x")
 */
export function extractMixdropFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isMixdropDomain = false;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (MIXDROP_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isMixdropDomain = true;
    }
  } catch {
    // ignore
  }

  const meta = `${rawHeader || ''} ${rawServer || ''}`.toLowerCase();
  const isMixdropMeta = MIXDROP_HOST_KEYWORDS.some((kw) => meta.includes(kw));
  if (!isMixdropDomain && !isMixdropMeta) {
    return null;
  }

  const generic = new Set(['e', 'f', 'v', 'embed', 'd']);
  const pathMatch = trimmed.match(/\/(?:e|f|v|embed|d)\/([a-zA-Z0-9_-]+)/i);
  if (pathMatch?.[1] && !generic.has(pathMatch[1].toLowerCase())) {
    return pathMatch[1];
  }

  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || '';
    if (last && !generic.has(last.toLowerCase()) && /^[a-zA-Z0-9_-]+$/.test(last)) {
      return last;
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Extrae el filecode de DropLoad o de sus dominios espejo
 * (ej. https://dr0pstream.com/e/hjtxggtqtyj1 -> "hjtxggtqtyj1")
 */
export function extractDroploadFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isDroploadDomain = false;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (DROPLOAD_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isDroploadDomain = true;
    }
  } catch {
    // ignore
  }

  const meta = `${rawHeader || ''} ${rawServer || ''}`.toLowerCase();
  const isDroploadMeta = DROPLOAD_HOST_KEYWORDS.some((kw) => meta.includes(kw));
  if (!isDroploadDomain && !isDroploadMeta) {
    return null;
  }

  const embedHtmlMatch = trimmed.match(
    /\/embed-([a-zA-Z0-9_-]+)(?:\.html)?/i
  );
  if (embedHtmlMatch?.[1]) {
    return embedHtmlMatch[1];
  }

  const generic = new Set(['e', 'f', 'v', 'embed', 'd']);
  const pathMatch = trimmed.match(/\/(?:e|f|v|embed|d)\/([a-zA-Z0-9_-]+)/i);
  if (pathMatch?.[1] && !generic.has(pathMatch[1].toLowerCase())) {
    return pathMatch[1];
  }

  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = (segments[segments.length - 1] || '').replace(/\.html$/i, '');
    if (
      last &&
      !generic.has(last.toLowerCase()) &&
      /^[a-zA-Z0-9_-]+$/.test(last)
    ) {
      return last;
    }
  } catch {
    if (!trimmed.includes('/') && /^[a-zA-Z0-9_-]{6,}$/.test(trimmed)) {
      return trimmed;
    }
  }

  return null;
}

/**
 * Normaliza enlaces de servidores embed como Vidara que en la BD vienen con `/v/`
 * (ej. https://vidara.so/v/qo1LOLLEEEw3i -> https://vidara.so/e/qo1LOLLEEEw3i)
 */
export function normalizeEmbedPlaybackUrl(
  rawLink: string,
  rawServer: string | null | undefined,
  rawHeader: string | null | undefined
): string {
  const link = rawLink.trim();
  const combinedMeta = `${rawHeader || ''} ${rawServer || ''} ${link}`.toLowerCase();

  if (VIDARA_HOST_KEYWORDS.some((kw) => combinedMeta.includes(kw))) {
    return link.replace(/\/v\/([^/?#]+)/i, '/e/$1');
  }

  // Si es un dominio espejo de StreamWish en modo embed, normalizar a streamwish.fun/e/{code}
  // (respetando URLs directas del reproductor SPA filesunny* que usan códigos propios)
  const swCode = extractStreamWishFilecode(link, rawServer, rawHeader);
  if (swCode) {
    return /^https?:\/\/[^/]*filesunny/i.test(link)
      ? link
      : `https://streamwish.fun/e/${swCode}`;
  }

  // Si es un enlace antiguo de Uqload (/embed-{code}.html), normalizar a https://uqload.vc/e/{code}
  const uqCode = extractUqloadFilecode(link, rawServer, rawHeader);
  if (uqCode) {
    return `https://uqload.vc/e/${uqCode}`;
  }

  // Migrar enlaces antiguos de vidsonic.org al dominio activo vidsonic.net
  if (link.toLowerCase().includes('vidsonic.org')) {
    return link.replace(/vidsonic\.org/gi, 'vidsonic.net');
  }

  // Normalizar enlaces /f/ de MixDrop a /e/ para embeds válidos
  if (MIXDROP_HOST_KEYWORDS.some((kw) => combinedMeta.includes(kw))) {
    return link.replace(/\/f\/([^/?#]+)/i, '/e/$1');
  }

  // Normalizar enlaces de DropLoad / dropload.io al dominio activo dr0pstream.com/e/{code}
  const droploadCode = extractDroploadFilecode(link, rawServer, rawHeader);
  if (droploadCode) {
    return `https://dr0pstream.com/e/${droploadCode}`;
  }

  return link;
}

/**
 * Extrae el filecode de StreamCash (ej. https://streamcash.to/embed/3b1gBnk1Qu -> "3b1gBnk1Qu")
 */
export function extractStreamcashFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isStreamcashDomain = false;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    if (STREAMCASH_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isStreamcashDomain = true;
    }
  } catch {
    // ignore
  }

  const combined = `${rawHeader || ''} ${rawServer || ''} ${trimmed}`.toLowerCase();
  if (
    !isStreamcashDomain &&
    !STREAMCASH_HOST_KEYWORDS.some((kw) => combined.includes(kw))
  ) {
    return null;
  }

  const pathMatch = trimmed.match(/\/(?:embed|e|v|d)\/([a-zA-Z0-9_-]+)/i);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  try {
    const segments = new URL(trimmed).pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && !['embed', 'e', 'v', 'd'].includes(last.toLowerCase())) {
      return last;
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Extrae el filecode de Vidmoly (ej. https://vidmoly.biz/embed-6eav857t8fx6.html -> "6eav857t8fx6")
 */
export function extractVidmolyFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isVidmolyDomain = false;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    if (VIDMOLY_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isVidmolyDomain = true;
    }
  } catch {
    // ignore
  }

  const combined = `${rawHeader || ''} ${rawServer || ''} ${trimmed}`.toLowerCase();
  if (
    !isVidmolyDomain &&
    !VIDMOLY_HOST_KEYWORDS.some((kw) => combined.includes(kw))
  ) {
    return null;
  }

  const embedMatch = trimmed.match(/\/embed-([a-zA-Z0-9_-]+)(?:\.html)?/i);
  if (embedMatch?.[1]) return embedMatch[1];

  const pathMatch = trimmed.match(/\/(?:embed|e|v|d|w)\/([a-zA-Z0-9_-]+)(?:\.html)?/i);
  if (pathMatch?.[1]) return pathMatch[1];

  try {
    const segments = new URL(trimmed).pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && !['embed', 'e', 'v', 'd', 'w'].includes(last.toLowerCase())) {
      return last.replace(/^embed-/i, '').replace(/\.html$/i, '');
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Extrae el filecode de LuluStream (ej. https://luplaylu.com/e/ldx2gjayv4ae -> "ldx2gjayv4ae")
 * También reconoce el servidor por nombre/header si cambia de dominio.
 */
export function extractLulustreamFilecode(
  link: string,
  rawServer?: string | null,
  rawHeader?: string | null
): string | null {
  const trimmed = (link || '').trim();
  if (!trimmed) return null;

  let isLulustreamDomain = false;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    if (LULUSTREAM_HOST_KEYWORDS.some((kw) => host.includes(kw))) {
      isLulustreamDomain = true;
    }
  } catch {
    // ignore
  }

  const combined = `${rawHeader || ''} ${rawServer || ''} ${trimmed}`.toLowerCase();
  if (
    !isLulustreamDomain &&
    !LULUSTREAM_HOST_KEYWORDS.some((kw) => combined.includes(kw))
  ) {
    return null;
  }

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

  return null;
}

export function classifyVideoLink(video: RawVideoLink): NormalizedVideoLink {
  const rawLink = (video.link || '').trim();
  const link = normalizeEmbedPlaybackUrl(rawLink, video.server, video.header);
  const vidaraFilecode = extractVidaraFilecode(rawLink);
  const streamwishFilecode = extractStreamWishFilecode(
    rawLink,
    video.server,
    video.header
  );
  const uqloadFilecode = extractUqloadFilecode(
    rawLink,
    video.server,
    video.header
  );
  const earnvidsFilecode = extractEarnVidsFilecode(
    rawLink,
    video.server,
    video.header
  );
  const streamtapeFilecode = extractStreamtapeFilecode(
    rawLink,
    video.server,
    video.header
  );
  const vidsonicFilecode = extractVidsonicFilecode(
    rawLink,
    video.server,
    video.header
  );
  const flyfileFilecode = extractFlyfileFilecode(
    rawLink,
    video.server,
    video.header
  );
  const mixdropFilecode = extractMixdropFilecode(
    rawLink,
    video.server,
    video.header
  );
  const droploadFilecode = extractDroploadFilecode(
    rawLink,
    video.server,
    video.header
  );
  const streamcashFilecode = extractStreamcashFilecode(
    rawLink,
    video.server,
    video.header
  );
  const vidmolyFilecode = extractVidmolyFilecode(
    rawLink,
    video.server,
    video.header
  );
  const lulustreamFilecode = extractLulustreamFilecode(
    rawLink,
    video.server,
    video.header
  );

  const isHlsFlag = Number(video.hls) === 1;
  const isYoutubeFlag = Number(video.youtubelink) === 1;
  const isEmbedFlag = Number(video.embed) === 1;
  const isSupportedHostFlag = Number(video.supported_hosts) === 1;

  const lowerLink = link.toLowerCase();
  const { code, label, flag } = normalizeLanguage(video.lang, video.server);
  const serverLabel = extractCleanServerName(video.server, video.header, link);

  const isDirectVideoFile =
    (lowerLink.endsWith('.mp4') ||
      lowerLink.endsWith('.mkv') ||
      lowerLink.endsWith('.webm') ||
      lowerLink.includes('.mp4?')) &&
    !lowerLink.includes('/e/') &&
    !lowerLink.includes('/embed');

  let playerType:
    | 'vidara'
    | 'streamwish'
    | 'uqload'
    | 'earnvids'
    | 'streamtape'
    | 'vidsonic'
    | 'flyfile'
    | 'mixdrop'
    | 'dropload'
    | 'streamcash'
    | 'vidmoly'
    | 'lulustream'
    | 'hls'
    | 'mp4'
    | 'youtube'
    | 'embed' = 'embed';
  let playbackUrl = link;

  const getFlyfilePlaybackUrl = (code: string) =>
    link.startsWith('http') ? link : `https://flyf.lat/embed/${code}`;
  const getDroploadPlaybackUrl = (code: string) =>
    link.startsWith('http') &&
    !/dropload\.io/i.test(link) &&
    /\/(?:e\/|embed-)/i.test(link)
      ? link
      : `https://dr0pstream.com/e/${code}`;
  const getEarnvidsPlaybackUrl = (code: string) =>
    /^https?:\/\/[^/]*vidhigh/i.test(link.trim())
      ? link.trim()
      : `https://morencius.com/embed/${code}`;
  const getStreamwishPlaybackUrl = (code: string) =>
    /^https?:\/\/[^/]*filesunny/i.test(link.trim())
      ? link.trim()
      : `https://streamwish.fun/e/${code}`;
  const getStreamcashPlaybackUrl = (code: string) =>
    `https://streamcash.to/embed/${code}`;
  const getVidmolyPlaybackUrl = (code: string) =>
    link.startsWith('http') && /vidmoly/i.test(link)
      ? link
      : `https://vidmoly.biz/embed-${code}.html`;
  const getLulustreamPlaybackUrl = (code: string) =>
    link.startsWith('http') ? link : `https://luplaylu.com/e/${code}`;

  const isYouTubeLink =
    isYoutubeFlag ||
    lowerLink.includes('youtube.com/') ||
    lowerLink.includes('youtu.be/') ||
    lowerLink.includes('youtube-nocookie.com/');

  // Regla principal de `supported_hosts`:
  // YouTube siempre se convierte a /embed/<id> aunque venga con supported_hosts == 1.
  // Los extractores propios requieren `supported_hosts == 1`, excepto FlyFile, DropLoad, EarnVids/VidHide y StreamWish que extraen HLS también con `supported_hosts == 0`.
  if (isYouTubeLink) {
    playerType = 'youtube';
    playbackUrl = getYouTubeEmbedUrl(link) || link;
  } else if (isSupportedHostFlag) {
    if (vidaraFilecode) {
      playerType = 'vidara';
    } else if (streamwishFilecode) {
      playerType = 'streamwish';
      playbackUrl = getStreamwishPlaybackUrl(streamwishFilecode);
    } else if (uqloadFilecode) {
      playerType = 'uqload';
      playbackUrl = `https://uqload.vc/e/${uqloadFilecode}`;
    } else if (earnvidsFilecode) {
      playerType = 'earnvids';
      playbackUrl = getEarnvidsPlaybackUrl(earnvidsFilecode);
    } else if (streamtapeFilecode) {
      playerType = 'streamtape';
      playbackUrl = `https://streamtape.com/e/${streamtapeFilecode}`;
    } else if (vidsonicFilecode) {
      playerType = 'vidsonic';
      playbackUrl = link.startsWith('http')
        ? link
        : `https://vidsonic.net/e/${vidsonicFilecode}`;
    } else if (flyfileFilecode) {
      playerType = 'flyfile';
      playbackUrl = getFlyfilePlaybackUrl(flyfileFilecode);
    } else if (mixdropFilecode) {
      playerType = 'mixdrop';
      playbackUrl = link.startsWith('http')
        ? link
        : `https://mixdrop.ps/e/${mixdropFilecode}`;
    } else if (droploadFilecode) {
      playerType = 'dropload';
      playbackUrl = getDroploadPlaybackUrl(droploadFilecode);
    } else if (streamcashFilecode) {
      playerType = 'streamcash';
      playbackUrl = getStreamcashPlaybackUrl(streamcashFilecode);
    } else if (vidmolyFilecode) {
      playerType = 'vidmoly';
      playbackUrl = getVidmolyPlaybackUrl(vidmolyFilecode);
    } else if (lulustreamFilecode) {
      playerType = 'lulustream';
      playbackUrl = getLulustreamPlaybackUrl(lulustreamFilecode);
    } else {
      playerType = 'embed';
    }
  } else if (flyfileFilecode) {
    playerType = 'flyfile';
    playbackUrl = getFlyfilePlaybackUrl(flyfileFilecode);
  } else if (droploadFilecode) {
    playerType = 'dropload';
    playbackUrl = getDroploadPlaybackUrl(droploadFilecode);
  } else if (earnvidsFilecode) {
    playerType = 'earnvids';
    playbackUrl = getEarnvidsPlaybackUrl(earnvidsFilecode);
  } else if (streamwishFilecode) {
    playerType = 'streamwish';
    playbackUrl = getStreamwishPlaybackUrl(streamwishFilecode);
  } else if (streamcashFilecode) {
    playerType = 'streamcash';
    playbackUrl = getStreamcashPlaybackUrl(streamcashFilecode);
  } else if (vidmolyFilecode) {
    playerType = 'vidmoly';
    playbackUrl = getVidmolyPlaybackUrl(vidmolyFilecode);
  } else if (lulustreamFilecode) {
    playerType = 'lulustream';
    playbackUrl = getLulustreamPlaybackUrl(lulustreamFilecode);
  }
  // Rule 1: HLS (.m3u8 or hls == 1 when not a direct .mp4 file)
  else if (lowerLink.includes('.m3u8') || (isHlsFlag && !isDirectVideoFile)) {
    playerType = 'hls';
  }
  // Rule 3: Direct MP4 / MKV (when embed == 0 and supported_hosts == 0)
  else if (!isEmbedFlag && !isSupportedHostFlag && isDirectVideoFile) {
    playerType = 'mp4';
  }
  // Rule 4: Default / embed == 1
  else {
    playerType = 'embed';
  }

  return {
    ...video,
    langCode: code,
    langLabel: label,
    langFlag: flag,
    serverLabel,
    playerType,
    playbackUrl,
    vidaraFilecode,
    streamwishFilecode,
    uqloadFilecode,
    earnvidsFilecode,
    streamtapeFilecode,
    vidsonicFilecode,
    flyfileFilecode,
    mixdropFilecode,
    droploadFilecode,
    streamcashFilecode,
    vidmolyFilecode,
    lulustreamFilecode,
    // Los videos con `supported_hosts == 1`, FlyFile, DropLoad, EarnVids/VidHide, StreamWish, StreamCash, Vidmoly o LuluStream requieren sesión iniciada (YouTube siempre es embed público)
    requiresAuth:
      playerType !== 'youtube' &&
      (isSupportedHostFlag ||
        playerType === 'flyfile' ||
        playerType === 'dropload' ||
        playerType === 'earnvids' ||
        playerType === 'streamwish' ||
        playerType === 'streamcash' ||
        playerType === 'vidmoly' ||
        playerType === 'lulustream'),
  };
}
