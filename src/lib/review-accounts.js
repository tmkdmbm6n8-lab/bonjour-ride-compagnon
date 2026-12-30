// Les deux comptes de démonstration donnés à Apple pour vérifier l'app. Le testeur n'est pas à Strasbourg :
// tout doit marcher de n'importe où, sans vrai chauffeur, sans vrai client et sans argent.
export const REVIEW_RIDER = "0f83a48a-b19c-4608-80ba-58125f646820";
export const REVIEW_DRIVER = "f5e52f03-03df-4bf2-abf2-0a221ce891a7";
export const isReviewAccount = (uid) => uid === REVIEW_RIDER || uid === REVIEW_DRIVER;

/** Déroulé de la course du client de démonstration, en secondes depuis la commande. */
const STEPS = [[6, "accepted"], [45, "arrived"], [75, "in_progress"], [150, "completed"]];
export function reviewStep(createdAt, now = Date.now()) {
  const seconds = (now - Date.parse(createdAt)) / 1000;
  return STEPS.filter(([at]) => seconds >= at).at(-1)?.[1] || "searching";
}
export const REVIEW_ORDER = ["searching", ...STEPS.map(([, status]) => status)];
