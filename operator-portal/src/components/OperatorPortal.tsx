import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { OperatorLayout } from './layout/OperatorLayout';
import { OperatorMap }    from './map/OperatorMap';
import { StepVehicle }    from './emergency/StepVehicle';
import { StepLocation }   from './emergency/StepLocation';
import { StepPreview }    from './emergency/StepPreview';
import { ActiveEmergencies } from './emergency/ActiveEmergencies';
import { usePortalStore } from '../store';
import { useSocket }       from '../hooks/useSocket';

// ── Step progress bar ─────────────────────────────────────────────────────────

const STEPS = ['vehicle', 'location', 'preview'] as const;
type WizardOnlyStep = (typeof STEPS)[number];

const StepBar: React.FC<{ current: WizardOnlyStep | 'active' }> = ({ current }) => {
  const idx = current === 'active' ? 3 : STEPS.indexOf(current as WizardOnlyStep);
  const labels = ['Vehicle', 'Route', 'Preview'];

  return (
    <div className="flex items-center gap-0 px-6 pt-5 pb-4">
      {labels.map((label, i) => {
        const done    = i < idx;
        const active  = i === idx;
        return (
          <React.Fragment key={label}>
            <div className="flex flex-col items-center gap-1">
              <div
                className="step-indicator"
                style={
                  done   ? { background: '#00E676', color: '#0A0E1A' } :
                  active ? { background: '#00E5FF', color: '#0A0E1A', boxShadow: '0 0 14px rgba(0,229,255,0.4)' } :
                           { background: 'rgba(255,255,255,0.05)', color: '#4A5670', border: '1px solid rgba(255,255,255,0.08)' }
                }
              >
                {done ? '✓' : i + 1}
              </div>
              <span className="text-[10px] font-medium"
                style={{ color: active ? '#00E5FF' : done ? '#00B35A' : '#4A5670' }}>
                {label}
              </span>
            </div>
            {i < labels.length - 1 && (
              <div className="flex-1 h-px mx-2 mb-4"
                style={{ background: done ? 'rgba(0,230,118,0.4)' : 'rgba(255,255,255,0.06)' }} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

// ── Main portal component ─────────────────────────────────────────────────────

export const OperatorPortal: React.FC = () => {
  useSocket(); // connect realtime

  const { wizardStep, setWizardStep, resetWizard } = usePortalStore();

  const goNext = () => {
    if (wizardStep === 'vehicle')   setWizardStep('location');
    if (wizardStep === 'location')  setWizardStep('preview');
  };
  const goBack = () => {
    if (wizardStep === 'location')  setWizardStep('vehicle');
    if (wizardStep === 'preview')   setWizardStep('location');
  };
  const goActive  = () => setWizardStep('active');
  const goWizard  = () => { resetWizard(); setWizardStep('vehicle'); };

  const isWizard = wizardStep !== 'active';

  const leftPanel = (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Step bar — only during wizard */}
      {isWizard && (
        <StepBar current={wizardStep as WizardOnlyStep} />
      )}

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto">
        <AnimatePresence mode="wait">
          {wizardStep === 'vehicle' && (
            <motion.div key="vehicle"
              initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18 }}
              className="px-6 pb-6"
            >
              <StepVehicle onNext={goNext} />
            </motion.div>
          )}

          {wizardStep === 'location' && (
            <motion.div key="location"
              initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18 }}
              className="px-6 pb-6"
            >
              <StepLocation onNext={goNext} onBack={goBack} />
            </motion.div>
          )}

          {wizardStep === 'preview' && (
            <motion.div key="preview"
              initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18 }}
              className="px-6 pb-6 pt-2"
            >
              <StepPreview onBack={goBack} onActive={goActive} />
            </motion.div>
          )}

          {wizardStep === 'active' && (
            <motion.div key="active"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              transition={{ duration: 0.2 }}
              className="h-full"
            >
              <ActiveEmergencies onNewEmergency={goWizard} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  return (
    <OperatorLayout
      left={leftPanel}
      right={<OperatorMap />}
    />
  );
};
