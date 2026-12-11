'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';

/**
 * Browser geolocation with optional watch mode.
 * @param {Object} options
 * @param {boolean} options.enabled - Whether to request a position
 * @param {boolean} options.watch - If true, continuously track position
 * @param {boolean} options.highAccuracy - Use high accuracy GPS
 * @param {number} options.maxAge - Max cached position age in ms
 * @param {number} options.timeout - Timeout for position request in ms
 */
export function useGeolocation({
  watch = false,
  enabled = true,
  highAccuracy = true,
  maxAge = 10000,
  timeout = 15000,
} = {}) {
  const [position, setPosition] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const watchRef = useRef(null);

  const options = useMemo(
    () => ({
      enableHighAccuracy: highAccuracy,
      maximumAge: maxAge,
      timeout,
    }),
    [highAccuracy, maxAge, timeout]
  );

  const handleSuccess = useCallback((pos) => {
    setPosition({
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      heading: pos.coords.heading,
      speed: pos.coords.speed,
      timestamp: pos.timestamp,
    });
    setError(null);
    setLoading(false);
  }, []);

  const handleError = useCallback((err) => {
    setError(err.message);
    setLoading(false);
  }, []);

  const getCurrentPosition = useCallback(() => {
    if (!navigator.geolocation) {
      setError('La géolocalisation n’est pas prise en charge');
      setLoading(false);
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(handleSuccess, handleError, options);
  }, [handleSuccess, handleError, options]);

  useEffect(() => {
    if (!enabled) return;
    if (!navigator.geolocation) {
      // Defer so we don't set state synchronously inside the effect body
      const t = setTimeout(() => {
        setError('La géolocalisation n’est pas prise en charge');
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }

    let active = true;
    const success = (position) => { if (active) handleSuccess(position); };
    const failure = (error) => { if (active) handleError(error); };
    if (watch) {
      watchRef.current = navigator.geolocation.watchPosition(
        success,
        failure,
        options
      );
    } else {
      navigator.geolocation.getCurrentPosition(success, failure, options);
    }

    return () => {
      active = false;
      if (watchRef.current !== null) {
        navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
      }
    };
  }, [enabled, watch, handleSuccess, handleError, options]);

  return { position, error, loading, getCurrentPosition };
}

export default useGeolocation;
