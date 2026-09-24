import { ClientCodecCapabilities } from '../types';

export const CODEC_STRINGS = {
  h264: 'avc1.640032', // High Profile, Level 5.0 (supports Quest-sized frames)
  h264_high: 'avc1.640028', // High Profile
  h265: 'hev1.1.60.L153.B0.0.0.0.0.0', // HEVC Main Profile
};

/**
 * Detect client browser WebCodecs hardware decoding support for H.264 and H.265
 */
export async function detectWebCodecsSupport(): Promise<ClientCodecCapabilities> {
  if (typeof window === 'undefined' || typeof (window as any).VideoDecoder === 'undefined') {
    console.warn('[WebCodecs] Browser does not support VideoDecoder API');
    return { h264: false, h265: false };
  }

  let h264Supported = false;
  let h265Supported = false;

  // Test H.264
  try {
    const h264Config = {
      codec: CODEC_STRINGS.h264,
      codedWidth: 1920,
      codedHeight: 1080,
      hardwareAcceleration: 'prefer-hardware' as HardwareAcceleration,
    };
    const res = await VideoDecoder.isConfigSupported(h264Config);
    h264Supported = !!res.supported;
  } catch (e) {
    console.warn('[WebCodecs] H.264 probe error:', e);
  }

  // Test H.265
  try {
    const h265Config = {
      codec: CODEC_STRINGS.h265,
      codedWidth: 1920,
      codedHeight: 1080,
      hardwareAcceleration: 'prefer-hardware' as HardwareAcceleration,
    };
    const res = await VideoDecoder.isConfigSupported(h265Config);
    h265Supported = !!res.supported;
  } catch (e) {
    console.warn('[WebCodecs] H.265 probe error:', e);
  }

  console.log('[WebCodecs] Browser Decoder Capabilities:', {
    h264: h264Supported,
    h265: h265Supported,
  });

  return {
    h264: h264Supported,
    h265: h265Supported,
  };
}
