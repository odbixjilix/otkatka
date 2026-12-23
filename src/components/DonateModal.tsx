import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { DONATE_URL } from "../constants";
import type { ToastKind } from "./Toast";
import { CopyIcon, ExternalLinkIcon, HeartIcon, Spinner, XIcon } from "./icons";

async function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // fallback ниже
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-1000px";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  if (!ok) throw new Error("Буфер обмена недоступен");
}

export function DonateModal({
  onClose,
  pushToast,
}: {
  onClose: () => void;
  pushToast: (kind: ToastKind, title: string, description?: string) => void;
}) {
  const [opening, setOpening] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleOpen = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await openUrl(DONATE_URL);
    } catch (e) {
      pushToast("error", "Не удалось открыть браузер", String(e));
    } finally {
      setOpening(false);
    }
  };

  const handleCopy = async () => {
    try {
      await copyToClipboard(DONATE_URL);
      setCopied(true);
      pushToast("success", "Ссылка скопирована", DONATE_URL);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      pushToast("error", "Не удалось скопировать ссылку", String(e));
    }
  };

  return (
    <div
      className="anim-fade fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="anim-pop w-full max-w-[440px] rounded-2xl border border-ink-700 bg-ink-850 p-6 shadow-[0_40px_100px_-20px_rgba(0,0,0,0.9)]"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Поддержать автора"
      >
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.06] text-white">
            <HeartIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-white">
              Поддержать автора (odbixjilix)
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist-400">
              Otkatka развивается как бесплатный проект. Если программа оказалась полезной —
              поддержите разработку любой суммой через DonatePay.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn -mr-2 -mt-2"
            title="Закрыть"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-ink-700 bg-ink-900 px-3.5 py-3">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-mist-500">
            Страница поддержки
          </div>
          <div className="mt-1 break-all font-mono text-[12px] text-mist-200">{DONATE_URL}</div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-end">
          <button type="button" className="btn-secondary" onClick={() => void handleCopy()}>
            <CopyIcon className="h-4 w-4" />
            {copied ? "Скопировано" : "Скопировать ссылку"}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleOpen()}
            disabled={opening}
          >
            {opening ? (
              <Spinner className="h-4 w-4" />
            ) : (
              <ExternalLinkIcon className="h-4 w-4" />
            )}
            Перейти на DonatePay
          </button>
        </div>
      </div>
    </div>
  );
}
