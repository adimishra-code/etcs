import React from 'react';
import { PanelGroup, Panel, PanelResizeHandle } from 'react-resizable-panels';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

interface Props {
  mapPanel:    React.ReactNode;
  rightPanel:  React.ReactNode;
  bottomStrip: React.ReactNode;
}

export const ControlRoomLayout: React.FC<Props> = ({ mapPanel, rightPanel, bottomStrip }) => {
  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-void">
      <TopBar />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <div className="flex-1 flex flex-col overflow-hidden">
          <PanelGroup direction="vertical" className="flex-1">
            <Panel defaultSize={72} minSize={45}>
              <PanelGroup direction="horizontal">
                <Panel defaultSize={70} minSize={38}>
                  <div className="h-full relative overflow-hidden">
                    {mapPanel}
                  </div>
                </Panel>

                <PanelResizeHandle className="group relative w-1 bg-transparent hover:bg-white/[0.04] transition-colors cursor-col-resize flex items-center justify-center">
                  <div className="w-px h-full bg-gradient-to-b from-transparent via-white/[0.06] to-transparent group-hover:via-cyan-DEFAULT/20 transition-colors" />
                </PanelResizeHandle>

                <Panel defaultSize={30} minSize={20} maxSize={44}>
                  <div className="h-full bg-abyss border-l border-white/[0.04] overflow-hidden flex flex-col">
                    {rightPanel}
                  </div>
                </Panel>
              </PanelGroup>
            </Panel>

            <PanelResizeHandle className="group relative h-1 bg-transparent hover:bg-white/[0.04] transition-colors cursor-row-resize flex items-center justify-center">
              <div className="h-px w-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent group-hover:via-cyan-DEFAULT/20 transition-colors" />
            </PanelResizeHandle>

            <Panel defaultSize={28} minSize={14} maxSize={45}>
              <div className="h-full bg-abyss border-t border-white/[0.04] overflow-hidden">
                {bottomStrip}
              </div>
            </Panel>
          </PanelGroup>
        </div>
      </div>
    </div>
  );
};
