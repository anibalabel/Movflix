'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2, SkipForward, X } from 'lucide-react';

interface YTPlayerInstance {
  destroy?: () => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
  seekTo?: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo?: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YouTubePlayerProps {
  url: string;
  title: string;
  mediaKey?: string;
  onNextEpisode?: () => void;
  nextEpisodeLabel?: string;
  onSwitchServer?: () => void;
}

const PROGRESS_PREFIX = 'movflix_progress_';
let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('SSR'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    const prevReady = window.onYouTubeIframeAPIReady;

    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API no inicializó YT.Player'));
      }
    };

    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        ytApiPromise = null;
        reject(new Error('No se pudo cargar https://www.youtube.com/iframe_api'));
      };
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtu.be')) {
      return parsed.pathname.split('/').filter(Boolean)[0] || null;
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return v;
      const m = parsed.pathname.match(
        /^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]+)/i
      );
      if (m?.[1]) return m[1];
    }
  } catch {
    // ignore
  }
  return null;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0
    ? `${hrs}:${pad(mins)}:${pad(secs)}`
    : `${pad(mins)}:${pad(secs)}`;
}

function readSavedProgress(mediaKey?: string): number {
  if (!mediaKey || typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(`${PROGRESS_PREFIX}${mediaKey}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { time?: number; duration?: number };
    const t = Number(parsed?.time || 0);
    const d = Number(parsed?.duration || 0);
    if (t >= 10 && d > 45 && t / d < 0.96) return Math.floor(t);
    return 0;
  } catch {
    return 0;
  }
}

function writeSavedProgress(
  mediaKey: string | undefined,
  time: number,
  duration: number
) {
  if (!mediaKey || typeof window === 'undefined') return;
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 45) return;
  try {
    const key = `${PROGRESS_PREFIX}${mediaKey}`;
    if (time / duration >= 0.96) {
      window.localStorage.removeItem(key);
      return;
    }
    if (time >= 5) {
      window.localStorage.setItem(
        key,
        JSON.stringify({
          time: Math.floor(time),
          duration: Math.floor(duration),
          updatedAt: Date.now(),
        })
      );
    }
  } catch {
    // ignore storage errors
  }
}

function mapYouTubeError(code: number): string {
  if (code === 101 || code === 150) {
    return 'El propietario de este vídeo de YouTube deshabilitó la reproducción embebida.';
  }
  if (code === 100) {
    return 'El vídeo de YouTube no fue encontrado o fue marcado como privado.';
  }
  return 'No se pudo reproducir este vídeo de YouTube.';
}

export default function YouTubePlayer({
  url,
  title,
  mediaKey,
  onNextEpisode,
  nextEpisodeLabel,
  onSwitchServer,
}: YouTubePlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onNextEpisodeRef = useRef(onNextEpisode);
  onNextEpisodeRef.current = onNextEpisode;

  const videoId = useMemo(() => extractYouTubeVideoId(url), [url]);

  const [apiLoading, setApiLoading] = useState(true);
  const [apiFallbackIframe, setApiFallbackIframe] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [resumedFromSec, setResumedFromSec] = useState<number | null>(null);
  const [nearEnd, setNearEnd] = useState(false);
  const [nextEpDismissed, setNextEpDismissed] = useState(false);
  const [nextEpCountdown, setNextEpCountdown] = useState<number | null>(null);

  useEffect(() => {
    setYtError(null);
    setApiFallbackIframe(false);
    setResumedFromSec(null);
    setNearEnd(false);
    setNextEpDismissed(false);
    setNextEpCountdown(null);

    if (!videoId || !hostRef.current) {
      setApiLoading(false);
      return;
    }

    let cancelled = false;
    setApiLoading(true);

    const savedStart = readSavedProgress(mediaKey);
    const stopPolling = () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const startPolling = (player: YTPlayerInstance) => {
      stopPolling();
      pollTimerRef.current = setInterval(() => {
        const cur = player.getCurrentTime?.() || 0;
        const dur = player.getDuration?.() || 0;
        if (dur > 0) {
          writeSavedProgress(mediaKey, cur, dur);
          if (dur > 60 && cur >= dur - 20) {
            setNearEnd(true);
          }
        }
      }, 3000);
    };

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        hostRef.current.innerHTML = '';
        const mountEl = document.createElement('div');
        mountEl.className = 'w-full h-full';
        hostRef.current.appendChild(mountEl);

        const playerVars: Record<string, string | number> = {
          autoplay: 0,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        };
        if (savedStart >= 10) {
          playerVars.start = savedStart;
        }

        const player = new YT.Player(mountEl, {
          videoId,
          width: '100%',
          height: '100%',
          host: 'https://www.youtube.com',
          playerVars,
          events: {
            onReady: () => {
              if (cancelled) return;
              setApiLoading(false);
              if (savedStart >= 10) {
                setResumedFromSec(savedStart);
                setTimeout(() => setResumedFromSec(null), 6000);
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const state = event.data;
              if (state === 1) {
                // PLAYING
                setNextEpCountdown(null);
                startPolling(event.target);
              } else if (state === 2) {
                // PAUSED
                stopPolling();
                const cur = event.target.getCurrentTime?.() || 0;
                const dur = event.target.getDuration?.() || 0;
                writeSavedProgress(mediaKey, cur, dur);
              } else if (state === 0) {
                // ENDED
                stopPolling();
                const dur = event.target.getDuration?.() || 0;
                writeSavedProgress(mediaKey, dur, dur);
                if (onNextEpisodeRef.current) {
                  setNextEpCountdown(5);
                }
              }
            },
            onError: (event) => {
              if (cancelled) return;
              stopPolling();
              setApiLoading(false);
              setYtError(mapYouTubeError(event.data));
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (cancelled) return;
        setApiLoading(false);
        setApiFallbackIframe(true);
      });

    return () => {
      cancelled = true;
      stopPolling();
      try {
        playerRef.current?.destroy?.();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, [videoId, mediaKey]);

  useEffect(() => {
    if (nextEpCountdown === null) return;
    if (nextEpCountdown <= 0) {
      setNextEpCountdown(null);
      onNextEpisodeRef.current?.();
      return;
    }
    const timer = setTimeout(() => {
      setNextEpCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [nextEpCountdown]);

  if (!videoId || apiFallbackIframe) {
    return (
      <iframe
        src={videoId ? `https://www.youtube.com/embed/${videoId}` : url}
        title={title}
        className="w-full h-full border-0 bg-black"
        allowFullScreen
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="origin"
      />
    );
  }

  const showNextEpisodeCard =
    Boolean(onNextEpisode) &&
    !nextEpDismissed &&
    !ytError &&
    (nearEnd || nextEpCountdown !== null);

  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      <div ref={hostRef} className="w-full h-full [&_iframe]:w-full [&_iframe]:h-full" />

      {apiLoading && !ytError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/70">
          <Loader2 className="w-10 h-10 text-red-500 animate-spin" />
        </div>
      )}

      {resumedFromSec !== null && !ytError && (
        <div className="absolute top-3 right-3 z-20 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-950/90 border border-white/15 text-xs text-zinc-200 shadow-lg">
          <span>Continuando en {formatTime(resumedFromSec)}</span>
          <button
            type="button"
            onClick={() => {
              playerRef.current?.seekTo?.(0, true);
              setResumedFromSec(null);
            }}
            className="text-red-400 hover:text-red-300 font-semibold cursor-pointer"
          >
            Desde el inicio
          </button>
        </div>
      )}

      {showNextEpisodeCard && onNextEpisode && (
        <div className="absolute right-4 bottom-16 z-20 w-72 rounded-2xl bg-zinc-950/95 border border-white/15 backdrop-blur-md p-4 shadow-2xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-red-400">
                {nextEpCountdown !== null
                  ? `Siguiente episodio en ${nextEpCountdown}s`
                  : 'A continuación'}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-white mt-0.5 line-clamp-2">
                {nextEpisodeLabel || 'Siguiente capítulo'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setNextEpDismissed(true);
                setNextEpCountdown(null);
              }}
              aria-label="Cerrar"
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setNextEpCountdown(null);
              onNextEpisode();
            }}
            className="mt-3 w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-bold transition cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5 fill-zinc-950" />
            <span>Reproducir ahora</span>
          </button>
        </div>
      )}

      {ytError && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-zinc-950/95 p-6 text-center gap-3">
          <AlertCircle className="w-11 h-11 text-red-500" />
          <p className="text-sm sm:text-base font-bold text-white max-w-md">
            {ytError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
            <a
              href={`https://www.youtube.com/watch?v=${videoId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs sm:text-sm font-semibold"
            >
              <span>Abrir en YouTube</span>
              <ExternalLink className="w-4 h-4" />
            </a>
            {onSwitchServer && (
              <button
                type="button"
                onClick={onSwitchServer}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs sm:text-sm font-semibold cursor-pointer"
              >
                Cambiar Servidor
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
