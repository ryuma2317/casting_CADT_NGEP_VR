import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Maximize2, RefreshCw, Camera, Crop, Activity, Volume2, VolumeX, Check } from 'lucide-react';
import { StreamSessionInfo, QuestModel } from '../types';
import { getDeviceColor } from '../utils/colors';
import { QuestAudioPlayer } from '../utils/audioPlayer';

interface PlayerScreenCanvasProps {
  stream: StreamSessionInfo;
  onEnlarge: (stream: StreamSessionInfo) => void;
  onRestart: (streamId: string) => void;
  onSetCrop: (streamId: string, preset: QuestModel) => void;
  subscribeMockFrame?: (streamId: string, cb: (payload: any) => void) => () => void;
  isEnlarged?: boolean;
  readOnly?: boolean;
}

export const PlayerScreenCanvas: React.FC<PlayerScreenCanvasProps> = ({
  stream,
  onEnlarge,
  onRestart,
  onSetCrop,
  subscribeMockFrame,
  readOnly = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const dataWsRef = useRef<WebSocket | null>(null);
  const audioPlayerRef = useRef<QuestAudioPlayer | null>(null);
  const transferredRef = useRef(false);
  const codecRef = useRef(stream.codec);
  codecRef.current = stream.codec;

  const streamId = stream?.id;
  const [fps, setFps] = useState(stream?.fps || 30);
  const [resolution, setResolution] = useState({ width: stream?.width || 1482, height: stream?.height || 1570 });
  const [cropMenuOpen, setCropMenuOpen] = useState(false);
  const [currentPreset, setCurrentPreset] = useState<QuestModel>(stream?.questType || 'quest3');
  const [isHovered, setIsHovered] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);

  const colorScheme = getDeviceColor(streamId || 'default');

  // Fix: Snapshot via Web Worker OffscreenCanvas
  const handleSnapshot = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.postMessage({ type: 'snapshot' });
    }
  }, []);

  // Handle local audio mute toggle
  const toggleLocalAudio = useCallback(() => {
    const newMuted = !isAudioMuted;
    setIsAudioMuted(newMuted);
    if (audioPlayerRef.current) {
      audioPlayerRef.current.setMuted(newMuted);
    }
  }, [isAudioMuted]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !streamId || streamId === 'undefined') return;

    if (stream.isMock) {
      let unsub: (() => void) | undefined;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (subscribeMockFrame) {
        unsub = subscribeMockFrame(streamId, (payload) => {
          setFps(payload.telemetry?.fps || 30);
          ctx.fillStyle = '#090d16';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          const t = Date.now() / 1000;
          ctx.fillStyle = '#06b6d4';
          ctx.font = 'bold 28px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`CADT VR STREAM [${stream.model}]`, canvas.width / 2, canvas.height / 2 - 40);
          ctx.fillStyle = '#94a3b8';
          ctx.font = '20px monospace';
          ctx.fillText(`YAW: ${payload.telemetry?.yaw ?? 0}°  PITCH: ${payload.telemetry?.pitch ?? 0}°`, canvas.width / 2, canvas.height / 2 + 10);
          ctx.fillText(`FPS: ${payload.telemetry?.fps ?? 30}  BATTERY: ${payload.telemetry?.battery ?? 100}%`, canvas.width / 2, canvas.height / 2 + 45);
          ctx.save();
          ctx.translate(canvas.width / 2, canvas.height / 2 + 120);
          ctx.rotate((t * 2) % (Math.PI * 2));
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(-60, 0);
          ctx.lineTo(60, 0);
          ctx.stroke();
          ctx.restore();
        });
      }

      return () => { if (unsub) unsub(); };
    }

    // Real stream mode: OffscreenCanvas + WebCodecs Worker + QuestAudioPlayer
    if (transferredRef.current) return;
    transferredRef.current = true;

    // Initialize audio player
    audioPlayerRef.current = new QuestAudioPlayer();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const streamWsUrl = `${protocol}//${host}/stream/${encodeURIComponent(streamId)}`;

    let worker: Worker | null = null;
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectDataWs = () => {
      if (disposed) return;
      const ws = new WebSocket(streamWsUrl);
      ws.binaryType = 'arraybuffer';
      dataWsRef.current = ws;

      ws.onopen = () => {
        if (disposed || dataWsRef.current !== ws) return;
        workerRef.current?.postMessage({ type: 'reset', payload: { codec: codecRef.current || 'h264' } });
        setStreamError(null);
      };
      ws.onerror = () => {
        if (!disposed) setStreamError('Stream connection lost. Reconnecting...');
      };
      ws.onclose = () => {
        if (disposed || dataWsRef.current !== ws) return;
        dataWsRef.current = null;
        setStreamError('Stream disconnected. Reconnecting...');
        reconnectTimer = setTimeout(connectDataWs, 750);
      };
      ws.onmessage = (event) => {
        if (disposed || typeof event.data === 'string') return;
        const buffer = event.data as ArrayBuffer;
        if (buffer.byteLength < 9) return;

        const dataView = new DataView(buffer);
        const packetType = dataView.getUint8(0);
        const pts = Number(dataView.getBigInt64(1));
        const packetPayload = buffer.slice(9);

        if (packetType === 0x00 || packetType === 0x01 || packetType === 0x02) {
          workerRef.current?.postMessage({
            type: 'packet',
            payload: { packetType, pts, data: packetPayload },
          }, [packetPayload]);
        } else if (packetType === 0x03 || packetType === 0x04) {
          audioPlayerRef.current?.feedPacket(packetType, pts, packetPayload);
        }
      };
    };

    try {
      worker = new Worker(
        new URL('../workers/scrcpyDecoder.worker.ts', import.meta.url),
        { type: 'module' }
      );
      workerRef.current = worker;

      const offscreen = canvas.transferControlToOffscreen();
      worker.postMessage(
        {
          type: 'init',
          payload: {
            canvas: offscreen,
            codec: stream.codec || 'h265',
            width: stream.width,
            height: stream.height,
          },
        },
        [offscreen]
      );

      worker.onmessage = (e) => {
        const { type: msgType } = e.data || {};
        if (msgType === 'size_change') {
          setResolution({ width: e.data.width, height: e.data.height });
        } else if (msgType === 'fps') {
          setFps(e.data.fps);
        } else if (msgType === 'snapshot_ready') {
          const url = URL.createObjectURL(e.data.blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `CADT_VR_${streamId.replace(/[:.]/g, '_')}_${Date.now()}.png`;
          a.click();
          URL.revokeObjectURL(url);
        } else if (msgType === 'error') {
          setStreamError(`Video decoder: ${e.data.message}`);
        } else if (msgType === 'ready') {
          setStreamError(null);
        }
      };

      connectDataWs();
    } catch (err: any) {
      console.warn('[PlayerScreen] Setup note:', err.message);
      setStreamError(`Video setup failed: ${err.message}`);
    }

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      dataWsRef.current?.close();
      dataWsRef.current = null;
      if (worker) {
        worker.postMessage({ type: 'stop' });
        worker.terminate();
      }
      if (audioPlayerRef.current) {
        audioPlayerRef.current.destroy();
        audioPlayerRef.current = null;
      }
    };
  }, [streamId, stream?.isMock, subscribeMockFrame]);

  useEffect(() => {
    if (!stream.isMock && workerRef.current) {
      workerRef.current.postMessage({ type: 'reset', payload: { codec: stream.codec || 'h264' } });
    }
  }, [stream.codec, stream.isMock]);

  if (!stream || !streamId || streamId === 'undefined') return null;

  const handleSelectCrop = (preset: QuestModel) => {
    setCurrentPreset(preset);
    onSetCrop(streamId, preset);
    setCropMenuOpen(false);
  };

  return (
    <div
      id={`player-tile-${streamId}`}
      className="stream-tile relative group overflow-hidden flex flex-col items-center justify-center"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => { setIsHovered(false); setCropMenuOpen(false); }}
      style={{ aspectRatio: '1482 / 1570', width: '100%', height: '100%', maxHeight: '100%' }}
    >
      <canvas
        ref={canvasRef}
        width={stream.width || 1482}
        height={stream.height || 1570}
        className="w-full h-full object-contain bg-black cursor-pointer"
        onClick={() => { audioPlayerRef.current?.resume(); onEnlarge(stream); }}
        title="Click to enlarge this headset view"
      />
      {streamError && !stream.isMock && (
        <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 z-20 rounded-xl bg-slate-950/90 border border-rose-500/50 px-4 py-3 text-center text-sm text-rose-200 pointer-events-none">
          {streamError}
        </div>
      )}

      {/* Top HUD */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none z-20">
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl backdrop-blur-md font-mono text-xs font-bold border shadow-lg ${colorScheme.badge}`}>
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{stream.model}</span>
          </div>
          <span className="text-[11px] font-semibold text-slate-300 bg-slate-900/80 backdrop-blur-md px-2.5 py-1 rounded-lg border border-slate-700/60 hidden sm:inline">
            {stream.isMock ? 'DEMO VIEW' : 'LIVE VIEW'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <div className="flex items-center gap-1 text-[11px] font-mono font-semibold bg-slate-900/85 backdrop-blur-md px-2.5 py-1 rounded-lg border border-slate-700/70 text-slate-200 shadow-md">
            <Activity className="w-3 h-3 text-cyan-400" />
            <span>{fps} FPS</span>
          </div>

          {stream.audioEnabled !== false && (
            <button
              onClick={toggleLocalAudio}
              className={`p-1 rounded-lg border backdrop-blur-md transition-all ${
                isAudioMuted
                  ? 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-white'
                  : 'bg-violet-500/20 text-violet-300 border-violet-500/40 hover:bg-violet-500/30'
              }`}
              title={isAudioMuted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {isAudioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Floating Toolbar (reveals on hover) */}
      <div className={`absolute bottom-3 left-3 right-3 flex items-center justify-between z-30 transition-all duration-200 ${isHovered || cropMenuOpen ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 pointer-events-none'}`}>
        <div className="flex items-center gap-2 bg-slate-900/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-700/80 text-[11px] font-mono text-slate-300 shadow-lg">
          <span className="text-cyan-400 uppercase font-semibold">{stream.codec}</span>
          <span>•</span>
          <span>{resolution.width}x{resolution.height}</span>
          {stream.audioEnabled && (
            <>
              <span>•</span>
              <span className="text-violet-400">{stream.audioSource === 'mic' ? 'MIC' : 'AUDIO'}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 bg-slate-900/90 backdrop-blur-md p-1 rounded-xl border border-slate-700/80 shadow-lg">
          {!readOnly && <>
          {/* Crop Profile Selector */}
          <div className="relative">
            <button
              onClick={() => setCropMenuOpen(!cropMenuOpen)}
              className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition-all"
              title="Crop Presets"
            >
              <Crop className="w-4 h-4 text-cyan-400" />
            </button>

            {cropMenuOpen && (
              <div className="absolute bottom-10 right-0 w-48 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-1.5 z-50 text-xs font-medium backdrop-blur-xl">
                <div className="px-3 py-1 text-[10px] text-slate-400 uppercase tracking-wider font-semibold border-b border-slate-800">
                  Quest Crop Profile
                </div>
                {(['quest3', 'quest3s', 'quest2', 'quest_pro', 'full'] as QuestModel[]).map((preset) => (
                  <button
                    key={preset}
                    onClick={() => handleSelectCrop(preset)}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800 text-slate-200 flex items-center justify-between transition-colors"
                  >
                    <span className="capitalize">{preset.replace('_', ' ')}</span>
                    {currentPreset === preset && <Check className="w-3.5 h-3.5 text-cyan-400" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Screenshot */}
          <button
            onClick={handleSnapshot}
            className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition-all"
            title="Screenshot"
          >
            <Camera className="w-4 h-4" />
          </button>

          {/* Restart */}
          <button
            onClick={() => onRestart(streamId)}
            className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition-all"
            title="Restart Stream"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          </>}

          {/* Native Fullscreen */}
          <button
            onClick={() => onEnlarge(stream)}
            className="p-1.5 hover:bg-slate-800 text-cyan-400 hover:text-cyan-300 rounded-lg transition-all"
            title="Fullscreen"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
