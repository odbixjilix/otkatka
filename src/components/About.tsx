import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SystemInfo } from "../types";
import type { ToastKind } from "./Toast";
import {
  CheckIcon,
  FolderIcon,
  InfoIcon,
  RefreshIcon,
  RewindIcon,
  SparkIcon,
  Spinner,
} from "./icons";

const FEATURES = [
  {
    title: "Фоновая запись последних минут экрана",
    text: "Otkatka постоянно держит в кольцевом буфере последние минуты экрана — без нагрузки на систему и без потери FPS в играх.",
  },
  {
    title: "Мгновенное сохранение откатов",
    text: "Одно нажатие горячей клавиши — и последние минуты уже сохранены в MP4. Работает из любого приложения.",
  },
  {
    title: "Поддержка NVIDIA, AMD и Intel",
    text: "Аппаратное кодирование NVENC, AMF и QuickSync с автоматическим выбором доступного энкодера на любом ПК.",
  },
];

export function About({
  onOpenDir,
  pushToast,
}: {
  onOpenDir: () => void;
  pushToast: (kind: ToastKind, title: string, description?: string) => void;
}) {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const loadInfo = useCallback(async () => {
    setLoading(true);
    try {
      const res = await invoke<SystemInfo>("get_system_info");
      setInfo(res);
    } catch (e) {
      pushToast("error", "Не удалось получить сведения о системе", String(e));
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const version = info?.app_version ?? "1.0.0";

  return (
    <div className="flex h-full flex-col">
      <header className="px-8 pb-6 pt-8">
        <h1 className="text-[24px] font-bold tracking-tight text-white">О программе</h1>
        <p className="mt-1.5 text-[13px] text-mist-400">
          Сведения о приложении и текущей конфигурации системы.
        </p>
      </header>

      <div className="flex-1 overflow-y-auto px-8 pb-10">
        <div className="mx-auto flex max-w-[820px] flex-col gap-5">
          {/* Карточка приложения */}
          <section className="relative overflow-hidden rounded-2xl border border-ink-700 bg-ink-850/80 p-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(420px_200px_at_0%_0%,rgba(255,255,255,0.05),transparent_70%)]" />
            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#ffffff_0%,#a1a1aa_100%)] shadow-[0_12px_28px_-12px_rgba(255,255,255,0.5)]">
                  <RewindIcon className="h-7 w-7 text-ink-950" strokeWidth={2.4} />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-[22px] font-bold leading-none tracking-tight text-white">
                      Otkatka
                    </h2>
                    <span className="rounded-full border border-white/20 bg-white/[0.08] px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-white">
                      Версия {version}
                    </span>
                  </div>
                  <p className="mt-2 text-[12.5px] text-mist-400">
                    Создано: <span className="font-semibold text-mist-200">odbixjilix</span>
                  </p>
                </div>
              </div>
              <span className="hidden items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-900 px-2.5 py-1.5 text-[11px] font-medium text-mist-400 sm:inline-flex">
                <RewindIcon className="h-3.5 w-3.5" />
                Replay buffer
              </span>
            </div>
            <p className="relative mt-5 text-[12.5px] leading-relaxed text-mist-400">
              Otkatka — лёгкая программа для мгновенного сохранения последних минут экрана.
              Записывает в фоне, не мешает работе и играм, а по горячей клавише сохраняет готовый
              клип.
            </p>
          </section>

          {/* Возможности */}
          <section className="rounded-2xl border border-ink-700 bg-ink-850/80 p-6">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent-soft">
                <InfoIcon className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-semibold text-white">Возможности</h2>
                <p className="mt-0.5 text-[12px] leading-relaxed text-mist-500">
                  Что умеет Otkatka прямо сейчас.
                </p>
              </div>
            </div>
            <ul className="space-y-3.5">
              {FEATURES.map((f) => (
                <li key={f.title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white">
                    <CheckIcon className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-mist-100">{f.title}</div>
                    <div className="mt-0.5 text-[12px] leading-relaxed text-mist-500">{f.text}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* Будущие обновления */}
          <section className="rounded-2xl border border-ink-700 bg-ink-850/80 p-6">
            <div className="mb-4 flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent-soft">
                <SparkIcon className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[14.5px] font-semibold text-white">В будущих обновлениях</h2>
                <p className="mt-0.5 text-[12px] leading-relaxed text-mist-500">
                  То, над чем мы уже работаем.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-ink-700 bg-ink-900 p-4">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-700 bg-ink-800 text-mist-300">
                <SparkIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-mist-100">
                  Встроенный редактор клипов
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-mist-500">
                  Быстрая обрезка и склейка клипов прямо внутри Otkatka — без сторонних программ и
                  долгого экспорта.
                </p>
              </div>
              <span className="ml-auto hidden shrink-0 rounded-full border border-ink-700 bg-ink-800 px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-mist-400 sm:inline-block">
                Скоро
              </span>
            </div>
          </section>

          {/* Техническая сводка */}
          <section className="rounded-2xl border border-ink-700 bg-ink-850/80 p-6">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent-soft">
                  <InfoIcon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[14.5px] font-semibold text-white">Техническая сводка</h2>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-mist-500">
                    Активная конфигурация этой системы.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-ghost shrink-0"
                onClick={() => void loadInfo()}
                disabled={loading}
              >
                {loading ? (
                  <Spinner className="h-3.5 w-3.5" />
                ) : (
                  <RefreshIcon className="h-3.5 w-3.5" />
                )}
                Обновить
              </button>
            </div>

            <div className="divide-y divide-ink-700 overflow-hidden rounded-xl border border-ink-700 bg-ink-900">
              <InfoRow
                label="Активный энкодер"
                value={info?.active_codec_label || info?.active_codec || "—"}
                mono
              />
              <div className="px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium uppercase tracking-wide text-mist-500">
                      Путь к папке сохранения
                    </div>
                    <div
                      className="mt-1 break-all font-mono text-[12px] text-mist-200"
                      title={info?.save_dir}
                    >
                      {info?.save_dir || "—"}
                    </div>
                  </div>
                  <button type="button" className="btn-secondary shrink-0" onClick={onOpenDir}>
                    <FolderIcon className="h-4 w-4" />
                    Открыть
                  </button>
                </div>
              </div>
              <InfoRow
                label="FFmpeg"
                value={
                  info
                    ? info.ffmpeg_found
                      ? "Встроенный — найден"
                      : "Не найден"
                    : "—"
                }
              />
              {info?.ffmpeg_path && (
                <div className="px-4 py-3.5">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-mist-500">
                    Путь к FFmpeg
                  </div>
                  <div className="mt-1 break-all font-mono text-[11.5px] text-mist-400">
                    {info.ffmpeg_path}
                  </div>
                </div>
              )}
              <InfoRow
                label="Операционная система"
                value={info ? `${info.os} · ${info.arch}` : "—"}
              />
            </div>
          </section>

          <p className="pb-2 text-center text-[11px] text-mist-500">
            Otkatka · Версия {version} · Создано: odbixjilix
          </p>
        </div>
      </div>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
      <span className="text-[11px] font-medium uppercase tracking-wide text-mist-500">
        {label}
      </span>
      <span
        className={`text-[12.5px] font-medium text-mist-100 ${
          mono ? "font-mono text-mist-200" : ""
        }`}
      >
        {value}
      </span>
    </div>
  );
}
