import React from 'react';
import { ArrowRight, Glasses, Plus, Radio, Sparkles, Wifi } from 'lucide-react';

interface EmptyStateProps {
  onScan: () => void;
  onOpenAddModal: () => void;
  onToggleMock: (count?: number) => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ onScan, onOpenAddModal, onToggleMock }) => (
  <main className="casting-empty">
    <div className="casting-intro">
      <span className="casting-kicker"><Radio size={15} /> CASTING STATION</span>
      <h2>See every headset<br /><em>in one place.</em></h2>
      <p>The view inside each Quest appears here as soon as it connects. Add more headsets to build a shared showcase screen.</p>
      <div className="casting-intro-actions">
        <button type="button" className="casting-primary-button" onClick={onOpenAddModal}><Plus size={18} /> Connect a headset <ArrowRight size={17} /></button>
        <button type="button" className="casting-secondary-button" onClick={onScan}><Wifi size={18} /> Scan Wi-Fi</button>
      </div>
      <p className="casting-setup-note">Already connected by USB? Keep the headset awake and accept its debugging prompt.</p>
    </div>

    <div className="casting-preview" aria-label="Waiting for a headset stream">
      <div className="casting-preview-screen">
        <div className="casting-preview-orbit"><Glasses size={58} strokeWidth={1.45} /></div>
        <strong>Waiting for a headset</strong>
        <span>Your live view will appear here</span>
      </div>
      <div className="casting-preview-caption"><span className="casting-preview-dot" /> LIVE HEADSET VIEW <span>01 / 08</span></div>
    </div>

    <div className="casting-empty-footer">
      <span><span className="casting-step">01</span> Connect Quest by USB or wireless ADB</span>
      <span><span className="casting-step">02</span> Put on the headset and open your experience</span>
      <button type="button" onClick={() => onToggleMock(2)}><Sparkles size={16} /> Preview layout with demo views</button>
    </div>
  </main>
);
