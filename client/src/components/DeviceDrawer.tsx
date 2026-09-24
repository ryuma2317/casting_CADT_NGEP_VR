import React, { useState } from 'react';
import { X, Search, Wifi, Unplug, RefreshCw, Volume2, VolumeX, Mic, Gamepad2, Monitor, Radio } from 'lucide-react';
import { DeviceInfo, StreamSessionInfo } from '../types';

interface DeviceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  devices: DeviceInfo[];
  streams: StreamSessionInfo[];
  isScanning: boolean;
  activeCodec: 'h265' | 'h264';
  audioEnabled: boolean;
  audioSource: 'output' | 'mic';
  onScan: () => void;
  onConnectIp: (ip: string) => Promise<{ success: boolean; message: string }>;
  onEnableWireless: (deviceId: string) => Promise<{ success: boolean; message: string }>;
  onDisconnectDevice: (deviceId: string) => void;
  onRestartStream: (streamId: string) => void;
  onToggleMock: (count?: number) => void;
  onToggleAudio: (enabled: boolean, source?: 'output' | 'mic') => void;
}

export const DeviceDrawer: React.FC<DeviceDrawerProps> = ({
  isOpen,
  onClose,
  devices,
  streams,
  isScanning,
  activeCodec,
  audioEnabled,
  audioSource,
  onScan,
  onConnectIp,
  onEnableWireless,
  onDisconnectDevice,
  onRestartStream,
  onToggleMock,
  onToggleAudio,
}) => {
  const [manualIp, setManualIp] = useState('');
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectMsg, setConnectMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [wirelessBusy, setWirelessBusy] = useState<string | null>(null);
  const [wirelessMsg, setWirelessMsg] = useState<{ deviceId: string; type: 'error' | 'success'; text: string } | null>(null);

  if (!isOpen) return null;

  const handleManualConnect = async () => {
    if (manualIp.trim() && !connectLoading) {
      setConnectLoading(true);
      setConnectMsg(null);
      try {
        const result = await onConnectIp(manualIp.trim());
        if (result.success) {
          setConnectMsg({ type: 'success', text: result.message });
          setManualIp('');
        } else {
          setConnectMsg({ type: 'error', text: result.message });
        }
      } catch (err: any) {
        setConnectMsg({ type: 'error', text: err.message || 'Connection failed' });
      } finally {
        setConnectLoading(false);
      }
    }
  };

  const handleEnableWireless = async (deviceId: string) => {
    setWirelessBusy(deviceId);
    setWirelessMsg(null);
    try {
      const result = await onEnableWireless(deviceId);
      setWirelessMsg({ deviceId, type: result.success ? 'success' : 'error', text: result.message });
    } catch (err: any) {
      setWirelessMsg({ deviceId, type: 'error', text: err.message || 'Could not enable Wi-Fi' });
    } finally {
      setWirelessBusy(null);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={onClose} />

      <div className="casting-drawer fixed right-0 top-0 bottom-0 w-full max-w-sm z-50 bg-white border-l border-[#a8d6dc] shadow-2xl overflow-y-auto animate-slideIn">
        <div className="sticky top-0 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 p-4 flex items-center justify-between z-10">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Monitor className="w-4 h-4 text-cyan-400" />
            Device & Audio Manager
          </h2>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-6">
          {/* AUDIO & VOICE SETTINGS CARD */}
          <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {audioEnabled ? (
                  audioSource === 'mic' ? <Mic className="w-4 h-4 text-violet-400" /> : <Volume2 className="w-4 h-4 text-violet-400" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-500" />
                )}
                <div>
                  <h3 className="text-sm font-bold text-white">Voice & Audio Streaming</h3>
                  <p className="text-[11px] text-slate-400 font-mono">Forward Quest sound to browser</p>
                </div>
              </div>

              {/* TOGGLE TRUE / FALSE SWITCH */}
              <button
                onClick={() => onToggleAudio(!audioEnabled)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  audioEnabled ? 'bg-violet-600' : 'bg-slate-700'
                }`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  audioEnabled ? 'translate-x-6' : 'translate-x-1'
                }`} />
              </button>
            </div>

            {audioEnabled && (
              <div className="pt-2 border-t border-slate-700/60 space-y-2">
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                  Audio Source
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => onToggleAudio(true, 'output')}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 transition-all ${
                      audioSource === 'output'
                        ? 'bg-violet-500/20 text-violet-300 border-violet-500/50'
                        : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Game / System</span>
                  </button>

                  <button
                    onClick={() => onToggleAudio(true, 'mic')}
                    className={`px-3 py-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 transition-all ${
                      audioSource === 'mic'
                        ? 'bg-violet-500/20 text-violet-300 border-violet-500/50'
                        : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Player Voice</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* SCAN BUTTON */}
          <div>
            <button
              onClick={onScan}
              disabled={isScanning}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-800 text-white rounded-xl text-sm font-bold transition-all shadow-lg"
            >
              <Search className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
              {isScanning ? 'Scanning Network...' : 'Scan Subnet for Quests'}
            </button>
          </div>

          {/* MANUAL CONNECT */}
          <div className="space-y-2">
            <label className="text-xs text-slate-400 font-medium">Manual IP Connect</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualIp}
                onChange={(e) => { setManualIp(e.target.value); setConnectMsg(null); }}
                onKeyDown={(e) => e.key === 'Enter' && handleManualConnect()}
                placeholder="192.168.1.100 or 192.168.1.100:5555"
                disabled={connectLoading}
                className="flex-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 disabled:opacity-50"
              />
              <button
                onClick={handleManualConnect}
                disabled={connectLoading || !manualIp.trim()}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-cyan-400 border border-slate-700 rounded-xl text-sm font-medium disabled:opacity-50"
              >
                {connectLoading ? (
                  <span className="inline-block w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Wifi className="w-4 h-4" />
                )}
              </button>
            </div>
            {connectMsg && (
              <div className={`text-xs p-2 rounded-lg ${
                connectMsg.type === 'success'
                  ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border border-red-500/30 text-red-300'
              }`}>
                {connectMsg.text}
              </div>
            )}
          </div>

          {/* CONNECTED DEVICES */}
          <div className="space-y-2">
            <h3 className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
              Connected Devices ({devices.length})
            </h3>
            {devices.length === 0 ? (
              <p className="text-xs text-slate-600 italic py-3 text-center">No physical headsets connected</p>
            ) : (
              <div className="space-y-2">
                {devices.map((d) => (
                  <div key={d.id} className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-bold text-white">{d.model}</span>
                      <div className="flex items-center gap-2">
                        {!d.isWireless && (
                          <button onClick={() => handleEnableWireless(d.id)} disabled={wirelessBusy !== null} className="px-2 py-1 rounded-lg bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 text-[11px] disabled:opacity-50" title="Enable wireless ADB, then unplug USB">
                            {wirelessBusy === d.id ? 'Connecting…' : 'Use Wi-Fi'}
                          </button>
                        )}
                        <button onClick={() => onDisconnectDevice(d.id)} className="p-1 hover:bg-red-500/20 text-slate-500 hover:text-red-400 rounded-lg transition-all" title="Disconnect">
                          <Unplug className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 space-y-0.5">
                      <div>ID: {d.id}</div>
                      {d.ip && <div>IP: {d.ip}</div>}
                      <div>Profile: {d.questType}</div>
                    </div>
                    {wirelessMsg?.deviceId === d.id && <p className={`mt-2 text-xs ${wirelessMsg.type === 'success' ? 'text-emerald-300' : 'text-red-300'}`}>{wirelessMsg.text}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ACTIVE STREAMS */}
          <div className="space-y-2">
            <h3 className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
              Active Streams ({streams.length})
            </h3>
            {streams.length === 0 ? (
              <p className="text-xs text-slate-600 italic py-3 text-center">No active streams</p>
            ) : (
              <div className="space-y-2">
                {streams.map((s) => (
                  <div key={s.id} className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-bold text-white">{s.model}</span>
                      <button
                        onClick={() => onRestartStream(s.id)}
                        className="p-1 hover:bg-slate-700 text-slate-400 hover:text-white rounded-lg"
                        title="Restart Stream"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 flex flex-wrap gap-2">
                      <span className="text-cyan-400">{s.codec.toUpperCase()}</span>
                      <span>{s.width}x{s.height}</span>
                      <span>{s.currentFps} FPS</span>
                      {s.audioEnabled && <span className="text-violet-400">Audio ON</span>}
                      {s.isMock && <span className="text-amber-400">MOCK</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* DEMO / SIMULATION */}
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <label className="text-xs text-slate-400 font-medium">Demo Simulator</label>
            <div className="flex gap-2">
              <button
                onClick={() => onToggleMock(2)}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 rounded-xl text-xs font-medium transition-all"
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                Start 2 Mocks
              </button>
              <button
                onClick={() => onToggleMock(4)}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 rounded-xl text-xs font-medium transition-all"
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                Start 4 Mocks
              </button>
              <button
                onClick={() => onToggleMock(0)}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 rounded-xl text-xs font-medium transition-all"
                title="Stop Mocks"
              >
                Stop
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
