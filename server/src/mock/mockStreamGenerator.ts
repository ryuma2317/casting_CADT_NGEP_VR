import { EventEmitter } from 'events';
import { StreamSessionInfo } from '../types';

export interface MockVRHeadsetConfig {
  id: string;
  model: string;
  fps?: number;
  width?: number;
  height?: number;
}

export class MockVRStreamGenerator extends EventEmitter {
  public readonly id: string;
  public readonly model: string;
  private fps: number;
  private width: number;
  private height: number;
  private isRunning = false;
  private timer: NodeJS.Timeout | null = null;
  private frameCount = 0;
  private startedAt = Date.now();

  constructor(configOrId: MockVRHeadsetConfig | string, model?: string) {
    super();
    if (typeof configOrId === 'string') {
      this.id = configOrId;
      this.model = model || 'Simulated Meta Quest 3';
      this.fps = 30;
      this.width = 1482;
      this.height = 1570;
    } else {
      this.id = configOrId.id;
      this.model = configOrId.model || 'Simulated Meta Quest 3';
      this.fps = configOrId.fps || 30;
      this.width = configOrId.width || 1482;
      this.height = configOrId.height || 1570;
    }
  }

  public start(): StreamSessionInfo {
    if (this.isRunning) return this.getInfo();
    this.isRunning = true;
    this.startedAt = Date.now();
    this.frameCount = 0;

    const intervalMs = Math.floor(1000 / this.fps);

    // Emit synthetic frames with metadata for client rendering
    this.timer = setInterval(() => {
      if (!this.isRunning) return;
      this.frameCount++;
      const now = Date.now();
      const elapsedSec = (now - this.startedAt) / 1000;

      // Simulated head orientation angles (yaw, pitch, roll)
      const yaw = Math.sin(elapsedSec * 0.8) * 45;
      const pitch = Math.cos(elapsedSec * 0.6) * 20;
      const roll = Math.sin(elapsedSec * 0.4) * 10;

      // Emit mock frame payload
      this.emit('mock_frame', {
        type: 'mock_frame',
        streamId: this.id,
        frameIndex: this.frameCount,
        timestamp: now,
        model: this.model,
        width: this.width,
        height: this.height,
        telemetry: {
          yaw: parseFloat(yaw.toFixed(1)),
          pitch: parseFloat(pitch.toFixed(1)),
          roll: parseFloat(roll.toFixed(1)),
          battery: Math.max(15, Math.floor(100 - (elapsedSec * 0.1) % 85)),
          temperature: (36 + Math.sin(elapsedSec * 0.2) * 2).toFixed(1),
          fps: this.fps,
          controllers: {
            left: { connected: true, battery: 92, trigger: (Math.sin(elapsedSec * 2) + 1) / 2 },
            right: { connected: true, battery: 88, trigger: (Math.cos(elapsedSec * 2) + 1) / 2 },
          }
        }
      });
    }, intervalMs);

    return this.getInfo();
  }

  public stop(): void {
    this.isRunning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public getInfo(): StreamSessionInfo {
    return {
      id: this.id,
      model: this.model,
      questType: this.model.toLowerCase().includes('3s') ? 'quest3s' : 'quest3',
      codec: 'h264',
      width: this.width,
      height: this.height,
      fps: this.fps,
      bitrate: 8_000_000,
      startedAt: this.startedAt,
      totalFrames: this.frameCount,
      droppedFrames: 0,
      currentBitrateBps: 7_850_000,
      currentFps: this.fps,
      isMock: true,
    };
  }

  public get running(): boolean {
    return this.isRunning;
  }
}
