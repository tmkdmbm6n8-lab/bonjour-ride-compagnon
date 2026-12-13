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
      ["driver", navigationMode ? null : driverPosition, "marker-driver", CAR],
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
    let bearing = map.getBearing();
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

      if (time - lastDraw === 0 && Date.now() - lastUserMoveRef.current >= 6000) {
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

  // Retour à la vue normale après la navigation.
  useEffect(() => {
    if (!navigationMode && mapRef.current) {
      mapRef.current.easeTo({ pitch: 0, bearing: 0, duration: 350 });
    }
  }, [navigationMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !valid(userPosition) || initialUserCenterRef.current || fit || followPosition || navigationMode) return;
    initialUserCenterRef.current = true;
    if (!lastUserMoveRef.current) map.easeTo({ center: [userPosition.lng, userPosition.lat], duration: 600 });
  }, [userPosition?.lat, userPosition?.lng, fit, Boolean(followPosition), navigationMode]);

  useEffect(() => {
    if (mapRef.current && homeZoomTransition && !navigationMode) mapRef.current.easeTo({ zoom: 13, duration: 650 });
  }, [homeZoomTransition, navigationMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !valid(followPosition) || navigationMode || Date.now() - lastUserMoveRef.current < 8000) return;
    map.easeTo({ center: [followPosition.lng, followPosition.lat], zoom: Math.max(map.getZoom(), 15.5), pitch: 0, bearing: 0, padding: fitPadding(map), duration: 800 });
  }, [followPosition?.lat, followPosition?.lng, navigationMode]);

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