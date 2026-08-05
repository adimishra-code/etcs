import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Loader } from '@googlemaps/js-api-loader';
import { motion, AnimatePresence } from 'framer-motion';
import { useStore, useActiveVehicles } from '../../store';
import { Vehicle } from '../../types';
import { Navigation, Layers, ZoomIn, ZoomOut, Crosshair, Radar } from 'lucide-react';
import { CorridorStatusBar } from './CorridorOverlay';
import clsx from 'clsx';

const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY ?? '';

const DARK_MAP_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry',                                   stylers: [{ color: '#060810' }] },
  { elementType: 'labels.text.fill',                           stylers: [{ color: '#4A5670' }] },
  { elementType: 'labels.text.stroke',                         stylers: [{ color: '#03050A' }] },
  { featureType: 'administrative',        elementType: 'geometry',             stylers: [{ color: '#111826' }] },
  { featureType: 'administrative.country',elementType: 'labels.text.fill',     stylers: [{ color: '#2A3450' }] },
  { featureType: 'administrative.locality',elementType:'labels.text.fill',     stylers: [{ color: '#3A4A68' }] },
  { featureType: 'road',                  elementType: 'geometry',             stylers: [{ color: '#16202E' }] },
  { featureType: 'road',                  elementType: 'geometry.stroke',      stylers: [{ color: '#0D1320' }] },
  { featureType: 'road',                  elementType: 'labels.text.fill',     stylers: [{ color: '#3A4A68' }] },
  { featureType: 'road.highway',          elementType: 'geometry',             stylers: [{ color: '#1E2E48' }] },
  { featureType: 'road.highway',          elementType: 'geometry.stroke',      stylers: [{ color: '#152236' }] },
  { featureType: 'road.highway',          elementType: 'labels.text.fill',     stylers: [{ color: '#4A5F88' }] },
  { featureType: 'road.arterial',         elementType: 'geometry',             stylers: [{ color: '#152030' }] },
  { featureType: 'water',                 elementType: 'geometry',             stylers: [{ color: '#040608' }] },
  { featureType: 'water',                 elementType: 'labels.text.fill',     stylers: [{ color: '#1A2540' }] },
  { featureType: 'poi',                   elementType: 'geometry',             stylers: [{ color: '#080C14' }] },
  { featureType: 'poi',                   elementType: 'labels.text.fill',     stylers: [{ color: '#2A3550' }] },
  { featureType: 'poi.park',              elementType: 'geometry',             stylers: [{ color: '#060E0A' }] },
  { featureType: 'poi.park',              elementType: 'labels.text.fill',     stylers: [{ color: '#1A3024' }] },
  { featureType: 'transit',               elementType: 'geometry',             stylers: [{ color: '#0D1320' }] },
  { featureType: 'transit.station',       elementType: 'labels.text.fill',     stylers: [{ color: '#3A4A68' }] },
  { featureType: 'landscape',             elementType: 'geometry',             stylers: [{ color: '#070A12' }] },
  { featureType: 'landscape.man_made',    elementType: 'geometry.stroke',      stylers: [{ color: '#111826' }] },
  { featureType: 'landscape.natural',     elementType: 'geometry',             stylers: [{ color: '#050810' }] },
];

function createVehicleMarkerSVG(type: string, heading: number, isSelected: boolean): string {
  const cfg: Record<string, { fill: string; ring: string; glow: string }> = {
    ambulance:  { fill: '#FF1744', ring: '#FF5370', glow: '#FF174466' },
    fire_truck: { fill: '#FF6D00', ring: '#FF9800', glow: '#FF6D0066' },
    police:     { fill: '#2979FF', ring: '#448AFF', glow: '#2979FF66' },
    command:    { fill: '#AA00FF', ring: '#D500F9', glow: '#AA00FF66' },
  };
  const { fill, ring, glow } = cfg[type] ?? cfg.ambulance;
  const s = isSelected ? 42 : 32;
  const r = s / 2;
  const innerR = r - 5;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <filter id="g" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="${isSelected ? 4 : 3}" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <radialGradient id="rg" cx="40%" cy="35%">
      <stop offset="0%" stop-color="${ring}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${fill}" stop-opacity="1"/>
    </radialGradient>
  </defs>
  <g transform="rotate(${heading},${r},${r})">
    <circle cx="${r}" cy="${r}" r="${r-1}" fill="${glow}" filter="url(#g)" opacity="${isSelected?'0.7':'0.5'}"/>
    <circle cx="${r}" cy="${r}" r="${innerR}" fill="url(#rg)"/>
    <circle cx="${r}" cy="${r}" r="${innerR}" fill="none" stroke="${ring}" stroke-width="${isSelected?'1.5':'1'}" opacity="0.6"/>
    <polygon points="${r},${r-innerR+2} ${r+5},${r+3} ${r-5},${r+3}" fill="white" opacity="0.95"/>
    <circle cx="${r}" cy="${r}" r="2.5" fill="white" opacity="0.85"/>
    ${isSelected ? `<circle cx="${r}" cy="${r}" r="${r-2}" fill="none" stroke="${ring}" stroke-width="1" opacity="0.4" stroke-dasharray="3 2"/>` : ''}
  </g>
</svg>`)}`;
}

function decodePolyline(encoded: string): google.maps.LatLngLiteral[] {
  const pts: google.maps.LatLngLiteral[] = [];
  let idx = 0, lat = 0, lng = 0;
  while (idx < encoded.length) {
    let b, shift = 0, result = 0;
    do { b = encoded.charCodeAt(idx++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0; result = 0;
    do { b = encoded.charCodeAt(idx++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    pts.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return pts;
}

const MapControl: React.FC<{ onClick: () => void; title?: string; active?: boolean; children: React.ReactNode }> = ({ onClick, title, active, children }) => (
  <button
    onClick={onClick}
    title={title}
    className={clsx(
      'w-8 h-8 rounded-lg glass-4 flex items-center justify-center transition-all duration-120',
      active
        ? 'text-cyan-DEFAULT border-glow-cyan'
        : 'text-text-muted hover:text-text-primary hover:border-white/10'
    )}
  >
    {children}
  </button>
);

export const LiveMap: React.FC = () => {
  const mapRef         = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const markersRef     = useRef<Map<string, google.maps.Marker>>(new Map());
  const polylinesRef   = useRef<Map<string, google.maps.Polyline>>(new Map());
  const corridorRef    = useRef<Map<string, google.maps.Polyline>>(new Map());
  const infoWindowRef  = useRef<google.maps.InfoWindow | null>(null);
  const [mapLoaded, setMapLoaded]       = useState(false);
  const [trafficVisible, setTrafficVisible] = useState(false);
  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);

  const {
    vehicles, routes, corridors,
    mapCenter, mapZoom, selectedVehicleId,
    selectVehicle, setMapCenter,
    mapClickMode, setPendingStart, setPendingDestination,
  } = useStore();
  const activeVehicles = useActiveVehicles();

  useEffect(() => {
    if (!MAPS_KEY) return;
    const loader = new Loader({ apiKey: MAPS_KEY, version: 'weekly' });
    loader.load().then(() => {
      if (!mapRef.current) return;
      const map = new google.maps.Map(mapRef.current, {
        center: mapCenter, zoom: mapZoom,
        styles: DARK_MAP_STYLE,
        disableDefaultUI: true,
        gestureHandling: 'greedy',
        mapTypeId: 'roadmap',
        backgroundColor: '#03050A',
        clickableIcons: false,
      });
      mapInstanceRef.current = map;
      trafficLayerRef.current = new google.maps.TrafficLayer();
      infoWindowRef.current = new google.maps.InfoWindow();

      map.addListener('click', (e: google.maps.MapMouseEvent) => {
        if (!e.latLng) return;
        const { lat, lng } = e.latLng.toJSON();
        const mode = useStore.getState().mapClickMode;
        if (mode === 'select_start') {
          setPendingStart({ lat, lng });
          useStore.getState().setMapClickMode('select_destination');
        } else if (mode === 'select_destination') {
          setPendingDestination({ lat, lng });
          useStore.getState().setMapClickMode('none');
        }
      });
      setMapLoaded(true);
    }).catch(console.error);
  }, []);

  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded) return;
    mapInstanceRef.current.panTo(mapCenter);
  }, [mapCenter, mapLoaded]);

  useEffect(() => {
    if (!trafficLayerRef.current || !mapInstanceRef.current) return;
    trafficLayerRef.current.setMap(trafficVisible ? mapInstanceRef.current : null);
  }, [trafficVisible]);

  const animateMarker = useCallback((marker: google.maps.Marker, from: google.maps.LatLngLiteral, to: google.maps.LatLngLiteral) => {
    const frames = 24;
    let step = 0;
    const ease = (t: number) => t < 0.5 ? 2*t*t : -1+(4-2*t)*t;
    const id = setInterval(() => {
      step++;
      const p = ease(step / frames);
      marker.setPosition({ lat: from.lat + (to.lat - from.lat) * p, lng: from.lng + (to.lng - from.lng) * p });
      if (step >= frames) clearInterval(id);
    }, 16);
  }, []);

  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded) return;
    const map = mapInstanceRef.current;

    markersRef.current.forEach((marker, id) => {
      if (!vehicles.has(id)) { marker.setMap(null); markersRef.current.delete(id); }
    });

    vehicles.forEach(vehicle => {
      if (!vehicle.livePosition) return;
      const pos = { lat: vehicle.livePosition.lat, lng: vehicle.livePosition.lng };
      const isSelected = vehicle.id === selectedVehicleId;
      let marker = markersRef.current.get(vehicle.id);

      if (!marker) {
        marker = new google.maps.Marker({
          position: pos, map,
          icon: { url: createVehicleMarkerSVG(vehicle.vehicleType, vehicle.livePosition.heading, isSelected), anchor: new google.maps.Point(isSelected ? 21 : 16, isSelected ? 21 : 16) },
          title: `${vehicle.callSign}`, optimized: false, zIndex: isSelected ? 200 : 100,
        });
        marker.addListener('click', () => {
          selectVehicle(vehicle.id);
          if (infoWindowRef.current && mapInstanceRef.current) {
            const content = `<div style="font-family:'JetBrains Mono',monospace;color:#EFF4FF;padding:12px 14px;min-width:160px">
              <div style="color:#00E5FF;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:8px;border-bottom:1px solid rgba(0,229,255,0.15);padding-bottom:6px">${vehicle.callSign}</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
                <div><div style="color:#4A5670;font-size:9px;text-transform:uppercase;letter-spacing:0.08em">ETA</div><div style="color:#00E676;font-size:14px;font-weight:700">${vehicle.etaSeconds ? Math.round(vehicle.etaSeconds/60)+'m' : '—'}</div></div>
                <div><div style="color:#4A5670;font-size:9px;text-transform:uppercase;letter-spacing:0.08em">Speed</div><div style="color:#FFAB00;font-size:14px;font-weight:700">${Math.round(vehicle.currentSpeed??0)}<span style="font-size:9px;font-weight:400"> km/h</span></div></div>
              </div>
              ${vehicle.destination ? `<div style="color:#4A5670;font-size:10px;margin-top:8px;border-top:1px solid rgba(255,255,255,0.05);padding-top:6px">${vehicle.destination}</div>` : ''}
            </div>`;
            infoWindowRef.current.setContent(content);
            infoWindowRef.current.open(map, marker);
          }
        });
        markersRef.current.set(vehicle.id, marker);
      } else {
        const currentPos = marker.getPosition();
        if (currentPos) animateMarker(marker, currentPos.toJSON(), pos);
        else marker.setPosition(pos);
        marker.setIcon({ url: createVehicleMarkerSVG(vehicle.vehicleType, vehicle.livePosition.heading, isSelected), anchor: new google.maps.Point(isSelected ? 21 : 16, isSelected ? 21 : 16) });
        marker.setZIndex(isSelected ? 200 : 100);
      }
    });
  }, [vehicles, selectedVehicleId, mapLoaded, animateMarker, selectVehicle]);

  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded) return;
    polylinesRef.current.forEach(p => p.setMap(null));
    polylinesRef.current.clear();

    routes.forEach(route => {
      if (!route.encodedPolyline) return;
      const path = decodePolyline(route.encodedPolyline);

      // Outer glow layer
      const glow = new google.maps.Polyline({
        path, geodesic: true,
        strokeColor: '#00E5FF', strokeOpacity: 0.12, strokeWeight: 12,
        map: mapInstanceRef.current!, zIndex: 8,
      });
      // Main route line
      const line = new google.maps.Polyline({
        path, geodesic: true,
        strokeColor: '#00E5FF', strokeOpacity: 0.85, strokeWeight: 2.5,
        map: mapInstanceRef.current!, zIndex: 10,
        icons: [{
          icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 2.5, strokeColor: '#00E5FF', fillColor: '#00E5FF', fillOpacity: 0.9 },
          offset: '40%', repeat: '140px',
        }],
      });
      polylinesRef.current.set(`glow-${route.id}`, glow);
      polylinesRef.current.set(route.id, line);
    });
  }, [routes, mapLoaded]);

  useEffect(() => {
    if (!mapInstanceRef.current || !mapLoaded) return;
    corridorRef.current.forEach(p => p.setMap(null));
    corridorRef.current.clear();

    corridors.forEach(corridor => {
      if (corridor.status !== 'active') return;
      const vehicle = vehicles.get(corridor.vehicleId);
      const route = vehicle?.routeId ? routes.get(vehicle.routeId) : null;
      if (!route?.encodedPolyline) return;
      const path = decodePolyline(route.encodedPolyline);

      // Wide ambient glow
      new google.maps.Polyline({ path, geodesic: true, strokeColor: '#00E676', strokeOpacity: 0.07, strokeWeight: 28, map: mapInstanceRef.current!, zIndex: 4 });
      // Mid glow
      new google.maps.Polyline({ path, geodesic: true, strokeColor: '#00E676', strokeOpacity: 0.18, strokeWeight: 14, map: mapInstanceRef.current!, zIndex: 5 });
      // Core corridor line
      const core = new google.maps.Polyline({
        path, geodesic: true, strokeColor: '#00E676', strokeOpacity: 0.9, strokeWeight: 3,
        map: mapInstanceRef.current!, zIndex: 7,
        icons: [
          { icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.7, scale: 5, strokeColor: '#69FF47' }, offset: '0', repeat: '18px' },
          { icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 3, strokeColor: '#69FF47', fillColor: '#69FF47', fillOpacity: 0.9 }, offset: '60%', repeat: '200px' },
        ],
      });
      corridorRef.current.set(corridor.id, core);
    });
  }, [corridors, routes, vehicles, mapLoaded]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-void">
      <div ref={mapRef} className="w-full h-full" />

      {/* Scan overlay */}
      {mapLoaded && <div className="scan-overlay" />}

      {/* Vignette */}
      <div className="absolute inset-0 pointer-events-none"
        style={{ background: 'radial-gradient(ellipse at center, transparent 60%, rgba(3,5,10,0.45) 100%)' }} />

      {/* Loading */}
      {!mapLoaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-void z-20">
          <div className="flex flex-col items-center gap-5">
            <div className="relative w-16 h-16">
              <div className="absolute inset-0 rounded-full border border-cyan-DEFAULT/20" />
              <div className="absolute inset-0 rounded-full border-t-2 border-cyan-DEFAULT animate-spin" />
              <div className="absolute inset-3 rounded-full border border-cyan-DEFAULT/10" />
              <Radar size={20} className="absolute inset-0 m-auto text-cyan-DEFAULT" />
            </div>
            <div className="text-center">
              <p className="telemetry text-[11px] font-bold tracking-[0.2em] uppercase text-cyan-DEFAULT mb-1">Initializing tactical map</p>
              <p className="text-[10px] text-text-muted">Loading satellite feed...</p>
            </div>
          </div>
        </div>
      )}

      {/* Map click mode banner */}
      <AnimatePresence>
        {mapClickMode !== 'none' && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="absolute top-4 left-1/2 -translate-x-1/2 z-10"
          >
            <div className="glass-2 px-4 py-2 rounded-full border-glow-cyan flex items-center gap-2.5 shadow-glow-cyan">
              <Crosshair size={13} className="text-cyan-DEFAULT animate-pulse" />
              <span className="text-[12px] font-semibold text-cyan-DEFAULT">
                {mapClickMode === 'select_start' ? 'Click map to set start location' : 'Click map to set destination'}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active units badge */}
      <div className="absolute top-4 left-4 z-10">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="glass-2 px-3 py-2 rounded-xl flex items-center gap-2.5 border border-white/[0.05]"
        >
          <span className="status-dot live bg-green-DEFAULT" style={{ color: '#00E676' }} />
          <span className="telemetry text-[11px] text-text-secondary">
            <span className="text-green-DEFAULT font-bold">{activeVehicles.length}</span>
            <span className="ml-1.5 text-text-muted">active units</span>
          </span>
          {corridors.size > 0 && (
            <>
              <div className="sep-v h-3" />
              <span className="status-dot live bg-cyan-DEFAULT" style={{ color: '#00E5FF' }} />
              <span className="telemetry text-[11px]">
                <span className="text-cyan-DEFAULT font-bold">{corridors.size}</span>
                <span className="ml-1 text-text-muted">corridors</span>
              </span>
            </>
          )}
        </motion.div>
      </div>

      {/* Map controls */}
      <div className="absolute bottom-6 right-4 z-10 flex flex-col gap-1.5">
        <MapControl onClick={() => setTrafficVisible(!trafficVisible)} title="Traffic Layer" active={trafficVisible}>
          <Layers size={13} />
        </MapControl>
        <MapControl onClick={() => mapInstanceRef.current?.setZoom((mapInstanceRef.current.getZoom()??13)+1)} title="Zoom in">
          <ZoomIn size={13} />
        </MapControl>
        <MapControl onClick={() => mapInstanceRef.current?.setZoom((mapInstanceRef.current.getZoom()??13)-1)} title="Zoom out">
          <ZoomOut size={13} />
        </MapControl>
        {activeVehicles.length > 0 && (
          <MapControl
            onClick={() => { const v = activeVehicles[0]; if (v?.livePosition) setMapCenter({ lat: v.livePosition.lat, lng: v.livePosition.lng }); }}
            title="Track primary unit"
            active={false}
          >
            <Navigation size={13} className="text-cyan-DEFAULT" />
          </MapControl>
        )}
      </div>

      <CorridorStatusBar />
    </div>
  );
};
