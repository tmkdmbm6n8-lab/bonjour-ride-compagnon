// Mapbox official APIs (Directions driving-traffic, Matrix, Geocoding v6), called
// server-side with a PUBLIC token (MAPBOX_SERVER_TOKEN). Pure helpers, unit-tested.

export const MAPBOX_API = "https://api.mapbox.com";
export const MAPBOX_PROFILE = "mapbox/driving-traffic";

/** Server token: dedicated public token, falling back to the browser one in dev. */
export function mapboxServerToken(env = process.env) {
  const token = env.MAPBOX_SERVER_TOKEN || env.VITE_MAPBOX_ACCESS_TOKEN || "";
  return token.startsWith("pk.") ? token : "";
}

/** Providers whose routes carry live traffic (legacy cached Google legs stay valid). */
export function isTrafficSource(source) {
  return source === "mapbox" || source === "google";
}

const coord = (p) => `${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`;

export function directionsUrl(a, b, token, { steps = false, via = [] } = {}) {
  const u = new URL(`${MAPBOX_API}/directions/v5/${MAPBOX_PROFILE}/${[a, ...via, b].map(coord).join(";")}`);
  u.searchParams.set("geometries", "geojson");
  u.searchParams.set("overview", "full");
  u.searchParams.set("steps", String(steps));
  if (steps) u.searchParams.set("annotations", "maxspeed");
  u.searchParams.set("language", "fr");
  u.searchParams.set("access_token", token);
  return u.toString();
}

/** Voies au carrefour de la manœuvre, de gauche à droite : { ways, on, go }. Rien s'il n'y a pas de choix à faire. */
function roadLanes(list) {
  if (!Array.isArray(list) || list.length < 2) return {};
  const marked = list.some((l) => l.active);
  const lanes = list.map((l) => ({
    ways: l.indications?.length && l.indications[0] !== "none" ? l.indications : ["straight"],
    on: Boolean(marked ? l.active : l.valid),
    ...(l.valid_indication ? { go: l.valid_indication } : {}),
  }));
  return lanes.some((l) => l.on) ? { lanes } : {};
}

/** Limitations du trajet, seulement là où elles changent : [[premier segment, km/h ou 0 si inconnue], …]. */
function speedLimits(list) {
  const out = [];
  list.forEach((v, i) => {
    const kmh = Number.isFinite(v?.speed) ? Math.round(v.unit === "mph" ? v.speed * 1.609 : v.speed) : 0;
    if (!out.length || out.at(-1)[1] !== kmh) out.push([i, kmh]);
  });
  return out.some((l) => l[1]) ? out : [];
}

/** Directions JSON → route in the app's shape, or null when unusable. */
export function routeFromMapbox(json) {
  const r = json?.code === "Ok" ? json.routes?.[0] : null;
  const geometry = r?.geometry?.coordinates;
  if (!r || !Number.isFinite(r.duration) || !Array.isArray(geometry) || geometry.length < 2) return null;
  const typical = Number.isFinite(r.duration_typical) ? r.duration_typical : null;
  // Manœuvres pour le guidage intégré (présentes seulement avec steps=true).
  const steps = (r.legs || [])
    .flatMap((leg) => leg.steps || [])
    .filter((s) => s.maneuver?.instruction && Array.isArray(s.maneuver.location))
    .map((s) => ({
      instruction: s.maneuver.instruction,
      modifier: s.maneuver.modifier,
      location: s.maneuver.location,
      type: s.maneuver.type,
      ...(s.name ? { name: s.name } : {}),
      ...(s.maneuver.exit ? { exit: s.maneuver.exit } : {}),
      ...roadLanes(s.intersections?.[0]?.lanes),
    }));
  const limits = steps.length ? speedLimits((r.legs || []).flatMap((leg) => leg.annotation?.maxspeed || [])) : [];
  return {
    ...(steps.length ? { steps } : {}),
    ...(limits.length ? { limits } : {}),
    distanceMeters: Number.isFinite(r.distance) ? r.distance : 0,
    durationSeconds: r.duration,
    trafficDelaySeconds: typical == null ? 0 : Math.max(0, Math.round(r.duration - typical)),
    geometry,
    source: "mapbox",
    traffic: true,
    approximate: false,
  };
}

/** Matrix (max 10 coordinates for driving-traffic): sources × destinations. */
export function matrixUrl(sources, destinations, token) {
  const points = [...sources, ...destinations];
  if (points.length < 2 || points.length > 10) throw new Error("Matrice Mapbox : 2 à 10 points");
  const u = new URL(`${MAPBOX_API}/directions-matrix/v1/${MAPBOX_PROFILE}/${points.map(coord).join(";")}`);
  u.searchParams.set("sources", sources.map((_, i) => i).join(";"));
  u.searchParams.set("destinations", destinations.map((_, i) => i + sources.length).join(";"));
  u.searchParams.set("annotations", "duration,distance");
  u.searchParams.set("access_token", token);
  return u.toString();
}

/** Matrix JSON → [[{durationSeconds, distanceMeters}|null]] */
export function matrixFromMapbox(json) {
  if (json?.code !== "Ok" || !Array.isArray(json.durations)) return null;
  return json.durations.map((row, i) =>
    row.map((d, j) => {
      const m = json.distances?.[i]?.[j];
      return Number.isFinite(d) ? { durationSeconds: d, distanceMeters: Number.isFinite(m) ? m : null } : null;
    }),
  );
}

export function geocodeUrl({ reverse, lat, lng, text }, token, bbox, center) {
  const u = new URL(`${MAPBOX_API}/search/geocode/v6/${reverse ? "reverse" : "forward"}`);
  u.searchParams.set("language", "fr");
  u.searchParams.set("limit", reverse ? "1" : "6");
  if (reverse) {
    u.searchParams.set("longitude", String(lng));
    u.searchParams.set("latitude", String(lat));
  } else {
    u.searchParams.set("q", text);
    u.searchParams.set("country", "fr");
    u.searchParams.set("bbox", bbox.join(","));
    u.searchParams.set("proximity", `${center.lng},${center.lat}`);
  }
  u.searchParams.set("access_token", token);
  return u.toString();
}

/** Geocoding v6 GeoJSON → [{name,address,lat,lng,type}] */
export function placesFromMapbox(json) {
  return (json?.features || [])
    .map((f) => {
      const [lng, lat] = f.geometry?.coordinates || [];
      const p = f.properties || {};
      const name = p.name || p.full_address?.split(",")[0] || "Adresse";
      return {
        name,
        address: p.full_address || [name, p.place_formatted].filter(Boolean).join(", "),
        lat: Number(lat),
        lng: Number(lng),
        type: p.feature_type || "",
      };
    })
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
}
