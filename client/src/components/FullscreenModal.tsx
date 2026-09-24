import React, { useEffect } from 'react';
import { X, Maximize2, Crop, Camera, RefreshCw } from 'lucide-react';
import { StreamSessionInfo, QuestModel, MockFramePayload } from '../types';
import { PlayerScreenCanvas } from './PlayerScreenCanvas';

interface FullscreenModalProps {
  stream: StreamSessionInfo | null;
  onClose: () => void;
  onRestart: (streamId: string) => void;
  onSetCrop: (streamId: string, preset: QuestModel) => void;
  subscribeMockFrame?: (streamId: string, cb: (payload: MockFramePayload) => void) => () => void;
}

export const FullscreenModal: React.FC<FullscreenModalProps> = ({
  stream,
  onClose,
  onRestart,
  onSetCrop,
  subscribeMockFrame,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!stream) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-xl flex flex-col items-center justify-center p-4 md:p-8 animate-fadeIn">
      {/* Top Bar with Title and Close */}
      <div className="w-full max-w-6xl flex items-center justify-between mb-3 text-slate-200">
        <div className="flex items-center gap-3">
          <span className="font-mono font-bold text-cyan-400 text-sm bg-cyan-500/10 border border-cyan-500/20 px-3 py-1 rounded-lg">
            {stream.id}
          </span>
          <span className="text-base font-bold text-white">{stream.model}</span>
          <span className="text-xs bg-slate-800 border border-slate-700 px-2 py-0.5 rounded text-slate-400 font-mono">
            {stream.codec.toUpperCase()} Hardware Decoded
          </span>
        </div>

        <button
          onClick={onClose}
          className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl border border-slate-700 transition-all shadow-md active:scale-95"
          title="Close Fullscreen (Esc)"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Enlarged Video Canvas */}
      <div className="w-full max-w-5xl h-[calc(100vh-120px)] flex items-center justify-center">
        <PlayerScreenCanvas
          stream={stream}
          onEnlarge={() => {}}
          onRestart={onRestart}
          onSetCrop={onSetCrop}
          subscribeMockFrame={subscribeMockFrame}
          isEnlarged={true}
        />
      </div>
    </div>
  );
};
