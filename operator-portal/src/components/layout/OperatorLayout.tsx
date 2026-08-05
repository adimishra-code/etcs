import React from 'react';
import { NavBar } from './NavBar';

interface Props {
  left:  React.ReactNode;
  right: React.ReactNode;
}

export const OperatorLayout: React.FC<Props> = ({ left, right }) => (
  <div className="flex flex-col h-screen overflow-hidden" style={{ background: '#0A0E1A' }}>
    <NavBar />
    <div className="flex flex-1 overflow-hidden">
      {/* Left panel — wizard / active emergencies */}
      <div
        className="flex flex-col overflow-hidden shrink-0"
        style={{
          width: 420,
          borderRight: '1px solid rgba(255,255,255,0.06)',
          background: '#0D1219',
        }}
      >
        {left}
      </div>

      {/* Right — full-height map */}
      <div className="flex-1 relative overflow-hidden">
        {right}
      </div>
    </div>
  </div>
);
