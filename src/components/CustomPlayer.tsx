'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls, { ErrorData } from 'hls.js';
import {
  AlertCircle,
  Captions,
  Check,
  Gauge,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

export interface ExternalSubtitleTrack {
  file?: string;
  file_path?: string;
  url?: string;
  label?: string;
  language?: string;
  kind?: string;
  type?: number;
}

export interface CustomPlayerProps {
  src: string;
  isHls: boolean;
  title: string;
  subtitle?: string;
  poster?: string;
  serverLabel?: string;
  autoPlay?: boolean;
  mediaKey?: string;
  externalSubtitles?: ExternalSubtitleTrack[] | null;
  defaultSubLang?: string | null;
  theaterMode?: boolean;
  onToggleTheater?: () => void;
  onNextEpisode?: () => void;
  nextEpisodeLabel?: string;
  onSwitchServer?: () => void;
  onFatalError?: (hlsError?: ErrorData) => void;
}

interface QualityOption {
  index: number;
  height: number;
  bitrate: number;
  label: string;
}

interface TrackOption {
  index: number;
  label: string;
  lang?: string;
}

interface NormalizedExternalTrack {
  url: string;
  label: string;
  srclang: string;
  isDefault: boolean;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PROGRESS_PREFIX = 'movflix_progress_';
const AUDIO_PREF_KEY = 'movflix_player_audio';

function formatMediaTime(seconds: number): string {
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

function normalizeSubtitleTracks(
  raw: ExternalSubtitleTrack[] | null | undefined,
  defaultLang?: string | null
): NormalizedExternalTrack[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const targetLang = (defaultLang || '').trim().toLowerCase();
  let defaultAssigned = false;

  return raw
    .filter((item) => {
      if (!item) return false;
      if (item.type !== undefined && Number(item.type) !== 0) return false;
      return Boolean((item.file_path || item.file || item.url || '').trim());
    })
    .map((item, idx) => {
      const url = (item.file_path || item.file || item.url || '').trim();
      const label = (item.label || item.language || `Subtítulo ${idx + 1}`).trim();
      const lowerLabel = label.toLowerCase();
      const matchesDefault =
        !defaultAssigned &&
        Boolean(targetLang) &&
        (lowerLabel === targetLang || lowerLabel.includes(targetLang));
      if (matchesDefault) defaultAssigned = true;
      return {
        url,
        label,
        srclang: lowerLabel.slice(0, 2) || 'es',
        isDefault: matchesDefault,
      };
    });
}

function readSavedProgress(mediaKey?: string): number {
  if (!mediaKey || typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(`${PROGRESS_PREFIX}${mediaKey}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { time?: number; duration?: number };
    const t = Number(parsed?.time || 0);
    const d = Number(parsed?.duration || 0);
    if (t >= 10 && d > 45 && t / d < 0.96) {
      return t;
    }
    return 0;
  } catch {
    return 0;
  }
}

function writeSavedProgress(mediaKey: string | undefined, time: number, duration: number) {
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
    // Ignore storage quota / private mode errors
  }
}

function readAudioPrefs(): { volume: number; muted: boolean } {
  if (typeof window === 'undefined') return { volume: 1, muted: false };
  try {
    const raw = window.localStorage.getItem(AUDIO_PREF_KEY);
    if (!raw) return { volume: 1, muted: false };
    const parsed = JSON.parse(raw) as { volume?: number; muted?: boolean };
    const volume =
      typeof parsed.volume === 'number' && parsed.volume >= 0 && parsed.volume <= 1
        ? parsed.volume
        : 1;
    return { volume, muted: Boolean(parsed.muted) };
  } catch {
    return { volume: 1, muted: false };
  }
}

function writeAudioPrefs(volume: number, muted: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      AUDIO_PREF_KEY,
      JSON.stringify({ volume, muted })
    );
  } catch {
    // Ignore storage errors
  }
}

export default function CustomPlayer({
  src,
  isHls,
  title,
  subtitle,
  poster,
  serverLabel,
  autoPlay = true,
  mediaKey,
  externalSubtitles,
  defaultSubLang,
  theaterMode = false,
  onToggleTheater,
  onNextEpisode,
  nextEpisodeLabel,
  onSwitchServer,
  onFatalError,
}: CustomPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);
  const resumeAppliedRef = useRef<boolean>(false);
  const lastSavedSecRef = useRef<number>(0);

  // Use ref for callbacks inside HLS/media listeners without re-creating instances
  const onFatalErrorRef = useRef(onFatalError);
  onFatalErrorRef.current = onFatalError;
  const onNextEpisodeRef = useRef(onNextEpisode);
  onNextEpisodeRef.current = onNextEpisode;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [openMenu, setOpenMenu] = useState<'quality' | 'speed' | 'tracks' | null>(null);
  const [seekFeedback, setSeekFeedback] = useState<{ side: 'left' | 'right'; text: string } | null>(null);
  const [resumedFromSec, setResumedFromSec] = useState<number | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Tracks & qualities from hls.js / external tracks
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [activeAutoLevel, setActiveAutoLevel] = useState<number>(-1);
  const [audioTracks, setAudioTracks] = useState<TrackOption[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<number>(0);
  const [hlsSubTracks, setHlsSubTracks] = useState<TrackOption[]>([]);
  const [selectedSubTrack, setSelectedSubTrack] = useState<number>(-1);

  // Next episode countdown card
  const [nextEpDismissed, setNextEpDismissed] = useState(false);
  const [nextEpCountdown, setNextEpCountdown] = useState<number | null>(null);

  const normalizedExternalSubs = useMemo(
    () => normalizeSubtitleTracks(externalSubtitles, defaultSubLang),
    [externalSubtitles, defaultSubLang]
  );

  // Reset per-stream UI state when source changes
  useEffect(() => {
    resumeAppliedRef.current = false;
    lastSavedSecRef.current = 0;
    setResumedFromSec(null);
    setPlaybackError(null);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPercent(0);
    setQualities([]);
    setSelectedLevel(-1);
    setActiveAutoLevel(-1);
    setAudioTracks([]);
    setHlsSubTracks([]);
    setSelectedSubTrack(-1);
    setOpenMenu(null);
    setNextEpDismissed(false);
    setNextEpCountdown(null);
  }, [src, mediaKey, retryToken]);

  // Apply saved volume/mute and detect PiP
  useEffect(() => {
    const prefs = readAudioPrefs();
    setVolume(prefs.volume);
    setIsMuted(prefs.muted);
    if (videoRef.current) {
      videoRef.current.volume = prefs.volume;
      videoRef.current.muted = prefs.muted;
    }
    setPipSupported(
      typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled)
    );
  }, []);

  // Track Fullscreen changes
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Sync external subtitle default index when metadata loads
  useEffect(() => {
    if (hlsSubTracks.length === 0 && normalizedExternalSubs.length > 0) {
      const defIdx = normalizedExternalSubs.findIndex((s) => s.isDefault);
      setSelectedSubTrack(defIdx);
    }
  }, [hlsSubTracks.length, normalizedExternalSubs]);

  // Auto-hide timer for HUD after 2.8s of inactivity while playing
  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (isPlaying && !isScrubbing && !openMenu && !playbackError) {
      hideTimerRef.current = setTimeout(() => {
        setShowControls(false);
      }, 2800);
    }
  }, [isPlaying, isScrubbing, openMenu, playbackError]);

  const wakeControls = useCallback(() => {
    setShowControls(true);
    scheduleHideControls();
  }, [scheduleHideControls]);

  useEffect(() => {
    if (isPlaying && !isScrubbing && !openMenu && !playbackError) {
      scheduleHideControls();
    } else {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setShowControls(true);
    }
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [isPlaying, isScrubbing, openMenu, playbackError, scheduleHideControls]);

  // Initialize HLS.js or direct MP4 stream
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !src) return;

    // Evitar enviar Referer hacia CDNs que bloquean otros orígenes (p. ej. Uqload/FlyFile)
    let metaRef = document.querySelector(
      'meta[name="referrer"]'
    ) as HTMLMetaElement | null;
    if (!metaRef) {
      metaRef = document.createElement('meta');
      metaRef.name = 'referrer';
      document.head.appendChild(metaRef);
    }
    metaRef.content = 'no-referrer';

    setIsBuffering(true);
    setPlaybackError(null);

    let hls: Hls | null = null;
    let recoveredMediaError = false;

    const tryAutoPlay = () => {
      if (!autoPlay) return;
      videoEl.play().catch(() => {
        // Si el navegador bloquea autoplay con sonido, dejar listo en pausa sin romper
      });
    };

    if (isHls) {
      if (Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
        });
        hlsRef.current = hls;

        hls.loadSource(src);
        hls.attachMedia(videoEl);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          const parsedQualities: QualityOption[] = (data.levels || [])
            .map((lvl, index) => ({
              index,
              height: lvl.height || 0,
              bitrate: lvl.bitrate || 0,
              label:
                lvl.height > 0
                  ? `${lvl.height}p`
                  : `${Math.round((lvl.bitrate || 0) / 1000)} kbps`,
            }))
            .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);

          setQualities(parsedQualities);
          setSelectedLevel(-1);
          setIsBuffering(false);
          tryAutoPlay();
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
          setActiveAutoLevel(data.level);
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_evt, data) => {
          const list = (data.audioTracks || []).map((t, index) => ({
            index,
            label: t.name || t.lang || `Audio ${index + 1}`,
            lang: t.lang,
          }));
          setAudioTracks(list);
          setSelectedAudioTrack(hls?.audioTrack ?? 0);
        });

        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_evt, data) => {
          setSelectedAudioTrack(data.id);
        });

        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_evt, data) => {
          const list = (data.subtitleTracks || []).map((t, index) => ({
            index,
            label: t.name || t.lang || `Subtítulo ${index + 1}`,
            lang: t.lang,
          }));
          setHlsSubTracks(list);
          setSelectedSubTrack(hls?.subtitleTrack ?? -1);
        });

        hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_evt, data) => {
          setSelectedSubTrack(data.id);
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recoveredMediaError) {
            recoveredMediaError = true;
            hls?.recoverMediaError();
            return;
          }
          setIsBuffering(false);
          if (onFatalErrorRef.current) {
            onFatalErrorRef.current(data);
          } else {
            setPlaybackError('No se pudo cargar el stream HLS.');
          }
        });
      } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        videoEl.src = src;
        tryAutoPlay();
      } else {
        setPlaybackError('Tu navegador no soporta reproducción HLS.');
      }
    } else {
      videoEl.src = src;
      tryAutoPlay();
    }

    return () => {
      if (hls) {
        hls.destroy();
      }
      hlsRef.current = null;
      if (!isHls && videoEl) {
        videoEl.removeAttribute('src');
        videoEl.load();
      }
    };
  }, [src, isHls, autoPlay, retryToken]);

  // Sync external <track> subtitle selection with <video>.textTracks
  const selectExternalSubTrack = useCallback((idx: number) => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const textTracks = videoEl.textTracks;
    for (let i = 0; i < textTracks.length; i++) {
      textTracks[i].mode = i === idx ? 'showing' : 'hidden';
    }
    setSelectedSubTrack(idx);
  }, []);

  // Core transport actions
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || playbackError) return;
    wakeControls();
    if (v.paused || v.ended) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [playbackError, wakeControls]);

  const showSeekVisual = useCallback((delta: number) => {
    const side: 'left' | 'right' = delta < 0 ? 'left' : 'right';
    setSeekFeedback({
      side,
      text: delta < 0 ? `${delta}s` : `+${delta}s`,
    });
    if (seekFeedbackTimerRef.current) {
      clearTimeout(seekFeedbackTimerRef.current);
    }
    seekFeedbackTimerRef.current = setTimeout(() => {
      setSeekFeedback(null);
    }, 650);
  }, []);

  const skipBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const target = Math.max(
        0,
        Math.min(v.duration || v.currentTime + delta, v.currentTime + delta)
      );
      v.currentTime = target;
      setCurrentTime(target);
      showSeekVisual(delta);
      wakeControls();
    },
    [showSeekVisual, wakeControls]
  );

  const changeVolume = useCallback((newVol: number, forceMute?: boolean) => {
    const clamped = Math.max(0, Math.min(1, Number(newVol.toFixed(2))));
    const muted = forceMute !== undefined ? forceMute : clamped === 0;
    setVolume(clamped);
    setIsMuted(muted);
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = muted;
    }
    writeAudioPrefs(clamped, muted);
  }, []);

  const toggleMute = useCallback(() => {
    if (isMuted || volume === 0) {
      const restored = volume > 0 ? volume : 0.8;
      changeVolume(restored, false);
    } else {
      changeVolume(volume, true);
    }
  }, [isMuted, volume, changeVolume]);

  const changeSpeed = useCallback((rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setOpenMenu(null);
  }, []);

  const changeQuality = useCallback((levelIndex: number) => {
    setSelectedLevel(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
    setOpenMenu(null);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    const videoEl = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (!container) return;

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (container.requestFullscreen) {
      container.requestFullscreen().catch(() => {
        videoEl?.webkitEnterFullscreen?.();
      });
    } else {
      videoEl?.webkitEnterFullscreen?.();
    }
  }, []);

  const togglePiP = useCallback(() => {
    const v = videoRef.current;
    if (!v || !pipSupported) return;
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    } else {
      v.requestPictureInPicture().catch(() => {});
    }
  }, [pipSupported]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' || key === 'j') {
        e.preventDefault();
        skipBy(-10);
      } else if (e.key === 'ArrowRight' || key === 'l') {
        e.preventDefault();
        skipBy(10);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        changeVolume((isMuted ? 0 : volume) + 0.1, false);
        wakeControls();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        changeVolume(volume - 0.1);
        wakeControls();
      } else if (key === 'm') {
        e.preventDefault();
        toggleMute();
        wakeControls();
      } else if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (key === 't' && onToggleTheater) {
        e.preventDefault();
        onToggleTheater();
      } else if (e.key === 'Escape' && openMenu) {
        setOpenMenu(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    togglePlay,
    skipBy,
    changeVolume,
    isMuted,
    volume,
    toggleMute,
    toggleFullscreen,
    onToggleTheater,
    wakeControls,
    openMenu,
  ]);

  // Timeline scrubbing calculations
  const computeTimeAtClientX = useCallback(
    (clientX: number): { time: number; pct: number } => {
      const bar = timelineRef.current;
      if (!bar || !duration) return { time: 0, pct: 0 };
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return { time: ratio * duration, pct: ratio * 100 };
    },
    [duration]
  );

  useEffect(() => {
    if (!isScrubbing) return;
    const handleMove = (e: PointerEvent) => {
      const { time } = computeTimeAtClientX(e.clientX);
      setCurrentTime(time);
      if (videoRef.current) {
        videoRef.current.currentTime = time;
      }
    };
    const handleUp = () => {
      setIsScrubbing(false);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [isScrubbing, computeTimeAtClientX]);

  // Auto-advance countdown at episode end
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

  // Touch & mouse click surface handler
  const handleSurfacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (openMenu) {
      setOpenMenu(null);
      return;
    }
    if (e.pointerType === 'touch') {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      const now = Date.now();
      const side: 'left' | 'right' | null =
        relX < 0.35 ? 'left' : relX > 0.65 ? 'right' : null;

      if (
        side &&
        lastTapRef.current &&
        lastTapRef.current.side === side &&
        now - lastTapRef.current.time < 320
      ) {
        lastTapRef.current = null;
        skipBy(side === 'left' ? -10 : 10);
        return;
      }

      if (side) {
        lastTapRef.current = { time: now, side };
      } else {
        lastTapRef.current = null;
      }
      setShowControls((prev) => !prev);
      return;
    }

    togglePlay();
  };

  const progressPercent =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const activeQualityLabel = useMemo(() => {
    if (selectedLevel >= 0) {
      const found = qualities.find((q) => q.index === selectedLevel);
      if (found) return found.label;
    }
    const autoFound = qualities.find((q) => q.index === activeAutoLevel);
    if (autoFound) return `Auto (${autoFound.label})`;
    return qualities.length > 0 ? 'Auto' : isHls ? 'HLS' : 'Directo';
  }, [selectedLevel, qualities, activeAutoLevel, isHls]);

  const useHlsSubs = hlsSubTracks.length > 0;
  const hasTrackChoices =
    audioTracks.length > 1 || useHlsSubs || normalizedExternalSubs.length > 0;

  const showNextEpisodeCard =
    Boolean(onNextEpisode) &&
    !nextEpDismissed &&
    !playbackError &&
    ((duration > 60 && currentTime >= duration - 20) || nextEpCountdown !== null);

  return (
    <div
      ref={containerRef}
      onMouseMove={wakeControls}
      onMouseLeave={() => {
        if (isPlaying && !openMenu && !isScrubbing) setShowControls(false);
      }}
      className={`relative w-full h-full bg-black select-none overflow-hidden group ${
        showControls ? 'cursor-default' : 'cursor-none'
      }`}
    >
      {/* Underlying HTML5 Video Element (no native browser controls) */}
      <video
        ref={videoRef}
        playsInline
        poster={poster || undefined}
        className="w-full h-full object-contain bg-black"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          const dur = Number.isFinite(v.duration) ? v.duration : 0;
          setDuration(dur);
          setIsBuffering(false);
          v.volume = volume;
          v.muted = isMuted;
          v.playbackRate = playbackRate;

          if (!resumeAppliedRef.current && dur > 45) {
            resumeAppliedRef.current = true;
            const saved = readSavedProgress(mediaKey);
            if (saved >= 10 && saved < dur * 0.96) {
              v.currentTime = saved;
              setCurrentTime(saved);
              setResumedFromSec(saved);
              setTimeout(() => setResumedFromSec(null), 6000);
            }
          }
        }}
        onTimeUpdate={(e) => {
          if (isScrubbing) return;
          const v = e.currentTarget;
          const t = v.currentTime || 0;
          const d = Number.isFinite(v.duration) ? v.duration : 0;
          setCurrentTime(t);
          if (d > 0 && d !== duration) setDuration(d);
          if (v.buffered.length > 0 && d > 0) {
            const bufEnd = v.buffered.end(v.buffered.length - 1);
            setBufferedPercent(Math.min(100, (bufEnd / d) * 100));
          }
          if (Math.abs(t - lastSavedSecRef.current) >= 3) {
            lastSavedSecRef.current = t;
            writeSavedProgress(mediaKey, t, d);
          }
        }}
        onPlay={() => {
          setIsPlaying(true);
          setIsBuffering(false);
          setNextEpCountdown(null);
        }}
        onPause={(e) => {
          setIsPlaying(false);
          const v = e.currentTarget;
          writeSavedProgress(mediaKey, v.currentTime, v.duration);
        }}
        onWaiting={() => setIsBuffering(true)}
        onCanPlay={() => setIsBuffering(false)}
        onPlaying={() => setIsBuffering(false)}
        onEnded={() => {
          setIsPlaying(false);
          writeSavedProgress(mediaKey, duration, duration);
          if (onNextEpisode && !nextEpDismissed) {
            setNextEpCountdown(5);
          }
        }}
        onError={() => {
          if (!isHls) {
            setIsBuffering(false);
            if (onFatalErrorRef.current) {
              onFatalErrorRef.current();
            } else {
              setPlaybackError('No se pudo reproducir el archivo MP4 directo.');
            }
          }
        }}
      >
        {!useHlsSubs &&
          normalizedExternalSubs.map((sub) => (
            <track
              key={sub.url}
              kind="subtitles"
              src={sub.url}
              label={sub.label}
              srcLang={sub.srclang}
              default={sub.isDefault}
            />
          ))}
      </video>

      {/* Interactive Surface Layer for Tap/Click/Double-Click Fullscreen */}
      <div
        onPointerUp={handleSurfacePointerUp}
        onDoubleClick={(e) => {
          if ((e.nativeEvent as MouseEvent).detail >= 2) {
            toggleFullscreen();
          }
        }}
        className="absolute inset-0 z-10"
      />

      {/* Buffering Spinner */}
      {isBuffering && !playbackError && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="p-4 rounded-full bg-black/55 backdrop-blur-sm border border-white/10">
            <Loader2 className="w-10 h-10 text-red-500 animate-spin" />
          </div>
        </div>
      )}

      {/* Center Play Overlay when Paused (not buffering & no error) */}
      {!isPlaying && !isBuffering && !playbackError && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
            e.currentTarget.blur();
          }}
          aria-label="Reproducir"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-red-600/95 hover:bg-red-500 text-white flex items-center justify-center shadow-2xl shadow-red-600/40 transition-transform hover:scale-110 cursor-pointer"
        >
          <Play className="w-8 h-8 sm:w-9 sm:h-9 fill-white ml-1" />
        </button>
      )}

      {/* -10s / +10s Visual Feedback Flash */}
      {seekFeedback && (
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-1 px-5 py-3 rounded-2xl bg-black/75 border border-white/15 backdrop-blur-md text-white font-bold text-sm animate-pulse ${
            seekFeedback.side === 'left' ? 'left-8 sm:left-16' : 'right-8 sm:right-16'
          }`}
        >
          {seekFeedback.side === 'left' ? (
            <RotateCcw className="w-6 h-6 text-red-400" />
          ) : (
            <RotateCw className="w-6 h-6 text-red-400" />
          )}
          <span>{seekFeedback.text}</span>
        </div>
      )}

      {/* Fatal Playback Error Overlay (when no embed fallback applies) */}
      {playbackError && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-zinc-950/95 p-6 text-center gap-3">
          <AlertCircle className="w-11 h-11 text-red-500" />
          <p className="text-sm sm:text-base font-bold text-white">{playbackError}</p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
            <button
              type="button"
              onClick={() => setRetryToken((n) => n + 1)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reintentar</span>
            </button>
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

      {/* Top Gradient Title & Resume Toast */}
      <div
        className={`pointer-events-none absolute top-0 inset-x-0 z-20 p-3 sm:p-5 bg-gradient-to-b from-black/85 via-black/40 to-transparent transition-opacity duration-300 ${
          showControls || resumedFromSec !== null ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-red-600 text-[10px] font-black tracking-wider text-white uppercase">
                MovFlix
              </span>
              {serverLabel && (
                <span className="px-2 py-0.5 rounded bg-white/10 backdrop-blur-sm text-[10px] font-semibold text-zinc-200 uppercase">
                  {serverLabel}
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-white/10 backdrop-blur-sm text-[10px] font-semibold text-emerald-400 uppercase">
                {activeQualityLabel}
              </span>
            </div>
            <h4 className="mt-1.5 text-sm sm:text-base font-bold text-white truncate drop-shadow">
              {title}
              {subtitle ? (
                <span className="font-normal text-zinc-300"> · {subtitle}</span>
              ) : null}
            </h4>
          </div>

          {resumedFromSec !== null && (
            <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900/90 border border-white/15 text-xs text-zinc-200 shadow-lg shrink-0">
              <span>Continuando en {formatMediaTime(resumedFromSec)}</span>
              <button
                type="button"
                onClick={() => {
                  if (videoRef.current) videoRef.current.currentTime = 0;
                  setCurrentTime(0);
                  setResumedFromSec(null);
                }}
                className="text-red-400 hover:text-red-300 font-semibold cursor-pointer"
              >
                Desde el inicio
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Next Episode Floating Card (Netflix-style) */}
      {showNextEpisodeCard && onNextEpisode && (
        <div className="absolute right-4 bottom-20 sm:right-6 sm:bottom-24 z-30 w-72 rounded-2xl bg-zinc-950/95 border border-white/15 backdrop-blur-md p-4 shadow-2xl">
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
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setNextEpCountdown(null);
                onNextEpisode();
              }}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-bold transition cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5 fill-zinc-950" />
              <span>Reproducir ahora</span>
            </button>
          </div>
        </div>
      )}

      {/* Bottom Controls HUD */}
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        className={`absolute bottom-0 inset-x-0 z-30 pt-10 pb-2.5 px-3 sm:px-5 bg-gradient-to-t from-black/95 via-black/70 to-transparent transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {/* Timeline Scrubber Bar */}
        <div
          ref={timelineRef}
          onPointerDown={(e) => {
            e.preventDefault();
            const { time } = computeTimeAtClientX(e.clientX);
            setIsScrubbing(true);
            setCurrentTime(time);
            if (videoRef.current) videoRef.current.currentTime = time;
          }}
          onPointerMove={(e) => {
            const { time, pct } = computeTimeAtClientX(e.clientX);
            setHoverTime(time);
            setHoverPercent(pct);
          }}
          onPointerLeave={() => setHoverTime(null)}
          className="relative h-5 flex items-center cursor-pointer group/bar touch-none"
        >
          {/* Hover Timestamp Pill */}
          {hoverTime !== null && duration > 0 && (
            <div
              style={{ left: `${Math.max(4, Math.min(96, hoverPercent))}%` }}
              className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-zinc-900/95 border border-white/15 text-[11px] font-mono text-white shadow"
            >
              {formatMediaTime(hoverTime)}
            </div>
          )}

          <div className="relative w-full h-1.5 group-hover/bar:h-2 rounded-full bg-white/20 overflow-visible transition-all">
            {/* Buffered */}
            <div
              style={{ width: `${bufferedPercent}%` }}
              className="absolute inset-y-0 left-0 rounded-full bg-white/35"
            />
            {/* Hover Ghost */}
            {hoverTime !== null && (
              <div
                style={{ width: `${hoverPercent}%` }}
                className="absolute inset-y-0 left-0 rounded-full bg-white/20"
              />
            )}
            {/* Current Progress */}
            <div
              style={{ width: `${progressPercent}%` }}
              className="absolute inset-y-0 left-0 rounded-full bg-red-600"
            />
            {/* Scrubber Thumb */}
            <div
              style={{ left: `${progressPercent}%` }}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-red-500 ring-2 ring-white shadow-md scale-0 group-hover/bar:scale-100 transition-transform"
            />
          </div>
        </div>

        {/* Bottom Button Row */}
        <div className="flex items-center justify-between gap-2 mt-1">
          {/* Left Transport Controls */}
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={(e) => {
                togglePlay();
                e.currentTarget.blur();
              }}
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              className="p-2 rounded-lg text-white hover:bg-white/15 transition cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-white" />
              ) : (
                <Play className="w-5 h-5 fill-white" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                skipBy(-10);
                e.currentTarget.blur();
              }}
              title="Retroceder 10s (J / ←)"
              className="p-2 rounded-lg text-zinc-200 hover:text-white hover:bg-white/15 transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                skipBy(10);
                e.currentTarget.blur();
              }}
              title="Adelantar 10s (L / →)"
              className="p-2 rounded-lg text-zinc-200 hover:text-white hover:bg-white/15 transition cursor-pointer"
            >
              <RotateCw className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            {/* Volume Toggle + Inline Slider */}
            <div className="flex items-center gap-1 group/vol">
              <button
                type="button"
                onClick={(e) => {
                  toggleMute();
                  e.currentTarget.blur();
                }}
                title="Silenciar (M)"
                className="p-2 rounded-lg text-zinc-200 hover:text-white hover:bg-white/15 transition cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-5 h-5 text-red-400" />
                ) : volume < 0.5 ? (
                  <Volume1 className="w-5 h-5" />
                ) : (
                  <Volume2 className="w-5 h-5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => changeVolume(parseFloat(e.target.value), false)}
                aria-label="Volumen"
                className="hidden sm:block w-0 group-hover/vol:w-20 focus:w-20 transition-all duration-200 accent-red-600 cursor-pointer h-1"
              />
            </div>

            {/* Time Counter */}
            <div className="ml-1 text-[11px] sm:text-xs font-mono text-zinc-200 whitespace-nowrap">
              <span>{formatMediaTime(currentTime)}</span>
              <span className="text-zinc-500 mx-1">/</span>
              <span className="text-zinc-400">{formatMediaTime(duration)}</span>
            </div>
          </div>

          {/* Right Settings & View Controls */}
          <div className="relative flex items-center gap-1 sm:gap-1.5">
            {onNextEpisode && (
              <button
                type="button"
                onClick={(e) => {
                  onNextEpisode();
                  e.currentTarget.blur();
                }}
                title={nextEpisodeLabel || 'Siguiente episodio'}
                className="hidden md:flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-100 hover:bg-white/15 transition cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span>Siguiente</span>
              </button>
            )}

            {/* Audio & Subtitles Button */}
            {hasTrackChoices && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    setOpenMenu((m) => (m === 'tracks' ? null : 'tracks'));
                    e.currentTarget.blur();
                  }}
                  title="Audio y Subtítulos"
                  className={`p-2 rounded-lg transition cursor-pointer ${
                    openMenu === 'tracks'
                      ? 'bg-red-600 text-white'
                      : 'text-zinc-200 hover:text-white hover:bg-white/15'
                  }`}
                >
                  <Captions className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                {openMenu === 'tracks' && (
                  <div className="absolute right-0 bottom-11 w-56 max-h-64 overflow-y-auto rounded-xl bg-zinc-950/95 border border-white/15 backdrop-blur-md p-2 shadow-2xl space-y-2">
                    {audioTracks.length > 1 && (
                      <div>
                        <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          Pista de Audio
                        </p>
                        {audioTracks.map((t) => (
                          <button
                            key={`aud-${t.index}`}
                            type="button"
                            onClick={() => {
                              if (hlsRef.current) hlsRef.current.audioTrack = t.index;
                              setSelectedAudioTrack(t.index);
                              setOpenMenu(null);
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                          >
                            <span className="truncate">{t.label}</span>
                            {selectedAudioTrack === t.index && (
                              <Check className="w-3.5 h-3.5 text-red-500 shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {(useHlsSubs || normalizedExternalSubs.length > 0) && (
                      <div>
                        <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          Subtítulos
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            if (useHlsSubs && hlsRef.current) {
                              hlsRef.current.subtitleTrack = -1;
                              setSelectedSubTrack(-1);
                            } else {
                              selectExternalSubTrack(-1);
                            }
                            setOpenMenu(null);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                        >
                          <span>Desactivados</span>
                          {selectedSubTrack === -1 && (
                            <Check className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          )}
                        </button>
                        {(useHlsSubs ? hlsSubTracks : normalizedExternalSubs).map(
                          (sub, idx) => {
                            const subIndex = 'index' in sub ? sub.index : idx;
                            return (
                              <button
                                key={`sub-${subIndex}`}
                                type="button"
                                onClick={() => {
                                  if (useHlsSubs && hlsRef.current) {
                                    hlsRef.current.subtitleTrack = subIndex;
                                    setSelectedSubTrack(subIndex);
                                  } else {
                                    selectExternalSubTrack(subIndex);
                                  }
                                  setOpenMenu(null);
                                }}
                                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                              >
                                <span className="truncate">{sub.label}</span>
                                {selectedSubTrack === subIndex && (
                                  <Check className="w-3.5 h-3.5 text-red-500 shrink-0" />
                                )}
                              </button>
                            );
                          }
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Playback Speed */}
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  setOpenMenu((m) => (m === 'speed' ? null : 'speed'));
                  e.currentTarget.blur();
                }}
                title="Velocidad"
                className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  openMenu === 'speed'
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-200 hover:text-white hover:bg-white/15'
                }`}
              >
                <Gauge className="w-4 h-4 hidden sm:block" />
                <span>{playbackRate}x</span>
              </button>

              {openMenu === 'speed' && (
                <div className="absolute right-0 bottom-11 w-32 rounded-xl bg-zinc-950/95 border border-white/15 backdrop-blur-md p-1.5 shadow-2xl">
                  <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Velocidad
                  </p>
                  {SPEED_OPTIONS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => changeSpeed(rate)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                    >
                      <span>{rate === 1 ? 'Normal (1x)' : `${rate}x`}</span>
                      {playbackRate === rate && (
                        <Check className="w-3.5 h-3.5 text-red-500" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Quality Selector (HLS multi-bitrate) */}
            {qualities.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    setOpenMenu((m) => (m === 'quality' ? null : 'quality'));
                    e.currentTarget.blur();
                  }}
                  title="Calidad de video"
                  className={`px-2 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    openMenu === 'quality'
                      ? 'bg-red-600 text-white'
                      : 'text-zinc-100 bg-white/10 hover:bg-white/20'
                  }`}
                >
                  {activeQualityLabel}
                </button>

                {openMenu === 'quality' && (
                  <div className="absolute right-0 bottom-11 w-40 max-h-60 overflow-y-auto rounded-xl bg-zinc-950/95 border border-white/15 backdrop-blur-md p-1.5 shadow-2xl">
                    <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Calidad
                    </p>
                    <button
                      type="button"
                      onClick={() => changeQuality(-1)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                    >
                      <span>Auto</span>
                      {selectedLevel === -1 && (
                        <Check className="w-3.5 h-3.5 text-red-500" />
                      )}
                    </button>
                    {qualities.map((q) => (
                      <button
                        key={q.index}
                        type="button"
                        onClick={() => changeQuality(q.index)}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                      >
                        <span>{q.label}</span>
                        {selectedLevel === q.index && (
                          <Check className="w-3.5 h-3.5 text-red-500" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Picture in Picture */}
            {pipSupported && (
              <button
                type="button"
                onClick={(e) => {
                  togglePiP();
                  e.currentTarget.blur();
                }}
                title="Imagen en imagen (PiP)"
                className="hidden sm:block p-2 rounded-lg text-zinc-200 hover:text-white hover:bg-white/15 transition cursor-pointer"
              >
                <PictureInPicture2 className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            )}

            {/* Theater Mode */}
            {onToggleTheater && !isFullscreen && (
              <button
                type="button"
                onClick={(e) => {
                  onToggleTheater();
                  e.currentTarget.blur();
                }}
                title={theaterMode ? 'Vista normal (T)' : 'Modo cine (T)'}
                className={`hidden sm:block p-2 rounded-lg transition cursor-pointer ${
                  theaterMode
                    ? 'text-red-400 bg-white/15'
                    : 'text-zinc-200 hover:text-white hover:bg-white/15'
                }`}
              >
                <RectangleHorizontal className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            )}

            {/* Fullscreen */}
            <button
              type="button"
              onClick={(e) => {
                toggleFullscreen();
                e.currentTarget.blur();
              }}
              title={isFullscreen ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)'}
              className="p-2 rounded-lg text-white hover:bg-white/15 transition cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize className="w-5 h-5" />
              ) : (
                <Maximize className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
