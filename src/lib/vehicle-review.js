/** Validation des véhicules de flotte, partagée par le site et le serveur. */
export const VEHICLE_PHOTOS_BUCKET = "vehicle-photos";
export const MAX_VEHICLE_PHOTOS = 8;
export const VEHICLE_STATUS = { pending: "En vérification", approved: "Validé", refused: "Refusé" };
/** Seul un véhicule validé peut être choisi par un chauffeur. Sans statut : base pas encore mise à jour. */
export const usable = (v) => !v.status || v.status === "approved";
