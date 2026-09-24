import { CropSettings, QuestModel } from '../types';

export const QUEST_CROP_PRESETS: Record<QuestModel, CropSettings> = {
  quest3: {
    width: 1482,
    height: 1570,
    x: 300,
    y: 250,
    angle: 23,
  },
  quest3s: {
    width: 1482,
    height: 1570,
    x: 170,
    y: 150,
    angle: 0,
  },
  quest2: {
    width: 1440,
    height: 1584,
    x: 0,
    y: 0,
    angle: 0,
  },
  quest_pro: {
    width: 1482,
    height: 1570,
    x: 200,
    y: 200,
    angle: 0,
  },
  full: {
    width: 0,
    height: 0,
    x: 0,
    y: 0,
    angle: 0,
  },
  custom: {
    width: 1482,
    height: 1570,
    x: 300,
    y: 250,
    angle: 0,
  }
};

/**
 * Detect Quest Model from Android build properties (e.g. ro.product.model)
 */
export function detectQuestModel(modelName?: string): QuestModel {
  if (!modelName) return 'quest3';
  const lower = modelName.toLowerCase();
  if (lower.includes('quest 3s') || lower.includes('panther') || lower.includes('quest3s')) {
    return 'quest3s';
  }
  if (lower.includes('quest 3') || lower.includes('eureka') || lower.includes('quest3')) {
    return 'quest3';
  }
  if (lower.includes('quest pro') || lower.includes('hollywood') || lower.includes('questpro')) {
    return 'quest_pro';
  }
  if (lower.includes('quest 2') || lower.includes('quest2') || lower.includes('miramar')) {
    return 'quest2';
  }
  if (lower.includes('quest') || lower.includes('oculus')) {
    return 'quest3';
  }
  return 'quest3';
}

/**
 * Format crop string for scrcpy options (width:height:x:y)
 */
export function formatCropString(crop: CropSettings): string | undefined {
  if (!crop.width || !crop.height) {
    return undefined; // Uncropped full frame
  }
  return `${crop.width}:${crop.height}:${crop.x}:${crop.y}`;
}

/**
 * Invert crop coordinates if device is reporting inverted aspect ratio (portrait)
 */
export function invertCrop(crop: CropSettings): CropSettings {
  return {
    width: crop.height,
    height: crop.width,
    x: crop.y,
    y: crop.x,
    angle: crop.angle,
  };
}
