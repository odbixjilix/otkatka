//! Выбор и автоопределение видеокодека / аппаратного энкодера FFmpeg.
//!
//! Поддерживаются видеокарты NVIDIA (NVENC), AMD (AMF), Intel (QuickSync)
//! и запасной процессорный вариант `libx264`.

use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Допустимые значения настройки `codec` в `config.json`.
pub const CODECS: [&str; 7] = [
    "auto",
    "h264_nvenc",
    "hevc_nvenc",
    "h264_amf",
    "hevc_amf",
    "h264_qsv",
    "libx264",
];

/// Порядок проверки при `auto`: NVIDIA -> AMD -> Intel -> CPU.
pub const AUTO_CHAIN: [&str; 4] = ["h264_nvenc", "h264_amf", "h264_qsv", "libx264"];

/// Запасной энкодер, если ни один из вариантов не отработал.
pub const FALLBACK_CODEC: &str = "libx264";

/// Человекочитаемое название кодека / видеокарты для интерфейса.
pub fn label(codec: &str) -> &'static str {
    match codec {
        "auto" => "Автоопределение (Рекомендуется)",
        "h264_nvenc" => "NVIDIA NVENC (H.264)",
        "hevc_nvenc" => "NVIDIA NVENC (H.265 / HEVC)",
        "h264_amf" => "AMD AMF (H.264)",
        "hevc_amf" => "AMD AMF (H.265 / HEVC)",
        "h264_qsv" => "Intel QuickSync (H.264)",
        "libx264" => "Процессор (CPU x264)",
        _ => "Неизвестный кодек",
    }
}

/// Дополнительные аргументы FFmpeg для конкретного энкодера.
pub fn encoder_args(codec: &str) -> &'static [&'static str] {
    match codec {
        "h264_nvenc" | "hevc_nvenc" => &["-preset", "p4", "-tune", "ull"],
        "h264_amf" | "hevc_amf" => &["-quality", "speed"],
        "h264_qsv" => &["-preset", "veryfast"],
        "libx264" => &["-preset", "veryfast"],
        _ => &[],
    }
}

pub fn is_hevc(codec: &str) -> bool {
    codec.starts_with("hevc_")
}

fn no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

/// Запустить процесс и дождаться результата с таймаутом.
fn wait_success(mut cmd: Command, timeout: Duration) -> bool {
    let Ok(mut child) = cmd.spawn() else {
        return false;
    };
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return false;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

/// Тестовый запуск FFmpeg: пробует закодировать несколько кадров энкодером.
pub fn encoder_available(ffmpeg: &Path, codec: &str) -> bool {
    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=640x360:r=30",
        "-frames:v",
        "5",
        "-pix_fmt",
        "nv12",
        "-c:v",
        codec,
    ]);
    cmd.args(encoder_args(codec));
    cmd.args(["-f", "null", "-"]);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    no_window(&mut cmd);
    wait_success(cmd, Duration::from_secs(6))
}

/// Автоопределение: первый рабочий энкодер из цепочки
/// `h264_nvenc -> h264_amf -> h264_qsv -> libx264`.
pub fn resolve_auto(ffmpeg: &Path) -> String {
    for candidate in AUTO_CHAIN {
        if encoder_available(ffmpeg, candidate) {
            return candidate.to_string();
        }
    }
    FALLBACK_CODEC.to_string()
}
