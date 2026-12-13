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
  const routeRef = useRef(routeGeometry);
  routeRef.current = routeGeometry;
  const navFixRef = useRef(userPosition);
  navFixRef.current = userPosition;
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

  // Synchronisation des repères
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const entries = [
      ["pickup", pickup, "marker-pin pickup", DOT],
      ["dropoff", dropoff, "marker-pin dropoff", SQUARE],
      ["destination", destination, "marker-pin driver-destination-marker", DOT],
      ["driver", driverPosition, "marker-driver", CAR],
      // En navigation active, le curseur flèche 3D remplace le point utilisateur
      ["user", navigationMode ? null : userPosition, "marker-dot-simple", USER],
    ];
    for (const [key, pos, cls, svg] of entries) {
      let marker = markersRef.current.get(key);
      if (!valid(pos)) {
        marker?.remove();
        markersRef.current.delete(key);
        continue;
      }
      if (!marker) {
        marker = new Marker({ element: markerElement(cls, svg) }).setLngLat([pos.lng, pos.lat]).addTo(map);
        markersRef.current.set(key, marker);
      } else marker.setLngLat([pos.lng, pos.lat]);
      if (key === "destination") marker.getElement().title = pos.address || "";
    }
  }, [pickup, dropoff, destination, driverPosition, userPosition, navigationMode]);

  // Flotte à proximité
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const seen = new Set();
    for (const d of drivers) {
      if (!valid(d?.location)) continue;
      seen.add(d.id);
      let marker = fleetRef.current.get(d.id);
      if (!marker) {
        marker = new Marker({ element: markerElement("marker-driver", CAR) })
          .setLngLat([d.location.lng, d.location.lat])
          .addTo(map);
        fleetRef.current.set(d.id, marker);
      } else marker.setLngLat([d.location.lng, d.location.lat]);
    }
    for (const [id, marker] of fleetRef.current) {
      if (!seen.has(id)) {
        marker.remove();
        fleetRef.current.delete(id);
      }
    }
  }, [drivers]);

  // Tracé d'itinéraire (hors navigation active car animée)
  useEffect(() => {
    if (!navigationMode && mapRef.current) drawRoute(mapRef.current, routeGeometry);
  }, [routeGeometry, navigationMode]);

  // Curseur de navigation 3D et suivi dynamique
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !navigationMode) return;

    const node = markerElement(
      "marker-pin navigation-cursor",
      '<svg viewBox="0 0 32 32" width="36" height="36"><path d="M16 3 28 28 16 22 4 28Z" fill="#d4af37" stroke="#101827" stroke-width="2.5" stroke-linejoin="round"/></svg>',
    );
    node.style.cssText = "width:36px;height:36px;background:transparent;border:0;box-shadow:none;";
    const navMarker = new Marker({ element: node, rotationAlignment: "map" });

    let frameId;
    let displayed = null;
    let last = 0;
    let lastDraw = 0;
    let attached = false;
    let bearing = 0;
    let previousRoute = null;
    let previousIndex = 0;

    const tick = (time) => {
      frameId = requestAnimationFrame(tick);
      const fix = navFixRef.current;
      if (!valid(fix)) return;

      const route = routeRef.current;
      if (route !== previousRoute) {
        previousRoute = route;
        previousIndex = 0;
      }

      const target = predictPosition(fix, Date.now());
      const dt = last ? Math.min(100, time - last) : 16;
      last = time;
      const alpha = 1 - Math.exp(-dt / 100);

      displayed = displayed
        ? {
            lat: displayed.lat + (target.lat - displayed.lat) * alpha,
            lng: displayed.lng + (target.lng - displayed.lng) * alpha,
          }
        : target;

      const snap = projectRoute(route, displayed);
      const onRoute =
        snap && snap.distance <= Math.max(12, Math.min(25, fix.accuracy || 12)) && snap.index >= previousIndex;
      const p = onRoute ? snap : displayed;
      if (onRoute) previousIndex = snap.index;

      navMarker.setLngLat([p.lng, p.lat]);
      if (!attached) {
        navMarker.addTo(map);
        attached = true;
      }

      if (Number.isFinite(fix.heading) && fix.speed > 0.7) {
        bearing += (((fix.heading - bearing + 540) % 360) - 180) * alpha;
      }
      navMarker.setRotation(bearing);

      if (time - lastDraw >= 65) {
        lastDraw = time;
        const currentRoute = onRoute && route ? [[p.lng, p.lat], ...route.slice(snap.index + 1)] : route;
        drawRoute(map, currentRoute);
      }

      if (Date.now() - lastUserMoveRef.current >= 6000) {
        map.jumpTo({
          center: [p.lng, p.lat],
          bearing,
          zoom: Math.max(map.getZoom(), 16.8),
          pitch: 45,
          padding: fitPadding(map),
        });
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
      navMarker.remove();
    };
  }, [navigationMode]);

  // Cadrage d'itinéraire (uniquement hors navigation active)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fit || navigationMode || followPosition) return;

    const points = [];
    if (Array.isArray(fitTo)) {
      for (const p of fitTo) if (valid(p)) points.push([p.lng, p.lat]);
    } else {
      if (valid(userPosition)) points.push([userPosition.lng, userPosition.lat]);
      if (valid(pickup)) points.push([pickup.lng, pickup.lat]);
      if (valid(dropoff)) points.push([dropoff.lng, dropoff.lat]);
      if (valid(destination)) points.push([destination.lng, destination.lat]);
      if (valid(driverPosition)) points.push([driverPosition.lng, driverPosition.lat]);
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
    pickup?.lng,
    dropoff?.lat,
    dropoff?.lng,
    destination?.lat,
    destination?.lng,
    userPosition?.lat,
    userPosition?.lng,
    driverPosition?.lat,
    driverPosition?.lng,
    fitTo,
    routeGeometry,
    fitKey,
    navigationMode,
    Boolean(followPosition),
    compact,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`modern-map-frame ${className}`} style={{ width: "100%", height: "100%", ...style }}>
      <div
        ref={containerRef}
        className="modern-map"
        style={{ width: "100%", flex: 1, minHeight: 0 }}
        aria-label="Carte GPS"
      >
        {!hasMapboxToken && (
          <p role="status" style={{ padding: 16, textAlign: "center" }}>
            Carte temporairement indisponible.
          </p>
        )}
      </div>
    </div>
  );
}

function fitPadding(map) {
  const box = map.getContainer().getBoundingClientRect();
  const panel = document.querySelector(".ride-panel, .drv-sheet")?.getBoundingClientRect();
  const pad = { top: 120, bottom: 240, left: 40, right: 40 };
  if (!panel || panel.height === 0) return pad;
  if (box.width <= 900) pad.bottom = Math.min(box.height - 140, Math.max(160, box.bottom - panel.top + 24));
  else pad.left = Math.min(box.width - 200, Math.max(50, panel.right - box.left + 30));
  return pad;
}
