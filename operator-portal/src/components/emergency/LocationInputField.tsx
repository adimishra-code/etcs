import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, Navigation, X, Search, Loader } from 'lucide-react';
import { usePlacesAutocomplete, PlacePrediction } from '../../hooks/usePlacesAutocomplete';
import { usePortalStore } from '../../store';
import { LocationInput as LocationInputType } from '../../types';
import clsx from 'clsx';

interface Props {
  type: 'start' | 'destination';
  label: string;
  color: string;            // CSS colour string
  letter: 'A' | 'B';
  onCoordinatesSet: (loc: LocationInputType, address: string) => void;
  onClear: () => void;
  currentLocation: LocationInputType | null;
  currentAddress: string;
}

export const LocationInputField: React.FC<Props> = ({
  type, label, color, letter, onCoordinatesSet, onClear, currentLocation, currentAddress,
}) => {
  const { setMapClickMode, mapClickMode } = usePortalStore();
  const [query, setQuery]           = useState('');
  const [predictions, setPredictions] = useState<PlacePrediction[]>([]);
  const [searching, setSearching]   = useState(false);
  const [open, setOpen]             = useState(false);
  const debounceRef                 = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapperRef                  = useRef<HTMLDivElement>(null);

  const handleSelect = useCallback((details: { lat: number; lng: number; formattedAddress: string }) => {
    setQuery(details.formattedAddress);
    setPredictions([]);
    setOpen(false);
    setSearching(false);
    onCoordinatesSet({ lat: details.lat, lng: details.lng }, details.formattedAddress);
  }, [onCoordinatesSet]);

  const { getPredictions, selectPlace } = usePlacesAutocomplete(handleSelect);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleInput = (value: string) => {
    setQuery(value);
    if (!value.trim()) { setPredictions([]); setOpen(false); return; }

    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearching(true);
    debounceRef.current = setTimeout(() => {
      getPredictions(value, (preds) => {
        setPredictions(preds);
        setOpen(preds.length > 0);
        setSearching(false);
      });
    }, 280);
  };

  const handlePickFromMap = () => {
    const mode = type === 'start' ? 'start' : 'destination';
    setMapClickMode(mapClickMode === mode ? 'none' : mode);
  };

  const isPinning = mapClickMode === (type === 'start' ? 'start' : 'destination');
  const hasPin    = currentLocation?.lat !== undefined;
  const Icon      = type === 'start' ? MapPin : Navigation;

  return (
    <div ref={wrapperRef} className="space-y-1.5">
      <label className="label flex items-center gap-2">
        <span
          className="inline-flex w-5 h-5 rounded-full items-center justify-center text-[10px] font-bold"
          style={{ background: color, color: letter === 'A' ? '#0A0E1A' : '#fff' }}
        >
          {letter}
        </span>
        {label}
      </label>

      {hasPin ? (
        /* Pinned coordinate display */
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl border"
          style={{ background: `${color}14`, borderColor: `${color}50` }}
        >
          <Icon size={14} style={{ color }} className="shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-semibold truncate" style={{ color }}>
              {currentAddress || `${currentLocation!.lat!.toFixed(5)}, ${currentLocation!.lng!.toFixed(5)}`}
            </div>
            {currentAddress && (
              <div className="mono text-[9px] mt-0.5" style={{ color: '#4A5670' }}>
                {currentLocation!.lat!.toFixed(5)}, {currentLocation!.lng!.toFixed(5)}
              </div>
            )}
          </div>
          <button
            onClick={() => { onClear(); setQuery(''); }}
            className="shrink-0 hover:opacity-80 transition-opacity"
            style={{ color: '#4A5670' }}
          >
            <X size={13} />
          </button>
        </motion.div>
      ) : (
        /* Search input */
        <div className="relative">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted pointer-events-none" />
              {searching && (
                <Loader size={12} className="absolute right-3 top-1/2 -translate-y-1/2 text-txt-muted animate-spin pointer-events-none" />
              )}
              <input
                className="input pl-8 pr-8"
                placeholder={`Search ${label.toLowerCase()}...`}
                value={query}
                onChange={e => handleInput(e.target.value)}
                onFocus={() => predictions.length > 0 && setOpen(true)}
                autoComplete="off"
              />
            </div>
            {/* Map pin button */}
            <button
              onClick={handlePickFromMap}
              title="Click map to pin"
              className={clsx(
                'flex items-center justify-center w-10 rounded-xl border transition-all duration-150 shrink-0',
                isPinning ? 'border-cyan/40 bg-cyan/10' : 'border-white/[0.08] hover:border-white/20'
              )}
              style={isPinning ? { borderColor: 'rgba(0,229,255,0.4)', background: 'rgba(0,229,255,0.1)' } : {}}
            >
              <Icon size={14} style={{ color: isPinning ? '#00E5FF' : '#8A9BC0' }} />
            </button>
          </div>

          {/* Predictions dropdown */}
          <AnimatePresence>
            {open && predictions.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.12 }}
                className="absolute top-full left-0 right-0 mt-1 z-50 rounded-xl border overflow-hidden"
                style={{ background: '#111827', borderColor: 'rgba(255,255,255,0.08)', boxShadow: '0 8px 32px rgba(0,0,0,0.5)' }}
              >
                {predictions.map((pred, i) => (
                  <button
                    key={pred.placeId}
                    onClick={() => selectPlace(pred.placeId, pred.description)}
                    className={clsx(
                      'w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors',
                      i < predictions.length - 1 ? 'border-b' : '',
                      'hover:bg-white/[0.05]'
                    )}
                    style={{ borderColor: 'rgba(255,255,255,0.05)' }}
                  >
                    <Icon size={12} className="mt-0.5 shrink-0" style={{ color }} />
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium truncate" style={{ color: '#EFF4FF' }}>
                        {pred.mainText}
                      </div>
                      <div className="text-[10px] truncate mt-0.5" style={{ color: '#4A5670' }}>
                        {pred.secondaryText}
                      </div>
                    </div>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};
