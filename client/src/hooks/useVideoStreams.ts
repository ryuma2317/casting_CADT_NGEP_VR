import { useState, useEffect, useRef, useCallback } from 'react';
import {
  StreamSessionInfo,
  DeviceInfo,
  StreamStats,
  ServerControlMessage,
  ClientControlMessage,
  QuestModel,
  CropSettings,
} from '../types';
import { detectWebCodecsSupport } from '../utils/webcodecs';

export interface UseVideoStreamsReturn {
  streams: StreamSessionInfo[];
  devices: DeviceInfo[];
  stats: Record<string, StreamStats>;
  isScanning: boolean;
  activeCodec: 'h265' | 'h264';
  audioEnabled: boolean;
  audioSource: 'output' | 'mic';
  isConnected: boolean;
  connectDevice: (targetIp: string) => Promise<{ success: boolean; message: string }>;
  pairDevice: (pairEndpoint: string, code: string, connectEndpoint: string) => Promise<{ success: boolean; message: string }>;
  enableWireless: (deviceId: string) => Promise<{ success: boolean; message: string }>;
  disconnectDevice: (deviceId: string) => void;
  scanNetwork: (subnet?: string) => void;
  restartStream: (streamId: string, codec?: 'h265' | 'h264', crop?: CropSettings) => void;
  setCrop: (streamId: string, preset: QuestModel, customCrop?: CropSettings) => void;
  toggleAudio: (enabled: boolean, source?: 'output' | 'mic') => void;
  toggleMock: (count?: number) => void;
  subscribeMockFrame: (streamId: string, cb: (payload: any) => void) => () => void;
}

export function useVideoStreams(): UseVideoStreamsReturn {
  const [streams, setStreams] = useState<StreamSessionInfo[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [stats, setStats] = useState<Record<string, StreamStats>>({});
  const [isScanning, setIsScanning] = useState(false);
  const [activeCodec, setActiveCodec] = useState<'h265' | 'h264'>('h265');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [audioSource, setAudioSource] = useState<'output' | 'mic'>('output');
  const [isConnected, setIsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shouldReconnectRef = useRef(false);
  const mockListenersRef = useRef<Map<string, Set<(payload: any) => void>>>(new Map());

  const sendControl = useCallback((msg: ClientControlMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const connectControlWs = useCallback(() => {
    if (!shouldReconnectRef.current) return;
    if (wsRef.current?.readyState === WebSocket.OPEN || wsRef.current?.readyState === WebSocket.CONNECTING) return;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const wsUrl = `${protocol}//${host}/ws`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = async () => {
      if (wsRef.current !== ws) return;
      setIsConnected(true);
      const caps = await detectWebCodecsSupport();
      if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
        sendControl({ type: 'codec_capabilities', capabilities: { h264: caps.h264, h265: caps.h265 } });
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as ServerControlMessage;

        switch (msg.type) {
          case 'stream_list': {
            if (Array.isArray(msg.streams)) {
              setStreams(msg.streams.filter((s) => s && s.id && s.id !== 'undefined'));
            }
            break;
          }
          case 'stream_available': {
            if (msg.stream && msg.stream.id && msg.stream.id !== 'undefined') {
              setStreams((prev) => {
                const idx = prev.findIndex((s) => s.id === msg.stream.id);
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = msg.stream;
                  return next;
                }
                return [...prev, msg.stream];
              });
            }
            break;
          }
          case 'stream_ended': {
            setStreams((prev) => prev.filter((s) => s.id !== msg.streamId));
            break;
          }
          case 'device_list': {
            if (Array.isArray(msg.devices)) {
              setDevices(msg.devices.filter((d) => d && d.id));
            }
            break;
          }
          case 'device_connected': {
            if (msg.device && msg.device.id) {
              setDevices((prev) => {
                const idx = prev.findIndex((d) => d.id === msg.device.id);
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = msg.device;
                  return next;
                }
                return [...prev, msg.device];
              });
            }
            break;
          }
          case 'device_disconnected': {
            setDevices((prev) => prev.filter((d) => d.id !== msg.deviceId));
            break;
          }
          case 'scan_status': {
            setIsScanning(msg.scanning);
            break;
          }
          case 'codec_status': {
            setActiveCodec(msg.activeCodec);
            break;
          }
          case 'audio_status': {
            setAudioEnabled(msg.audioEnabled);
            if (msg.audioSource) setAudioSource(msg.audioSource);
            break;
          }
          case 'stats': {
            setStats(msg.streams || {});
            break;
          }
          case 'mock_frame': {
            const listeners = mockListenersRef.current.get(msg.streamId);
            if (listeners) {
              for (const cb of listeners) {
                cb(msg.data);
              }
            }
            break;
          }
          case 'log': {
            console.log(`[Server ${msg.level}]:`, msg.message);
            break;
          }
        }
      } catch {}
    };

    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      setIsConnected(false);
      if (shouldReconnectRef.current) {
        reconnectTimerRef.current = setTimeout(connectControlWs, 1000);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [sendControl]);

  useEffect(() => {
    shouldReconnectRef.current = true;
    connectControlWs();
    return () => {
      shouldReconnectRef.current = false;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) ws.close();
    };
  }, [connectControlWs]);

  const connectDevice = useCallback(async (targetIp: string): Promise<{ success: boolean; message: string }> => {
    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: targetIp }),
      });
      const data = await res.json();
      return { success: !!data.success, message: data.message || (data.success ? 'Connected' : 'Connection failed') };
    } catch (err: any) {
      return { success: false, message: err.message || 'Network error — is the backend server running?' };
    }
  }, []);

  const pairDevice = useCallback(async (pairEndpoint: string, code: string, connectEndpoint: string) => {
    try {
      const res = await fetch('/api/wireless/pair', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairEndpoint, code, connectEndpoint }),
      });
      const data = await res.json();
      return { success: !!data.success, message: data.message || 'Pairing failed' };
    } catch (err: any) {
      return { success: false, message: err.message || 'Could not reach the casting server' };
    }
  }, []);

  const enableWireless = useCallback(async (deviceId: string) => {
    try {
      const res = await fetch('/api/wireless/enable', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId }),
      });
      const data = await res.json();
      return { success: !!data.success, message: data.message || 'Could not enable Wi-Fi' };
    } catch (err: any) {
      return { success: false, message: err.message || 'Could not reach the casting server' };
    }
  }, []);

  const disconnectDevice = useCallback((deviceId: string) => {
    sendControl({ type: 'disconnect_device', deviceId });
  }, [sendControl]);

  const scanNetwork = useCallback((subnet?: string) => {
    sendControl({ type: 'scan_network', subnet });
  }, [sendControl]);

  const restartStream = useCallback((streamId: string, codec?: 'h265' | 'h264', crop?: CropSettings) => {
    sendControl({ type: 'restart_stream', streamId, codec, crop });
  }, [sendControl]);

  const setCrop = useCallback((streamId: string, preset: QuestModel, customCrop?: CropSettings) => {
    sendControl({ type: 'set_crop', streamId, preset, customCrop });
  }, [sendControl]);

  const toggleAudio = useCallback((enabled: boolean, source?: 'output' | 'mic') => {
    sendControl({ type: 'toggle_audio', enabled, source });
  }, [sendControl]);

  const toggleMock = useCallback((count?: number) => {
    sendControl({ type: 'toggle_mock', count });
  }, [sendControl]);

  const subscribeMockFrame = useCallback((streamId: string, cb: (payload: any) => void) => {
    if (!mockListenersRef.current.has(streamId)) {
      mockListenersRef.current.set(streamId, new Set());
    }
    mockListenersRef.current.get(streamId)!.add(cb);
    return () => {
      mockListenersRef.current.get(streamId)?.delete(cb);
    };
  }, []);

  return {
    streams,
    devices,
    stats,
    isScanning,
    activeCodec,
    audioEnabled,
    audioSource,
    isConnected,
    connectDevice,
    pairDevice,
    enableWireless,
    disconnectDevice,
    scanNetwork,
    restartStream,
    setCrop,
    toggleAudio,
    toggleMock,
    subscribeMockFrame,
  };
}
