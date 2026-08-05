import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, AlertCircle, Crosshair, X } from 'lucide-react';
import { usePortalStore } from '../../store';
import { LocationInputField } from './LocationInputField';
import { LocationInput } from '../../types';

interface Props {
  onNext: () => void;
  onBack: () => void;
}

export const StepLocation: React.FC<Props> = ({ onNext, onBack }) => {
  const {
    startLocation, destination,
    startAddress, destAddress,
    setStartLocation, setDestination,
    setStartAddress, setDestAddress,
    mapClickMode, setMapClickMode,
    selectedVehicleType,
  } = usePortalStore();

  const [error, setError] = useState('');

  const handleNext = () => {
    const hasStart = startLocation?.lat !== undefined && startLocation?.lng !== undefined;
    const hasDest  = destination?.lat !== undefined && destination?.lng !== undefined;

    // Require actual coordinates — raw strings are not allowed (Phase 1: geocoding consistency)
    if (!hasStart) {
      setError(startAddress.trim()
        ? 'Please select a start location from the suggestions list to confirm coordinates'
        : 'Start location is required — search or click the map to pin a point');
      return;
    }
    if (!hasDest) {
      setError(destination && !destAddress.trim()
        ? 'Please select a destination from the suggestions list'
        : 'Destination is required — search or click the map to pin a point');
      return;
    }
    setError('');
    onNext();
  };

  const handleStartSet = (loc: LocationInput, address: string) => {
    setStartLocation(loc);
    setStartAddress(address);
    if (mapClickMode === 'start') setMapClickMode('none');
  };

  const handleDestSet = (loc: LocationInput, address: string) => {
    setDestination(loc);
    setDestAddress(address);
    if (mapClickMode === 'destination') setMapClickMode('none');
  };

  const clearStart = () => {
    setStartLocation(null);
    setStartAddress('');
    if (mapClickMode === 'start') setMapClickMode('none');
  };

  const clearDest = () => {
    setDestination(null);
    setDestAddress('');
    if (mapClickMode === 'destination') setMapClickMode('none');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div>
        <h2 className="text-xl font-bold text-txt-primary">Set Route</h2>
        <p className="text-txt-muted text-sm mt-1">
          Search for locations or click the map to pin start and destination
        </p>
      </div>

      {/* Map click mode banner */}
      {mapClickMode !== 'none' && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl border"
          style={{ background: 'rgba(0,229,255,0.08)', borderColor: 'rgba(0,229,255,0.3)' }}
        >
          <Crosshair size={16} style={{ color: '#00E5FF' }} className="animate-pulse shrink-0" />
          <span className="text-sm font-medium" style={{ color: '#00E5FF' }}>
            {mapClickMode === 'start' ? 'Click the map to set start location' : 'Click the map to set destination'}
          </span>
          <button onClick={() => setMapClickMode('none')} className="ml-auto" style={{ color: '#4A5670' }}>
            <X size={14} />
          </button>
        </motion.div>
      )}

      {/* Start */}
      <LocationInputField
        type="start"
        label="Start Location"
        color="#00E676"
        letter="A"
        onCoordinatesSet={handleStartSet}
        onClear={clearStart}
        currentLocation={startLocation}
        currentAddress={startAddress}
      />

      {/* Destination */}
      <LocationInputField
        type="destination"
        label="Destination"
        color="#FF1744"
        letter="B"
        onCoordinatesSet={handleDestSet}
        onClear={clearDest}
        currentLocation={destination}
        currentAddress={destAddress}
      />

      {/* Validation error */}
      {error && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm border"
          style={{ background: 'rgba(255,23,68,0.08)', borderColor: 'rgba(255,23,68,0.3)', color: '#FF1744' }}
        >
          <AlertCircle size={14} className="shrink-0" />
          {error}
        </motion.div>
      )}

      {/* Vehicle reminder */}
      {selectedVehicleType && (
        <div className="px-3 py-2 rounded-xl text-xs flex items-center gap-2"
          style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', color: '#4A5670' }}>
          <span>Vehicle:</span>
          <span className="font-semibold capitalize" style={{ color: '#8A9BC0' }}>
            {selectedVehicleType.replace('_', ' ')}
          </span>
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-3 pt-1">
        <button onClick={onBack} className="btn btn-outline" style={{ minWidth: 100 }}>
          <ChevronLeft size={16} /> Back
        </button>
        <button onClick={handleNext} className="btn btn-primary flex-1">
          Preview Route →
        </button>
      </div>
    </motion.div>
  );
};
