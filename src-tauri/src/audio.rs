//! Захват звука: системный звук (WASAPI loopback) + микрофон.
//!
//! Оба источника захватываются в shared-режиме с авто-конвертацией в общий
//! формат (48 кГц, стерео, s16le). Потоки микшируются в реальном времени и
//! отправляются в отдельный процесс FFmpeg, который пишет `.ts`-сегменты
//! с тем же шагом и кольцевой перезаписью, что и видео.

use std::collections::VecDeque;
use std::io::Write;
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use wasapi::{
    AudioCaptureClient, AudioClient, DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat,
    initialize_mta,
};

pub const SAMPLE_RATE: usize = 48_000;
pub const CHANNELS: usize = 2;
const CHUNK_FRAMES: usize = 4096;
const FRAME_BYTES: usize = CHANNELS * 2; // 2 канала * 2 байта (s16le)
const CHUNK_BYTES: usize = CHUNK_FRAMES * FRAME_BYTES;

#[derive(Debug, Clone, Serialize)]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
}

pub struct AudioRecorder {
    pub child: Child,
    pub running: Arc<AtomicBool>,
}

/// Список активных устройств записи (микрофонов).
pub fn list_microphones() -> Result<Vec<AudioDeviceInfo>, String> {
    initialize_mta()
        .ok()
        .map_err(|e| format!("COM init failed: {e}"))?;
    let enumerator = DeviceEnumerator::new().map_err(|e| e.to_string())?;
    let collection = enumerator
        .get_device_collection(Direction::Capture)
        .map_err(|e| e.to_string())?;

    let mut devices = Vec::new();
    for device in &collection {
        let Ok(device) = device else { continue };
        let id = device.get_id().map_err(|e| e.to_string())?;
        let name = device.get_friendlyname().unwrap_or_else(|_| id.clone());
        devices.push(AudioDeviceInfo { id, name });
    }
    Ok(devices)
}

/// Запустить фоновую запись звука в `buffer_dir` (шаблон `audio_%05d.ts`).
pub fn start_recording(
    ffmpeg: &Path,
    buffer_dir: &Path,
    segment_secs: u32,
    max_segments: u64,
    mic_enabled: bool,
    mic_device: &str,
) -> Result<AudioRecorder, String> {
    let seg_time = segment_secs.to_string();
    let wrap = max_segments.max(2).to_string();
    let rate = SAMPLE_RATE.to_string();
    let channels = CHANNELS.to_string();
    let pattern = buffer_dir.join("audio_%05d.ts").to_string_lossy().to_string();

    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "s16le",
        "-ar",
        &rate,
        "-ac",
        &channels,
        "-i",
        "pipe:0",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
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
        .map_err(|e| format!("failed to spawn ffmpeg (audio): {e}"))?;
    let stdin = child.stdin.take().ok_or("no audio ffmpeg stdin")?;

    let running = Arc::new(AtomicBool::new(true));

    // Системный звук (WASAPI loopback с устройства воспроизведения по умолчанию).
    let (sys_tx, sys_rx) = mpsc::channel::<Vec<u8>>();
    let sys_running = running.clone();
    std::thread::Builder::new()
        .name("otkatka-loopback".into())
        .spawn(move || {
            if let Err(e) = capture_loop(true, None, sys_tx, sys_running) {
                eprintln!("[otkatka] loopback capture error: {e}");
            }
        })
        .map_err(|e| e.to_string())?;

    // Микрофон (если включён в настройках).
    let mut mic_rx: Option<Receiver<Vec<u8>>> = None;
    if mic_enabled {
        let (mic_tx, rx) = mpsc::channel::<Vec<u8>>();
        let mic_running = running.clone();
        let device_id = if mic_device.trim().is_empty() {
            None
        } else {
            Some(mic_device.trim().to_string())
        };
        match std::thread::Builder::new()
            .name("otkatka-mic".into())
            .spawn(move || {
                if let Err(e) = capture_loop(false, device_id, mic_tx, mic_running) {
                    eprintln!("[otkatka] mic capture error: {e}");
                }
            }) {
            Ok(_) => mic_rx = Some(rx),
            Err(e) => eprintln!("[otkatka] mic thread spawn error: {e}"),
        }
    }

    // Микшер: объединяет системный звук и микрофон и пишет PCM в stdin FFmpeg.
    let mixer_running = running.clone();
    let mic_enabled_actual = mic_rx.is_some();
    std::thread::Builder::new()
        .name("otkatka-audio-mixer".into())
        .spawn(move || {
            mixer_loop(stdin, sys_rx, mic_rx, mic_enabled_actual, mixer_running);
        })
        .map_err(|e| e.to_string())?;

    Ok(AudioRecorder { child, running })
}

/// Поток захвата одного источника (loopback или микрофон).
fn capture_loop(
    loopback: bool,
    mic_device_id: Option<String>,
    tx: Sender<Vec<u8>>,
    running: Arc<AtomicBool>,
) -> Result<(), String> {
    initialize_mta()
        .ok()
        .map_err(|e| format!("COM init failed: {e}"))?;
    let enumerator = DeviceEnumerator::new().map_err(|e| e.to_string())?;

    let mut client: AudioClient = if loopback {
        // Для loopback берём рендер-устройство, а поток инициализируем
        // как Capture (см. документацию wasapi / IAudioClient::Initialize).
        enumerator
            .get_default_device(Direction::Render)
            .map_err(|e| format!("default render device: {e}"))?
            .get_iaudioclient()
            .map_err(|e| e.to_string())?
    } else if let Some(id) = mic_device_id.as_deref() {
        enumerator
            .get_device(id)
            .map_err(|e| format!("mic device '{id}': {e}"))?
            .get_iaudioclient()
            .map_err(|e| e.to_string())?
    } else {
        enumerator
            .get_default_device(Direction::Capture)
            .map_err(|e| format!("default capture device: {e}"))?
            .get_iaudioclient()
            .map_err(|e| e.to_string())?
    };

    // Общий формат для обоих источников; shared-режим сам сконвертирует.
    let format = WaveFormat::new(16, 16, SampleType::Int, SAMPLE_RATE, CHANNELS, None);
    let (default_period, _min_period) = client
        .get_device_period()
        .map_err(|e| format!("get_device_period: {e}"))?;
    let mode = StreamMode::EventsShared {
        autoconvert: true,
        buffer_duration_hns: default_period,
    };
    client
        .initialize_client(&format, Direction::Capture, mode, None)
        .map_err(|e| format!("initialize_client: {e}"))?;

    let event = client
        .set_get_eventhandle()
        .map_err(|e| format!("set_get_eventhandle: {e}"))?;
    let capture: AudioCaptureClient = client
        .get_audiocaptureclient()
        .map_err(|e| format!("get_audiocaptureclient: {e}"))?;
    client
        .start_stream()
        .map_err(|e| format!("start_stream: {e}"))?;

    let mut queue: VecDeque<u8> = VecDeque::with_capacity(CHUNK_BYTES * 4);
    while running.load(Ordering::Relaxed) {
        // Читаем доступные пакеты (если данных нет — вернётся ошибка/пусто).
        let _ = capture.read_from_device_to_deque(&mut queue);
        while queue.len() >= CHUNK_BYTES {
            let chunk: Vec<u8> = queue.drain(..CHUNK_BYTES).collect();
            if tx.send(chunk).is_err() {
                let _ = client.stop_stream();
                return Ok(());
            }
        }
        // Ждём следующую порцию; таймаут — штатная ситуация (тишина/пауза).
        // Тишину до конца такта добивает микшер по реальному таймеру.
        let _ = event.wait_for_event(20);
    }

    let _ = client.stop_stream();
    Ok(())
}

/// Микшер: системный звук + микрофон -> stdin FFmpeg (s16le).
///
/// Работает строго по реальному таймеру: сколько байт PCM должно быть
/// записано с момента старта, столько и пишется. При тишине / отсутствии
/// пакетов от WASAPI недостающее добивается нулями, поэтому длительность
/// аудио всегда совпадает с длительностью видео (нет рассинхрона).
fn mixer_loop(
    mut stdin: ChildStdin,
    sys_rx: Receiver<Vec<u8>>,
    mic_rx: Option<Receiver<Vec<u8>>>,
    mic_enabled: bool,
    running: Arc<AtomicBool>,
) {
    const BYTES_PER_SEC: f64 = (SAMPLE_RATE * FRAME_BYTES) as f64;
    // Не копим отставание очередей больше 2 секунд.
    const MAX_BACKLOG: usize = SAMPLE_RATE * FRAME_BYTES * 2;

    let mut sys_q: VecDeque<u8> = VecDeque::new();
    let mut mic_q: VecDeque<u8> = VecDeque::new();
    let start = Instant::now();
    let mut written: u64 = 0;

    while running.load(Ordering::Relaxed) {
        while let Ok(chunk) = sys_rx.try_recv() {
            sys_q.extend(chunk);
        }
        if let Some(rx) = &mic_rx {
            while let Ok(chunk) = rx.try_recv() {
                mic_q.extend(chunk);
            }
        }
        while sys_q.len() > MAX_BACKLOG {
            sys_q.drain(..FRAME_BYTES);
        }
        while mic_q.len() > MAX_BACKLOG {
            mic_q.drain(..FRAME_BYTES);
        }

        // Сколько целых фреймов должно уйти в FFmpeg к текущему моменту.
        let elapsed = start.elapsed().as_secs_f64();
        let target = ((elapsed * BYTES_PER_SEC) as u64) / FRAME_BYTES as u64 * FRAME_BYTES as u64;
        let mut need = target.saturating_sub(written) as usize;

        while need >= FRAME_BYTES {
            let len = need.min(CHUNK_BYTES);
            let len = len - (len % FRAME_BYTES);
            if len == 0 {
                break;
            }

            // Системный звук; тишина / отсутствие пакетов -> нули.
            let take = len.min(sys_q.len());
            let take = take - (take % FRAME_BYTES);
            let mut sys_chunk: Vec<u8> = sys_q.drain(..take).collect();
            sys_chunk.resize(len, 0);

            let out = if mic_enabled {
                let take = len.min(mic_q.len());
                let take = take - (take % FRAME_BYTES);
                let mut mic_chunk: Vec<u8> = mic_q.drain(..take).collect();
                mic_chunk.resize(len, 0);
                mix_pcm(&sys_chunk, &mic_chunk)
            } else {
                sys_chunk
            };

            if stdin.write_all(&out).is_err() {
                return;
            }
            written += len as u64;
            need -= len;
        }

        std::thread::sleep(Duration::from_millis(5));
    }

    // Мягкое завершение FFmpeg: 'q' в stdin + закрытие pipe (EOF),
    // чтобы последний .ts-чанк дописался на диск целиком.
    let _ = stdin.write_all(b"q");
    let _ = stdin.flush();
}

/// Смешать два s16le PCM-буфера одинаковой длины (с насыщением).
fn mix_pcm(a: &[u8], b: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(a.len().min(b.len()));
    for (x, y) in a.chunks_exact(2).zip(b.chunks_exact(2)) {
        let s = i16::from_le_bytes([x[0], x[1]]) as i32 + i16::from_le_bytes([y[0], y[1]]) as i32;
        let s = s.clamp(i16::MIN as i32, i16::MAX as i32) as i16;
        out.extend_from_slice(&s.to_le_bytes());
    }
    out
}
