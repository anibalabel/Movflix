import crypto from 'crypto';

export type PublicMediaType = 'movies' | 'series' | 'animes';

const BASE62_ALPHABET =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BASE62_MAP = new Map<string, bigint>(
  BASE62_ALPHABET.split('').map((ch, idx) => [ch, BigInt(idx)])
);

const TOKEN_MAGIC = Buffer.from('MFX1', 'ascii');
const TOKEN_LENGTH = 22;
const U128_LIMIT = BigInt(1) << BigInt(128);

const TYPE_TO_CODE: Record<PublicMediaType, number> = {
  movies: 1,
  series: 2,
  animes: 3,
};

function getMediaCipherKey(): Buffer {
  const secret = process.env.JWT_SECRET || 'dooplex-media-id-secret-2026';
  return crypto
    .createHash('sha256')
    .update(`movflix-media-aes-v1:${secret}`)
    .digest();
}

export function normalizePublicMediaType(
  rawType: string | null | undefined
): PublicMediaType | null {
  const t = String(rawType || '').trim().toLowerCase();
  if (t === 'movie' || t === 'movies' || t === 'app\\movie') return 'movies';
  if (t === 'serie' || t === 'series' || t === 'app\\serie') return 'series';
  if (t === 'anime' || t === 'animes' || t === 'app\\anime') return 'animes';
  return null;
}

function bufferToBase62(buf: Buffer): string {
  let num = BigInt(`0x${buf.toString('hex')}`);
  if (num === BigInt(0)) return '0'.repeat(TOKEN_LENGTH);

  let out = '';
  const base = BigInt(62);
  while (num > BigInt(0)) {
    const rem = Number(num % base);
    out = BASE62_ALPHABET[rem] + out;
    num = num / base;
  }
  return out.padStart(TOKEN_LENGTH, '0');
}

function base62ToBuffer(token: string): Buffer | null {
  if (!/^[0-9a-zA-Z]{22}$/.test(token)) {
    return null;
  }

  let num = BigInt(0);
  const base = BigInt(62);
  for (const ch of token) {
    const val = BASE62_MAP.get(ch);
    if (val === undefined) return null;
    num = num * base + val;
  }

  if (num < BigInt(0) || num >= U128_LIMIT) {
    return null;
  }

  const hex = num.toString(16).padStart(32, '0');
  return Buffer.from(hex, 'hex');
}

/**
 * Cifra de forma determinista `(mediaType, numericId)` en un bloque AES-256 de 16 bytes
 * codificado en Base62 de 22 caracteres (sin IDs secuenciales ni longitud filtrada).
 */
export function encodeMediaToken(
  mediaType: PublicMediaType,
  numericId: number
): string {
  const typeCode = TYPE_TO_CODE[mediaType];
  if (!typeCode || !Number.isInteger(numericId) || numericId <= 0) {
    throw new Error(`Invalid media identifier for encoding: ${mediaType}:${numericId}`);
  }

  const plain = Buffer.alloc(16, 0);
  TOKEN_MAGIC.copy(plain, 0);
  plain[7] = typeCode;
  plain.writeBigUInt64BE(BigInt(numericId), 8);

  const cipher = crypto.createCipheriv('aes-256-ecb', getMediaCipherKey(), null);
  cipher.setAutoPadding(false);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return bufferToBase62(encrypted);
}

/**
 * Extrae el token cifrado final de un parámetro (`/watch/movies/titulo-<token>` o `<token>`),
 * descifra y valida la firma interna. Devuelve `null` para IDs numéricos planos (`655`).
 */
export function decodeMediaToken(
  expectedType: string | null | undefined,
  rawParam: string | null | undefined
): number | null {
  const mediaType = normalizePublicMediaType(expectedType);
  if (!mediaType) return null;

  const trimmed = String(rawParam || '').trim();
  if (!trimmed) return null;

  const lastDash = trimmed.lastIndexOf('-');
  const tokenPart = lastDash >= 0 ? trimmed.slice(lastDash + 1) : trimmed;

  const encrypted = base62ToBuffer(tokenPart);
  if (!encrypted) return null;

  try {
    const decipher = crypto.createDecipheriv('aes-256-ecb', getMediaCipherKey(), null);
    decipher.setAutoPadding(false);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);

    if (plain.length !== 16) return null;
    if (!plain.subarray(0, 4).equals(TOKEN_MAGIC)) return null;
    if (plain[4] !== 0 || plain[5] !== 0 || plain[6] !== 0) return null;
    if (plain[7] !== TYPE_TO_CODE[mediaType]) return null;

    const idBig = plain.readBigUInt64BE(8);
    if (idBig <= BigInt(0) || idBig > BigInt(Number.MAX_SAFE_INTEGER)) {
      return null;
    }

    return Number(idBig);
  } catch {
    return null;
  }
}

export function slugifyMediaTitle(title: string | null | undefined): string {
  const normalized = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
  return normalized;
}

export function buildMediaWatchParam(
  mediaType: PublicMediaType,
  numericId: number,
  title?: string | null
): string {
  const token = encodeMediaToken(mediaType, numericId);
  const slug = slugifyMediaTitle(title);
  return slug ? `${slug}-${token}` : token;
}

export function buildWatchPath(
  mediaType: PublicMediaType,
  numericId: number,
  title?: string | null
): string {
  return `/watch/${mediaType}/${buildMediaWatchParam(mediaType, numericId, title)}`;
}
