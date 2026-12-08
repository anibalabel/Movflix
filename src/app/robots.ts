import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/setup',
          '/dashboard',
          '/auth/',
          '/api/admin/',
          '/api/setup',
          '/api/auth/',
          '/api/favorites',
          '/api/movie-requests',
          '/api/plans',
        ],
      },
    ],
    sitemap: 'https://movflix.live/sitemap.xml',
  };
}
