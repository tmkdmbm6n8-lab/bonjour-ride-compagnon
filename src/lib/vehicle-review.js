/** Validation des véhicules de flotte, partagée par le site et le serveur. */
export const VEHICLE_PHOTOS_BUCKET = "vehicle-photos";
export const MAX_VEHICLE_PHOTOS = 8;
export const VEHICLE_STATUS = { pending: "En vérification", approved: "Validé", refused: "Refusé" };
/** Seul un véhicule validé peut être choisi par un chauffeur. Sans statut : base pas encore mise à jour. */
export const usable = (v) => !v.status || v.status === "approved";
/** Caractéristiques lisibles, dans l’ordre d’affichage. */
export function vehicleFacts(specs) {
  const s = specs || {};
  return [s.energy, s.color, s.seats && `${s.seats} places`, s.firstRegistration && `1re immatriculation ${s.firstRegistration.split("-").reverse().join("/")}`,
    s.doors && `${s.doors} portes`, s.length && s.width && `${String(s.length).replace(".", ",")} × ${String(s.width).replace(".", ",")} m`, s.power && `${s.power} kW`].filter(Boolean).join(" · ");
}
/** Plaque sans séparateur, quel que soit le tiret ou l’espace tapé (les téléphones en insèrent plusieurs sortes). */
export const plateOf = (value) => String(value || "").normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
