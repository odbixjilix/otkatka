import type { ReactNode } from "react";
import type { AppConfig, Tab } from "../types";
import { formatHotkeyParts } from "../lib/hotkey";
import { formatBufferLabel } from "../lib/format";
import { KbdRow } from "./ui";
import { FilmIcon, HeartIcon, HomeIcon, InfoIcon, RewindIcon, SlidersIcon, Spinner } from "./icons";

export function Sidebar({
  tab,
  onTabChange,
  config,
  clipCount,
  onSaveReplay,
  savingReplay,
  onOpenDonate,
}: {
  tab: Tab;
  onTabChange: (tab: Tab) => void;
  config: AppConfig;
  clipCount: number;
  onSaveReplay: () => void;
  savingReplay: boolean;
  onOpenDonate: () => void;
}) {
  const hotkeyParts = formatHotkeyParts(config.hotkey);

  return (
    <aside className="relative z-20 flex h-full w-[264px] shrink-0 flex-col border-r border-ink-700 bg-ink-900/95">
      {/* Логотип */}
      <div className="flex items-center gap-3 px-5 pb-5 pt-6">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[linear-gradient(135deg,#ffffff_0%,#a1a1aa_100%)] shadow-[0_10px_24px_-10px_rgba(255,255,255,0.45)]">
          <RewindIcon className="h-[22px] w-[22px] text-ink-950" strokeWidth={2.4} />
        </div>
        <div className="min-w-0">
          <div className="text-[17px] font-bold leading-none tracking-tight text-white">
            Otkatka
          </div>
          <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-mist-500">
            Replay buffer
          </div>
        </div>
      </div>

      {/* Статус записи */}
      <div
        className="mx-4 rounded-xl border border-white/[0.1] bg-white/[0.03] p-3.5"
        title={`Откат сохраняется по хоткею ${config.hotkey}`}
      >
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-40" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.7)]" />
          </span>
          <span className="text-[13px] font-semibold text-white">Запись активна</span>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11px] text-mist-400">Хоткей отката</span>
          <KbdRow parts={hotkeyParts} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-mist-400">Буфер</span>
          <span className="text-[11px] font-medium text-mist-200">
            {formatBufferLabel(config.buffer_minutes)} · {config.fps} FPS
          </span>
        </div>
      </div>

      {/* Быстрое сохранение */}
      <div className="px-4 pt-3">
        <button
          type="button"
          onClick={onSaveReplay}
          disabled={savingReplay}
          title={`Сохранить последние ${config.buffer_minutes} мин (${config.hotkey})`}
          className="btn-primary w-full py-3"
        >
          {savingReplay ? <Spinner className="h-4 w-4" /> : <RewindIcon className="h-4 w-4" strokeWidth={2.2} />}
          {savingReplay ? "Сохранение…" : "Сохранить откат"}
        </button>
        <p className="mt-2 text-center text-[11px] text-mist-500">
          или нажмите <span className="font-semibold text-mist-300">{config.hotkey}</span>
        </p>
      </div>

      {/* Навигация */}
      <nav className="mt-5 flex flex-1 flex-col gap-1 px-3">
        <NavItem
          active={tab === "home"}
          icon={<HomeIcon className="h-[18px] w-[18px]" />}
          label="Главная"
          badge={clipCount > 0 ? String(clipCount) : undefined}
          onClick={() => onTabChange("home")}
        />
        <NavItem
          active={tab === "settings"}
          icon={<SlidersIcon className="h-[18px] w-[18px]" />}
          label="Настройки"
          onClick={() => onTabChange("settings")}
        />
        <NavItem
          active={tab === "about"}
          icon={<InfoIcon className="h-[18px] w-[18px]" />}
          label="О программе"
          onClick={() => onTabChange("about")}
        />
      </nav>

      {/* Поддержать автора */}
      <div className="px-4 pb-3 pt-4">
        <button
          type="button"
          onClick={onOpenDonate}
          title="Поддержать автора (DonatePay)"
          className="group flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.03] px-3 py-2.5 text-[12.5px] font-medium text-mist-300 transition hover:border-white/[0.22] hover:bg-white/[0.07] hover:text-white active:scale-[0.98]"
        >
          <HeartIcon className="h-4 w-4 text-mist-400 transition group-hover:text-white" />
          Поддержать
        </button>
      </div>

      {/* Подсказка */}
      <div className="flex items-start gap-2.5 border-t border-ink-700 px-5 py-4">
        <FilmIcon className="mt-0.5 h-4 w-4 shrink-0 text-mist-500" />
        <p className="text-[11px] leading-relaxed text-mist-500">
          Закройте окно — Otkatka останется в трее и продолжит запись.
        </p>
      </div>
    </aside>
  );
}

function NavItem({
  active,
  icon,
  label,
  badge,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
        active
          ? "bg-white/[0.07] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]"
          : "text-mist-400 hover:bg-white/[0.04] hover:text-mist-100"
      }`}
    >
      {active && (
        <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" />
      )}
      <span className={active ? "text-accent-soft" : "text-mist-500"}>{icon}</span>
      <span className="flex-1 text-left">{label}</span>
      {badge && (
        <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-mist-300">
          {badge}
        </span>
      )}
    </button>
  );
}
