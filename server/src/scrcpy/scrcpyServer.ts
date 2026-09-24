import fs from 'fs';
import { exec } from 'child_process';
import util from 'util';
import { EventEmitter } from 'events';
import { Adb } from '@yume-chan/adb';
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy';
import { PushReadableStream, Consumable } from '@yume-chan/stream-extra';
import { CONFIG } from '../config';
import { CropSettings, QuestModel } from '../types';
import { formatCropString, QUEST_CROP_PRESETS } from './presets';

const execAsync = util.promisify(exec);

export interface ScrcpyServerConfig {
  deviceId: string;
  adb: Adb;
  questType: QuestModel;
  cropSettings?: CropSettings;
  fps?: number;
  bitrate?: number;
  codec?: 'h265' | 'h264';
  audioEnabled?: boolean;
  audioSource?: 'output' | 'mic';
}

export interface StreamPacket {
  type: 'configuration' | 'data';
  pts?: bigint;
  keyframe?: boolean;
  data: Uint8Array;
}

export interface AudioPacket {
  type: 'configuration' | 'data';
  pts?: bigint;
  data: Uint8Array;
}

export class ScrcpyStreamServer extends EventEmitter {
  private adb: Adb;
  public readonly deviceId: string;
  private questType: QuestModel;
  private cropSettings: CropSettings;
  private fps: number;
  private bitrate: number;
  private codec: 'h265' | 'h264';
  private audioEnabled: boolean;
  private audioSource: 'output' | 'mic';

  private client: AdbScrcpyClient<any> | null = null;
  private isRunning = false;
  private abortController: AbortController | null = null;
  private streamGeneration = 0;

  public lastConfigPacket: Uint8Array | null = null;
  public lastAudioConfigPacket: Uint8Array | null = null;

  constructor(config: ScrcpyServerConfig) {
    super();
    this.deviceId = config.deviceId;
    this.adb = config.adb;
    this.questType = config.questType;
    this.cropSettings = config.cropSettings || { ...QUEST_CROP_PRESETS[config.questType] };
    this.fps = config.fps || CONFIG.SCRCPY.DEFAULT_MAX_FPS;
    this.bitrate = config.bitrate || CONFIG.SCRCPY.DEFAULT_BITRATE;
    this.codec = config.codec || CONFIG.SCRCPY.DEFAULT_CODEC;
    this.audioEnabled = config.audioEnabled ?? CONFIG.AUDIO.ENABLED;
    this.audioSource = config.audioSource || CONFIG.AUDIO.SOURCE;
  }

  /**
   * Push scrcpy-server.jar to device
   */
  private async pushServerJar(): Promise<void> {
    if (!fs.existsSync(CONFIG.SCRCPY.SERVER_JAR_PATH)) {
      throw new Error(`scrcpy-server.jar not found at ${CONFIG.SCRCPY.SERVER_JAR_PATH}`);
    }

    try {
      const jarBuffer = fs.readFileSync(CONFIG.SCRCPY.SERVER_JAR_PATH);
      const stream = new PushReadableStream<Consumable<Uint8Array>>(async (controller) => {
        await controller.enqueue(new Consumable(jarBuffer));
        await controller.close();
      });

      await AdbScrcpyClient.pushServer(
        this.adb,
        stream,
        CONFIG.SCRCPY.DEVICE_SERVER_PATH
      );
      console.log(`[ScrcpyServer] Pushed scrcpy-server.jar to ${this.deviceId} via ADB Sync.`);
    } catch (pushErr: any) {
      console.warn(`[ScrcpyServer] Native pushServer note: ${pushErr.message}. Trying adb push CLI fallback...`);
      try {
        await execAsync(`"${CONFIG.ADB.CLI_PATH}" -s "${this.deviceId}" push "${CONFIG.SCRCPY.SERVER_JAR_PATH}" ${CONFIG.SCRCPY.DEVICE_SERVER_PATH}`);
        console.log(`[ScrcpyServer] Pushed jar to ${this.deviceId} via CLI fallback.`);
      } catch (cliErr: any) {
        throw new Error(`Could not push scrcpy server to ${this.deviceId}: ${cliErr.message}`);
      }
    }
  }

  /**
   * Start scrcpy streaming session with video and optional audio
   */
  public async start(): Promise<void> {
    if (this.isRunning) return;

    try {
      await this.pushServerJar();

      const cropStr = formatCropString(this.cropSettings);
      console.log(`[ScrcpyServer] Starting scrcpy on ${this.deviceId} (Codec: ${this.codec}, FPS: ${this.fps}, Bitrate: ${this.bitrate}, Audio: ${this.audioEnabled ? `ON (${this.audioSource})` : 'OFF'}, Crop: ${cropStr || 'none'})...`);

      const scrcpyOptionsInit: any = {
        videoCodec: this.codec,
        maxFps: this.fps,
        videoBitRate: this.bitrate,
        videoCodecOptions: 'i-frame-interval=1',
        crop: cropStr,
        angle: this.cropSettings.angle || 0,
        tunnelForward: true,
        sendFrameMeta: true,
        sendCodecMeta: true,
        sendDummyByte: true,
        control: false,
        stayAwake: true,
      };

      if (this.audioEnabled) {
        scrcpyOptionsInit.audio = true;
        scrcpyOptionsInit.audioCodec = CONFIG.AUDIO.CODEC;
        scrcpyOptionsInit.audioSource = this.audioSource;
        scrcpyOptionsInit.audioBitRate = CONFIG.AUDIO.BITRATE;
      } else {
        scrcpyOptionsInit.audio = false;
      }

      const adbOptions = new AdbScrcpyOptions3_3_3(scrcpyOptionsInit, { version: '3.3.4' });

      this.client = await AdbScrcpyClient.start(
        this.adb,
        CONFIG.SCRCPY.DEVICE_SERVER_PATH,
        adbOptions
      );

      this.isRunning = true;
      const generation = ++this.streamGeneration;
      this.abortController = new AbortController();

      const videoStream = await this.client.videoStream;
      if (!videoStream) {
        throw new Error('No video stream returned from Scrcpy server');
      }

      const initialWidth = videoStream.metadata?.width || this.cropSettings.width || 1482;
      const initialHeight = videoStream.metadata?.height || this.cropSettings.height || 1570;

      console.log(`[ScrcpyServer] Video stream active on ${this.deviceId}:`, {
        codec: this.codec,
        width: initialWidth,
        height: initialHeight,
        audio: this.audioEnabled,
      });

      this.emit('started', {
        deviceId: this.deviceId,
        codec: this.codec,
        width: initialWidth,
        height: initialHeight,
        fps: this.fps,
        bitrate: this.bitrate,
        audioEnabled: this.audioEnabled,
        audioSource: this.audioSource,
      });

      // Stream video packets
      void this.processVideoPackets(videoStream.stream, generation);

      // Stream audio packets if enabled
      if (this.audioEnabled && this.client.audioStream) {
        this.client.audioStream.then((audioMeta) => {
          if (audioMeta && audioMeta.type === 'success') {
            console.log(`[ScrcpyServer] Audio stream active on ${this.deviceId} (${this.audioSource})`);
            this.processAudioPackets(audioMeta.stream, generation).catch((err) => {
              if (this.isRunning) {
                console.warn(`[ScrcpyServer] Audio stream ended on ${this.deviceId}:`, err.message);
              }
            });
          } else if (audioMeta && audioMeta.type === 'disabled') {
            console.log(`[ScrcpyServer] Audio disabled by scrcpy on ${this.deviceId}`);
          } else if (audioMeta && audioMeta.type === 'errored') {
            console.warn(`[ScrcpyServer] Audio errored on ${this.deviceId}`);
          }
        }).catch((err) => {
          console.warn(`[ScrcpyServer] Audio init note on ${this.deviceId}:`, err.message);
        });
      }

    } catch (err: any) {
      this.isRunning = false;
      if (this.client) {
        await this.client.close().catch(() => {});
        this.client = null;
      }
      console.error(`[ScrcpyServer] Failed to start scrcpy on ${this.deviceId}:`, err.message);
      throw err;
    }
  }

  private async processVideoPackets(stream: any, generation: number): Promise<void> {
    const reader = stream.getReader();

    try {
      while (this.isRunning && generation === this.streamGeneration) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;

        if (value.type === 'configuration') {
          this.lastConfigPacket = value.data;
          this.emit('packet', {
            type: 'configuration',
            data: value.data,
          });
        } else if (value.type === 'data') {
          this.emit('packet', {
            type: 'data',
            pts: value.pts,
            keyframe: value.keyframe,
            data: value.data,
          });
        }
      }
    } catch (err: any) {
      if (this.isRunning && generation === this.streamGeneration) {
        this.emit('error', err);
      }
    } finally {
      const endedUnexpectedly = this.isRunning && generation === this.streamGeneration;
      try {
        reader.releaseLock();
      } catch {}
      if (generation === this.streamGeneration) this.isRunning = false;
      if (endedUnexpectedly) this.emit('ended', { deviceId: this.deviceId });
    }
  }

  private async processAudioPackets(stream: any, generation: number): Promise<void> {
    const reader = stream.getReader();

    try {
      while (this.isRunning && this.audioEnabled && generation === this.streamGeneration) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;

        if (value.type === 'configuration') {
          this.lastAudioConfigPacket = value.data;
          this.emit('audio_packet', {
            type: 'configuration',
            data: value.data,
          });
        } else if (value.type === 'data') {
          this.emit('audio_packet', {
            type: 'data',
            pts: value.pts,
            data: value.data,
          });
        }
      }
    } catch (err: any) {
      if (this.isRunning && this.audioEnabled) {
        console.warn(`[ScrcpyServer] Audio read warning on ${this.deviceId}:`, err.message);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {}
    }
  }

  public async setCrop(crop: CropSettings): Promise<void> {
    this.cropSettings = crop;
    if (this.isRunning) {
      console.log(`[ScrcpyServer] Updating crop settings for ${this.deviceId}...`);
      await this.stop();
      await this.start();
    }
  }

  public async setCodec(codec: 'h265' | 'h264'): Promise<void> {
    if (this.codec === codec) return;
    this.codec = codec;
    if (this.isRunning) {
      console.log(`[ScrcpyServer] Switching codec to ${codec} on ${this.deviceId}...`);
      await this.stop();
      await this.start();
    }
  }

  public async setAudio(enabled: boolean, source?: 'output' | 'mic'): Promise<void> {
    const newSource = source || this.audioSource;
    if (this.audioEnabled === enabled && this.audioSource === newSource) return;
    this.audioEnabled = enabled;
    this.audioSource = newSource;
    if (this.isRunning) {
      console.log(`[ScrcpyServer] Updating audio on ${this.deviceId}: enabled=${enabled}, source=${newSource}...`);
      await this.stop();
      await this.start();
    }
  }

  public async stop(): Promise<void> {
    this.isRunning = false;
    this.streamGeneration++;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    if (this.client) {
      try {
        await this.client.close();
      } catch (e: any) {
        // ignore
      }
      this.client = null;
    }

    this.lastConfigPacket = null;
    this.lastAudioConfigPacket = null;
    console.log(`[ScrcpyServer] Stopped scrcpy on ${this.deviceId}.`);
  }

  public get running(): boolean {
    return this.isRunning;
  }

  public get currentCodec(): 'h265' | 'h264' {
    return this.codec;
  }

  public get currentCrop(): CropSettings {
    return { ...this.cropSettings };
  }

  public get isAudioEnabled(): boolean {
    return this.audioEnabled;
  }

  public get currentAudioSource(): 'output' | 'mic' {
    return this.audioSource;
  }
}
