import React from 'react';
import { Headphones, HeadphoneOff, MonitorPlay, Plus, Search, Settings2, Wifi, WifiOff } from 'lucide-react';
import { StreamSessionInfo } from '../types';

interface HeaderProps {
  streams: StreamSessionInfo[];
  isConnected: boolean;
  isScanning: boolean;
  activeCodec: 'h265' | 'h264';
  audioEnabled: boolean;
  audioSource: 'output' | 'mic';
  onScan: () => void;
  onOpenAddModal: () => void;
  onOpenDrawer: () => void;
  onToggleMock: (count?: number) => void;
  onToggleAudio: (enabled: boolean, source?: 'output' | 'mic') => void;
}

export const Header: React.FC<HeaderProps> = ({
  streams, isConnected, isScanning, activeCodec, audioEnabled, audioSource,
  onScan, onOpenAddModal, onOpenDrawer, onToggleAudio,
}) => (
  <header className="casting-header">
    <div className="casting-brand">
      <img src="/asset/logo.png" alt="CADT" className="casting-logo" />
      <div className="casting-brand-divider" />
      <div>
        <p className="casting-eyebrow">JAKKHO · LIVE VIEW</p>
        <h1>VR Casting</h1>
      </div>
    </div>

    <div className="casting-header-actions">
      <div className={`casting-status ${isConnected ? 'is-online' : 'is-offline'}`} title={isConnected ? 'Casting server connected' : 'Casting server disconnected'}>
        {isConnected ? <Wifi size={16} /> : <WifiOff size={16} />}
        <span>{isConnected ? 'Server ready' : 'Connecting...'}</span>
      </div>
      <div className="casting-count" title={`Video codec: ${activeCodec.toUpperCase()}`}>
        <MonitorPlay size={17} />
        <span>{streams.length} {streams.length === 1 ? 'view' : 'views'}</span>
      </div>
      <button type="button" className="casting-icon-button" onClick={() => onToggleAudio(!audioEnabled)} title={audioEnabled ? `Turn off ${audioSource} audio` : 'Turn on headset audio'} aria-label={audioEnabled ? 'Turn off audio' : 'Turn on audio'}>
        {audioEnabled ? <Headphones size={19} /> : <HeadphoneOff size={19} />}
      </button>
      <button type="button" className="casting-icon-button" onClick={onScan} disabled={isScanning} title="Scan for wireless headsets" aria-label="Scan for wireless headsets">
        <Search size={19} className={isScanning ? 'animate-spin' : ''} />
      </button>
      <button type="button" className="casting-add-button" onClick={onOpenAddModal}>
        <Plus size={19} /><span>Add headset</span>
      </button>
      <button type="button" className="casting-icon-button" onClick={onOpenDrawer} title="Devices and settings" aria-label="Devices and settings">
        <Settings2 size={19} />
      </button>
    </div>
  </header>
);
