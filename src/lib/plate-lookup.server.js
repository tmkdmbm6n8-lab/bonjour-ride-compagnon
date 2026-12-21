/** Fiche véhicule à partir de la plaque (apiplaqueimmatriculation.com, données SIV). Secret PLATE_API_TOKEN, réglé dans Lovable. */
const fold = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function energyOf(label) {
  const e = fold(label);
  if (/recharg/.test(e)) return "Hybride rechargeable";
  if (/hybr|(ess|gaz|diesel).*elec|elec.*(ess|gaz|diesel)/.test(e)) return "Hybride";
  if (/elec/.test(e)) return "Électrique";
  if (/diesel|gazole|gasoil/.test(e)) return "Diesel";
  if (/essence/.test(e)) return "Essence";
  return "";
}

function colorOf(label) {
  const c = fold(label);
  return /noir/.test(c) ? "Noir" : /argent/.test(c) ? "Argent" : /gris/.test(c) ? "Gris" : /blanc/.test(c) ? "Blanc" : /bleu/.test(c) ? "Bleu" : /rouge|bordeaux/.test(c) ? "Rouge" : "";
}

const title = (v) => String(v || "").toLowerCase().replace(/(^|[\s-])\p{L}/gu, (x) => x.toUpperCase()).replace(/\bBmw\b/, "BMW").replace(/\bDs\b/, "DS").replace(/\bMg\b/, "MG");

/** Champs du formulaire. Longueur et largeur ne sont pas fournies : elles restent à saisir pour un véhicule thermique. */
export function vehicleFromPlate(d) {
  const horsepower = Number(d.puisFiscReel);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d.date1erCir_us || "") && d.date1erCir_us > "1970-01-01" ? d.date1erCir_us : "";
  const count = (v) => (Number(v) > 0 ? String(Number(v)) : "");
  return {
    model: `${title(d.marque)} ${String(d.modele || "").trim()}`.trim().slice(0, 100),
    energy: energyOf(d.energieNGC), firstRegistration: date, color: colorOf(d.couleur),
    seats: count(d.nr_passagers), doors: count(d.nb_portes),
    // La source donne des chevaux ; la norme VTC est en kilowatts.
    power: horsepower > 0 ? String(Math.round(horsepower * 0.7355)) : "",
  };
}

export async function lookupPlate(plate) {
  const token = process.env.PLATE_API_TOKEN;
  if (!token) throw new Error("La recherche par plaque n’est pas encore activée : remplissez la fiche à la main.");
  let data;
  try {
    const query = new URLSearchParams({ immatriculation: plate, token, pays: "FR" });
    const response = await fetch(`https://api.apiplaqueimmatriculation.com/plaque?${query}`, { method: "POST", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(String(response.status));
    data = (await response.json())?.data;
  } catch (error) {
    console.error("Recherche par plaque indisponible :", error?.name === "TimeoutError" ? "délai dépassé" : /^\d+$/.test(error?.message) ? error.message : "réponse illisible");
    throw new Error("Recherche par plaque indisponible : remplissez la fiche à la main.");
  }
  if (!data || data.erreur || !data.marque) throw new Error("Plaque introuvable : vérifiez-la ou remplissez la fiche à la main.");
  return vehicleFromPlate(data);
}
