package fr.strasdrive.app.nativeui

import android.annotation.SuppressLint
import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.security.KeyStore
import java.security.SecureRandom
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

typealias Json = JSONObject

// MARK: Accès JSON (mêmes règles que la couche iOS : valeurs nulles = valeur par défaut)

private fun Json.raw(key: String): Any? = if (has(key) && !isNull(key)) opt(key) else null

fun Json.s(key: String, fallback: String = ""): String = when (val v = raw(key)) {
    is String -> v
    is Number -> if (v is Double && v % 1.0 == 0.0 && v < 1e15) v.toLong().toString() else v.toString()
    is Boolean -> v.toString()
    else -> fallback
}

fun Json.d(key: String, fallback: Double = 0.0): Double = when (val v = raw(key)) {
    is Number -> v.toDouble()
    is String -> v.toDoubleOrNull() ?: fallback
    else -> fallback
}

fun Json.i(key: String, fallback: Int = 0): Int = d(key, fallback.toDouble()).toInt()
fun Json.b(key: String): Boolean = when (val v = raw(key)) {
    is Boolean -> v
    is Number -> v.toInt() != 0
    else -> false
}
fun Json.o(key: String): Json = (raw(key) as? JSONObject) ?: JSONObject()
fun Json.a(key: String): List<Json> {
    val arr = raw(key) as? JSONArray ?: return emptyList()
    return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
}
fun Json.strings(key: String): List<String> {
    val arr = raw(key) as? JSONArray ?: return emptyList()
    return (0 until arr.length()).mapNotNull { arr.opt(it) as? String }
}
fun Json.present(key: String): Boolean = raw(key) != null
fun Json.isEmptyJson(): Boolean = length() == 0
fun Json.copy(): Json = JSONObject(toString())
fun Json.with(key: String, value: Any?): Json = copy().apply { put(key, value ?: JSONObject.NULL) }

fun json(vararg pairs: Pair<String, Any?>): Json = JSONObject().apply {
    for ((k, v) in pairs) put(k, toJsonValue(v))
}

@Suppress("UNCHECKED_CAST")
fun toJsonValue(v: Any?): Any = when (v) {
    null -> JSONObject.NULL
    is Json, is JSONArray, is String, is Number, is Boolean -> v
    is Map<*, *> -> JSONObject().apply { for ((k, value) in v) put(k.toString(), toJsonValue(value)) }
    is Collection<*> -> JSONArray().apply { v.forEach { put(toJsonValue(it)) } }
    is Array<*> -> JSONArray().apply { v.forEach { put(toJsonValue(it)) } }
    else -> v.toString()
}

// MARK: Formats (identiques au site)

/** Créer un formateur est lent : on garde les mêmes (un par fil d'exécution). Une longue liste s'affiche sans bloquer l'écran. */
private val moneyFormat = object : ThreadLocal<NumberFormat>() {
    override fun initialValue(): NumberFormat = NumberFormat.getCurrencyInstance(Locale.FRANCE).apply { currency = java.util.Currency.getInstance("EUR") }
}
private val dateFormats = object : ThreadLocal<HashMap<String, SimpleDateFormat>>() {
    override fun initialValue() = HashMap<String, SimpleDateFormat>()
}
private val parsedDates = android.util.LruCache<String, Date>(2000)

/** Même contenu qu'avant : rien à redessiner. */
fun sameJson(a: Json?, b: Json?): Boolean = a === b || (a != null && b != null && a.toString() == b.toString())

fun euro(value: Double): String = moneyFormat.get()!!.format(value).replace('\u202f', ' ').replace('\u00a0', ' ')

fun minutesLabel(seconds: Double): String {
    val m = Math.round(seconds / 60).toInt()
    if (m < 60) return "${maxOf(m, 1)} min"
    return "${m / 60} h ${String.format(Locale.FRANCE, "%02d", m % 60)}"
}

fun kmLabel(meters: Double): String =
    if (meters < 1000) "${meters.toInt()} m" else String.format(Locale.FRANCE, "%.1f km", meters / 1000)

fun parseIso(iso: String): Date? {
    if (iso.isBlank()) return null
    parsedDates.get(iso)?.let { return it }
    return readIso(iso)?.also { parsedDates.put(iso, it) }
}

private fun readIso(iso: String): Date? {
    // Cas courant (« 2026-12-24T01:15:00.000Z ») : lecture directe.
    try { return Date(java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli()) } catch (_: Exception) { }
    val patterns = listOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSSSSSXXX", "yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX",
        "yyyy-MM-dd'T'HH:mm:ss.SSSSSS", "yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mm:ss",
    )
    for (p in patterns) {
        try {
            val f = SimpleDateFormat(p, Locale.US)
            if (!p.contains("XXX")) f.timeZone = TimeZone.getTimeZone("UTC")
            f.isLenient = false
            return f.parse(iso.replace(Regex("(\\.\\d{6})\\d+"), "$1")) ?: continue
        } catch (_: Exception) { }
    }
    return null
}

fun formatDate(date: Date, pattern: String): String = dateFormats.get()!!.getOrPut(pattern) {
    SimpleDateFormat(pattern, Locale.FRANCE).apply { timeZone = TimeZone.getTimeZone("Europe/Paris") }
}.format(date)

fun shortDate(iso: String): String = parseIso(iso)?.let { formatDate(it, "d MMM 'à' HH:mm") } ?: iso

fun isoNow(): String {
    val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US)
    f.timeZone = TimeZone.getTimeZone("UTC")
    return f.format(Date())
}

fun enc(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

// MARK: Erreur

class NativeError(override val message: String, val code: String? = null) : Exception(message)

fun Throwable.userMessage(): String = (this as? NativeError)?.message ?: (message ?: "Une erreur est survenue")

// MARK: Coffre (Android Keystore) : chiffre les jetons avant de les écrire sur le téléphone

object SecureBox {
    private const val ALIAS = "fr.strasdrive.secure.key"
    private lateinit var prefs: SharedPreferences

    fun init(context: Context) {
        if (!::prefs.isInitialized) prefs = context.getSharedPreferences("fr.strasdrive.secure", Context.MODE_PRIVATE)
    }

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    @Synchronized
    fun get(name: String): String? {
        if (!::prefs.isInitialized) return null
        val stored = prefs.getString(name, null) ?: return null
        return try {
            val raw = Base64.decode(stored, Base64.NO_WRAP)
            val iv = raw.copyOfRange(0, 12)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(raw.copyOfRange(12, raw.size)), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    @SuppressLint("ApplySharedPref")
    @Synchronized
    fun set(name: String, value: String): Boolean {
        if (!::prefs.isInitialized) return false
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val out = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            prefs.edit().putString(name, Base64.encodeToString(out, Base64.NO_WRAP)).commit()
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("ApplySharedPref")
    @Synchronized
    fun remove(name: String) {
        if (::prefs.isInitialized) prefs.edit().remove(name).commit()
    }
}

// MARK: Jetons

data class Tokens(val access: String, val refresh: String, val expiresAt: Double, val accountId: String)

/** Même coffre que la couche web (plugin StrasDriveSecureStore) : la session reste commune au natif et au web. */
object SharedSession {
    private const val ITEM = "supabase-session"

    fun read(): Pair<String, String>? {
        val raw = SecureBox.get(ITEM) ?: return null
        return try {
            val obj = JSONObject(raw)
            val a = obj.s("access_token"); val r = obj.s("refresh_token")
            if (a.isEmpty() || r.isEmpty()) null else a to r
        } catch (_: Exception) { null }
    }

    fun write(access: String, refresh: String) {
        SecureBox.set(ITEM, json("access_token" to access, "refresh_token" to refresh).toString())
    }

    fun remove() = SecureBox.remove(ITEM)

    /** Date d'expiration (ms) lue dans le jeton d'accès. */
    fun expiryMs(jwt: String): Double {
        val parts = jwt.split(".")
        if (parts.size < 2) return 0.0
        return try {
            val payload = String(Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP))
            JSONObject(payload).d("exp") * 1000
        } catch (_: Exception) { 0.0 }
    }
}

object TokenStore {
    private const val ITEM = "native-session-tokens"

    fun load(): Tokens? {
        val raw = SecureBox.get(ITEM) ?: return null
        return try {
            val o = JSONObject(raw)
            val access = o.s("access"); val refresh = o.s("refresh")
            if (access.isEmpty() || refresh.isEmpty()) null else Tokens(access, refresh, o.d("expiresAt"), o.s("accountId"))
        } catch (_: Exception) { null }
    }

    fun save(t: Tokens) {
        SecureBox.set(ITEM, json("access" to t.access, "refresh" to t.refresh, "expiresAt" to t.expiresAt, "accountId" to t.accountId).toString())
        SharedSession.write(t.access, t.refresh)
    }

    fun clear() {
        SecureBox.remove(ITEM)
        SharedSession.remove()
    }
}

// MARK: Préférences simples (équivalent de UserDefaults)

object Prefs {
    private lateinit var p: SharedPreferences
    fun init(context: Context) {
        if (!::p.isInitialized) p = context.getSharedPreferences("fr.strasdrive.native", Context.MODE_PRIVATE)
    }
    fun bool(key: String, fallback: Boolean = false) = if (::p.isInitialized) p.getBoolean(key, fallback) else fallback
    fun setBool(key: String, v: Boolean) { if (::p.isInitialized) p.edit().putBoolean(key, v).apply() }
    fun string(key: String): String? = if (::p.isInitialized) p.getString(key, null) else null
    fun setString(key: String, v: String?) {
        if (!::p.isInitialized) return
        if (v == null) p.edit().remove(key).apply() else p.edit().putString(key, v).apply()
    }
    fun int(key: String) = if (::p.isInitialized) p.getInt(key, 0) else 0
    fun setInt(key: String, v: Int) { if (::p.isInitialized) p.edit().putInt(key, v).apply() }
    fun double(key: String) = string(key)?.toDoubleOrNull() ?: 0.0
    fun setDouble(key: String, v: Double) = setString(key, v.toString())
    fun json(key: String): Json? = string(key)?.let { try { JSONObject(it) } catch (_: Exception) { null } }
    fun setJson(key: String, v: Json?) = setString(key, v?.toString())
    fun stringList(key: String): List<String> = string(key)?.let {
        try { val a = JSONArray(it); (0 until a.length()).map { i -> a.getString(i) } } catch (_: Exception) { emptyList() }
    } ?: emptyList()
    fun setStringList(key: String, v: List<String>) = setString(key, JSONArray(v).toString())
}

// MARK: Clé d'installation (même rôle que 'sd-install-key' côté web)

object InstallKey {
    val value: String
        get() {
            val key = "sd-native-install-key"
            Prefs.string(key)?.let { if (it.length == 64) return it }
            val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
            val hex = bytes.joinToString("") { "%02x".format(it) }
            Prefs.setString(key, hex)
            return hex
        }
}

// MARK: Client API (https://strasdrive.fr/api/public/native)

object NativeAPI {
    const val BASE = "https://strasdrive.fr/api/public/native"

    @Volatile private var tokens: Tokens? = null
    private var loaded = false
    private val refreshMutex = Mutex()
    private var refreshing: CompletableDeferred<Boolean>? = null
    var onSessionExpired: (() -> Unit)? = null
    /** Vrai pendant qu'un écran web est ouvert : le web gère alors seul le renouvellement de la session. */
    @Volatile var paused = false

    private fun current(): Tokens? {
        if (!loaded) { loaded = true; tokens = TokenStore.load() }
        return tokens
    }

    private fun setTokens(t: Tokens?) {
        loaded = true
        tokens = t
        if (t != null) TokenStore.save(t) else TokenStore.clear()
    }

    val hasSession: Boolean get() = current() != null

    /** Reprend la session telle que le web l'a laissée (jetons renouvelés pendant la visite). */
    fun adoptSharedSession() {
        val shared = SharedSession.read() ?: return
        val cur = current()
        if (cur?.access == shared.first && cur.refresh == shared.second) return
        setTokens(Tokens(shared.first, shared.second, SharedSession.expiryMs(shared.first), cur?.accountId ?: ""))
    }

    suspend fun login(email: String, password: String) {
        val res = raw("POST", "/auth/login", json("email" to email, "password" to password), authorized = false)
        store(res)
    }

    /** Retour de Google ou Apple : le code du site contre une session. */
    suspend fun appLogin(code: String, verifier: String) = store(raw("POST", "/auth/app-login", json("code" to code, "verifier" to verifier), authorized = false))

    suspend fun signupPhone(action: String, body: Json): Json = raw("POST", "/auth/phone/$action", body, authorized = false)

    suspend fun signup(body: Json): Json = raw("POST", "/auth/signup", body, authorized = false)

    suspend fun requestPasswordReset(email: String) {
        raw("POST", "/auth/recover", json("email" to email), authorized = false)
    }

    private fun store(res: Json) {
        val access = res.s("accessToken"); val refresh = res.s("refreshToken")
        if (access.isEmpty() || refresh.isEmpty()) throw NativeError("Connexion impossible, réessayez.")
        setTokens(Tokens(access, refresh, res.d("expiresAt"), res.s("accountId")))
    }

    // Le canal temps réel est propre à chaque compte : il est fermé à la déconnexion.
    fun signOut() { NativeLive.stop(); setTokens(null) }

    /** Un seul renouvellement à la fois. Faux seulement si le serveur refuse vraiment la session. */
    private suspend fun refreshIfNeeded(rejected: String? = null): Boolean {
        fun fresh(t: Tokens) = if (rejected != null) t.access != rejected else t.expiresAt - System.currentTimeMillis() > 60_000
        if (fresh(current() ?: return false)) return true
        val wait: CompletableDeferred<Boolean>
        val mine: Boolean
        refreshMutex.withLock {
            val running = refreshing
            if (running != null) { wait = running; mine = false } else {
                wait = CompletableDeferred(); refreshing = wait; mine = true
            }
        }
        if (!mine) return wait.await()
        // Écran fermé pendant ce temps : le nouveau jeton doit quand même être enregistré.
        return withContext(NonCancellable) {
            val t = current()
            val ok = if (t == null) false else if (fresh(t)) true else try {
                store(raw("POST", "/auth/refresh", json("refreshToken" to t.refresh), authorized = false))
                true
            } catch (e: NativeError) {
                // Réseau indisponible : on garde la session et on réessaiera.
                !(e.code == "SESSION_EXPIRED" || e.code == "INVALID_BODY")
            } catch (_: Exception) { true }
            refreshMutex.withLock { refreshing = null }
            wait.complete(ok)
            ok
        }
    }

    /** Jeton d'accès valide (renouvelé si besoin), pour les envois directs vers le stockage. */
    suspend fun validAccessToken(): String? {
        if (current() == null || !refreshIfNeeded()) return null
        return current()?.access
    }

    /** Appel métier authentifié : /rides/active?view=rider, etc. */
    suspend fun call(method: String, path: String, body: Json? = null): Json {
        if (method == "POST" && AssistantConsent.asks(path)) AssistantConsent.ensure()
        if (paused && !path.endsWith("/call")) throw NativeError("En pause", "PAUSED")
        if (current() == null) throw NativeError("Votre session a expiré : reconnectez-vous", "SESSION_EXPIRED")
        if (!refreshIfNeeded()) { expire(); throw NativeError("Votre session a expiré : reconnectez-vous", "SESSION_EXPIRED") }
        val used = current()?.access.orEmpty()
        return try {
            raw(method, path, body, authorized = true).also { Saved.publish(method, path, body, it) }
        } catch (e: NativeError) {
            if (e.code != "SESSION_EXPIRED") throw e
            if (refreshIfNeeded(used)) {
                try { return raw(method, path, body, authorized = true).also { Saved.publish(method, path, body, it) } } catch (e2: NativeError) {
                    // Le renouvellement n'a pas été refusé : panne passagère, on reste connecté.
                    throw if (e2.code == "SESSION_EXPIRED") NativeError("Connexion indisponible. Réessayez.", "OFFLINE") else e2
                }
            }
            expire()
            throw e
        }
    }

    private fun expire() {
        setTokens(null)
        Main.post { onSessionExpired?.invoke() }
    }

    private suspend fun raw(method: String, path: String, body: Json?, authorized: Boolean): Json = withContext(Dispatchers.IO) {
        val builder = try { Request.Builder().url(BASE + path) } catch (_: Exception) { throw NativeError("Adresse invalide") }
        builder.header("Accept", "application/json")
        if (authorized) current()?.let { builder.header("Authorization", "Bearer ${it.access}") }
        if (method == "GET") builder.get()
        else builder.method(method, (body ?: JSONObject()).toString().toRequestBody(JSON_TYPE))
        val response = try { Http.client.newCall(builder.build()).execute() } catch (_: IOException) {
            throw NativeError("Connexion indisponible. Vérifiez votre réseau.", "OFFLINE")
        }
        response.use { r ->
            val text = try { r.body?.string() ?: "" } catch (_: IOException) { "" }
            val parsed: Json = try {
                val t = text.trim()
                when {
                    t.startsWith("{") -> JSONObject(t)
                    t.startsWith("[") -> JSONObject().put("items", JSONArray(t))
                    else -> JSONObject()
                }
            } catch (_: Exception) { JSONObject() }
            if (r.isSuccessful) return@withContext parsed
            // Panne du serveur (et non un refus normal).
            if (r.code >= 500 && !path.startsWith("/app-logs")) AppLog.log("serveur ${r.code} : $method ${path.substringBefore('?')}", "error")
            throw NativeError(parsed.s("error", "Une erreur est survenue"), if (parsed.present("code")) parsed.s("code") else null)
        }
    }

    private val JSON_TYPE = "application/json".toMediaType()
}

object Http {
    val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(25, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .build()
    }
}

/** Exécution sur le fil principal. */
object Main {
    private val handler = android.os.Handler(android.os.Looper.getMainLooper())
    fun post(block: () -> Unit) { handler.post(block) }
    fun postDelayed(ms: Long, block: () -> Unit) { handler.postDelayed(block, ms) }
}

/** Accord pour l'assistant automatique (Claude, d'Anthropic), demandé une seule fois, avant le premier message à l'assistance. */
object AssistantConsent {
    private const val TITLE = "Réponse par une intelligence artificielle"
    private const val TEXT = "Un assistant automatique peut vous répondre tout de suite. C’est Claude, une intelligence artificielle de la société Anthropic (États-Unis).\n\nIl reçoit votre message et un résumé de vos cinq dernières courses : date, état, prix, moyen de paiement et distance. Votre nom et votre e-mail ne lui sont pas envoyés."
    private val paths = setOf("/users/me/support", "/drivers/me/inbox/support", "/drivers/me/feedback")
    /** Compte dont le choix est déjà connu. */
    @Volatile private var known = ""

    fun asks(path: String) = path in paths || (path.startsWith("/rides/") && path.endsWith("/dispute"))

    /** Une panne ici n'empêche jamais d'écrire : sans accord enregistré, un responsable répond. */
    suspend fun ensure() {
        val me = Session.user.s("id")
        if (me.isNotEmpty() && known == me) return
        try {
            if (NativeAPI.call("GET", "/users/me/assistant").s("choice").isEmpty()) {
                val choice = ask() ?: return
                NativeAPI.call("POST", "/users/me/assistant", json("choice" to choice))
            }
            known = me
        } catch (_: NativeError) { }
    }

    suspend fun ask(): String? = withContext(Dispatchers.Main) {
        val act = Host.activity ?: return@withContext null
        kotlinx.coroutines.suspendCancellableCoroutine { done ->
            val box = android.app.AlertDialog.Builder(act, android.R.style.Theme_DeviceDefault_Dialog_Alert).setTitle(TITLE).setMessage(TEXT).setCancelable(false)
                .setPositiveButton("Accepter") { _, _ -> if (done.isActive) done.resumeWith(Result.success("yes")) }
                .setNegativeButton("Parler à une personne") { _, _ -> if (done.isActive) done.resumeWith(Result.success("no")) }
                .show()
            box.setOnDismissListener { if (done.isActive) done.resumeWith(Result.success(null)) }
            done.invokeOnCancellation { act.runOnUiThread { box.dismiss() } }
        }
    }
}
