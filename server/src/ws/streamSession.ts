import WebSocket from 'ws';
import { EventEmitter } from 'events';
import { CONFIG } from '../config';
import { StreamSessionInfo, QuestModel, CropSettings } from '../types';
import { ScrcpyStreamServer, StreamPacket, AudioPacket } from '../scrcpy/scrcpyServer';
import { MockVRStreamGenerator } from '../mock/mockStreamGenerator';

export class StreamSession extends EventEmitter {
  public readonly id: string;
  public model: string;
  public questType: QuestModel;
  public codec: 'h265' | 'h264';
  public width: number;
  public height: number;
  public fps: number;
  public bitrate: number;
  public isMock: boolean;
  public audioEnabled: boolean;
  public audioSource: 'output' | 'mic';

  private scrcpyServer: ScrcpyStreamServer | null = null;
  private mockGenerator: MockVRStreamGenerator | null = null;
  private clients: Set<WebSocket> = new Set();
  private destroyed = false;

  private startedAt = Date.now();
  private totalFrames = 0;
  private droppedFrames = 0;
  private waitingForKeyframe = new Map<WebSocket, boolean>();
  private bytesInInterval = 0;
  private framesInInterval = 0;
  private currentFps = 0;
  private currentBitrateBps = 0;
  private statsTimer: NodeJS.Timeout | null = null;

  // Cached configuration packets
  private lastConfigPacket: Uint8Array | null = null;
  private lastAudioConfigPacket: Uint8Array | null = null;

  constructor(options: {
    id: string;
    model: string;
    questType: QuestModel;
    codec?: 'h265' | 'h264';
    width?: number;
    height?: number;
    fps?: number;
    bitrate?: number;
    scrcpyServer?: ScrcpyStreamServer;
    mockGenerator?: MockVRStreamGenerator;
    isMock?: boolean;
    audioEnabled?: boolean;
    audioSource?: 'output' | 'mic';
  }) {
    super();
    this.id = options.id;
    this.model = options.model;
    this.questType = options.questType;
    this.codec = options.codec || 'h265';
    this.width = options.width || 1482;
    this.height = options.height || 1570;
    this.fps = options.fps || CONFIG.SCRCPY.DEFAULT_MAX_FPS;
    this.bitrate = options.bitrate || CONFIG.SCRCPY.DEFAULT_BITRATE;
    this.isMock = options.isMock || false;
    this.audioEnabled = options.audioEnabled ?? CONFIG.AUDIO.ENABLED;
    this.audioSource = options.audioSource || CONFIG.AUDIO.SOURCE;

    if (options.scrcpyServer) {
      this.attachScrcpyServer(options.scrcpyServer);
    } else if (options.mockGenerator) {
      this.attachMockGenerator(options.mockGenerator);
    }

    this.startStatsTimer();
  }

  public attachScrcpyServer(server: ScrcpyStreamServer): void {
    this.scrcpyServer = server;
    this.isMock = false;

    server.on('packet', (packet: StreamPacket) => {
      this.handlePacket(packet);
    });

    server.on('audio_packet', (packet: AudioPacket) => {
      this.handleAudioPacket(packet);
    });

    server.on('started', (meta) => {
      this.lastConfigPacket = null;
      this.lastAudioConfigPacket = null;
      this.width = meta.width;
      this.height = meta.height;
      this.codec = meta.codec;
      this.audioEnabled = meta.audioEnabled ?? this.audioEnabled;
      this.audioSource = meta.audioSource ?? this.audioSource;
      for (const ws of this.clients) {
        this.waitingForKeyframe.set(ws, true);
        this.sendStreamReset(ws);
      }
      this.emit('metadata', this.getInfo());
    });

    server.on('ended', () => {
      this.emit('ended', this.id);
    });

    server.on('error', (err) => {
      this.emit('error', err);
    });
  }

  public attachMockGenerator(mock: MockVRStreamGenerator): void {
    this.mockGenerator = mock;
    this.isMock = true;

    mock.on('mock_frame', (frameData) => {
      this.broadcastJson(frameData);
      this.totalFrames++;
      this.framesInInterval++;
    });
  }

  /**
   * Handle video packets with safe backpressure management
   */
  private handlePacket(packet: StreamPacket): void {
    this.totalFrames++;
    this.framesInInterval++;
    this.bytesInInterval += packet.data.byteLength;

    if (packet.type === 'configuration') {
      this.lastConfigPacket = packet.data;
    }

    // Binary packet format:
    // Byte 0: Packet Type (0x00 = video config, 0x01 = video keyframe, 0x02 = video delta)
    // Bytes 1..8: BigInt64 PTS
    // Bytes 9..N: Raw NAL payload
    const typeByte = packet.type === 'configuration' ? 0x00 : (packet.keyframe ? 0x01 : 0x02);
    const pts = packet.pts ? BigInt(packet.pts) : BigInt(Date.now());

    const header = Buffer.alloc(9);
    header.writeUInt8(typeByte, 0);
    header.writeBigInt64BE(pts, 1);

    const binaryPacket = Buffer.concat([header, Buffer.from(packet.data)]);

    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        if (typeByte !== 0x00) {
          if (!this.canBuffer(ws, binaryPacket.length)) {
            this.waitingForKeyframe.set(ws, true);
            this.droppedFrames++;
            continue;
          }
          if (typeByte === 0x02 && this.waitingForKeyframe.get(ws)) {
            this.droppedFrames++;
            continue;
          }
          if (typeByte === 0x01) this.waitingForKeyframe.set(ws, false);
        }

        this.sendBinary(ws, binaryPacket, typeByte === 0x00);
      }
    }
  }

  /**
   * Handle audio packets multiplexed on same WebSocket stream
   */
  private handleAudioPacket(packet: AudioPacket): void {
    if (!this.audioEnabled) return;

    if (packet.type === 'configuration') {
      this.lastAudioConfigPacket = packet.data;
    }

    // Binary packet format for audio:
    // Byte 0: Packet Type (0x03 = audio config, 0x04 = audio data)
    // Bytes 1..8: BigInt64 PTS
    // Bytes 9..N: Raw Opus/AAC/PCM payload
    const typeByte = packet.type === 'configuration' ? 0x03 : 0x04;
    const pts = packet.pts ? BigInt(packet.pts) : BigInt(Date.now());

    const header = Buffer.alloc(9);
    header.writeUInt8(typeByte, 0);
    header.writeBigInt64BE(pts, 1);

    const binaryPacket = Buffer.concat([header, Buffer.from(packet.data)]);

    for (const ws of this.clients) {
      this.sendBinary(ws, binaryPacket, typeByte === 0x03);
    }
  }

  private canBuffer(ws: WebSocket, length: number): boolean {
    return ws.bufferedAmount === 0 ||
      ws.bufferedAmount + length <= CONFIG.SCRCPY.BACKPRESSURE_BUFFER_LIMIT_BYTES;
  }

  private sendBinary(ws: WebSocket, packet: Buffer, required = false): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (!this.canBuffer(ws, packet.length)) {
      // A fresh subscription will replay the required stream configuration.
      if (required) ws.terminate();
      return;
    }
    ws.send(packet, { binary: true }, (error) => {
      if (error) ws.terminate();
    });
  }

  private sendStreamReset(ws: WebSocket): void {
    // 0x05 marks a new decoder generation, followed by the codec (0 = H.264, 1 = H.265).
    this.sendBinary(ws, Buffer.from([0x05, this.codec === 'h265' ? 1 : 0]), true);
  }

  private broadcastJson(payload: any): void {
    const msg = JSON.stringify(payload);
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN && this.canBuffer(ws, Buffer.byteLength(msg))) {
        ws.send(msg, (error) => {
          if (error) ws.terminate();
        });
      }
    }
  }

  public addClient(ws: WebSocket): void {
    if (ws.readyState !== WebSocket.OPEN || this.clients.has(ws)) return;
    if (this.destroyed) {
      ws.close(1012, 'Stream restarted');
      return;
    }
    ws.once('close', () => this.removeClient(ws));
    this.clients.add(ws);
    this.waitingForKeyframe.set(ws, true);
    console.log(`[StreamSession] Client subscribed to stream ${this.id}. Total viewers: ${this.clients.size}`);

    if (!this.isMock) this.sendStreamReset(ws);
    // Send video config (SPS/PPS) immediately
    if (this.lastConfigPacket) {
      const header = Buffer.alloc(9);
      header.writeUInt8(0x00, 0);
      header.writeBigInt64BE(BigInt(Date.now()), 1);
      const binaryPacket = Buffer.concat([header, Buffer.from(this.lastConfigPacket)]);
      this.sendBinary(ws, binaryPacket, true);
    }

    // Send audio config immediately if available
    if (this.audioEnabled && this.lastAudioConfigPacket) {
      const header = Buffer.alloc(9);
      header.writeUInt8(0x03, 0);
      header.writeBigInt64BE(BigInt(Date.now()), 1);
      const binaryPacket = Buffer.concat([header, Buffer.from(this.lastAudioConfigPacket)]);
      this.sendBinary(ws, binaryPacket, true);
    }
  }

  public removeClient(ws: WebSocket): void {
    this.clients.delete(ws);
    this.waitingForKeyframe.delete(ws);
    console.log(`[StreamSession] Client unsubscribed from stream ${this.id}. Remaining: ${this.clients.size}`);
  }

  private startStatsTimer(): void {
    this.statsTimer = setInterval(() => {
      this.currentFps = this.framesInInterval;
      this.currentBitrateBps = this.bytesInInterval * 8;
      this.framesInInterval = 0;
      this.bytesInInterval = 0;
    }, 1000);
  }

  public async setCrop(crop: CropSettings): Promise<void> {
    if (this.scrcpyServer) {
      await this.scrcpyServer.setCrop(crop);
    }
  }

  public async setCodec(codec: 'h265' | 'h264'): Promise<void> {
    if (this.scrcpyServer) {
      await this.scrcpyServer.setCodec(codec);
    } else {
      this.codec = codec;
    }
  }

  public async setAudio(enabled: boolean, source?: 'output' | 'mic'): Promise<void> {
    if (this.scrcpyServer) {
      await this.scrcpyServer.setAudio(enabled, source);
    }
  }

  public async destroy(): Promise<void> {
    this.destroyed = true;
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }

    if (this.scrcpyServer) {
      await this.scrcpyServer.stop();
      this.scrcpyServer = null;
    }

    if (this.mockGenerator) {
      this.mockGenerator.stop();
      this.mockGenerator = null;
    }

    for (const ws of this.clients) {
      try {
        ws.close();
      } catch {}
    }
    this.clients.clear();
    this.waitingForKeyframe.clear();
  }

  public getInfo(): StreamSessionInfo {
    return {
      id: this.id,
      model: this.model,
      questType: this.questType,
      codec: this.codec,
      width: this.width,
      height: this.height,
      fps: this.fps,
      bitrate: this.bitrate,
      startedAt: this.startedAt,
      totalFrames: this.totalFrames,
      droppedFrames: this.droppedFrames,
      currentBitrateBps: this.currentBitrateBps,
      currentFps: this.currentFps,
      isMock: this.isMock,
      audioEnabled: this.audioEnabled,
      audioSource: this.audioSource,
      audioCodec: CONFIG.AUDIO.CODEC,
    };
  }

  public get viewerCount(): number {
    return this.clients.size;
  }
}
