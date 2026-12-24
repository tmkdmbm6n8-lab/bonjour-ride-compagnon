// Onglet Revenus : gains rangés par jour (heure de Paris), puis additionnés par semaine ou par mois sur l'appareil.
import { mondayOf, parisDay, shiftDay } from './vtc-dates';

export const DEFAULT_GOALS = { day: 100, week: 600, month: 2400 };
export function sanitizeGoals(raw) {
  const pick = (key, max) => {
    const value = Math.round(Number(raw?.[key]));
    return value >= 10 && value <= max ? value : DEFAULT_GOALS[key];
  };
  return { day: pick('day', 2000), week: pick('week', 10000), month: pick('month', 40000) };
}

/** Premier et dernier jour (exclu) de la période qui contient `day`. */
export function periodRange(period, day) {
  if (period === 'week') return [mondayOf(day), shiftDay(mondayOf(day), 7)];
  if (period === 'month') {
    const [year, month] = day.split('-').map(Number);
    return [`${day.slice(0, 7)}-01`, month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`];
  }
  return [day, shiftDay(day, 1)];
}

/** `days` : { "2026-12-20": [gain, courses, secondes en ligne] } */
export function sumDays(days, from, to) {
  let total = 0, trips = 0, seconds = 0;
  for (const [day, row] of Object.entries(days || {})) if (day >= from && day < to) { total += row[0]; trips += row[1]; seconds += row[2]; }
  return { total: Math.round(total * 100) / 100, trips, seconds, perHour: seconds >= 600 ? Math.round((total / seconds) * 360000) / 100 : null };
}

/** Une ligne par jour travaillé ou connecté. */
export function revenueDays(rides, online = {}) {
  const days = {};
  const row = (day) => (days[day] ||= [0, 0, 0]);
  for (const ride of rides) {
    if (!ride.completed_at) continue;
    const entry = row(parisDay(ride.completed_at));
    entry[0] = Math.round((entry[0] + (Number(ride.earn) || 0) + (Number(ride.tip) || 0)) * 100) / 100;
    entry[1] += 1;
  }
  for (const [day, seconds] of Object.entries(online)) if (seconds > 0) row(day)[2] = Math.round(seconds);
  return days;
}
