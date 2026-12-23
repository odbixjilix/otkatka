import { useEffect, type ReactNode } from "react";
import { Spinner, TrashIcon } from "./icons";

export function ConfirmDialog({
  title,
  description,
  confirmLabel = "Удалить",
  cancelLabel = "Отмена",
  danger = true,
  loading = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="anim-fade fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      onMouseDown={onCancel}
    >
      <div
        className="anim-pop w-full max-w-[420px] rounded-2xl border border-ink-700 bg-ink-850 p-6 shadow-[0_40px_100px_-20px_rgba(0,0,0,0.9)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              danger ? "bg-white/10 text-white" : "bg-white/[0.06] text-mist-200"
            }`}
          >
            <TrashIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-white">{title}</h2>
            <div className="mt-1.5 break-words text-[12.5px] leading-relaxed text-mist-400">
              {description}
            </div>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
              danger
                ? "bg-white text-ink-950 shadow-[0_10px_28px_-14px_rgba(255,255,255,0.5)] hover:bg-mist-200"
                : "bg-white text-ink-950 shadow-[0_10px_28px_-14px_rgba(255,255,255,0.5)] hover:bg-mist-200"
            }`}
          >
            {loading && <Spinner />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
