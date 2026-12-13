"use client";

import { useEffect, useRef } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { projectRoute, predictPosition } from "@/lib/navigation-progress";
import { drawRoute } from "@/lib/map-route";

const { Map: MLMap, Marker, LngLatBounds } = mapboxgl;
const MAPBOX_PUBLIC_TOKEN =
  "pk.eyJ1Ijoic3RyYXNkcml2ZSIsImEiOiJjbXhrcHhtajQxMW95MzBxcmYweHhiYjhqIn0.BFOqLzV_haUJud2Yip4UZw";
const envToken = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN || "").trim();
const mapboxToken = envToken.startsWith("pk.") && envToken.length >= 93 ? envToken : MAPBOX_PUBLIC_TOKEN;
const hasMapboxToken = mapboxToken.startsWith("pk.");
mapboxgl.accessToken = mapboxToken;

export const MAPBOX_STYLE = "mapbox://styles/mapbox/dark-v11";

function markerElement(className, html) {
  const node = document.createElement("div");
  node.className = className;
  node.innerHTML = html;
  return node;
}
const CAR =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 16v-4l3-6h12l3 6v4H3Z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>';
const DOT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="6"/></svg>';
const SQUARE =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const USER =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="7" r="4"/><path d="M4 21v-3a8 8 0 0 1 16 0v3Z"/></svg>';
const valid = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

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
  const markersRef = useRef(new Map());
  const fleetRef = useRef(new Map());
  const markersRef = useRef(new Map());
  const fleetRef = useRef(new Map());
  const markersRef = useRef(new Map());
  const fleetRef = useRef(new Map());
  const routeRef = useRef(routeGeometry);
  routeRef.current = routeGeometry;
  const navFixRef = useRef(userPosition);
  navFixRef.current = followPosition || userPosition;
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
        pitch: navigationMode ? 45 : 0,
        attributionControl: true,
        logoPosition: "bottom-left",
        cooperativeGestures: false,
      });

    const markUserMove = (e) => {
      if (e?.originalEvent) lastUserMoveRef.current = Date.now();
    };
    map.on("dragstart", markUserMove);
    map.on("zoomstart", markUserMove);

    const applyRoute = () => drawRoute(map, routeRef.current);
    map.on("load", applyRoute);
    map.on("style.load", applyRoute);
    const click = (e) => onClickRef.current?.({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    map.on("click", click);

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    requestAnimationFrame(() => map.resize());

    mapRef.current = map;

    return () => {
      if (viewCacheKey) savedViews.set(viewCacheKey, { center: map.getCenter().toArray(), zoom: map.getZoom() });
      ro.disconnect();
      for (const marker of markersRef.current.values()) marker.remove();
      markersRef.current.clear();
      for (const marker of fleetRef.current.values()) marker.remove();
      fleetRef.current.clear();
      map.off("load", applyRoute);
      map.off("style.load", applyRoute);
      map.off("dragstart", markUserMove);