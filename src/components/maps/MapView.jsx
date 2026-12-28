"use client";

import { useEffect, useMemo, useRef } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { projectRoute, predictPosition } from "@/lib/navigation-progress";
import { drawRoute, fadeRoute, glideLeft, glidePath, plainRoute, roundRoute, routeChanged } from "@/lib/map-route";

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
  '<svg width="40" height="40" viewBox="0 0 40 40" fill="#fff" stroke="#000" stroke-width="2.8" stroke-linejoin="round" paint-order="stroke"><path d="M7 34.5V31C7 25.5 11 22 16 22H24C29 22 33 25.5 33 31V34.5Z"/><circle cx="20" cy="12" r="6.6"/></svg>';
const RADAR =
  '<svg width="34" height="34" viewBox="0 0 46 46"><circle cx="23" cy="23" r="20" fill="#dc2626" stroke="#fff" stroke-width="3"/><rect x="12" y="13" width="22" height="14" rx="3" fill="#fff"/><path d="M21 27h4v7h-4z" fill="#fff"/><circle cx="23" cy="20" r="4" fill="#dc2626"/></svg>';
const valid = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

const savedViews = new Map();
const retainedMaps = new Map();
export default function MapView({
  viewCacheKey,
  center = { lat: 48.5734, lng: 7.7521 },
  zoom = 13,
  pickup,
  stops,
  dropoff,
  destination,
  routeGeometry: rawRoute,
  drivers = [],
  driverPosition,
  userPosition,
  fit = false,
  fitTo,
  fitKey,
  compact = false,
  followPosition,
  navigationMode = false,
  hideUser = false,
  homeZoomTransition = false,
  radars,
  recenterKey,
  onClick,
  className = "",
  style,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef(new Map());
  const fleetRef = useRef(new Map());
  const routeGeometry = useMemo(() => roundRoute(rawRoute), [rawRoute]);
  const routeRef = useRef(routeGeometry);
  routeRef.current = routeGeometry;
  const lineRef = useRef(null); // guidage : la ligne raccourcie affichée en ce moment
  const navFixRef = useRef(userPosition);
  navFixRef.current = valid(followPosition) ? followPosition : userPosition;
  const carRef = useRef(null);
  const glideRef = useRef(null);
  const lastUserMoveRef = useRef(0);
  const zoomAnimUntilRef = useRef(0);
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
        attributionControl: false,
        cooperativeGestures: false, // un seul doigt suffit pour parcourir la carte
      });

    const markUserMove = (e) => {
      if (e?.originalEvent) lastUserMoveRef.current = Date.now();
    };
    map.on("dragstart", markUserMove);
    map.on("zoomstart", markUserMove);
    map.on("drag", markUserMove);
    map.on("zoom", markUserMove);
    map.on("rotate", markUserMove);
    map.on("pitch", markUserMove);

    const applyRoute = () => drawRoute(map, lineRef.current || routeRef.current);
    map.on("load", applyRoute);
    map.on("style.load", applyRoute);
    const click = (e) => onClickRef.current?.({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    map.on("click", click);

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);
    requestAnimationFrame(() => map.resize());

    mapRef.current = map;
    if (navigationMode) plainRoute(map);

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
      map.off("drag", markUserMove);
      map.off("zoom", markUserMove);
      map.off("rotate", markUserMove);
      map.off("pitch", markUserMove);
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const entries = [
      ["pickup", pickup, "marker-pin pickup", DOT],
      ["stop0", stops?.[0], "marker-pin stop", ""],
      ["stop1", stops?.[1], "marker-pin stop", ""],
      ["dropoff", dropoff, "marker-pin dropoff", SQUARE],
      ["destination", destination, "marker-pin driver-destination-marker", DOT],
      ["driver", driverPosition, "marker-driver", CAR],
      ["user", navigationMode || hideUser ? null : userPosition, "marker-dot-simple", USER],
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
      } else if (key !== "driver") marker.setLngLat([pos.lng, pos.lat]);
      if (key === "destination") marker.getElement().title = pos.address || "";
    }
  }, [pickup, stops, dropoff, destination, driverPosition, userPosition, navigationMode, hideUser]);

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

  // Radars du trajet (page de course du site).
  const radarRef = useRef(new Map());
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const shown = radarRef.current, seen = new Set((radars || []).map((c) => String(c.id)));
    for (const [id, marker] of shown) if (!seen.has(id)) { marker.remove(); shown.delete(id); }
    for (const c of radars || []) {
      if (shown.has(String(c.id)) || !valid(c)) continue;
      const node = document.createElement("div");
      node.className = "marker-radar";
      node.setAttribute("aria-label", "Radar");
      node.innerHTML = RADAR;
      shown.set(String(c.id), new Marker({ element: node }).setLngLat([c.lng, c.lat]).addTo(map));
    }
  }, [radars]);

  // Bouton « Recentrer » : la carte se remet tout de suite à suivre la voiture.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !recenterKey) return;
    lastUserMoveRef.current = 0;
    map.stop();
    map.setZoom(15.5);
  }, [recenterKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (navigationMode || !map) return;
    const previous = map.__sdRoute;
    map.__sdRoute = routeGeometry;
    // Voiture affichée : l’animation ci-dessous dessine ce qui reste du trajet.
    if (!carRef.current) drawRoute(map, routeGeometry);
    if (previous && routeChanged(previous, routeGeometry)) fadeRoute(map);
  }, [routeGeometry, navigationMode]);

  // La voiture roule sans s’arrêter d’une position à l’autre, le long du trajet : le glissement dure le temps qui
  // sépare deux positions (environ 5 s), et la ligne raccourcit derrière elle.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || navigationMode || !valid(driverPosition)) {
      carRef.current = null;
      glideRef.current = null;
      return undefined;
    }
    const to = { lat: driverPosition.lat, lng: driverPosition.lng };
    const old = glideRef.current;
    if (!old || old.to.lat !== to.lat || old.to.lng !== to.lng) {
      const from = carRef.current || to, now = performance.now();
      const far = Math.hypot((to.lng - from.lng) * 74000, (to.lat - from.lat) * 110540) > 1500;
      const every = old ? now - old.start : 1800;
      glideRef.current = {
        to,
        start: now,
        // Un peu plus long que l’intervalle : la position suivante arrive avant l’arrêt.
        lasts: every > 8000 ? 5500 : Math.max(1000, every * 1.1),
        path: far || from === to ? [[to.lng, to.lat]] : glidePath([routeRef.current, old?.route], from, to),
      };
    }
    const glide = glideRef.current;
    glide.route = routeRef.current;
    const end = projectRoute(routeRef.current, to);
    const tail = end && end.distance < 40 ? [[end.lng, end.lat], ...routeRef.current.slice(end.index + 1)] : null;
    let frame, lastDraw = 0;
    const step = (now) => {
      const t = (now - glide.start) / glide.lasts;
      const left = glideLeft(glide.path, t);
      carRef.current = { lng: left[0][0], lat: left[0][1] };
      markersRef.current.get("driver")?.setLngLat(left[0]);
      if (t >= 1 || now - lastDraw >= 65) {
        lastDraw = now;
        drawRoute(map, tail ? [...left.slice(0, -1), ...tail] : routeRef.current);
        keepApart(map, markersRef.current);
      }
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [driverPosition?.lat, driverPosition?.lng, routeGeometry, navigationMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Le bonhomme et une voiture ne se superposent jamais, même quand on zoome.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    const check = () => keepApart(map, markersRef.current);
    check();
    map.on("move", check);
    return () => map.off("move", check);
  }, [userPosition?.lat, userPosition?.lng, driverPosition == null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !navigationMode) return;
    const node = markerElement(
      "marker-pin navigation-cursor",
      // Flèche blanche dans un rond noir, la même que dans l'app.
      '<svg viewBox="0 0 48 48" width="48" height="48"><circle cx="24" cy="24" r="21.5" fill="#000" stroke="#fff" stroke-width="2.6"/><path d="M24 12 33.4 32.9 24 27.1 14.6 32.9Z" fill="#fff"/></svg>',
    );
    node.style.cssText = "width:48px;height:48px;background:transparent;border:0;box-shadow:none;";
    const marker = new Marker({ element: node, rotationAlignment: "map" });
    let frame,
      displayed,
      last = 0,
      lastDraw = 0,
      attached = false,
      bearing = map.getBearing(),
      previousRoute,
      previousIndex = 0,
      drawn = null,
      offRouteSince = null;
    const tick = (time) => {
      frame = requestAnimationFrame(tick);
      const fix = navFixRef.current;
      if (!valid(fix)) return;
      const route = routeRef.current;
      if (route !== previousRoute) {
        previousRoute = route;
        previousIndex = 0;
        offRouteSince = null;
      }
      const target = predictPosition(fix, Date.now());
      const alpha = 1 - Math.exp(-(last ? Math.min(100, time - last) : 16) / 100);
      last = time;
      displayed = displayed
        ? {
            lat: displayed.lat + (target.lat - displayed.lat) * alpha,
            lng: displayed.lng + (target.lng - displayed.lng) * alpha,
          }
        : target;
      const snap = projectRoute(route, displayed);
      const onRoute =
        snap && snap.distance <= Math.max(12, Math.min(25, fix.accuracy || 12)) && snap.index >= previousIndex;
      const pos = onRoute ? snap : displayed;
      if (onRoute) {
        previousIndex = snap.index;
        offRouteSince = null;
      } else {
        // Après 3 s hors tracé, on réautorise l'accrochage sur tout l'itinéraire
        offRouteSince ??= time;
        if (time - offRouteSince > 3000) previousIndex = 0;
      }
      marker.setLngLat([pos.lng, pos.lat]);
      if (!attached) {
        marker.addTo(map);
        attached = true;
      }
      if (Number.isFinite(fix.heading) && fix.speed > 0.7)
        bearing += (((fix.heading - bearing + 540) % 360) - 180) * alpha;
      marker.setRotation(bearing);
      besideCursor(map, pos, markersRef.current.get("pickup") || markersRef.current.get("dropoff"));
      if (time - lastDraw >= 65) {
        lastDraw = time;
        // Ligne redessinée seulement si la voiture a bougé : sans arrêt, un téléphone lent n'avait jamais le temps de l'afficher.
        const moved = !drawn || drawn.route !== route || drawn.onRoute !== Boolean(onRoute) || Math.hypot((pos.lng - drawn.lng) * 74000, (pos.lat - drawn.lat) * 110540) > 0.5;
        if (moved) lineRef.current = onRoute ? [[pos.lng, pos.lat], ...route.slice(snap.index + 1)] : route;
        if (moved && drawRoute(map, lineRef.current))
          drawn = { lng: pos.lng, lat: pos.lat, route, onRoute: Boolean(onRoute) };
        if (Date.now() >= zoomAnimUntilRef.current && Date.now() - lastUserMoveRef.current >= 6000)
          // Accueil : la carte avance et tourne avec la voiture, la route vers le haut et le curseur sous le milieu.
          map.jumpTo({ center: [pos.lng, pos.lat], bearing, pitch: 0, padding: cursorPadding(map) });
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      marker.remove();
    };
  }, [navigationMode]);

  useEffect(() => {
    if (!navigationMode && mapRef.current) mapRef.current.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 350 });
  }, [navigationMode]);

  // Le premier point GPS reste visible
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userPosition || initialUserCenterRef.current || fit || followPosition) return;
    initialUserCenterRef.current = true;
    if (lastUserMoveRef.current) return;
    map.easeTo({ center: [userPosition.lng, userPosition.lat], duration: 600 });
  }, [userPosition?.lat, userPosition?.lng, fit, Boolean(followPosition), navigationMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Passage en ligne (GO) : la carte zoome en douceur sur le curseur.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !navigationMode || !homeZoomTransition) return;
    zoomAnimUntilRef.current = Date.now() + 1800;
    const center = userPosition ? [userPosition.lng, userPosition.lat] : map.getCenter().toArray();
    map.easeTo({ center, zoom: 16, duration: 1400, essential: true });
  }, [navigationMode]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (Array.isArray(fitTo)) {
      for (const p of fitTo) if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) points.push([p.lng, p.lat]);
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
        {!hasMapboxToken && (
          <p role="status" style={{ padding: 16, textAlign: "center" }}>
            Carte temporairement indisponible.
          </p>
        )}
      </div>
    </div>
  );
}

/** Voiture trop près du bonhomme : il se décale sur le côté, relié à sa vraie place par un petit trait. */
function keepApart(map, markers) {
  const user = markers.get("user"), car = markers.get("driver");
  if (!user) return;
  let side = "";
  if (car) {
    const a = map.project(user.getLngLat()), b = map.project(car.getLngLat());
    if (Math.abs(a.x - b.x) < 42 && Math.abs(a.y - b.y) < 42) side = b.x > a.x ? "aside-left" : "aside-right";
  }
  const node = user.getElement();
  if ((node.dataset.side || "") === side) return;
  node.dataset.side = side;
  node.classList.remove("aside-left", "aside-right");
  if (side) node.classList.add(side);
}

/** Client juste à côté de la voiture : son point se décale au bord de la flèche au lieu de disparaître dessous. */
function besideCursor(map, pos, pin) {
  if (!pin) return;
  const a = map.project([pos.lng, pos.lat]), b = map.project(pin.getLngLat());
  const x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y), away = 34;
  const move = d >= away ? [0, 0] : d < 1 ? [0, -away] : [(x / d) * (away - d), (y / d) * (away - d)];
  const now = pin.getOffset();
  if (Math.abs(now.x - move[0]) > 0.5 || Math.abs(now.y - move[1]) > 0.5) pin.setOffset(move);
}

/** Où se place le curseur : sous le milieu de la carte ; pendant une course, aux deux tiers de la partie visible au-dessus du volet. */
function cursorPadding(map) {
  const box = map.getContainer().getBoundingClientRect();
  const dock = document.querySelector(".drv-ride-dock")?.getBoundingClientRect();
  if (!dock || dock.height === 0 || dock.width < box.width / 2) return { top: box.height * 0.2, bottom: 0, left: 0, right: 0 };
  const banner = document.querySelector(".drv-web-banner")?.getBoundingClientRect();
  const top = banner ? banner.bottom - box.top : 0;
  const y = Math.max(80, top + (dock.top - box.top - top) * 0.7);
  return { top: Math.max(0, 2 * y - box.height), bottom: Math.max(0, box.height - 2 * y), left: 0, right: 0 };
}

function fitPadding(map) {
  const box = map.getContainer().getBoundingClientRect();
  const panel = document.querySelector(".ride-panel, .drv-sheet, .drv-ride-dock")?.getBoundingClientRect();
  const pad = { top: 60, bottom: 60, left: 50, right: 50 };
  if (!panel || panel.height === 0) return pad;
  if (box.width <= 900) pad.bottom = Math.min(box.height - 140, Math.max(60, box.bottom - panel.top + 24));
  else pad.left = Math.min(box.width - 200, Math.max(50, panel.right - box.left + 30));
  return pad;
}
