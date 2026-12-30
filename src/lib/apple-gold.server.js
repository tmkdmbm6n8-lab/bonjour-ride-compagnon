// StrasDrive Gold acheté dans l'app iPhone : Apple encaisse, l'app envoie le reçu signé par Apple, le serveur le vérifie.
import { X509Certificate } from "node:crypto";
import { stableId } from "./scheduled-rides.server";

export const APPLE_GOLD_TOPIC = "gold_apple";
export const APPLE_GOLD_PRODUCT = "fr.strasdrive.gold.monthly";
const BUNDLE = "fr.strasdrive.ios";
const EMAIL = "internal-gold@strasdrive.invalid";
/** Empreinte publique du certificat racine « Apple Root CA - G3 ». */
const APPLE_ROOT = "63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179";
// Marques d'Apple dans les certificats qui signent les reçus de l'App Store (1.2.840.113635.100.6.11.1 et .6.2.1).
const LEAF_MARK = Buffer.from("2a864886f7636406" + "0b01", "hex"), MIDDLE_MARK = Buffer.from("2a864886f7636406" + "0201", "hex");
const required = (result) => { if (result.error) throw new Error("Le suivi StrasDrive Gold est indisponible."); return result.data; };

/** Contenu d'un reçu signé par Apple ; refuse tout ce qui ne vient pas de l'App Store. */
export async function readAppleReceipt(jws, root = APPLE_ROOT) {
  const [head, body, signature] = String(jws || "").split(".");
  if (!head || !body || !signature) throw new Error("Achat non reconnu.");
  const header = JSON.parse(Buffer.from(head, "base64url").toString());
  if (header.alg !== "ES256" || !Array.isArray(header.x5c) || header.x5c.length !== 3) throw new Error("Achat non reconnu.");
  const [leaf, middle, top] = header.x5c.map((cert) => new X509Certificate(Buffer.from(cert, "base64")));
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  const signedAt = Number(payload.signedDate);
  const valid = (cert) => signedAt >= Date.parse(cert.validFrom) && signedAt <= Date.parse(cert.validTo);
  if (top.fingerprint256.replace(/:/g, "") !== root || !middle.verify(top.publicKey) || !leaf.verify(middle.publicKey)
    || ![leaf, middle, top].every(valid) || !Buffer.from(leaf.raw).includes(LEAF_MARK) || !Buffer.from(middle.raw).includes(MIDDLE_MARK)) throw new Error("Achat non reconnu.");
  const key = await crypto.subtle.importKey("spki", leaf.publicKey.export({ type: "spki", format: "der" }), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(signature, "base64url"), new TextEncoder().encode(`${head}.${body}`));
  if (!ok) throw new Error("Achat non reconnu.");
  return payload;
}

/** Ce que l'on garde d'un reçu, ou une erreur claire. Un achat n'ouvre Gold que sur le compte qui l'a payé. */
export function goldFromReceipt(payload, uid) {
  if (payload.bundleId !== BUNDLE || payload.productId !== APPLE_GOLD_PRODUCT) throw new Error("Achat non reconnu.");
  if (String(payload.appAccountToken || "").toLowerCase() !== uid.toLowerCase()) throw new Error("Cet abonnement appartient à un autre compte StrasDrive.");
  const free = payload.offerDiscountType === "FREE_TRIAL" || Number(payload.price) === 0;
  return {
    uid, transaction: String(payload.transactionId), environment: payload.environment,
    until: payload.revocationDate ? 0 : Number(payload.expiresDate) || 0, signedAt: Number(payload.signedDate) || 0,
    trial: free,
    // Commission réduite seulement après un vrai paiement : ni essai gratuit, ni achat de test d'Apple.
    paid: !free && payload.environment === "Production",
  };
}

let cache = null;
/** Abonnements Apple en cours, par chauffeur. Relus toutes les 30 secondes : le classement des chauffeurs s'en sert souvent. */
export async function appleGolds(admin, now = Date.now()) {
  if (!cache || now - cache.at > 30000) {
    const { data, error } = await admin.from("contact_messages").select("message").eq("topic", APPLE_GOLD_TOPIC).eq("email", EMAIL).limit(1000);
    if (error) return cache?.golds || new Map();
    const golds = new Map();
    for (const row of data || []) { try { const gold = JSON.parse(row.message); golds.set(gold.uid, gold); } catch { /* Ligne illisible : ignorée. */ } }
    cache = { at: now, golds };
  }
  return new Map([...cache.golds].filter(([, gold]) => gold.until > now));
}

export async function saveAppleGold(admin, uid, receipts) {
  const list = (Array.isArray(receipts) ? receipts : []).slice(0, 5);
  let best = null;
  for (const receipt of list) {
    const gold = goldFromReceipt(await readAppleReceipt(receipt), uid);
    if (!best || gold.signedAt > best.signedAt) best = gold;
  }
  if (!best) return;
  const id = stableId("gold", uid);
  const known = required(await admin.from("contact_messages").select("message").eq("id", id).maybeSingle());
  // Un vieux reçu renvoyé après un remboursement ne rouvre pas l'accès.
  if (known && Number(JSON.parse(known.message).signedAt) > best.signedAt) return;
  const at = new Date().toISOString();
  required(await admin.from("contact_messages").upsert({ id, name: "Gold Apple", email: EMAIL, topic: APPLE_GOLD_TOPIC, status: "resolved", resolved_at: at, created_at: at, message: JSON.stringify(best) }));
  cache = null;
}

export async function clearAppleGold(admin, uid) {
  required(await admin.from("contact_messages").delete().eq("id", stableId("gold", uid)));
  cache = null;
}
