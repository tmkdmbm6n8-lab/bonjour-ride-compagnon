import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Retour de Google ou Apple vers l'app : le site remet un code signé, valable 2 minutes. Seule l'app qui a lancé la
// connexion connaît le secret (« verifier ») qui permet de l'échanger contre une session.
const LIFETIME_MS = 120_000;
const base64 = (value: string | Buffer) => Buffer.from(value).toString("base64url");

function sign(payload: string): string {
  const secret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!secret) throw new Error("Connexion indisponible");
  return createHmac("sha256", secret).update(`strasdrive-app-login:${payload}`).digest("base64url");
}

export function createAppCode(userId: string, challenge: string, now = Date.now()): string {
  const payload = base64(JSON.stringify({ u: userId, c: challenge, e: now + LIFETIME_MS }));
  return `${payload}.${sign(payload)}`;
}

/** Identifiant du compte si le code est valide, sinon null. */
export function readAppCode(code: string, verifier: string, now = Date.now()): string | null {
  const [payload, signature] = code.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload)), given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const { u, c, e } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u: string; c: string; e: number };
  if (e < now || createHash("sha256").update(verifier).digest("base64url") !== c) return null;
  return u;
}
