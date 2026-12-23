export interface AppConfig {
  save_dir: string;
  buffer_minutes: number;
  fps: number;
  resolution: string;
  codec: string;
  bitrate_mbps: number;
  mic_enabled: boolean;
  mic_device: string;
  hotkey: string;
  autostart: boolean;
  notification_sound_path: string | null;
}

export interface ClipInfo {
  name: string;
  path: string;
  size_bytes: number;
  modified_ms: number;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
}

export interface SystemInfo {
  app_version: string;
  os: string;
  arch: string;
  active_codec: string;
  active_codec_label: string;
  selected_codec: string;
  save_dir: string;
  ffmpeg_path: string;
  ffmpeg_found: boolean;
}

export type Tab = "home" | "settings" | "about";
