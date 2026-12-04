import http from 'http';
import WebSocket, { WebSocketServer } from 'ws';
import { EventEmitter } from 'events';
import { AdbManager } from '../adb/adbManager';
import { ScrcpyStreamServer } from '../scrcpy/scrcpyServer';
import { MockVRStreamGenerator } from '../mock/mockStreamGenerator';
import { StreamSession } from './streamSession';
import {
  ServerControlMessage,
  ClientControlMessage,
  StreamSessionInfo,
  DeviceInfo,
  QuestModel,
  CropSettings,
} from '../types';
import { QUEST_CROP_PRESETS } from '../scrcpy/presets';
import { CONFIG } from '../config';
import { safeJsonStringify } from '../utils/json';
import { OperatorAccess } from '../operatorAccess';

export class VRStreamingServer extends EventEmitter {
  private server: http.Server;
  private wssControl: WebSocketServer;
  private wssData: WebSocketServer;
  private adbManager: AdbManager;

  private activeStreams: Map<string, StreamSession> = new Map();
  private controlClients: Set<WebSocket> = new Set();
  private viewerClients: Set<WebSocket> = new Set();
  private activeCodec: 'h265' | 'h264' = CONFIG.SCRCPY.DEFAULT_CODEC;
  private audioEnabled: boolean = CONFIG.AUDIO.ENABLED;
  private audioSource: 'output' | 'mic' = CONFIG.AUDIO.SOURCE;
  private mockGenerators: Map<string, MockVRStreamGenerator> = new Map();
  private retryTimers = new Map<string, NodeJS.Timeout>();
  private retryCounts = new Map<string, number>();
  private stoppingStreams = new Map<string, Promise<void>>();
  private disconnectingDevices = new Map<string, ReturnType<AdbManager['disconnectDevice']>>();
  private mockUpdate: Promise<void> = Promise.resolve();

  constructor(server: http.Server, adbManager: AdbManager, viewerServer?: http.Server,
              private readonly operatorAccess = new OperatorAccess()) {
    super();
    this.server = server;
    this.adbManager = adbManager;

    this.wssControl = new WebSocketServer({ noServer: true });
    this.wssData = new WebSocketServer({ noServer: true });

    this.setupHttpUpgrade(server, false);
    if (viewerServer) this.setupHttpUpgrade(viewerServer, true);
    this.setupControlChannel();
    this.setupDataChannel();
    this.setupAdbListeners();
    this.startPeriodicStatsBroadcast();
  }

  private setupHttpUpgrade(server: http.Server, viewerOnly: boolean): void {
    server.on('upgrade', (request, socket, head) => {
      if (!viewerOnly && this.operatorAccess.check(request) !== 200) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      let pathname: string;
      try {
        pathname = new URL(request.url || '/', 'http://localhost').pathname;
      } catch {
        socket.destroy();
        return;
      }

      if (pathname === '/' || pathname === '/ws' || pathname === '/control') {
        this.wssControl.handleUpgrade(request, socket, head, (ws) => {
          this.wssControl.emit('connection', ws, request, viewerOnly);
        });
      } else if (pathname.startsWith('/stream/')) {
        this.wssData.handleUpgrade(request, socket, head, (ws) => {
          this.wssData.emit('connection', ws, request, viewerOnly);
        });
      } else {
        socket.destroy();
      }
    });
  }

  private setupControlChannel(): void {
    this.wssControl.on('connection', (ws: WebSocket, _request: http.IncomingMessage, viewerOnly: boolean) => {
      ws.on('error', () => ws.terminate());
      this.controlClients.add(ws);
      if (viewerOnly) this.viewerClients.add(ws);
      console.log(`[ControlWS] Client connected. Total control clients: ${this.controlClients.size}`);

      // Send initial state
      this.sendToClient(ws, {
        type: 'stream_list',
        streams: this.getStreamList(),
      });

      if (!viewerOnly) {
        this.sendToClient(ws, {
          type: 'device_list',
          devices: this.adbManager.getDeviceList(),
        });
      }

      this.sendToClient(ws, {
        type: 'codec_status',
        activeCodec: this.activeCodec,
      });

      this.sendToClient(ws, {
        type: 'audio_status',
        audioEnabled: this.audioEnabled,
        audioSource: this.audioSource,
      });

      ws.on('message', async (data: WebSocket.RawData) => {
        if (viewerOnly) return;
        try {
          const message = JSON.parse(data.toString()) as ClientControlMessage;
          await this.handleClientMessage(ws, message);
        } catch (e: any) {
          console.warn('[ControlWS] Error parsing client message:', e.message);
        }
      });

      ws.on('close', () => {
        this.controlClients.delete(ws);
        this.viewerClients.delete(ws);
        console.log(`[ControlWS] Client disconnected. Remaining: ${this.controlClients.size}`);
      });
    });
  }

  private setupDataChannel(): void {
    this.wssData.on('connection', (ws: WebSocket, request: http.IncomingMessage, viewerOnly: boolean) => {
      ws.on('error', () => ws.terminate());
      let streamId: string;
      try {
        const pathname = new URL(request.url || '/', 'http://localhost').pathname;
        streamId = decodeURIComponent(pathname.slice('/stream/'.length)).trim();
      } catch {
        ws.close(1008, 'Invalid stream ID');
        return;
      }

      if (!streamId || streamId === 'undefined' || streamId === 'null') {
        console.warn(`[DataWS] Invalid stream ID requested: "${streamId}"`);
        ws.close(1008, 'Invalid stream ID');
        return;
      }

      console.log(`[DataWS] Stream data connection requested for ID: "${streamId}"`);

      let session = this.findStreamSession(streamId);

      if (!session) {
        if (viewerOnly) {
          ws.close(1008, 'Stream not available');
          return;
        }
        const dev = this.findDevice(streamId);
        if (dev) {
          console.log(`[DataWS] Launching on-demand stream session for ${dev.id}...`);
          this.startDeviceStream(dev).then((newSession) => {
            if (newSession) {
              newSession.addClient(ws);
            } else {
              ws.close(1011, 'Failed to initialize device stream');
            }
          });
          return;
        } else {
          console.warn(`[DataWS] Stream not found for ID: ${streamId}`);
          ws.close(1008, 'Stream not found');
          return;
        }
      }

      session.addClient(ws);
    });
  }

  private findStreamSession(id: string): StreamSession | undefined {
    return this.activeStreams.get(id);
  }

  private findDevice(id: string): DeviceInfo | undefined {
    const dev = this.adbManager.getDevice(id);
    if (dev) return dev;
    for (const d of this.adbManager.getDeviceList()) {
      if (d.id === id || d.ip === id) {
        return d;
      }
    }
    return undefined;
  }

  private setupAdbListeners(): void {
    this.adbManager.on('device_connected', async (device: DeviceInfo) => {
      this.cancelRetry(device.id);
      this.broadcastControl({
        type: 'device_connected',
        device,
      });

      // Automatically launch scrcpy stream session for connected device
      await this.startDeviceStream(device);
    });

    this.adbManager.on('device_disconnected', (deviceId: string) => {
      this.cancelRetry(deviceId);
      this.broadcastControl({
        type: 'device_disconnected',
        deviceId,
      });

      void this.stopStream(deviceId);
    });

    this.adbManager.deviceFinder.on('scan_start', () => {
      this.broadcastControl({
        type: 'scan_status',
        scanning: true,
      });
    });

    this.adbManager.deviceFinder.on('scan_complete', ({ foundIps }) => {
      this.broadcastControl({
        type: 'scan_status',
        scanning: false,
        foundIps,
      });
    });
  }

  private cancelRetry(deviceId: string): void {
    const timer = this.retryTimers.get(deviceId);
    if (timer) clearTimeout(timer);
    this.retryTimers.delete(deviceId);
    this.retryCounts.delete(deviceId);
  }

  private scheduleRetry(deviceId: string): void {
    if (this.retryTimers.has(deviceId) || this.activeStreams.has(deviceId) || this.disconnectingDevices.has(deviceId) ||
        this.adbManager.isDisconnectRequested(deviceId) || !this.adbManager.getDevice(deviceId)) return;
    const attempts = (this.retryCounts.get(deviceId) || 0) + 1;
    this.retryCounts.set(deviceId, attempts);
    const delay = Math.min(2000 * 2 ** Math.min(attempts - 1, 3), 15000);
    console.warn(`[Server] Retrying ${deviceId} in ${delay / 1000}s (attempt ${attempts}).`);
    this.retryTimers.set(deviceId, setTimeout(() => {
      this.retryTimers.delete(deviceId);
      const device = this.adbManager.getDevice(deviceId);
      if (device) void this.startDeviceStream(device);
    }, delay));
  }

  public async startDeviceStream(device: DeviceInfo): Promise<StreamSession | null> {
    const stopping = this.stoppingStreams.get(device.id);
    if (stopping) await stopping;
    if (this.disconnectingDevices.has(device.id) || this.adbManager.isDisconnectRequested(device.id) ||
        this.adbManager.getDevice(device.id) !== device) return null;
    if (this.activeStreams.has(device.id)) {
      return this.activeStreams.get(device.id)!;
    }

    const adb = this.adbManager.getAdb(device.id);
    if (!adb) {
      console.warn(`[Server] No active ADB transport for device ${device.id}`);
      return null;
    }

    let session: StreamSession | null = null;
    try {
      console.log(`[Server] Initializing Scrcpy stream for ${device.id} (${device.model})...`);
      const scrcpyServer = new ScrcpyStreamServer({
        deviceId: device.id,
        adb,
        questType: device.questType,
        cropSettings: device.cropSettings,
        fps: device.fps,
        bitrate: device.bitrate,
        codec: this.activeCodec,
        audioEnabled: this.audioEnabled,
        audioSource: this.audioSource,
      });

      session = new StreamSession({
        id: device.id,
        model: device.model,
        questType: device.questType,
        codec: this.activeCodec,
        fps: device.fps,
        bitrate: device.bitrate,
        scrcpyServer,
        audioEnabled: this.audioEnabled,
        audioSource: this.audioSource,
      });

      this.activeStreams.set(device.id, session);

      session.on('ended', () => {
        if (this.activeStreams.get(device.id) !== session) return;
        void this.stopStream(device.id).then(() => this.scheduleRetry(device.id));
      });

      session.on('error', (err: Error) => {
        if (this.activeStreams.get(device.id) !== session) return;
        console.error(`[Server] Stream error for ${device.id}:`, err);
        this.broadcastControl({ type: 'log', level: 'error', message: `${device.id}: ${err.message}` });
        void this.stopStream(device.id).then(() => this.scheduleRetry(device.id));
      });

      session.on('metadata', (info) => {
        if (this.activeStreams.get(device.id) !== session) return;
        this.broadcastControl({
          type: 'stream_available',
          stream: info,
        });
      });

      await scrcpyServer.start();
      if (this.activeStreams.get(device.id) !== session || !scrcpyServer.running) return null;
      this.retryCounts.delete(device.id);

      this.broadcastControl({
        type: 'stream_list',
        streams: this.getStreamList(),
      });

      return session;
    } catch (err: any) {
      if (session && this.activeStreams.get(device.id) !== session) return null;
      console.error(`[Server] Failed to start stream for ${device.id}:`, err.message);
      if (session) await this.stopStream(device.id);
      this.broadcastControl({ type: 'log', level: 'error', message: `${device.id}: ${err.message}` });
      this.scheduleRetry(device.id);
      return null;
    }
  }

  public disconnectDevice(deviceId: string): ReturnType<AdbManager['disconnectDevice']> {
    const id = this.findDevice(deviceId)?.id ?? deviceId;
    const pending = this.disconnectingDevices.get(id);
    if (pending) return pending;
    this.cancelRetry(id);
    const task = Promise.all([this.adbManager.disconnectDevice(id), this.stopStream(id)])
      .then(([result]) => result)
      .finally(() => {
        this.disconnectingDevices.delete(id);
        if (this.adbManager.getDevice(id)?.isWireless) this.scheduleRetry(id);
      });
    this.disconnectingDevices.set(id, task);
    return task;
  }

  public async stopStream(deviceId: string): Promise<void> {
    const stopping = this.stoppingStreams.get(deviceId);
    if (stopping) return stopping;
    const session = this.findStreamSession(deviceId);
    if (session) {
      this.activeStreams.delete(deviceId);
      const task = (async () => {
        console.log(`[Server] Stopping stream session for ${deviceId}...`);
        await session.destroy();
        this.broadcastControl({ type: 'stream_ended', streamId: deviceId });
        this.broadcastControl({ type: 'stream_list', streams: this.getStreamList() });
      })().finally(() => this.stoppingStreams.delete(deviceId));
      this.stoppingStreams.set(deviceId, task);
      await task;
    }
  }

  private async handleClientMessage(ws: WebSocket, message: ClientControlMessage): Promise<void> {
    switch (message.type) {
      case 'codec_capabilities': {
        if (!message.capabilities.h265 && this.activeCodec === 'h265') {
          console.log('[Server] Client does not support H.265. Switching global codec to H.264...');
          this.activeCodec = 'h264';
          await Promise.allSettled(Array.from(this.activeStreams.values(), (session) => session.setCodec('h264')));
          this.broadcastControl({
            type: 'codec_status',
            activeCodec: 'h264',
            reason: 'Client fallback',
          });
        }
        break;
      }

      case 'scan_network': {
        console.log('[Server] Client requested network scan for Quest devices...');
        this.adbManager.deviceFinder.scanSubnet(message.subnet).catch((err) => {
          console.warn('[Server] Manual scan error:', err.message);
        });
        break;
      }

      case 'connect_device': {
        console.log(`[Server] Client requested connect to: ${message.target}`);
        const res = await this.adbManager.connectWirelessIp(message.target);
        this.sendToClient(ws, {
          type: 'log',
          level: res.success ? 'info' : 'error',
          message: `Connect ${message.target}: ${res.message}`,
        });
        break;
      }

      case 'disconnect_device': {
        console.log(`[Server] Client requested disconnect for device: ${message.deviceId}`);
        await this.disconnectDevice(message.deviceId);
        break;
      }

      case 'restart_stream': {
        console.log(`[Server] Client requested stream restart for: ${message.streamId}`);
        const device = this.findDevice(message.streamId);
        if (device) {
          if (message.codec) this.activeCodec = message.codec;
          if (message.crop) device.cropSettings = message.crop;
          this.cancelRetry(device.id);
          await this.stopStream(device.id);
          await this.startDeviceStream(device);
        } else {
          await this.stopStream(message.streamId);
        }
        break;
      }

      case 'set_crop': {
        console.log(`[Server] Setting crop preset "${message.preset}" for ${message.streamId}...`);
        const session = this.findStreamSession(message.streamId);
        if (session) {
          const preset = QUEST_CROP_PRESETS[message.preset] || message.customCrop;
          if (preset) {
            const device = this.findDevice(message.streamId);
            if (device) device.cropSettings = { ...preset };
            await session.setCrop(preset);
          }
        }
        break;
      }

      case 'toggle_audio': {
        if (typeof message.enabled !== 'boolean' ||
            (message.source !== undefined && message.source !== 'output' && message.source !== 'mic')) break;
        console.log(`[Server] Client toggled audio: enabled=${message.enabled}, source=${message.source || this.audioSource}`);
        await this.setAudioEnabled(message.enabled, message.source);
        break;
      }

      case 'toggle_mock': {
        const count = message.count ?? 2;
        await this.setMockStreams(count);
        break;
      }
    }
  }

  public setMockStreams(count: number): Promise<void> {
    const task = this.mockUpdate.then(() => this.replaceMockStreams(count));
    this.mockUpdate = task.catch(() => {});
    return task;
  }

  private async replaceMockStreams(count: number): Promise<void> {
    count = Number.isFinite(count) ? Math.max(0, Math.min(8, Math.floor(count))) : 0;
    // Clear existing mock generators
    await Promise.all(Array.from(this.mockGenerators.keys()).map((id) => this.stopStream(id)));
    this.mockGenerators.clear();

    if (count <= 0) {
      console.log('[Server] Mock mode disabled.');
      this.broadcastControl({
        type: 'stream_list',
        streams: this.getStreamList(),
      });
      return;
    }

    console.log(`[Server] Spawning ${count} simulated Meta Quest mock streams...`);

    const mockPresets: QuestModel[] = ['quest3', 'quest3s', 'quest_pro', 'quest2'];

    for (let i = 0; i < count; i++) {
      const mockId = `mock-quest-${i + 1}`;
      const preset = mockPresets[i % mockPresets.length];
      const modelName = `Simulated Meta ${preset.toUpperCase().replace('_', ' ')}`;

      const gen = new MockVRStreamGenerator(mockId, modelName);
      const session = new StreamSession({
        id: mockId,
        model: modelName,
        questType: preset,
        codec: this.activeCodec,
        fps: 30,
        bitrate: 0,
        mockGenerator: gen,
        isMock: true,
        audioEnabled: false,
      });

      this.activeStreams.set(mockId, session);
      this.mockGenerators.set(mockId, gen);

      gen.start();

      gen.on('mock_frame', (frameData) => {
        this.broadcastControl({
          type: 'mock_frame',
          streamId: mockId,
          data: frameData,
        });
      });
    }

    this.broadcastControl({
      type: 'stream_list',
      streams: this.getStreamList(),
    });
  }

  private startPeriodicStatsBroadcast(): void {
    setInterval(() => {
      const stats: Record<string, { fps: number; bitrateKbps: number; dropped: number }> = {};
      for (const [id, session] of this.activeStreams.entries()) {
        const info = session.getInfo();
        stats[id] = {
          fps: info.currentFps,
          bitrateKbps: Math.round(info.currentBitrateBps / 1000),
          dropped: info.droppedFrames,
        };
      }
      this.broadcastControl({
        type: 'stats',
        streams: stats,
      });
    }, 1000);
  }

  public getStreamList(): StreamSessionInfo[] {
    return Array.from(this.activeStreams.values())
      .map((s) => s.getInfo())
      .filter((s) => s && s.id && s.id !== 'undefined');
  }

  public getAudioEnabled(): boolean {
    return this.audioEnabled;
  }

  public getAudioSource(): 'output' | 'mic' {
    return this.audioSource;
  }

  public async setAudioEnabled(enabled: boolean, source?: 'output' | 'mic'): Promise<void> {
    this.audioEnabled = enabled;
    if (source) this.audioSource = source;
    const updates = Array.from(this.activeStreams.values(), (session) => session.setAudio(enabled, this.audioSource));
    this.broadcastControl({
      type: 'audio_status',
      audioEnabled: this.audioEnabled,
      audioSource: this.audioSource,
    });
    await Promise.allSettled(updates);
  }

  private sendToClient(ws: WebSocket, message: ServerControlMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(safeJsonStringify(message));
      } catch (err: any) {
        console.warn('[ControlWS] Error sending message to client:', err.message);
      }
    }
  }

  private broadcastControl(message: ServerControlMessage): void {
    const data = safeJsonStringify(message);
    const viewerMessageTypes = new Set(['stream_list', 'stream_available', 'stream_ended', 'codec_status', 'audio_status', 'stats', 'mock_frame']);
    for (const client of this.controlClients) {
      if (client.readyState === WebSocket.OPEN) {
        if (this.viewerClients.has(client) && !viewerMessageTypes.has(message.type)) continue;
        if (client.bufferedAmount > CONFIG.SCRCPY.BACKPRESSURE_BUFFER_LIMIT_BYTES) {
          if (message.type !== 'mock_frame' && message.type !== 'stats') client.terminate();
          continue;
        }
        try {
          client.send(data);
        } catch (err) {
          // ignore
        }
      }
    }
  }
}
