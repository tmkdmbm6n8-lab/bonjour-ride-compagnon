// Roue de la chance : tirage, éligibilité et administration, uniquement côté serveur (service role).
import {
  settingsFromRow, settingsPatch, wheelSegments, uniformIndex, secureUint32,
  spinAvailability, matchesSpin, fareWithinSpin, spinEligibility,
} from "./lucky-wheel";
import { parisDay, parisInstant } from "./vtc-dates";

function required(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function luckySettings(admin) {
  const row = required(await admin.from("lucky_wheel_settings").select("*").eq("id", 1).maybeSingle());
  return { ...settingsFromRow(row), controlledOfferEnabled: row?.controlled_offer_enabled === true, controlledDriverEmails: row?.controlled_driver_emails || ["world.poker74@gmail.com"] };
}

async function lastSpin(admin, uid, settings) {
  settings ||= await luckySettings(admin);
  let query = admin.from("lucky_wheel_spins").select("*").eq("user_id", uid);
  if (settings.testResetAt) query = query.gt("created_at", settings.testResetAt);
  const rows = required(await query.order("created_at", { ascending: false }).limit(1));
  const last = rows[0] || null;
  const ride = last?.ride_id
    ? required(await admin.from("rides").select("status,completed_at").eq("id", last.ride_id).maybeSingle())
    : null;
  return { last, ride };
}

async function completedPaidRides(admin, uid, needed) {
  if (needed <= 0) return 0;
  const rows = required(await admin.from("rides").select("id,payment").eq("rider_id", uid)
    .eq("status", "completed").eq("is_test", false).limit(needed + 20));
  return rows.filter((r) => r.payment?.free !== "lucky_wheel").length;
}

const publicSpin = (s) => s && ({
  id: s.id, segments: s.segments, winningIndex: s.winning_index, landedIndex: s.landed_index,
  won: s.won, fareTotal: Number(s.fare_total), vehicleType: s.vehicle_type, createdAt: s.created_at,
  nextAvailableAt: s.next_available_at,
});

export async function handleLuckyWheel({ admin, uid, p, method, body, quoteRide }) {
  if (p === "/api/lucky-wheel/status") {
    const settings = await luckySettings(admin);
    if (!settings.enabled) return { enabled: false };
    const { last, ride } = await lastSpin(admin, uid);
    const availability = spinAvailability(last, ride, settings);
    const trip = { vehicleType: body.vehicleType, pickup: body.pickup, dropoff: body.dropoff };
    const pendingHere = last && !last.ride_id && ["won_pending", "lost_pending"].includes(availability.state) && matchesSpin(last, trip);
    const fareTotal = Number(body.fareTotal);
    let reason = null;
    if (availability.state === "available") {
      const completed = await completedPaidRides(admin, uid, settings.minCompletedRides);
      reason = spinEligibility({ settings, fareTotal, completedRides: completed, availability });
    }
    return {
      enabled: true, testForceWin: settings.testForceWin, state: availability.state, nextAvailableAt: availability.nextAt, reason,
      segments: wheelSegments(fareTotal), spin: pendingHere ? publicSpin(last) : null,
    };
  }
  if (p === "/api/lucky-wheel/spin" && method === "POST") {
    const settings = await luckySettings(admin);
    const { fare } = await quoteRide(body);
    const { last, ride } = await lastSpin(admin, uid);
    const availability = spinAvailability(last, ride, settings);
    const completed = await completedPaidRides(admin, uid, settings.minCompletedRides);
    const problem = spinEligibility({ settings, fareTotal: fare.total, completedRides: completed, availability });
    if (problem) throw new Error(problem);
    const active = required(await admin.from("rides").select("id").eq("rider_id", uid)
      .in("status", ["searching", "accepted", "arrived", "in_progress"]).limit(1));
    if (active.length) throw new Error("Vous avez déjà une course en cours.");
    const segments = wheelSegments(fare.total);
    const chosen = body.selectedIndex;
    if (chosen !== undefined && (!Number.isInteger(chosen) || chosen < 0 || chosen >= segments || body.expectedSegments !== segments)) {
      throw new Error("Le tarif a changé. Actualisez votre trajet avant de participer.");
    }
    const winning = settings.testForceWin && chosen !== undefined ? chosen : uniformIndex(segments, secureUint32);
    const landed = chosen !== undefined ? chosen : settings.testForceWin ? winning : uniformIndex(segments, secureUint32);
    const now = Date.now();
    const today = parisDay(new Date(now));
    const result = await admin.rpc("lucky_wheel_insert", {
      _user: uid, _expected_last: last?.id ?? null, _device: null, _vehicle: body.vehicleType,
      _pickup: { lat: Number(body.pickup.lat), lng: Number(body.pickup.lng) },
      _dropoff: { lat: Number(body.dropoff.lat), lng: Number(body.dropoff.lng) },
      _fare: fare.total, _driver_cost: landed === winning ? Number(fare.driverEarnings) || fare.total : 0,
      _segments: segments, _winning: winning, _landed: landed,
      _next: new Date(now + settings.blockHours * 3600000).toISOString(),
      _day_start: parisInstant(today), _month_start: parisInstant(`${today.slice(0, 7)}-01`),
    });
    if (result.error) {
      if (/Budget/.test(result.error.message)) throw new Error("La roue est momentanément indisponible. Retentez plus tard.");
      if (/déjà/.test(result.error.message)) throw new Error("Vous avez déjà participé.");
      throw new Error("La roue de la chance est indisponible.");
    }
    return { spin: publicSpin(result.data) };
  }
  return undefined;
}

/**
 * Avant création d'une course : réserve atomiquement un gain correspondant au trajet (statut pending → booked).
 * Returns { spinId, free } ; free n'est vrai que pour un gain non expiré, même gamme, mêmes adresses, prix non supérieur.
 */
export async function claimSpinForBooking(admin, uid, trip, fare, requestedSpinId) {
  const { last } = await lastSpin(admin, uid);
  if (!last || last.ride_id || last.status !== "pending" || Date.parse(last.next_available_at) <= Date.now()) {
    if (requestedSpinId) throw new Error("Ce gain n’est plus valable.");
    return null;
  }
  const free = last.won && matchesSpin(last, trip) && fareWithinSpin(last, fare.total);
  if (last.won && !free) {
    if (requestedSpinId) throw new Error("Le gain est valable uniquement pour le trajet et la gamme tirés.");
    return null; // gain non transférable : il reste attaché au trajet tiré.
  }
  const claimed = required(await admin.from("lucky_wheel_spins").update({ status: "booked" })
    .eq("id", last.id).eq("status", "pending").is("ride_id", null).select("id").maybeSingle());
  if (!claimed) throw new Error("Le tirage est déjà utilisé.");
  return { spinId: last.id, free };
}

export async function linkSpinRide(admin, spinId, rideId) {
  required(await admin.from("lucky_wheel_spins").update({ ride_id: rideId }).eq("id", spinId));
}

export async function releaseSpin(admin, spinId) {
  await admin.from("lucky_wheel_spins").update({ status: "pending" }).eq("id", spinId).is("ride_id", null);
}

export async function handleLuckyWheelAdmin({ admin, method, body, q }) {
  if (method === "PUT") {
    if (body.action === "controlled_config") {
      const emails = body.emails;
      if (!Array.isArray(emails) || emails.length > 100 || emails.some(e => typeof e !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()))) throw new Error("Adresses e-mail invalides.");
      required(await admin.from("lucky_wheel_settings").update({
        controlled_offer_enabled: false,
        controlled_driver_emails: [...new Set(emails.map(e => e.trim().toLowerCase()))],
        updated_at: new Date().toISOString(),
      }).eq("id", 1));
    } else {
    const patch = body.action === "reset_participations"
      ? { test_reset_at: new Date().toISOString() }
      : body.action === "force_win"
        ? { test_force_win: body.value === true }
        : { ...settingsPatch(body), ...(body.enabled === false ? { test_force_win: false } : {}) };
    patch.updated_at = new Date().toISOString();
    required(await admin.from("lucky_wheel_settings").update(patch).eq("id", 1));
    }
  }
  const settings = await luckySettings(admin);
  const all = required(await admin.from("lucky_wheel_spins")
    .select("id,user_id,fare_total,driver_cost,segments,winning_index,landed_index,won,status,ride_id,created_at,next_available_at,vehicle_type")
    .order("created_at", { ascending: false }).limit(5000));
  const rideIds = all.filter((s) => s.ride_id).map((s) => s.ride_id);
  const rides = rideIds.length
    ? required(await admin.from("rides").select("id,status").in("id", rideIds.slice(0, 1000)))
    : [];
  const rideStatus = new Map(rides.map((r) => [r.id, r.status]));
  const wins = all.filter((s) => s.won);
  const honoured = wins.filter((s) => rideStatus.get(s.ride_id) === "completed");
  const sum = (list, key) => Math.round(list.reduce((t, s) => t + Number(s[key] || 0), 0) * 100) / 100;
  const page = Math.max(0, Number(q?.get?.("page")) || 0);
  return {
    settings,
    stats: {
      total: all.length, winners: wins.length, losers: all.length - wins.length,
      winRate: all.length ? wins.length / all.length : 0,
      offeredTotal: sum(honoured, "fare_total"), realCost: sum(honoured, "driver_cost"),
      pendingWins: wins.filter((s) => !rideStatus.has(s.ride_id) || ["searching", "accepted", "arrived", "in_progress"].includes(rideStatus.get(s.ride_id))).length,
    },
    history: all.slice(page * 50, page * 50 + 50).map((s) => ({
      ...s, fare_total: Number(s.fare_total), driver_cost: Number(s.driver_cost),
      rideStatus: s.ride_id ? rideStatus.get(s.ride_id) || null : null,
    })),
  };
}
