import { useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { ClipInfo } from "../types";
import {
  clipTitle,
  formatBytes,
  formatBufferLabel,
  formatDate,
  formatDuration,
  plural,
} from "../lib/format";
import { formatHotkeyParts } from "../lib/hotkey";
import { ConfirmDialog } from "./ConfirmDialog";
import { KbdRow } from "./ui";
import {
  ClockIcon,
  DatabaseIcon,
  FolderIcon,
  PlayIcon,
  RefreshIcon,
  RewindIcon,
  Spinner,
  TrashIcon,
} from "./icons";

export function Gallery({
  clips,
  loading,
  refreshing,
  hotkey,
  bufferMinutes,
  onWatch,
  onDelete,
  onOpenDir,
  onRefresh,
  onSaveReplay,
  savingReplay,
}: {
  clips: ClipInfo[];
  loading: boolean;
  refreshing: boolean;
  hotkey: string;
  bufferMinutes: number;
  onWatch: (clip: ClipInfo) => void;
  onDelete: (clip: ClipInfo) => Promise<boolean>;
  onOpenDir: () => void;
  onRefresh: () => void;
  onSaveReplay: () => void;
  savingReplay: boolean;
}) {
  const [pendingDelete, setPendingDelete] = useState<ClipInfo | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const ok = await onDelete(pendingDelete);
      if (ok) setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-end justify-between gap-4 px-8 pb-6 pt-8">
        <div className="min-w-0">
          <h1 className="text-[24px] font-bold tracking-tight text-white">Галерея клипов</h1>
          <p className="mt-1.5 text-[13px] text-mist-400">
            {clips.length > 0
              ? `${clips.length} ${plural(clips.length, ["клип", "клипа", "клипов"])} · новые сверху`
              : "Сохранённые откаты появятся здесь"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className="btn-ghost" onClick={onRefresh} disabled={refreshing || loading}>
            {refreshing ? <Spinner className="h-3.5 w-3.5" /> : <RefreshIcon className="h-3.5 w-3.5" />}
            Обновить
          </button>
          <button type="button" className="btn-ghost" onClick={onOpenDir}>
            <FolderIcon className="h-3.5 w-3.5" />
            Открыть папку
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-8 pb-10">
        {loading ? (
          <div className="grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(290px,1fr))]">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-ink-700 bg-ink-850">
                <div className="skeleton aspect-video w-full" />
                <div className="space-y-2.5 p-4">
                  <div className="skeleton h-3.5 w-3/4 rounded" />
                  <div className="skeleton h-3 w-1/2 rounded" />
                  <div className="skeleton h-9 w-full rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : clips.length === 0 ? (
          <EmptyState
            hotkey={hotkey}
            bufferMinutes={bufferMinutes}
            onSaveReplay={onSaveReplay}
            savingReplay={savingReplay}
          />
        ) : (
          <div className="grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(290px,1fr))]">
            {clips.map((clip) => (
              <ClipCard
                key={clip.path}
                clip={clip}
                onWatch={() => onWatch(clip)}
                onOpenDir={onOpenDir}
                onDelete={() => setPendingDelete(clip)}
              />
            ))}
          </div>
        )}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title="Удалить клип?"
          description={
            <>
              Файл <span className="font-semibold text-mist-200">{pendingDelete.name}</span> будет
              удалён с диска без возможности восстановления.
            </>
          }
          confirmLabel="Удалить"
          loading={deleting}
          onConfirm={confirmDelete}
          onCancel={() => !deleting && setPendingDelete(null)}
        />
      )}
    </div>
  );
}

function ClipCard({
  clip,
  onWatch,
  onOpenDir,
  onDelete,
}: {
  clip: ClipInfo;
  onWatch: () => void;
  onOpenDir: () => void;
  onDelete: () => void;
}) {
  const [duration, setDuration] = useState<number | null>(null);
  const src = convertFileSrc(clip.path);

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-ink-700 bg-ink-850 transition duration-200 hover:-translate-y-0.5 hover:border-white/[0.2] hover:shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)]">
      <button
        type="button"
        onClick={onWatch}
        className="relative block aspect-video w-full overflow-hidden bg-black text-left"
        title="Смотреть клип"
      >
        <video
          src={`${src}#t=0.5`}
          preload="metadata"
          muted
          playsInline
          tabIndex={-1}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03] group-hover:brightness-[0.72]"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.72),transparent_45%)]" />
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition duration-200 group-hover:opacity-100">
          <span className="flex h-12 w-12 scale-90 items-center justify-center rounded-full bg-white text-ink-950 shadow-[0_10px_30px_-10px_rgba(255,255,255,0.6)] transition duration-200 group-hover:scale-100">
            <PlayIcon className="ml-0.5 h-5 w-5" />
          </span>
        </span>
        <span className="pointer-events-none absolute bottom-2.5 right-2.5 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white backdrop-blur-sm">
          {duration != null ? formatDuration(duration) : "—:—"}
        </span>
      </button>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <h3
            className="truncate text-[13.5px] font-semibold text-mist-100"
            title={clip.name}
          >
            {clipTitle(clip.name)}
          </h3>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-mist-500">
            <ClockIcon className="h-3.5 w-3.5 shrink-0" />
            {formatDate(clip.modified_ms)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-mist-400">
          <span className="inline-flex items-center gap-1 rounded-md bg-ink-700 px-1.5 py-0.5 tabular-nums">
            <ClockIcon className="h-3 w-3" />
            {duration != null ? formatDuration(duration) : "—:—"}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-ink-700 px-1.5 py-0.5 tabular-nums">
            <DatabaseIcon className="h-3 w-3" />
            {formatBytes(clip.size_bytes)}
          </span>
        </div>

        <div className="mt-auto flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={onWatch}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] px-3 py-2 text-[12.5px] font-semibold text-white transition hover:bg-white hover:text-ink-950"
          >
            <PlayIcon className="h-3.5 w-3.5" />
            Смотреть
          </button>
          <button
            type="button"
            onClick={onOpenDir}
            title="Открыть папку"
            className="icon-btn"
          >
            <FolderIcon className="h-[17px] w-[17px]" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Удалить"
            className="icon-btn-danger"
          >
            <TrashIcon className="h-[17px] w-[17px]" />
          </button>
        </div>
      </div>
    </article>
  );
}

function EmptyState({
  hotkey,
  bufferMinutes,
  onSaveReplay,
  savingReplay,
}: {
  hotkey: string;
  bufferMinutes: number;
  onSaveReplay: () => void;
  savingReplay: boolean;
}) {
  const parts = formatHotkeyParts(hotkey);
  return (
    <div className="mx-auto mt-10 max-w-[560px]">
      <div className="relative overflow-hidden rounded-3xl border border-ink-700 bg-ink-850/70 px-8 py-12 text-center">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(400px_220px_at_50%_0%,rgba(255,255,255,0.06),transparent_70%)]" />
        <div className="relative flex flex-col items-center">
          <div className="flex h-[76px] w-[76px] items-center justify-center rounded-[24px] border border-white/[0.14] bg-white/[0.04]">
            <RewindIcon className="h-9 w-9 text-white" strokeWidth={1.9} />
          </div>
          <h2 className="mt-6 text-[19px] font-bold text-white">Пока нет клипов</h2>
          <p className="mt-2 max-w-[420px] text-[13px] leading-relaxed text-mist-400">
            Играйте как обычно. Нажмите комбинацию клавиш — Otkatka сохранит последние{" "}
            <span className="font-semibold text-mist-200">{formatBufferLabel(bufferMinutes)}</span>{" "}
            экрана в папку клипов.
          </p>
          <div className="mt-5 flex items-center gap-2.5 rounded-xl border border-ink-700 bg-ink-900/80 px-4 py-2.5">
            <span className="text-[11.5px] text-mist-500">Хоткей</span>
            <KbdRow parts={parts} />
          </div>
          <button
            type="button"
            className="btn-primary mt-7 px-5"
            onClick={onSaveReplay}
            disabled={savingReplay}
          >
            {savingReplay ? <Spinner className="h-4 w-4" /> : <RewindIcon className="h-4 w-4" strokeWidth={2.2} />}
            {savingReplay ? "Сохранение…" : "Сохранить откат сейчас"}
          </button>
          <p className="mt-3 text-[11px] text-mist-500">
            Первый клип появится через несколько секунд после запуска записи
          </p>
        </div>
      </div>
    </div>
  );
}
