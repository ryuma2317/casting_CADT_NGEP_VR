// WebCodecs Dedicated Hardware Accelerated Video Decoder Worker
// Fixes: SPS/PPS handling, VideoFrame lifecycle, OffscreenCanvas snapshots, auto-recovery

let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;
let decoder: VideoDecoder | null = null;
let isConfigured = false;
let activeCodec: 'h264' | 'h265' = 'h265';
let frameRenderCount = 0;
let lastStatsTime = performance.now();
let lastConfigData: Uint8Array | null = null;
let activeCodecString: string | null = null;
let needsKeyframe = true;

const CODEC_DESCRIPTORS: Record<string, string> = {
  h264: 'avc1.640032',
  h265: 'hev1.1.60.L153.B0.0.0.0.0.0',
};

function createDecoder(codec: 'h264' | 'h265'): void {
  if (decoder && decoder.state !== 'closed') {
    try { decoder.close(); } catch {}
  }

  decoder = new VideoDecoder({
    output: (videoFrame: VideoFrame) => {
      frameRenderCount++;

      if (canvas && ctx) {
        if (canvas.width !== videoFrame.displayWidth || canvas.height !== videoFrame.displayHeight) {
          canvas.width = videoFrame.displayWidth;
          canvas.height = videoFrame.displayHeight;
          self.postMessage({
            type: 'size_change',
            width: videoFrame.displayWidth,
            height: videoFrame.displayHeight,
          });
        }

        try {
          // Direct render on 2D context avoids createImageBitmap race condition
          ctx.drawImage(videoFrame, 0, 0, canvas.width, canvas.height);
        } catch {}
      }

      // Always close VideoFrame to release GPU buffer
      videoFrame.close();
    },
    error: (err: DOMException) => {
      console.warn('[Worker] VideoDecoder error:', err.message);
      self.postMessage({ type: 'error', message: err.message });

      // Auto-recovery
      isConfigured = false;
      needsKeyframe = true;
      try {
        if (decoder && decoder.state !== 'closed') decoder.close();
      } catch {}
      decoder = null;

      setTimeout(() => {
        try {
          createDecoder(activeCodec);
          configureDecoder(activeCodec);
        } catch {}
      }, 100);
    },
  });
}

function h264CodecFromConfig(data: Uint8Array): string | null {
  for (let i = 0; i + 7 < data.length; i++) {
    if (data[i] !== 0 || data[i + 1] !== 0) continue;
    const startLength = data[i + 2] === 1 ? 3 : data[i + 2] === 0 && data[i + 3] === 1 ? 4 : 0;
    if (!startLength) continue;
    const nal = i + startLength;
    if ((data[nal] & 0x1f) !== 7) continue;
    return 'avc1.' + Array.from(data.slice(nal + 1, nal + 4))
      .map((byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  return null;
}

function configureDecoder(codec: 'h264' | 'h265'): void {
  if (!decoder || decoder.state === 'closed') return;

  const codecStr = activeCodecString || CODEC_DESCRIPTORS[codec] || CODEC_DESCRIPTORS.h264;

  const config: VideoDecoderConfig = {
    codec: codecStr,
    optimizeForLatency: true,
    hardwareAcceleration: 'prefer-hardware',
  };

  try {
    decoder.configure(config);
    isConfigured = true;
    self.postMessage({ type: 'ready', codec });
  } catch (err: any) {
    console.error('[Worker] Configure error:', err.message);
    self.postMessage({ type: 'error', message: err.message });
  }
}

function initDecoder(offscreenCanvas: OffscreenCanvas, codec: 'h264' | 'h265') {
  canvas = offscreenCanvas;
  activeCodec = codec;
  activeCodecString = null;
  frameRenderCount = 0;
  lastConfigData = null;
  needsKeyframe = true;

  ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;

  createDecoder(codec);
  configureDecoder(codec);
}

self.onmessage = (event: MessageEvent) => {
  const { type, payload } = event.data || {};

  switch (type) {
    case 'init': {
      const { canvas: offCanvas, codec } = payload;
      initDecoder(offCanvas, codec || 'h265');
      break;
    }

    case 'packet': {
      const { packetType, pts, data } = payload;

      // scrcpy supplies Annex B parameter sets, not an AVCDecoderConfigurationRecord.
      // Keep them and prefix the next keyframe; WebCodecs then uses Annex B mode.
      if (packetType === 0) {
        lastConfigData = new Uint8Array(data);
        if (activeCodec === 'h264') {
          const codecString = h264CodecFromConfig(lastConfigData);
          if (codecString && codecString !== activeCodecString) {
            activeCodecString = codecString;
            createDecoder(activeCodec);
            configureDecoder(activeCodec);
          }
        }
        return;
      }

      if (!decoder || decoder.state !== 'configured' || !isConfigured) return;

      const isKey = packetType === 1;
      if (needsKeyframe && !isKey) return;
      if (decoder.decodeQueueSize > 3) {
        needsKeyframe = true;
        return;
      }

      try {
        const frameData = new Uint8Array(data);
        let payload = frameData;
        if (isKey && lastConfigData) {
          payload = new Uint8Array(lastConfigData.byteLength + frameData.byteLength);
          payload.set(lastConfigData);
          payload.set(frameData, lastConfigData.byteLength);
        }
        const chunk = new EncodedVideoChunk({
          type: isKey ? 'key' : 'delta',
          timestamp: typeof pts === 'number' ? pts : Number(pts || 0),
          data: payload,
        });
        decoder.decode(chunk);
        if (isKey) needsKeyframe = false;
      } catch {}
      break;
    }

    case 'reset': {
      activeCodec = payload.codec;
      activeCodecString = null;
      lastConfigData = null;
      needsKeyframe = true;
      isConfigured = false;
      createDecoder(activeCodec);
      configureDecoder(activeCodec);
      break;
    }

    case 'snapshot': {
      // Fix: Convert OffscreenCanvas to Blob for screenshot download
      if (canvas) {
        canvas.convertToBlob({ type: 'image/png' }).then((blob) => {
          self.postMessage({ type: 'snapshot_ready', blob });
        }).catch(() => {
          self.postMessage({ type: 'snapshot_error', message: 'Screenshot capture failed' });
        });
      }
      break;
    }

    case 'stop': {
      if (decoder && decoder.state !== 'closed') {
        try { decoder.close(); } catch {}
      }
      decoder = null;
      isConfigured = false;
      lastConfigData = null;
      activeCodecString = null;
      needsKeyframe = true;
      break;
    }
  }
};

setInterval(() => {
  const now = performance.now();
  const elapsed = (now - lastStatsTime) / 1000;
  if (elapsed >= 1) {
    const fps = Math.round(frameRenderCount / elapsed);
    self.postMessage({ type: 'fps', fps });
    frameRenderCount = 0;
    lastStatsTime = now;
  }
}, 1000);
