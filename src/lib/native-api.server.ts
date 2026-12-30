import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

const NATIVE_API_PREFIX = "/api/public/native";
const MAX_BODY_LENGTH = 100_000;
// Un PDF de flotte de 2 Mo, encodé en base64.
const MAX_FLEET_BODY_LENGTH = 2_900_000;
// Les premières versions des apps envoient jusqu’à 200 lignes à la fois.
const MAX_LOGS_BODY_LENGTH = 1_000_000;
const tokenSchema = z
  .string()
  .min(3)
  .max(8192)
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
const bodySchema = z.record(z.string(), z.unknown());
const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(1024),
}).strict();
const refreshSchema = z.object({ refreshToken: z.string().min(1).max(8192) }).strict();

export class NativeApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "NativeApiError";
  }
}

/** Change à chaque ajout côté serveur : permet de savoir quelle version répond vraiment en ligne. */
const API_VERSION = "2026-12-30.1";

function nativeHeaders(): Headers {
  return new Headers({
    "X-StrasDrive-Api": API_VERSION,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "private, no-store",
    Vary: "Authorization",
  });
}

function jsonResponse(value: unknown, status = 200, code?: string): Response {
  const headers = nativeHeaders();
  headers.set("Content-Type", "application/json; charset=utf-8");
  if (status === 405) headers.set("Allow", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  const payload = typeof value === "object" && value !== null && code
    ? { ...(value as Record<string, unknown>), code }
    : value;
  return new Response(JSON.stringify(payload), { status, headers });
}

export function nativeBusinessPath(rawUrl: string): string {
  const rawPath = rawUrl.split(/[?#]/, 1)[0] || "";
  if (/(?:^|\/)\.{1,2}(?:\/|$)/.test(rawPath) || /%(?:2e|2f|5c)/i.test(rawPath)) {
    throw new NativeApiError(400, "Adresse API invalide", "INVALID_PATH");
  }
  const url = new URL(rawUrl);
  if (!url.pathname.startsWith(`${NATIVE_API_PREFIX}/`)) {
    throw new NativeApiError(404, "Service natif introuvable", "NOT_FOUND");
  }
  const suffix = url.pathname.slice(NATIVE_API_PREFIX.length);
  if (suffix.length > 1800 || url.search.length > 2048 || suffix.includes("\\") || suffix.includes("//")) {
    throw new NativeApiError(400, "Adresse API invalide", "INVALID_PATH");
  }
  for (const segment of suffix.split("/")) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw new NativeApiError(400, "Adresse API invalide", "INVALID_PATH");
    }
    if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\") || decoded.includes("\0")) {
      throw new NativeApiError(400, "Adresse API invalide", "INVALID_PATH");
    }
  }
  return `/api${suffix}${url.search}`;
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    if (isNewSupabaseApiKey(supabaseKey) && headers.get("Authorization") === `Bearer ${supabaseKey}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

async function authenticate(request: Request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "");
  const parsedToken = tokenSchema.safeParse(match?.[1] || "");
  if (!parsedToken.success) {
    throw new NativeApiError(401, "Votre session a expiré : reconnectez-vous", "SESSION_EXPIRED");
  }
  const token = parsedToken.data;
  const supabaseUrl = process.env["SUPABASE_URL"];
  const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!supabaseUrl || !publishableKey) {
    throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  }
  const supabase = createClient<Database>(supabaseUrl, publishableKey, {
    global: {
      fetch: createSupabaseFetch(publishableKey),
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  // Un jeton refusé ferme la session ; une panne passagère du service de connexion ne déconnecte personne.
  const { data, error } = await supabase.auth.getClaims(token).catch((reason: unknown) => {
    if (reason instanceof Error && /jwt|expired/i.test(reason.message)) {
      throw new NativeApiError(401, "Votre session a expiré : reconnectez-vous", "SESSION_EXPIRED");
    }
    throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  });
  if (error && (!error.status || error.status === 429 || error.status >= 500)) {
    throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  }
  if (error || !data?.claims || typeof data.claims.sub !== "string" || !data.claims.sub) {
    throw new NativeApiError(401, "Votre session a expiré : reconnectez-vous", "SESSION_EXPIRED");
  }
  return { supabase, userId: data.claims.sub, claims: data.claims };
}

async function nativeAuth(request: Request, path: string): Promise<Response> {
  if (request.method !== "POST") {
    const response = jsonResponse({ error: "Méthode non autorisée" }, 405, "METHOD_NOT_ALLOWED");
    response.headers.set("Allow", "POST, OPTIONS");
    return response;
  }
  const body = await jsonBody(request);
  const login = path === "/api/auth/login";
  const credentials = login ? loginSchema.safeParse(body) : refreshSchema.safeParse(body);
  if (!credentials.success) {
    throw new NativeApiError(400, login ? "Indiquez un e-mail valide et votre mot de passe" : "Jeton de renouvellement manquant ou invalide", "INVALID_BODY");
  }
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  // A fresh publishable client per request: never share sessions or use admin credentials.
  const client = createClient<Database>(url, key, {
    global: { fetch: createSupabaseFetch(key) },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const result = login
    ? await client.auth.signInWithPassword(loginSchema.parse(body))
    : await client.auth.refreshSession({ refresh_token: refreshSchema.parse(body).refreshToken });
  if (result.error) {
    if (result.error.status === 429) {
      throw new NativeApiError(429, "Trop de tentatives : réessayez dans quelques instants", "AUTH_RATE_LIMITED");
    }
    if (!result.error.status || result.error.status >= 500) {
      throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
    }
    throw new NativeApiError(401, login ? "E-mail ou mot de passe incorrect" : "Votre session a expiré : reconnectez-vous", login ? "INVALID_CREDENTIALS" : "SESSION_EXPIRED");
  }
  const session = result.data.session;
  if (!session?.user.id || !session.access_token || !session.refresh_token || !session.expires_at) {
    throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  }
  return jsonResponse({
    accountId: session.user.id,
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at * 1000,
  });
}

const appCodeSchema = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
const appLoginSchema = z.object({ code: z.string().min(20).max(1000), verifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/) }).strict();

/** Le site, déjà connecté avec Google ou Apple, demande un code pour l’app. */
async function appLoginCode(request: Request): Promise<Response> {
  if (request.method !== "POST") throw new NativeApiError(405, "Méthode non autorisée", "METHOD_NOT_ALLOWED");
  const context = await authenticate(request);
  const parsed = appCodeSchema.safeParse(await jsonBody(request));
  if (!parsed.success) throw new NativeApiError(400, "Demande invalide", "INVALID_BODY");
  const { createAppCode } = await import("./app-login.server");
  return jsonResponse({ code: createAppCode(context.userId, parsed.data.challenge) });
}

/** L’app échange son code contre une session à elle, distincte de celle du navigateur. */
async function appLogin(request: Request): Promise<Response> {
  if (request.method !== "POST") throw new NativeApiError(405, "Méthode non autorisée", "METHOD_NOT_ALLOWED");
  const parsed = appLoginSchema.safeParse(await jsonBody(request));
  const { readAppCode } = await import("./app-login.server");
  const userId = parsed.success ? readAppCode(parsed.data.code, parsed.data.verifier) : null;
  if (!userId) throw new NativeApiError(401, "La connexion a expiré, réessayez", "APP_CODE_INVALID");
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: account } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (!account?.user?.email) throw new NativeApiError(401, "Ce compte n’a pas d’adresse e-mail", "APP_CODE_INVALID");
  // Lien créé et utilisé ici même : aucun e-mail n’est envoyé.
  const link = await supabaseAdmin.auth.admin.generateLink({ type: "magiclink", email: account.user.email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  const client = createClient<Database>(url, key, {
    global: { fetch: createSupabaseFetch(key) },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  const session = data?.session;
  if (error || !session?.expires_at || session.user.id !== userId) throw new NativeApiError(401, "Connexion impossible, réessayez", "APP_CODE_INVALID");
  return jsonResponse({ accountId: userId, accessToken: session.access_token, refreshToken: session.refresh_token, expiresAt: session.expires_at * 1000 });
}

const signupSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(1024),
  name: z.string().trim().min(1).max(100),
  username: z.string().trim().max(100).optional(),
  role: z.enum(["rider", "driver"]).default("rider"),
  phone: z.string().max(40),
  phoneVerificationId: z.string().uuid().optional(),
}).strict();
const recoverSchema = z.object({ email: z.string().trim().email().max(254) }).strict();

// Public bootstrap endpoints for the native app: account creation and password-reset e-mail.
async function nativePublicAuth(request: Request, pathname: string): Promise<Response> {
  if (request.method !== "POST") {
    const response = jsonResponse({ error: "Méthode non autorisée" }, 405, "METHOD_NOT_ALLOWED");
    response.headers.set("Allow", "POST, OPTIONS");
    return response;
  }
  const body = await jsonBody(request);
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new NativeApiError(503, "Le service de connexion est momentanément indisponible", "AUTH_UNAVAILABLE");
  const client = createClient<Database>(url, key, {
    global: { fetch: createSupabaseFetch(key) },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const origin = "https://strasdrive.fr";
  if (pathname === "/api/auth/recover") {
    const parsed = recoverSchema.safeParse(body);
    if (!parsed.success) throw new NativeApiError(400, "Indiquez une adresse e-mail valide", "INVALID_BODY");
    await client.auth.resetPasswordForEmail(parsed.data.email.toLowerCase(), { redirectTo: `${origin}/recover-account` });
    // Same answer whether or not the account exists.
    return jsonResponse({ ok: true });
  }
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    throw new NativeApiError(400, "Vérifiez votre nom, votre e-mail et votre mot de passe (8 caractères minimum)", "INVALID_BODY");
  }
  const { publicVtc } = await import("./vtc.server");
  const check = (await publicVtc({ path: "/api/public/signup-email-check", body: { email: parsed.data.email } })) as { allowed?: boolean };
  if (!check?.allowed) {
    return jsonResponse({ error: "Les adresses e-mail jetables ne sont pas autorisées.", field: "email" }, 400, "EMAIL_NOT_ALLOWED");
  }
  const { LEGAL_VERSION } = await import("./legal");
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { signupPhoneProof } = await import('./phone-verification.server');
  const phoneProof = await signupPhoneProof(supabaseAdmin, parsed.data);
  const { data, error } = await client.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${origin}/login`,
      data: {
        ...phoneProof,
        name: parsed.data.name,
        username: parsed.data.username || parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "user",
        role: parsed.data.role,
        consent: { termsVersion: LEGAL_VERSION, privacyVersion: LEGAL_VERSION, acceptedAt: new Date().toISOString() },
      },
    },
  });
  if (error) {
    if (error.status === 429) throw new NativeApiError(429, "Trop de tentatives : réessayez dans quelques instants", "AUTH_RATE_LIMITED");
    return jsonResponse({ error: error.message || "Impossible de créer le compte" }, 400, "SIGNUP_FAILED");
  }
  return jsonResponse({ ok: true, needsConfirmation: !data.session });
}

async function jsonBody(request: Request, limit = MAX_BODY_LENGTH): Promise<Record<string, unknown>> {
  if (request.method === "GET") return {};
  const raw = await request.text();
  if (!raw) return {};
  if (raw.length > limit) {
    throw new NativeApiError(413, "La requête est trop volumineuse", "BODY_TOO_LARGE");
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new NativeApiError(415, "Le contenu doit être envoyé en JSON", "JSON_REQUIRED");
  }
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    throw new NativeApiError(400, "Le JSON envoyé est invalide", "INVALID_JSON");
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) {
    throw new NativeApiError(400, "Le contenu JSON doit être un objet", "INVALID_BODY");
  }
  return parsed.data;
}

function businessFailure(error: unknown): Response {
  const message = error instanceof Error ? error.message : "Une erreur est survenue";
  if (message === "DRIVER_SUSPENDED") {
    return jsonResponse({ error: "Votre accès chauffeur est suspendu. Contactez l’assistance." }, 403, "DRIVER_SUSPENDED");
  }
  if (/^ACCOUNT_UNAVAILABLE$|jwt expired/i.test(message)) {
    return jsonResponse({ error: "Votre session a expiré : reconnectez-vous" }, 401, "SESSION_EXPIRED");
  }
  if (/Accès .* requis/i.test(message)) return jsonResponse({ error: message }, 403, "FORBIDDEN");
  if (/Méthode non autorisée/i.test(message)) {
    return jsonResponse({ error: message }, 405, "METHOD_NOT_ALLOWED");
  }
  if (/Ce service n’est pas encore disponible/i.test(message)) {
    return jsonResponse({ error: message }, 404, "NOT_FOUND");
  }
  return jsonResponse({ error: message }, 400);
}

export async function handleNativeApiRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: nativeHeaders() });
  try {
    const path = nativeBusinessPath(request.url);
    const pathname = path.split("?", 1)[0] ?? path;
    if (pathname === "/api/auth/login" || pathname === "/api/auth/refresh") {
      return await nativeAuth(request, pathname);
    }
    if (pathname === '/api/auth/phone/send' || pathname === '/api/auth/phone/verify') {
      if (request.method !== 'POST') throw new NativeApiError(405, 'Méthode non autorisée');
      const body = await jsonBody(request);
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { sendPhoneCode, verifyPhoneCode } = await import('./phone-verification.server');
      if (pathname.endsWith('/send')) {
        const input = z.object({ email: z.string().trim().email().max(254), phone: z.string().max(40) }).strict().parse(body);
        return jsonResponse(await sendPhoneCode(supabaseAdmin, { ...input, scope: 'signup', requester: request.headers.get('cf-connecting-ip') || 'unknown' }));
      }
      const input = z.object({ email: z.string().trim().email().max(254), id: z.string().uuid(), code: z.string().regex(/^\d{6}$/) }).strict().parse(body);
      return jsonResponse(await verifyPhoneCode(supabaseAdmin, { ...input, scope: 'signup' }));
    }
    // Sans compte ni donnée : dit si les deux parties du serveur sont bien à la même version.
    if (pathname === "/api/auth/version") {
      const { CORE_VERSION } = await import("./vtc.server");
      return jsonResponse({ api: API_VERSION, core: CORE_VERSION ?? null });
    }
    if (pathname === "/api/auth/app-code") return await appLoginCode(request);
    if (pathname === "/api/auth/app-login") return await appLogin(request);
    if (pathname === "/api/auth/signup" || pathname === "/api/auth/recover") {
      return await nativePublicAuth(request, pathname);
    }
    // The administration is reachable only from a web browser, never from the iPhone or Android apps.
    if (pathname.startsWith("/api/admin/") || pathname === "/api/admin") {
      throw new NativeApiError(403, "L’administration est accessible uniquement depuis un navigateur.", "ADMIN_WEB_ONLY");
    }
    const context = await authenticate(request);
    const body = await jsonBody(request, pathname === "/api/fleet" ? MAX_FLEET_BODY_LENGTH : pathname === "/api/app-logs" ? MAX_LOGS_BODY_LENGTH : MAX_BODY_LENGTH);
    // Scanning a driver's QR code uses the same public exchange as the web page.
    if (pathname === "/api/private-clients/scan" && request.method === "POST") {
      const { publicVtc } = await import("./vtc.server");
      return jsonResponse(await publicVtc({ path: pathname, method: "POST", body }));
    }
    // Fleet space of the apps: the same SQL functions as the web fleet desk, run with the user's own session,
    // so every permission check stays in the database. Activating a fleet stays an admin action on the web.
    if (pathname === "/api/fleet" && request.method === "POST") {
      const { PHONE_SMS_ENABLED } = await import('./phone-verification');
      const account = await context.supabase.from('profiles').select('phone_verification_required').eq('id', context.userId).single();
      if (account.error || (PHONE_SMS_ENABLED && account.data.phone_verification_required)) throw new NativeApiError(403, 'Vérifiez votre téléphone pour terminer votre inscription.');
      const { fleetRequest } = await import("./fleet.server");
      try {
        return jsonResponse({ result: await fleetRequest(context, body) });
      } catch (error) {
        throw new NativeApiError(400, error instanceof Error ? error.message : "Action impossible", "FLEET_ERROR");
      }
    }
    // Photo, vérifications et e-mail du compte : traités directement ici.
    if (/^\/api\/users\/me\/(avatar|identity|email\/)/.test(pathname)) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const account = await supabaseAdmin.from("profiles").select("name,phone_verification_required").eq("id", context.userId).single();
      if (account.error || account.data.phone_verification_required) throw new NativeApiError(403, "Vérifiez votre téléphone pour terminer votre inscription.");
      const { accountRequest } = await import("./identity.server");
      return jsonResponse(await accountRequest(supabaseAdmin, { p: pathname, method: request.method, body, uid: context.userId, name: account.data.name }));
    }
    const { handleVtc } = await import("./vtc.server");
    const result = await handleVtc({ path, method: request.method, body }, context).catch(async (error: unknown) => {
      const { recordServerError } = await import("./app-errors.server");
      await recordServerError(error, { path, method: request.method });
      throw error;
    });
    return jsonResponse(result);
  } catch (error) {
    if (error instanceof NativeApiError) {
      return jsonResponse({ error: error.message }, error.status, error.code);
    }
    if (new URL(request.url).pathname.startsWith(`${NATIVE_API_PREFIX}/auth/`)) {
      // Refus normaux du code SMS (numéro invalide, code faux, attente d’une minute) : la personne doit les voir.
      if (error instanceof z.ZodError) return jsonResponse({ error: "Vérifiez votre adresse e-mail et votre numéro." }, 400, "INVALID_BODY");
      if (error instanceof Error && /SMS|code|numéro|minute|heure/i.test(error.message)) return jsonResponse({ error: error.message }, 400);
      return jsonResponse({ error: "Le service de connexion est momentanément indisponible" }, 503, "AUTH_UNAVAILABLE");
    }
    return businessFailure(error);
  }
}
