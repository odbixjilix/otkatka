import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppConfig, ClipInfo, Tab } from "./types";
import { fileName } from "./lib/format";
import { Sidebar } from "./components/Sidebar";
import { Gallery } from "./components/Gallery";
import { Settings } from "./components/Settings";
import { About } from "./components/About";
import { VideoPlayerModal } from "./components/VideoPlayerModal";
import { DonateModal } from "./components/DonateModal";
import { ToastStack, type ToastItem, type ToastKind } from "./components/Toast";
import { Spinner } from "./components/icons";

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [clips, setClips] = useState<ClipInfo[]>([]);
  const [clipsLoading, setClipsLoading] = useState(true);
  const [clipsRefreshing, setClipsRefreshing] = useState(false);
  const [savingReplay, setSavingReplay] = useState(false);
  const [playerClip, setPlayerClip] = useState<ClipInfo | null>(null);
  const [donateOpen, setDonateOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);

  const pushToast = useCallback(
    (kind: ToastKind, title: string, description?: string) => {
      const id = ++toastId.current;
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshClips = useCallback(
    async (silent = false) => {
      if (!silent) setClipsRefreshing(true);
      try {
        const list = await invoke<ClipInfo[]>("list_clips");
        const sorted = [...list].sort((a, b) => b.modified_ms - a.modified_ms);
        setClips(sorted);
      } catch (e) {
        pushToast("error", "Не удалось загрузить клипы", String(e));
      } finally {
        setClipsLoading(false);
        setClipsRefreshing(false);
      }
    },
    [pushToast],
  );

  // Первичная загрузка конфига и списка клипов.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cfg = await invoke<AppConfig>("get_config");
        if (alive) setConfig(cfg);
      } catch (e) {
        if (alive) pushToast("error", "Не удалось загрузить настройки", String(e));
      }
    })();
    void refreshClips(true);
    return () => {
      alive = false;
    };
  }, [pushToast, refreshClips]);

  // События от бэкенда: откат сохранён по хоткею / из трея.
  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    (async () => {
      const unSaved = await listen<string>("replay-saved", (event) => {
        pushToast("success", "Откат сохранён", fileName(event.payload));
        void refreshClips(true);
      });
      const unError = await listen<string>("replay-error", (event) => {
        pushToast("error", "Не удалось сохранить откат", event.payload);
      });
      if (disposed) {
        unSaved();
        unError();
      } else {
        unlisteners.push(unSaved, unError);
      }
    })().catch(() => {});

    return () => {
      disposed = true;
      unlisteners.forEach((un) => un());
    };
  }, [pushToast, refreshClips]);

  const handleSaveReplay = useCallback(async () => {
    if (savingReplay) return;
    setSavingReplay(true);
    try {
      const path = await invoke<string>("save_replay");
      pushToast("success", "Откат сохранён", fileName(path));
      await refreshClips(true);
    } catch (e) {
      pushToast("error", "Не удалось сохранить откат", String(e));
    } finally {
      setSavingReplay(false);
    }
  }, [savingReplay, pushToast, refreshClips]);

  const handleDeleteClip = useCallback(
    async (clip: ClipInfo): Promise<boolean> => {
      try {
        await invoke("delete_clip", { path: clip.path });
        setClips((prev) => prev.filter((c) => c.path !== clip.path));
        setPlayerClip((prev) => (prev && prev.path === clip.path ? null : prev));
        pushToast("success", "Клип удалён", clip.name);
        return true;
      } catch (e) {
        pushToast("error", "Не удалось удалить клип", String(e));
        return false;
      }
    },
    [pushToast],
  );

  const handleOpenDir = useCallback(async () => {
    try {
      await invoke("open_save_dir");
    } catch (e) {
      pushToast("error", "Не удалось открыть папку", String(e));
    }
  }, [pushToast]);

  if (!config) {
    return (
      <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-ink-950 text-mist-400">
        <div className="flex flex-col items-center gap-3">
          <Spinner className="h-7 w-7 text-accent" />
          <p className="text-[13px]">Загрузка Otkatka…</p>
        </div>
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-ink-950 text-mist-100">
      {/* Сдержанное фоновое свечение */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_500px_at_88%_-12%,rgba(255,255,255,0.04),transparent_62%)]" />

      <Sidebar
        tab={tab}
        onTabChange={setTab}
        config={config}
        clipCount={clips.length}
        onSaveReplay={() => void handleSaveReplay()}
        savingReplay={savingReplay}
        onOpenDonate={() => setDonateOpen(true)}
      />

      <main className="relative z-10 h-full min-w-0 flex-1 overflow-hidden">
        {tab === "home" ? (
          <Gallery
            clips={clips}
            loading={clipsLoading}
            refreshing={clipsRefreshing}
            hotkey={config.hotkey}
            bufferMinutes={config.buffer_minutes}
            onWatch={setPlayerClip}
            onDelete={handleDeleteClip}
            onOpenDir={() => void handleOpenDir()}
            onRefresh={() => void refreshClips(false)}
            onSaveReplay={() => void handleSaveReplay()}
            savingReplay={savingReplay}
          />
        ) : tab === "settings" ? (
          <Settings
            config={config}
            onSaved={(cfg) => {
              setConfig(cfg);
              void refreshClips(true);
            }}
            pushToast={pushToast}
          />
        ) : (
          <About onOpenDir={() => void handleOpenDir()} pushToast={pushToast} />
        )}
      </main>

      {playerClip && (
        <VideoPlayerModal
          clip={playerClip}
          onClose={() => setPlayerClip(null)}
          onOpenDir={() => void handleOpenDir()}
        />
      )}

      {donateOpen && (
        <DonateModal onClose={() => setDonateOpen(false)} pushToast={pushToast} />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
