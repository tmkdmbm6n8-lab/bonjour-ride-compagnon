/**
 * Règles françaises des véhicules VTC (partagées par le site et le serveur).
 * - Code des transports, art. R. 3122-6 : 4 à 9 places, conducteur compris.
 * - Arrêté du 26 mars 2015 modifié par l’arrêté du 16 novembre 2023 : moins de 7 ans, 4 portes au moins,
 *   4,50 m × 1,70 m au moins, 84 kW au moins.
 * - Art. L. 3120-5 : hybrides et électriques dispensés de l’âge, des dimensions et de la puissance.
 * À mettre à jour quand l’onglet admin « Réglementation VTC » signale un changement.
 */
export const VTC_RULES = { minSeats: 4, maxSeats: 9, maxAgeYears: 7, minDoors: 4, minLength: 4.5, minWidth: 1.7, minPowerKw: 84 };
export const ENERGIES = ["Essence", "Diesel", "Hybride", "Hybride rechargeable", "Électrique"];
export const VEHICLE_COLORS = ["Noir", "Gris", "Argent", "Blanc", "Bleu", "Rouge"];
const EXEMPT = new Set(["Hybride", "Hybride rechargeable", "Électrique"]);

const number = (value) => {
  const n = Number(String(value ?? "").trim().replace(",", "."));
  return String(value ?? "").trim() && Number.isFinite(n) ? n : null;
};

/** Caractéristiques nettoyées, telles qu’elles sont enregistrées. */
export function vehicleSpecs(input = {}) {
  const energy = ENERGIES.includes(input.energy) ? input.energy : "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(input.firstRegistration || "") && !Number.isNaN(Date.parse(input.firstRegistration)) ? input.firstRegistration : "";
  return {
    firstRegistration: date, energy, seats: number(input.seats), doors: number(input.doors),
    length: number(input.length), width: number(input.width), power: number(input.power),
    color: VEHICLE_COLORS.includes(input.color) ? input.color : "Noir",
  };
}

/** Liste des motifs de refus ; vide si le véhicule est conforme. */
export function vtcRefusals(input, now = new Date()) {
  const s = vehicleSpecs(input), r = VTC_RULES, out = [];
  if (!s.energy) out.push("indiquez l’énergie du véhicule");
  if (!s.firstRegistration) out.push("indiquez la date de première immatriculation");
  else if (Date.parse(s.firstRegistration) > now.getTime()) out.push("la date de première immatriculation est dans le futur");
  if (s.seats === null) out.push("indiquez le nombre de places");
  else if (!Number.isInteger(s.seats) || s.seats < r.minSeats || s.seats > r.maxSeats) out.push(`${r.minSeats} à ${r.maxSeats} places, conducteur compris`);
  if (EXEMPT.has(s.energy)) return out;
  if (s.firstRegistration) {
    const limit = new Date(`${s.firstRegistration}T00:00:00Z`);
    limit.setUTCFullYear(limit.getUTCFullYear() + r.maxAgeYears);
    if (now >= limit) out.push(`le véhicule doit avoir moins de ${r.maxAgeYears} ans`);
  }
  if (s.doors === null || s.doors < r.minDoors) out.push(`${r.minDoors} portes au minimum`);
  if (s.length === null || s.length < r.minLength) out.push("longueur minimale de 4,50 m");
  if (s.width === null || s.width < r.minWidth) out.push("largeur minimale de 1,70 m");
  if (s.power === null || s.power < r.minPowerKw) out.push(`puissance minimale de ${r.minPowerKw} kW`);
  return out;
}

export function assertVtcVehicle(input) {
  const refusals = vtcRefusals(input);
  if (refusals.length) throw new Error(`Véhicule refusé (normes VTC) : ${refusals.join(" ; ")}.`);
  return vehicleSpecs(input);
}
