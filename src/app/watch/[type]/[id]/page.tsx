import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RowDataPacket } from 'mysql2';
import {
  withDb,
  normalizeImageUrl,
  isDatabaseConfiguredAsync,
} from '@/lib/db';
import {
  decodeMediaToken,
  buildMediaWatchParam,
  PublicMediaType,
} from '@/lib/media-id';
import WatchClient from './WatchClient';

function fallbackTitleFromSlug(rawParam: string): string {
  const lastDash = rawParam.lastIndexOf('-');
  if (lastDash <= 0) return 'Ver contenido';
  const slugPart = rawParam.slice(0, lastDash).replace(/-/g, ' ').trim();
  if (!slugPart) return 'Ver contenido';
  return slugPart.replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ type: string; id: string }>;
}): Promise<Metadata> {
  const { type, id } = await params;

  if (!['movies', 'series', 'animes'].includes(type)) {
    return {
      title: 'Contenido no encontrado — MovFlix',
      robots: { index: false, follow: false },
    };
  }

  const mediaType = type as PublicMediaType;
  const decodedId = decodeMediaToken(mediaType, id);
  if (!decodedId) {
    return {
      title: 'Contenido no encontrado — MovFlix',
      robots: { index: false, follow: false },
    };
  }

  let title = fallbackTitleFromSlug(id);
  let description = `Ver ${title} online en HD en MovFlix.`;
  let imageUrl = '/logo.png';
  let canonicalParam = id;

  try {
    if (await isDatabaseConfiguredAsync()) {
      const cfg =
        mediaType === 'movies'
          ? { table: 'movies', col: 'title' }
          : mediaType === 'series'
          ? { table: 'series', col: 'name' }
          : { table: 'animes', col: 'name' };

      const row = await Promise.race([
        withDb(async (conn) => {
          const [rows] = await conn.query<RowDataPacket[]>(
            `SELECT ${cfg.col} AS title, original_name, overview, poster_path, backdrop_path_tv, backdrop_path
             FROM ${cfg.table}
             WHERE id = ? AND active = 1
             LIMIT 1`,
            [decodedId]
          );
          return rows?.[0] || null;
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);

      if (row) {
        const dbTitle = String(row.title || row.original_name || '').trim();
        if (dbTitle) {
          title = dbTitle;
          canonicalParam = buildMediaWatchParam(mediaType, decodedId, dbTitle);
        }
        const rawOverview = String(row.overview || '').trim();
        if (rawOverview) {
          description = rawOverview.slice(0, 160);
        }
        const img = normalizeImageUrl(
          row.backdrop_path_tv || row.backdrop_path || row.poster_path,
          'w500'
        );
        if (img) {
          imageUrl = img;
        }
      }
    }
  } catch {
    // Usar metadatos de respaldo si MySQL no responde durante el renderizado
  }

  const typeLabel =
    mediaType === 'movies'
      ? 'Película'
      : mediaType === 'series'
      ? 'Serie'
      : 'Anime';
  const fullTitle = `${title} (${typeLabel} Online HD) — MovFlix`;
  const canonicalPath = `/watch/${mediaType}/${canonicalParam}`;

  return {
    title: fullTitle,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      type: 'video.other',
      title: fullTitle,
      description,
      url: canonicalPath,
      images: [{ url: imageUrl, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: fullTitle,
      description,
      images: [imageUrl],
    },
  };
}

export default async function WatchPage({
  params,
}: {
  params: Promise<{ type: string; id: string }>;
}) {
  const { type, id } = await params;

  if (!['movies', 'series', 'animes'].includes(type)) {
    notFound();
  }

  const decodedId = decodeMediaToken(type, id);
  if (!decodedId) {
    notFound();
  }

  return <WatchClient type={type} id={id} />;
}
