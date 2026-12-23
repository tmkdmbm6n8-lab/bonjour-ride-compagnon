/** Nom et photo : modifiables jusqu’à la validation par l’administration, puis bloqués. Règles pures, sans base de données. */
export const IDENTITY_TOPIC = "identity";
export const PHOTO_REASONS = ["Barbe rasée ou poussée", "Cheveux très différents", "Changement de poids", "Lunettes ou signe visible", "Autre changement important"];
export const LOCKED_NAME = "Votre nom est validé et ne peut plus être changé. En cas d’erreur ou de changement officiel, écrivez à l’assistance.";
export const LOCKED_PHOTO = "Votre photo est validée. Mettez l’app à jour, puis demandez un changement si votre apparence a beaucoup changé.";

export function readIdentity(row) {
  try {
    const value = JSON.parse(row?.message || "");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
export const isLocked = (state) => Boolean(state?.approved);
export const sameName = (a, b) => String(a || "").trim() === String(b || "").trim();
/** Nom affiché : espaces en trop retirés, 2 à 100 caractères. */
export function cleanName(value) {
  const name = String(value || "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 100) throw new Error("Indiquez un nom et un prénom valides.");
  return name;
}
/** Ce que la personne voit de son propre dossier. */
export function identityShape(state) {
  const request = state?.request, refused = state?.refused;
  return {
    locked: isLocked(state),
    photoRequest: request ? { status: "pending", at: request.at } : null,
    refused: refused && !request ? { kind: refused.kind, note: refused.note, at: refused.at } : null,
    reasons: PHOTO_REASONS,
  };
}
