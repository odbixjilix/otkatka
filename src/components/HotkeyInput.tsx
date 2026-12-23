import { useEffect, useRef, useState } from "react";
import {
  formatHotkeyParts,
  isFunctionKeyToken,
  isModifierCode,
  keyTokenFromCode,
  modifiersFromEvent,
  prettyToken,
} from "../lib/hotkey";
import { KeyboardIcon } from "./icons";
import { Kbd } from "./ui";

export function HotkeyInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [held, setHeld] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [shake, setShake] = useState(0);

  useEffect(() => {
    if (!recording) return;

    const fail = (message: string) => {
      setError(message);
      setShake((s) => s + 1);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;

      if (e.code === "Escape") {
        setRecording(false);
        setHeld([]);
        setError(null);
        return;
      }

      const mods = modifiersFromEvent(e);

      if (isModifierCode(e.code)) {
        setHeld(mods);
        setError(null);
        return;
      }

      const keyToken = keyTokenFromCode(e.code);
      if (!keyToken) {
        fail("Эта клавиша не поддерживается");
        return;
      }
      if (mods.length === 0 && !isFunctionKeyToken(keyToken)) {
        fail("Добавьте Ctrl, Alt или Shift");
        setHeld([]);
        return;
      }

      onChange([...mods, keyToken].join("+"));
      setRecording(false);
      setHeld([]);
      setError(null);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (isModifierCode(e.code)) {
        setHeld(modifiersFromEvent(e));
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [recording, onChange]);

  const parts = formatHotkeyParts(value);

  return (
    <div className="flex flex-col gap-2">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          setRecording((r) => !r);
          setHeld([]);
          setError(null);
        }}
        key={shake}
        className={`flex min-w-[260px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left outline-none transition ${
          recording
            ? "border-white/70 bg-white/[0.06] shadow-[0_0_0_3px_rgba(255,255,255,0.12)]"
            : error
              ? "anim-shake border-white/40 bg-ink-900 hover:border-white/60"
              : "border-ink-700 bg-ink-900 hover:border-white/[0.2]"
        }`}
        title={recording ? "Нажмите комбинацию клавиш. Esc — отмена" : "Нажмите, чтобы изменить комбинацию"}
      >
        {recording ? (
          held.length > 0 ? (
            <span className="flex items-center gap-1.5">
              {held.map((token) => (
                <Kbd key={token}>{prettyToken(token)}</Kbd>
              ))}
              <span className="text-[12px] text-mist-500">+ …</span>
            </span>
          ) : (
            <span className="flex items-center gap-2 text-[12.5px] font-medium text-accent-soft">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
              Нажмите комбинацию…
            </span>
          )
        ) : (
          <span className="flex flex-wrap items-center gap-1">
            {parts.map((part, i) => (
              <Kbd key={`${part}-${i}`}>{part}</Kbd>
            ))}
          </span>
        )}
        <KeyboardIcon
          className={`h-4 w-4 shrink-0 ${recording ? "text-accent" : "text-mist-500"}`}
        />
      </button>
      <div className="min-h-[16px] text-[11.5px]">
        {error ? (
          <span className="font-medium text-white">{error}</span>
        ) : recording ? (
          <span className="text-mist-500">Esc — отмена · нужен хотя бы один модификатор</span>
        ) : (
          <span className="text-mist-500">Формат: {value}</span>
        )}
      </div>
    </div>
  );
}
