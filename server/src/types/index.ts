export type QuestModel = 'quest3' | 'quest3s' | 'quest2' | 'quest_pro' | 'custom' | 'full';

export interface CropSettings {
  width: number;
  height: number;
  x: number;
  y: number;
  angle?: number;
}

export interface DeviceInfo {
  id: string; // e.g. "192.168.1.101:5555" or USB serial "1WMHH..."
  ip?: string;
  port?: number;
  model: string;
  questType: QuestModel;
  manufacturer?: string;
  androidVersion?: string;
  batteryLevel?: number;
  isWireless: boolean;
  status: 'connected' | 'offline' | 'streaming' | 'error';
  cropSettings: CropSettings;
  fps: number;
  bitrate: number;
  codec: 'h265' | 'h264';
  streamUrl?: string;
  error?: string;
}

export interface StreamSessionInfo {
  id: string; // Device ID / IP
  model: string;
  questType: QuestModel;
  codec: 'h265' | 'h264';
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  startedAt: number;
  totalFrames: number;
  droppedFrames: number;
  currentBitrateBps: number;
  currentFps: number;
  isMock?: boolean;
  audioEnabled?: boolean;
  audioSource?: 'output' | 'mic';
  audioCodec?: string;
}

export interface ClientCodecCapabilities {
  h264: boolean;
  h265: boolean;
}

// WebSocket Control Messages: Server -> Client
export type ServerControlMessage =
  | { type: 'stream_list'; streams: StreamSessionInfo[] }
  | { type: 'stream_available'; stream: StreamSessionInfo }
  | { type: 'stream_ended'; streamId: string }
  | { type: 'device_list'; devices: DeviceInfo[] }
  | { type: 'device_connected'; device: DeviceInfo }
  | { type: 'device_disconnected'; deviceId: string }
  | { type: 'scan_status'; scanning: boolean; progress?: number; foundIps?: string[] }
  | { type: 'codec_status'; activeCodec: 'h265' | 'h264'; reason?: string }
  | { type: 'audio_status'; audioEnabled: boolean; audioSource?: 'output' | 'mic' }
  | { type: 'stats'; streams: Record<string, { fps: number; bitrateKbps: number; dropped: number }> }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string }
  | { type: 'mock_frame'; streamId: string; data: any };

// WebSocket Control Messages: Client -> Server
export type ClientControlMessage =
  | { type: 'codec_capabilities'; capabilities: ClientCodecCapabilities }
  | { type: 'scan_network'; subnet?: string }
  | { type: 'connect_device'; target: string } // IP or IP:PORT
  | { type: 'disconnect_device'; deviceId: string }
  | { type: 'restart_stream'; streamId: string; codec?: 'h265' | 'h264'; crop?: CropSettings }
  | { type: 'set_crop'; streamId: string; preset: QuestModel; customCrop?: CropSettings }
  | { type: 'set_stream_quality'; streamId: string; fps?: number; bitrate?: number }
  | { type: 'toggle_audio'; enabled: boolean; source?: 'output' | 'mic' }
  | { type: 'toggle_mock'; count?: number }
  | { type: 'ping' };
