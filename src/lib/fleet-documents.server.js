// Documents remis par un chauffeur au gérant de sa flotte. Fichiers privés, un par type, rangés dans
// flotte/<flotte>/<chauffeur>/<type>.<état>.<date>.<extension> : le nom du fichier porte l'état, et ce dossier
// n'est accessible qu'au serveur (un chauffeur ne peut pas valider lui-même son document).
import { DOCUMENTS_BUCKET, MAX_DOCUMENT_BYTES } from "./vtc-documents";

export const FLEET_DOCUMENTS = [
  { type: "identity", label: "Pièce d’identité" },
  { type: "driving_license", label: "Permis de conduire" },
  { type: "vtc_card", label: "Carte professionnelle VTC" },
  { type: "contract", label: "Contrat signé" },
  { type: "other", label: "Autre document" },
];
const KINDS = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic" };
const STATES = { attente: "pending", valide: "approved", refuse: "refused" };
const store = (admin) => admin.storage.from(DOCUMENTS_BUCKET);
const folder = (fleet, driver) => `flotte/${fleet}/${driver}`;
const encode = (text) => Buffer.from(text, "utf8").toString("base64url");
const decode = (text) => Buffer.from(text, "base64url").toString("utf8");

function parse(name) {
  const [type, state, stamp, extension] = name.split(".");
  const [word, note] = String(state || "").split("+");
  if (!FLEET_DOCUMENTS.some((d) => d.type === type) || !STATES[word] || !extension) return null;
  return { type, status: STATES[word], reason: note ? decode(note) : "", sentAt: new Date(Number(stamp)).toISOString(), name };
}

async function files(admin, fleet, driver) {
  const { data, error } = await store(admin).list(folder(fleet, driver), { limit: 100 });
  if (error) throw new Error("Documents indisponibles, réessayez");
  return (data || []).map((f) => parse(f.name)).filter(Boolean).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

/** Un document par type, avec un lien d'ouverture valable 10 minutes. */
export async function fleetDocuments(admin, fleet, driver) {
  const found = await files(admin, fleet, driver);
  return Promise.all(FLEET_DOCUMENTS.map(async ({ type, label }) => {
    const file = found.find((f) => f.type === type);
    if (!file) return { type, label, status: "missing", reason: "", sentAt: null, url: null };
    const { data } = await store(admin).createSignedUrl(`${folder(fleet, driver)}/${file.name}`, 600);
    return { type, label, status: file.status, reason: file.reason, sentAt: file.sentAt, url: data?.signedUrl || null };
  }));
}

export async function sendFleetDocument(admin, fleet, driver, payload) {
  const spec = FLEET_DOCUMENTS.find((d) => d.type === payload.type);
  if (!spec) throw new Error("Type de document inconnu");
  const path = String(payload.path || "");
  const [owner, file, ...rest] = path.split("/");
  const extension = file?.split(".").pop()?.toLowerCase();
  if (owner !== driver || rest.length || !/^[A-Za-z0-9._-]{5,200}$/.test(file || "") || !KINDS[extension]) throw new Error("Fichier invalide");
  const uploaded = (await store(admin).list(driver, { limit: 100, search: file })).data?.find((f) => f.name === file);
  if (!uploaded) throw new Error("Fichier introuvable, renvoyez-le");
  if ((uploaded.metadata?.size || 0) > MAX_DOCUMENT_BYTES) throw new Error("Fichier trop lourd (10 Mo maximum)");
  const previous = (await files(admin, fleet, driver)).filter((f) => f.type === spec.type);
  const moved = await store(admin).move(path, `${folder(fleet, driver)}/${spec.type}.attente.${Date.now()}.${extension}`);
  if (moved.error) throw new Error("Envoi impossible, réessayez");
  // Le document remplacé est supprimé tout de suite (minimisation RGPD).
  if (previous.length) await store(admin).remove(previous.map((f) => `${folder(fleet, driver)}/${f.name}`));
  return spec.label;
}

export async function reviewFleetDocument(admin, fleet, driver, payload) {
  const approve = payload.approve === true;
  const reason = String(payload.reason || "").trim().slice(0, 150);
  if (!approve && reason.length < 3) throw new Error("Indiquez le motif du refus");
  const file = (await files(admin, fleet, driver)).find((f) => f.type === payload.type);
  if (!file) throw new Error("Document introuvable");
  const [type, , stamp, extension] = file.name.split(".");
  const next = `${type}.${approve ? "valide" : `refuse+${encode(reason)}`}.${stamp}.${extension}`;
  if (next !== file.name) {
    const moved = await store(admin).move(`${folder(fleet, driver)}/${file.name}`, `${folder(fleet, driver)}/${next}`);
    if (moved.error) throw new Error("Enregistrement impossible, réessayez");
  }
  return FLEET_DOCUMENTS.find((d) => d.type === type).label;
}

/** Départ de la flotte ou suppression du compte : plus rien n'est gardé. */
export async function clearFleetDocuments(admin, fleet, driver) {
  const { data } = await store(admin).list(folder(fleet, driver), { limit: 100 });
  if (data?.length) await store(admin).remove(data.map((f) => `${folder(fleet, driver)}/${f.name}`));
}
export async function clearDriverFleetDocuments(admin, driver) {
  const { data } = await admin.from("sd_fleet_drivers").select("fleet_id").eq("driver_id", driver).maybeSingle();
  if (data) await clearFleetDocuments(admin, data.fleet_id, driver);
}

/** Pastille du Menu : une invitation à lire, ou des documents refusés par le gérant. */
export async function fleetBadge(admin, driver) {
  const { data: member, error } = await admin.from("sd_fleet_drivers").select("fleet_id,accepted").eq("driver_id", driver).maybeSingle();
  if (error || !member) return { role: "none", count: 0, name: "" };
  const { data: fleet } = await admin.from("sd_fleets").select("name").eq("id", member.fleet_id).maybeSingle();
  const name = fleet?.name || "";
  if (!member.accepted) return { role: "invited", count: 1, name };
  const seen = new Set(), latest = (await files(admin, member.fleet_id, driver).catch(() => [])).filter((f) => !seen.has(f.type) && seen.add(f.type));
  return { role: "driver", count: latest.filter((f) => f.status === "refused").length, name };
}
