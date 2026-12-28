// Server side of the load-test isolation (see load-test.js): account lookup and a free road
// router (OpenStreetMap / OSRM) so load-test accounts never spend the Mapbox quota.
import { haversineDistance } from "./utils/geo";
import { approximateRoute, routeFromOsrm } from "./vtc-routing";

const OSRM = "https://router.project-osrm.org/route/v1/driving";
const MISSING_TABLE = ["PGRST205", "42P01"];
const point = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

/** Every load-test user id (a few hundred rows at most). A failed read throws: never guess a world. */
// The list changes only when a load test is set up: shared 60 s per server copy.
let idsCache = null;
export async function loadTestIds(db) {
  if (idsCache && Date.now() - idsCache.at < 60000) return idsCache.value;
  const value = await readLoadTestIds(db);
  idsCache = { at: Date.now(), value };
  return value;
}
async function readLoadTestIds(db) {
  const { data, error } = await db.from("load_test_accounts").select("user_id").limit(1000);
  if (error) {
    if (MISSING_TABLE.includes(error.code)) return new Set();
    throw new Error(error.message);
  }
  return new Set((data || []).map((row) => row.user_id));
}

const membership = new Map();
export async function isLoadTestAccount(db, userId) {
  // The list changes only when the test is set up: remembered 5 min per server instance.
  const known = membership.get(userId);
  if (known && known.at > Date.now() - 300000) return known.value;
  const value = await readLoadTestAccount(db, userId);
  if (membership.size > 2000) membership.clear();
  membership.set(userId, { value, at: Date.now() });
  return value;
}
async function readLoadTestAccount(db, userId) {
  const { data, error } = await db.from("load_test_accounts").select("user_id").eq("user_id", userId).maybeSingle();
  if (error) {
    if (MISSING_TABLE.includes(error.code)) return false;
    throw new Error(error.message);
  }
  return Boolean(data);
}

/** Road route without traffic from the public OSRM server; an explicit estimate with no line when it is busy. */
export async function osrmRouteBetween(a, b, options, fetcher = fetch) {
  if (!point(a) || !point(b)) throw new Error("Adresses invalides");
  try {
    const url = `${OSRM}/${[a, ...(options?.via || []), b].map((p) => `${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`).join(";")}?overview=full&geometries=geojson`;
    const res = await fetcher(url, {
      headers: { Accept: "application/json", "User-Agent": "StrasDrive/1.0 (+https://strasdrive.fr)" },
      signal: AbortSignal.timeout(5000),
    });
    const route = res.ok ? routeFromOsrm(await res.json()) : null;
    if (route) return route;
  } catch (error) {
    console.error("OSRM error", error?.message);
  }
  return approximateRoute(haversineDistance(a.lat, a.lng, b.lat, b.lng));
}
