import type { Metadata } from 'next';
import './globals.css';
import Navbar from '@/components/Navbar';
import Link from 'next/link';

export const metadata: Metadata = {
  metadataBase: new URL('https://movflix.live'),
  title: 'MovFlix Streaming — Películas, Series y Animes Online HD',
  description:
    'Disfruta de películas, series y animes en Español Latino, Castellano y Subtitulado en MovFlix.',
  applicationName: 'MovFlix',
  keywords: [
    'MovFlix',
    'movflix.live',
    'películas online',
    'series online',
    'anime online',
    'español latino',
    'castellano',
  ],
  openGraph: {
    type: 'website',
    locale: 'es_ES',
    url: 'https://movflix.live',
    siteName: 'MovFlix',
    title: 'MovFlix Streaming — Películas, Series y Animes Online HD',
    description:
      'Disfruta de películas, series y animes en Español Latino, Castellano y Subtitulado en MovFlix.',
    images: [
      {
        url: '/logo.png',
        alt: 'MovFlix',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MovFlix Streaming — Películas, Series y Animes Online HD',
    description:
      'Disfruta de películas, series y animes en Español Latino, Castellano y Subtitulado en MovFlix.',
    images: ['/logo.png'],
  },
  robots: {
    index: true,
    follow: true,
  },
  referrer: 'no-referrer',
};

const WEBSITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'MovFlix',
  alternateName: 'MovFlix Streaming',
  url: 'https://movflix.live',
  potentialAction: {
    '@type': 'SearchAction',
    target: 'https://movflix.live/catalog?q={search_term_string}',
    'query-input': 'required name=search_term_string',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className="dark">
      <body className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100 antialiased selection:bg-red-600 selection:text-white">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(WEBSITE_JSON_LD) }}
        />
        <Navbar />
        <main className="flex-1">{children}</main>
        <footer className="border-t border-zinc-900 bg-zinc-950/90 py-10 mt-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
            <div className="flex flex-wrap items-center gap-3">
              <img
                src="/logo.png"
                alt="MovFlix"
                className="h-9 w-auto object-contain"
              />
              <span>© 2025–{new Date().getFullYear()} Todos los derechos reservados</span>
              <span className="hidden sm:inline">•</span>
              <span className="hidden sm:inline">Películas, Series y Animes Online HD</span>
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <Link href="/" className="hover:text-zinc-300 transition">
                Inicio
              </Link>
              <Link href="/catalog?type=movies" className="hover:text-zinc-300 transition">
                Películas
              </Link>
              <Link href="/catalog?type=series" className="hover:text-zinc-300 transition">
                Series
              </Link>
              <Link href="/catalog?type=animes" className="hover:text-zinc-300 transition">
                Animes
              </Link>
              <Link
                href="/privacy-policy"
                className="text-zinc-400 hover:text-red-400 font-medium transition"
              >
                Privacy Policy
              </Link>
              <Link
                href="/terms-and-conditions"
                className="text-zinc-400 hover:text-red-400 font-medium transition"
              >
                Terms and Conditions
              </Link>
              <Link
                href="/contact"
                className="text-zinc-400 hover:text-red-400 font-medium transition"
              >
                Contacto
              </Link>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
