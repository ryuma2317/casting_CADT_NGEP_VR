export interface DeviceColorScheme {
  name: string;
  hex: string;
  border: string;
  bg: string;
  badge: string;
  text: string;
  glow: string;
}

export const DEVICE_COLOR_PALETTES: DeviceColorScheme[] = [
  {
    name: 'Cyan',
    hex: '#00f5d4',
    border: 'border-cyan-400',
    bg: 'bg-cyan-500/10',
    badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
    text: 'text-cyan-400',
    glow: 'shadow-[0_0_25px_rgba(0,245,212,0.25)]',
  },
  {
    name: 'Magenta',
    hex: '#f72585',
    border: 'border-pink-500',
    bg: 'bg-pink-500/10',
    badge: 'bg-pink-500/20 text-pink-300 border-pink-500/30',
    text: 'text-pink-400',
    glow: 'shadow-[0_0_25px_rgba(247,37,133,0.25)]',
  },
  {
    name: 'Yellow',
    hex: '#fee440',
    border: 'border-amber-400',
    bg: 'bg-amber-500/10',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    text: 'text-amber-400',
    glow: 'shadow-[0_0_25px_rgba(254,228,64,0.25)]',
  },
  {
    name: 'Blue',
    hex: '#4cc9f0',
    border: 'border-sky-400',
    bg: 'bg-sky-500/10',
    badge: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
    text: 'text-sky-400',
    glow: 'shadow-[0_0_25px_rgba(76,201,240,0.25)]',
  },
  {
    name: 'Emerald',
    hex: '#10b981',
    border: 'border-emerald-400',
    bg: 'bg-emerald-500/10',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
    text: 'text-emerald-400',
    glow: 'shadow-[0_0_25px_rgba(16,185,129,0.25)]',
  },
  {
    name: 'Purple',
    hex: '#a855f7',
    border: 'border-purple-400',
    bg: 'bg-purple-500/10',
    badge: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
    text: 'text-purple-400',
    glow: 'shadow-[0_0_25px_rgba(168,85,247,0.25)]',
  },
  {
    name: 'Orange',
    hex: '#f97316',
    border: 'border-orange-400',
    bg: 'bg-orange-500/10',
    badge: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
    text: 'text-orange-400',
    glow: 'shadow-[0_0_25px_rgba(249,115,22,0.25)]',
  },
];

/**
 * Deterministically hash device string to a consistent color palette
 */
export function getDeviceColor(deviceId: string): DeviceColorScheme {
  let hash = 0;
  for (let i = 0; i < deviceId.length; i++) {
    hash = (hash << 5) - hash + deviceId.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % DEVICE_COLOR_PALETTES.length;
  return DEVICE_COLOR_PALETTES[index];
}
