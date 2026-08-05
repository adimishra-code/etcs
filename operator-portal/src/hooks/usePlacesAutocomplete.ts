import { useEffect, useRef, useCallback } from 'react';

export interface PlacePrediction {
  placeId: string;
  description: string;
  mainText: string;
  secondaryText: string;
}

export interface PlaceDetails {
  lat: number;
  lng: number;
  formattedAddress: string;
  placeId: string;
}

type PredictionCallback = (predictions: PlacePrediction[]) => void;

export function usePlacesAutocomplete(onSelect: (details: PlaceDetails) => void) {
  const serviceRef     = useRef<google.maps.places.AutocompleteService | null>(null);
  const geocoderRef    = useRef<google.maps.Geocoder | null>(null);
  const sessionToken   = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  // Initialise services once Maps SDK is loaded
  useEffect(() => {
    const init = () => {
      if (window.google?.maps?.places) {
        serviceRef.current  = new google.maps.places.AutocompleteService();
        geocoderRef.current = new google.maps.Geocoder();
        sessionToken.current = new google.maps.places.AutocompleteSessionToken();
      }
    };
    init();
    // Retry if Maps not yet loaded
    if (!serviceRef.current) {
      const id = setInterval(() => { init(); if (serviceRef.current) clearInterval(id); }, 500);
      return () => clearInterval(id);
    }
  }, []);

  const getPredictions = useCallback((input: string, cb: PredictionCallback) => {
    if (!serviceRef.current || input.length < 2) { cb([]); return; }

    serviceRef.current.getPlacePredictions(
      {
        input,
        sessionToken: sessionToken.current ?? undefined,
        // Let Google return the best address / place mix for route entry.
      },
      (results, status) => {
        if (status !== google.maps.places.PlacesServiceStatus.OK || !results) { cb([]); return; }
        cb(results.map(r => ({
          placeId: r.place_id,
          description: r.description,
          mainText: r.structured_formatting.main_text,
          secondaryText: r.structured_formatting.secondary_text,
        })));
      }
    );
  }, []);

  const selectPlace = useCallback((placeId: string, description: string) => {
    if (!geocoderRef.current) return;

    geocoderRef.current.geocode({ placeId }, (results, status) => {
      if (status !== google.maps.GeocoderStatus.OK || !results?.[0]) return;
      const loc = results[0].geometry.location;
      // Rotate session token after selection
      sessionToken.current = new google.maps.places.AutocompleteSessionToken();
      onSelect({
        lat: loc.lat(),
        lng: loc.lng(),
        formattedAddress: results[0].formatted_address,
        placeId,
      });
    });
  }, [onSelect]);

  return { getPredictions, selectPlace };
}
