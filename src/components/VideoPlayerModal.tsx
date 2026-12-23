import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { ClipInfo } from "../types";
import { formatBytes, formatClock, formatDate } from "../lib/format";
import {
  FolderIcon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  VolumeIcon,
  VolumeLowIcon,
  VolumeMuteIcon,
  XIcon,
} from "./icons";

export function VideoPlayerModal({
  clip,
  onClose,
  onOpenDir,
}: {
  clip: ClipInfo;
  onClose: () => void;
  onOpenDir: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current?.requestFullscreen();
      }
    } catch {
      /* игнорируем: полноэкранный режим недоступен */
    }
  }, []);

  // Применяем громкость к элементу видео.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted]);

  // Отслеживаем полноэкранный режим.
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Горячие клавиши плеера.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if (e.key === "Escape") onClose();
        return;
      }
      if (e.key === "Escape") {
        if (document.fullscreenElement) return;
        e.preventDefault();
        onClose();
      } else if (e.key === " " || e.code === "Space") {
        if (tag === "BUTTON") return;
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        const video = videoRef.current;
        if (video) video.currentTime = Math.max(0, video.currentTime - 5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        const video = videoRef.current;
        if (video) video.currentTime = Math.min(video.duration || 0, video.currentTime + 5);
      } else if (e.key.toLowerCase() === "m") {
        toggleMute();
      } else if (e.key.toLowerCase() === "f") {
        void toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, togglePlay, toggleMute, toggleFullscreen]);

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  return (
    <div
      className="anim-fade fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-6 backdrop-blur-md"
      onMouseDown={onClose}
    >
      <div
        ref={containerRef}
        className="anim-pop relative flex w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-ink-700 bg-ink-900 shadow-[0_50px_140px_-30px_rgba(0,0,0,0.95)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Шапка */}
        <header className="flex items-center justify-between gap-4 border-b border-ink-700 bg-ink-900 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-semibold text-white" title={clip.name}>
              {clip.name}
            </h2>
            <p className="mt-0.5 text-[11.5px] text-mist-500">
              {formatDate(clip.modified_ms)} · {formatBytes(clip.size_bytes)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" className="icon-btn" onClick={onOpenDir} title="Открыть папку">
              <FolderIcon className="h-[17px] w-[17px]" />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} title="Закрыть (Esc)">
              <XIcon className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {/* Видео */}
        <div className="relative flex items-center justify-center bg-black">
          <video
            ref={videoRef}
            src={convertFileSrc(clip.path)}
            autoPlay
            playsInline
            className="max-h-[66vh] w-full bg-black object-contain"
            onClick={togglePlay}
            onDoubleClick={() => void toggleFullscreen()}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onDurationChange={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              const d = videoRef.current?.duration;
              if (typeof d === "number" && Number.isFinite(d)) setCurrentTime(d);
            }}
          />
          {!playing && (
            <button
              type="button"
              onClick={togglePlay}
              className="absolute inset-0 flex items-center justify-center bg-black/25 transition hover:bg-black/35"
              title="Воспроизвести"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-ink-950 shadow-[0_16px_40px_-12px_rgba(255,255,255,0.6)] transition hover:bg-mist-200">
                <PlayIcon className="ml-1 h-7 w-7" />
              </span>
            </button>
          )}
        </div>

        {/* Управление */}
        <div className="flex flex-col gap-3 border-t border-ink-700 bg-ink-850 px-5 py-4">
          <input
            type="range"
            className="slider w-full"
            min={0}
            max={duration > 0 ? duration : 1}
            step={0.01}
            value={Math.min(currentTime, duration || 1)}
            disabled={duration <= 0}
            onChange={(e) => {
              const value = Number(e.target.value);
              setCurrentTime(value);
              const video = videoRef.current;
              if (video) video.currentTime = value;
            }}
            style={{ "--fill": `${progress}%` } as CSSProperties}
            aria-label="Позиция воспроизведения"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={togglePlay}
                title={playing ? "Пауза (Space)" : "Воспроизвести (Space)"}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink-950 shadow-[0_8px_22px_-10px_rgba(255,255,255,0.6)] transition hover:bg-mist-200 active:scale-95"
              >
                {playing ? <PauseIcon className="h-[17px] w-[17px]" /> : <PlayIcon className="ml-0.5 h-[17px] w-[17px]" />}
              </button>
              <span className="text-[12.5px] font-medium tabular-nums text-mist-200">
                {formatClock(currentTime)}
                <span className="text-mist-500"> / {formatClock(duration)}</span>
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleMute}
                title={effectiveVolume === 0 ? "Включить звук (M)" : "Выключить звук (M)"}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-mist-300 transition hover:bg-white/[0.07] hover:text-white"
              >
                {effectiveVolume === 0 ? (
                  <VolumeMuteIcon className="h-[18px] w-[18px]" />
                ) : effectiveVolume < 0.5 ? (
                  <VolumeLowIcon className="h-[18px] w-[18px]" />
                ) : (
                  <VolumeIcon className="h-[18px] w-[18px]" />
                )}
              </button>
              <input
                type="range"
                className="slider w-28"
                min={0}
                max={1}
                step={0.01}
                value={effectiveVolume}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  setVolume(value);
                  setMuted(value === 0);
                }}
                style={{ "--fill": `${volumePct}%` } as CSSProperties}
                aria-label="Громкость"
              />
              <span className="w-9 text-right text-[11.5px] font-medium tabular-nums text-mist-400">
                {volumePct}%
              </span>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                title={fullscreen ? "Выйти из полноэкранного режима (F)" : "На весь экран (F)"}
                className="icon-btn"
              >
                {fullscreen ? (
                  <MinimizeIcon className="h-[17px] w-[17px]" />
                ) : (
                  <MaximizeIcon className="h-[17px] w-[17px]" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
