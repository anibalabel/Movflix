import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const BLOCKED_PREFIXES = [
  '/.env',
  '/.db-config',
  '/.git',
  '/.aws',
  '/.ssh',
  '/wp-admin',
  '/wp-login',
  '/wp-content',
  '/wp-includes',
  '/xmlrpc.php',
  '/phpinfo',
  '/phpmyadmin',
  '/vendor/phpunit',
];

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname.toLowerCase();

  if (
    BLOCKED_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    pathname.endsWith('.env') ||
    pathname.endsWith('.sql') ||
    pathname.endsWith('.bak')
  ) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  // Redirigir www.movflix.live al dominio canónico https://movflix.live (sin usar request.url interno localhost:3000)
  const rawHost = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  const hostWithoutPort = rawHost.split(':')[0];

  if (hostWithoutPort === 'www.movflix.live') {
    const targetUrl = new URL(
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
      'https://movflix.live'
    );
    return NextResponse.redirect(targetUrl, 308);
  }

  return NextResponse.next();
}

