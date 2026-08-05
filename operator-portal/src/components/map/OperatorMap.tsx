/**
 * OperatorMap.tsx
 *
 * Google Maps component for the operator portal.
 * Responsibilities:
 *   - Render a dark-styled map as the visual foundation
 *   - Listen to mapClickMode in the store and translate map clicks into
 *     startLocation / destination coordinates
 *   - Show pinned A/B markers for start and destination
 *   - Draw the preview route polyline when previewResult is available
 *   - Draw active emergency vehicle markers with live position updates
 *   - Animate vehicle markers smoothly between GPS pings
 *   - Show info windows for selected vehicles
 */

import React, { useEffect, useRef, useCallback } from 'react';
import { Loader } from '@googlemaps/js-api-loader';
import { usePortalStore } from '../../store';
import { ActiveEmergency } from '../../types';
import { Navigation2, Layers } from 'lucide-react';
import { useState } from 'react';

// ─── Map style — deep dark theme ─────────────────────────────────────────────

const DARK_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry',                                       stylers: [{ color: '#060810' }] },
  { elementType: 'labels.text.fill',                               stylers: [{ color: '#4A5670' }] },
  { elementType: 'labels.text.stroke',                             stylers: [{ color: '#03050A' }] },
  { featureType: 'administrative',        elementType: 'geometry', stylers: [{ color: '#111826' }] },
  { featureType: 'road',                  elementType: 'geometry', stylers: [{ color: '#16202E' }] },
  { featureType: 'road',                  elementType: 'geometry.stroke', stylers: [{ color: '#0D1320' }] },
  { featureType: 'road',                  elementType: 'labels.text.fill', stylers: [{ color: '#3A4A68' }] },
  { featureType: 'road.highway',          elementType: 'geometry', stylers: [{ color: '#1E2E48' }] },
  { featureType: 'road.highway',          elementType: 'geometry.stroke', stylers: [{ color: '#152236' }] },
  { featureType: 'road.highway',          elementType: 'labels.text.fill', stylers: [{ color: '#4A5F88' }] },
  { featureType: 'water',                 elementType: 'geometry', stylers: [{ color: '#040608' }] },
  { featureType: 'water',                 elementType: 'labels.text.fill', stylers: [{ color: '#1A2540' }] },
  { featureType: 'poi',                   elementType: 'geometry', stylers: [{ color: '#080C14' }] },
  { featureType: 'poi',                   elementType: 'labels',   stylers: [{ visibility: 'off' }] },
  { featureType: 'transit',               elementType: 'geometry', stylers: [{ color: '#0D1320' }] },
  { featureType: 'landscape',             elementType: 'geometry', stylers: [{ color: '#070A12' }] },
];

// ─── Marker SVG factories ─────────────────────────────────────────────────────

function makeLetterMarker(letter: 'A' | 'B', color: string): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`
    <svg width="36" height="44" viewBox="0 0 36 44" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="glow">
          <feGaussianBlur stdDeviation="2.5" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
      <path d="M18 0C10.268 0 4 6.268 4 14c0 10.5 14 30 14 30S32 24.5 32 14C32 6.268 25.732 0 18 0z"
        fill="${color}" filter="url(#glow)" opacity="0.9"/>
      <circle cx="18" cy="14" r="9" fill="rgba(0,0,0,0.35)"/>
      <text x="18" y="19" text-anchor="middle" font-family="Inter, sans-serif"
        font-size="11" font-weight="700" fill="white">${letter}</text>
    </svg>
  `)}`;
}

function makeVehicleMarker(type: string, heading: number): string {
  const colors: Record<string, string> = {
    ambulance:  '#FF1744',
    fire_truck: '#FF6D00',
    police:     '#448AFF',
    command:    '#AA00FF',
  };
  const color = colors[type] ?? '#00E5FF';
  const r = 16;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`
    <svg width="${r * 2}" height="${r * 2}" viewBox="0 0 ${r * 2} ${r * 2}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="g"><feGaussianBlur stdDeviation="2.5" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <radialGradient id="rg" cx="38%" cy="32%">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.95"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.75"/>
        </radialGradient>
      </defs>
      <g transform="rotate(${heading},${r},${r})">
        <circle cx="${r}" cy="${r}" r="${r - 1}" fill="${color}" opacity="0.25" filter="url(#g)"/>
        <circle cx="${r}" cy="${r}" r="${r - 4}" fill="url(#rg)"/>
        <polygon points="${r},${r - 9} ${r + 5},${r + 3} ${r - 5},${r + 3}"
          fill="white" opacity="0.9"/>
        <circle cx="${r}" cy="${r}" r="2" fill="white" opacity="0.85"/>
      </g>
    </svg>
  `)}`;
}

// ─── Polyline decoder ────────────────────────────────────────────────────────

function decodePolyline(encoded: string): google.maps.LatLngLiteral[] {
  const pts: google.maps.LatLngLiteral[] = [];
  let idx = 0, lat = 0, lng = 0;
  while (idx < encoded.length) {
    let b: number, shift = 0, result = 0;
    do { b = encoded.charCodeAt(idx++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0; result = 0;
    do { b = encoded.charCodeAt(idx++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    pts.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return pts;
}

// ─── Eased marker animation ───────────────────────────────────────────────────

function animateMarker(
  marker: google.maps.Marker,
  from: google.maps.LatLngLiteral,
  to: google.maps.LatLngLiteral
): void {
  const frames = 20;
  let step = 0;
  const ease = (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t);
  const id = setInterval(() => {
    step++;
    const p = ease(step / frames);
    marker.setPosition({ lat: from.lat + (to.lat - from.lat) * p, lng: from.lng + (to.lng - from.lng) * p });
    if (step >= frames) clearInterval(id);
  }, 16);
}

// ─── Default map center ───────────────────────────────────────────────────────

const DEFAULT_CENTER: google.maps.LatLngLiteral = {
  lat: parseFloat(import.meta.env.VITE_MAP_DEFAULT_LAT ?? '28.6139'),
  lng: parseFloat(import.meta.env.VITE_MAP_DEFAULT_LNG ?? '77.2090'),
};
const DEFAULT_ZOOM = parseInt(import.meta.env.VITE_MAP_DEFAULT_ZOOM ?? '13', 10);
const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY ?? '';

// ─── Component ────────────────────────────────────────────────────────────────

export const OperatorMap: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef        = useRef<google.maps.Map | null>(null);
  const markerARef    = useRef<google.maps.Marker | null>(null);  // Start (A)
  const markerBRef    = useRef<google.maps.Marker | null>(null);  // Destination (B)
  const routeLineRef  = useRef<google.maps.Polyline | null>(null);
  const glowLineRef   = useRef<google.maps.Polyline | null>(null);
  const vehicleMarkersRef = useRef<Map<string, google.maps.Marker>>(new Map());
  const infoWindowRef = useRef<google.maps.InfoWindow | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [trafficOn, setTrafficOn] = useState(false);
  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);

  const {
    startLocation, destination,
    previewResult, activeEmergencies,
    mapClickMode, setMapClickMode,
    setStartLocation, setDestination,
    selectVehicle, selectedVehicleId,
  } = usePortalStore();

  const previewOrigin = previewResult?.origin;
  const previewDestination = previewResult?.destination;
  const resolvedStart = startLocation ?? previewOrigin ?? null;
  const resolvedDestination = destination ?? previewDestination ?? null;
  const selectedEmergency = selectedVehicleId ? activeEmergencies.get(selectedVehicleId) : null;
  const fallbackEmergency = Array.from(activeEmergencies.values()).find(e => e.route?.encodedPolyline);
  const activeRoutePolyline =
    selectedEmergency?.route?.encodedPolyline ??
    previewResult?.route?.encodedPolyline ??
    fallbackEmergency?.route?.encodedPolyline ??
    null;

  // ── 1. Initialise Google Map ──────────────────────────────────────────────

  useEffect(() => {
    if (!MAPS_KEY || !containerRef.current) return;

    new Loader({ apiKey: MAPS_KEY, version: 'weekly', libraries: ['places'] }).load().then(() => {
      if (!containerRef.current) return;

      const map = new google.maps.Map(containerRef.current, {
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        styles: DARK_STYLE,
        disableDefaultUI: true,
        gestureHandling: 'greedy',
        backgroundColor: '#06080F',
        clickableIcons: false,
      });

      mapRef.current = map;
      trafficLayerRef.current = new google.maps.TrafficLayer();
      infoWindowRef.current = new google.maps.InfoWindow();

      map.addListener('click', (e: google.maps.MapMouseEvent) => {
        if (!e.latLng) return;
        const { lat, lng } = e.latLng.toJSON();
        const mode = usePortalStore.getState().mapClickMode;

        if (mode === 'start') {
          usePortalStore.getState().setStartLocation({ lat, lng });
          usePortalStore.getState().setMapClickMode('none');
        } else if (mode === 'destination') {
          usePortalStore.getState().setDestination({ lat, lng });
          usePortalStore.getState().setMapClickMode('none');
        }
      });

      setMapLoaded(true);
    }).catch(console.error);
  }, []);

  // ── 2. Cursor changes based on click mode ─────────────────────────────────

  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.setOptions({
      draggableCursor: mapClickMode !== 'none' ? 'crosshair' : '',
    });
  }, [mapClickMode]);

  // ── 3. Traffic layer toggle ───────────────────────────────────────────────

  useEffect(() => {
    if (!trafficLayerRef.current || !mapRef.current) return;
    trafficLayerRef.current.setMap(trafficOn ? mapRef.current : null);
  }, [trafficOn]);

  // ── 4. Marker A — start location ─────────────────────────────────────────

  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;

    if (resolvedStart?.lat !== undefined && resolvedStart?.lng !== undefined) {
      const pos = { lat: resolvedStart.lat, lng: resolvedStart.lng };

      if (!markerARef.current) {
        markerARef.current = new google.maps.Marker({
          position: pos,
          map: mapRef.current,
          icon: { url: makeLetterMarker('A', '#00E676'), anchor: new google.maps.Point(18, 44) },
          title: 'Start',
          optimized: false,
          zIndex: 20,
        });
      } else {
        markerARef.current.setPosition(pos);
        markerARef.current.setMap(mapRef.current);
      }

      // Pan to start if it's the first pin
      if (!resolvedDestination?.lat) mapRef.current.panTo(pos);
    } else {
      markerARef.current?.setMap(null);
    }
  }, [resolvedStart?.lat, resolvedStart?.lng, resolvedDestination?.lat, mapLoaded]);

  // ── 5. Marker B — destination ─────────────────────────────────────────────

  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;

    if (resolvedDestination?.lat !== undefined && resolvedDestination?.lng !== undefined) {
      const pos = { lat: resolvedDestination.lat, lng: resolvedDestination.lng };

      if (!markerBRef.current) {
        markerBRef.current = new google.maps.Marker({
          position: pos,
          map: mapRef.current,
          icon: { url: makeLetterMarker('B', '#FF1744'), anchor: new google.maps.Point(18, 44) },
          title: 'Destination',
          optimized: false,
          zIndex: 20,
        });
      } else {
        markerBRef.current.setPosition(pos);
        markerBRef.current.setMap(mapRef.current);
      }

      // Fit both pins in view once we have both
      if (resolvedStart?.lat !== undefined) {
        const bounds = new google.maps.LatLngBounds();
        bounds.extend({ lat: resolvedStart.lat, lng: resolvedStart.lng! });
        bounds.extend(pos);
        mapRef.current.fitBounds(bounds, { top: 60, right: 40, bottom: 40, left: 40 });
      } else {
        mapRef.current.panTo(pos);
      }
    } else {
      markerBRef.current?.setMap(null);
    }
  }, [resolvedDestination?.lat, resolvedDestination?.lng, resolvedStart?.lat, mapLoaded]);

  // ── 6. Route polyline from preview result ─────────────────────────────────

  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;

    // Clear old lines
    routeLineRef.current?.setMap(null);
    glowLineRef.current?.setMap(null);
    routeLineRef.current = null;
    glowLineRef.current  = null;

    const polyline = activeRoutePolyline;
    if (!polyline) return;

    const path = decodePolyline(polyline);

    // Glow layer
    glowLineRef.current = new google.maps.Polyline({
      path,
      strokeColor: '#00E5FF',
      strokeOpacity: 0.12,
      strokeWeight: 14,
      map: mapRef.current,
      zIndex: 5,
    });

    // Core line with direction arrows
    routeLineRef.current = new google.maps.Polyline({
      path,
      strokeColor: '#00E5FF',
      strokeOpacity: 0.85,
      strokeWeight: 3,
      map: mapRef.current,
      zIndex: 6,
      icons: [{
        icon: {
          path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 2.5,
          strokeColor: '#00E5FF',
          fillColor: '#00E5FF',
          fillOpacity: 0.9,
        },
        offset: '45%',
        repeat: '160px',
      }],
    });

    // Fit route in view
    const bounds = new google.maps.LatLngBounds();
    path.forEach(pt => bounds.extend(pt));
    mapRef.current.fitBounds(bounds, { top: 80, right: 40, bottom: 60, left: 40 });
  }, [activeRoutePolyline, mapLoaded]);

  // ── 7. Active vehicle markers (live updates) ──────────────────────────────

  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;

    // Remove markers for vehicles no longer active
    vehicleMarkersRef.current.forEach((marker, id) => {
      if (!activeEmergencies.has(id)) {
        marker.setMap(null);
        vehicleMarkersRef.current.delete(id);
      }
    });

    activeEmergencies.forEach((emergency: ActiveEmergency) => {
      if (!emergency.livePosition) return;

      const pos = { lat: emergency.livePosition.lat, lng: emergency.livePosition.lng };
      const isSelected = emergency.vehicleId === selectedVehicleId;
      const iconUrl = makeVehicleMarker(emergency.vehicleType, emergency.livePosition.heading);

      let marker = vehicleMarkersRef.current.get(emergency.vehicleId);

      if (!marker) {
        // Create new marker
        marker = new google.maps.Marker({
          position: pos,
          map: mapRef.current!,
          icon: { url: iconUrl, anchor: new google.maps.Point(16, 16) },
          title: emergency.callSign,
          optimized: false,
          zIndex: isSelected ? 50 : 30,
        });

        marker.addListener('click', () => {
          selectVehicle(emergency.vehicleId);

          const eta = emergency.etaSeconds
            ? `${Math.round(emergency.etaSeconds / 60)}m`
            : '—';

          const content = `
            <div style="font-family:'Inter',sans-serif;color:#EFF4FF;padding:10px 12px;min-width:150px;background:#111827;border-radius:8px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;color:#00E5FF;margin-bottom:6px;">
                ${emergency.callSign}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11px;">
                <div>
                  <div style="color:#4A5670;font-size:9px;text-transform:uppercase;margin-bottom:2px;">ETA</div>
                  <div style="color:#00E676;font-weight:700;font-size:14px;">${eta}</div>
                </div>
                <div>
                  <div style="color:#4A5670;font-size:9px;text-transform:uppercase;margin-bottom:2px;">Speed</div>
                  <div style="color:#FFAB00;font-weight:700;font-size:14px;">${Math.round(emergency.currentSpeed ?? 0)} <span style="font-size:9px;font-weight:400">km/h</span></div>
                </div>
              </div>
              ${emergency.destination ? `<div style="color:#4A5670;font-size:10px;margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.06);">${emergency.destination}</div>` : ''}
            </div>`;

          if (infoWindowRef.current && mapRef.current) {
            infoWindowRef.current.setContent(content);
            infoWindowRef.current.open(mapRef.current, marker);
          }
        });

        vehicleMarkersRef.current.set(emergency.vehicleId, marker);
      } else {
        // Animate to new position
        const current = marker.getPosition();
        if (current) {
          animateMarker(marker, current.toJSON(), pos);
        } else {
          marker.setPosition(pos);
        }
        marker.setIcon({ url: iconUrl, anchor: new google.maps.Point(16, 16) });
        marker.setZIndex(isSelected ? 50 : 30);
      }
    });
  }, [activeEmergencies, selectedVehicleId, mapLoaded]);

  // ── 8. Also draw any active route polylines for live vehicles ─────────────

  // Kept simple: the preview polyline covers the pre-activation case.
  // Post-activation, route:created socket event updates previewResult in store
  // so the same polyline effect re-runs.

  // ─────────────────────────────────────────────────────────────────────────

  const focusPrimary = useCallback(() => {
    if (!mapRef.current) return;
    const emergencies = Array.from(activeEmergencies.values());
    if (emergencies.length === 0) return;
    const first = emergencies[0];
    if (first.livePosition) {
      mapRef.current.panTo({ lat: first.livePosition.lat, lng: first.livePosition.lng });
      mapRef.current.setZoom(15);
    }
  }, [activeEmergencies]);

  return (
    <div className="relative w-full h-full">
      {/* Map container */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Loading state */}
      {!mapLoaded && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-3"
          style={{ background: '#06080F' }}
        >
          <div
            className="w-10 h-10 rounded-full border-2 border-t-transparent animate-spin"
            style={{ borderColor: 'rgba(0,229,255,0.3)', borderTopColor: '#00E5FF' }}
          />
          <span className="mono text-xs" style={{ color: '#4A5670' }}>
            Loading tactical map…
          </span>
        </div>
      )}

      {/* Click mode banner */}
      {mapLoaded && mapClickMode !== 'none' && (
        <div
          className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium animate-fade-in"
          style={{
            background: 'rgba(0,229,255,0.12)',
            border: '1px solid rgba(0,229,255,0.35)',
            color: '#00E5FF',
            backdropFilter: 'blur(8px)',
            boxShadow: '0 0 20px rgba(0,229,255,0.15)',
          }}
        >
          <div
            className="w-2 h-2 rounded-full animate-pulse"
            style={{ background: '#00E5FF' }}
          />
          {mapClickMode === 'start'
            ? 'Click to set start location'
            : 'Click to set destination'}
          <button
            onClick={() => setMapClickMode('none')}
            className="ml-1 opacity-60 hover:opacity-100 transition-opacity"
          >
            ✕
          </button>
        </div>
      )}

      {/* Map controls */}
      {mapLoaded && (
        <div className="absolute bottom-4 right-3 flex flex-col gap-1.5">
          {/* Traffic toggle */}
          <button
            onClick={() => setTrafficOn(v => !v)}
            title="Toggle traffic layer"
            className="w-8 h-8 rounded-lg flex items-center justify-center transition-all"
            style={{
              background: trafficOn ? 'rgba(255,171,0,0.15)' : 'rgba(26,34,53,0.95)',
              border: trafficOn ? '1px solid rgba(255,171,0,0.4)' : '1px solid rgba(255,255,255,0.08)',
              color: trafficOn ? '#FFAB00' : '#8A9BC0',
              backdropFilter: 'blur(8px)',
            }}
          >
            <Layers size={14} />
          </button>

          {/* Zoom in */}
          <button
            onClick={() => mapRef.current?.setZoom((mapRef.current.getZoom() ?? 13) + 1)}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-txt-muted hover:text-txt-primary transition-all"
            style={{ background: 'rgba(26,34,53,0.95)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(8px)' }}
          >
            <span className="text-lg leading-none">+</span>
          </button>

          {/* Zoom out */}
          <button
            onClick={() => mapRef.current?.setZoom((mapRef.current.getZoom() ?? 13) - 1)}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-txt-muted hover:text-txt-primary transition-all"
            style={{ background: 'rgba(26,34,53,0.95)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(8px)' }}
          >
            <span className="text-lg leading-none pb-0.5">−</span>
          </button>

          {/* Focus primary vehicle */}
          {activeEmergencies.size > 0 && (
            <button
              onClick={focusPrimary}
              title="Focus on primary vehicle"
              className="w-8 h-8 rounded-lg flex items-center justify-center transition-all"
              style={{
                background: 'rgba(0,229,255,0.1)',
                border: '1px solid rgba(0,229,255,0.25)',
                color: '#00E5FF',
                backdropFilter: 'blur(8px)',
              }}
            >
              <Navigation2 size={13} />
            </button>
          )}
        </div>
      )}

      {/* Vignette overlay */}
      {mapLoaded && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(6,8,15,0.5) 100%)' }}
        />
      )}
    </div>
  );
};
