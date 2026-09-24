import React, { useState } from 'react';
import { useVideoStreams } from './hooks/useVideoStreams';
import { Header } from './components/Header';
import { VideoGrid } from './components/VideoGrid';
import { DeviceDrawer } from './components/DeviceDrawer';
import { AddDeviceModal } from './components/AddDeviceModal';
import { StreamSessionInfo, QuestModel } from './types';

export function App() {
  const isViewer = window.location.pathname.startsWith('/watch');
  const {
    streams,
    devices,
    stats,
    isScanning,
    activeCodec,
    audioEnabled,
    audioSource,
    isConnected,
    connectDevice,
    pairDevice,
    enableWireless,
    disconnectDevice,
    scanNetwork,
    restartStream,
    setCrop,
    toggleAudio,
    toggleMock,
    subscribeMockFrame,
  } = useVideoStreams();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);

  // Native Fullscreen API to avoid duplicating video streams
  const handleEnlarge = (stream: StreamSessionInfo) => {
    const tileElement = document.getElementById(`player-tile-${stream.id}`);
    if (tileElement) {
      if (!document.fullscreenElement) {
        tileElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    }
  };

  const handleSetCrop = (streamId: string, preset: QuestModel) => {
    setCrop(streamId, preset);
  };

  if (isViewer) {
    return (
      <div className="casting-shell">
        <header className="casting-header">
          <div className="casting-brand">
            <img src="/asset/logo.png" alt="CADT" className="casting-logo" />
            <div className="casting-brand-divider" />
            <div><p className="casting-eyebrow">JAKKHO · LIVE VIEW</p><h1>VR Casting</h1></div>
          </div>
          <div className="casting-header-actions">
            <div className={`casting-status ${isConnected ? 'is-online' : 'is-offline'}`}><span>{isConnected ? 'Live connection' : 'Connecting...'}</span></div>
            <div className="casting-count"><span>{streams.length} {streams.length === 1 ? 'view' : 'views'}</span></div>
          </div>
        </header>
        {!window.isSecureContext && <div role="alert" className="m-4 rounded-xl bg-rose-900 p-4 text-white">Open the HTTPS audience link to play video on this device.</div>}
        <VideoGrid
          streams={streams}
          onEnlarge={handleEnlarge}
          onRestart={restartStream}
          onSetCrop={handleSetCrop}
          onScan={() => {}}
          onOpenAddModal={() => {}}
          onToggleMock={() => {}}
          subscribeMockFrame={subscribeMockFrame}
          readOnly
        />
      </div>
    );
  }

  return (
    <div className="casting-shell">
      <Header
        streams={streams}
        isConnected={isConnected}
        isScanning={isScanning}
        activeCodec={activeCodec}
        audioEnabled={audioEnabled}
        audioSource={audioSource}
        onScan={() => scanNetwork()}
        onOpenAddModal={() => setAddModalOpen(true)}
        onOpenDrawer={() => setDrawerOpen(true)}
        onToggleMock={toggleMock}
        onToggleAudio={toggleAudio}
      />

      <VideoGrid
        streams={streams}
        onEnlarge={handleEnlarge}
        onRestart={restartStream}
        onSetCrop={handleSetCrop}
        onScan={() => scanNetwork()}
        onOpenAddModal={() => setAddModalOpen(true)}
        onToggleMock={toggleMock}
        subscribeMockFrame={subscribeMockFrame}
      />

      <DeviceDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        devices={devices}
        streams={streams}
        isScanning={isScanning}
        activeCodec={activeCodec}
        audioEnabled={audioEnabled}
        audioSource={audioSource}
        onScan={() => scanNetwork()}
        onConnectIp={connectDevice}
        onEnableWireless={enableWireless}
        onDisconnectDevice={disconnectDevice}
        onRestartStream={restartStream}
        onToggleMock={toggleMock}
        onToggleAudio={toggleAudio}
      />

      <AddDeviceModal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onConnect={connectDevice}
        onPair={pairDevice}
      />
    </div>
  );
}

export default App;
