//! Настройки приложения (`config.json` в `app_data_dir`).

use std::path::PathBuf;
use std::str::FromStr;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::Shortcut;

pub const DEFAULT_HOTKEY: &str = "Alt+F10";
pub const RESOLUTIONS: [&str; 3] = ["native", "1920x1080", "1280x720"];
pub use crate::codec::CODECS;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    /// Папка для сохранённых клипов.
    pub save_dir: String,
    /// Размер кольцевого буфера в минутах.
    pub buffer_minutes: u32,
    pub fps: u32,
    /// "native" | "1920x1080" | "1280x720".
    pub resolution: String,
    /// "auto" | "h264_nvenc" | "hevc_nvenc" | "h264_amf" | "hevc_amf" | "h264_qsv" | "libx264".
    pub codec: String,
    pub bitrate_mbps: u32,
    pub mic_enabled: bool,
    /// ID микрофона (пустая строка — устройство по умолчанию).
    pub mic_device: String,
    pub hotkey: String,
    pub autostart: bool,
    pub notification_sound_path: Option<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            save_dir: default_save_dir().to_string_lossy().to_string(),
            buffer_minutes: 10,
            fps: 60,
            resolution: "native".into(),
            codec: "auto".into(),
            bitrate_mbps: 15,
            mic_enabled: true,
            mic_device: String::new(),
            hotkey: DEFAULT_HOTKEY.into(),
            autostart: false,
            notification_sound_path: None,
        }
    }
}

/// Папка по умолчанию: `%USERPROFILE%\Videos\Otkatka`.
pub fn default_save_dir() -> PathBuf {
    let home = std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from));
    match home {
        Some(home) => home.join("Videos").join("Otkatka"),
        None => std::env::temp_dir().join("Otkatka"),
    }
}

impl AppConfig {
    pub fn path(app: &AppHandle) -> Result<PathBuf, String> {
        Ok(app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("config.json"))
    }

    /// Загрузить конфиг с диска (или создать со значениями по умолчанию).
    pub fn load(app: &AppHandle) -> Self {
        let Ok(path) = Self::path(app) else {
            return Self::default();
        };

        match std::fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<AppConfig>(&text) {
                Ok(cfg) => cfg.sanitized(),
                Err(e) => {
                    eprintln!("[otkatka] config.json parse error: {e}");
                    Self::default()
                }
            },
            Err(_) => {
                let cfg = Self::default();
                if let Err(e) = cfg.save(app) {
                    eprintln!("[otkatka] config.json save error: {e}");
                }
                cfg
            }
        }
    }

    pub fn save(&self, app: &AppHandle) -> Result<(), String> {
        let path = Self::path(app)?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        std::fs::write(&path, text).map_err(|e| e.to_string())
    }

    /// Подтянуть значения в допустимые пределы.
    pub fn sanitized(mut self) -> Self {
        if self.save_dir.trim().is_empty() {
            self.save_dir = default_save_dir().to_string_lossy().to_string();
        }
        self.buffer_minutes = self.buffer_minutes.clamp(1, 120);
        self.fps = self.fps.clamp(1, 144);
        if !RESOLUTIONS.contains(&self.resolution.as_str()) {
            self.resolution = "native".into();
        }
        if !CODECS.contains(&self.codec.as_str()) {
            self.codec = "auto".into();
        }
        self.bitrate_mbps = self.bitrate_mbps.clamp(1, 100);
        if self.hotkey.trim().is_empty() {
            self.hotkey = DEFAULT_HOTKEY.into();
        }
        if self
            .notification_sound_path
            .as_deref()
            .map(|p| p.trim().is_empty())
            .unwrap_or(false)
        {
            self.notification_sound_path = None;
        }
        self
    }

    pub fn save_dir_path(&self) -> PathBuf {
        PathBuf::from(&self.save_dir)
    }

    /// Размер кадра для масштабирования (`None` — нативное разрешение монитора).
    pub fn resolution_size(&self) -> Option<(u32, u32)> {
        if self.resolution == "native" {
            return None;
        }
        let (w, h) = self.resolution.split_once('x')?;
        Some((w.trim().parse().ok()?, h.trim().parse().ok()?))
    }
}

/// Проверить, что строка хоткея парсится плагином.
pub fn validate_hotkey(hotkey: &str) -> Result<(), String> {
    Shortcut::from_str(hotkey.trim())
        .map(|_| ())
        .map_err(|e| format!("Некорректная комбинация хоткея '{hotkey}': {e}"))
}
