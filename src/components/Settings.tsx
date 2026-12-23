import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { AppConfig, AudioDeviceInfo } from "../types";
import { fileName } from "../lib/format";
import { HotkeyInput } from "./HotkeyInput";
import type { ToastKind } from "./Toast";
import { Segmented, Select, Toggle } from "./ui";
import {
  BellIcon,
  DatabaseIcon,
  FilmIcon,
  FolderIcon,
  KeyboardIcon,
  MicIcon,
  PowerIcon,
  RefreshIcon,
  SaveIcon,
  Spinner,
  VolumeIcon,
  XIcon,
} from "./icons";

const BUFFER_OPTIONS = [1, 2, 3, 5, 10] as const;
const FPS_OPTIONS = [30, 60] as const;

const RESOLUTION_OPTIONS = [
  { value: "native", label: "Нативное разрешение монитора" },
  { value: "1920x1080", label: "1920 × 1080 · Full HD" },
  { value: "1280x720", label: "1280 × 720 · HD" },
];

const CODEC_OPTIONS = [
  { value: "auto", label: "Автоопределение (Рекомендуется)" },
  { value: "h264_nvenc", label: "NVIDIA (NVENC) · H.264" },
  { value: "hevc_nvenc", label: "NVIDIA (NVENC) · H.265 / HEVC" },
  { value: "h264_amf", label: "AMD (AMF) · H.264" },
  { value: "hevc_amf", label: "AMD (AMF) · H.265 / HEVC" },
  { value: "h264_qsv", label: "Intel (QuickSync) · H.264" },
  { value: "libx264", label: "Процессор (CPU x264)" },
];

const ENCODERS_HINT =
  "Автоопределение тестирует FFmpeg и выбирает доступный энкодер: NVIDIA → AMD → Intel → CPU.";

const BITRATE_MIN = 5;
const BITRATE_MAX = 50;

export function Settings({
  config,
  onSaved,
  pushToast,
}: {
  config: AppConfig;
  onSaved: (config: AppConfig) => void;
  pushToast: (kind: ToastKind, title: string, description?: string) => void;
}) {
  const [saved, setSaved] = useState<AppConfig>(config);
  const [draft, setDraft] = useState<AppConfig>(config);
  const [saving, setSaving] = useState(false);

  const [mics, setMics] = useState<AudioDeviceInfo[]>([]);
  const [micsLoading, setMicsLoading] = useState(true);
  const [micsError, setMicsError] = useState<string | null>(null);
  const [testingSound, setTestingSound] = useState(false);

  useEffect(() => {
    setSaved(config);
    setDraft(config);
  }, [config]);

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(saved),
    [draft, saved],
  );

  const update = useCallback(
    <K extends keyof AppConfig>(key: K, value: AppConfig[K]) => {
      setDraft((d) => ({ ...d, [key]: value }));
    },
    [],
  );

  const loadMicrophones = useCallback(async () => {
    setMicsLoading(true);
    setMicsError(null);
    try {
      const list = await invoke<AudioDeviceInfo[]>("list_microphones");
      setMics(list);
    } catch (e) {
      setMics([]);
      setMicsError(String(e));
    } finally {
      setMicsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMicrophones();
  }, [loadMicrophones]);

  async function pickFolder() {
    try {
      const res = await open({
        directory: true,
        multiple: false,
        title: "Папка для сохранения клипов",
        defaultPath: draft.save_dir || undefined,
      });
      if (typeof res === "string" && res.trim()) update("save_dir", res);
    } catch (e) {
      pushToast("error", "Не удалось открыть диалог", String(e));
    }
  }

  async function pickSound() {
    try {
      const res = await open({
        multiple: false,
        title: "Звук уведомления",
        defaultPath: draft.notification_sound_path || undefined,
        filters: [{ name: "Аудиофайлы", extensions: ["wav", "mp3"] }],
      });
      if (typeof res === "string" && res.trim()) update("notification_sound_path", res);
    } catch (e) {
      pushToast("error", "Не удалось открыть диалог", String(e));
    }
  }

  async function testSound() {
    if (testingSound) return;
    setTestingSound(true);
    try {
      await invoke("test_notification_sound", {
        path: draft.notification_sound_path ?? null,
      });
    } catch (e) {
      pushToast("error", "Не удалось проиграть звук", String(e));
    } finally {
      window.setTimeout(() => setTestingSound(false), 500);
    }
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await invoke<AppConfig>("save_config", { config: draft });
      setSaved(updated);
      setDraft(updated);
      onSaved(updated);
      pushToast("success", "Настройки сохранены", "Параметры записи, звука и хоткей применены.");
    } catch (e) {
      pushToast("error", "Не удалось сохранить настройки", String(e));
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setDraft(saved);
    pushToast("info", "Изменения сброшены", "Восстановлены последние сохранённые настройки.");
  }

  const bitrateFill = `${((draft.bitrate_mbps - BITRATE_MIN) / (BITRATE_MAX - BITRATE_MIN)) * 100}%`;
  const micKnown = mics.some((m) => m.id === draft.mic_device);
  const soundPath = draft.notification_sound_path;

  return (
    <div className="flex h-full flex-col">
      <header className="px-8 pb-6 pt-8">
        <h1 className="text-[24px] font-bold tracking-tight text-white">Настройки</h1>
        <p className="mt-1.5 text-[13px] text-mist-400">
          Параметры записи, звука и хоткея. Изменения вступят в силу после сохранения.
        </p>
      </header>

      <div className="flex-1 overflow-y-auto px-8 pb-8">
        <div className="mx-auto flex max-w-[820px] flex-col gap-5">
          {/* Папка сохранения */}
          <Section
            icon={<FolderIcon className="h-[18px] w-[18px]" />}
            title="Папка сохранения"
            description="Куда складываются сохранённые откаты (MP4)."
          >
            <div className="flex items-center gap-2.5">
              <div className="relative flex-1">
                <DatabaseIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
                <input
                  type="text"
                  value={draft.save_dir}
                  spellCheck={false}
                  onChange={(e) => update("save_dir", e.target.value)}
                  placeholder="C:\Users\...\Videos\Otkatka"
                  className="w-full rounded-xl border border-ink-700 bg-ink-900 py-2.5 pl-9 pr-3 text-[12.5px] text-mist-100 outline-none transition placeholder:text-mist-500 hover:border-white/[0.16] focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
                />
              </div>
              <button type="button" className="btn-secondary shrink-0 py-2.5" onClick={pickFolder}>
                <FolderIcon className="h-4 w-4" />
                Обзор
              </button>
            </div>
          </Section>

          {/* Параметры записи */}
          <Section
            icon={<FilmIcon className="h-[18px] w-[18px]" />}
            title="Параметры записи"
            description="Кольцевой буфер хранит последние минуты экрана в фоне."
          >
            <Row label="Длительность буфера" hint="Сколько последних минут держать в памяти">
              <Segmented
                options={BUFFER_OPTIONS}
                value={draft.buffer_minutes as (typeof BUFFER_OPTIONS)[number]}
                onChange={(v) => update("buffer_minutes", v)}
                format={(v) => `${v} мин`}
              />
            </Row>

            <Divider />

            <Row label="Частота кадров" hint="Плавность записи">
              <Segmented
                options={FPS_OPTIONS}
                value={draft.fps as (typeof FPS_OPTIONS)[number]}
                onChange={(v) => update("fps", v)}
                format={(v) => `${v} FPS`}
              />
            </Row>

            <Divider />

            <Row label="Разрешение" hint="Масштабирование кадра при захвате">
              <Select
                value={draft.resolution}
                onChange={(v) => update("resolution", v)}
                className="w-[260px]"
              >
                {RESOLUTION_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Row>

            <Divider />

            <Row label="Кодек / видеокарта" hint={ENCODERS_HINT}>
              <Select
                value={draft.codec}
                onChange={(v) => update("codec", v)}
                className="w-[280px]"
              >
                {CODEC_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Row>

            <Divider />

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium text-mist-100">Битрейт видео</div>
                  <div className="mt-0.5 text-[11.5px] text-mist-500">
                    Качество записи: выше — чётче картинка и больше размер файла
                  </div>
                </div>
                <div className="shrink-0 rounded-lg border border-accent/25 bg-accent/10 px-2.5 py-1 text-[12.5px] font-bold tabular-nums text-accent-soft">
                  {draft.bitrate_mbps} Мбит/с
                </div>
              </div>
              <input
                type="range"
                className="slider w-full"
                min={BITRATE_MIN}
                max={BITRATE_MAX}
                step={1}
                value={draft.bitrate_mbps}
                onChange={(e) => update("bitrate_mbps", Number(e.target.value))}
                style={{ "--fill": bitrateFill } as CSSProperties}
                aria-label="Битрейт видео"
              />
              <div className="flex justify-between px-0.5 text-[10.5px] font-medium text-mist-500">
                {[5, 15, 25, 35, 50].map((v) => (
                  <span key={v} className={v === draft.bitrate_mbps ? "text-accent-soft" : undefined}>
                    {v}
                  </span>
                ))}
              </div>
            </div>
          </Section>

          {/* Звук */}
          <Section
            icon={<MicIcon className="h-[18px] w-[18px]" />}
            title="Звук"
            description="Системный звук записывается всегда, микрофон — по желанию."
          >
            <Row label="Записывать микрофон" hint="Микшировать голос с системным звуком">
              <Toggle
                checked={draft.mic_enabled}
                onChange={(v) => update("mic_enabled", v)}
                label="Записывать микрофон"
              />
            </Row>

            <div className={draft.mic_enabled ? "space-y-2" : "space-y-2 opacity-45"}>
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-mist-400">Устройство ввода</span>
                <button
                  type="button"
                  onClick={() => void loadMicrophones()}
                  disabled={micsLoading}
                  className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-mist-400 transition hover:text-accent-soft disabled:opacity-50"
                >
                  <RefreshIcon className={`h-3 w-3 ${micsLoading ? "animate-spin" : ""}`} />
                  Обновить список
                </button>
              </div>
              <Select
                value={draft.mic_device}
                onChange={(v) => update("mic_device", v)}
                disabled={!draft.mic_enabled}
                className="w-full"
              >
                <option value="">Микрофон по умолчанию</option>
                {mics.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
                {draft.mic_device && !micKnown && !micsLoading && (
                  <option value={draft.mic_device}>Сохранённый микрофон (не найден)</option>
                )}
              </Select>
              {micsError && (
                <p className="text-[11.5px] text-mist-300">
                  Не удалось получить список микрофонов: {micsError}
                </p>
              )}
              {!micsError && micsLoading && (
                <p className="text-[11.5px] text-mist-500">Поиск микрофонов…</p>
              )}
            </div>

            <Divider />

            <div className="space-y-3">
              <div>
                <div className="flex items-center gap-2 text-[13px] font-medium text-mist-100">
                  <BellIcon className="h-4 w-4 text-mist-400" />
                  Звук уведомления
                </div>
                <div className="mt-0.5 text-[11.5px] text-mist-500">
                  Проигрывается при сохранении отката. Поддерживаются .wav и .mp3.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-ink-700 bg-ink-900 p-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ink-800 text-accent-soft">
                  <VolumeIcon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-[160px] flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-mist-100">
                    {soundPath ? fileName(soundPath) : "Стандартный сигнал"}
                  </div>
                  <div
                    className="truncate text-[11px] text-mist-500"
                    title={soundPath ?? undefined}
                  >
                    {soundPath ?? "Встроенный короткий сигнал Otkatka"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => void testSound()}
                    disabled={testingSound}
                    title="Прослушать звук"
                  >
                    {testingSound ? (
                      <Spinner className="h-3.5 w-3.5" />
                    ) : (
                      <VolumeIcon className="h-3.5 w-3.5" />
                    )}
                    Прослушать
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => void pickSound()}>
                    <FolderIcon className="h-3.5 w-3.5" />
                    Выбрать файл
                  </button>
                  {soundPath && (
                    <button
                      type="button"
                      className="icon-btn h-8 w-8"
                      onClick={() => update("notification_sound_path", null)}
                      title="Сбросить на стандартный сигнал"
                    >
                      <XIcon className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </Section>

          {/* Хоткей и автозапуск */}
          <Section
            icon={<KeyboardIcon className="h-[18px] w-[18px]" />}
            title="Хоткей и автозапуск"
            description="Глобальная комбинация сохраняет откат из любого приложения."
          >
            <Row
              label="Комбинация клавиш"
              hint="Нажмите на поле и введите комбинацию — например, Alt+F10 или Ctrl+Shift+S"
            >
              <HotkeyInput value={draft.hotkey} onChange={(v) => update("hotkey", v)} />
            </Row>

            <Divider />

            <Row
              label="Запускать вместе с Windows"
              hint="Автостарт при входе в систему с мгновенным началом фоновой записи"
            >
              <span className="hidden text-mist-500 sm:inline">
                <PowerIcon className="h-4 w-4" />
              </span>
              <Toggle
                checked={draft.autostart}
                onChange={(v) => update("autostart", v)}
                label="Запускать вместе с Windows"
              />
            </Row>
          </Section>
        </div>
      </div>

      {/* Панель действий */}
      <footer className="relative z-10 border-t border-ink-700 bg-ink-900/80 px-8 py-4 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[820px] flex-wrap items-center justify-between gap-3">
          <div className="text-[12px]">
            {dirty ? (
              <span className="inline-flex items-center gap-2 font-medium text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                Есть несохранённые изменения
              </span>
            ) : (
              <span className="text-mist-500">Все изменения сохранены</span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              className="btn-secondary"
              onClick={handleReset}
              disabled={!dirty || saving}
            >
              Сбросить
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? <Spinner className="h-4 w-4" /> : <SaveIcon className="h-4 w-4" />}
              {saving ? "Сохранение…" : "Сохранить настройки"}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Section({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-ink-700 bg-ink-850/80 p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent-soft">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="text-[14.5px] font-semibold text-white">{title}</h2>
          {description && (
            <p className="mt-0.5 text-[12px] leading-relaxed text-mist-500">{description}</p>
          )}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-[240px]">
        <div className="text-[13px] font-medium text-mist-100">{label}</div>
        {hint && (
          <div className="mt-0.5 text-[11.5px] leading-relaxed text-mist-500">{hint}</div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2.5">{children}</div>
    </div>
  );
}

function Divider() {
  return <div className="h-px bg-ink-700" />;
}
