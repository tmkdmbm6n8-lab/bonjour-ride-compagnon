"use client";

import { useEffect, useRef } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";

const { Map: MLMap, LngLatBounds } = mapboxgl;
const mapboxToken = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN || "").trim();
const hasMapboxToken = mapboxToken.startsWith("pk.");
mapboxgl.accessToken = hasMapboxToken ? mapboxToken : "";
export const MAPBOX_STYLE = "mapbox://styles/mapbox/dark-v11";

const savedViews = new Map();
const retainedMaps = new Map();
export default function MapView({
  viewCacheKey,
  center = { lat: 48.5734, lng: 7.7521 },
  zoom = 13,
  pickup,
  dropoff,
  destination,
  routeGeometry,
  drivers = [],
  driverPosition,
  userPosition,
  fit = false,
  fitTo,
  fitKey,
  compact = false,
  followPosition,
  navigationMode = false,
  homeZoomTransition = false,
  onClick,
  className = "",
  style,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const lastUserMoveRef = useRef(0);
  const initialUserCenterRef = useRef(false);
  const onClickRef = useRef(onClick);

  useEffect(() => {
    onClickRef.current = onClick;
  }, [onClick]);

  // Initialisation de la carte
  useEffect(() => {
    if (!hasMapboxToken || !containerRef.current || mapRef.current) return undefined;

    const saved = viewCacheKey && savedViews.get(viewCacheKey);
    const retained = viewCacheKey && retainedMaps.get(viewCacheKey);
    if (retained) {
      clearTimeout(retained.timer);
      retainedMaps.delete(viewCacheKey);
    }
    const host = retained?.host || document.createElement("div");
    host.style.cssText = "width:100%;height:100%;";
    containerRef.current.appendChild(host);
    const map =
      retained?.map ||
      new MLMap({
        container: host,
        style: MAPBOX_STYLE,
        center: saved?.center || [center.lng, center.lat],
        zoom: saved?.zoom ?? zoom,
        pitch: 0,
        attributionControl: true,
        logoPosition: "bottom-left",
        cooperativeGestures: false, // un seul doigt suffit pour parcourir la carte
      });

    const markUserMove = (e) => {
      if (e?.originalEvent) lastUserMoveRef.current = Date.now();
    };
    map.on("dragstart", markUserMove);
    map.on("zoomstart", markUserMove);

    const click = (e) => onClickRef.current?.({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    map.on("click", click);

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    requestAnimationFrame(() => map.resize());

    mapRef.current = map;

    return () => {
      if (viewCacheKey) savedViews.set(viewCacheKey, { center: map.getCenter().toArray(), zoom: map.getZoom() });
      ro.disconnect();
      map.off("dragstart", markUserMove);
      map.off("zoomstart", markUserMove);
      map.off("click", click);
      try {
        if (viewCacheKey) {
          host.remove();
          const timer = setTimeout(() => {
            retainedMaps.delete(viewCacheKey);
            map.remove();
          }, 300000);
          retainedMaps.set(viewCacheKey, { map, host, timer });
        } else map.remove();
      } catch (err) {
        console.warn("[MapView] map.remove() failed:", err?.message);
      }
      if (mapRef.current === map) mapRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Le premier point GPS reste visible
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userPosition || initialUserCenterRef.current || fit || followPosition || navigationMode) return;
    initialUserCenterRef.current = true;
    if (lastUserMoveRef.current) return;
    map.easeTo({ center: [userPosition.lng, userPosition.lat], duration: 600 });
  }, [userPosition?.lat, userPosition?.lng, fit, Boolean(followPosition), navigationMode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !homeZoomTransition || navigationMode) return;
    map.easeTo({ zoom: 13, duration: 650 });
  }, [homeZoomTransition, navigationMode]);

  // Cadrage d'itinéraire (hors navigation active)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fit || followPosition || navigationMode) return;

    const points = [];
    if (fitTo) {
      for (const p of fitTo) if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) points.push([p.lng, p.lat]);
    } else {
      if (pickup) points.push([pickup.lng, pickup.lat]);
      if (dropoff) points.push([dropoff.lng, dropoff.lat]);
      if (destination) points.push([destination.lng, destination.lat]);
      if (driverPosition) points.push([driverPosition.lng, driverPosition.lat]);
      if (routeGeometry?.length) points.push(...routeGeometry);
    }
    if (points.length < 2) {
      if (points.length === 1) map.easeTo({ center: points[0], zoom: 15, duration: 600 });
      return;
    }

    const bounds = points.reduce((b, p) => b.extend(p), new LngLatBounds(points[0], points[0]));
    map.fitBounds(bounds, { padding: compact ? 38 : fitPadding(map), duration: 700, maxZoom: 16 });
  }, [
    fit,
    pickup?.lat,
    dropoff?.lat,
    destination?.lat,
    routeGeometry,
    fitKey,
    Boolean(followPosition),
    navigationMode,
    compact,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  // Suivi GPS temps réel
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !followPosition || navigationMode) return;
    if (Date.now() - lastUserMoveRef.current < 8000) return;

    map.easeTo({
      center: [followPosition.lng, followPosition.lat],
      zoom: Math.max(map.getZoom(), 15.5),
      pitch: 0,
      bearing: 0,
      padding: fitPadding(map),
      duration: 800,
    });
  }, [followPosition?.lat, followPosition?.lng, followPosition?.heading, navigationMode]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`modern-map-frame ${className}`} style={{ width: "100%", height: "100%", ...style }}>
      <div
        ref={containerRef}
        className="modern-map"
        style={{ width: "100%", flex: 1, minHeight: 0 }}
        aria-label="Carte GPS"
      >
        {!hasMapboxToken && <p role="status" style={{ padding: 16, textAlign: "center" }}>Carte temporairement indisponible.</p>}
      </div>
    </div>
  );
}

function fitPadding(map) {
  const box = map.getContainer().getBoundingClientRect();
  const panel = document.querySelector(".ride-panel")?.getBoundingClientRect();
  const pad = { top: 60, bottom: 60, left: 50, right: 50 };
  if (!panel || panel.height === 0) return pad;
  if (box.width <= 900) pad.bottom = Math.min(box.height - 140, Math.max(60, box.bottom - panel.top + 24));
  else pad.left = Math.min(box.width - 200, Math.max(50, panel.right - box.left + 30));
  return pad;
}
