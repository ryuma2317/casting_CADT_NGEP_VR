/**
 * QuestAudioPlayer: Ultra-low-latency WebCodecs AudioDecoder + Web Audio API
 * Streams Opus/raw audio directly from Meta Quest headsets to the browser.
 */

export class QuestAudioPlayer {
  private audioCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private decoder: AudioDecoder | null = null;
  private isMuted: boolean = false;
  private volume: number = 1.0;
  private nextStartTime: number = 0;
  private isReady: boolean = false;
  private isDestroyed: boolean = false;

  constructor() {
    this.initAudio();
  }

  private initAudio(): void {
    try {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtxClass) {
        console.warn('[QuestAudioPlayer] Web Audio API is not supported in this browser.');
        return;
      }

      this.audioCtx = new AudioCtxClass({ latencyHint: 'interactive' });
      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = this.isMuted ? 0 : this.volume;
      this.gainNode.connect(this.audioCtx.destination);

      if (typeof AudioDecoder !== 'undefined') {
        this.decoder = new AudioDecoder({
          output: (audioData: AudioData) => {
            this.handleAudioData(audioData);
          },
          error: (err: DOMException) => {
            console.warn('[QuestAudioPlayer] AudioDecoder error:', err.message);
          },
        });

        this.decoder.configure({
          codec: 'opus',
          sampleRate: 48000,
          numberOfChannels: 2,
        });

        this.isReady = true;
        console.log('[QuestAudioPlayer] WebCodecs AudioDecoder initialized (Opus 48kHz Stereo).');
      } else {
        console.warn('[QuestAudioPlayer] WebCodecs AudioDecoder not available in this browser.');
      }
    } catch (err: any) {
      console.warn('[QuestAudioPlayer] Init note:', err.message);
    }
  }

  private handleAudioData(audioData: AudioData): void {
    if (this.isDestroyed || !this.audioCtx || !this.gainNode || this.isMuted) {
      audioData.close();
      return;
    }

    try {
      if (this.audioCtx.state === 'suspended') {
        // AudioContext is suspended until user gesture
        audioData.close();
        return;
      }

      const numberOfChannels = audioData.numberOfChannels;
      const numberOfFrames = audioData.numberOfFrames;
      const sampleRate = audioData.sampleRate;

      const buffer = this.audioCtx.createBuffer(numberOfChannels, numberOfFrames, sampleRate);

      for (let channel = 0; channel < numberOfChannels; channel++) {
        audioData.copyTo(buffer.getChannelData(channel), { planeIndex: channel });
      }

      audioData.close();

      const source = this.audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gainNode);

      const now = this.audioCtx.currentTime;
      // Schedule playback to prevent overlapping / drift
      if (this.nextStartTime < now) {
        this.nextStartTime = now + 0.02; // 20ms lead
      }

      source.start(this.nextStartTime);
      this.nextStartTime += buffer.duration;
    } catch (err) {
      audioData.close();
    }
  }

  /**
   * Feed raw audio packet from WebSocket
   * packetType: 0x03 = audio config, 0x04 = audio data
   */
  public feedPacket(packetType: number, pts: number, data: ArrayBuffer | Uint8Array): void {
    if (this.isDestroyed || !this.decoder || this.decoder.state !== 'configured') {
      return;
    }

    // packetType 0x03 is audio config header (e.g. Opus header / identification)
    if (packetType === 0x03) {
      // Configuration packet
      return;
    }

    try {
      const chunk = new EncodedAudioChunk({
        type: 'key',
        timestamp: pts,
        data: new Uint8Array(data),
      });
      this.decoder.decode(chunk);
    } catch {
      // ignore drop
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setValueAtTime(muted ? 0 : this.volume, this.audioCtx.currentTime);
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.gainNode && this.audioCtx && !this.isMuted) {
      this.gainNode.gain.setValueAtTime(this.volume, this.audioCtx.currentTime);
    }
  }

  public async resume(): Promise<void> {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
  }

  public destroy(): void {
    this.isDestroyed = true;
    if (this.decoder && this.decoder.state !== 'closed') {
      try {
        this.decoder.close();
      } catch {}
      this.decoder = null;
    }

    if (this.audioCtx) {
      try {
        this.audioCtx.close();
      } catch {}
      this.audioCtx = null;
    }
  }
}
