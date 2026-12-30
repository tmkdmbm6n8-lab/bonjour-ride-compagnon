import { nextStill, STOP_MS, stopDue, visibleStopCheck } from "./ride-stop-check";
import { paymentEnvironment, paymentConfiguration, changePaymentEnvironment, withPaymentLease } from "./payment-mode.server";
import {
  cancellationPolicy,
  cancellationSettings,
  cancelRideV2,
  compensatedQuote,
  observeApproach,
  fraudAdmin,
  drainCancellationNotifications,
  processCancellationOperation,
  captureCompensatedCompletion,
  holdCoversRide,
} from "./cancellation.server";
import { compensationDriverAllowed, ADVANCE_REFUSAL, advanceCashAllowed } from "./cancellation-rules";
import { SECURITY_CONTROLS, sanitizeSecuritySettings } from "./security-config";
import {
  cashRideAllowed,
  getSecuritySettings,
  hasDisposableEmail,
  checkDriverFix,
  currentFix,
  stationaryBeforePickup,
  warnCashDebt,
} from "./security.server";
import { DRIVER_FEEDBACK_TOPICS, driverFeedbackLabel, driverFeedbackTopic } from "./driver-feedback";
import { newSupportThread } from "./vtc-support";
import { addPickupWaiting, waitingRate } from "./ride-waiting";
import { cleanStops, rideStops, visibleStopRequest } from "./ride-stops";
import { goldDispatchPool, loadDriverGold } from "./driver-gold.server";
import { restoreGoldCommission } from "./driver-gold-fare";
import { fareForDriver } from "./driver-ride-fare.server";
import { accountRating } from "./account-ratings.server";
import { REVIEW_DRIVER, REVIEW_RIDER, isReviewAccount } from "./review-accounts";
import { PHONE_SMS_ENABLED, contactPhone } from "./phone-verification";
import { RECURRING_NUMBER, heldForFavorite, keepSearching, noShowTooEarly } from "./scheduled-rides";
import { RATE_GRACE_MS, RATE_IDLE_MS, riderTip, tipOf } from "./ride-tips";
import { recordOnlineTime } from "./driver-online-time.server";
import { advanceOnlineTime } from "./driver-online-time";
import { driverReportMessage } from "./driver-reports";
import { visibleChatMessages, CHAT_ACTIVE_STATUSES } from "./ride-chat";
import { isPairBlocked, setUserBlock, listUserBlocks } from "./user-blocks.server";
import {
  closeRideChat,
  preserveRideChat,
  sendChatMessage,
  sendChatAttachment,
  chatFileUrl,
  adminChatEvidence,
  handleAdminReportAction,
} from "./ride-chat.server";

import { reportedRideCount, sendDriverReport } from "./driver-reports.server";
import { rideOwnerColumn } from "./account-mode";
import { preparePassengerBooking, hasPassengerRide, switchAccountMode } from "./vtc-account-mode.server";
import { supportOwnedBy } from "./vtc-support";
import { exportPageOptions, PERSONAL_DATA_PAGE_SIZE } from "./personal-data-export";
import { assertRideActionMethod, privateDocumentPath, validLocation, invoiceRequestMessage } from "./vtc-access";
import { discoverBoard, goldReturnHintForRide } from "./vtc-transport.server";
import { driverWeekSummary } from "./vtc-driver-stats";
import { parisDay, parisInstant, validDay } from "./vtc-dates";
import { nextPayoutAt } from "./vtc-payouts";
import {
  inboxForDriver,
  sendSupportMessage,
  personalSupportRequests,
  hideDriverSupportThread,
} from "./vtc-support.server";
import { buildWaybill, sanitizeOperator, waybillRows } from "./vtc-waybill";
import { AsyncLocalStorage } from "node:async_hooks";
import { geoSearch } from "./vtc-geocoding.server";
import { isLoadTestEmail, sameWorld, loadTestBlocked, LOAD_TEST_CARD, LOAD_TEST_CARD_PAYMENT } from "./load-test";
import { isLoadTestAccount, loadTestIds, osrmRouteBetween } from "./load-test.server";
import { liveConnection, offeredDriverIds, publishLive } from "./live-push.server";
import { passengerDisplayName } from "./passenger-name";
export function cityFromAddress(addr) {
  if (!addr || typeof addr !== "string") return "Ville";
  const parts = addr
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  for (const p of parts) {
    const m = p.match(/\b\d{5}\s+([A-Za-zÀ-ÿ\s'-]+)/);
    if (m && m[1]) {
      const clean = m[1].replace(/\(.*?\)/g, "").trim();
      if (clean) return clean;
    }
  }
  if (parts.length >= 2) {
    const cand = parts.length > 2 ? parts[parts.length - 2] : parts[1];
    const clean = cand
      .replace(/\b\d{5}\b/g, "")
      .replace(/\(.*?\)/g, "")
      .trim();
    if (clean) return clean;
  }
  return parts[0]?.replace(/\(.*?\)/g, "").trim() || "Ville";
}

import { speedCameras, requireCameraReader, routeCameras } from "./vtc-driver-cameras.server";
import { routeBounds, radarsOnRoute } from "./route-radars";
import { mergeCameraAlerts } from "./vtc-speed-cameras";
import { requireRadarReporter } from "./vtc-road-alerts.server";
import {
  DEFAULT_PRICING,
  TARIFF_VERSION,
  TARIFF_FIELDS,
  tariffRuleProblem,
  pricingRules,
  calculateFare,
  settleDriverEarnings,
  paymentMethodOf,
  bookingPaymentProblem,
} from "./vtc-pricing";
import { haversineDistance } from "./utils/geo";
import {
  LOWER_CLASSES,
  isVehicleClass,
  driverClass,
  sanitizeAcceptedClasses,
  isLowerClassRide,
} from "./vtc-classes";
import { approximateRoute, liveTarget, liveRouteFresh, routeQualityLabel } from "./vtc-routing";
import { directionsUrl, mapboxServerToken, routeFromMapbox } from "./vtc-mapbox.js";
import {
  DOCUMENTS_BUCKET,
  documentSpec,
  validateDocumentInput,
  driverCompliance,
  complianceProblem,
} from "./vtc-documents";
import {
  planDispatch,
  destinationMatch,
  availableFor,
  canSeeOffer,
  distanceToPickupKm,
  approachSecondsFor,
  profitability,
  offerProfit,
  TEST_OFFER_SECONDS,
  pickupZoneProblem,
  ARRIVAL_ZONE_METERS,
} from "./vtc-dispatch";
import { sanitizeTripPrefs, tripPrefsOf } from "./vtc-trip-prefs";
import { evaluateDriverProgress } from "./vtc-tracking";
import { newlyOfferedDriverIds, validPushToken } from "./vtc-push";
import { chainedDriverAllowed, sanitizeChainedRideSettings, DEFAULT_CHAINED_RIDE_SETTINGS } from "./chained-rides";
import {
  chainingForSerialization,
  chainedOfferFor,
  chainedRideAdmin,
  getChainedRideSettings,
  markChainedOffers,
  preliminaryChainedCandidate,
  prepareChainedDrivers,
  promoteChainedRide,
  queuedRideForDriver,
  releaseChainedRide,
  releaseQueuedForDriver,
  reserveChainedRide,
} from "./chained-rides.server";
import { isAbandonedSearch, ABANDONED_SEARCH_MS, ANSWER_GRACE_SECONDS, answerDeadline, individualDeadline, individualOffer, individualSecondsLeft, nextDispatchDeadline, liveOfferIds } from "./dispatch-windows";
import { validLiveActivityDeviceId, validLiveActivityReference, validLiveActivityToken } from "./live-activity-offers";
import {
  pushRideOffer,
  endRideOfferLiveActivities,
  forgetIslandDevice,
  rememberIslandDevice,
  endDeviceLiveActivities,
  registerLiveActivityUpdateToken,
  pushUsers,
} from "./vtc-push.server";
import {
  ALERT_KINDS,
  NEARBY_RADIUS_KM,
  validPoint,
  isAlertActive,
  applyVote,
  findMergeTarget,
  alertShape,
} from "./vtc-road-alerts";
const active = ["searching", "accepted", "arrived", "in_progress", "queued"];
const transporting = ["accepted", "arrived", "in_progress"];
function required(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
function driverShape(d) {
  if (!d) return null;
  const vc = driverClass(d);
  return {
    ...d,
    vehicle: { ...(d.vehicle || {}), type: vc },
    _id: d.id,
    isOnline: d.is_online,
    isApproved: d.is_approved,
    isPriority: Boolean(d.is_priority),
    cashDebtExempt: Boolean(d.cash_debt_exempt),
    userId: d.user_id,
    vehicleClass: vc,
    acceptsClasses: sanitizeAcceptedClasses(vc, d.accepts_classes),
    lowerClasses: LOWER_CLASSES[vc],
    tripPrefs: tripPrefsOf(d),
  };
}
function docShape(d) {
  return {
    id: d.id,
    type: d.doc_type,
    fileName: d.file_name,
    number: d.document_number,
    referenceDate: d.reference_date,
    validUntil: d.valid_until,
    status: d.status,
    rejectionReason: d.rejection_reason,
    uploadedAt: d.uploaded_at,
    reviewedAt: d.reviewed_at,
  };
}
function profileShape(p, email) {
  return {
    ...p,
    _id: p.id,
    createdAt: p.created_at,
    email: email || "",
    // Vérification par SMS en pause : les apps déjà installées n'affichent plus l'écran du code.
    ...(PHONE_SMS_ENABLED ? {} : { phone_verification_required: false }),
    ...(isReviewAccount(p.id) ? { demo: true } : {}),
    wallet: { balance: Number(p.balance), currency: "EUR" },
  };
}
/** Tracé d’une petite carte : 80 points suffisent, la liste arrive bien plus vite. */
function thinRoute(route) {
  const line = route?.geometry;
  if (!Array.isArray(line) || line.length <= 80) return route;
  const step = (line.length - 1) / 79;
  return { ...route, geometry: Array.from({ length: 80 }, (_, i) => line[Math.round(i * step)]) };
}
/** `memo` : partagé par toutes les courses d’une même liste, chaque chauffeur et chaque passager n’est lu qu’une fois. */
async function serialize(db, r, actor, raw = false, memo = null) {
  if (!r) return null;
  const once = (key, load) => {
    if (!memo) return load();
    if (!memo.has(key)) memo.set(key, load());
    return memo.get(key);
  };
  if (!CHAT_ACTIVE_STATUSES.includes(r.status) && r.status !== "searching" && (r.messages || []).length) {
    try {
      await closeRideChat(db, r.id);
    } catch {
      console.warn("Chat cleanup pending: scheduled retry required");
    }
    r = { ...r, messages: [] };
  }
  let driver;
  let isPriorityDriver = false;
  if (r.driver_id) {
    // Driver card in one call (ride_driver_card, created by Lovable), else two reads.
    const { supabaseAdmin: cardDb } = await import("@/integrations/supabase/client.server");
    const card = await once(`card:${r.driver_id}`, () => rpcOr(cardDb, "ride_driver_card", { p_driver: r.driver_id }, async () => ({
      profile: required(await db.from("profiles").select("*").eq("id", r.driver_id).single()),
      driver: required(await db.from("drivers").select("*").eq("user_id", r.driver_id).single()),
    }), (data) => data?.profile && data?.driver));
    const p = card.profile;
    const d = card.driver;
    isPriorityDriver = Boolean(d.is_priority);
    // A driver's average moves slowly (500 rides, published after 12 h): kept 10 min per server copy.
    const driverStars = await once(`stars:${r.driver_id}`, () => briefly(`driverRating:${r.driver_id}`, 600000, () => accountRating(db, r.driver_id, "driver")));
    // Distinction du chauffeur, d’après le total de ses étoiles publiées : elle bouge très lentement.
    const badge = await once(`badge:${r.driver_id}`, () => briefly(`driverBadge:${r.driver_id}`, 3600000, async () => {
      const { DRIVER_BADGE_TIERS, earnedStars } = await import("./driver-achievements");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const stars = await earnedStars(supabaseAdmin, r.driver_id);
      const tier = [...DRIVER_BADGE_TIERS].reverse().find((item) => stars >= item.threshold);
      return tier ? { threshold: tier.threshold, name: tier.name } : null;
    }).catch(() => null));
    driver = {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      rating: driverStars.average,
      ratingCount: driverStars.count,
      badge,
      totalTrips: d.stats?.totalTrips,
      vehicle: { ...d.vehicle, operator: undefined, type: driverClass(d) },
      // A queued rider gets an ETA, never the previous passenger's detailed live trip.
      // Position ancienne ou jamais confirmée : rien, plutôt qu'une voiture affichée au mauvais endroit.
      location: r.status === "queued" || (!raw && actor !== r.driver_id && !currentFix(d.location)) ? null : d.location && { ...d.location, still: undefined, island: undefined, suspect: undefined, unconfirmed: undefined },
      // Priority is secret: only the driver viewing his own ride sees it, never the rider.
      isPriority: actor === r.driver_id ? isPriorityDriver : undefined,
    };
  }

  // Règle d'anonymat : pour les chauffeurs normaux (non prioritaires et non admins),
  // dès que la course est terminée, masquer les adresses exactes et différer la note de 12 h.
  const isDriverViewingOwnCompletedRide = actor === r.driver_id && r.status === "completed";
  const mustAnonymize = isDriverViewingOwnCompletedRide && !isPriorityDriver;

  const completedAgeMs = r.completed_at ? Date.now() - new Date(r.completed_at).getTime() : 0;
  const ratingDelayed = mustAnonymize && completedAgeMs < 12 * 3600 * 1000;

  const pickupClean = mustAnonymize
    ? {
        ...r.pickup,
        address: cityFromAddress(r.pickup?.address),
        city: cityFromAddress(r.pickup?.address),
        lat: null,
        lng: null,
      }
    : r.pickup;

  const dropoffClean = mustAnonymize
    ? {
        ...r.dropoff,
        address: cityFromAddress(r.dropoff?.address),
        city: cityFromAddress(r.dropoff?.address),
        lat: null,
        lng: null,
      }
    : r.dropoff;

  const cleanRating = ratingDelayed
    ? r.rating
      ? { ...r.rating, byRider: undefined, riderComment: undefined }
      : undefined
    : r.rating;

  const out = {
    ...r,
    fare: r.fare ? { ...r.fare, approachTracking: undefined, securityPickupOrigin: undefined, stopCheck: visibleStopCheck(r, actor), stopChecks: undefined, stopTimes: undefined, stopRequest: undefined, stopAnswer: undefined, endCheck: r.fare.endCheck && r.rider_id === actor ? { meters: r.fare.endCheck.meters } : undefined } : r.fare,
    pickup: pickupClean,
    dropoff: dropoffClean,
    stops: rideStops(r).map((stop) => (mustAnonymize ? { index: stop.index, address: cityFromAddress(stop.address), city: cityFromAddress(stop.address), lat: null, lng: null } : stop)),
    stopRequest: visibleStopRequest(r, actor),
    stopAnswer: actor === r.rider_id && CHAT_ACTIVE_STATUSES.includes(r.status) ? r.fare?.stopAnswer || undefined : undefined,
    rating: cleanRating,
    route: mustAnonymize ? undefined : r.route,
    messages: CHAT_ACTIVE_STATUSES.includes(r.status) ? visibleChatMessages(r.messages) : [],
    id: r.id,
    _id: r.id,
    createdAt: r.created_at,
    completedAt: r.completed_at,
    vehicleType: r.vehicle_type,
    driver,
    pin: r.rider_id === actor || r.is_test ? r.pin : undefined,
    isTest: Boolean(r.is_test),
    live_route: undefined,
  };
  if (r.status === "completed") {
    // Le débit et ses étapes restent au serveur ; chacun ne voit que ce qui le concerne.
    const { charge, charge_tip, charge_at, tip_until, hold_intent_id, ...payment } = r.payment || {};
    if (!raw || actor === r.driver_id || actor === r.rider_id) out.payment = payment;
    if (actor === r.rider_id) out.tip = riderTip(r);
    else if (tipOf(r)) out.tip = { amount: tipOf(r), thanked: Boolean(r.payment.tip_thanked_at) };
  }
  // Tant que personne n’a accepté, le passager ne sait pas à qui sa course est proposée.
  if (actor === r.rider_id && !raw) {
    out.dispatch_windows = undefined;
    out.offer_driver_id = undefined;
  }

  // Attacher les coordonnées du passager (nom, téléphone, note) au chauffeur
  if (r.rider_id && (actor === r.driver_id || raw)) {
    try {
      const [profile, riderStars] = await Promise.all([
        once(`rider:${r.rider_id}`, async () => db.from("profiles").select("name,phone,rating,avatar").eq("id", r.rider_id).single()),
        once(`riderStars:${r.rider_id}`, () => accountRating(db, r.rider_id, "rider")),
      ]);
      const rp = required(profile);
      out.rider = {
        name: raw ? rp.name || "Passager" : passengerDisplayName(rp.name),
        avatar: rp.avatar || "",
        phone: rp.phone || "",
        rating: riderStars.average,
        ratingCount: riderStars.count,
      };
    } catch {
      out.rider = { name: "Passager", phone: "", rating: 5.0 };
    }
  }

  if (r.status === "queued")
    out.chaining = await chainingForSerialization(db, r, (current) => liveRoute(db, current), mapboxRoute);
  if (["searching", "accepted", "arrived", "queued"].includes(r.status) && actor)
    out.cancellationPolicy = await cancellationPolicy(db, r, actor);

  if (raw) {
    const p = required(await once(`owner:${r.rider_id}`, async () => db.from("profiles").select("id,name,username").eq("id", r.rider_id).single()));
    out.riderId = p;
    out.driverId = driver;
  }
  return out;
}

async function mapboxRoute(a, b, options) {
  const token = mapboxServerToken();
  if (!token) {
    console.error("Mapbox Directions: MAPBOX_SERVER_TOKEN missing");
    return null;
  }
  try {
    const res = await fetch(directionsUrl(a, b, token, options), { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      console.error(`Mapbox Directions failed [${res.status}]: ${(await res.text()).slice(0, 500)}`);
      return null;
    }
    return routeFromMapbox(await res.json());
  } catch (e) {
    console.error("Mapbox Directions error", e?.message);
    return null;
  }
}
const routerScope = new AsyncLocalStorage();
async function routeBetween(a, b, options) {
  if (!validPoint(a) || !validPoint(b)) throw new Error("Adresses invalides");
  const scoped = routerScope.getStore();
  if (scoped) return scoped(a, b, options);
  // Mapbox driving-traffic only; an outage yields an explicitly approximate estimate without a road line.
  return (await mapboxRoute(a, b, options)) || approximateRoute([...(options?.via || []), b].reduce((sum, p, i, all) => {
    const from = i ? all[i - 1] : a;
    return sum + haversineDistance(from.lat, from.lng, p.lat, p.lng);
  }, 0));
}
/** Live leg driver → pickup/destination, shared by rider and driver through rides.live_route. */
async function liveRoute(admin, r) {
  const target = liveTarget(r);
  if (!target || !r.driver_id) return null;
  if (liveRouteFresh(r.live_route, r.status, Date.now(), target.leg)) return r.live_route;
  const d = required(await admin.from("drivers").select("location").eq("user_id", r.driver_id).single());
  if (!validPoint(d.location) || !currentFix(d.location) || !validPoint(target)) return null;
  // One Mapbox itinerary supplies geometry, distance and traffic-aware duration together.
  // Load-test rides never spend the Mapbox quota.
  const route = await (r.load_test ? osrmRouteBetween : routeBetween)(d.location, target, { steps: true });
  const at = new Date().toISOString();
  const value = {
    ...route,
    status: r.status,
    target: target.kind,
    leg: target.leg,
    at,
    trafficRoute: { ...route, status: r.status, target: target.kind, at },
  };
  required(await admin.from("rides").update({ live_route: value }).eq("id", r.id).eq("status", r.status));
  return value;
}
async function notifyChainedPromotion(admin, ride) {
  const { syncRiderIsland } = await import("./rider-island.server");
  await syncRiderIsland(admin, ride.id, "start");
  await pushUsers(admin, [ride.rider_id], {
    notification: {
      title: "Votre chauffeur est en route",
      body: "La course précédente est terminée. Votre chauffeur se dirige maintenant vers vous.",
    },
    data: { type: "ride_accepted", rideId: String(ride.id), path: "/dashboard" },
    android: { priority: "high", notification: { channel_id: "ride_offers", tag: `ride_accepted_${ride.id}` } },
  }).catch((error) => console.error("Notification de promotion enchaînée", error?.message || error));
}

// === src/lib/vtc.server.js (autour de la ligne 229) ===
async function pricingRuleRows(db) {
  return briefly("pricingRows", 15000, async () =>
    required(await db.from("pricing_rules").select("vehicle_type,rule").in("vehicle_type", Object.keys(DEFAULT_PRICING))),
  );
}
export async function estimates(db, a, b, stops = []) {
  const direct = await routeBetween(a, b, stops.length ? { via: stops } : undefined);
  const route = stops.length ? { ...direct, stops } : direct;
  // Tariffs change only from the admin: shared 15 s per server copy (every estimate and GPS fix read them).
  const rows = await pricingRuleRows(db);
  const rules = pricingRules(rows);
  const fares = Object.fromEntries(
    Object.entries(rules).map(([type, rule]) => [
      type,
      calculateFare(rule, route.distanceMeters, route.durationSeconds),
    ]),
  );
  return { route, estimates: fares, source: "strasdrive", pricingMode: "tariff", tariffVersion: TARIFF_VERSION };
}
// Load-test diagnostics: every outgoing call (database, auth, routing) made while serving a load-test
// account is timed, and a short summary rides back in the answer as `_db` (never for real accounts).
const dbTrace = new AsyncLocalStorage();
// Load awareness: every database call (REST) is timed to keep a running average per server copy.
// Above BUSY_DB_MS the server sheds optional work (see `serverBusy`) instead of collapsing.
const BUSY_DB_MS = 600;
// The last database calls of this server copy (duration, time). Busy only when enough recent calls
// (at least BUSY_MIN_CALLS in the last 20 s) have a median above BUSY_DB_MS: a few slow first calls
// after a quiet spell no longer trigger it.
const BUSY_MIN_CALLS = 30;
const dbCalls = [];
const dbLoad = { get avg() { return recentDbMedian(); } };
function noteDbCall(ms) {
  dbCalls.push([ms, Date.now()]);
  if (dbCalls.length > 100) dbCalls.splice(0, dbCalls.length - 100);
}
function recentDbMedian() {
  const since = Date.now() - 20000;
  const recent = dbCalls.filter(([, at]) => at >= since).map(([ms]) => ms).sort((a, b) => a - b);
  return recent.length ? recent[Math.floor(recent.length / 2)] : 0;
}
export function serverBusy() {
  const since = Date.now() - 20000;
  if (dbCalls.filter(([, at]) => at >= since).length < BUSY_MIN_CALLS) return false;
  return recentDbMedian() > BUSY_DB_MS;
}
function traceCall(trace, url, input, init, started) {
  const match = url.match(/\/(?:rest|auth|functions|storage)\/v1\/([^?]*)/);
  const label = match ? match[1].slice(0, 40) : url.replace(/^https?:\/\//, "").split(/[/?]/)[0];
  trace.push([label, String(init?.method || input?.method || "GET")[0], Date.now() - started]);
}
if (!globalThis.__vtcFetchTraced && typeof globalThis.fetch === "function") {
  globalThis.__vtcFetchTraced = true;
  const base = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const trace = dbTrace.getStore();
    const url = String(input?.url || input || "");
    const isDb = url.includes("/rest/v1/");
    if (!trace && !isDb) return base(input, init);
    const started = Date.now();
    try {
      return await base(input, init);
    } finally {
      if (isDb) noteDbCall(Date.now() - started);
      if (trace) traceCall(trace, url, input, init, started);
    }
  };
}
function traceSummary(trace, started) {
  const sorted = [...trace].sort((a, b) => b[2] - a[2]);
  return { n: trace.length, wall: Date.now() - started, sum: trace.reduce((t, x) => t + x[2], 0), avg: Math.round(dbLoad.avg), busy: serverBusy(), top: sorted.slice(0, 6) };
}
/** Même repère que l’API native : les deux doivent toujours être identiques en ligne. */
export const CORE_VERSION = "2026-12-30.1";

export async function handleVtc(input, context) {
  const path = String(input.path || '').split('?')[0];
  const money = /^(\/api\/(rides|rider\/cards|wallet|riders\/me\/debts|drivers\/me\/payouts|admin\/withdrawals|drivers\/me\/status|drivers\/me\/accepted-reservations\/start|riders\/me\/scheduled-requests))($|\/)/.test(path) && ((input.method || 'GET') !== 'GET' || /checkout|card-confirm|payouts/.test(path));
  const run = () => handleVtcWithMode(input, context);
  return money ? withPaymentLease(run) : run();
}
async function handleVtcWithMode(input, context) {
  if (!isLoadTestEmail(context.claims?.email)) return announceAfter(input, context, () => handleVtcRequest(input, context, false));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (!(await isLoadTestAccount(supabaseAdmin, context.userId)))
    return announceAfter(input, context, () => handleVtcRequest(input, context, false));
  // Every route computed while serving a load-test account uses OpenStreetMap, never Mapbox.
  const trace = [];
  const started = Date.now();
  const result = await dbTrace.run(trace, () =>
    announceAfter(input, context, () => routerScope.run(osrmRouteBetween, () => handleVtcRequest(input, context, true))),
  );
  if (result && typeof result === "object" && !Array.isArray(result)) return { ...result, _db: traceSummary(trace, started) };
  return result;
}
// Ride changes that the other participant's app must see at once (push, don't poll).
// Étapes que la Dynamic Island du client montre aussi.
const ISLAND_ACTIONS = new Set(["accept", "arrive", "start", "stop", "complete", "cancel", "cancel_no_show"]);
const LIVE_RIDE_ACTIONS = new Set(["accept", "arrive", "start", "complete", "cancel", "cancel_no_show", "messages", "attachment", "rate"]);
async function announceAfter(input, context, run) {
  const result = await run();
  if ((input.method || "GET") === "GET") return result;
  const match = String(input.path || "").match(/^\/api\/rides\/([0-9a-f-]{36})\/([\w-]+)$/i);
  const ringing = match?.[2] === "call" && input.body?.action === "start";
  let island = null;
  if (match && ISLAND_ACTIONS.has(match[2]) && !(match[2] === "stop" && !["accept", "arrive", "leave"].includes(input.body?.action))) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { syncRiderIsland } = await import("./rider-island.server");
    island = syncRiderIsland(supabaseAdmin, match[1], match[2]);
  }
  if (!match || (!ringing && !LIVE_RIDE_ACTIONS.has(match[2]))) {
    await island;
    return result;
  }
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: ride } = await supabaseAdmin
      .from("rides")
      .select("id,rider_id,driver_id,status,dispatch_windows")
      .eq("id", match[1])
      .maybeSingle();
    if (ride) {
      const event = match[2] === "messages" || match[2] === "attachment" || ringing ? "chat" : "ride";
      const people = [ride.rider_id, ride.driver_id].filter((id) => id && id !== context.userId);
      const sends = [publishLive(people, event, { rideId: ride.id, status: ride.status })];
      if (match[2] === "accept" || match[2] === "cancel") {
        const others = offeredDriverIds(ride).filter((id) => id !== ride.driver_id && id !== context.userId);
        sends.push(publishLive(others, "offer-closed", { rideId: ride.id, status: ride.status }));
      }
      await Promise.all(sends);
    }
  } catch (error) {
    console.error("Annonce temps réel", error?.message || error);
  }
  await island;
  return result;
}
const PLAN_PER_POLL = 2;
// A driver poll advances a ride's dispatch only when the rider app missed its step by this long.
const RESCUE_LATE_MS = 5000;
const DISPATCH_DRIVER_COLUMNS =
  "id,user_id,is_online,is_approved,is_priority,location,vehicle,vehicle_class,accepts_classes,trip_prefs,cash_debt_exempt,documents_override,updated_at";
// Planning may reuse the available-driver list for this long (kept in memory); acceptance
// still re-checks everything in SQL, so a driver who became busy meanwhile only loses a turn.
const PLANNING_POOL_MS = 5000;
// A free driver's fix is stored again only after this long or this distance.
const IDLE_LOCATION_REFRESH_MS = 25000;
const IDLE_LOCATION_MOVE_METERS = 250;
/** Whether a searching ride must be re-planned now: no step yet, a private offer, or its window ended. */
function rideNeedsPlanning(ride, now = Date.now()) {
  if (!ride.dispatch_phase || ride.dispatch_phase === "private") return true;
  const deadline = Date.parse(nextDispatchDeadline(ride) || ride.offer_expires_at || "");
  return !Number.isFinite(deadline) || deadline <= now;
}
async function handleVtcRequest(input, context, loadTestRequest) {
  const { path, method = "GET", body = {} } = input;
  const url = new URL(path, "http://app");
  const p = url.pathname;
  const q = url.searchParams;
  const db = context.supabase,
    uid = context.userId;
  // On the hot polls only (offers, ride status, GPS fixes), roles are reused 30 s and the profile 3 s per account;
  // every other request and every write reads them fresh. Each poll used to cost 2 extra database
  // round trips, ~600 req/s at 300 drivers + 300 riders (load test, Dec 2026).
  const hotRead =
    (method === "GET" && (p === "/api/drivers/offers" || p === "/api/rides/active" || /^\/api\/rides\/[0-9a-f-]{36}$/i.test(p))) ||
    (method === "POST" && p === "/api/drivers/location");
  const cachedOk = (r) => (r.error ? Promise.reject(r.error) : r);
  // Hot polls read roles and profile in one database call (request_context, created by Lovable);
  // otherwise, or while it does not exist, the two reads below.
  // request_context reads fresh (no cache), so every request uses it, writes included: one call
  // instead of two (X-Large test, Dec 2026: 2 400 profile + 1 800 role reads still went out alone).
  const { supabaseAdmin: adminEarly } = await import("@/integrations/supabase/client.server");
  const grouped = await rpcOr(adminEarly, "request_context", { p_user: uid }, async () => null, (data) => Array.isArray(data?.roles));
  const [rolesResult, profileResult] = grouped
    ? [{ data: grouped.roles.map((role) => ({ role })), error: null }, { data: grouped.profile || null, error: null }]
    : await Promise.all([
    hotRead
      ? briefly(`roles:${uid}`, 30000, async () => cachedOk(await db.from("user_roles").select("role").eq("user_id", uid))).catch((error) => ({ error }))
      : db.from("user_roles").select("role").eq("user_id", uid),
    hotRead
      ? briefly(`profile:${uid}`, 3000, async () => cachedOk(await db.from("profiles").select("*").eq("id", uid).maybeSingle())).catch((error) => ({ error }))
      : db.from("profiles").select("*").eq("id", uid).maybeSingle(),
  ]);
  const roles = required(rolesResult);
  const role = roles.some((r) => r.role === "admin")
    ? "admin"
    : roles.some((r) => r.role === "driver")
      ? "driver"
      : "rider";
  const canDrive = roles.some((r) => r.role === "driver");
  const { phoneAccessAllowed } = await import('./phone-verification');
  if (!phoneAccessAllowed(required(profileResult), p)) throw new Error('Vérifiez votre téléphone pour terminer votre inscription.');
  if (p.startsWith("/api/admin/") && role !== "admin") throw new Error("Accès administrateur requis");
  if (p.startsWith("/api/drivers/me") && !canDrive) throw new Error("Accès chauffeur requis");
  // RLS has verified the role; privileged operations below use only the verified caller identity.
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  // Load-test accounts (verified e-mail domain, then the service-role list) stay in their own world.
  if (p === '/api/admin/payment-mode') {
    if (method === 'GET') return paymentConfiguration();
    if (method === 'POST') return changePaymentEnvironment(admin, uid, body);
    throw new Error('Méthode non autorisée');
  }
  const sandbox = loadTestRequest === true;
  if (!sandbox && (method !== 'GET' || /checkout|card-confirm/.test(p)) && /^(\/api\/(rides|rider\/cards|wallet|riders\/me\/debts|drivers\/me\/payouts|drivers\/me\/status|drivers\/me\/accepted-reservations\/start|riders\/me\/scheduled-requests))($|\/)/.test(p)) {
    const mode = await paymentEnvironment();
    const testAccount = /@sandbox\.strasdrive\.fr$/i.test(context.claims?.email || '');
    if (mode === 'live' && testAccount) throw new Error('Compte de test : paiements et courses réels interdits');
    if (mode === 'sandbox' && !testAccount) throw new Error('Le site est en mode test. Les courses sont réservées aux comptes de test');
  }

  if (sandbox) {
    const blocked = loadTestBlocked(p, method);
    if (blocked) throw new Error(blocked);
  }
  const ownPool = async () => sameWorld(sandbox, await dispatchPool(admin));
  // Unpaid balances block every new booking, checked here on the server for web and native alike.
  const guardUnpaid = async () => {
    const debts = await import("./rider-debts.server");
    if (await debts.debtEnabled(admin)) await debts.assertNoUnpaidBalance(admin, uid, body.deviceKey);
  };
  if (p === "/api/app-logs") {
    if (method !== "POST") throw new Error("Méthode non autorisée");
    const { recordAppErrors } = await import("./app-errors.server");
    return recordAppErrors(admin, { uid, role: role === "admin" ? "admin" : canDrive ? "chauffeur" : "client", body });
  }
  if (p === "/api/riders/me/debts" && method === "GET") {
    const { riderDebtView } = await import("./rider-debts.server");
    return riderDebtView(admin, uid);
  }
  if (p === "/api/admin/regulations") {
    const watch = await import("./vtc-regulations.server");
    if (method === "GET") return watch.listRegulations(admin);
    if (method !== "POST") throw new Error("Méthode non autorisée");
    if (body.action === "review") return watch.reviewRegulation(admin, body.id);
    if (body.action !== "check") throw new Error("Action inconnue");
    await watch.checkRegulations(admin);
    return watch.listRegulations(admin);
  }
  if (p === "/api/admin/identities") {
    const identities = await import("./identity.server");
    if (method === "GET") return q.get("q") ? identities.searchIdentities(admin, q.get("q")) : identities.listIdentities(admin);
    if (method !== "POST") throw new Error("Méthode non autorisée");
    return identities.decideIdentity(admin, uid, body);
  }
  if (p === "/api/admin/vehicles") {
    const review = await import("./vehicle-review.server");
    if (method === "GET") return review.listVehicleReviews(admin);
    if (method !== "POST") throw new Error("Méthode non autorisée");
    return review.reviewVehicle(admin, body);
  }
  if (p === "/api/fleet" && method === "POST") return (await import("./fleet.server")).fleetRequest(context, body);
  if (p === "/api/admin/debts") {
    const { adminDebts } = await import("./rider-debts.server");
    return adminDebts(admin, uid, method, body, q);
  }
  const profile = required(profileResult);
  if (!profile) throw new Error("ACCOUNT_UNAVAILABLE");

  if (p === "/api/users/me/live" && method === "GET") {
    const driver = canDrive ? required(await admin.from("drivers").select("*").eq("user_id", uid).maybeSingle()) : null;
    const { driverAccess } = await import("./driver-warnings.server");
    const access = driver ? await driverAccess(admin, uid, driver) : { suspended: false };
    const current = required(
      await admin
        .from("rides")
        .select("id,driver_id,rider_id,status")
        .or(`driver_id.eq.${uid},rider_id.eq.${uid}`)
        .in("status", active)
        .limit(2),
    );
    return {
      role,
      canDrive,
      realtime: liveConnection(uid),
      suspended: access.suspended,
      hasDriverRide: current.some((r) => r.driver_id === uid),
      hasActiveRide: current.length > 0,
      revision: JSON.stringify([
        role,
        canDrive,
        profile.name,
        profile.phone,
        profile.balance,
        driver?.is_approved,
        driver?.is_online,
        driver?.is_priority,
        driver?.vehicle_class,
        driver?.accepts_classes,
        driver?.vehicle,
        driver?.trip_prefs,
        access.suspended,
      ]),
      buildId: typeof __STRASDRIVE_BUILD_ID__ === "string" ? __STRASDRIVE_BUILD_ID__ : null,
    };
  }

  // Gestion des cartes du passager : identité issue de la session, jamais du corps de requête.
  if (p === "/api/rider/cards" && method === "GET") {
    if (sandbox) return { cards: [LOAD_TEST_CARD] };
    const { listRiderCards } = await import("./vtc-card-hold.server.js");
    return { cards: await listRiderCards(admin, uid) };
  }
  if (p === "/api/rider/cards/setup" && method === "POST") {
    const { createCardSetupIntent } = await import("./vtc-card-hold.server.js");
    return createCardSetupIntent(admin, { userId: uid, email: context.email || profile.email });
  }
  if (p === "/api/rider/cards/hosted-setup" && method === "POST") {
    const { createCardSetupSession } = await import("./vtc-card-hold.server.js");
    return createCardSetupSession(admin, {
      userId: uid,
      email: context.email || profile.email,
      returnUrl: `${process.env.APP_URL || "https://strasdrive.fr"}/wallet`,
    });
  }
  if (p === "/api/rider/cards/hosted-save" && method === "POST") {
    const { completeCardSetupSession } = await import("./vtc-card-hold.server.js");
    return { card: await completeCardSetupSession(admin, { userId: uid, sessionId: body.sessionId }) };
  }
  if (p === "/api/rider/cards/save" && method === "POST") {
    const { saveRiderCard } = await import("./vtc-card-hold.server.js");
    const card = await saveRiderCard(admin, {
      userId: uid,
      paymentMethodId: body.paymentMethodId,
      isDefault: body.isDefault ?? true,
    });
    return { card };
  }
  if (p === "/api/rider/cards/delete" && method === "POST") {
    const { deleteRiderCard } = await import("./vtc-card-hold.server.js");
    return deleteRiderCard(admin, { userId: uid, cardId: body.cardId });
  }
  if (p === "/api/rider/cards/default" && method === "POST") {
    const { setDefaultRiderCard } = await import("./vtc-card-hold.server.js");
    return setDefaultRiderCard(admin, { userId: uid, cardId: body.cardId });
  }
  if (p.startsWith("/api/rider/cards")) throw new Error("Méthode non autorisée");

  if (p === "/api/admin/chat-evidence") {
    if (method === "GET") return adminChatEvidence(admin, q);
    if (method === "POST") return handleAdminReportAction(admin, body);
    throw new Error("Méthode non autorisée");
  }

  if (p === "/api/admin/content-reports") {
    if (method === "GET") {
      const rows = required(
        await admin
          .from("contact_messages")
          .select("id,topic,name,message,created_at,status")
          .in("topic", ["safety", "safety_reviewed"])
          .order("created_at", { ascending: false })
          .limit(200),
      );
      return {
        reports: rows.flatMap((row) => {
          try {
            const item = JSON.parse(row.message);
            return item.type === "ride_chat_report_v1"
              ? [{ ...item, id: row.id, status: row.topic === "safety_reviewed" ? "reviewed" : "pending" }]
              : [];
          } catch {
            return [];
          }
        }),
      };
    }
    if (method === "POST") {
      const id = String(body.id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Signalement invalide");
      const rows = required(
        await admin.from("contact_messages").select("id,message").eq("id", id).eq("topic", "safety").limit(1),
      );
      if (!rows.length) throw new Error("Signalement introuvable");
      let parsed;
      try {
        parsed = JSON.parse(rows[0].message);
      } catch {
        throw new Error("Signalement invalide");
      }
      if (parsed.type !== "ride_chat_report_v1") throw new Error("Signalement invalide");
      required(
        await admin.from("contact_messages").update({ topic: "safety_reviewed" }).eq("id", id).eq("topic", "safety"),
      );
      return { ok: true };
    }
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/admin/monitoring") {
    if (method !== "GET") throw new Error("Méthode non autorisée");
    const { readSiteActivity } = await import("./site-monitoring.server");
    return readSiteActivity(admin);
  }
  if (p === "/api/users/me/assistant") {
    const consent = await import("./assistant-consent.server");
    if (method === "GET") return { choice: await consent.assistantChoice(admin, uid) };
    if (method === "POST") return consent.setAssistantChoice(admin, uid, body.choice);
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/users/me/blocks") {
    if (method !== "GET") throw new Error("Méthode non autorisée");
    return { blocks: await listUserBlocks(admin, uid) };
  }
  if (p === "/api/users/me/export") {
    if (method !== "GET") throw new Error("Méthode non autorisée");
    const { page, until, from, to } = exportPageOptions(q);
    const driver =
      page === 0 && role === "driver"
        ? required(await db.from("drivers").select("*").eq("user_id", uid).maybeSingle())
        : undefined;
    const rows = required(
      await db
        .from("rides")
        .select("*")
        .or(`rider_id.eq.${uid},driver_id.eq.${uid}`)
        .lte("created_at", until)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    const walletRows = required(
      await db
        .from("wallet_transactions")
        .select("*")
        .eq("user_id", uid)
        .lte("created_at", until)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    const documents =
      page === 0 && role === "driver"
        ? required(await db.from("driver_documents").select("*").eq("user_id", uid)).map(docShape)
        : undefined;
    const email = context.claims.email;
    const escapedEmail = String(email || "").replace(/[\\%_]/g, "\\$&");
    const supportByEmail = email
      ? required(
          await admin
            .from("contact_messages")
            .select("id,email,topic,message,status,created_at,resolved_at")
            .ilike("email", escapedEmail)
            .lte("created_at", until)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        )
      : [];
    const supportByUser = required(
      await admin
        .from("contact_messages")
        .select("id,email,topic,message,status,created_at,resolved_at")
        .eq("topic", "driver_conversation")
        .like("message", '%"userId":"' + uid + '"%')
        .lte("created_at", until)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    );
    const supportRows = [
      ...new Map(
        [...supportByEmail.slice(0, PERSONAL_DATA_PAGE_SIZE), ...supportByUser.slice(0, PERSONAL_DATA_PAGE_SIZE)].map(
          (row) => [row.id, row],
        ),
      ).values(),
    ].filter((row) => supportOwnedBy(row, uid, email));
    return {
      exportedAt: until,
      ...(page === 0
        ? {
            account: { email: email || "", role, consent: context.claims.user_metadata?.consent || null },
            profile,
            driver,
            documents,
          }
        : {}),
      rides: rows
        .slice(0, PERSONAL_DATA_PAGE_SIZE)
        .map(
          ({
            pin,
            offer_driver_id,
            offer_expires_at,
            destination_activation_id,
            destination_driver_id,
            declined,
            ...rest
          }) => rest,
        ),
      walletTransactions: walletRows.slice(0, PERSONAL_DATA_PAGE_SIZE),
      supportRequests: supportRows,
      pagination: {
        page,
        hasMore: [rows, walletRows, supportByEmail, supportByUser].some(
          (items) => items.length > PERSONAL_DATA_PAGE_SIZE,
        ),
      },
    };
  }
  if (p === "/api/users/me/driver-application") {
    if (method === "GET") {
      const { data, error } = await admin
        .from("driver_applications")
        .select("status,created_at,reviewed_at")
        .eq("user_id", uid)
        .maybeSingle();
      if (error) throw new Error("Impossible de charger votre candidature.");
      return { application: data || null, canDrive };
    }
    if (method === "POST") {
      if (canDrive) throw new Error("Votre compte possède déjà un espace chauffeur.");
      // Enforce the same complete document acknowledgment on the server.
      const { REQUIRED_DOCUMENTS } = await import("./vtc-documents");
      const confirmed = Array.isArray(body.confirmedDocuments) ? body.confirmedDocuments : [];
      if (!REQUIRED_DOCUMENTS.every((spec) => confirmed.includes(spec.type)))
        throw new Error("Confirmez que vous possédez tous les documents obligatoires avant de candidater.");

      const { data: existing, error: readError } = await admin
        .from("driver_applications")
        .select("status")
        .eq("user_id", uid)
        .maybeSingle();
      if (readError) throw new Error("Impossible de vérifier votre candidature.");
      if (existing) return { application: existing, alreadySubmitted: true };
      const { data, error } = await admin
        .from("driver_applications")
        .insert({ user_id: uid, status: "pending" })
        .select("status,created_at")
        .single();
      if (error?.code === "23505") return { application: { status: "pending" }, alreadySubmitted: true };
      if (error) throw new Error("Impossible d'envoyer la candidature.");
      return { application: data };
    }
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/admin/driver-applications") {
    if (method === "GET") {
      const { data, error } = await admin
        .from("driver_applications")
        .select("user_id,status,created_at,reviewed_at")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw new Error("Impossible de charger les candidatures.");
      const users = await Promise.all(
        (data || []).map(async (application) => {
          const { data: person } = await admin
            .from("profiles")
            .select("name,username,phone")
            .eq("id", application.user_id)
            .maybeSingle();
          const { data: auth } = await admin.auth.admin.getUserById(application.user_id);
          return {
            ...application,
            name: person?.name || "Client",
            username: person?.username || "",
            phone: person?.phone || "",
            email: auth?.user?.email || "",
          };
        }),
      );
      return { applications: users };
    }
    if (method === "POST") {
      const target = String(body.userId || "");
      if (!/^[0-9a-f-]{36}$/i.test(target)) throw new Error("Client invalide");
      if (body.action === "accept") {
        const { error } = await admin.rpc("accept_driver_application", { p_user_id: target, p_admin_id: uid });
        if (error)
          throw new Error(
            "Impossible d'accepter la candidature. Vérifiez que la migration et le profil chauffeur sont configurés.",
          );
        return { ok: true };
      }
      if (body.action === "reject") {
        const { data, error } = await admin
          .from("driver_applications")
          .update({ status: "rejected", reviewed_at: new Date().toISOString(), reviewed_by: uid })
          .eq("user_id", target)
          .eq("status", "pending")
          .select("user_id");
        if (error || !data?.length) throw new Error("Candidature déjà traitée ou introuvable");
        return { ok: true };
      }
      throw new Error("Action invalide");
    }
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/users/me/mode") {
    if (method !== "POST") throw new Error("Méthode non autorisée");
    return switchAccountMode(admin, { uid, canDrive, mode: body.mode });
  }
  if (p === "/api/users/me/support") {
    if (method === "GET") return personalSupportRequests(admin, uid, context.claims.email, Number(q.get("page") || 0));
    // Retirée de l’Inbox du client seulement : l’administration garde sa copie.
    if (method === "DELETE") return hideDriverSupportThread(admin, { uid, email: context.claims.email, id: body.id, expectedUpdatedAt: body.expectedUpdatedAt });
    if (method === "POST") {
      const sent = await sendSupportMessage(admin, { uid, email: context.claims.email, name: profile.name, role, body });
      return role === "admin" ? sent : (await import("./support-bot.server")).withBotAnswer(admin, sent, { uid, role });
    }
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/users/me/deletion-request" && method === "POST") {
    // Suppression immédiate et autonome du compte (exigence Apple 5.1.1(v) et RGPD)
    // Fail closed before any irreversible Stripe operation. The database RPC
    // must enforce the same rules transactionally (see Supabase migration).
    const linkedChecks = [
      ["rides", "rider_id", ["accepted", "arrived", "in_progress", "queued"]],
      ["rides", "driver_id", ["accepted", "arrived", "in_progress", "queued"]],
    ];
    for (const [table, column, statuses] of linkedChecks) {
      const { data, error } = await admin
        .from(table)
        .select("id")
        .eq(column, uid)
        .in("status", statuses)
        .eq("is_test", false)
        .limit(1);
      if (error) throw new Error(error.message);
      if (data.length) throw new Error("Une course est en cours. Terminez-la avant de supprimer le compte.");
    }
    const closure = await import("./account-closure.server");
    const problem = await closure.closureProblem(admin, uid, { balance: profile.balance, driver: canDrive });
    if (problem) throw new Error(problem);
    const financial = await closure.hasFinancialRecords(admin, uid);
    const { data: files, error: listError } = await admin.storage.from(DOCUMENTS_BUCKET).list(uid, { limit: 1000 });
    if (listError) throw new Error(listError.message);
    if ((files || []).length === 1000)
      throw new Error("Trop de documents à effacer automatiquement. Contactez l'assistance.");
    const { closeGoldBillingForDeletedAccount } = await import("./driver-gold.server");
    await closeGoldBillingForDeletedAccount(admin, uid);
    await (await import("./fleet-documents.server")).clearDriverFleetDocuments(admin, uid);
    if (financial) return closure.anonymizeAccount(admin, { uid, email: context.claims.email, driver: canDrive, files: files || [], bucket: DOCUMENTS_BUCKET });
    await (await import("./scheduled-rides.server")).clearPlans(admin, uid);
    await (await import("./identity.server")).clearIdentity(admin, uid);
    const removed = required(await admin.rpc("admin_delete_account", { _user: uid }));
    required(await admin.from("push_tokens").delete().eq("user_id", uid));
    required(
      await admin
        .from("contact_messages")
        .delete()
        .eq("topic", "driver_conversation")
        .like("message", '%"userId":"' + uid + '"%'),
    );
    if ((files || []).length) {
      const { error: removeError } = await admin.storage
        .from(DOCUMENTS_BUCKET)
        .remove(files.map((f) => `${uid}/${f.name}`));
      if (removeError) throw new Error(removeError.message);
    }
    const { error } = await admin.auth.admin.deleteUser(uid);
    if (error && !/not.?found/i.test(error.message))
      throw new Error(`Données effacées, mais l'accès au compte n'a pas pu être supprimé : ${error.message}`);
    return { ok: true, removed };
  }
  if (/^\/api\/users\/me\/(avatar|identity|email\/)/.test(p)) return (await import("./identity.server")).accountRequest(admin, { p, method, body, uid, name: profile.name });
  if (p === '/api/users/me/phone/send' || p === '/api/users/me/phone/verify') {
    if (method !== 'POST') throw new Error('Méthode non autorisée');
    const sms = await import('./phone-verification.server');
    if (p.endsWith('/send')) return sms.sendPhoneCode(admin, { scope: 'change', uid, phone: body.phone, requester: uid });
    return sms.verifyPhoneCode(admin, { scope: 'change', uid, id: body.id, code: body.code });
  }
  if (p === "/api/users/me") {
    if (method === "PATCH") {
      const payload = {};
      if (typeof body.name === "string") {
        const { cleanName, sameName } = await import("./identity");
        if (sameName(body.name, profile.name)) delete body.name;
        else {
          body.name = cleanName(body.name);
          await (await import("./identity.server")).assertNameFree(admin, uid, profile.name, body.name);
        }
      }
      if (typeof body.phone === 'string') {
        const { phoneNeedsProof } = await import('./phone-verification');
        if (!PHONE_SMS_ENABLED) {
          if (phoneNeedsProof(profile.phone, body.phone))
            required(await admin.from("profiles").update({ phone: contactPhone(body.phone), phone_verified_at: null }).eq("id", uid));
        } else if (phoneNeedsProof(profile.phone, body.phone) || profile.phone_verification_required) {
          const { applyPhoneProof } = await import('./phone-verification.server');
          await applyPhoneProof(admin, uid, body.phoneVerificationId, body.phone);
        }
      }
      for (const k of ["name", "username"])
        if (typeof body[k] === "string") payload[k] = body[k].slice(0, 100);
      if (Object.keys(payload).length) required(await db.from("profiles").update(payload).eq("id", uid));
    }
    // Numéro donné à l'inscription, sans code SMS : rangé dans le profil à la première ouverture.
    const given = context.claims?.user_metadata?.phone;
    if (!PHONE_SMS_ENABLED && method === "GET" && !profile.phone && typeof given === "string" && given) {
      const { error } = await admin.from("profiles").update({ phone: given.slice(0, 20) }).eq("id", uid);
      if (!error) profile.phone = given.slice(0, 20);
    }
    const fresh = method === "PATCH" ? required(await db.from("profiles").select("*").eq("id", uid).single()) : profile;
    const mode = q.get("view") === "driver" && canDrive ? "driver" : "rider";
    const [rating, ownedFleet] = await Promise.all([
      accountRating(admin, uid, mode),
      // A fleet manager's apps open the fleet space instead of the passenger screens.
      admin.from("sd_fleets").select("name").eq("owner_id", uid).maybeSingle().then((r) => r.data, () => null),
    ]);
    return {
      user: {
        ...profileShape(fresh, context.claims.email),
        rating,
        role,
        canDrive,
        fleetManager: Boolean(ownedFleet),
        fleetName: ownedFleet?.name || "",
      },
    };
  }
  if (p === "/api/geo/search") return sandbox ? geoSearch(q, fetch, "osm") : geoSearch(q);
  if (p === "/api/maps/speed-cameras" && method === "GET") {
    requireCameraReader(role);
    return speedCameras(q.get("bbox"));
  }
  if (p === "/api/rides/estimate") {
    const quote = await compensatedQuote(admin, uid, await estimates(admin, body.pickup, body.dropoff, cleanStops(body.stops)));
    const { favoriteForQuote } = await import("./private-clients.server");
    const favorite = await favoriteForQuote(admin, uid, validPoint(body.pickup), quote, {
      loadPool: async () => (await ownPool()).filter((driver) => !driver.chainCandidate),
      routeBetween,
    }).catch(() => null);
    // Only an admin-designated priority driver, using the authenticated
    // passenger estimate, may inspect the origin of each quoted price.
    const priorityDriver = canDrive
      ? required(await admin.from("drivers").select("is_priority").eq("user_id", uid).maybeSingle())
      : null;
    return { ...quote, favorite, remaining: !canDrive && Number(profile.balance) > 0 ? Number(profile.balance) : 0, showPriorityPriceSource: priorityDriver?.is_priority === true };
  }
  if (p === "/api/drivers/me/accepted-reservations" && method === "GET") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const rows = required(
      await admin
        .from("rider_scheduled_requests")
        .select(
          "id,kind,transport_type,transport_number,scheduled_at,pickup_address,dropoff_address,payment_method,status,estimated_price,created_at",
        )
        .eq("favorite_driver_id", uid)
        .in("status", ["confirmed", "modified_pending"])
        .gte("scheduled_at", new Date().toISOString())
        .order("scheduled_at", { ascending: true })
        .limit(100),
    );
    // Points de départ et d’arrivée pour la carte ; la route seulement pour la prochaine course.
    const { canceledForDriver, readPlans, startedRides } = await import("./scheduled-rides.server");
    const [plans, canceled, started] = await Promise.all([rows.length ? readPlans(admin, rows.map((row) => row.id)) : new Map(), canceledForDriver(admin, uid), startedRides(admin, rows)]);
    // Déjà partie (ou refusée par lui) : elle n’est plus dans ses réservations.
    const waiting = (ride) => !ride || (ride.status === "searching" && !(ride.declined || []).includes(uid));
    const reservations = rows.filter((row) => waiting(started.get(row.id))).map((row) => ({ ...row, pickup: plans.get(row.id)?.pickup || null, dropoff: plans.get(row.id)?.dropoff || null }));
    const next = reservations[0];
    if (next?.pickup && next.dropoff) {
      const { lat, lng } = next.pickup;
      const route = await briefly(`resaRoute:${next.id}:${lat},${lng}:${next.dropoff.lat},${next.dropoff.lng}`, 21600000, () => mapboxRoute(next.pickup, next.dropoff));
      next.routeGeometry = route?.geometry || null;
    }
    return { reservations, canceled };
  }
  if (p === "/api/drivers/me/accepted-reservations/start" && method === "POST") {
    const accept = (rideId) => {
      const request = { path: `/api/rides/${rideId}/accept`, method: "POST", body: {} };
      return announceAfter(request, context, () => handleVtcRequest(request, context, loadTestRequest));
    };
    return (await import("./scheduled-rides.server")).startReservation(admin, uid, body.id, { launch: launchScheduledRide, accept, routeBetween });
  }
  if (p === "/api/drivers/me/accepted-reservations/seen" && method === "POST") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    return (await import("./scheduled-rides.server")).dismissCanceled(admin, uid, body.ids);
  }
  if (p === "/api/drivers/me/accepted-reservations/cancel" && method === "POST") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const id = String(body.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Réservation invalide");
    // The driver withdraws: the reservation returns to pending so another driver can take it.
    const released = required(
      await admin
        .from("rider_scheduled_requests")
        .update({ status: "pending", favorite_driver_id: null })
        .eq("id", id)
        .eq("favorite_driver_id", uid)
        .in("status", ["confirmed", "modified_pending"])
        .select("id")
        .maybeSingle(),
    );
    if (!released) throw new Error("Cette réservation n’est plus annulable");
    return (await import("./scheduled-rides.server")).openToOthers(admin, uid, id);
  }
  if (p === "/api/drivers/me/accepted-reservations/confirm-change" && method === "POST") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const id = String(body.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Réservation invalide");
    const row = required(
      await admin
        .from("rider_scheduled_requests")
        .update({ status: "confirmed" })
        .eq("id", id)
        .eq("favorite_driver_id", uid)
        .eq("status", "modified_pending")
        .gt("scheduled_at", new Date().toISOString())
        .select("id")
        .maybeSingle(),
    );
    if (!row) throw new Error("Cette modification n’est plus disponible");
    return { ok: true };
  }
  if (p === "/api/drivers/me/advance-reservations/decline" && method === "POST") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    return (await import("./scheduled-rides.server")).openToOthers(admin, uid, body.id);
  }
  if (p === "/api/drivers/me/advance-reservations/accept" && method === "POST") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const id = String(body.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Réservation invalide");
    if (heldForFavorite((await (await import("./scheduled-rides.server")).readPlans(admin, [id])).get(id), uid)) throw new Error("Cette réservation n’est plus disponible");
    const driver = required(
      await admin.from("drivers").select("user_id,is_online,is_approved").eq("user_id", uid).single(),
    );
    const { driverAccess } = await import("./driver-warnings.server");
    if ((await driverAccess(admin, uid, driver)).suspended) throw new Error("DRIVER_SUSPENDED");
    if (!driver.is_online) throw new Error("Passez en ligne pour accepter une réservation");
    const updated = required(
      await admin
        .from("rider_scheduled_requests")
        .update({ status: "confirmed", favorite_driver_id: uid })
        .eq("id", id)
        .eq("kind", "transport")
        .eq("status", "pending")
        .gt("scheduled_at", new Date().toISOString())
        .select("id,scheduled_at,transport_type,transport_number")
        .maybeSingle(),
    );
    if (!updated) throw new Error("Cette réservation n’est plus disponible");
    return { reservation: updated };
  }
  if (p === "/api/drivers/me/advance-reservations" && method === "GET") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    if (sandbox) return { reservations: [] };
    const rows = required(
      await admin
        .from("rider_scheduled_requests")
        .select(
          "id,kind,transport_type,transport_number,scheduled_at,pickup_address,dropoff_address,payment_method,status,estimated_price,created_at",
        )
        .eq("kind", "transport")
        .eq("status", "pending")
        .is("favorite_driver_id", null)
        .gte("scheduled_at", new Date().toISOString())
        .order("scheduled_at", { ascending: true })
        .limit(80),
    );
    // Course réservée au chauffeur favori du client : les autres ne la voient qu'après son refus ou son délai.
    const repeated = rows.filter((row) => row.transport_number === RECURRING_NUMBER).map((row) => row.id);
    const plans = repeated.length ? await (await import("./scheduled-rides.server")).readPlans(admin, repeated) : new Map();
    return { reservations: rows.filter((row) => !heldForFavorite(plans.get(row.id), uid)).slice(0, 15) };
  }
  if (p === "/api/riders/me/transport-board" && method === "GET") {
    return discoverBoard(q.get("day") || parisDay());
  }
  if (p === "/api/riders/me/scheduled-requests") {
    const reservations = await import("./scheduled-rides.server");
    if (method === "GET") return reservations.listReservations(admin, uid);
    if (method === "POST") {
      await guardUnpaid();
      const kind = body.kind;
      if (!["transport", "recurring"].includes(kind)) throw new Error("Type de réservation invalide");
      const pickup = String(body.pickupAddress || "")
        .trim()
        .slice(0, 240);
      const dropoff = String(body.dropoffAddress || "")
        .trim()
        .slice(0, 240);
      if (pickup.length < 5 || dropoff.length < 5) throw new Error("Indiquez les deux adresses complètes");
      if (body.paymentMethod === "card" && !sandbox) {
        const { listRiderCards } = await import("./vtc-card-hold.server.js");
        if (!(await listRiderCards(admin, uid)).length) throw new Error("Ajoutez d’abord une carte bancaire, ou choisissez les espèces.");
      }
      if (kind === "recurring") return reservations.createRecurring(admin, uid, body, { pickup, dropoff });
      const payload = { rider_id: uid, kind, pickup_address: pickup, dropoff_address: dropoff };
      if (kind === "transport") {
        const number = String(body.transportNumber || "")
          .trim()
          .toUpperCase();
        const date = new Date(body.scheduledAt);
        if (
          !["flight", "train"].includes(body.transportType) ||
          !/^[A-Z0-9 -]{2,24}$/.test(number) ||
          !Number.isFinite(date.getTime()) ||
          date.getTime() < Date.now()
        )
          throw new Error("Numéro de vol/train ou date invalide");
        Object.assign(payload, {
          transport_type: body.transportType,
          transport_number: number,
          scheduled_at: date.toISOString(),
          payment_method: ["cash", "card", "wallet"].includes(body.paymentMethod) ? body.paymentMethod : null,
          estimated_price:
            body.estimatedPrice != null &&
            body.estimatedPrice !== "" &&
            Number.isFinite(Number(body.estimatedPrice)) &&
            Number(body.estimatedPrice) >= 0
              ? Number(body.estimatedPrice)
              : null,
          adjustment_consent: body.adjustmentConsent === true,
        });
      }
      const row = required(await db.from("rider_scheduled_requests").insert(payload).select("*").single());
      await reservations.savePlan(admin, row.id, reservations.planFrom(body, uid));
      return { request: { ...row, vehicle_type: reservations.planFrom(body, uid).vehicleType } };
    }
    if (method === "DELETE") {
      const id = String(body.id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Identifiant invalide");
      const [canceled] = await reservations.cancelReservations(admin, uid, [id]);
      if (!canceled) throw new Error("Cette réservation ne peut plus être annulée");
      return { ok: true };
    }
    if (method === "PATCH") {
      if (body.groupId) return reservations.updateRecurring(admin, uid, body);
      const id = String(body.id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Identifiant invalide");
      const pickup = String(body.pickupAddress || "")
        .trim()
        .slice(0, 240);
      const dropoff = String(body.dropoffAddress || "")
        .trim()
        .slice(0, 240);
      if (pickup.length < 5 || dropoff.length < 5) throw new Error("Indiquez les deux adresses complètes");
      const date = new Date(body.scheduledAt);
      if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now())
        throw new Error("Choisissez une date et une heure futures");
      const existing = required(
        await admin
          .from("rider_scheduled_requests")
          .select("favorite_driver_id,status,scheduled_at")
          .eq("id", id)
          .eq("rider_id", uid)
          .eq("kind", "transport")
          .in("status", ["pending", "confirmed", "modified_pending"])
          .maybeSingle(),
      );
      if (!existing) throw new Error("Cette réservation ne peut plus être modifiée");
      if ((await reservations.startedRides(admin, [{ id, scheduled_at: existing.scheduled_at }])).size) throw new Error("Votre course a déjà démarré");
      const patch = {
        pickup_address: pickup,
        dropoff_address: dropoff,
        scheduled_at: date.toISOString(),
        payment_method: ["cash", "card", "wallet"].includes(body.paymentMethod) ? body.paymentMethod : null,
        status: existing.favorite_driver_id ? "modified_pending" : "pending",
      };
      if (
        body.estimatedPrice !== null &&
        body.estimatedPrice !== undefined &&
        body.estimatedPrice !== "" &&
        Number.isFinite(Number(body.estimatedPrice)) &&
        Number(body.estimatedPrice) >= 0
      ) {
        patch.estimated_price = Number(body.estimatedPrice);
      }
      const row = required(
        await admin
          .from("rider_scheduled_requests")
          .update(patch)
          .eq("rider_id", uid)
          .eq("id", id)
          .eq("kind", "transport")
          .eq("status", existing.status)
          .select("*")
          .maybeSingle(),
      );
      if (!row) throw new Error("Cette réservation a été modifiée entre-temps");
      // Nouvelles adresses : les anciens points de carte ne doivent plus servir.
      const previousPlan = (await reservations.readPlans(admin, [id])).get(id) || {};
      await reservations.savePlan(admin, id, { ...previousPlan, ...reservations.planFrom({ ...body, vehicleType: body.vehicleType || previousPlan.vehicleType }, uid) });
      return { request: row };
    }
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/riders/me/favorite/location" && method === "GET") {
    const { favoriteLiveLocation } = await import("./private-clients.server");
    return favoriteLiveLocation(admin, uid, Date.now(), { near: q.get("lat") ? { lat: Number(q.get("lat")), lng: Number(q.get("lng")) } : null, routeBetween, briefly });
  }
  if (p === "/api/riders/me/rate-reminder" && method === "POST") {
    if (sandbox || (await hasPassengerRide(admin, uid))) return {};
    const found = await (await import("./ride-tips.server")).rateReminder(admin, uid);
    const ride = found.page || found.remind;
    return ride ? { [found.page ? "page" : "remind"]: await serialize(admin, ride, uid) } : {};
  }
  if (p === "/api/riders/me/places") {
    const places = await import("./rider-places.server");
    if (method === "GET") return places.riderPlaces(admin, uid);
    if (method === "POST") return places.savePlace(admin, uid, body);
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/riders/me/payments" && method === "GET") {
    const { riderPayments } = await import("./rider-places.server");
    return riderPayments(admin, uid, canDrive ? 0 : profile.balance);
  }
  if (p === "/api/riders/me/recent-drivers" && method === "GET") {
    const { recentDrivers } = await import("./private-clients.server");
    return recentDrivers(admin, uid);
  }
  if (p === "/api/riders/me/favorite") {
    const pc = await import("./private-clients.server");
    if (method === "GET") return pc.favoriteCard(admin, uid);
    if (method === "POST") return pc.setFavorite(admin, db, uid, body);
    if (method === "DELETE") return pc.removeFavorite(db);
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/private-clients/redeem" && method === "POST") {
    const { redeemClaim } = await import("./private-clients.server");
    return redeemClaim(admin, db, uid, body.claimToken, body.confirmReplacement);
  }
  if (p === "/api/drivers/me/gold" && method === "GET") {
    return { gold: await loadDriverGold(admin, uid) };
  }
  if (p === "/api/drivers/me/gold/account" && (method === "GET" || method === "POST")) {
    const { goldAccount } = await import("./driver-gold.server");
    return goldAccount(admin, uid, method === "GET" ? "view" : String(body.action || ""), body, context.claims?.email || profile.email);
  }
  if (p === "/api/drivers/me/gold" && method === "POST") {
    const { openGoldBilling } = await import("./driver-gold.server");
    try {
      return await openGoldBilling(admin, uid, body.manage === true);
    } catch {
      throw new Error("Impossible d’ouvrir la facturation StrasDrive Gold. Réessayez ou contactez le support.");
    }
  }
  if (p === "/api/drivers/me/private-clients" && method === "GET") {
    const { privateClients } = await import("./private-clients.server");
    return privateClients(admin, uid);
  }
  const privateClientAction = p.match(/^\/api\/drivers\/me\/private-clients\/([0-9a-f-]{36})$/i);
  if (privateClientAction) {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const riderId = privateClientAction[1];
    const { removePrivateClient, privateClients } = await import("./private-clients.server");
    if (method === "DELETE") return removePrivateClient(admin, uid, riderId);
    if (method === "POST") {
      const links = await privateClients(admin, uid);
      if (!links.clients.some((client) => client.id === riderId)) throw new Error("Client privé introuvable");
      return setUserBlock(admin, uid, riderId, body.blocked === true);
    }
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/drivers/me/private-clients/qr" && method === "POST") {
    const { createInvitation } = await import("./private-clients.server");
    return createInvitation(admin, uid);
  }
  if (p === "/api/drivers/me/discover" && method === "GET") {
    if (!(await loadDriverGold(admin, uid)).active) throw new Error("Le trafic est réservé à StrasDrive Gold.");
    return discoverBoard(q.get("day") || parisDay());
  }
  if (p === "/api/drivers/me/inbox" && method === "GET")
    return inboxForDriver(admin, uid, context.claims?.email, q.get("page"));
  if (p === "/api/drivers/me/inbox/support" && method === "DELETE")
    return hideDriverSupportThread(admin, {
      uid,
      email: context.claims?.email,
      id: body.id,
      expectedUpdatedAt: body.expectedUpdatedAt,
    });
  if (p === "/api/drivers/me/inbox/support" && method === "POST") {
    const sent = await sendSupportMessage(admin, { uid, email: context.claims?.email, name: profile.name, role, body });
    return role === "admin" ? sent : (await import("./support-bot.server")).withBotAnswer(admin, sent, { uid, role });
  }
  if (p.startsWith("/api/drivers/me/road-alerts") || p.startsWith("/api/admin/road-alerts"))
    return roadAlerts(admin, { p, method, body, q, uid, isAdmin: role === "admin" });
  if (p === "/api/admin/support/reply" && method === "POST")
    return sendSupportMessage(admin, { uid, email: context.claims?.email, name: profile.name, role, body });
  if (p === "/api/drivers/me/achievements") {
    if (method !== "GET") throw new Error("Méthode non autorisée");
    const { driverAchievements, earnedStars } = await import("./driver-achievements");
    const [driverResult, trips, stars, rating] = await Promise.all([
      admin.from("drivers").select("vehicle").eq("user_id", uid).single(),
      admin
        .from("rides")
        .select("id", { count: "exact", head: true })
        .eq("driver_id", uid)
        .eq("status", "completed")
        .eq("is_test", false),
      earnedStars(admin, uid),
      accountRating(admin, uid, "driver"),
    ]);
    required(driverResult);
    required(trips);
    return {
      name: profile.name,
      avatar: profile.avatar,
      memberSince: profile.created_at,
      vehicle: { make: driverResult.data.vehicle?.make || "", model: driverResult.data.vehicle?.model || "" },
      completedTrips: trips.count || 0,
      rating,
      achievements: driverAchievements(stars),
    };
  }
  if (p === "/api/drivers/me/ratings-unlock") {
    if (method !== "POST") throw new Error("Méthode non autorisée");
    const { claimRatingCelebration } = await import("./driver-rating-unlock.server");
    return claimRatingCelebration(admin, uid);
  }
  if (p === "/api/drivers/me/ratings") {
    if (method !== "GET") throw new Error("Méthode non autorisée");
    const { driverRatingSummary } = await import("./driver-rating-summary");
    const driver = required(await admin.from("drivers").select("is_priority,stats").eq("user_id", uid).single());
    const rows = required(
      await admin
        .from("rides")
        .select("rating")
        .eq("driver_id", uid)
        .eq("status", "completed")
        .eq("is_test", false)
        .not("rating->byRider", "is", null)
        .lte("completed_at", new Date(Date.now() - 12 * 3600000).toISOString())
        .order("completed_at", { ascending: false })
        .limit(500),
    );
    const summary = driverRatingSummary(rows, Boolean(driver.is_priority));
    return summary.locked ? summary : { ...summary, unlockAnimationSeen: Boolean(driver.stats?.ratingUnlockSeenAt) };
  }
  if (p === "/api/drivers/me/earnings") {
    const day = q.get("day") || parisDay();
    if (!validDay(day)) throw new Error("Date invalide");
    const range = driverWeekSummary([], day);
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const batch = required(
        await db
          .from("rides")
          .select("*")
          .eq("driver_id", uid)
          .eq("is_test", false)
          .eq("status", "completed")
          .gte("completed_at", range.fromUtc)
          .or(`accepted_at.lt.${range.toUtc},and(accepted_at.is.null,completed_at.lt.${range.toUtc})`)
          .order("completed_at", { ascending: false })
          .range(offset, offset + 499),
      );
      rows.push(...batch);
      if (batch.length < 500) break;
    }
    const driver = required(await db.from("drivers").select("stats").eq("user_id", uid).single());
    const onlineTime = await recordOnlineTime(admin, uid);
    const week = driverWeekSummary(rows, day);
    for (const row of week.byDay) row.onlineSeconds = onlineTime.days[row._id] || 0;
    week.onlineSeconds = week.byDay.reduce((sum, row) => sum + row.onlineSeconds, 0);
    const finishedThisWeek = rows.filter((ride) => {
      const completedDay = parisDay(ride.completed_at);
      return completedDay >= week.start && completedDay < week.end;
    });
    return {
      wallet: { balance: Number(profile.balance) },
      stats: driver.stats,
      today: week.today,
      week,
      cancellationCompensations: required(
        await admin
          .from("cancellation_operations")
          .select("id,ride_id,driver_cents,status,completed_at,created_at,reason,payment_method")
          .eq("driver_id", uid)
          .gte("created_at", range.fromUtc)
          .lt("created_at", range.toUtc)
          .order("created_at", { ascending: false }),
      ),
      recentRides: await Promise.all(
        finishedThisWeek
          .filter((ride) => parisDay(ride.completed_at) === day)
          .map((ride) => serialize(admin, ride, uid, true)),
      ),
    };
  }
  if (p === "/api/drivers/me/warnings" && method === "GET") {
    const { getDriverDecisions } = await import("./driver-warnings.server");
    const { visibleWarnings } = await import("./driver-warnings");
    return { warnings: visibleWarnings(await getDriverDecisions(admin, uid)) };
  }
  if (p === "/api/drivers/me/trips" && method === "GET") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const { driverTrip } = await import("./driver-trips");
    const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(q.get("month") || "") ? q.get("month") : parisDay().slice(0, 7);
    const [year, index] = month.split("-").map(Number);
    const next = index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, "0")}`;
    const kinds = { completed: ["completed"], cancelled: ["cancelled"] }[q.get("status")] || ["completed", "cancelled"];
    const rows = required(
      await admin.from("rides").select("*").eq("driver_id", uid).eq("is_test", false).in("status", kinds)
        .gte("created_at", parisInstant(`${month}-01`)).lt("created_at", parisInstant(`${next}-01`)).order("created_at", { ascending: false }).limit(500),
    );
    return { month, today: parisDay(), trips: rows.map((ride) => driverTrip(ride, cityFromAddress)) };
  }
  if (p === "/api/drivers/me/revenue") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const { revenueDays, sanitizeGoals } = await import("./driver-revenue");
    const { rideMinutes } = await import("./driver-trips");
    const driver = required(await admin.from("drivers").select("trip_prefs").eq("user_id", uid).single());
    if (method === "PATCH") {
      const goals = sanitizeGoals({ ...driver.trip_prefs?.goals, ...body.goals });
      required(await admin.from("drivers").update({ trip_prefs: { ...driver.trip_prefs, goals } }).eq("user_id", uid));
      return { goals };
    }
    const today = parisDay();
    const year = /^20\d{2}$/.test(q.get("year") || "") ? q.get("year") : today.slice(0, 4);
    // Trois mois de plus avant janvier : les dernières semaines se choisissent aussi en début d’année.
    const from = parisInstant(`${Number(year) - 1}-10-01`), to = parisInstant(`${Number(year) + 1}-01-07`);
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const batch = required(
        await admin.from("rides").select("completed_at,earn:fare->driverEarnings,tip:payment->tip").eq("driver_id", uid).eq("is_test", false).eq("status", "completed")
          .gte("completed_at", from).lt("completed_at", to).order("completed_at", { ascending: false }).range(offset, offset + 999),
      );
      rows.push(...batch);
      if (batch.length < 1000) break;
    }
    const online = await recordOnlineTime(admin, uid);
    const last = required(
      await admin.from("rides").select("*").eq("driver_id", uid).eq("is_test", false).eq("status", "completed").order("completed_at", { ascending: false }).limit(1),
    )[0];
    const place = (point) => cityFromAddress(point?.address) || "Strasbourg";
    return {
      today,
      year,
      days: revenueDays(rows, online.days),
      goals: sanitizeGoals(driver.trip_prefs?.goals),
      balance: Number(profile.balance),
      nextPayoutAt: nextPayoutAt().toISOString(),
      last: last
        ? {
            id: last.id,
            title: `${place(last.pickup)} → ${place(last.dropoff)}`,
            at: last.completed_at,
            minutes: rideMinutes(last),
            cash: last.payment?.method === "cash",
            earnings: (Number(last.fare?.driverEarnings) || 0) + tipOf(last),
          }
        : null,
    };
  }
  if (p === "/api/drivers/me/operator" && method === "PATCH") {
    const current = required(await admin.from("drivers").select("vehicle").eq("user_id", uid).single());
    const operator = sanitizeOperator(body.operator);
    if (!operator.legalName || !operator.address || !operator.phone)
      throw new Error("Renseignez la raison sociale, l’adresse et le téléphone de l’exploitant");
    required(
      await admin
        .from("drivers")
        .update({ vehicle: { ...(current.vehicle || {}), operator } })
        .eq("user_id", uid),
    );
    return { operator };
  }
  if (p === "/api/drivers/me/waybill" && method === "GET") {
    const driver = required(await admin.from("drivers").select("vehicle").eq("user_id", uid).single());
    const operator = sanitizeOperator(driver.vehicle?.operator);
    const rides = required(
      await admin
        .from("rides")
        .select("*")
        .eq("driver_id", uid)
        .in("status", ["accepted", "arrived", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(1),
    );
    const ride = rides[0];
    if (!ride) return { document: null, operator };
    const client = required(await admin.from("profiles").select("name,phone").eq("id", ride.rider_id).single());
    const documents = required(
      await admin
        .from("driver_documents")
        .select("doc_type,document_number,status")
        .eq("user_id", uid)
        .in("doc_type", ["company", "vtc_register"]),
    );
    const { rideBooking } = await import("./scheduled-rides.server");
    const document = buildWaybill(ride, client, operator, documents, await rideBooking(admin, ride));
    return { document: { ...document, rows: waybillRows(document) }, operator };
  }
  if (p === "/api/drivers/me/feedback") {
    if (method !== "POST") throw new Error("Méthode non autorisée");
    const topic = driverFeedbackTopic(body.kind);
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!topic || !message || message.length > 2000) throw new Error("Message invalide");
    const email = context.claims.email || profile.email;
    if (!email) throw new Error("Une adresse e-mail de compte est nécessaire");
    const saved = required(
      await admin.from("contact_messages").insert({
        name: profile.name || "Chauffeur",
        email: email.toLowerCase(),
        topic,
        message: JSON.stringify(newSupportThread(uid, driverFeedbackLabel(topic), message)),
      }).select("id").single(),
    );
    const answered = await (await import("./support-bot.server")).answerSupport(admin, saved.id, { uid, role: "driver", push: !body.chat });
    return { ok: true, thread: answered ? (await import("./vtc-support")).supportShape(answered) : undefined };
  }
  if (p === "/api/drivers/me/destination") {
    const action = method === "GET" ? "status" : method === "POST" ? body.action : null;
    if (!["status", "activate", "deactivate"].includes(action)) throw new Error("Action invalide");
    let target = null;
    if (action === "activate") {
      const point = body.target;
      const address = typeof point?.address === "string" ? point.address.trim() : "";
      if (!validLocation(point) || !address || address.length > 300) throw new Error("Destination invalide");
      target = { address, lat: point.lat, lng: point.lng };
    }
    const result = await admin.rpc("set_driver_destination", {
      p_driver: uid,
      p_action: action,
      p_target: target,
    });
    if (["PGRST202", "42883"].includes(result.error?.code))
      throw new Error("Le Mode Destination n’est pas encore activé sur le serveur.");
    const destination = required(result);
    if (action === "deactivate") await refreshDriverDestinationOffers(admin, uid);
    // Ligne blanche vers la destination, demandée une fois par l’accueil (?from=lat,lng).
    const [lat, lng] = String(q.get("from") || "").split(",").map(Number);
    if (method === "GET" && destination?.active && destination.target && q.get("from") && validLocation({ lat, lng })) {
      const key = `destinationLine:${uid}:${destination.target.lat}:${destination.target.lng}`;
      const route = await briefly(key, 300000, () => routeBetween({ lat, lng }, destination.target)).catch(() => null);
      return { ...destination, routeGeometry: route?.geometry || null };
    }
    return destination;
  }
  if (p === "/api/drivers/me/vehicle") {
    if (!canDrive) throw new Error("Accès chauffeur requis");
    const vehicle = await import("./driver-vehicle.server");
    if (method === "GET") return vehicle.driverVehicle(admin, uid);
    if (method !== "POST") throw new Error("Méthode non autorisée");
    if (body.action === "choose") return vehicle.chooseDriverVehicle(admin, uid, body.plate);
    if (body.action === "remove") return vehicle.removeDriverVehicle(admin, uid, body.plate);
    if (body.action === "cancel") return vehicle.cancelDriverPlate(admin, uid);
    return vehicle.submitDriverPlate(admin, uid, body.plate, body.files);
  }
  if (p === "/api/drivers/me") {
    if (method === "PATCH") {
      // Anciennes versions des apps : seule la plaque compte, elle part en vérification.
      const cur = required(await admin.from("drivers").select("vehicle").eq("user_id", uid).single());
      const { plateOf } = await import("./vehicle-review");
      if (plateOf(body.vehicle?.plate) !== plateOf(cur.vehicle?.plate)) {
        const { submitDriverPlate } = await import("./driver-vehicle.server");
        await submitDriverPlate(admin, uid, body.vehicle?.plate);
      }
    }
    const driverRow = required(await db.from("drivers").select("*").eq("user_id", uid).single());
    const { getDriverDecisions } = await import("./driver-warnings.server");
    const { countActiveWarnings } = await import("./driver-warnings");
    const decisions = await getDriverDecisions(admin, uid);
    const driver = driverShape(driverRow);
    driver.activeWarningsCount = countActiveWarnings(decisions);
    const { driverAccess } = await import("./driver-warnings.server");
    driver.isReportSuspended = (await driverAccess(admin, uid, driverRow, decisions)).suspended;
    const destination = await admin.rpc("set_driver_destination", { p_driver: uid, p_action: "status" });
    if (!["PGRST202", "42883"].includes(destination.error?.code)) driver.destination = required(destination);
    return { driver };
  }
  if (p === "/api/drivers/me/classes" && method === "PATCH") {
    const cur = required(await db.from("drivers").select("vehicle_class").eq("user_id", uid).single());
    const own = driverClass(cur);
    const wanted = Array.isArray(body.acceptsClasses) ? body.acceptsClasses : [];
    if (wanted.some((c) => !(LOWER_CLASSES[own] || []).includes(c)))
      throw new Error("Vous ne pouvez accepter que des courses de gamme inférieure autorisée pour votre véhicule");
    required(
      await admin
        .from("drivers")
        .update({ accepts_classes: sanitizeAcceptedClasses(own, wanted) })
        .eq("user_id", uid),
    );
    return { driver: driverShape(required(await db.from("drivers").select("*").eq("user_id", uid).single())) };
  }
  if (p === "/api/notifications/live-activity-token") {
    if (!["POST", "DELETE"].includes(method)) throw new Error("Méthode non autorisée");
    const token = validLiveActivityToken(body.token);
    const deviceId = validLiveActivityDeviceId(body.deviceId);
    if (!token || !deviceId) throw new Error("Jeton Live Activity invalide");

    if (method === "DELETE") {
      // End only this account's activities on this phone, then forget its start token.
      await endDeviceLiveActivities(admin, uid, deviceId).catch((error) => {
        console.error("Fermeture Live Activity à la déconnexion", error?.message || error);
      });
      required(
        await admin
          .from("live_activity_start_tokens")
          .delete()
          .eq("token", token)
          .eq("user_id", uid)
          .eq("device_id", deviceId),
      );
      await forgetIslandDevice(admin, uid, deviceId);
      return { ok: true };
    }

    const previous = required(
      await admin.from("live_activity_start_tokens").select("user_id").eq("device_id", deviceId).maybeSingle(),
    );
    if (previous?.user_id && previous.user_id !== uid) {
      // A new account on the same phone must never inherit the former account's bubbles.
      await endDeviceLiveActivities(admin, previous.user_id, deviceId).catch((error) => {
        console.error("Fermeture Live Activity au changement de compte", error?.message || error);
      });
    }
    // A rotated push-to-start token replaces the former token of this physical device.
    required(await admin.from("live_activity_start_tokens").delete().eq("device_id", deviceId).neq("token", token));
    required(
      await admin
        .from("live_activity_start_tokens")
        .upsert(
          { token, user_id: uid, device_id: deviceId, updated_at: new Date().toISOString() },
          { onConflict: "token" },
        ),
    );
    // L’app annonce qu’elle sait afficher la carte : une seule alerte par course, dès la première.
    if (body.cards === true) await rememberIslandDevice(admin, uid, deviceId).catch((e) => console.error("Téléphone avec carte", e?.message || e));
    return { ok: true };
  }

  if (p === "/api/notifications/live-activity-update-token") {
    if (!canDrive || method !== "POST") throw new Error("Accès refusé");
    const rideId = validLiveActivityReference(body.rideId);
    const activityId = validLiveActivityReference(body.activityId);
    const token = validLiveActivityToken(body.token);
    const deviceId = validLiveActivityDeviceId(body.deviceId);
    if (!rideId || !activityId || !token || !deviceId) throw new Error("Jeton de fermeture invalide");
    return registerLiveActivityUpdateToken(admin, { userId: uid, deviceId, rideId, activityId, token });
  }

  if (p === "/api/notifications/call-device") {
    if (method !== "POST") throw new Error("Méthode non autorisée");
    const token = validPushToken(body.token);
    if (!token || !["ios", "android"].includes(body.platform)) throw new Error("Téléphone invalide");
    required(await admin.from("call_devices").upsert({ token, user_id: uid, platform: body.platform, updated_at: new Date().toISOString() }, { onConflict: "token" }));
    return { ok: true };
  }
  if (p === "/api/drivers/me/push-token" || p === "/api/notifications/push-token") {
    // Passagers compris : ils doivent être prévenus d’un message ou d’un appel de leur chauffeur.
    if (!["POST", "DELETE"].includes(method)) throw new Error("Méthode non autorisée");
    // Phone notification address: written only by the server, one owner per phone.
    const token = validPushToken(body.token);
    if (!token) throw new Error("Notification invalide");
    if (method === "DELETE") {
      required(await admin.from("push_tokens").delete().eq("token", token).eq("user_id", uid));
      return { ok: true };
    }
    const platform = ["android", "ios", "web"].includes(body.platform) ? body.platform : "android";
    // Phones whose app displays ride offers itself (with the « Accepter » button) are listed on the driver.
    if (canDrive) {
      const row = (await admin.from("drivers").select("stats").eq("user_id", uid).maybeSingle()).data;
      if (row) {
        // Même principe pour le bouton « Remercier » d'un pourboire (tipActionTokens).
        const change = {};
        for (const [key, able] of [["offerActionTokens", body.offerActions === true], ["tipActionTokens", body.tipActions === true]]) {
          const listed = Array.isArray(row.stats?.[key]) ? row.stats[key] : [];
          const others = listed.filter((t) => t !== token);
          const next = able && platform === "android" ? [token, ...others].slice(0, 5) : others;
          if (next.length !== listed.length || next[0] !== listed[0]) change[key] = next;
        }
        if (Object.keys(change).length) await admin.from("drivers").update({ stats: { ...row.stats, ...change } }).eq("user_id", uid);
      }
    }
    required(
      await admin
        .from("push_tokens")
        .upsert({ token, user_id: uid, platform, updated_at: new Date().toISOString() }, { onConflict: "token" }),
    );
    return { ok: true };
  }
  if (p === "/api/drivers/me/preferences" && method === "PATCH") {
    // Préférences de course : écrites uniquement par le serveur, après nettoyage.
    const cur = required(await db.from("drivers").select("trip_prefs").eq("user_id", uid).single());
    const next = sanitizeTripPrefs({ ...tripPrefsOf(cur), ...(body.tripPrefs || {}) });
    required(await admin.from("drivers").update({ trip_prefs: { ...cur.trip_prefs, ...next } }).eq("user_id", uid));
    return { driver: driverShape(required(await db.from("drivers").select("*").eq("user_id", uid).single())) };
  }
  if (p === "/api/drivers/me/documents") {
    if (method === "POST") {
      const spec = documentSpec(body.type);
      if (!spec) throw new Error("Type de document inconnu");
      const fields = validateDocumentInput(body.type, body);
      const path = String(body.path || "");
      if (!privateDocumentPath(path, uid)) throw new Error("Fichier invalide");
      const check = await admin.storage.from(DOCUMENTS_BUCKET).createSignedUrl(path, 10);
      if (check.error) throw new Error("Fichier introuvable, renvoyez-le");
      const previous = required(
        await admin
          .from("driver_documents")
          .select("file_path")
          .eq("user_id", uid)
          .eq("doc_type", spec.type)
          .maybeSingle(),
      );
      required(
        await admin.from("driver_documents").upsert(
          {
            user_id: uid,
            doc_type: spec.type,
            file_path: path,
            file_name: String(body.fileName || "").slice(0, 150),
            ...fields,
            status: "pending",
            rejection_reason: "",
            uploaded_at: new Date().toISOString(),
            reviewed_at: null,
          },
          { onConflict: "user_id,doc_type" },
        ),
      );
      // Le document remplacé est supprimé immédiatement (minimisation RGPD).
      if (previous && previous.file_path !== path)
        await admin.storage.from(DOCUMENTS_BUCKET).remove([previous.file_path]);
    }
    const docs = required(await db.from("driver_documents").select("*").eq("user_id", uid));
    const c = driverCompliance(docs);
    const { documentsPage } = await import("./vtc-documents");
    return { documents: docs.map(docShape), compliance: { ...c, problem: complianceProblem(c) }, page: documentsPage(docs) };
  }
  if (p === "/api/drivers/me/fleet" && method === "GET") {
    const { fleetBadge } = await import("./fleet-documents.server");
    return briefly(`fleetBadge:${uid}`, 15000, () => fleetBadge(admin, uid));
  }
  if (p === "/api/drivers/me/online-time") {
    if (!canDrive || method !== "POST") throw new Error("Accès refusé");
    await recordOnlineTime(admin, uid);
    return { ok: true };
  }
  if (p === "/api/drivers/me/status") {
    if (method !== "POST") throw new Error("Méthode non autorisée");
    if (typeof body.online !== "boolean") throw new Error("Statut invalide");
    const d = required(await db.from("drivers").select("*").eq("user_id", uid).single());
    const current = required(await db.from("rides").select("id").eq("driver_id", uid).in("status", transporting));
    if (!body.online && current.length) throw new Error("Terminez votre course avant de passer hors ligne");
    const releasedQueued = !body.online ? await releaseQueuedForDriver(admin, uid, "driver_offline") : null;
    if (body.online) {
      if (await hasPassengerRide(admin, uid)) throw new Error("Vous avez une course passager en cours");
      if (!d.is_approved) {
        const { driverAccess } = await import("./driver-warnings.server");
        if ((await driverAccess(admin, uid, d)).suspended) throw new Error("DRIVER_SUSPENDED");
        if ((await reportedRideCount(admin, uid)) >= 3)
          throw new Error(
            "Votre activité chauffeur est suspendue à cause de plusieurs signalements. Contactez l’assistance.",
          );
        throw new Error("Votre inscription doit être approuvée");
      }
      if (!d.vehicle.plate) throw new Error("Envoyez la plaque de votre véhicule dans votre profil et attendez sa validation.");
      if (!d.documents_override && uid !== REVIEW_DRIVER) {
        const dc = driverCompliance(
          required(await db.from("driver_documents").select("doc_type,status,valid_until").eq("user_id", uid)),
        );
        if (!dc.canDrive) throw new Error(`${complianceProblem(dc)} — mettez à jour vos documents dans votre profil`);
      }
      if (!d.cash_debt_exempt && Number(profile.balance) < -25) throw new Error("Régularisez votre solde avant de passer en ligne");
      if (!validLocation(body.location)) throw new Error("Position invalide");
      const { deviceIntegrity, fakeGps } = await getSecuritySettings(admin);
      const signals = body.securitySignals;
      // Compte de démonstration d'Apple : son réseau passe souvent par un VPN.
      if (
        uid !== REVIEW_DRIVER &&
        deviceIntegrity.enabled &&
        Object.keys(SECURITY_CONTROLS.deviceIntegrity.options).some(
          (option) => deviceIntegrity[option] && signals?.[option] === true,
        )
      ) {
        throw new Error("Votre appareil présente un signal de sécurité incompatible avec le passage en ligne.");
      }
      if (
        uid !== REVIEW_DRIVER &&
        fakeGps.enabled &&
        ((fakeGps.androidMock && signals?.mockLocation === true) ||
          (fakeGps.iosMock && signals?.simulatedLocation === true) ||
          (fakeGps.developerOptions && signals?.developerOptions === true))
      ) {
        throw new Error("Désactivez la localisation fictive ou les options développeur pour passer en ligne.");
      }
    }
    await recordOnlineTime(admin, uid, {
      online: body.online,
      patch: {
        is_online: body.online,
        // Le téléphone peut donner ici un endroit gardé en mémoire : la première position reçue ensuite la remplace.
        // Course en cours : le compteur d'arrêt continue, repasser en ligne ne le remet pas à zéro.
        location: body.online
          ? { ...body.location, observedAt: new Date().toISOString(), unconfirmed: true, ...(current.length && d.location?.still ? { still: d.location.still } : {}) }
          : null,
        updated_at: new Date().toISOString(),
      },
    });
    if (releasedQueued) await assignOffer(admin, releasedQueued);
    if (!body.online) await refreshDriverDestinationOffers(admin, uid);
    return { ok: true };
  }
  if (p === "/api/drivers/location") {
    if (!canDrive) throw new Error("Accès refusé");
    if (method !== "POST") throw new Error("Méthode non autorisée");
    if (!validLocation(body)) throw new Error("Position invalide");
    // Sent every few seconds by every online phone: independent reads go out together.
    const context = await rpcOr(admin, "driver_ping_context", { p_driver: uid }, async () => {
      const [driverResult, ongoingResult] = await Promise.all([
        admin.from("drivers").select("is_online,location,stats").eq("user_id", uid).single(),
        admin.from("rides").select("id,rider_id,status").eq("driver_id", uid).in("status", active),
      ]);
      return { driver: required(driverResult), ongoing: required(ongoingResult) };
    });
    const driver = context.driver;
    if (!driver) throw new Error("Chauffeur introuvable");
    const ongoing = context.ongoing || [];
    if (!driver.is_online && !ongoing.length) {
      if (!body.destinationArrival) return { ok: true, ignored: true };
      required(
        await admin.rpc("set_driver_destination", {
          p_driver: uid,
          p_action: "arrival",
          p_target: { lat: body.lat, lng: body.lng },
        }),
      );
      return { ok: true };
    }
    // A free driver who barely moved is already where dispatch thinks he is: nothing to write
    // (positions are the heaviest traffic, kept out of the main database).
    const lastFix = Date.parse(driver.location?.observedAt || "");
    // Under load a free driver's fix is stored three times less often (dispatch still knows where he is).
    const shed = serverBusy() ? 3 : 1;
    if (
      !ongoing.length &&
      !body.destinationArrival &&
      validLocation(driver.location) &&
      !driver.location.unconfirmed &&
      !driver.location.suspect &&
      Date.now() - lastFix < IDLE_LOCATION_REFRESH_MS * shed &&
      haversineDistance(driver.location.lat, driver.location.lng, body.lat, body.lng) * 1000 < IDLE_LOCATION_MOVE_METERS * shed
    ) {
      return { ok: true, unchanged: true };
    }
    const { fakeGps } = await briefly("securitySettings", 15000, () => getSecuritySettings(admin));
    const check = uid !== REVIEW_DRIVER && fakeGps.enabled && fakeGps.serverKinematicCheck ? checkDriverFix(driver.location, body) : { ok: true };
    if (!check.ok) {
      const { recordAnomaly } = await import("./app-errors.server");
      const km = Math.round(haversineDistance(driver.location.lat, driver.location.lng, body.lat, body.lng));
      await Promise.all([
        admin.from("drivers").update({ location: { ...driver.location, suspect: check.suspect } }).eq("user_id", uid)
          .then(({ error }) => error && console.error("Position refusée", error.message)),
        recordAnomaly(`Position GPS refusée : saut de ${km} km en ${Math.round((Date.now() - lastFix) / 60000)} min`, "POST /api/drivers/location", "chauffeur"),
      ]);
      return { ok: false, ignored: true, error: "Position GPS anormale rejetée" };
    }
    // Track observed approach segments only while this driver is assigned.
    if (ongoing.length) {
      const { data: trip } = await admin
        .from("rides")
        .select("*")
        .eq("driver_id", uid)
        .eq("status", "accepted")
        .eq("is_test", false)
        .limit(1)
        .maybeSingle();
      if (trip?.fare) {
        const previous = trip.fare.approachTracking;
        const now = Date.now();
        const seconds = previous ? (now - previous.at) / 1000 : 0;
        const segment =
          previous && validLocation(previous)
            ? haversineDistance(previous.lat, previous.lng, body.lat, body.lng) * 1000
            : 0;
        const plausible = seconds > 0 && seconds <= 120 && segment <= seconds * 45;
        const meters = (previous?.meters || 0) + (plausible && segment >= 15 ? Math.floor(segment) : 0);
        const { error } = await admin
          .from("rides")
          .update({
            fare: { ...trip.fare, approachTracking: { lat: body.lat, lng: body.lng, at: now, meters } },
          })
          .eq("id", trip.id)
          .eq("driver_id", uid)
          .eq("status", "accepted")
          .eq("fare", JSON.stringify(trip.fare));
        if (error) console.error("Échec du suivi de l’approche", error.message);
        await observeApproach(admin, trip, body, pushUsers).catch((error) =>
          console.error("Vérification approche", error?.message),
        );
      }
    }
    const location = {
      lat: body.lat,
      lng: body.lng,
      heading: Number.isFinite(body.heading) ? ((body.heading % 360) + 360) % 360 : null,
      observedAt: new Date().toISOString(),
    };
    // Course en cours : arrêt prolongé, le point d'arrêt voyage avec la position (aucune écriture de plus).
    const moving = ongoing.find((ride) => ride.status === "in_progress");
    if (moving) {
      const before = driver.location?.still;
      const still = { ...nextStill(before, location, moving.id) };
      if (stopDue(still)) {
        still.tried = Date.now();
        const { askAboutStop } = await import("./ride-stop-check.server");
        if (await askAboutStop(admin, moving.id, still).catch((error) => console.error("Arrêt prolongé", error?.message || error))) still.asked = true;
      }
      if (before?.ride === moving.id && still.since !== before.since && (before.asked || Date.now() - before.since >= STOP_MS)) {
        const { endStop } = await import("./ride-stop-check.server");
        await endStop(admin, moving.id).catch((error) => console.error("Fin d’arrêt", error?.message || error));
      }
      location.still = still;
    }
    // Dynamic Island du client : le temps restant suit, sa mémoire voyage avec la position (aucune écriture de plus).
    const carrying = ongoing.find((ride) => ["accepted", "in_progress"].includes(ride.status));
    if (carrying && !sandbox && !serverBusy()) {
      const { followRiderIsland } = await import("./rider-island.server");
      location.island = await followRiderIsland(admin, carrying.id, uid, location, Number(body.etaSeconds) || undefined, driver.location?.island);
    }
    // Position and online time in one write (they were two reads and two writes per fix).
    const lastSeen = Date.parse(driver.stats?.onlineTime?.lastSeen || "");
    const countTime = driver.is_online && !(Date.now() - lastSeen < 10000);
    const patch = { location, updated_at: location.observedAt };
    if (countTime) patch.stats = { ...driver.stats, onlineTime: advanceOnlineTime(driver.stats?.onlineTime, true, true) };
    // Service-role write (online time is a server-only column, as in recordOnlineTime); the row is
    // the verified caller's own.
    const written = required(
      await admin.from("drivers").update(patch).eq("user_id", uid).eq("is_online", driver.is_online).select("user_id"),
    );
    // Status changed meanwhile: keep the position, the status change already settled online time.
    if (!written.length) required(await admin.from("drivers").update({ location, updated_at: location.observedAt }).eq("user_id", uid));
    const riding = ongoing.find((ride) => ["accepted", "arrived", "in_progress"].includes(ride.status));
    await Promise.all([
      // The rider's map follows the car through the live channel instead of asking every 5 s.
      riding ? publishLive([riding.rider_id], "loc", { rideId: riding.id, lat: location.lat, lng: location.lng, heading: location.heading }) : null,
      // Optional under load: Destination offers are also refreshed by the cron and the next fixes.
      ongoing.length || serverBusy() ? null : refreshDriverDestinationOffers(admin, uid),
    ]);
    return { ok: true };
  }
  // Le client ne doit pas savoir s’il y a des chauffeurs, ni combien, ni à quelle distance. Réponse vide pour les apps déjà installées.
  if (p === "/api/drivers/nearby") return { drivers: [], availability: {} };
  if (p === "/api/wallet") {
    if (method === "POST") throw new Error("Les recharges nécessitent un paiement Stripe vérifié.");
    const tx = required(
      await db
        .from("wallet_transactions")
        .select("*")
        .eq("user_id", uid)
        .order("created_at", { ascending: false })
        .limit(100),
    );
    const rideIds = [...new Set(tx.map((t) => t.ride_id).filter(Boolean))];
    const relatedRides = rideIds.length
      ? required(await db.from("rides").select("id, fare, completed_at, created_at").in("id", rideIds))
      : [];
    const ridesById = new Map(relatedRides.map((r) => [r.id, r]));
    return {
      wallet: { balance: Number(profile.balance), currency: "EUR" },
      transactions: tx.map((t) => ({
        ride: ridesById.get(t.ride_id)
          ? {
              total: Number(ridesById.get(t.ride_id).fare?.total),
              date: ridesById.get(t.ride_id).completed_at || ridesById.get(t.ride_id).created_at,
            }
          : null,
        ...t,
        _id: t.id,
        amount: Number(t.amount),
        balanceAfter: Number(t.balance_after),
        createdAt: t.created_at,
      })),
      stripeEnabled: Boolean(process.env.STRIPE_SANDBOX_API_KEY || process.env.STRIPE_LIVE_API_KEY),
    };
  }
  if (p === "/api/drivers/me/payouts" || p === "/api/admin/withdrawals") {
    const { handlePayments } = await import("./vtc-payments.server");
    return handlePayments({ admin, profile, uid, role, p, q, method, body });
  }
  // Validated live quote for a booking (shared by wallet/cash booking and card checkout).
  const quoteRide = async (b) => {
    if (!DEFAULT_PRICING[b.vehicleType]) throw new Error("Gamme invalide");
    const quote = await compensatedQuote(admin, uid, await estimates(admin, b.pickup, b.dropoff, cleanStops(b.stops)));
    const fare = quote.estimates[b.vehicleType];
    if (!fare) throw new Error("Tarif indisponible pour cette gamme, réessayez");
    if (quote.route.distanceMeters < 100) throw new Error("Le trajet doit faire au moins 100 m");
    return { fare: { ...fare, pickupWaitingEnabled: true }, route: quote.route };
  };
  // "Book my favorite driver": the server picks the driver and his class; the ride is first offered to him alone.
  const resolveFavorite = async () => {
    const { favoriteBooking } = await import("./private-clients.server");
    return favoriteBooking(admin, uid, await ownPool());
  };
  const createRide = async ({ vehicleType, pickup, dropoff, route, fare, payment, favoriteDriverId = null }) => {
    await preparePassengerBooking(admin, uid, canDrive);
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, "0");
    // Note moyenne laissée par les chauffeurs, figée à la commande (filtre « note minimale » des chauffeurs).
    const riderRating = (await accountRating(admin, uid, "rider")).average;
    const r = required(
      await admin
        .from("rides")
        .insert({
          rider_id: uid,
          vehicle_type: vehicleType,
          pickup,
          dropoff,
          route,
          fare,
          pin,
          payment,
          rider_rating: riderRating,
          favorite_driver_id: favoriteDriverId,
          dispatch_windows: { version: 2, offers: {} },
          // Load-test bookings are test rides (no money, stats or archive) with their own dispatch.
          ...(sandbox ? { is_test: true, load_test: true } : {}),
        })
        .select("*")
        .single(),
    );
    const assigned = await assignOffer(admin, r);
    if (assigned.dispatch_windows?.version === 2 && assigned.status === "searching") {
      const dueAt = nextDispatchDeadline(assigned);
      if (dueAt && Number.isFinite(Date.parse(dueAt))) {
        setTimeout(
          () => {
            advanceIndividualDispatch(admin, assigned.id, dueAt).catch((error) =>
              console.error("Relais dispatch", error?.message || error),
            );
          },
          Math.max(0, Date.parse(dueAt) - Date.now()) + 100,
        );
      }
    }
    return serialize(admin, assigned, uid);
  };
  if (p === "/api/rides/card-checkout" && method === "POST") await guardUnpaid();
  if (
    p === "/api/wallet/checkout" ||
    p === "/api/rides/card-checkout" ||
    p === "/api/rides/card-confirm" ||
    p === "/api/riders/me/debts/checkout"
  ) {
    const { handleCheckout } = await import("./vtc-checkout.server");
    return handleCheckout({
      admin,
      uid,
      role,
      email: context.claims?.email,
      p,
      q,
      method,
      body,
      quoteRide,
      createRide,
      resolveFavorite,
      preparePassenger: () => preparePassengerBooking(admin, uid, canDrive),
      cardBookingProblem: (fare) => bookingPaymentProblem("card", profile.balance, fare.total),
      serializeRide: async (id) =>
        serialize(admin, required(await admin.from("rides").select("*").eq("id", id).single()), uid),
    });
  }
  if (p === "/api/rides" && method === "POST") {
    await guardUnpaid();
    await preparePassengerBooking(admin, uid, canDrive);
    const paymentMethod = paymentMethodOf(body.paymentMethod);
    const favorite = body.favorite === true ? await resolveFavorite() : null;
    const vehicleType = favorite ? favorite.vehicleType : body.vehicleType;
    const quoted = await quoteRide({ ...body, vehicleType });
    const { fare } = quoted;
    const { route } = quoted;
    if (uid === REVIEW_RIDER) {
      const { createReviewRide } = await import("./review-accounts.server");
      return { ride: await serialize(admin, await createReviewRide(admin, { vehicleType, pickup: body.pickup, dropoff: body.dropoff, route, fare }), uid) };
    }
    let paymentMeta = { method: paymentMethod };
    let holdIntentId = null;
    if (paymentMethod === "card" && sandbox) {
      // Simulated card: the bank is never contacted and nothing is held or captured.
      paymentMeta = { ...LOAD_TEST_CARD_PAYMENT };
    } else if (paymentMethod === "card") {
      const cards = required(
        await admin
          .from("rider_payment_methods")
          .select("id, stripe_payment_method_id, brand, last4")
          .eq("user_id", uid).eq("environment", await paymentEnvironment())
          .order("is_default", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1),
      );
      const card = cards[0];
      if (!card) throw new Error("Veuillez d'abord renseigner une carte bancaire valide.");
      const { holdRideFare } = await import("./vtc-card-hold.server.js");
      const hold = await holdRideFare(admin, {
        userId: uid,
        rideId: crypto.randomUUID(),
        fareEuros: fare.total,
        paymentMethodId: card.stripe_payment_method_id,
      });
      if (hold.status !== "requires_capture")
        throw new Error("La banque demande une validation supplémentaire de la carte.");
      holdIntentId = hold.intentId;
      paymentMeta = { method: "card", intent_id: hold.intentId, status: "hold", brand: card.brand, last4: card.last4 };
    } else {
      const problem = bookingPaymentProblem(paymentMethod, profile.balance, fare.total);
      if (problem) throw new Error(problem);
    }
    try {
      const ride = await createRide({
        vehicleType,
        pickup: body.pickup,
        dropoff: body.dropoff,
        route,
        fare,
        payment: paymentMeta,
        favoriteDriverId: favorite?.driverId || null,
      });
      return { ride };
    } catch (error) {
      if (holdIntentId) {
        try {
          const { cancelRideHold } = await import("./vtc-card-hold.server.js");
          await cancelRideHold(admin, { paymentIntentId: holdIntentId });
        } catch (releaseError) {
          console.error("Échec de libération de l'empreinte après erreur de réservation", releaseError);
        }
      }
      throw error;
    }
  }
  if (uid === REVIEW_RIDER && p === "/api/rides/active" && q.get("view") !== "driver") {
    const { advanceReviewRide } = await import("./review-accounts.server");
    const open = required(await admin.from("rides").select("*").eq("rider_id", uid).in("status", active).order("created_at", { ascending: false }).limit(1))[0];
    if (open?.route?.review) {
      const ride = await advanceReviewRide(admin, open);
      return { ride: active.includes(ride.status) ? await serialize(admin, ride, uid) : null, nextRide: null, nextAt: ride.status === "searching" ? new Date(Date.now() + 3000).toISOString() : null };
    }
  }
  if (p === "/api/rides/active") {
    const driverView = rideOwnerColumn(role, q.get("view"), canDrive) === "driver_id";
    if (driverView) {
      let rows = required(
        await admin.from("rides").select("*").eq("driver_id", uid).in("status", transporting).limit(1),
      );
      let nextRide = await queuedRideForDriver(admin, uid);
      // Recovery after a network interruption: completion and promotion remain separate and idempotent.
      if (!rows.length && nextRide) {
        const promoted = await promoteChainedRide(admin, uid);
        if (promoted) {
          rows = [promoted];
          nextRide = null;
          await notifyChainedPromotion(admin, promoted);
        } else {
          const released = await releaseChainedRide(admin, nextRide.id, uid, "promotion_unavailable");
          nextRide = null;
          if (released) await assignOffer(admin, released);
        }
      }
      const current = rows[0];
      return {
        ride: await serialize(admin, current, uid),
        nextRide: await serialize(admin, nextRide, uid),
      };
    }
    const list = required(await db.from("rides").select("*").eq("rider_id", uid).in("status", active).limit(1));
    const r = list[0];
    if (r?.status === "searching") {
      // Re-planned only when its window ended: the rider app calls back at nextAt instead of every few seconds.
      const fresh = rideNeedsPlanning(r) ? await assignOffer(admin, r) : r;
      if (fresh.status === "no_drivers") return { ride: null, nextRide: null };
      return {
        ride: await serialize(admin, fresh, uid),
        nextRide: null,
        nextAt: nextDispatchDeadline(fresh) || fresh.offer_expires_at || null,
      };
    }
    const shown = await serialize(admin, r, uid);
    if (shown && ["accepted", "arrived", "in_progress"].includes(r.status)) {
      // Temps restant et route devant la voiture : le même calcul est partagé 45 s par tous les écrans.
      const live = await liveRoute(admin, r).catch(() => null);
      if (live) {
        const { steps, limits, trafficRoute, ...rest } = live;
        shown.liveRoute = rest;
      }
      if (!r.is_test) {
        const { etaSeconds, riderIslandValues } = await import("./rider-island");
        shown.island = riderIslandValues(r, shown.driver, etaSeconds({ ...r, live_route: live || r.live_route }, shown.driver?.location));
      }
    }
    return { ride: shown, nextRide: null };
  }
  if (p === "/api/drivers/offers") {
    if (!canDrive) throw new Error("Accès refusé");
    const { driverAccess } = await import("./driver-warnings.server");
    if (uid === REVIEW_DRIVER) await (await import("./review-accounts.server")).offerReviewRide(admin, { estimates, offerSeconds: TEST_OFFER_SECONDS + ANSWER_GRACE_SECONDS }).catch((error) => console.error("Course de démonstration", error?.message || error));
    if (!sandbox) void runReservations(admin).catch((error) => console.error("Réservations", error?.message || error));
    // Hot path, woken by the live channel: a driver reads only the rides where he holds a turn
    // (sequential offers), never every driver and every waiting ride (load test, Dec 2026).
    // A load-test driver only ever sees load-test rides; real drivers never see them.
    const world = (q) => (sandbox ? q.eq("load_test", true) : q.eq("is_test", false));
    const searchingRides = () => world(admin.from("rides").select("*").eq("status", "searching"));
    // Presence check first, shared 1 s by every poll of this server copy: with no ride searching in this
    // world (real or load test, test offers included), no driver can hold an offer, so the answer costs
    // no other database read (load test, Dec 2026: idle polls were most of the traffic).
    const anySearching = await briefly(`anySearching:${sandbox ? "load" : "real"}`, 1000, async () => {
      let presence = admin.from("rides").select("id").eq("status", "searching").limit(1);
      presence = sandbox ? presence.eq("load_test", true) : presence.or("load_test.is.null,load_test.eq.false");
      return required(await presence).length > 0;
    });
    if (!anySearching) return { offer: null };
    // The wake-up carries the ride id: a driver woken for one ride reads only that row.
    const hinted = /^[0-9a-f-]{36}$/i.test(q.get("ride") || "") ? q.get("ride") : null;
    // One read of the driver row (access and offer card), the test-offer check skipped for load-test
    // drivers, and the due rides shared 1 s by all polls of this server: fewer round trips per poll.
    const offerContext = () =>
      rpcOr(admin, "driver_offer_context", { p_driver: uid, p_load_test: sandbox, p_ride: hinted }, async () => {
        const [meRow, passenger, turn, direct] = await Promise.all([
          admin.from("drivers").select("*").eq("user_id", uid).single(),
          hasPassengerRide(admin, uid),
          hinted ? searchingRides().eq("id", hinted).limit(1) : searchingRides().contains("dispatch_windows", { offers: { [uid]: {} } }).limit(20),
          hinted ? { data: [] } : searchingRides().eq("offer_driver_id", uid).limit(20),
        ]);
        return { driver: required(meRow), passenger_ride: passenger, turn_rides: [...required(turn), ...required(direct)] };
      });
    const [context, test, waitingResult] = await Promise.all([
      offerContext(),
      sandbox ? null : pendingTestOffer(admin, uid),
      // Only the few rides whose step is due (no step yet, or its window ended), filtered by the database.
      briefly(`dueRides:${sandbox ? "load" : "real"}`, 1000, async () =>
        cachedOk(
          await world(admin.from("rides").select("id,status,dispatch_phase,offer_expires_at,dispatch_windows,created_at").eq("status", "searching"))
            .or(`dispatch_phase.is.null,offer_expires_at.is.null,offer_expires_at.lte.${new Date().toISOString()},dispatch_phase.eq.private`)
            .order("offer_expires_at", { ascending: true, nullsFirst: true })
            .limit(PLAN_PER_POLL * 3),
        ),
      ).catch((error) => ({ error })),
    ]);
    const meResult = { data: context.driver, error: context.driver ? null : { message: "Chauffeur introuvable" } };
    const passengerRide = context.passenger_ride === true;
    const accessDriver = required(meResult);
    if ((await driverAccess(admin, uid, accessDriver)).suspended) return { offer: null };
    if (passengerRide) return { offer: null };
    const byId = new Map(
      (context.turn_rides || [])
        .filter((ride) => !hinted || individualOffer(ride, uid) || ride.offer_driver_id === uid)
        .map((ride) => [ride.id, ride]),
    );
    const waiting = required(waitingResult);
    if (!byId.size && !waiting.length && !test) return { offer: null };
    // At most PLAN_PER_POLL due rides per poll, most overdue first; the others are advanced by the
    // next polls, the rider's app at its deadline and the dispatch relay.
    const pollAt = Date.now();
    const dueAt = (ride) => Date.parse(nextDispatchDeadline(ride) || ride.offer_expires_at || ride.created_at || "") || 0;
    // The due list is shared 1 s: a ride just planned by another poll of this server is left to it.
    const dueIds = waiting
      // Waves are advanced by the order, a refusal and the rider app at nextAt; a driver poll only rescues
      // a ride left more than RESCUE_LATE_MS past its step (rider app closed), one per poll.
      .filter((ride) => rideNeedsPlanning(ride, pollAt - RESCUE_LATE_MS * (serverBusy() ? 3 : 1)) && !(pollAt - (planningNow.get(ride.id) || 0) < 1500))
      .sort((a, b) => dueAt(a) - dueAt(b))
      .slice(0, 1)
      .map((ride) => ride.id);
    if (planningNow.size > 2000) planningNow.clear();
    for (const id of dueIds) planningNow.set(id, pollAt);
    if (dueIds.length) {
      // Planning may reuse a driver list read less than PLANNING_POOL_MS ago; acceptance re-checks in SQL.
      const [dueRows, allDrivers] = await Promise.all([
        searchingRides().in("id", dueIds),
        briefly("dispatchPool", PLANNING_POOL_MS, () => dispatchPool(admin)),
      ]);
      const pool = sameWorld(sandbox, allDrivers);
      const planned = await Promise.all(
        required(dueRows).map((ride) =>
          assignOffer(admin, ride, pool).catch((error) => {
            console.error("Planification d’une offre", error?.message || error);
            return ride;
          }),
        ),
      );
      for (const ride of planned) {
        if (ride.status === "searching" && (individualOffer(ride, uid) || ride.offer_driver_id === uid)) byId.set(ride.id, ride);
        else byId.delete(ride.id);
      }
    }
    let me = { ...required(meResult), load_test: sandbox || undefined };
    const mine = [...byId.values()];
    if (mine.some((ride) => ride.dispatch_phase === "private" || ride.route?.goldReturn)) me = await withDriverGold(admin, me);
    if (mine.some((ride) => ride.dispatch_phase === "destination")) {
      const mode = await admin.from("driver_destination_modes").select("activation_id,target").eq("user_id", uid).not("activation_id", "is", null).maybeSingle();
      if (mode.data) me = { ...me, destination_mode: { active: true, activationId: mode.data.activation_id, target: mode.data.target } };
    }
    const cash = mine.some((ride) => ride.payment?.method === "cash")
      ? (await briefly("securitySettings", 15000, () => getSecuritySettings(admin))).financialSafety
      : null;
    let r = mine
      .filter((ride) => !cash || cashRideAllowed(ride, profile.balance, cash, accessDriver.cash_debt_exempt === true))
      .filter((ride) => canSeeOffer(ride, me, Date.now(), null))
      .sort(
        (a, b) =>
          Number(b.dispatch_phase === "destination") - Number(a.dispatch_phase === "destination") ||
          distanceToPickupKm(a, me) - distanceToPickupKm(b, me),
      )[0];
    if (r && (await isPairBlocked(admin, r.rider_id, uid))) r = null;
    if (test) {
      r = test.ride;
      me = me || test.driver;
    }
    // Countdown over on the phone: the grace that follows is only for an answer already on its way.
    if (!r || individualSecondsLeft(r, uid) <= 0) return { offer: null };
    const offerFare = await fareForDriver(admin, r, uid);
    const approachKm = distanceToPickupKm(r, me),
      approachMeters = Number.isFinite(approachKm) ? Math.round(approachKm * 1350) : null;
    const rider = required(await admin.from("profiles").select("name").eq("id", r.rider_id).single());
    const chainedOffer = await chainedOfferFor(admin, r.id, uid);
    const chained =
      chainedOffer?.offered_at && !chainedOffer.released_at
        ? {
            remainingSeconds: chainedOffer.remaining_seconds,
            approachAfterDropoffSeconds: chainedOffer.approach_seconds,
            approachDistanceMeters: chainedOffer.approach_distance_meters,
            estimatedPickupWaitSeconds: chainedOffer.eta_seconds,
            currentRideId: chainedOffer.current_ride_id,
          }
        : null;
    const chainedApproachSeconds = chained?.approachAfterDropoffSeconds;
    const chainedEtaMinutes = chained ? Math.max(1, Math.round(chained.estimatedPickupWaitSeconds / 60)) : null;
    let profit = null;
    if (me.is_priority && approachMeters != null) {
      const approachSeconds = approachSecondsFor(approachMeters),
        tripSeconds = r.route.durationSeconds || 0;
      const expected = settleDriverEarnings(
        offerFare,
        r.route.distanceMeters,
        approachSeconds + tripSeconds,
      ).driverEarnings;
      profit = {
        ...profitability(expected, approachSeconds, tripSeconds),
        expectedEarnings: expected,
        approachSeconds: Math.round(chainedApproachSeconds ?? approachSeconds),
      };
    }
    return {
      offer: {
        // Shown only to Gold/priority drivers: it is a Gold perk, not a sign the ride is reserved to them.
        airportReturn: me?.is_priority || me?.gold_active ? r.route.goldReturn || null : null,
        rideId: r.id,
        pickup: r.pickup,
        dropoff: r.dropoff,
        stops: rideStops(r),
        rider: { ...rider, name: passengerDisplayName(rider.name) },
        earnings: offerFare.driverEarnings,
        distanceMeters: r.route.distanceMeters,
        durationSeconds: r.route.durationSeconds,
        routeQuality: routeQualityLabel(r.route),
        routeGeometry: r.route?.geometry || null,
        surgeMultiplier: r.fare.surgeMultiplier,
        expiresInSeconds: individualSecondsLeft(r, uid),
        expiresAt: individualDeadline(r, uid),
        answerBy: answerDeadline(r, uid),
        offerIssuedAt: individualOffer(r, uid)?.issuedAt,
        ownClass: driverClass(me),
        lowerClass: isLowerClassRide(me, r.vehicle_type),
        distanceToPickupMeters: chained?.approachDistanceMeters ?? approachMeters ?? 0,
        etaMinutes:
          chainedEtaMinutes ??
          (approachMeters == null ? 1 : Math.max(1, Math.round(approachSecondsFor(approachMeters) / 60))),
        isChained: Boolean(chained),
        nextRide: chained,
        profitability: chained
          ? {
              ...profitability(
                offerFare.driverEarnings,
                chained.estimatedPickupWaitSeconds,
                r.route.durationSeconds || 0,
              ),
              expectedEarnings: offerFare.driverEarnings,
              approachSeconds: chained.estimatedPickupWaitSeconds,
            }
          : profit,
        isTest: Boolean(r.is_test),
        testPin: r.is_test ? r.pin : undefined,
        paymentMethod: paymentMethodOf(r.payment?.method),
        total: r.fare.total,
        scheduledAt: r.route?.scheduledFor || undefined,
        phase: r.dispatch_phase,
        isPriority: Boolean(me.is_priority),
        isNearest: r.offer_driver_id === me.user_id || !r.offer_driver_id,
        rideClass: r.vehicle_type,
      },
    };
  }
  const recordMatch = p.match(/^\/api\/admin\/rides\/([0-9a-f-]+)\/record$/i);
  if (recordMatch) {
    if (method !== "GET") throw new Error("Méthode non autorisée");
    const { adminRideRecord } = await import("./admin-ride-record.server");
    return adminRideRecord(admin, recordMatch[1], role, uid);
  }
  if (p === "/api/admin/rides") {
    if (role !== "admin") throw new Error("Accès administrateur requis");
    const { adminRideList } = await import("./admin-ride-list.server");
    return adminRideList(admin, uid, q, (r) => serialize(admin, r, uid, true));
  }
  if (p === "/api/rides" || p === "/api/admin/rides") {
    const page = Math.max(1, Number(q.get("page")) || 1),
      limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 15));
    let query = (role === "admin" ? admin : db)
      .from("rides")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false });
    if (p !== "/api/admin/rides") query = query.eq(rideOwnerColumn(role, q.get("view"), canDrive), uid);
    if (q.get("status")) query = query.eq("status", q.get("status"));
    if (p === "/api/admin/rides" && q.get("day")) {
      const { adminRideDateRange } = await import("./admin-ride-record");
      const range = adminRideDateRange(q.get("day"));
      query = query.gte("created_at", range.from).lt("created_at", range.to);
    }
    const res = await query.range((page - 1) * limit, page * limit - 1);
    const rows = required(res);
    const memo = new Map();
    return {
      rides: await Promise.all(rows.map((r) => serialize(admin, p === "/api/rides" ? { ...r, route: thinRoute(r.route) } : r, uid, true, memo))),
      pagination: { page, pages: Math.ceil(res.count / limit), total: res.count },
    };
  }
  const match = p.match(/^\/api\/rides\/([^/]+)(?:\/([\w-]+))?$/);
  if (match) {
    const [, id, action] = match;
    assertRideActionMethod(action, method);
    const r = required(await admin.from("rides").select("*").eq("id", id).single());
    const participant = r.rider_id === uid || r.driver_id === uid;
    if (action === "cancellation-policy") {
      if (!participant) throw new Error("Course inaccessible");
      return cancellationPolicy(admin, r, uid);
    }
    // Le client annule une recherche déjà finie : rien à annuler, son écran doit juste se libérer.
    if (action === "cancel" && r.rider_id === uid && ["cancelled", "no_drivers"].includes(r.status))
      return { ride: await serialize(admin, r, uid) };
    if (action === "cancel_no_show" && noShowTooEarly(r))
      throw new Error("Le client a réservé pour plus tard : attendez 7 minutes après l’heure prévue.");
    if (
      ["cancel", "cancel_no_show"].includes(action) &&
      participant &&
      !(action === "cancel" && r.driver_id === uid && body.reason !== ADVANCE_REFUSAL)
    ) {
      const settings = await cancellationSettings(admin);
      if (settings.finance_enabled && ((await paymentEnvironment()) === "sandbox" || settings.live_authorized)) {
        const reason =
          action === "cancel_no_show" ? "no_show" : body.reason === ADVANCE_REFUSAL ? "advance_refused" : "cancel";
        const operation = await cancelRideV2(admin, r, uid, reason, pushUsers, body.expectedCancellationCents ?? null);
        await closeRideChat(admin, id, { allowSearching: true });
        await endRideOfferLiveActivities(admin, id).catch((error) =>
          console.error("Fermeture offre annulée", error?.message),
        );
        if (r.driver_id) {
          const promoted = await promoteChainedRide(admin, r.driver_id);
          if (promoted) await notifyChainedPromotion(admin, promoted);
        }
        return {
          ride: await serialize(admin, required(await admin.from("rides").select("*").eq("id", id).single()), uid),
          operation,
        };
      }
      if (body.reason === ADVANCE_REFUSAL && (action !== "cancel" || r.driver_id !== uid || !advanceCashAllowed(r)))
        throw new Error("Motif indisponible");
    }
    if (action === "accept") {
      // Réponse envoyée deux fois (notification puis app) : la course est déjà à lui.
      if (r.driver_id === uid && r.status === "accepted") return { ride: await serialize(admin, r, uid) };
      if (r.status !== "searching") throw new Error(offerGone(r, uid));
      if (!compensationDriverAllowed(r, uid))
        throw new Error("Cette compensation exclut ce chauffeur pour cette course");
      if (
        body.destinationExpiresAt &&
        (r.dispatch_phase !== "destination" || body.destinationExpiresAt !== r.offer_expires_at)
      )
        throw new Error("Cette demande n’est plus disponible");
      if (!r.is_test && (await isPairBlocked(admin, r.rider_id, uid)))
        throw new Error("Cette mise en relation est indisponible.");
      const approval = required(await admin.from("drivers").select("is_approved,location").eq("user_id", uid).single());
      const { driverAccess } = await import("./driver-warnings.server");
      if ((await driverAccess(admin, uid, approval)).suspended) throw new Error("DRIVER_SUSPENDED");
      if (!approval.is_approved && (await reportedRideCount(admin, uid)) >= 3)
        throw new Error(
          "Votre activité chauffeur est suspendue à cause de plusieurs signalements. Contactez l’assistance.",
        );
      if (!canDrive || r.rider_id === uid || (await hasPassengerRide(admin, uid)))
        throw new Error("Vous ne pouvez pas accepter cette course");
      if (r.is_test && !r.load_test) {
        if (
          !canDrive ||
          r.status !== "searching" ||
          r.offer_driver_id !== uid ||
          !r.offer_expires_at ||
          new Date(r.offer_expires_at).getTime() <= Date.now()
        )
          throw new Error("Cette demande n’est plus disponible");
      } else {
        // Return-potential rides dispatch to everyone now, so acceptance checks against the normal pool.
        const pool = sameWorld(r.load_test, await dispatchPool(admin));
        const candidate = pool.find((d) => d.user_id === uid) || null;
        const me =
          r.dispatch_phase === "private" && !r.route?.goldReturn ? await withDriverGold(admin, candidate) : candidate;
        if (!canSeeOffer(r, me, Date.now(), pool)) throw new Error("Cette demande n’est plus disponible");
      }
      if ((r.messages || []).length) await closeRideChat(admin, id, { allowSearching: true });
      const fare = await fareForDriver(admin, r, uid);
      if (!r.is_test && r.payment?.method === "cash") {
        const [{ financialSafety }, balanceRow, exemptRow] = await Promise.all([
          briefly("securitySettings", 15000, () => getSecuritySettings(admin)),
          admin.from("profiles").select("balance").eq("id", uid).single(),
          admin.from("drivers").select("cash_debt_exempt").eq("user_id", uid).single(),
        ]);
        const exempt = required(exemptRow).cash_debt_exempt === true;
        if (!cashRideAllowed({ ...r, fare }, required(balanceRow).balance, financialSafety, exempt)) {
          throw new Error("Course en espèces indisponible. Votre redevance doit être inférieure à 20 €.");
        }
      }
      const currentForDriver = required(
        await admin.from("rides").select("*").eq("driver_id", uid).in("status", transporting).limit(1),
      )[0];
      if (currentForDriver?.status === "in_progress") {
        const reserved = await reserveChainedRide(admin, id, uid, currentForDriver.id);
        required(
          await admin
            .from("rides")
            .update({
              fare: validLocation(approval.location)
                ? { ...fare, securityPickupOrigin: { lat: approval.location.lat, lng: approval.location.lng } }
                : fare,
            })
            .eq("id", id)
            .eq("driver_id", uid)
            .eq("status", "queued"),
        );
        await endRideOfferLiveActivities(admin, id).catch((error) => {
          console.error("Fermeture de l’offre enchaînée après réservation", error?.message || error);
        });
        return {
          ride: await serialize(
            admin,
            required(await admin.from("rides").select("*").eq("id", reserved.id).single()),
            uid,
          ),
          currentRide: await serialize(admin, currentForDriver, uid),
        };
      }
      if (currentForDriver) throw new Error("Terminez votre course actuelle avant d’en accepter une autre");

      let claim = admin
        .from("rides")
        .update({
          fare:
            !r.is_test && validLocation(approval.location)
              ? { ...fare, securityPickupOrigin: { lat: approval.location.lat, lng: approval.location.lng } }
              : fare,
          driver_id: uid,
          status: "accepted",
          accepted_at: new Date().toISOString(),
          offer_driver_id: null,
          offer_expires_at: null,
        })
        .eq("id", id)
        .eq("status", "searching");
      const individual =
        r.dispatch_windows?.version === 2 && ["priority", "nearest", "broadcast"].includes(r.dispatch_phase)
          ? individualOffer(r, uid)
          : null;
      if (individual) {
        // A close driver can accept across the broadcast transition; SQL checks his own deadline at commit.
        // Another driver refusing at the same moment must not cancel this acceptance: only his own refusal counts.
        claim = claim.contains("dispatch_windows", { version: 2, offers: { [uid]: individual } }).not("declined", "cs", `{${uid}}`);
      } else {
        claim = claim
          .eq("dispatch_phase", r.dispatch_phase)
          .eq("offer_expires_at", r.offer_expires_at)
          .gt("offer_expires_at", new Date().toISOString());
        claim = r.offer_driver_id ? claim.eq("offer_driver_id", r.offer_driver_id) : claim.is("offer_driver_id", null);
        claim = claim.eq("declined", `{${(r.declined || []).join(",")}}`);
      }
      // En phase nearest, le plus proche peut accepter tout de suite ;
      // les autres attendent le passage à la phase broadcast.

      const claimed = required(await claim.select("*"))[0];
      if (!claimed) {
        const fresh = (await admin.from("rides").select("status,driver_id").eq("id", id).maybeSingle()).data;
        throw new Error(offerGone(fresh, uid));
      }
      // En même temps : le chauffeur attend la réponse devant son écran.
      const [ride] = await Promise.all([
        serialize(admin, claimed, uid),
        refreshDriverDestinationOffers(admin, uid),
        // One acceptance closes every Dynamic Island bubble for this offer.
        endRideOfferLiveActivities(admin, id, undefined, undefined, r.rider_id).catch((error) => {
          console.error("Fermeture Live Activity après acceptation", error?.message || error);
        }),
      ]);
      return { ride };
    }
    if (action === "decline") {
      if (!canDrive) throw new Error("Accès refusé");
      if (r.dispatch_phase === "destination") {
        if (body.destinationExpiresAt && body.destinationExpiresAt !== r.offer_expires_at) return { ok: true };
        if (r.offer_driver_id !== uid) return { ok: true };
        const declined = required(
          await admin.rpc("decline_destination_offer", {
            _ride: id,
            _driver: uid,
            _expires: r.offer_expires_at,
          }),
        );
        if (declined) {
          const fresh = required(await admin.from("rides").select("*").eq("id", id).single());
          await assignOffer(admin, fresh).catch((error) => console.error("Relance de l’offre Destination", error));
        }
      } else {
        if (body.destinationExpiresAt) return { ok: true };
        required(await admin.rpc("decline_ride_offer", { _ride: id, _driver: uid }));
        if (r.dispatch_windows?.version === 2) {
          const fresh = required(await admin.from("rides").select("*").eq("id", id).single());
          await assignOffer(admin, fresh);
        }
      }
      // A refusal closes only the declining driver's bubble.
      await endRideOfferLiveActivities(admin, id, uid).catch((error) => {
        console.error("Fermeture Live Activity après refus", error?.message || error);
      });
      return { ok: true };
    }
    if (!participant && role !== "admin") throw new Error("Course inaccessible");
    if (action === "finish") {
      if (r.rider_id !== uid) throw new Error("Accès refusé");
      if (r.is_test) return { tip: 0, refused: false };
      return (await import("./ride-tips.server")).finishRide(admin, r, body);
    }
    if (action === "thank") return (await import("./ride-tips.server")).thankRider(admin, r, uid);
    if (!action) return { ride: await serialize(admin, r, uid) };
    if (action === "stop-check") {
      if (!participant || method !== "POST") throw new Error("Action non autorisée");
      const { answerStop } = await import("./ride-stop-check.server");
      return answerStop(admin, { rideId: id, uid, name: profile.name, body });
    }
    if (action === "stop") {
      if (!participant) throw new Error("Action non autorisée");
      const { stopAction } = await import("./ride-stops.server");
      const result = await stopAction(admin, { ride: r, uid, body, tools: {
        routeBetween: r.load_test ? osrmRouteBetween : routeBetween,
        ruleOf: async (type) => pricingRules(await pricingRuleRows(admin))[type],
      } });
      return result.ride ? { ...result, ride: await serialize(admin, result.ride, uid) } : result;
    }
    if (action === "dispute") {
      const { openDispute, rideDispute } = await import("./ride-disputes.server");
      if (method === "GET") return { dispute: r.rider_id === uid ? await rideDispute(admin, id, uid) : null };
      return openDispute(admin, { ride: r, uid, email: context.claims.email, name: profile.name, body });
    }
    if (action === "report") {
      driverReportMessage(r, uid, body);
      if (!context.claims.email) throw new Error("Une adresse e-mail de compte est nécessaire");
      await preserveRideChat(admin, id, uid);
      return sendDriverReport(admin, { ride: r, uid, email: context.claims.email, name: profile.name, body });
    }
    if (action === "invoice") {
      const message = invoiceRequestMessage(r, uid, role);
      const email = context.claims.email;
      if (!email) throw new Error("Une adresse e-mail de compte est nécessaire");
      // Existing support storage provides an authenticated, persistent request without issuing a fiscal document.
      const previous = required(
        await admin
          .from("contact_messages")
          .select("id")
          .eq("email", email)
          .eq("topic", "payments")
          .eq("message", message)
          .limit(1),
      );
      if (!previous.length)
        required(
          await admin.from("contact_messages").insert({
            name: profile.name || "Utilisateur",
            email,
            topic: "payments",
            message,
          }),
        );
      return {
        ok: true,
        message: "Votre demande de facture a été transmise à l’assistance. Aucune facture n’a encore été émise.",
      };
    }
    if (action === "radars" && method === "GET") {
      requireCameraReader(role);
      if (r.driver_id !== uid) throw new Error("Accès refusé");
      if (!["accepted", "in_progress"].includes(r.status)) return { cameras: [], available: false };
      const route = await liveRoute(admin, r);
      const geometry = route?.geometry || (r.status === "in_progress" ? r.route?.geometry : null);
      const bounds = routeBounds(geometry);
      if (!bounds) return { cameras: [], available: false };
      const [west, south, east, north] = bounds;
      const result = await routeCameras(geometry);
      const reported = required(
        await admin
          .from("road_alerts")
          .select("*")
          .eq("kind", "radar")
          .gte("lng", west)
          .lte("lng", east)
          .gte("lat", south)
          .lte("lat", north),
      );
      return { ...result, cameras: radarsOnRoute(mergeCameraAlerts(reported, result.cameras), geometry) };
    }
    if (action === "route") {
      if (!participant) throw new Error("Accès refusé");
      return { route: await liveRoute(admin, r) };
    }
    let promotedNext = null;
    if (action === "arrive" || action === "start" || action === "complete") {
      const previous = { arrive: "accepted", start: "arrived", complete: "in_progress" }[action];
      if (r.driver_id !== uid || r.status !== previous) throw new Error("Action non autorisée");
      let arrivalFare = r.fare;
      if (action === "arrive" || (action === "start" && !r.is_test)) {
        const driver = required(
          await admin.from("drivers").select("location,vehicle_class").eq("user_id", uid).single(),
        );
        const loc = driver.location;
        const newFinance = action === "arrive" ? await cancellationSettings(admin) : null;
        const useNewFinance =
          newFinance?.finance_enabled &&
          ((await paymentEnvironment()) === "sandbox" || newFinance.live_authorized);
        if (
          action === "arrive" &&
          !r.is_test &&
          r.fare?.pickupWaitingEnabled &&
          (!r.payment?.intent_id || useNewFinance)
        ) {
          arrivalFare = { ...r.fare, pickupWaitingRate: waitingRate(r.vehicle_type, driver.vehicle_class) };
        }
        const zone =
          action === "arrive"
            ? pickupZoneProblem(loc, r.pickup, ARRIVAL_ZONE_METERS)
            : pickupZoneProblem(loc, r.pickup);
        if (zone) throw new Error(zone);
      }
      if (action === "start" && body.pin !== r.pin) throw new Error("Code PIN incorrect");
      if (action === "complete" && r.is_test) {
        required(
          await admin
            .from("rides")
            .update({ status: "completed", completed_at: new Date().toISOString() })
            .eq("id", id)
            .eq("status", "in_progress"),
        );
      } else if (action === "complete") {
        const since = new Date(r.fare?.acceptedAt || r.accepted_at || r.arrived_at || r.created_at).getTime();
        const activitySeconds = Math.max(0, (Date.now() - since) / 1000);
        const { endedAway } = await import("./ride-disputes");
        const last = await admin.from("drivers").select("location").eq("user_id", uid).maybeSingle();
        const away = endedAway(last.data?.location, r.dropoff);
        const fare = {
          ...settleDriverEarnings(r.fare, r.route.distanceMeters, activitySeconds),
          completedAt: new Date().toISOString(),
          stopRequest: null,
          stopAnswer: null,
          ...(away ? { endCheck: away } : {}),
        };
        required(await admin.from("rides").update({ fare }).eq("id", id).eq("status", "in_progress"));
        if (r.compensation_id) {
          const bank = await captureCompensatedCompletion({ ...r, fare });
          required(await admin.rpc("settle_compensated_ride", { _id: id, _actor: uid, _bank_result: bank }));
        } else {
          const settings = r.payment?.intent_id ? await cancellationSettings(admin) : null;
          if (
            settings?.finance_enabled &&
            ((await paymentEnvironment()) === "sandbox" || settings.live_authorized)
          ) {
            // L'empreinte couvre la course : le débit attend la page de note, pour ne faire qu'un paiement avec le pourboire.
            const deferred = await holdCoversRide({ ...r, fare }).catch((error) => { console.error("Débit différé impossible", id, error?.message || error); return null; });
            if (deferred) {
              // Inscrit avant la clôture : même interrompue ici, la course sera débitée par la tâche de chaque minute.
              const payment = { ...r.payment, charge: "pending", tip_until: new Date(Date.now() + RATE_IDLE_MS + RATE_GRACE_MS).toISOString() };
              required(await admin.from("rides").update({ payment }).eq("id", id).eq("status", "in_progress"));
            } else if (r.payment.charge) {
              // Une première tentative avait différé le débit : il se fait maintenant, il n'attend plus.
              const { charge, tip_until, ...payment } = r.payment;
              required(await admin.from("rides").update({ payment }).eq("id", id).eq("status", "in_progress"));
            }
            // With unpaid balances on, a refused waiting supplement no longer blocks closing the ride.
            const bank = deferred || await captureCompensatedCompletion(
              { ...r, fare },
              { allowAdvance: settings.debt_enabled === true },
            );
            required(
              await admin.rpc(
                bank.status === "partial" ? "settle_card_ride_with_advance" : "settle_authorized_card_ride",
                { _id: id, _actor: uid, _bank_result: bank },
              ),
            );
          } else required(await admin.rpc("settle_ride", { _id: id, _actor: uid }));
        }
        if (away) await (await import("./ride-disputes.server")).askRiderAboutEnd(admin, r, away.meters);
        // The first ride is settled once; promotion never settles or captures the next ride.
        promotedNext = await promoteChainedRide(admin, uid);
        if (promotedNext) await notifyChainedPromotion(admin, promotedNext);
        if (r.payment?.method === "cash") {
          await warnCashDebt(admin, r, profile, context.claims?.email).catch((error) =>
            console.error("Échec du message de redevance espèces", error.message),
          );
        }
      } else {
        const now = new Date().toISOString();
        const patch =
          action === "arrive"
            ? { status: "arrived", arrived_at: now, fare: arrivalFare }
            : {
                status: "in_progress",
                fare: {
                  ...addPickupWaiting(r.fare, r.arrived_at, now),
                  startedAt: now,
                  acceptedAt: r.accepted_at,
                },
              };
        required(await admin.from("rides").update(patch).eq("id", id).eq("driver_id", uid).eq("status", previous));
      }
    } else if (action === "cancel_no_show") {
      if (r.driver_id !== uid) throw new Error("Accès refusé");
      const result = await admin.rpc("cancel_ride_no_show", { _ride: id, _driver: uid });
      if (result.error?.code === "PGRST202") throw new Error("La compensation pour absence n’est pas encore activée.");
      required(result);
      if (r.payment?.intent_id) {
        try {
          const { cancelRideHold } = await import("./vtc-card-hold.server.js");
          await cancelRideHold(admin, { paymentIntentId: r.payment.intent_id });
        } catch (error) {
          console.error("Impossible de libérer l’empreinte après absence du passager", error);
        }
      }
    } else if (action === "cancel") {
      if (!participant || !["searching", "accepted", "arrived", "queued"].includes(r.status))
        throw new Error("Annulation impossible");

      if (r.status === "queued") {
        const released = await releaseChainedRide(
          admin,
          id,
          r.driver_id,
          r.driver_id === uid ? "driver_cancelled" : "rider_cancelled",
          r.rider_id === uid,
        );
        if (!released) throw new Error("La réservation a déjà changé de statut.");
        if (r.rider_id === uid && r.payment?.method === "card" && r.payment?.intent_id) {
          try {
            const { cancelRideHold } = await import("./vtc-card-hold.server.js");
            await cancelRideHold(admin, { paymentIntentId: r.payment.intent_id });
            required(
              await admin
                .from("rides")
                .update({ payment: { ...r.payment, status: "canceled" } })
                .eq("id", id)
                .eq("status", "cancelled"),
            );
          } catch (error) {
            console.error("Impossible de libérer l’empreinte de la réservation enchaînée", error);
          }
        }
        await closeRideChat(admin, id, { allowSearching: true });
        if (r.driver_id === uid) await assignOffer(admin, released);
        return { ride: await serialize(admin, released, uid) };
      }

      // ── A. Le CHAUFFEUR annule (remise en recherche + mémorisation du motif) ──
      if (r.driver_id === uid) {
        // Cancelling the current trip also releases its reserved next trip; the other rider is redispatched.
        const queued = await queuedRideForDriver(admin, uid);
        required(
          await admin
            .from("rides")
            .update({
              status: "searching",
              driver_id: null,
              offer_driver_id: null,
              offer_expires_at: null,
              dispatch_phase: null,
              accepted_at: null,
              arrived_at: null,
              cancellation_v2: {
                actor: "driver",
                reason:
                  body.reason === ADVANCE_REFUSAL
                    ? "advance_refused"
                    : String(body.reason || "driver_cancelled").slice(0, 500),
                at: new Date().toISOString(),
              },
              fare: restoreGoldCommission({ ...r.fare, approachTracking: null, securityPickupOrigin: null, stopRequest: null, stopAnswer: null, stopTimes: null }),
              declined: [...r.declined, uid],
            })
            .eq("id", id)
            .eq("status", r.status),
        );
        if (queued) {
          const released = await releaseChainedRide(admin, queued.id, uid, "current_ride_cancelled");
          if (released) await assignOffer(admin, released);
        }
      } else {
        // ── B. Le CLIENT annule ──
        const patch = {
          status: "cancelled",
          offer_driver_id: null,
        };

        // Vérification anti-fraude : le chauffeur était-il immobile ou en mauvaise direction ?
        const driverLoc = r.driver_id
          ? (await admin.from("drivers").select("location").eq("user_id", r.driver_id).single()).data?.location
          : null;
        const progress = evaluateDriverProgress(r, driverLoc);
        const { driverInertia } = !r.is_test && r.driver_id ? await briefly("securitySettings", 15000, () => getSecuritySettings(admin)) : { driverInertia: {} };
        const stationary =
          driverInertia.enabled && driverInertia.waiveAfterThreeMinutes && stationaryBeforePickup(r, driverLoc);

        if (
          !stationary &&
          !r.is_test &&
          !r.payment?.intent_id &&
          paymentMethodOf(r.payment?.method) !== "cash" &&
          r.driver_id &&
          (Number(r.route?.distanceMeters) >= 10000 || r.fare?.approachTracking?.meters > 10000)
        ) {
          const result = await admin.rpc("cancel_ride_long_approach", { _ride: id, _rider: uid });
          if (result.error?.code === "PGRST202")
            throw new Error("Le barème d’annulation longue approche n’est pas encore activé.");
          required(result);
          await closeRideChat(admin, id, { allowSearching: true });
          return {
            ride: await serialize(admin, required(await admin.from("rides").select("*").eq("id", id).single()), uid),
          };
        }

        const cancelled = required(
          await admin.from("rides").update(patch).eq("id", id).eq("status", r.status).select("id").maybeSingle(),
        );
        if (!cancelled) throw new Error("La course a déjà changé de statut.");

        // Frais d'annulation de 3 € uniquement si le chauffeur est arrivé ET n'est pas en faute
        if (
          r.status === "arrived" &&
          !r.is_test &&
          paymentMethodOf(r.payment?.method) !== "cash" &&
          !progress.canCancelFree &&
          !stationary
        ) {
          required(await admin.rpc("wallet_entry", { _user: uid, _amount: -3, _type: "cancellation_fee", _ride: id }));
          if (r.driver_id)
            required(
              await admin.rpc("wallet_entry", { _user: r.driver_id, _amount: 2.76, _type: "ride_earning", _ride: id }),
            );
          required(
            await admin
              .from("rides")
              .update({ fare: { ...r.fare, cancellationFee: 3 } })
              .eq("id", id)
              .eq("status", "cancelled"),
          );
        }
        if (r.payment?.method === "card" && r.payment?.intent_id) {
          try {
            const { cancelRideHold } = await import("./vtc-card-hold.server.js");
            await cancelRideHold(admin, { paymentIntentId: r.payment.intent_id });
            required(
              await admin
                .from("rides")
                .update({
                  payment: { ...r.payment, status: "canceled" },
                })
                .eq("id", id)
                .eq("status", "cancelled"),
            );
          } catch (error) {
            console.error("Impossible de libérer l'empreinte Stripe après annulation", error);
          }
        }
      }
    } else if (action === "block" || action === "unblock") {
      if (!participant || !r.driver_id) throw new Error("Accès refusé");
      const otherId = r.rider_id === uid ? r.driver_id : r.rider_id;
      return setUserBlock(admin, uid, otherId, action === "block");
    } else if (action === "report-message") {
      if (!participant || !r.driver_id) throw new Error("Accès refusé");
      const msg = visibleChatMessages(r.messages).find((m) => m.id === body.messageId);
      if (!msg || msg.from === (r.rider_id === uid ? "rider" : "driver")) throw new Error("Message introuvable");
      const reason = String(body.reason || "Contenu abusif")
        .trim()
        .slice(0, 200);
      if (!reason) throw new Error("Motif nécessaire");
      const reporter = r.rider_id === uid ? "passager" : "chauffeur";
      const report = JSON.stringify({
        type: "ride_chat_report_v1",
        rideId: r.id,
        messageId: msg.id,
        messageType: msg.type,
        reporterId: uid,
        reportedUserId: r.rider_id === uid ? r.driver_id : r.rider_id,
        reason,
        createdAt: new Date().toISOString(),
      });
      if (CHAT_ACTIVE_STATUSES.includes(r.status)) await preserveRideChat(admin, r.id, uid);
      required(
        await admin
          .from("contact_messages")
          .insert({
            topic: "safety",
            name: `Signalement chat ${r.id}`,
            email: context.claims.email || profile.email || "support@strasdrive.invalid",
            message: report,
          }),
      );
      const { tellAdminsDirectly } = await import("./support-bot.server");
      await tellAdminsDirectly(admin, { name: profile.name, title: "Message signalé dans une discussion", text: `Le ${reporter} signale un message de l’autre participant (course ${r.id}).\nMotif : ${reason}\n${msg.type === "text" || !msg.type ? `Message : ${msg.text || ""}` : `Contenu : ${msg.type}`}`, key: `chat-report-${r.id}-${msg.id}` });
      return { ok: true };
    } else if (action === "call") {
      const { rideCall } = await import("./ride-call.server");
      return rideCall(admin, r, uid, body);
    } else if (action === "attachment") {
      if (!participant) throw new Error("Accès refusé");
      await sendChatAttachment(admin, r, uid, body);
    } else if (action === "media") {
      return chatFileUrl(admin, r, uid, q.get("messageId"));
    } else if (action === "messages") {
      if (!participant || !CHAT_ACTIVE_STATUSES.includes(r.status)) throw new Error("Discussion fermée");
      if (method === "GET") return { messages: visibleChatMessages(r.messages) };
      await sendChatMessage(admin, r, uid, body);
    } else if (action === "rate") {
      if (r.is_test && participant && r.status === "completed") return { ride: await serialize(admin, r, uid) };
      if (
        !participant ||
        r.status !== "completed" ||
        !Number.isInteger(body.rating) ||
        body.rating < 1 ||
        body.rating > 5
      )
        throw new Error("Note invalide");
      const field = r.rider_id === uid ? "byRider" : "byDriver";
      if (r.rating[field]) throw new Error("Course déjà notée");
      required(
        await admin
          .from("rides")
          .update({
            rating: {
              ...r.rating,
              [field]: body.rating,
              [field === "byRider" ? "riderComment" : "driverComment"]: String(body.comment || "").slice(0, 500),
              // Une note basse due aux bouchons ou à la météo ne compte pas dans la moyenne.
              ...(body.outside === true && body.rating < 5 ? { [field === "byRider" ? "riderOutside" : "driverOutside"]: true } : {}),
            },
          })
          .eq("id", id),
      );
    } else throw new Error("Action inconnue");
    if (action === "cancel" && r.rider_id === uid && r.driver_id && ["accepted", "arrived"].includes(r.status)) {
      // The driver is free after the current rider cancels: recover a valid queued reservation.
      const promoted = await promoteChainedRide(admin, r.driver_id);
      if (promoted) await notifyChainedPromotion(admin, promoted);
    }
    if (action === "cancel" || action === "cancel_no_show") await closeRideChat(admin, id, { allowSearching: true });
    // A rider cancelling during search closes every driver's offer bubble right away.
    if (action === "cancel" && r.status === "searching" && r.driver_id !== uid) {
      await endRideOfferLiveActivities(admin, id).catch((error) => {
        console.error("Fermeture Live Activity après annulation", error?.message || error);
      });
    }
    return {
      ride: await serialize(admin, required(await admin.from("rides").select("*").eq("id", id).single()), uid),
      nextRide: promotedNext ? await serialize(admin, promotedNext, uid) : undefined,
    };
  }
  if (p === "/api/admin/test-ride" && method === "POST") {
    // Fictitious ride sent to one chosen driver only, to test the request notification. No payment, no stats.
    const d = required(await admin.from("drivers").select("*").eq("id", body.driverId).maybeSingle());
    if (!d) throw new Error("Chauffeur introuvable");
    if (
      required(
        await admin
          .from("rides")
          .select("id")
          .eq("driver_id", d.user_id)
          .in("status", ["accepted", "arrived", "in_progress"]),
      ).length
    )
      throw new Error("Ce chauffeur est déjà en course");
    required(
      await admin
        .from("rides")
        .update({ status: "cancelled", dispatch_phase: null, offer_driver_id: null, offer_expires_at: null })
        .eq("is_test", true)
        .eq("status", "searching")
        .eq("offer_driver_id", d.user_id),
    );
    const at = d.location && Number.isFinite(d.location.lat) && Number.isFinite(d.location.lng) ? d.location : null;
    const pickup = at
      ? { lat: at.lat + 0.005, lng: at.lng + 0.004, address: "Point de prise en charge test (à ~600 m)" }
      : { ...TEST_PICKUP };
    const dropoff = at
      ? { lat: at.lat - 0.012, lng: at.lng + 0.022, address: "Destination test (à ~2 km)" }
      : { ...TEST_DROPOFF };
    const cls = driverClass(d);
    const quote = await estimates(admin, pickup, dropoff);
    const r = required(
      await admin
        .from("rides")
        .insert({
          rider_id: uid,
          vehicle_type: cls,
          pickup,
          dropoff,
          route: quote.route,
          fare: quote.estimates[cls],
          pin: TEST_PIN,
          is_test: true,
          dispatch_phase: "nearest",
          offer_driver_id: d.user_id,
          offer_expires_at: new Date(Date.now() + (TEST_OFFER_SECONDS + ANSWER_GRACE_SECONDS) * 1000).toISOString(),
        })
        .select("id")
        .single(),
    );
    const testRide = required(await admin.from("rides").select("*").eq("id", r.id).single());
    await pushRideOffer(admin, testRide, [d.user_id]);
    return { ok: true, rideId: r.id, expiresInSeconds: TEST_OFFER_SECONDS, driverOnline: Boolean(d.is_online) };
  }
  if (p === "/api/security/sos" && method === "GET") {
    const { physicalSafety } = await getSecuritySettings(admin);
    return physicalSafety;
  }
  if (p === "/api/admin/fraud") return fraudAdmin(admin, uid, method, body, q);
  if (p === "/api/admin/chained-rides") {
    const result = await chainedRideAdmin(admin, method, body);
    if (method === "PUT") {
      const released = [...result.released];
      const queued = required(await admin.from("rides").select("id,driver_id").eq("status", "queued"));
      const priorityIds = new Set(queued.length
        ? required(await admin.from("drivers").select("user_id").eq("is_priority", true).in("user_id", queued.map((row) => row.driver_id))).map((row) => row.user_id)
        : []);
      for (const row of queued) {
        if (chainedDriverAllowed(result.settings, row.driver_id, priorityIds.has(row.driver_id))) continue;
        const ride = await releaseChainedRide(admin, row.id, row.driver_id, "driver_no_longer_allowed");
        if (ride) released.push(ride);
      }
      for (const ride of released) await assignOffer(admin, ride);
    }
    return result;
  }
  if (p === "/api/admin/security-settings") {
    if (method === "GET") return { settings: await getSecuritySettings(admin) };
    if (method !== "PUT") throw new Error("Méthode non autorisée");
    const { section, option, value } = body;
    if (
      !Object.hasOwn(SECURITY_CONTROLS, section) ||
      typeof value !== "boolean" ||
      (option !== "enabled" && !Object.hasOwn(SECURITY_CONTROLS[section].options, option))
    ) {
      throw new Error("Paramètre de sécurité invalide");
    }
    const row = required(
      await admin.from("pricing_rules").select("rule").eq("vehicle_type", "security_settings").maybeSingle(),
    );
    const settings = sanitizeSecuritySettings(row?.rule);
    settings[section][option] = value;
    if (row) {
      const saved = required(
        await admin
          .from("pricing_rules")
          .update({ rule: settings })
          .eq("vehicle_type", "security_settings")
          .eq("rule", JSON.stringify(row.rule))
          .select("vehicle_type")
          .maybeSingle(),
      );
      if (!saved) throw new Error("Les réglages ont changé. Rechargez la page.");
    } else {
      required(
        await admin.from("pricing_rules").insert({
          vehicle_type: "security_settings",
          is_active: false,
          rule: settings,
        }),
      );
    }
    return { settings };
  }
  if (p === "/api/admin/address-search-provider") {
    if (method === "GET") {
      const row = required(
        await admin.from("pricing_rules").select("rule").eq("vehicle_type", "address_search_provider").maybeSingle(),
      );
      const saved = row?.rule?.provider || "auto";
      return { provider: saved === "google" ? "mapbox" : saved };
    }
    if (method === "PUT") {
      const asked = String(body.provider || "");
      const provider = asked === "google" ? "mapbox" : asked;
      if (!["auto", "osm", "mapbox"].includes(provider)) throw new Error("Fournisseur d'adresses invalide");
      required(
        await admin.from("pricing_rules").upsert(
          {
            vehicle_type: "address_search_provider",
            is_active: false,
            rule: { provider, updatedAt: new Date().toISOString() },
          },
          { onConflict: "vehicle_type" },
        ),
      );
      return { ok: true, provider };
    }
    throw new Error("Méthode non autorisée");
  }
  if (p === "/api/admin/pricing") {
    if (method === "PUT") {
      const type = body.vehicleType;
      if (!Object.hasOwn(DEFAULT_PRICING, type) || body.tariffVersion !== TARIFF_VERSION)
        throw new Error("Barème invalide : rechargez la page de tarification.");
      const problem = tariffRuleProblem(body);
      if (problem) throw new Error(problem);
      const rule = {
        ...DEFAULT_PRICING[type],
        ...Object.fromEntries(TARIFF_FIELDS.map((key) => [key, body[key]])),
        tariffVersion: TARIFF_VERSION,
      };
      required(await admin.from("pricing_rules").upsert({ vehicle_type: type, rule }, { onConflict: "vehicle_type" }));
      return { rule: { ...rule, vehicleType: type } };
    }
    if (method !== "GET") throw new Error("Méthode non autorisée");
    const rows = required(
      await admin.from("pricing_rules").select("vehicle_type,rule").in("vehicle_type", Object.keys(DEFAULT_PRICING)),
    );
    return {
      mode: "tariff",
      tariffVersion: TARIFF_VERSION,
      rules: Object.entries(pricingRules(rows)).map(([vehicleType, rule]) => ({ ...rule, vehicleType })),
    };
  }

  if (p === "/api/admin/drivers/documents") {
    if (method === "PATCH") {
      if (!["approved", "rejected"].includes(body.status)) throw new Error("Statut invalide");
      const reason = String(body.reason || "")
        .trim()
        .slice(0, 300);
      if (body.status === "rejected" && reason.length < 3) throw new Error("Indiquez le motif du refus");
      const doc = required(
        await admin
          .from("driver_documents")
          .update({
            status: body.status,
            rejection_reason: body.status === "rejected" ? reason : "",
            reviewed_at: new Date().toISOString(),
          })
          .eq("id", body.documentId)
          .select("user_id")
          .single(),
      );
      const c = driverCompliance(
        required(await admin.from("driver_documents").select("doc_type,status,valid_until").eq("user_id", doc.user_id)),
      );
      if (!c.canDrive) {
        required(
          await admin
            .from("drivers")
            .update({ is_online: false })
            .eq("user_id", doc.user_id)
            .eq("documents_override", false),
        );
        const released = await releaseQueuedForDriver(admin, doc.user_id, "documents_non_compliant");
        if (released) await assignOffer(admin, released);
      }
      return { ok: true };
    }
    const d = required(await admin.from("drivers").select("user_id").eq("id", q.get("driverId")).single());
    const docs = required(await admin.from("driver_documents").select("*").eq("user_id", d.user_id));
    const c = driverCompliance(docs);
    return {
      documents: await Promise.all(
        docs.map(async (x) => ({
          ...docShape(x),
          url: (await admin.storage.from(DOCUMENTS_BUCKET).createSignedUrl(x.file_path, 600)).data?.signedUrl || null,
        })),
      ),
      compliance: { ...c, problem: complianceProblem(c) },
    };
  }
  if (p === "/api/admin/drivers") {
    if (method === "PATCH") {
      if (body.isApproved === true && body.force !== true) {
        const t = required(await admin.from("drivers").select("user_id").eq("id", body.driverId).single());
        const c = driverCompliance(
          required(await admin.from("driver_documents").select("doc_type,status,valid_until").eq("user_id", t.user_id)),
        );
        if (!c.canBeApproved) throw new Error(`Validation impossible. ${complianceProblem(c)}`);
      }
      let patch;
      if ("vehicleClass" in body) {
        if (!isVehicleClass(body.vehicleClass)) throw new Error("Gamme invalide");
        const t = required(
          await admin.from("drivers").select("accepts_classes,vehicle").eq("id", body.driverId).single(),
        );
        patch = {
          vehicle_class: body.vehicleClass,
          accepts_classes: sanitizeAcceptedClasses(body.vehicleClass, t.accepts_classes),
          vehicle: { ...(t.vehicle || {}), type: body.vehicleClass },
        };
      } else
        patch =
          "isPriority" in body
            ? { is_priority: Boolean(body.isPriority) }
            : "cashDebtExempt" in body
            ? { cash_debt_exempt: body.cashDebtExempt === true }
            : {
                is_approved: Boolean(body.isApproved),
                documents_override: body.isApproved === true && body.force === true,
                ...(body.isApproved ? {} : { is_online: false }),
              };
      required(await admin.from("drivers").update(patch).eq("id", body.driverId));
      if ("isApproved" in body && !("isPriority" in body) && !("vehicleClass" in body) && !("cashDebtExempt" in body)) {
        const target = required(await admin.from("drivers").select("user_id").eq("id", body.driverId).single());
        const { recordDriverAccess } = await import("./driver-warnings.server");
        await recordDriverAccess(admin, target.user_id, body.isApproved !== true);
        if (body.isApproved !== true) {
          const released = await releaseQueuedForDriver(admin, target.user_id, "driver_suspended");
          if (released) await assignOffer(admin, released);
        }
      }
      return { ok: true };
    }
    let query = admin.from("drivers").select("*");
    if (q.get("pending")) query = query.eq("is_approved", false);
    const ds = required(await query);
    const ids = ds.map((d) => d.user_id);
    const allDocs = [];
    const profiles = new Map();
    // One query per 200 drivers instead of one query per driver (the page took 15 s with 600 drivers).
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200);
      const [docs, ps] = await Promise.all([
        admin.from("driver_documents").select("user_id,doc_type,status,valid_until").in("user_id", part),
        admin.from("profiles").select("id,name,username,avatar,balance").in("id", part),
      ]);
      allDocs.push(...required(docs));
      for (const row of required(ps)) profiles.set(row.id, { name: row.name, username: row.username, avatar: row.avatar, balance: Number(row.balance) || 0 });
    }
    const docsOf = new Map();
    for (const row of allDocs) docsOf.set(row.user_id, [...(docsOf.get(row.user_id) || []), row]);
    return {
      drivers: await Promise.all(
        ds.map(async (d) => ({
          ...driverShape(d),
          documents: ((c) => ({
            override: Boolean(d.documents_override),
            approved: c.approved,
            required: c.required,
            canBeApproved: c.canBeApproved,
            problem: complianceProblem(c),
          }))(driverCompliance(docsOf.get(d.user_id) || [])),
          userId: profiles.get(d.user_id) || { name: "", username: "", avatar: "" },
        })),
      ),
    };
  }
  if (p === "/api/admin/users" && method === "DELETE") {
    // Full erasure chosen by the admin: account, documents, rides, wallet and payment history.
    const target = String(body.userId || "");
    if (!/^[0-9a-f-]{36}$/i.test(target)) throw new Error("Compte invalide");
    if (target === uid) throw new Error("Vous ne pouvez pas supprimer votre propre compte");
    // Do not erase payment/accounting records or cancel Gold before checking
    // whether the account can actually be deleted safely.
    for (const [table, column] of [
      ["wallet_transactions", "user_id"],
      ["payouts", "driver_id"],
      ["withdrawal_requests", "driver_id"],
    ]) {
      const { data, error } = await admin.from(table).select("id").eq(column, target).limit(1);
      if (error) throw new Error(error.message);
      if (data.length)
        throw new Error(
          "Ce compte contient des opérations financières à archiver avant suppression. Contactez le responsable des données.",
        );
    }
    const { data: files, error: fileListError } = await admin.storage
      .from(DOCUMENTS_BUCKET)
      .list(target, { limit: 1000 });
    if (fileListError) throw new Error(fileListError.message);
    if ((files || []).length === 1000) throw new Error("Trop de documents à effacer automatiquement.");
    const { closeGoldBillingForDeletedAccount } = await import("./driver-gold.server");
    try {
      await closeGoldBillingForDeletedAccount(admin, target);
    } catch {
      throw new Error("La facturation StrasDrive Gold doit être clôturée avant la suppression du compte.");
    }
    await (await import("./fleet-documents.server")).clearDriverFleetDocuments(admin, target);
    await (await import("./identity.server")).clearIdentity(admin, target);
    const removed = required(await admin.rpc("admin_delete_account", { _user: target }));
    required(await admin.from("push_tokens").delete().eq("user_id", target));
    // Inbox threads are owned by immutable account id even after an e-mail change.
    required(
      await admin
        .from("contact_messages")
        .delete()
        .in("topic", ["driver_conversation", ...Object.values(DRIVER_FEEDBACK_TOPICS)])
        .like("message", '%"userId":"' + target + '"%'),
    );
    if (files?.length)
      required(await admin.storage.from(DOCUMENTS_BUCKET).remove(files.map((f) => `${target}/${f.name}`)));
    const { error } = await admin.auth.admin.deleteUser(target);
    if (error && !/not.?found/i.test(error.message))
      throw new Error(`Données effacées, mais l’accès au compte n’a pas pu être supprimé : ${error.message}`);
    return { ok: true, removed };
  }
  if (p === "/api/admin/users") {
    // Every account is searchable (the first 100 profiles only used to be), newest first, by pages.
    const [ps, rs] = await Promise.all([
      (async () => {
        const rows = [];
        for (let from = 0; from < 20000; from += 1000) {
          const chunk = required(
            await admin
              .from("profiles")
              .select("id,name,username,avatar,balance,created_at,phone")
              .order("created_at", { ascending: false })
              .range(from, from + 999),
          );
          rows.push(...chunk);
          if (chunk.length < 1000) break;
        }
        return rows;
      })(),
      admin.from("user_roles").select("user_id,role"),
    ]);
    const rolesOf = new Map();
    for (const row of required(rs)) rolesOf.set(row.user_id, [...(rolesOf.get(row.user_id) || []), row.role]);
    const roleOf = (id) => {
      const roles = rolesOf.get(id) || [];
      return roles.includes("admin") ? "admin" : roles.includes("driver") ? "driver" : "rider";
    };
    const term = String(q.get("q") || "").trim().toLowerCase();
    const wanted = q.get("role");
    const matching = ps
      .map((row) => ({ ...profileShape(row), role: roleOf(row.id) }))
      .filter((row) => (!wanted || row.role === wanted) && (!term || `${row.name || ""} ${row.username || ""}`.toLowerCase().includes(term)));
    const limit = Math.min(100, Math.max(1, parseInt(q.get("limit"), 10) || 30));
    const pageNumber = Math.max(1, parseInt(q.get("page"), 10) || 1);
    return {
      users: matching.slice((pageNumber - 1) * limit, pageNumber * limit),
      pagination: { page: pageNumber, pages: Math.max(1, Math.ceil(matching.length / limit)), total: matching.length },
      counts: ps.reduce(
        (c, row) => {
          c.all++;
          c[roleOf(row.id)]++;
          if (Date.now() - new Date(row.created_at).getTime() < 7 * 864e5) c.week++;
          return c;
        },
        { all: 0, rider: 0, driver: 0, admin: 0, week: 0 },
      ),
    };
  }
  if (p === "/api/admin/driver-feedback") {
    if (method !== "GET") throw new Error("Méthode non autorisée");
    const topic = driverFeedbackTopic(q.get("kind"));
    if (!topic) throw new Error("Type de retour invalide");
    const page = Math.max(1, Math.min(1000, Number.parseInt(q.get("page"), 10) || 1));
    const start = (page - 1) * 30;
    const rows = required(
      await admin
        .from("contact_messages")
        .select("id,name,email,topic,status,message,created_at")
        .eq("topic", topic)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(start, start + 30),
    );
    return { messages: rows.slice(0, 30), hasMore: rows.length > 30 };
  }
  if (p === "/api/admin/support") {
    if (method === "POST") {
      const { archiveSupport } = await import("./admin-support-archive.server");
      return archiveSupport(admin, body.id, body.expectedMessage);
    }
    if (method === "PATCH") {
      if (!["open", "resolved"].includes(body.status)) throw new Error("Statut invalide");
      required(
        await admin
          .from("contact_messages")
          .update({ status: body.status, resolved_at: body.status === "resolved" ? new Date().toISOString() : null })
          .eq("id", body.id),
      );
      return { ok: true };
    }
    const status = q.get("status") || "open";
    if (!["open", "resolved", "archive"].includes(status)) throw new Error("Statut invalide");
    const { adminSupportMessages } = await import("./admin-support-archive.server");
    return adminSupportMessages(admin, status);
  }
  if (p === "/api/admin/overview") {
    const rs = required(
      await (role === "admin" ? admin : db)
        .from("rides")
        .select("*")
        .eq("is_test", false)
        .order("created_at", { ascending: false })
        .limit(1000),
    );
    const completed = rs.filter((r) => r.status === "completed"),
      today = new Date().toISOString().slice(0, 10);
    const todayR = completed.filter((r) => r.completed_at?.startsWith(today));
    const sum = (rows, key) => rows.reduce((s, r) => s + Number(r.fare[key] || 0), 0);
    if (role === "driver") {
      const d = required(await db.from("drivers").select("*").eq("user_id", uid).single());
      const mine = completed.filter((r) => r.driver_id === uid);
      return {
        wallet: { balance: Number(profile.balance) },
        stats: d.stats,
        today: {
          earnings: sum(
            mine.filter((r) => r.completed_at?.startsWith(today)),
            "driverEarnings",
          ),
          trips: mine.filter((r) => r.completed_at?.startsWith(today)).length,
        },
        week: { total: sum(mine, "driverEarnings"), trips: mine.length, byDay: [] },
        recentRides: await Promise.all(mine.slice(0, 10).map((r) => serialize(admin, r, uid, true))),
      };
    }
    const [ps, dsRes] = await Promise.all([
      admin.from("profiles").select("id", { count: "exact", head: true }),
      admin.from("drivers").select("is_online,is_approved"),
    ]);
    const ds = required(dsRes);
    return {
      ridesToday: rs.filter((r) => r.created_at.startsWith(today)).length,
      activeRides: rs.filter((r) => active.includes(r.status)).length,
      revenueToday: sum(todayR, "total"),
      platformFeesToday: sum(todayR, "platformFee"),
      onlineDrivers: ds.filter((d) => d.is_online).length,
      pendingDrivers: ds.filter((d) => !d.is_approved).length,
      totalUsers: ps.count,
      totalDrivers: ds.length,
      openSupport: (
        await admin
          .from("contact_messages")
          .select("id", { count: "exact" })
          .eq("status", "open")
          .not(
            "topic",
            "in",
            `(ride_chat_archive,ride_chat_cleanup,gold_apple,${Object.values(DRIVER_FEEDBACK_TOPICS).join(",")})`,
          )
      ).count,
      recentRides: await Promise.all(rs.slice(0, 10).map((r) => serialize(admin, r, uid, true))),
      revenue7d: [],
      statusBreakdown: { completed: completed.length },
    };
  }
  throw new Error("Ce service n’est pas encore disponible");
}
const TEST_PIN = "0000";
const TEST_PICKUP = { lat: 48.5833, lng: 7.7458, address: "Place Kléber, 67000 Strasbourg (test)" };
const TEST_DROPOFF = { lat: 48.585, lng: 7.7342, address: "Gare de Strasbourg, 67000 Strasbourg (test)" };
// Values shared between offer polls of one server instance for a moment. Only finished values are
// kept, never a pending read: a Worker request may not wait on another request's network call.
const pollCache = new Map();
// Rides being planned by a poll of this server (id -> when), so parallel polls do not plan them twice.
const planningNow = new Map();
async function briefly(key, ms, load) {
  const hit = pollCache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = await load();
  // Per-account keys (roles) keep the cache small: drop everything past a few thousand entries.
  if (pollCache.size > 5000) pollCache.clear();
  pollCache.set(key, { at: Date.now(), value });
  return value;
}
async function pendingTestOffer(db, uid) {
  // The (rare) test offer first: the busy check only runs when one exists, one read per poll instead of two.
  const ride = required(
    await db
      .from("rides")
      .select("*")
      .eq("status", "searching")
      .eq("is_test", true)
      .eq("load_test", false)
      .eq("offer_driver_id", uid)
      .gt("offer_expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1),
  )[0];
  if (!ride) return null;
  const busy = required(
    await db.from("rides").select("id").eq("driver_id", uid).in("status", ["accepted", "arrived", "in_progress"]),
  );
  if (busy.length) return null;
  return { ride, driver: required(await db.from("drivers").select("*").eq("user_id", uid).single()) };
}
// Grouped reads: a SQL function created by Lovable (docs/lovable/dispatch-base.md) answers in one call;
// while it does not exist (or fails), `fallback` does the separate reads. A missing function is
// retried once a minute per server copy.
const rpcMissingUntil = new Map();
async function rpcOr(db, name, args, fallback, valid = (data) => data?.driver) {
  if (Date.now() > (rpcMissingUntil.get(name) || 0)) {
    const { data, error } = (await db.rpc?.(name, args)) || {};
    if (!error && data && typeof data === "object" && valid(data)) return data;
    rpcMissingUntil.set(name, Date.now() + 60000);
    if (error && error.code !== "PGRST202" && error.code !== "42883") console.error(name, error.message);
  }
  return fallback();
}
// One database call for the whole driver pool once Lovable has created dispatch_pool_snapshot()
// (docs/lovable/dispatch-base.md); until then, or if it fails, the separate reads below are used.
let snapshotMissingUntil = 0;
async function dispatchPool(db) {
  if (Date.now() > snapshotMissingUntil) {
    const { data, error } = await db.rpc("dispatch_pool_snapshot");
    if (!error && data && Array.isArray(data.drivers)) return poolFromSnapshot(data);
    snapshotMissingUntil = Date.now() + 60000;
    if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("dispatch_pool_snapshot", error.message);
  }
  return dispatchPoolReads(db);
}
function poolFromSnapshot(snap) {
  const testIds = new Set(snap.drivers.filter((d) => d.load_test).map((d) => d.user_id));
  const stats = new Map(snap.drivers.map((d) => [d.user_id, d]));
  const settings = snap.chained_settings ? sanitizeChainedRideSettings(snap.chained_settings) : { ...DEFAULT_CHAINED_RIDE_SETTINGS };
  const online = snap.drivers.map(({ load_test, earned_today, declines_today, online_seconds_today, destination_mode, ...d }) => d);
  return buildPool({
    online: { data: online, error: null },
    testIds,
    activeRows: { data: snap.active || [], error: null },
    settings,
    heldResult: { data: snap.held || [], error: null },
    statsFor: (ids) =>
      ids.map((id) => {
        const d = stats.get(id) || {};
        return {
          earned_today: Math.round((Number(d.earned_today) || 0) * 100) / 100,
          online_seconds_today: Number(d.online_seconds_today) || 0,
          declines_today: Number(d.declines_today) || 0,
          destination_mode: d.destination_mode?.activation_id
            ? { active: true, activationId: d.destination_mode.activation_id, target: d.destination_mode.target }
            : null,
        };
      }),
  });
}
async function dispatchPoolReads(db) {
  // Independent reads go out together: each sequential round trip used to add to every offer poll.
  const [online, testIds, activeRows, settings, heldResult] = await Promise.all([
    // Only what dispatch decides on: the stats and payout columns (a year of online time) made
    // every planning read heavy (load test, Dec 2026).
    db.from("drivers").select(DISPATCH_DRIVER_COLUMNS).eq("is_online", true).eq("is_approved", true),
    loadTestIds(db),
    db.from("rides").select("id,driver_id,rider_id,status,dropoff,live_route,is_test").in("status", active),
    getChainedRideSettings(db),
    // Drivers holding a live turn (any driver of a wave): one ride at a time per driver.
    db
      .from("rides")
      // Only the two numbers the swap needs, not the whole fare and route (the route carries the map line):
      // read on every offer poll, the full columns slowed the database at 300 drivers (load test, Dec 2026).
      .select(
        "id,offer_driver_id,offer_expires_at,dispatch_phase,dispatch_windows,pickup,earn:fare->driverEarnings,dur:route->durationSeconds",
      )
      .eq("status", "searching")
      .in("dispatch_phase", ["priority", "nearest", "private", "destination"]),
  ]);
  return buildPool({ online, testIds, activeRows, settings, heldResult, statsFor: (ids) => dayStats(db, ids) });
}
async function buildPool({ online, testIds, activeRows, settings, heldResult, statsFor }) {
  const held = new Map();
  // A priority driver alone on a ride's turn (his 10 s): that ride, so a better paid one can replace it.
  const heldSolo = new Map();
  const heldNow = Date.now();
  for (const row of heldResult.data || []) {
    const { earn, dur, ...rest } = row;
    const ride = { ...rest, fare: { driverEarnings: earn }, route: { durationSeconds: dur } };
    for (const id of liveOfferIds(ride, heldNow)) {
      held.set(id, ride.id);
      const offer = ride.dispatch_windows?.offers?.[id];
      const wave = ride.dispatch_windows?.wave;
      if (offer?.group === "priority" && wave && offer.wave === wave.id && Date.parse(wave.nextJoinAt || "") > heldNow) heldSolo.set(id, ride);
    }
    if (ride.offer_driver_id && Date.parse(ride.offer_expires_at || "") > heldNow && !held.has(ride.offer_driver_id)) {
      if (ride.dispatch_windows?.version !== 2 || !["priority", "nearest"].includes(ride.dispatch_phase)) held.set(ride.offer_driver_id, ride.id);
    }
  }
  // Tagged here once, so every dispatch decision can keep load-test and real drivers apart.
  const ds = required(online).map((driver) => ({
    ...driver,
    ...(testIds.has(driver.user_id) ? { load_test: true } : {}),
    ...(held.has(driver.user_id) ? { offerHeldOn: held.get(driver.user_id) } : {}),
    ...(heldSolo.has(driver.user_id)
      ? { heldSolo: true, heldPerHour: offerProfit(heldSolo.get(driver.user_id), driver)?.perHour ?? null }
      : {}),
  }));
  const rows = required(activeRows);
  const busy = new Set(rows.flatMap((ride) => [ride.driver_id, ride.rider_id].filter(Boolean)));
  const queuedDrivers = new Set(rows.filter((ride) => ride.status === "queued").map((ride) => ride.driver_id));
  const currentByDriver = new Map(
    rows.filter((ride) => transporting.includes(ride.status) && ride.driver_id).map((ride) => [ride.driver_id, ride]),
  );
  const free = ds.filter((driver) => !busy.has(driver.user_id));
  const chained = settings.enabled
    ? ds
        .filter((driver) => {
          const current = currentByDriver.get(driver.user_id);
          return (
            current?.status === "in_progress" &&
            !queuedDrivers.has(driver.user_id) &&
            !rows.some((ride) => ride.rider_id === driver.user_id)
          );
        })
        .map((driver) => preliminaryChainedCandidate(driver, currentByDriver.get(driver.user_id), settings))
        .filter(Boolean)
    : [];
  const candidates = [...free, ...chained];
  if (!candidates.length) return candidates;
  const extra = await statsFor(candidates.map((d) => d.user_id));
  return candidates.map((d, i) => ({ ...d, ...extra[i] }));
}
/** Today's earnings, online time, refusals and Destination mode per driver (separate reads, fallback path). */
async function dayStats(db, ids) {
  // Today's net earnings (Paris day) for the fair-share rule.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  const since = new Date(Date.parse(`${day}T00:00:00Z`) - 2 * 3600e3).toISOString();
  const [done, modesResult, onlineRows, declineRows] = await Promise.all([
    // Today's earnings change slowly: read once a minute for every driver, only the amount.
    briefly(`earnedToday:${day}`, 60000, async () =>
      required(
        await db
          .from("rides")
          .select("driver_id,completed_at,earn:fare->driverEarnings")
          .eq("status", "completed")
          .eq("is_test", false)
          .gte("completed_at", since),
      ),
    ),
    db
      .from("driver_destination_modes")
      .select("user_id,activation_id,target")
      .in("user_id", ids)
      .not("activation_id", "is", null),
    // Online time today (fair share is judged per hour online), once a minute for every online driver.
    briefly(`onlineDays:${day}`, 60000, async () =>
      required(await db.from("drivers").select("user_id,days:stats->onlineTime->days").eq("is_online", true)),
    ),
    // Offers refused or left to expire today, once a minute.
    briefly(`declinesToday:${day}`, 60000, async () =>
      required(await db.from("rides").select("declined").gte("created_at", since).neq("declined", "{}")),
    ),
  ]);
  const modes =
    modesResult.error?.code === "PGRST205" || modesResult.error?.code === "42P01" ? [] : required(modesResult);
  const modesByDriver = new Map(modes.map((mode) => [mode.user_id, mode]));
  const earned = {};
  for (const x of done) {
    if (new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(x.completed_at)) !== day)
      continue;
    earned[x.driver_id] = (earned[x.driver_id] || 0) + (Number(x.earn) || 0);
  }
  const onlineToday = new Map((onlineRows || []).map((row) => [row.user_id, Number(row.days?.[day]) || 0]));
  const declines = {};
  for (const row of declineRows || []) for (const id of row.declined || []) declines[id] = (declines[id] || 0) + 1;
  return ids.map((id) => {
    const mode = modesByDriver.get(id);
    return {
      earned_today: Math.round((earned[id] || 0) * 100) / 100,
      online_seconds_today: onlineToday.get(id) || 0,
      declines_today: declines[id] || 0,
      destination_mode: mode ? { active: true, activationId: mode.activation_id, target: mode.target } : null,
    };
  });
}
async function withDriverGold(db, driver) {
  if (!driver || driver.is_priority) return driver;
  const { driverGold } = await import("./driver-gold.server");
  return { ...driver, gold_active: (await driverGold(db, driver)).active };
}
// This also runs from the cron endpoint when all drivers and riders are backgrounded.
export async function refreshDestinationOffers(db, uid = null) {
  let query = db.from("rides").select("*").eq("status", "searching");
  if (uid) {
    query = query.eq("dispatch_phase", "destination").eq("offer_driver_id", uid);
  } else {
    query = query.or(
      `dispatch_phase.eq.destination,and(destination_activation_id.not.is.null,offer_expires_at.lte.${new Date().toISOString()}),offer_expires_at.lte.${new Date(Date.now() - ABANDONED_SEARCH_MS).toISOString()}`,
    );
  }
  const rides = required(await query.order("offer_expires_at", { nullsFirst: true }).limit(100));
  if (!rides.length) return 0;
  const pool = await dispatchPool(db);
  await Promise.all(rides.map((ride) => assignOffer(db, ride, pool)));
  return rides.length;
}

async function refreshDriverDestinationOffers(db, uid) {
  await refreshDestinationOffers(db, uid).catch((error) => console.error("Relance des offres Destination", error));
}

async function destinationMatchesFor(ride, drivers) {
  // Use the last observed GPS fix, also used by ordinary dispatch when the app is backgrounded.
  const candidates = availableFor(ride, drivers).filter((driver) => destinationMatch(ride, driver));
  const matches = new Map();
  if (!candidates.length) return matches;
  const trip = ride.route?.approximate === false ? ride.route : await routeBetween(ride.pickup, ride.dropoff);
  if (trip.approximate || !Number.isFinite(trip.distanceMeters)) return matches;
  await Promise.all(
    candidates.map(async (driver) => {
      const target = driver.destination_mode.target;
      const origin = driver.chainCandidate?.currentRide?.dropoff || driver.location;
      const [direct, approach, remaining] = await Promise.all([
        routeBetween(origin, target),
        routeBetween(origin, ride.pickup),
        routeBetween(ride.dropoff, target),
      ]);
      if ([direct, approach, remaining].some((leg) => leg.approximate || !Number.isFinite(leg.distanceMeters))) return;
      const match = destinationMatch(ride, driver, {
        directKm: direct.distanceMeters / 1000,
        approachKm: approach.distanceMeters / 1000,
        tripKm: trip.distanceMeters / 1000,
        remainingKm: remaining.distanceMeters / 1000,
      });
      if (match) matches.set(driver.user_id, match);
    }),
  );
  return matches;
}

/** Ends a priority driver's turn on a ride he left for a better one, then offers that ride to the next drivers. */
async function releasePriorityTurn(db, rideId, driverId) {
  const ride = (await db.from("rides").select("*").eq("id", rideId).eq("status", "searching").maybeSingle()).data;
  const offer = ride?.dispatch_windows?.offers?.[driverId];
  if (!offer || Date.parse(offer.expiresAt) <= Date.now()) return;
  const now = new Date().toISOString();
  const rev = Number(ride.dispatch_windows.rev) || 0;
  const windows = { ...ride.dispatch_windows, rev: rev + 1, offers: { ...ride.dispatch_windows.offers, [driverId]: { ...offer, expiresAt: now, swapped: true } } };
  let q = db.from("rides").update({ dispatch_windows: windows, offer_expires_at: now }).eq("id", rideId).eq("status", "searching");
  q = rev ? q.eq("dispatch_windows->>rev", String(rev)) : q.is("dispatch_windows->rev", null);
  const updated = required(await q.select("*"))[0];
  if (!updated) return;
  await publishLive([driverId], "offer-closed", { rideId });
  await assignOffer(db, updated);
}

export async function advanceIndividualDispatch(db, rideId, expectedAt) {
  const ride = required(await db.from("rides").select("*").eq("id", rideId).single());
  const due = nextDispatchDeadline(ride);
  if (!due || due !== expectedAt) return { advanced: false, stale: true };
  if (Date.parse(due) > Date.now()) return { advanced: false, early: true };
  const fresh = await assignOffer(db, ride);
  return { advanced: fresh !== ride, status: fresh.status, nextAt: nextDispatchDeadline(fresh) };
}

/** Crée la vraie course d'une réservation, 10 minutes avant l'heure prévue. Son identifiant fixe empêche tout doublon. */
export async function launchScheduledRide(db, { rideId, request, pickup, dropoff, vehicleType, startedBy = null, favoriteDriverId = null }) {
  const uid = request.rider_id;
  const profile = required(await db.from("profiles").select("id,balance").eq("id", uid).maybeSingle());
  if (!profile) return null;
  if (await hasPassengerRide(db, uid)) throw new Error("Vous avez déjà une course en cours");
  const debts = await import("./rider-debts.server");
  if (await debts.debtEnabled(db)) await debts.assertNoUnpaidBalance(db, uid);
  const quote = await compensatedQuote(db, uid, await estimates(db, pickup, dropoff));
  const fare = quote.estimates[vehicleType];
  if (!fare || quote.route.distanceMeters < 100) throw new Error("Tarif indisponible pour ce trajet");
  const method = ["card", "wallet"].includes(request.payment_method) ? request.payment_method : "cash";
  let payment = { method };
  let holdIntentId = null;
  if (method === "card") {
    const card = required(
      await db.from("rider_payment_methods").select("id, stripe_payment_method_id, brand, last4").eq("user_id", uid).eq("environment", await paymentEnvironment())
        .order("is_default", { ascending: false }).order("created_at", { ascending: false }).limit(1),
    )[0];
    if (!card) throw new Error("Aucune carte bancaire enregistrée");
    const { holdRideFare } = await import("./vtc-card-hold.server.js");
    const hold = await holdRideFare(db, { userId: uid, rideId, fareEuros: fare.total, paymentMethodId: card.stripe_payment_method_id, scheduled: true });
    if (hold.status !== "requires_capture") throw new Error("Votre banque demande une validation de la carte");
    holdIntentId = hold.intentId;
    payment = { method: "card", intent_id: hold.intentId, status: "hold", brand: card.brand, last4: card.last4 };
  } else {
    const problem = bookingPaymentProblem(method, profile.balance, fare.total);
    if (problem) throw new Error(problem);
  }
  const reserved = request.status === "confirmed" ? request.favorite_driver_id : null;
  const inserted = await db.from("rides").insert({
    id: rideId, rider_id: uid, vehicle_type: vehicleType, pickup, dropoff,
    // Pas d'attente payante : le chauffeur peut arriver avant l'heure réservée.
    fare: { ...fare, pickupWaitingEnabled: false },
    route: { ...quote.route, scheduledFor: request.scheduled_at, reservedDriverId: reserved, ...(startedBy ? { startedBy } : {}) },
    pin: String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, "0"),
    payment, rider_rating: (await accountRating(db, uid, "rider")).average,
    favorite_driver_id: reserved || favoriteDriverId, dispatch_windows: { version: 2, offers: {} },
    // « Démarrer » : proposée à lui seul, le temps de la lui attribuer.
    ...(startedBy ? { dispatch_phase: "private", offer_driver_id: startedBy, offer_expires_at: new Date(Date.now() + 60000).toISOString() } : {}),
  }).select("*").single();
  if (inserted.error) {
    // Un autre serveur vient de créer cette même course : son empreinte bancaire est la même, on n'y touche pas.
    if (inserted.error.code === "23505" && /rides_pkey/.test(inserted.error.message)) return null;
    if (holdIntentId) {
      const { cancelRideHold } = await import("./vtc-card-hold.server.js");
      await cancelRideHold(db, { paymentIntentId: holdIntentId }).catch((error) => console.error("Libération de l'empreinte (réservation)", error?.message || error));
    }
    throw new Error(inserted.error.message);
  }
  return startedBy ? inserted.data : assignOffer(db, inserted.data);
}

/** Pourquoi la course vient d’échapper au chauffeur qui touche « Accepter ». */
export function offerGone(ride, uid) {
  if (ride?.status === "cancelled") return "Le client a annulé la course.";
  if (ride?.driver_id && ride.driver_id !== uid) return "Un autre chauffeur a accepté cette course avant vous.";
  return "Cette course n’est plus disponible.";
}

/** Tâche régulière des réservations, partagée par plusieurs points d'entrée. */
export async function runReservations(db) {
  const { runPendingCharges } = await import("./ride-tips.server");
  await runPendingCharges(db).catch((error) => console.error("Débits de fin de course", error?.message || error));
  const { runScheduledRides } = await import("./scheduled-rides.server");
  return runScheduledRides(db, launchScheduledRide);
}

async function assignOffer(db, r, pool, skipDestination = false) {
  if (r.status !== "searching") return r;
  if (r.is_test && !r.load_test) {
    if (r.offer_expires_at && new Date(r.offer_expires_at).getTime() > Date.now()) return r;
    const closed = required(
      await db
        .from("rides")
        .update({ status: "no_drivers", dispatch_phase: null, offer_driver_id: null, offer_expires_at: null })
        .eq("id", r.id)
        .eq("status", "searching")
        .select("*"),
    )[0];
    if (closed)
      await endRideOfferLiveActivities(db, r.id).catch((error) => {
        console.error("Fermeture Live Activity à l’expiration", error?.message || error);
      });
    return closed || r;
  }
  // An abandoned search is closed (and its card hold released below), never offered again.
  const abandoned = isAbandonedSearch(r);
  // Load-test rides go only to load-test drivers, and real rides never reach them.
  let drivers = abandoned ? [] : sameWorld(r.load_test, pool || (await briefly("dispatchPool", PLANNING_POOL_MS, () => dispatchPool(db))));
  if (r.load_test) drivers = drivers.filter((driver) => !driver.chainCandidate);
  const blockResult = await db
    .from("user_blocks")
    .select("blocker_id,blocked_id")
    .or(`blocker_id.eq.${r.rider_id},blocked_id.eq.${r.rider_id}`);
  const blocked = ["42P01", "PGRST205"].includes(blockResult.error?.code) ? [] : required(blockResult);
  const excluded = new Set(blocked.map((b) => (b.blocker_id === r.rider_id ? b.blocked_id : b.blocker_id)));
  drivers = drivers.filter((d) => !excluded.has(d.user_id) && compensationDriverAllowed(r, d.user_id));
  if (r.payment?.method === "cash" && drivers.length) {
    const { financialSafety } = await briefly("securitySettings", 15000, () => getSecuritySettings(db));
    if (financialSafety.enabled && financialSafety.cashDebtLimit) {
      const balances = required(
        await db
          .from("profiles")
          .select("id,balance")
          .in(
            "id",
            drivers.map((driver) => driver.user_id),
          ),
      );
      const byId = new Map(balances.map(({ id, balance }) => [id, balance]));
      drivers = drivers.filter((driver) => cashRideAllowed(r, byId.get(driver.user_id), financialSafety, driver.cash_debt_exempt === true));
    }
  }
  // Enrich only the candidates near drop-off; a failed/approximate route removes them, never free drivers.
  if (!r.load_test && !abandoned) drivers = await prepareChainedDrivers(db, r, drivers, mapboxRoute);
  let route = r.route;
  if (!abandoned && !r.dispatch_phase && !route?.goldReturn) {
    const candidates = availableFor(r, drivers);
    const approachKm = candidates.reduce((best, driver) => Math.min(best, distanceToPickupKm(r, driver)), Infinity);
    const approachSeconds = Number.isFinite(approachKm) ? approachSecondsFor(approachKm * 1350) : 0;
    const goldReturn = await goldReturnHintForRide(r, approachSeconds, routeBetween);
    if (goldReturn) route = { ...route, goldReturn };
  }
  const targetId = r.dispatch_phase === "private" ? r.offer_driver_id : !r.dispatch_phase ? r.favorite_driver_id : null;
  const target = targetId && drivers.find((driver) => driver.user_id === targetId);
  if (target && !route?.goldReturn) {
    const checked = await withDriverGold(db, target);
    drivers = drivers.map((driver) => (driver === target ? checked : driver));
  }
  const matches =
    !abandoned && !skipDestination && !r.is_test && !r.dispatch_phase && !r.destination_activation_id && !r.favorite_driver_id && !route?.goldReturn
      ? await destinationMatchesFor({ ...r, route }, drivers)
      : new Map();
  let patch = abandoned
    ? { status: "no_drivers", dispatch_phase: null, offer_driver_id: null, offer_expires_at: null }
    : planDispatch({ ...r, route }, drivers, Date.now(), matches);
  if (!patch) return r;
  // Course réservée : la recherche recommence jusqu'à quelques minutes après l'heure prévue.
  if (patch.status === "no_drivers" && !abandoned && keepSearching(r) && r.dispatch_windows?.version === 2) {
    patch = {
      dispatch_phase: "nearest", offer_driver_id: null, offer_expires_at: new Date(Date.now() + 60000).toISOString(),
      dispatch_windows: { version: 2, offers: {} },
    };
  }
  // Each windows change carries a small revision number used as the concurrency guard: comparing the
  // whole windows JSON in the request URL failed ("Bad Request") once a ride had been offered to
  // hundreds of drivers, leaving it searching forever (load test, Dec 2026).
  const rev = Number(r.dispatch_windows?.rev) || 0;
  let update = route === r.route ? patch : { ...patch, route };
  if (r.dispatch_windows?.version === 2 && update.dispatch_windows) update = { ...update, dispatch_windows: { ...update.dispatch_windows, rev: rev + 1 } };
  let q = db
    .from("rides")
    .update(update)
    .eq("id", r.id)
    .eq("status", "searching");
  q = r.dispatch_phase ? q.eq("dispatch_phase", r.dispatch_phase) : q.is("dispatch_phase", null);
  q = r.offer_driver_id ? q.eq("offer_driver_id", r.offer_driver_id) : q.is("offer_driver_id", null);
  q = r.offer_expires_at ? q.eq("offer_expires_at", r.offer_expires_at) : q.is("offer_expires_at", null);
  if (r.dispatch_windows?.version === 2) q = rev ? q.eq("dispatch_windows->>rev", String(rev)) : q.is("dispatch_windows->rev", null);
  q = q.eq("declined", `{${(r.declined || []).join(",")}}`);
  const won = required(await q.select("*"))[0];
  // Only the request whose phase-guarded update succeeded sends the pushes, so each step notifies once.
  if (won) {
    // A priority driver switched to this better paid ride: the one he leaves goes on to the others at once.
    if (won.dispatch_phase === "priority" && won.offer_driver_id) {
      const leaving = drivers.find((driver) => driver.user_id === won.offer_driver_id);
      if (leaving?.heldSolo && leaving.offerHeldOn && leaving.offerHeldOn !== won.id) {
        await releasePriorityTurn(db, leaving.offerHeldOn, leaving.user_id).catch((error) =>
          console.error("Remplacement de course prioritaire", error?.message || error),
        );
      }
    }
    await markChainedOffers(db, r, won, drivers);
    const newly = newlyOfferedDriverIds(r, won, drivers);
    const step = { rideId: won.id, status: won.status, phase: won.dispatch_phase, nextAt: nextDispatchDeadline(won) || won.offer_expires_at || null };
    // Classic push for a phone in the background, and the live channel wakes open apps at once.
    // The rider is woken only when the ride's status changes (accepted, no driver...), not at each turn.
    await Promise.all([
      pushRideOffer(db, won, newly),
      publishLive(newly, "offer", step),
      won.status !== r.status ? publishLive([won.rider_id], "ride", step) : null,
    ]);
    if (won.status === "no_drivers") {
      await endRideOfferLiveActivities(db, won.id);
      // No driver was found, so the fare will never be captured: release the card authorization now,
      // otherwise the rider's hold stayed frozen for days (load test, Dec 2026).
      if (won.payment?.method === "card" && won.payment?.intent_id) {
        const { cancelRideHold } = await import("./vtc-card-hold.server.js");
        await cancelRideHold(db, { paymentIntentId: won.payment.intent_id }).catch((error) =>
          console.error("Libération de l'empreinte (aucun chauffeur)", error?.message || error),
        );
      }
    }
    return won;
  }
  const fresh = required(await db.from("rides").select("*").eq("id", r.id).single());
  if (patch.dispatch_phase === "destination" && fresh.status === "searching" && !fresh.dispatch_phase) {
    return assignOffer(db, fresh, undefined, true);
  }
  return fresh;
}

// Visiteurs non connectés (page d'accueil) : uniquement la recherche d'adresse et l'estimation.
export async function publicVtc(input) {
  if (input?.path === "/api/public/app-version") {
    return { buildId: typeof __STRASDRIVE_BUILD_ID__ === "string" ? __STRASDRIVE_BUILD_ID__ : null };
  }
  const path = String(input?.path || "");
  const url = new URL(path, "http://app");
  if (url.pathname === "/api/public/signup-email-check") {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { financialSafety } = await getSecuritySettings(supabaseAdmin);
    return {
      allowed:
        !financialSafety.enabled || !financialSafety.blockDisposableEmails || !hasDisposableEmail(input.body?.email),
    };
  }
  if (url.pathname === "/api/geo/search") {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const setting = required(
      await supabaseAdmin
        .from("pricing_rules")
        .select("rule")
        .eq("vehicle_type", "address_search_provider")
        .maybeSingle(),
    );
    return geoSearch(url.searchParams, fetch, setting?.rule?.provider || "auto");
  }
  if (url.pathname === "/api/rides/estimate") {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return estimates(supabaseAdmin, input.body?.pickup, input.body?.dropoff);
  }
  if (url.pathname === "/api/private-clients/scan") {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { scanInvitation } = await import("./private-clients.server");
    return scanInvitation(supabaseAdmin, input.body?.token);
  }
  throw new Error("Accès refusé");
}

async function roadAlerts(admin, { p, method, body, q, uid, isAdmin }) {
  const load = async (center) => {
    let query = admin.from("road_alerts").select("*").order("created_at", { ascending: false }).limit(2000);
    if (center) {
      const dLat = NEARBY_RADIUS_KM / 111;
      const dLng = NEARBY_RADIUS_KM / (111 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
      query = query
        .gte("lat", center.lat - dLat)
        .lte("lat", center.lat + dLat)
        .gte("lng", center.lng - dLng)
        .lte("lng", center.lng + dLng);
    }
    return required(await query).filter((a) => isAlertActive(a));
  };
  const withVotes = async (alerts) => {
    if (!alerts.length) return [];
    const votes = required(
      await admin
        .from("road_alert_votes")
        .select("alert_id, present")
        .eq("driver_id", uid)
        .in(
          "alert_id",
          alerts.map((a) => a.id),
        ),
    );
    const mine = new Map(votes.map((v) => [v.alert_id, v.present]));
    return alerts.map((a) => alertShape(a, uid, mine.get(a.id)));
  };

  if (p === "/api/admin/road-alerts") {
    if (!isAdmin) throw new Error("Accès administrateur requis");
    if (method === "DELETE") {
      const kind = q.get("kind");
      if (!ALERT_KINDS.includes(kind)) throw new Error("Type de signalement invalide");
      required(await admin.from("road_alerts").delete().eq("kind", kind));
      return { ok: true };
    }
    const all = required(
      await admin.from("road_alerts").select("*").order("created_at", { ascending: false }).limit(500),
    );
    return {
      alerts: all.map((a) => ({
        ...alertShape(a, uid),
        active: isAlertActive(a),
        denials: a.denials,
        validatedByAdmin: a.validated_by_admin,
      })),
    };
  }
  const adminMatch = p.match(/^\/api\/admin\/road-alerts\/([0-9a-f-]{36})(?:\/(validate))?$/);
  if (adminMatch) {
    if (!isAdmin) throw new Error("Accès administrateur requis");
    const [, id, action] = adminMatch;
    if (method === "DELETE") {
      required(await admin.from("road_alerts").delete().eq("id", id));
      return { ok: true };
    }
    if (action === "validate" && method === "POST") {
      required(
        await admin
          .from("road_alerts")
          .update({ is_permanent: true, validated_by_admin: true, last_confirmed_at: new Date().toISOString() })
          .eq("id", id),
      );
      return { ok: true };
    }
    throw new Error("Action inconnue");
  }

  if (p === "/api/drivers/me/road-alerts") {
    if (method === "GET") {
      const center = validPoint({ lat: q.get("lat"), lng: q.get("lng") });
      const alerts = await withVotes(await load(center));
      if (!center) return { alerts };
      const dLat = NEARBY_RADIUS_KM / 111;
      const dLng = Math.min(0.49, dLat / Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
      const osm = await speedCameras([
        Math.max(-180, center.lng - dLng),
        Math.max(-90, center.lat - dLat),
        Math.min(180, center.lng + dLng),
        Math.min(90, center.lat + dLat),
      ]);
      return { alerts: mergeCameraAlerts(alerts, osm.cameras), osmAvailable: osm.available };
    }
    if (method === "POST") {
      const point = validPoint(body);
      if (!point) throw new Error("Position GPS introuvable");
      if (!ALERT_KINDS.includes(body.kind)) throw new Error("Type de signalement invalide");
      await requireRadarReporter(admin, uid, body.kind);
      const near = await load(point);
      const target = findMergeTarget(near, body.kind, point);
      if (target) {
        const already = required(
          await admin
            .from("road_alert_votes")
            .select("alert_id")
            .eq("alert_id", target.id)
            .eq("driver_id", uid)
            .maybeSingle(),
        );
        if (!already && target.reported_by !== uid) {
          required(await admin.from("road_alert_votes").insert({ alert_id: target.id, driver_id: uid, present: true }));
          const next = applyVote(target, true);
          required(
            await admin
              .from("road_alerts")
              .update({
                confirmations: next.confirmations,
                last_confirmed_at: next.last_confirmed_at,
                is_permanent: next.is_permanent,
              })
              .eq("id", target.id),
          );
        }
        return { merged: true, id: target.id, alerts: await withVotes(await load(point)) };
      }
      const created = required(
        await admin
          .from("road_alerts")
          .insert({
            kind: body.kind,
            lat: point.lat,
            lng: point.lng,
            reported_by: uid,
            is_permanent: body.kind === "radar", // un radar reste jusqu'à sa suppression par l'admin
          })
          .select("id")
          .single(),
      );
      return { merged: false, id: created?.id, alerts: await withVotes(await load(point)) };
    }
  }

  const voteMatch = p.match(/^\/api\/drivers\/me\/road-alerts\/([0-9a-f-]{36})\/vote$/);
  if (voteMatch && method === "POST") {
    const id = voteMatch[1];
    const a = required(await admin.from("road_alerts").select("*").eq("id", id).maybeSingle());
    if (!a || !isAlertActive(a)) return { ok: true, gone: true };
    if (a.reported_by === uid) return { ok: true };
    const { error } = await admin
      .from("road_alert_votes")
      .insert({ alert_id: id, driver_id: uid, present: Boolean(body.present) });
    if (error) return { ok: true, already: true }; // un seul vote par chauffeur
    const next = applyVote(a, Boolean(body.present));
    required(
      await admin
        .from("road_alerts")
        .update({
          confirmations: next.confirmations,
          denials: next.denials,
          last_confirmed_at: next.last_confirmed_at,
          is_permanent: next.is_permanent,
        })
        .eq("id", id),
    );
    return { ok: true };
  }
  throw new Error("Route introuvable");
}
// Public landing card: one random real completed ride. Visitors are anonymous,
// so only non-identifying fields leave the server (first name, car make/model/color,
// duration, distance, fare) — never the plate, rider, addresses or route geometry.
export async function getRandomRealRide() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rides, error } = await supabaseAdmin
    .from("rides")
    .select("driver_id, distance:route->distanceMeters, duration:route->durationSeconds, total:fare->total")
    .eq("status", "completed")
    .eq("is_test", false)
    .not("driver_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error || !rides?.length) return null;
  const { data: drivers } = await supabaseAdmin.from("drivers").select("user_id,vehicle").in("user_id", [...new Set(rides.map((r) => r.driver_id))]);
  // Les véhicules des comptes d'essai (« Test Sandbox Stripe ») ne sont jamais montrés aux visiteurs.
  const real = new Map((drivers || []).filter((d) => !/\b(test|sandbox)\b/i.test(`${d.vehicle?.make} ${d.vehicle?.model}`)).map((d) => [d.user_id, d]));
  const shown = rides.filter((r) => real.has(r.driver_id));
  if (!shown.length) return null;
  const ride = shown[Math.floor(Math.random() * shown.length)];
  const driver = real.get(ride.driver_id);
  const [{ data: profile }] = await Promise.all([
    supabaseAdmin.from("profiles").select("name, avatar").eq("id", ride.driver_id).maybeSingle(),
  ]);
  const v = driver?.vehicle || {};
  const clean = (x) => (typeof x === "string" ? x.trim() : "");
  const vehicleText = [clean(v.make), clean(v.model), clean(v.color).toLowerCase()].filter(Boolean).join(" ");
  const firstName = clean(profile?.name).split(/\s+/)[0] || "Chauffeur";
  const avatar = typeof profile?.avatar === "string" && profile.avatar.trim().length > 0 ? profile.avatar.trim() : null;
  const distance = Number(ride.distance);
  const duration = Number(ride.duration);
  const total = Number(ride.total);
  return {
    driverName: firstName,
    driverAvatar: avatar,
    vehicleText: vehicleText || "Véhicule StrasDrive",
    approachMin: Math.floor(Math.random() * 3) + 2,
    durationMin: duration > 0 ? Math.max(1, Math.round(duration / 60)) : 12,
    distanceKm: distance > 0 ? (distance / 1000).toFixed(1).replace(".", ",") : "4,8",
    fareTotal: total > 0 ? total.toFixed(2).replace(".", ",") : "11,20",
  };
}

export async function retryCancellationWork(db) {
  const settings = await cancellationSettings(db);
  if (!settings.finance_enabled) return { processed: 0, notifications: 0 };
  const rows = required(
    await db.from("cancellation_operations").select("id").neq("status", "succeeded").order("created_at").limit(20),
  );
  let processed = 0;
  for (const row of rows) {
    const result = await processCancellationOperation(db, row.id);
    if (result?.status === "succeeded") processed++;
  }
  const result = await drainCancellationNotifications(db, pushUsers);
  return { processed, notifications: result.sent };
}
