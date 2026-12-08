import { notFound } from 'next/navigation';
import { decodeMediaToken } from '@/lib/media-id';
import WatchClient from './WatchClient';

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
