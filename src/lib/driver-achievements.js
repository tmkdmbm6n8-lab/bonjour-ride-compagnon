export const DRIVER_BADGE_TIERS = [
  { threshold:50, name:'Première distinction', motif:'star', accent:'#e3b864', shape:'round' },
  { threshold:100, name:'Étoile confirmée', motif:'double', accent:'#f3d18a', shape:'shield' },
  { threshold:500, name:'Excellence', motif:'laurel', accent:'#ded9ca', shape:'hexagon' },
  { threshold:1000, name:'Prestige', motif:'diamond', accent:'#e8bb3c', shape:'shield' },
  { threshold:5000, name:'Élite', motif:'crown', accent:'#c2d5e5', shape:'round' },
  { threshold:10000, name:'Signature', motif:'wings', accent:'#dfb56e', shape:'hexagon' },
  { threshold:50000, name:'Légende', motif:'legend', accent:'#f8df9c', shape:'royal' },
];
/** Total des étoiles reçues : une note de 5 et une note de 4 font 9. Comme les notes, elles comptent 12 h après la course. */
export async function earnedStars(admin, driverId, now = Date.now()) {
  const before = new Date(now - 12 * 3600000).toISOString();
  const results = await Promise.all([1, 2, 3, 4, 5].map((stars) => admin.from("rides").select("id", { count: "exact", head: true })
    .eq("driver_id", driverId).eq("status", "completed").eq("is_test", false).eq("rating->>byRider", String(stars)).lte("completed_at", before)));
  const failed = results.find((result) => result.error);
  if (failed) throw new Error(failed.error.message);
  return results.reduce((total, result, index) => total + (result.count || 0) * (index + 1), 0);
}

export function driverAchievements(totalStars) {
  const count = Math.max(0, Math.floor(Number(totalStars) || 0));
  const badges = DRIVER_BADGE_TIERS.map((tier) => ({...tier, earned: count >= tier.threshold}));
  const next = badges.find((tier) => !tier.earned);
  return { count, badges, next: next ? {threshold:next.threshold,remaining:next.threshold-count,progress:Math.min(1,count/next.threshold)} : null };
}

export function currentAndNextBadge(badges) {
  const current = [...badges].reverse().find(badge => badge.earned) || null;
  const next = badges.find(badge => !badge.earned) || null;
  return { current, next };
}
