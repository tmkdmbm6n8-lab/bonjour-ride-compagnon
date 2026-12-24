// Pourboire de fin de course : règles pures, partagées par le serveur et le site.

export const MAX_TIP = 10;
/** Sans aucun geste du client, la page de note se ferme et la course est débitée. */
export const RATE_IDLE_MS = 2 * 60 * 1000;
/** S'il touche la page, elle peut rester ouverte jusqu'à cette limite, jamais plus. */
export const RATE_LIMIT_MS = 10 * 60 * 1000;
/** Marge laissée au réseau : un « Valider » touché à la dernière seconde compte encore. */
export const RATE_GRACE_MS = 20 * 1000;
/** Une course oubliée n'est rappelée qu'une fois, et pas plus tard que ça. */
export const REMIND_WITHIN_MS = 3 * 86400000;

/** Pourboire en euros entiers, de 0 à 10. */
export function cleanTip(value) {
  const tip = Number(value ?? 0);
  if (!Number.isInteger(tip) || tip < 0 || tip > MAX_TIP) throw new Error(`Le pourboire va de 0 à ${MAX_TIP} €`);
  return tip;
}

export const tipOf = (ride) => (ride?.payment?.charge === "done" ? Math.max(0, Number(ride.payment.tip) || 0) : 0);

/** Le client peut encore laisser un pourboire : la carte n'est pas débitée et la page est encore ouverte. */
export const tipOpen = (ride, now = Date.now()) =>
  ride?.status === "completed" && ride.payment?.charge === "pending" && now < (Date.parse(ride.payment.tip_until || "") || 0);

/** Ce que le téléphone du client sait du pourboire. */
export const riderTip = (ride, now = Date.now()) => ({
  open: tipOpen(ride, now), max: MAX_TIP, amount: tipOf(ride), thanked: Boolean(ride?.payment?.tip_thanked_at),
});

/** À rappeler à la prochaine ouverture : jamais notée, pas refermée par le client, et jamais encore rappelée. */
export function shouldRemindRating(ride, now = Date.now()) {
  const at = Date.parse(ride?.completed_at || "");
  const rating = ride?.rating || {};
  return ride?.status === "completed" && !ride.is_test && Boolean(ride.driver_id) && Number.isFinite(at) && now - at < REMIND_WITHIN_MS
    && !rating.byRider && !rating.riderClosed && !rating.riderReminded;
}
