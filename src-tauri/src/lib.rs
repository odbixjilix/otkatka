//! Otkatka — фоновая запись последних минут экрана (ShadowPlay-аналог).
//!
//! Шаг 2: настройки (`config.json`), фоновая запись видео (DXGI Desktop
//! Duplication + NVENC) и звука (WASAPI loopback + микрофон) в кольцевой
//! буфер `%TEMP%\otkatka_buffer\` (сегменты `.ts` по 5 секунд), сохранение
//! отката по глобальному хоткею / команде, звук уведомления и Tauri-команды.

mod audio;
mod capture;
mod codec;
mod config;
mod sound;

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use config::AppConfig;

const BUFFER_DIR_NAME: &str = "otkatka_buffer";
const SEGMENT_SECS: u32 = capture::SEGMENT_SECS;

/// Фоновый рекордер: процессы FFmpeg (видео + звук) и флаги потоков захвата.
#[derive(Default)]
pub struct Recorder {
    video: Option<capture::VideoRecorder>,
    audio: Option<audio::AudioRecorder>,
}

impl Recorder {
    /// Быстрая остановка (kill) — при выходе из приложения.
    fn stop(&mut self) {
        if let Some(mut a) = self.audio.take() {
            a.running.store(false, Ordering::Relaxed);
            let _ = a.child.kill();
            let _ = a.child.wait();
        }
        if let Some(mut v) = self.video.take() {
            v.running.store(false, Ordering::Relaxed);
            let _ = v.child.kill();
            let _ = v.child.wait();
        }
    }

    /// Мягкая остановка: потоки захвата получают `running = false`, шлют `'q'`
    /// в stdin FFmpeg и закрывают pipe; ждём выхода процессов, чтобы последний
    /// `.ts`-чанк полностью дописался на диск.
    fn stop_graceful(&mut self) {
        if let Some(mut a) = self.audio.take() {
            a.running.store(false, Ordering::Relaxed);
            wait_for_exit(&mut a.child, Duration::from_secs(5));
        }
        if let Some(mut v) = self.video.take() {
            v.running.store(false, Ordering::Relaxed);
            wait_for_exit(&mut v.child, Duration::from_secs(5));
        }
    }
}

/// Дождаться выхода процесса; если не уложился в таймаут — убить.
fn wait_for_exit(child: &mut Child, timeout: Duration) {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return;
            }
        }
    }
}

pub struct AppState {
    pub config: Mutex<AppConfig>,
    pub recorder: Mutex<Recorder>,
    /// Фактически используемый энкодер (после автоопределения).
    pub active_codec: Mutex<String>,
    /// Результат автоопределения (кэш, чтобы не тестировать FFmpeg каждый раз).
    pub auto_codec: Mutex<Option<String>>,
}

fn get_cfg(app: &AppHandle) -> AppConfig {
    app.state::<AppState>().config.lock().unwrap().clone()
}

fn get_active_codec(app: &AppHandle) -> String {
    app.state::<AppState>()
        .active_codec
        .lock()
        .unwrap()
        .clone()
}

fn detect_auto_codec(app: &AppHandle) -> String {
    {
        let state = app.state::<AppState>();
        if let Some(cached) = state.auto_codec.lock().unwrap().clone() {
            return cached;
        }
    }
    let ffmpeg = ffmpeg_path(app);
    let detected = codec::resolve_auto(&ffmpeg);
    println!("[otkatka] автоопределение энкодера: {detected}");
    let state = app.state::<AppState>();
    *state.auto_codec.lock().unwrap() = Some(detected.clone());
    detected
}

/// Подобрать реальный энкодер: `auto` определяет доступный чип,
/// а явно выбранный недоступный энкодер заменяется на автоопределение.
fn resolve_encoder(app: &AppHandle, requested: &str) -> String {
    if requested.is_empty() || requested == "auto" {
        return detect_auto_codec(app);
    }
    let ffmpeg = ffmpeg_path(app);
    if codec::encoder_available(&ffmpeg, requested) {
        requested.to_string()
    } else {
        eprintln!(
            "[otkatka] энкодер '{requested}' недоступен на этом ПК — используется автоопределение"
        );
        detect_auto_codec(app)
    }
}

/// Временная папка кольцевого буфера: `%TEMP%\otkatka_buffer\`.
fn buffer_dir() -> PathBuf {
    std::env::temp_dir().join(BUFFER_DIR_NAME)
}

/// Удалить старые сегменты/списки из буфера.
fn clean_buffer() {
    let dir = buffer_dir();
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    for entry in entries.flatten() {
        if entry.path().is_file() {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Количество сегментов кольцевого буфера: `buffer_minutes * 60 / 5`.
fn max_segments(cfg: &AppConfig) -> u64 {
    ((cfg.buffer_minutes as u64 * 60) / SEGMENT_SECS as u64).max(2)
}

/// Путь к встроенному ffmpeg.exe (bundle.resources -> `ffmpeg.exe` рядом с exe).
fn ffmpeg_path(app: &tauri::AppHandle) -> PathBuf {
    let mut candidates: Vec<PathBuf> = Vec::new();

    // 1. Директория исполняемого файла — именно здесь лежит упакованный ресурс.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("ffmpeg.exe"));
            candidates.push(dir.join("resources").join("ffmpeg.exe"));
            candidates.push(dir.join("binaries").join("ffmpeg.exe"));
            candidates.push(
                dir.join("binaries")
                    .join("ffmpeg-x86_64-pc-windows-msvc.exe"),
            );
        }
    }

    // 2. Tauri resource dir (на Windows совпадает с папкой приложения).
    for name in [
        "ffmpeg.exe",
        "binaries/ffmpeg.exe",
        "binaries/ffmpeg-x86_64-pc-windows-msvc.exe",
    ] {
        if let Ok(p) = app.path().resolve(name, tauri::path::BaseDirectory::Resource) {
            candidates.push(p);
        }
    }

    // 3. dev-режим: локальная папка src-tauri/binaries/.
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe"));
        candidates.push(cwd.join("src-tauri/binaries/ffmpeg.exe"));
        candidates.push(cwd.join("binaries/ffmpeg-x86_64-pc-windows-msvc.exe"));
        candidates.push(cwd.join("binaries/ffmpeg.exe"));
    }

    // 4. запасной вариант — ffmpeg.exe из PATH (для отладки).
    candidates.push(PathBuf::from("ffmpeg.exe"));

    for c in &candidates {
        if c.is_file() {
            return c.clone();
        }
    }

    // Понятный путь рядом с приложением, даже если файл отсутствует.
    std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|d| d.join("ffmpeg.exe")))
        .unwrap_or_else(|| PathBuf::from("ffmpeg.exe"))
}

/// Запустить (перезапустить) фоновую запись с текущими настройками.
fn start_recorder(app: &AppHandle, cfg: &AppConfig) -> Result<(), String> {
    {
        let state = app.state::<AppState>();
        let mut rec = state.recorder.lock().unwrap();
        rec.stop_graceful();
    }

    let ffmpeg = ffmpeg_path(app);
    let active_codec = resolve_encoder(app, &cfg.codec);
    {
        let state = app.state::<AppState>();
        *state.active_codec.lock().unwrap() = active_codec.clone();
    }

    let dir = buffer_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("буфер: {e}"))?;
    clean_buffer();

    let segments = max_segments(cfg);

    let video = capture::start_recording(&ffmpeg, &dir, cfg, &active_codec, segments)?;

    let audio = match audio::start_recording(
        &ffmpeg,
        &dir,
        SEGMENT_SECS,
        segments,
        cfg.mic_enabled,
        &cfg.mic_device,
    ) {
        Ok(a) => Some(a),
        Err(e) => {
            eprintln!("[otkatka] звук не запущен (только видео): {e}");
            None
        }
    };

    let state = app.state::<AppState>();
    let mut rec = state.recorder.lock().unwrap();
    rec.video = Some(video);
    rec.audio = audio;
    Ok(())
}

fn stop_recorder(app: &AppHandle) {
    let state = app.state::<AppState>();
    state.recorder.lock().unwrap().stop();
}

/// Сохранить откат в фоне и уведомить окно событиями `replay-saved` / `replay-error`.
fn save_replay_background(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || match save_replay_sync(&app) {
        Ok(path) => {
            println!("[otkatka] откат сохранён: {path}");
            let _ = app.emit("replay-saved", path);
        }
        Err(e) => {
            eprintln!("[otkatka] ошибка сохранения отката: {e}");
            let _ = app.emit("replay-error", e);
        }
    });
}

/// Зарегистрировать глобальный хоткей (с перерегистрацией при изменении).
fn register_hotkey(app: &AppHandle, hotkey: &str) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    match gs.on_shortcut(hotkey, |app, _shortcut, event| {
        if event.state() == ShortcutState::Pressed {
            save_replay_background(app);
        }
    }) {
        Ok(()) => println!("[otkatka] хоткей '{hotkey}' зарегистрирован"),
        Err(e) => eprintln!("[otkatka] не удалось зарегистрировать хоткей '{hotkey}': {e}"),
    }
}

fn timestamp() -> String {
    chrono::Local::now().format("%Y-%m-%d_%H-%M-%S").to_string()
}

/// Сегменты с указанным префиксом, отсортированные по времени изменения.
fn list_segments(dir: &Path, prefix: &str) -> Vec<PathBuf> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<(SystemTime, PathBuf)> = rd
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let name = path.file_name()?.to_string_lossy().to_string();
            if !name.starts_with(prefix) {
                return None;
            }
            if path.extension().map(|e| e != "ts").unwrap_or(true) {
                return None;
            }
            let meta = entry.metadata().ok()?;
            if meta.len() == 0 {
                return None;
            }
            let mtime = meta.modified().ok()?;
            Some((mtime, path))
        })
        .collect();
    files.sort_by(|a, b| a.0.cmp(&b.0));
    files.into_iter().map(|(_, p)| p).collect()
}

/// Записать список файлов для concat-демуксера FFmpeg.
fn write_concat_list(dir: &Path, name: &str, segments: &[PathBuf]) -> Result<PathBuf, String> {
    let list_path = dir.join(name);
    let mut text = String::new();
    for seg in segments {
        let path = seg
            .to_string_lossy()
            .replace('\\', "/")
            .replace('\'', "'\\''");
        text.push_str(&format!("file '{path}'\n"));
    }
    std::fs::write(&list_path, text).map_err(|e| e.to_string())?;
    Ok(list_path)
}

/// Защита от одновременных сохранений (хоткей + команда).
static SAVE_LOCK: Mutex<()> = Mutex::new(());

/// Склеить готовые `.ts`-сегменты в MP4 без перекодирования (`-c copy`)
/// и проиграть звук уведомления.
///
/// Порядок: мягко останавливаем FFmpeg (последний чанк дописывается), склеиваем
/// все сегменты, удаляем старые чанки и заново запускаем запись.
fn save_replay_sync(app: &AppHandle) -> Result<String, String> {
    let _guard = SAVE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let cfg = get_cfg(app);
    let save_dir = cfg.save_dir_path();
    std::fs::create_dir_all(&save_dir).map_err(|e| e.to_string())?;

    let buffer = buffer_dir();

    // 1. Корректно завершаем текущий FFmpeg: 'q' в stdin + ожидание выхода,
    //    чтобы последний .ts-чанк полностью дописался на диск.
    {
        let state = app.state::<AppState>();
        let mut rec = state.recorder.lock().unwrap_or_else(|e| e.into_inner());
        rec.stop_graceful();
    }

    // 2. Запись остановлена — все сегменты завершены, берём их все.
    let video_ready = list_segments(&buffer, "video_");
    let audio_ready = list_segments(&buffer, "audio_");

    if video_ready.is_empty() {
        let _ = start_recorder(app, &cfg);
        return Err("Ещё нет готового видеосегмента (подождите пару секунд)".into());
    }

    let ts = timestamp();
    let out_path = save_dir.join(format!("Otkatka_{ts}.mp4"));

    let video_list = write_concat_list(&buffer, &format!("concat_video_{ts}.txt"), &video_ready)?;
    let audio_list = if audio_ready.is_empty() {
        None
    } else {
        Some(write_concat_list(
            &buffer,
            &format!("concat_audio_{ts}.txt"),
            &audio_ready,
        )?)
    };

    // 3. Склейка без перекодирования:
    //    ffmpeg -fflags +genpts -f concat -safe 0 -i list.txt -c copy
    //           -avoid_negative_ts make_zero output.mp4
    let ffmpeg = ffmpeg_path(app);
    let mut cmd = Command::new(&ffmpeg);
    cmd.arg("-y")
        .args(["-hide_banner", "-loglevel", "error"])
        .args(["-fflags", "+genpts", "-f", "concat", "-safe", "0", "-i"])
        .arg(&video_list);

    if let Some(al) = &audio_list {
        cmd.args(["-fflags", "+genpts", "-f", "concat", "-safe", "0", "-i"])
            .arg(al);
    }

    cmd.args(["-c", "copy"]);
    if audio_list.is_some() {
        cmd.args(["-bsf:a", "aac_adtstoasc"]);
    }
    let active_codec = get_active_codec(app);
    if codec::is_hevc(&active_codec) || codec::is_hevc(&cfg.codec) {
        cmd.args(["-tag:v", "hvc1"]);
    }
    cmd.args(["-avoid_negative_ts", "make_zero"]);
    cmd.args(["-movflags", "+faststart"]).arg(&out_path);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd.output().map_err(|e| format!("ffmpeg не запущен: {e}"))?;

    // Временные списки больше не нужны.
    let _ = std::fs::remove_file(&video_list);
    if let Some(al) = &audio_list {
        let _ = std::fs::remove_file(al);
    }

    let result = if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        Err(format!("ffmpeg завершился с ошибкой: {}", err.trim()))
    } else {
        sound::play_notification(cfg.notification_sound_path.clone());
        Ok(out_path.to_string_lossy().to_string())
    };

    // 4. Удаляем старые чанки и заново запускаем запись.
    if let Err(e) = start_recorder(app, &cfg) {
        eprintln!("[otkatka] не удалось перезапустить запись после сохранения: {e}");
    }

    result
}

// ---------------------------------------------------------------------------
// Автозапуск (реестр Windows)
// ---------------------------------------------------------------------------

const AUTOSTART_REG_NAME: &str = "Otkatka";
const AUTOSTART_RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

/// Включить/выключить автозапуск приложения вместе с Windows.
fn set_autostart(enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let mut cmd = Command::new("reg.exe");
        if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("Не удалось определить путь к приложению: {e}"))?;
            let value = format!("\"{}\"", exe.to_string_lossy());
            cmd.args([
                "add",
                AUTOSTART_RUN_KEY,
                "/v",
                AUTOSTART_REG_NAME,
                "/t",
                "REG_SZ",
                "/d",
                &value,
                "/f",
            ]);
        } else {
            cmd.args(["delete", AUTOSTART_RUN_KEY, "/v", AUTOSTART_REG_NAME, "/f"]);
        }
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd
            .output()
            .map_err(|e| format!("Не удалось обратиться к реестру Windows: {e}"))?;
        if enabled && !out.status.success() {
            return Err(format!(
                "Не удалось включить автозапуск: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        // При выключении отсутствие ключа в реестре — не ошибка.
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Tauri-команды
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_config(app: AppHandle) -> AppConfig {
    get_cfg(&app)
}

#[derive(Debug, Clone, Serialize)]
pub struct SystemInfo {
    pub app_version: String,
    pub os: String,
    pub arch: String,
    /// Фактически активный энкодер (например, `h264_nvenc`).
    pub active_codec: String,
    pub active_codec_label: String,
    /// Выбранный пользователем вариант (`auto` или конкретный энкодер).
    pub selected_codec: String,
    pub save_dir: String,
    pub ffmpeg_path: String,
    pub ffmpeg_found: bool,
}

/// Сводка о текущей системе для страницы «О программе».
#[tauri::command]
fn get_system_info(app: AppHandle) -> SystemInfo {
    let cfg = get_cfg(&app);
    let active = get_active_codec(&app);
    let ffmpeg = ffmpeg_path(&app);
    SystemInfo {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        active_codec_label: codec::label(&active).to_string(),
        active_codec: active,
        selected_codec: cfg.codec.clone(),
        save_dir: cfg.save_dir.clone(),
        ffmpeg_path: ffmpeg.to_string_lossy().to_string(),
        ffmpeg_found: ffmpeg.is_file(),
    }
}

#[tauri::command]
async fn save_config(app: AppHandle, config: AppConfig) -> Result<AppConfig, String> {
    let cfg = config.sanitized();
    config::validate_hotkey(&cfg.hotkey)?;
    std::fs::create_dir_all(cfg.save_dir_path())
        .map_err(|e| format!("Не удалось создать папку сохранения: {e}"))?;
    set_autostart(cfg.autostart)?;
    cfg.save(&app)?;

    {
        let state = app.state::<AppState>();
        *state.config.lock().unwrap() = cfg.clone();
    }

    // Применяем новые параметры записи и хоткея.
    if let Err(e) = start_recorder(&app, &cfg) {
        eprintln!("[otkatka] не удалось перезапустить запись: {e}");
    }
    register_hotkey(&app, &cfg.hotkey);

    Ok(cfg)
}

/// Проиграть звук уведомления (тестовое прослушивание из настроек).
#[tauri::command]
fn test_notification_sound(path: Option<String>) -> Result<(), String> {
    let path = path.and_then(|p| {
        let trimmed = p.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    });
    if let Some(p) = &path {
        if !Path::new(p).is_file() {
            return Err(format!("Файл звука не найден: {p}"));
        }
    }
    sound::play_notification(path);
    Ok(())
}

#[tauri::command]
async fn list_microphones() -> Result<Vec<audio::AudioDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(audio::list_microphones)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn start_recording(app: AppHandle) -> Result<String, String> {
    let cfg = get_cfg(&app);
    start_recorder(&app, &cfg)?;
    Ok("Фоновая запись запущена".to_string())
}

#[tauri::command]
fn stop_recording(app: AppHandle) -> Result<(), String> {
    stop_recorder(&app);
    Ok(())
}

#[tauri::command]
async fn save_replay(app: AppHandle) -> Result<String, String> {
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || save_replay_sync(&app2))
        .await
        .map_err(|e| e.to_string())?
}

/// Совместимость с Шагом 1.
#[tauri::command]
async fn save_replay_now(app: AppHandle) -> Result<String, String> {
    save_replay(app).await
}

#[derive(Debug, Clone, Serialize)]
pub struct ClipInfo {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

#[tauri::command]
fn list_clips(app: AppHandle) -> Result<Vec<ClipInfo>, String> {
    let dir = get_cfg(&app).save_dir_path();
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let mut clips = Vec::new();
    let rd = std::fs::read_dir(&dir).map_err(|e| e.to_string())?;
    for entry in rd.flatten() {
        let path = entry.path();
        let is_mp4 = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("mp4"))
            .unwrap_or(false);
        if !is_mp4 {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        clips.push(ClipInfo {
            name: path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default(),
            path: path.to_string_lossy().to_string(),
            size_bytes: meta.len(),
            modified_ms,
        });
    }
    clips.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    Ok(clips)
}

#[tauri::command]
fn delete_clip(app: AppHandle, path: String) -> Result<(), String> {
    let dir = get_cfg(&app).save_dir_path();
    let dir_canon = std::fs::canonicalize(&dir).unwrap_or(dir);
    let target = PathBuf::from(&path);
    let target_canon =
        std::fs::canonicalize(&target).map_err(|e| format!("Клип не найден: {e}"))?;

    if !target_canon.starts_with(&dir_canon) {
        return Err("Можно удалять только клипы из папки сохранения".into());
    }
    let is_mp4 = target_canon
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("mp4"))
        .unwrap_or(false);
    if !is_mp4 {
        return Err("Можно удалять только .mp4 клипы".into());
    }

    std::fs::remove_file(&target_canon).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_save_dir(app: AppHandle) -> Result<(), String> {
    let dir = get_cfg(&app).save_dir_path();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        let _ = app;
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Не удалось открыть проводник: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_path(dir.to_string_lossy().to_string(), None::<&str>)
            .map_err(|e| e.to_string())
    }
}

// ---------------------------------------------------------------------------
// Точка входа
// ---------------------------------------------------------------------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();

            let cfg = AppConfig::load(&handle);
            let _ = std::fs::create_dir_all(cfg.save_dir_path());
            app.manage(AppState {
                config: Mutex::new(cfg.clone()),
                recorder: Mutex::new(Recorder::default()),
                active_codec: Mutex::new(String::new()),
                auto_codec: Mutex::new(None),
            });

            // Автоопределение видеокарты при старте (тестовый запуск FFmpeg).
            let detected = detect_auto_codec(&handle);
            *app.state::<AppState>().active_codec.lock().unwrap() = detected;

            // Шаг 2: запись стартует автоматически вместе с приложением.
            if let Err(e) = start_recorder(&handle, &cfg) {
                eprintln!("[otkatka] автозапись не запущена: {e}");
            }

            register_hotkey(&handle, &cfg.hotkey);

            let open_i = MenuItem::with_id(app, "open", "Открыть Otkatka", true, None::<&str>)?;
            let save_i = MenuItem::with_id(
                app,
                "save_now",
                "Сохранить откат сейчас",
                true,
                None::<&str>,
            )?;
            let quit_i = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;

            let menu = Menu::with_items(app, &[&open_i, &save_i, &quit_i])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "save_now" => {
                        save_replay_background(app);
                    }
                    "quit" => {
                        stop_recorder(app);
                        clean_buffer();
                        let _ = app.global_shortcut().unregister_all();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                })
                .build(app)?;

            // Обработка закрытия окна: вместо выхода — сворачиваем в трей.
            let handle = app.handle().clone();
            if let Some(window) = app.get_webview_window("main") {
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        if let Some(w) = handle.get_webview_window("main") {
                            let _ = w.hide();
                        }
                        api.prevent_close();
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            get_system_info,
            save_config,
            test_notification_sound,
            list_microphones,
            list_clips,
            delete_clip,
            open_save_dir,
            save_replay,
            save_replay_now,
            start_recording,
            stop_recording
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
