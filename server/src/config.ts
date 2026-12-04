import path from 'path';
import os from 'os';
import fs from 'fs';

function findAdbExecutable(): string {
  if (process.env.ADB_PATH && fs.existsSync(process.env.ADB_PATH)) {
    return process.env.ADB_PATH;
  }
  const candidates = [
    'C:\\Program Files\\Unity\\Hub\\Editor\\6000.3.8f1\\Editor\\Data\\PlaybackEngines\\AndroidPlayer\\SDK\\platform-tools\\adb.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
    path.join(process.env.USERPROFILE || '', 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
    path.join(process.env.PROGRAMFILES || '', 'Android', 'Android Studio', 'sdk', 'platform-tools', 'adb.exe'),
    'C:\\platform-tools\\adb.exe',
    'C:\\android-sdk\\platform-tools\\adb.exe',
    path.join(process.env.USERPROFILE || '', 'platform-tools', 'adb.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'SideQuest', 'platform-tools', 'adb.exe'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return 'adb';
}


export const CONFIG = {
  PORT: parseInt(process.env.PORT || '8082', 10),
  HOST: process.env.HOST || '127.0.0.1',
  VIEWER_PORT: parseInt(process.env.VIEWER_PORT || '8083', 10),
  ADB: {
    HOST: process.env.ADB_HOST || '127.0.0.1',
    PORT: parseInt(process.env.ADB_PORT || '5037', 10),
    AUTO_CONNECT_PORT: 5555,
    SCAN_SUBNET_TIMEOUT_MS: 3000,
    DEVICE_POLL_INTERVAL_MS: 1000,
    CLI_PATH: findAdbExecutable(),
  },
  SCRCPY: {
    SERVER_JAR_PATH: path.resolve(__dirname, '../../toolkit/scrcpyServer-v3.3.4-rom1v'),
    DEVICE_SERVER_PATH: '/data/local/tmp/scrcpy-server.jar',
    DEFAULT_BITRATE: parseInt(process.env.SCRCPY_BITRATE || '5000000', 10), // 5 Mbps per headset
    DEFAULT_MAX_FPS: parseInt(process.env.SCRCPY_FPS || '60', 10),
    DEFAULT_CODEC: (process.env.DEFAULT_CODEC || 'h264') as 'h265' | 'h264',
    BACKPRESSURE_BUFFER_LIMIT_BYTES: 2 * 1024 * 1024, // 2MB max websocket buffer before frame drop
  },
  AUDIO: {
    ENABLED: process.env.AUDIO_ENABLED === 'true', // prioritize video when Quest audio capture is unavailable
    CODEC: (process.env.AUDIO_CODEC || 'opus') as 'opus' | 'raw' | 'aac',
    BITRATE: parseInt(process.env.AUDIO_BITRATE || '128000', 10),
    SOURCE: (process.env.AUDIO_SOURCE || 'output') as 'output' | 'mic', // 'output' for game/system, 'mic' for voice
  },
  PROVISIONING: {
    PREVENT_SLEEP: true,
    SCREEN_OFF_TIMEOUT: 86400000, // 24 hours
    STAY_ON_PLUGGED_IN: 7, // USB | AC | Wireless
  },
  MOCK: {
    ENABLED_BY_DEFAULT: false,
    INITIAL_MOCK_COUNT: 0,
  }
};
