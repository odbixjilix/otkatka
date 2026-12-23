import { AlertIcon, CheckIcon, InfoIcon, XIcon } from "./icons";

export type ToastKind = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
}

const KIND_STYLES: Record<ToastKind, { iconWrap: string; bar: string }> = {
  success: {
    iconWrap: "bg-white/10 text-white",
    bar: "bg-white",
  },
  error: {
    iconWrap: "bg-white/[0.06] text-mist-300",
    bar: "bg-mist-400",
  },
  info: {
    iconWrap: "bg-white/[0.06] text-mist-300",
    bar: "bg-mist-500",
  },
};

function ToastIcon({ kind }: { kind: ToastKind }) {
  if (kind === "success") return <CheckIcon className="h-4 w-4" />;
  if (kind === "error") return <AlertIcon className="h-4 w-4" />;
  return <InfoIcon className="h-4 w-4" />;
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-[350px] max-w-[calc(100vw-40px)] flex-col gap-2.5">
      {toasts.map((toast) => {
        const styles = KIND_STYLES[toast.kind];
        return (
          <div
            key={toast.id}
            className="anim-toast pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl border border-ink-700 bg-ink-800/95 p-3.5 pr-2.5 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.85)] backdrop-blur-xl"
          >
            <span className={`absolute inset-y-0 left-0 w-[3px] ${styles.bar}`} />
            <span
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${styles.iconWrap}`}
            >
              <ToastIcon kind={toast.kind} />
            </span>
            <div className="min-w-0 flex-1 py-0.5">
              <div className="text-[13px] font-semibold leading-snug text-white">{toast.title}</div>
              {toast.description && (
                <div className="mt-0.5 break-words text-[11.5px] leading-relaxed text-mist-400">
                  {toast.description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-mist-500 transition hover:bg-white/[0.08] hover:text-white"
              title="Закрыть"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
