import React from 'react';
import { StreamSessionInfo, QuestModel, MockFramePayload } from '../types';
import { PlayerScreenCanvas } from './PlayerScreenCanvas';
import { EmptyState } from './EmptyState';

interface VideoGridProps {
  streams: StreamSessionInfo[];
  onEnlarge: (stream: StreamSessionInfo) => void;
  onRestart: (streamId: string) => void;
  onSetCrop: (streamId: string, preset: QuestModel) => void;
  onScan: () => void;
  onOpenAddModal: () => void;
  onToggleMock: (count?: number) => void;
  subscribeMockFrame?: (streamId: string, cb: (payload: MockFramePayload) => void) => () => void;
  readOnly?: boolean;
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  streams, onEnlarge, onRestart, onSetCrop, onScan, onOpenAddModal, onToggleMock, subscribeMockFrame, readOnly = false,
}) => {
  if (streams.length === 0) {
    if (readOnly) {
      return <main className="casting-stage"><div className="casting-stage-heading"><div><span className="casting-kicker">LIVE HEADSET VIEWS</span><h2>Waiting for a Quest stream...</h2><p>The casting PC must be running and connected to the headset.</p></div></div></main>;
    }
    return <EmptyState onScan={onScan} onOpenAddModal={onOpenAddModal} onToggleMock={onToggleMock} />;
  }

  return (
    <main className="casting-stage">
      <div className="casting-stage-heading">
        <div>
          <span className="casting-kicker">LIVE HEADSET VIEWS</span>
          <h2>{streams.length === 1 ? 'One view, front and center.' : `${streams.length} headsets, one screen.`}</h2>
        </div>
        <span className="casting-stage-hint">Select a view to enlarge it</span>
      </div>
      <section className={`casting-stream-grid ${streams.length === 1 ? 'is-single' : streams.length === 3 || streams.length >= 5 ? 'is-triple' : 'is-dual'}`} aria-label="Live headset views">
        {streams.map((stream) => (
          <div key={stream.id} className="casting-stream-cell">
            <PlayerScreenCanvas
              stream={stream}
              onEnlarge={onEnlarge}
              onRestart={onRestart}
              onSetCrop={onSetCrop}
              subscribeMockFrame={subscribeMockFrame}
              readOnly={readOnly}
            />
          </div>
        ))}
      </section>
    </main>
  );
};
