//! Нативный захват экрана через Windows DXGI Desktop Duplication API.
//!
//! Кадры отдаются в системной памяти (BGRA) и передаются в FFmpeg через stdin
//! как `rawvideo`. FFmpeg масштабирует (если нужно), конвертирует в NV12 и
//! кодирует выбранным энкодером (NVENC / AMF / QuickSync / libx264), записывая
//! сегменты `.ts` по 5 секунд с кольцевой перезаписью (`-f segment -segment_wrap N`).
//!
//! Устойчивость к Alt-Tab / эксклюзивному полноэкранному режиму и смене
//! разрешения: при любой ошибке захвата (кроме таймаута `DXGI_ERROR_WAIT_TIMEOUT`)
//! дубликатор освобождается, делается пауза 100 мс и `IDXGIOutputDuplication`
//! пересоздаётся в цикле до успешной инициализации. Пока идёт переключение
//! режима, в FFmpeg по таймеру `1000 / fps` мс продолжает уходить последний
//! кадр, поэтому поток не останавливается и звук не рассинхронизируется.
//! Если после пересоздания размер захваченного кадра (`src_w` x `src_h`)
//! отличается от фиксированного размера входа FFmpeg (`target_w` x `target_h`),
//! кадр масштабируется (bilinear) прямо в Rust перед записью в stdin.

use std::io::Write;
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use windows_capture::dxgi_duplication_api::{
    DxgiDuplicationApi, DxgiDuplicationFormat, Error as DxgiError,
};
use windows_capture::monitor::Monitor;

use crate::config::AppConfig;

/// Длительность одного `.ts`-сегмента буфера, сек.
pub const SEGMENT_SECS: u32 = 5;

/// Пауза между попытками пересоздания дубликатора, мс.
const REINIT_PAUSE_MS: u64 = 100;

/// Запущенная запись видео: процесс FFmpeg и флаг потока захвата.
pub struct VideoRecorder {
    pub child: Child,
    pub running: Arc<AtomicBool>,
}

/// Запустить фоновую запись экрана в `buffer_dir` (шаблон `video_%05d.ts`).
///
/// Возвращает handle процесса FFmpeg: при остановке поток захвата получает
/// `running = false`, отправляет `'q'` в stdin FFmpeg и закрывает его, после
/// чего FFmpeg корректно дописывает последний `.ts`-сегмент и завершается.
pub fn start_recording(
    ffmpeg: &Path,
    buffer_dir: &Path,
    cfg: &AppConfig,
    codec: &str,
    max_segments: u64,
) -> Result<VideoRecorder, String> {
    let monitor = Monitor::primary().map_err(|e| format!("no primary monitor: {e}"))?;
    let target_w = monitor.width().map_err(|e| e.to_string())?;
    let target_h = monitor.height().map_err(|e| e.to_string())?;

    let fps = cfg.fps.clamp(1, 144);
    let fps_s = fps.to_string();
    let size_s = format!("{target_w}x{target_h}");

    // Нативный захват -> масштабирование (если выбрано) -> NV12.
    let vf = match cfg.resolution_size() {
        Some((tw, th)) => format!("scale={tw}:{th}:flags=bilinear,format=nv12"),
        None => "format=nv12".to_string(),
    };

    let bitrate = format!("{}M", cfg.bitrate_mbps);
    let gop = (fps * SEGMENT_SECS).max(1);
    let gop_s = gop.to_string();
    let keyframes = format!("expr:gte(t,n_forced*{SEGMENT_SECS})");
    let seg_time = SEGMENT_SECS.to_string();
    let wrap = max_segments.max(2).to_string();
    let pattern = buffer_dir.join("video_%05d.ts").to_string_lossy().to_string();

    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgra",
        "-s",
        &size_s,
        "-r",
        &fps_s,
        "-i",
        "pipe:0",
        "-vf",
        &vf,
        "-c:v",
        codec,
    ]);
    cmd.args(crate::codec::encoder_args(codec));
    cmd.args([
        "-b:v",
        &bitrate,
        "-g",
        &gop_s,
        "-keyint_min",
        &gop_s,
        "-force_key_frames",
        &keyframes,
        "-f",
        "segment",
        "-segment_time",
        &seg_time,
        "-segment_format",
        "mpegts",
        "-reset_timestamps",
        "1",
        "-segment_wrap",
        &wrap,
        &pattern,
    ])
    .stdin(Stdio::piped())
    .stdout(Stdio::null())
    .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("failed to spawn ffmpeg (video): {e}"))?;
    let mut stdin = child.stdin.take().ok_or("no video ffmpeg stdin")?;

    let running = Arc::new(AtomicBool::new(true));
    let running_clone = running.clone();

    std::thread::Builder::new()
        .name("otkatka-capture".into())
        .spawn(move || {
            if let Err(e) =
                capture_loop(&mut stdin, &monitor, fps, target_w, target_h, &running_clone)
            {
                eprintln!("[otkatka] capture error: {e}");
            }
            // Мягкое завершение FFmpeg: 'q' в stdin + закрытие pipe (EOF),
            // чтобы последний .ts-чанк дописался на диск целиком.
            let _ = stdin.write_all(b"q");
            let _ = stdin.flush();
        })
        .map_err(|e| e.to_string())?;

    Ok(VideoRecorder { child, running })
}

/// Ресайз BGRA-буфера (bilinear) из `src_w x src_h` в `dst_w x dst_h`.
fn resize_bgra(src: &[u8], src_w: usize, src_h: usize, dst: &mut [u8], dst_w: usize, dst_h: usize) {
    if src_w == 0 || src_h == 0 || dst_w == 0 || dst_h == 0 {
        return;
    }
    let src_len = src_w * src_h * 4;
    let dst_len = dst_w * dst_h * 4;
    if src.len() < src_len || dst.len() < dst_len {
        return;
    }

    let max_x = ((src_w - 1) as u64) << 16;
    let max_y = ((src_h - 1) as u64) << 16;

    for y in 0..dst_h {
        // Центрированная выборка: координата в источнике в формате 16.16.
        let fy = (((y as u64 * 2 + 1) * src_h as u64) << 15) / dst_h as u64;
        let fy = fy.saturating_sub(1 << 15).min(max_y);
        let y0 = (fy >> 16) as usize;
        let y1 = (y0 + 1).min(src_h - 1);
        let wy = ((fy >> 8) & 0xff) as u32;

        let row0 = &src[y0 * src_w * 4..(y0 + 1) * src_w * 4];
        let row1 = &src[y1 * src_w * 4..(y1 + 1) * src_w * 4];
        let out_row = &mut dst[y * dst_w * 4..(y + 1) * dst_w * 4];

        for x in 0..dst_w {
            let fx = (((x as u64 * 2 + 1) * src_w as u64) << 15) / dst_w as u64;
            let fx = fx.saturating_sub(1 << 15).min(max_x);
            let x0 = (fx >> 16) as usize;
            let x1 = (x0 + 1).min(src_w - 1);
            let wx = ((fx >> 8) & 0xff) as u32;

            let p00 = x0 * 4;
            let p10 = x1 * 4;
            let o = x * 4;
            for c in 0..4 {
                let a = row0[p00 + c] as u32;
                let b = row0[p10 + c] as u32;
                let cc = row1[p00 + c] as u32;
                let d = row1[p10 + c] as u32;
                let top = a * (256 - wx) + b * wx;
                let bot = cc * (256 - wx) + d * wx;
                out_row[o + c] = ((top * (256 - wy) + bot * wy) >> 16) as u8;
            }
        }
    }
}

/// Основной цикл захвата: строго CFR — ровно `fps` кадров в секунду в stdin.
///
/// Если DDA не выдал новый кадр за такт `1000 / fps` мс (статичная картинка,
/// таймаут или экран не обновился), по таймеру отправляется предыдущий кадр.
/// Долг по времени догоняется дублями, поэтому длительность видео всегда
/// совпадает с реальным временем (и со звуком).
fn capture_loop(
    stdin: &mut ChildStdin,
    monitor: &Monitor,
    fps: u32,
    target_w: u32,
    target_h: u32,
    running: &Arc<AtomicBool>,
) -> Result<(), String> {
    let target_w = target_w.max(1);
    let target_h = target_h.max(1);
    let frame_bytes = target_w as usize * target_h as usize * 4;

    let fps = fps.max(1);
    let interval = Duration::from_secs_f64(1.0 / fps as f64);
    let mut scratch: Vec<u8> = Vec::new();
    // Стартовый кадр — чёрный: поток начинается строго по таймеру, даже если
    // DDA не успел отдать первый кадр.
    let mut last_frame: Vec<u8> = vec![0u8; frame_bytes];
    let mut next_tick = Instant::now();

    let mut dup: Option<DxgiDuplicationApi> = None;
    let mut next_reinit = Instant::now();

    while running.load(Ordering::Relaxed) {
        let now = Instant::now();
        if next_tick > now {
            std::thread::sleep(next_tick - now);
        }
        if !running.load(Ordering::Relaxed) {
            break;
        }

        // (Пере)создание дубликатора: при старте, после потери доступа
        // (Alt-Tab / эксклюзивный полный экран) или смены разрешения.
        if dup.is_none() && Instant::now() >= next_reinit {
            match DxgiDuplicationApi::new_options(monitor.clone(), &[DxgiDuplicationFormat::Bgra8]) {
                Ok(d) => {
                    println!(
                        "[otkatka] DXGI duplication готов: {}x{}",
                        d.width(),
                        d.height()
                    );
                    dup = Some(d);
                }
                Err(e) => {
                    eprintln!("[otkatka] DXGI duplication не создан: {e}");
                    next_reinit = Instant::now() + Duration::from_millis(REINIT_PAUSE_MS);
                }
            }
        }

        let mut lost = false;
        if let Some(d) = dup.as_mut() {
            // Не блокируемся: если свежего кадра нет — уйдёт предыдущий (CFR).
            match d.acquire_next_frame(1) {
                Ok(mut frame) => {
                    let src_w = frame.width() as usize;
                    let src_h = frame.height() as usize;
                    match frame.buffer() {
                        Ok(buffer) => {
                            let data = buffer.as_nopadding_buffer(&mut scratch);
                            let expected = src_w * src_h * 4;
                            if src_w > 0 && src_h > 0 && data.len() == expected {
                                if src_w == target_w as usize && src_h == target_h as usize {
                                    last_frame.clear();
                                    last_frame.extend_from_slice(data);
                                } else {
                                    // Разрешение игры/экрана изменилось на лету —
                                    // масштабируем кадр под фиксированный вход FFmpeg.
                                    resize_bgra(
                                        data,
                                        src_w,
                                        src_h,
                                        &mut last_frame,
                                        target_w as usize,
                                        target_h as usize,
                                    );
                                }
                            }
                        }
                        Err(e) => {
                            eprintln!("[otkatka] DXGI buffer error: {e}");
                            lost = true;
                        }
                    }
                }
                Err(DxgiError::Timeout) => {
                    // Нет нового кадра — отправим предыдущий (CFR).
                }
                Err(e) => {
                    eprintln!(
                        "[otkatka] захват прерван ({e}) — пересоздание DXGI duplication"
                    );
                    lost = true;
                }
            }
        }

        if lost {
            // Освобождаем текущий дубликатор, пауза 100 мс и пересоздание
            // в цикле до успешной инициализации. Пока идёт переключение
            // режима, каждый такт продолжает уходить последний кадр.
            dup = None;
            next_reinit = Instant::now() + Duration::from_millis(REINIT_PAUSE_MS);
        }

        stdin
            .write_all(&last_frame)
            .map_err(|e| format!("write to ffmpeg stdin failed: {e}"))?;

        next_tick += interval;
        let now = Instant::now();
        // При сильном отставании не копим бесконечный долг.
        if next_tick + Duration::from_millis(500) < now {
            next_tick = now;
        }
    }

    Ok(())
}
