import React from 'react';
import { motion } from 'framer-motion';
import { usePortalStore } from '../../store';
import { VehicleType } from '../../types';
import clsx from 'clsx';

const TYPES: Array<{
  id: VehicleType; label: string; desc: string; emoji: string;
  color: string; border: string; bg: string; priority: string;
}> = [
  { id: 'ambulance',  label: 'Ambulance',  desc: 'Medical emergency',       emoji: '🚑', color: '#FF1744', border: 'rgba(255,23,68,0.35)',    bg: 'rgba(255,23,68,0.08)',    priority: 'PRIORITY 1' },
  { id: 'fire_truck', label: 'Fire Unit',   desc: 'Fire & rescue',           emoji: '🚒', color: '#FFAB00', border: 'rgba(255,171,0,0.35)',   bg: 'rgba(255,171,0,0.08)',    priority: 'PRIORITY 2' },
  { id: 'police',     label: 'Police',      desc: 'Law enforcement',         emoji: '🚓', color: '#448AFF', border: 'rgba(68,138,255,0.35)',  bg: 'rgba(68,138,255,0.08)',   priority: 'PRIORITY 3' },
  { id: 'command',    label: 'Command',     desc: 'Incident command vehicle', emoji: '🚐', color: '#D500F9', border: 'rgba(213,0,249,0.35)',  bg: 'rgba(213,0,249,0.08)',    priority: 'PRIORITY 4' },
];

interface Props { onNext: () => void; }

export const StepVehicle: React.FC<Props> = ({ onNext }) => {
  const { selectedVehicleType, setSelectedVehicleType } = usePortalStore();

  const handleSelect = (id: VehicleType) => {
    setSelectedVehicleType(id);
  };

  const handleNext = () => {
    if (selectedVehicleType) onNext();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div>
        <h2 className="text-xl font-bold text-txt-primary">Select Vehicle Type</h2>
        <p className="text-txt-muted text-sm mt-1">Choose the emergency vehicle to dispatch</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {TYPES.map(t => {
          const isSelected = selectedVehicleType === t.id;
          return (
            <motion.button
              key={t.id}
              onClick={() => handleSelect(t.id)}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              className="relative text-left p-5 rounded-xl border-2 transition-all duration-150 overflow-hidden"
              style={{
                background: isSelected ? t.bg : 'rgba(26,34,53,0.8)',
                borderColor: isSelected ? t.color : 'rgba(255,255,255,0.06)',
                boxShadow: isSelected ? `0 0 20px ${t.color}30` : 'none',
              }}
            >
              {isSelected && (
                <motion.div
                  layoutId="vehicleSelected"
                  className="absolute inset-0 opacity-10"
                  style={{ background: t.color }}
                />
              )}
              <div className="relative z-10">
                <div className="text-3xl mb-3">{t.emoji}</div>
                <div className="font-semibold text-txt-primary mb-0.5">{t.label}</div>
                <div className="text-xs text-txt-muted mb-3">{t.desc}</div>
                <span className="chip text-[10px]"
                  style={{ borderColor: t.border, color: t.color, background: t.bg }}>
                  {t.priority}
                </span>
              </div>
            </motion.button>
          );
        })}
      </div>

      <button
        onClick={handleNext}
        disabled={!selectedVehicleType}
        className="btn btn-primary w-full"
        style={{ padding: '13px', fontSize: '15px' }}
      >
        Continue →
      </button>
    </motion.div>
  );
};
