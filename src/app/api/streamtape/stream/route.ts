import { NextRequest, NextResponse } from 'next/server';
import {
  STREAM_PROXY_CORS_HEADERS,
  handleSignedStreamProxy,
} from '@/lib/stream-proxy';

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: STREAM_PROXY_CORS_HEADERS,
  });
}

export async function HEAD(request: NextRequest) {
  return handleSignedStreamProxy(request, 'HEAD', 'Streamtape');
}

export async function GET(request: NextRequest) {
  return handleSignedStreamProxy(request, 'GET', 'Streamtape');
}
