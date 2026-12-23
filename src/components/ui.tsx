import type { ReactNode } from "react";
import { ChevronDownIcon } from "./icons";

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function KbdRow({ parts, className = "" }: { parts: string[]; className?: string }) {
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {parts.map((part, i) => (
        <Kbd key={`${part}-${i}`}>{part}</Kbd>
      ))}
    </span>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        checked
          ? "border-accent/60 bg-accent"
          : "border-white/[0.1] bg-ink-700"
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] rounded-full shadow-sm transition-transform duration-200 ${
          checked
            ? "translate-x-[22px] bg-ink-950"
            : "translate-x-[3px] bg-mist-300"
        }`}
      />
    </button>
  );
}

export function Select({
  value,
  onChange,
  disabled,
  children,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none rounded-lg border border-ink-700 bg-ink-900 py-2 pl-3 pr-9 text-[12.5px] font-medium text-mist-100 outline-none transition hover:border-white/[0.16] focus:border-accent/60 focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {children}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
    </div>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  format,
}: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  format?: (value: T) => string;
}) {
  return (
    <div className="inline-flex items-center rounded-xl border border-ink-700 bg-ink-900 p-1">
      {options.map((option) => {
        const active = option === value;
        return (
          <button
            key={String(option)}
            type="button"
            onClick={() => onChange(option)}
            className={`min-w-[46px] rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition ${
              active
                ? "bg-accent text-ink-950 shadow-[0_4px_14px_-6px_rgba(255,255,255,0.4)]"
                : "text-mist-400 hover:bg-white/[0.06] hover:text-mist-100"
            }`}
          >
            {format ? format(option) : String(option)}
          </button>
        );
      })}
    </div>
  );
}
