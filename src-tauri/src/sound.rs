//! Звук уведомления о сохранении отката (rodio).

use std::io::BufReader;
use std::time::Duration;

use rodio::source::{SineWave, Source};
use rodio::{Decoder, OutputStream, Sink};

/// Проиграть звук уведомления в отдельном потоке.
///
/// Если задан `notification_sound_path` и файл декодируется — играем его,
/// иначе короткий встроенный сигнал.
pub fn play_notification(path: Option<String>) {
    std::thread::Builder::new()
        .name("otkatka-sound".into())
        .spawn(move || {
            let Ok((_stream, handle)) = OutputStream::try_default() else {
                return;
            };
            let Ok(sink) = Sink::try_new(&handle) else {
                return;
            };

            if let Some(p) = path.filter(|p| !p.trim().is_empty()) {
                if let Ok(file) = std::fs::File::open(&p) {
                    if let Ok(source) = Decoder::new(BufReader::new(file)) {
                        sink.append(source);
                        sink.sleep_until_end();
                        return;
                    }
                    eprintln!("[otkatka] не удалось декодировать звук: {p}");
                } else {
                    eprintln!("[otkatka] файл звука не найден: {p}");
                }
            }

            let source = SineWave::new(880.0)
                .take_duration(Duration::from_millis(220))
                .amplify(0.15);
            sink.append(source);
            sink.sleep_until_end();
        })
        .ok();
}
