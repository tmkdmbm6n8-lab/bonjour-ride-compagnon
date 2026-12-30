package fr.strasdrive.app.nativeui

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.google.android.play.core.review.ReviewManagerFactory
import com.google.firebase.messaging.FirebaseMessaging
import fr.strasdrive.app.MainActivity
import fr.strasdrive.app.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference
import java.net.NetworkInterface
import java.util.Collections
import java.util.UUID
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.tanh

/** Portée des tâches de l'interface native (vit aussi longtemps que l'app). */
val AppScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

/** Activité qui héberge l'interface native (MainActivity, conteneur Capacitor). */
object Host {
    private var ref: WeakReference<ComponentActivity>? = null
    lateinit var app: Context
        private set
    /** Vrai quand l'appli est affichée devant ; sinon les courses passent par une notification. */
    val visible get() = activity?.lifecycle?.currentState?.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED) == true
    var activity: ComponentActivity?
        get() = ref?.get()
        set(value) { ref = value?.let { WeakReference(it) } }

    /** Démarrage sans écran (notification reçue ou bouton touché alors que l'appli était fermée). */
    fun ensure(context: Context) {
        if (!::app.isInitialized) init(context)
    }

    fun init(context: Context) {
        app = context.applicationContext
        SecureBox.init(app)
        Prefs.init(app)
    }

    /** Actions à lancer au retour dans l'app (après une page de paiement ouverte dans le navigateur). */
    private val onReturn = mutableListOf<() -> Unit>()
    fun afterReturn(block: () -> Unit) { onReturn.add(block) }
    fun resumed() {
        if (onReturn.isEmpty()) return
        val list = onReturn.toList(); onReturn.clear()
        list.forEach { it() }
    }

    fun keepAwake(on: Boolean) {
        val w = activity?.window ?: return
        if (on) w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
}

// MARK: Pages du site dans un onglet de navigateur intégré (équivalent de SFSafariViewController)

object Browser {
    /** Page du site affichée dans une fenêtre de l'app (voir AppPageHost). */
    var page by mutableStateOf<String?>(null)

    fun open(url: String, onReturn: (() -> Unit)? = null) {
        if (onReturn == null && url.startsWith("https://strasdrive.fr/")) { page = url; return }
        val ctx = Host.activity ?: return
        val colors = CustomTabColorSchemeParams.Builder().setToolbarColor(0xFF0E121B.toInt()).build()
        val intent = CustomTabsIntent.Builder()
            .setDefaultColorSchemeParams(colors)
            .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
            .setShowTitle(true)
            .build()
        if (onReturn != null) Host.afterReturn(onReturn)
        try { intent.launchUrl(ctx, Uri.parse(url)) } catch (_: Exception) {
            try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) { }
        }
    }

    fun dial(number: String) {
        val digits = number.filter { "+0123456789".contains(it) }
        val ctx = Host.activity ?: return
        try { ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$digits"))) } catch (_: Exception) { }
    }

    fun sms(number: String) {
        val ctx = Host.activity ?: return
        try { ctx.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$number"))) } catch (_: Exception) { }
    }

    fun shareText(text: String) {
        val ctx = Host.activity ?: return
        val send = Intent(Intent.ACTION_SEND).apply { type = "text/plain"; putExtra(Intent.EXTRA_TEXT, text) }
        ctx.startActivity(Intent.createChooser(send, null))
    }

    fun shareFile(file: File, mime: String) {
        val ctx = Host.activity ?: return
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime; putExtra(Intent.EXTRA_STREAM, uri); addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        ctx.startActivity(Intent.createChooser(send, null))
    }
}

// MARK: Session

object Session {
    enum class Phase { LOADING, SIGNED_OUT, SIGNED_IN }

    var phase by mutableStateOf(Phase.LOADING)
    var user by mutableStateOf(Json())
    var driverMode by mutableStateOf(false)

    val role get() = user.s("role", "rider")
    val canDrive get() = user.b("canDrive")
    val isAdmin get() = role == "admin"
    val name get() = user.s("name")

    private var started = false

    fun start() {
        if (started) return
        started = true
        driverMode = Prefs.bool("sd-native-driver-mode")
        AppLog.start()
        // Nom, téléphone ou photo changés : visibles partout tout de suite.
        AppScope.launch { Saved.flow.collect { if (it.path == "/users/me" || it.touches("/users/me?", "/users/me/avatar")) refreshUser() } }
        NativeAPI.onSessionExpired = { phase = Phase.SIGNED_OUT; user = Json() }
    }

    suspend fun bootstrap() {
        if (!NativeAPI.hasSession) { phase = Phase.SIGNED_OUT; return }
        refreshUser()
    }

    suspend fun refreshUser() {
        try {
            val res = NativeAPI.call("GET", "/users/me")
            user = res.o("user")
            phase = Phase.SIGNED_IN
            if (!canDrive && driverMode) switchDriverMode(false)
        } catch (e: NativeError) {
            if (e.code == "SESSION_EXPIRED") phase = Phase.SIGNED_OUT
            else if (phase == Phase.LOADING) phase = if (NativeAPI.hasSession) Phase.SIGNED_IN else Phase.SIGNED_OUT
        } catch (_: Exception) {
            if (phase == Phase.LOADING) phase = if (NativeAPI.hasSession) Phase.SIGNED_IN else Phase.SIGNED_OUT
        }
    }

    suspend fun login(email: String, password: String) {
        NativeAPI.login(email.trim(), password)
        entered()
    }

    suspend fun loginWithCode(code: String, verifier: String) {
        NativeAPI.appLogin(code, verifier)
        entered()
    }

    private suspend fun entered() {
        refreshUser()
        if (phase != Phase.SIGNED_IN) throw NativeError("Connexion impossible, réessayez.")
        switchDriverMode(canDrive && role != "admin")
    }

    fun signOut() {
        NativeAPI.signOut()
        user = Json()
        phase = Phase.SIGNED_OUT
    }

    fun switchDriverMode(on: Boolean) {
        driverMode = on && canDrive
        Prefs.setBool("sd-native-driver-mode", driverMode)
    }
}

// MARK: Journal de l'app (comportement + crashs), envoyé au serveur toutes les 5 s

object AppLog {
    private val lock = Any()
    private val buffer = mutableListOf<JSONObject>()
    private val recent = mutableListOf<JSONObject>()
    private var started = false
    private var sending = false
    /** Seules les erreurs et les crashs partent au serveur : au plus 200 problèmes différents, chacun avec son compteur. */
    private const val MAX_LINES = 200
    private var nextSend = Long.MAX_VALUE
    private var lastSent = 0L
    private var failures = 0
    private var inFlight = 0
    private fun sendable(level: String) = level == "error" || level == "crash"
    private val session = UUID.randomUUID().toString()
    private val crashFile get() = File(Host.app.filesDir, "strasdrive-crash.txt")
    private val pendingFile get() = File(Host.app.filesDir, "strasdrive-logs.json")

    fun log(message: String, level: String = "info") {
        android.util.Log.i("StrasDrive", message)
        val origin = Throwable().stackTrace.getOrNull(1)?.let { "${it.fileName}:${it.lineNumber}" } ?: "app"
        add(level, message, origin)
    }

    fun history(): List<JSONObject> = synchronized(lock) { recent.toList() }

    fun start() {
        synchronized(lock) {
            if (started) return
            started = true
            try {
                if (pendingFile.exists()) {
                    val arr = JSONArray(pendingFile.readText())
                    val old = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.filter { sendable(it.s("level")) }
                    buffer.addAll(0, old)
                }
            } catch (_: Exception) { }
            try {
                if (crashFile.exists()) {
                    val crash = crashFile.readText()
                    if (crash.isNotEmpty()) {
                        val e = entry("crash", crash, "lancement précédent")
                        buffer.add(e); recent.add(e)
                    }
                    crashFile.delete()
                }
            } catch (_: Exception) { }
            recent.add(entry("info", "Ouverture de l'app ($appVersion, Android ${Build.VERSION.RELEASE}, $model)", "AppLog"))
            persist(); plan()
        }
        installCrashHandler()
        AppScope.launch {
            while (true) {
                delay(15_000)
                if (synchronized(lock) { System.currentTimeMillis() >= nextSend }) flush()
            }
        }
    }

    private fun entry(level: String, message: String, origin: String) =
        json("at" to isoNow(), "level" to level, "message" to message.take(4000), "origin" to origin, "count" to 1)

    private fun add(level: String, message: String, origin: String) {
        synchronized(lock) {
            val e = entry(level, message, origin)
            recent.add(e)
            if (recent.size > 1500) recent.subList(0, recent.size - 1500).clear()
            if (!sendable(level)) return
            // La même erreur au même endroit : on augmente son compteur (sauf dans le paquet en cours d'envoi).
            val known = buffer.drop(inFlight).firstOrNull { it.s("message") == e.s("message") && it.s("origin") == origin }
            if (known != null) known.put("count", known.optInt("count", 1) + 1) else if (buffer.size < MAX_LINES) buffer.add(e)
            persist(); plan()
        }
    }

    /** Premier envoi entre 10 et 90 s, puis au plus un tous les quarts d'heure ; moment tiré au hasard pour ne pas saturer le site. */
    private fun plan(after: Long = 0) {
        if (buffer.isEmpty() || nextSend != Long.MAX_VALUE) return
        val now = System.currentTimeMillis()
        nextSend = now + maxOf(after, lastSent + 900_000 - now) + (10_000L..90_000L).random()
    }

    private fun persist() {
        try { pendingFile.writeText(JSONArray(buffer).toString()) } catch (_: Exception) { }
    }

    private suspend fun flush() {
        val batch: List<JSONObject>
        synchronized(lock) {
            if (sending || buffer.isEmpty() || !NativeAPI.hasSession) return
            sending = true; nextSend = Long.MAX_VALUE; lastSent = System.currentTimeMillis()
            batch = buffer.take(40); inFlight = batch.size
        }
        val body = json("source" to "android", "session" to session, "app" to appVersion, "device" to model, "os" to Build.VERSION.RELEASE, "entries" to JSONArray(batch))
        val ok = try { NativeAPI.call("POST", "/app-logs", body); true } catch (_: Exception) { false }
        synchronized(lock) {
            if (ok) { repeat(minOf(batch.size, buffer.size)) { buffer.removeAt(0) }; persist() }
            failures = if (ok) 0 else failures + 1
            inFlight = 0; sending = false
            plan(if (ok) 0 else 900_000L shl (minOf(failures, 5) - 1))
        }
    }

    val appVersion: String
        get() = try {
            val info = Host.app.packageManager.getPackageInfo(Host.app.packageName, 0)
            val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
            "${info.versionName} ($code)"
        } catch (_: Exception) { "?" }

    val model: String get() = "${Build.MANUFACTURER} ${Build.MODEL}"

    /** Crash : la raison et la pile d'appels sont écrites tout de suite dans un fichier (envoyé au prochain lancement). */
    private fun installCrashHandler() {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, e ->
            try {
                val text = "Exception : ${e.javaClass.name}\nRaison : ${e.message ?: "-"}\n" +
                    e.stackTrace.take(40).joinToString("\n") { it.toString() }
                crashFile.writeText(text)
                synchronized(lock) { persist() }
            } catch (_: Exception) { }
            previous?.uncaughtException(thread, e)
        }
    }

    val asText: String
        get() = "StrasDrive $appVersion — $model Android ${Build.VERSION.RELEASE}\n" +
            history().joinToString("\n") { "${it.s("at")} [${it.s("level")}] ${it.s("message")}  (${it.s("origin")})" }
}

// MARK: Combinaison secrète des boutons de volume → journal de l'app

/** Volume + ×3, volume − ×2, volume + ×1, puis les deux boutons ensemble : ouvre « Journal de l'app » depuis n'importe quel écran. */
object VolumeCombo {
    var openLogs by mutableStateOf(false)
    private val presses = mutableListOf<Pair<Boolean, Long>>()
    private val pattern = listOf(true, true, true, false, false, true)
    private var armedAt = 0L
    private var upDown = false
    private var downDown = false

    /** Appelé par l'activité pour chaque touche (l'appui n'est pas consommé : le volume change normalement). */
    fun onKey(event: KeyEvent) {
        val up = when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_UP -> true
            KeyEvent.KEYCODE_VOLUME_DOWN -> false
            else -> return
        }
        if (event.action == KeyEvent.ACTION_UP) {
            if (up) upDown = false else downDown = false
            return
        }
        if (event.action != KeyEvent.ACTION_DOWN || event.repeatCount > 0) return
        if (up) upDown = true else downDown = true
        val now = SystemClock.elapsedRealtime()
        // Étape finale : les deux boutons ensemble (ou tout appui dans les 2 s qui suivent la séquence).
        if (armedAt > 0) {
            if (now - armedAt < 2000 || (upDown && downDown)) {
                armedAt = 0; presses.clear()
                AppLog.log("journal ouvert (combinaison volume)")
                openLogs = true
                return
            }
            armedAt = 0
        }
        presses.add(up to now)
        presses.removeAll { now - it.second > 10_000 }
        if (presses.takeLast(pattern.size).map { it.first } == pattern) {
            armedAt = now
            presses.clear()
        }
    }
}

// MARK: Localisation (position, signaux anti-fraude)

object NativeLocation {
    var last by mutableStateOf<Location?>(null)
    /** Dernière position reçue en direct. Android commence par rendre un ancien endroit gardé en mémoire : il centre la carte (`last`), jamais plus. */
    @Volatile var live: Location? = null
        private set
    var simulated by mutableStateOf(false)
    var onFix: ((Location) -> Unit)? = null
    private var running = false
    private var background = false
    const val PERMISSION_CODE = 4401

    private val fused by lazy { LocationServices.getFusedLocationProviderClient(Host.app) }
    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) { result.lastLocation?.let { accept(it) } }
    }

    private fun accept(loc: Location) {
        last = loc
        simulated = if (Build.VERSION.SDK_INT >= 31) loc.isMock else @Suppress("DEPRECATION") loc.isFromMockProvider
        if (age(loc) > 15_000) return
        live = loc
        onFix?.invoke(loc)
    }

    private fun age(loc: Location) = (android.os.SystemClock.elapsedRealtimeNanos() - loc.elapsedRealtimeNanos) / 1_000_000

    /** Position GPS toute fraîche (passage en ligne) : attend une mesure récente, 12 s au plus. */
    suspend fun freshFix(): Location? {
        repeat(48) {
            live?.let { if (age(it) <= 15_000) return it }
            kotlinx.coroutines.delay(250)
        }
        return null
    }

    /** Où se trouve vraiment le téléphone, pour le départ d'une course : jamais un ancien endroit gardé en mémoire. */
    suspend fun here(): Location? {
        // Compte de démonstration : commande depuis Strasbourg, où qu'il soit.
        if (Session.user.b("demo") && !Session.user.b("canDrive")) return Location("demo").apply { latitude = 48.5833; longitude = 7.7458; accuracy = 10f; time = System.currentTimeMillis() }
        start(background = false); return freshFix()
    }

    fun hasPermission(ctx: Context = Host.app) =
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun start(background: Boolean) {
        if (background) this.background = true
        val act = Host.activity
        if (!hasPermission()) {
            act?.requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), PERMISSION_CODE)
            return
        }
        if (this.background) LocationService.start()
        if (running) return
        running = true
        startUpdates()
    }

    /** Position haute précision (GPS + Wi-Fi + capteurs) chaque seconde, comme sur l'iPhone. */
    @SuppressLint("MissingPermission")
    private fun startUpdates() {
        try {
            fused.lastLocation.addOnSuccessListener { it?.let { loc -> if (last == null) accept(loc) } }
            val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
                .setMinUpdateIntervalMillis(500L)
                .setMinUpdateDistanceMeters(0f)
                .setWaitForAccurateLocation(false)
                .build()
            fused.requestLocationUpdates(request, callback, android.os.Looper.getMainLooper())
        } catch (_: Exception) { running = false }
    }

    /** Autorisation accordée après la demande : on démarre. */
    fun permissionResult() {
        if (hasPermission()) { running = false; start(background) }
    }

    fun stop() {
        background = false
        live = null
        LocationService.stop()
        if (!running) return
        running = false
        try { fused.removeLocationUpdates(callback) } catch (_: Exception) { }
    }

    /** Envoie tout de suite la dernière position (avant « Je suis arrivé » / « Démarrer » : le serveur vérifie la distance). */
    suspend fun pushNow() {
        val loc = live ?: return
        val body = json("lat" to loc.latitude, "lng" to loc.longitude)
        if (loc.hasBearing()) body.put("heading", loc.bearing.toDouble())
        if (loc.hasSpeed()) body.put("speed", loc.speed.toDouble())
        try { NativeAPI.call("POST", "/drivers/location", body) } catch (_: Exception) { }
    }

    /** Mêmes signaux que le plugin StrasDriveSecurity côté web. */
    fun securitySignals(): Json {
        val rooted = (Build.TAGS?.contains("test-keys") == true) || File("/system/bin/su").exists() || File("/system/xbin/su").exists()
        val emulator = Build.FINGERPRINT.startsWith("generic") || Build.HARDWARE.contains("goldfish") ||
            Build.HARDWARE.contains("ranchu") || Build.PRODUCT.contains("sdk_gphone")
        val dev = try { Settings.Global.getInt(Host.app.contentResolver, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) != 0 } catch (_: Exception) { false }
        val vpn = try {
            Collections.list(NetworkInterface.getNetworkInterfaces()).any { it.name.matches(Regex("(tun|tap|ppp|ipsec)[0-9]+")) }
        } catch (_: Exception) { false }
        return json("rooted" to rooted, "emulator" to emulator, "developerOptions" to dev, "vpn" to vpn, "mockLocation" to simulated)
    }

    fun distance(lat: Double, lng: Double): Double? {
        val here = last ?: return null
        val out = FloatArray(1)
        Location.distanceBetween(here.latitude, here.longitude, lat, lng, out)
        return out[0].toDouble()
    }
}

/**
 * Service au premier plan : garde la position du chauffeur active quand l'app passe en arrière-plan
 * (chauffeur en ligne ou course en cours). Android exige une notification visible pendant ce temps.
 */
class LocationService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Chauffeur en ligne", NotificationManager.IMPORTANCE_LOW).apply {
                setShowBadge(false)
            })
        }
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_strasdrive)
            .setColor(0xFFF5B800.toInt())
            .setContentTitle("StrasDrive")
            .setContentText("Position partagée pendant que vous êtes en ligne")
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(open)
            .build()
        try {
            ServiceCompat.startForeground(
                this, 41, notification,
                if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0,
            )
        } catch (_: Exception) {
            stopSelf()
        }
        return START_STICKY
    }

    companion object {
        private const val CHANNEL = "driver_online"
        private var running = false

        fun start() {
            if (running) return
            running = true
            try { ContextCompat.startForegroundService(Host.app, Intent(Host.app, LocationService::class.java)) } catch (_: Exception) { running = false }
        }

        fun stop() {
            if (!running) return
            running = false
            Host.app.stopService(Intent(Host.app, LocationService::class.java))
        }
    }
}

// MARK: Sons de l'app : mêmes mélodies que le site (synthétisées, sans fichier audio)

object NativeSound {
    // [fréquence Hz, début s, durée s, (glissando)]
    private val melodies: Map<String, List<DoubleArray>> = mapOf(
        "ui-click" to listOf(doubleArrayOf(240.0, 0.0, 0.32, 0.45)),
        "offer-accepted" to listOf(doubleArrayOf(440.0, 0.0, 0.7), doubleArrayOf(660.0, 0.08, 0.7)),
        "offer-dismissed" to listOf(doubleArrayOf(110.0, 0.0, 0.35), doubleArrayOf(220.0, 0.12, 0.4)),
        "driver-online" to listOf(doubleArrayOf(261.63, 0.0, 0.7), doubleArrayOf(392.0, 0.15, 0.7), doubleArrayOf(523.25, 0.30, 0.7), doubleArrayOf(659.25, 0.45, 0.9)),
        "driver-offline" to listOf(doubleArrayOf(659.25, 0.0, 0.7), doubleArrayOf(523.25, 0.15, 0.7), doubleArrayOf(392.0, 0.30, 0.7), doubleArrayOf(261.63, 0.45, 0.9)),
        "offer" to listOf(doubleArrayOf(110.0, 0.0, 0.55), doubleArrayOf(165.0, 0.15, 0.55), doubleArrayOf(262.0, 0.30, 0.55), doubleArrayOf(440.0, 0.45, 0.35)),
        "reservation-offer" to listOf(doubleArrayOf(98.0, 0.0, 0.55), doubleArrayOf(147.0, 0.15, 0.55), doubleArrayOf(233.4, 0.30, 0.55), doubleArrayOf(392.0, 0.45, 0.35)),
        "destination-offer" to listOf(doubleArrayOf(138.59, 0.0, 0.55), doubleArrayOf(207.89, 0.15, 0.55), doubleArrayOf(330.1, 0.30, 0.55), doubleArrayOf(554.37, 0.45, 0.35)),
        "driver-found" to listOf(doubleArrayOf(349.0, 0.0, 0.7), doubleArrayOf(523.0, 0.12, 0.85)),
        "arrived" to listOf(doubleArrayOf(349.0, 0.0, 0.7), doubleArrayOf(523.0, 0.12, 0.7), doubleArrayOf(659.0, 0.36, 0.85)),
        "started" to listOf(doubleArrayOf(262.0, 0.0, 0.55), doubleArrayOf(349.0, 0.12, 0.55), doubleArrayOf(523.0, 0.24, 0.85)),
        "message" to listOf(doubleArrayOf(440.0, 0.0, 0.15), doubleArrayOf(660.0, 0.06, 0.32)),
        "cancelled" to listOf(doubleArrayOf(440.0, 0.0, 0.18), doubleArrayOf(349.0, 0.14, 0.18), doubleArrayOf(174.5, 0.28, 0.55)),
        "completed" to listOf(doubleArrayOf(196.0, 0.0, 0.8), doubleArrayOf(392.0, 0.1, 0.8), doubleArrayOf(294.0, 0.35, 1.0)),
    )
    private const val RATE = 44100
    private val cache = HashMap<String, ShortArray>()
    private val tracks = mutableListOf<AudioTrack>()

    fun play(kind: String) {
        AppScope.launch(Dispatchers.Default) {
            val pcm = synchronized(cache) { cache.getOrPut(kind) { synth(kind) ?: ShortArray(0) } }
            if (pcm.isEmpty()) return@launch
            Main.post { start(pcm); haptic(kind) }
        }
    }

    private fun start(pcm: ShortArray) {
        try {
            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
                )
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(pcm.size * 2)
                .build()
            track.write(pcm, 0, pcm.size)
            synchronized(tracks) {
                tracks.removeAll { t -> (t.playState != AudioTrack.PLAYSTATE_PLAYING).also { if (it) t.release() } }
                tracks.add(track)
            }
            track.play()
        } catch (_: Exception) { }
    }

    private fun haptic(kind: String) {
        when (kind) {
            "offer", "reservation-offer", "destination-offer" -> Haptics.pattern(longArrayOf(0, 250, 120, 250))
            "driver-found", "arrived" -> Haptics.pattern(longArrayOf(0, 40, 80, 60))
            "cancelled" -> Haptics.pattern(longArrayOf(0, 60, 60, 60, 60, 120))
            "message" -> Haptics.pattern(longArrayOf(0, 25))
        }
    }

    /** Sonne en boucle (demande de course entrante) jusqu'à l'appel de la fonction renvoyée. */
    fun ring(kind: String): () -> Unit {
        var on = true
        play(kind)
        AppScope.launch {
            while (true) {
                delay(2990)
                if (!on) break
                play(kind)
            }
        }
        return {
            on = false
            synchronized(tracks) { tracks.forEach { try { it.stop(); it.release() } catch (_: Exception) { } }; tracks.clear() }
        }
    }

    private fun synth(kind: String): ShortArray? {
        val melody = melodies[kind] ?: return null
        val total = (melody.maxOf { it[1] + it[2] }) + 1.8
        val samples = DoubleArray((total * RATE).toInt())

        // Une voix : sinus à enveloppe exponentielle (attaque puis extinction), comme WebAudio.
        fun voice(freq: Double, at: Double, dur: Double, amp: Double, attack: Double, glide: Double = 1.0, glideTime: Double = 0.12, hold: Double? = null) {
            val start = (at * RATE).toInt(); val count = ((dur + 0.03) * RATE).toInt()
            if (start < 0 || start + count >= samples.size || amp <= 0.00002) return
            val floor = 0.00001
            var phase = 0.0
            for (i in 0 until count) {
                val t = i.toDouble() / RATE
                val g = when {
                    t < attack -> floor * (amp / floor).pow(t / attack)
                    hold != null && t < dur * 0.45 -> amp * hold.pow((t - attack) / maxOf(0.001, dur * 0.45 - attack))
                    t < dur -> {
                        val from = if (hold != null) amp * hold else amp
                        val t0 = if (hold != null) dur * 0.45 else attack
                        from * (floor / from).pow((t - t0) / maxOf(0.001, dur - t0))
                    }
                    else -> 0.0
                }
                var f = freq
                if (glide != 1.0) {
                    val span = minOf(glideTime, dur * 0.6)
                    f = if (t < span) freq * glide * (1 / glide).pow(t / span) else freq
                }
                phase += 2 * Math.PI * f / RATE
                samples[start + i] += sin(phase) * g
            }
        }

        val softKinds = setOf("driver-found", "arrived", "started", "cancelled", "message", "completed", "ui-click")
        val alertKinds = setOf("offer", "destination-offer", "reservation-offer")
        var gain = 1.0

        if (kind in softKinds) {
            val click = kind == "ui-click"; val msg = kind == "message"; val deep = kind == "cancelled" || kind == "completed"
            gain = (if (click || msg) 1.8 else 1.65) * (if (click) 0.5 else 1.0)
            val layers = when {
                click -> listOf(1.0 to 0.2, 0.5 to 0.07)
                msg -> listOf(1.0 to 0.19, 0.5 to 0.12, 2.0 to 0.025)
                deep -> listOf(1.0 to 0.18, 0.5 to 0.12, 2.0 to 0.025)
                else -> listOf(1.0 to 0.16, 0.5 to 0.075, 2.0 to 0.025, 1.5 to 0.025)
            }
            val attack = if (click) 0.02 else if (msg) 0.008 else if (deep) 0.025 else 0.035
            fun note(f: Double, a: Double, d: Double, glide: Double = 1.0, vol: Double = 1.0) {
                for ((h, amp) in layers) voice(f * h, a, d, amp * vol, attack, glide)
            }
            for (n in melody) note(n[0], n[1], n[2], if (n.size > 3) n[3] else 1.0)
            if (!click && !msg) {
                val last = melody.last()
                note(last[0], last[1] + 0.33, last[2], 1.0, if (kind == "cancelled") 0.05 else 0.08)
                if (kind != "cancelled") note(last[0], last[1] + 0.66, last[2], 1.0, 0.008)
            }
        } else if (kind == "offer-accepted" || kind == "offer-dismissed") {
            gain = 0.95
            val zen = kind == "offer-accepted"
            for (n in melody) {
                val f = n[0]; val a = n[1]; val d = n[2]
                voice(f, a, d, 0.38, 0.012, glide = if (zen) 1.0 else 1.5, hold = 0.35)
                voice(f * 0.5, a, d, 0.15, 0.012, hold = 0.35)
                voice(f * 2, a, d * 0.65, 0.09, 0.012, hold = 0.35)
                if (zen) voice(f * 1.5, a, d * 0.8, 0.08, 0.012, hold = 0.35)
            }
        } else if (kind in alertKinds) {
            gain = 0.85 * 4
            val layers = listOf(1.0 to 0.16, 0.5 to 0.07, 2.0 to 0.035, 1.5 to 0.025)
            fun note(f: Double, at: Double, vol: Double, dur: Double) {
                for ((h, v) in layers) voice(f * h, at, dur, v * vol, 0.015)
            }
            for (n in melody) note(n[0], n[1], 1.0, n[2])
            val last = melody.last()
            for (i in 0 until 3) note(last[0], 0.45 + (i + 1) * 0.33, (if (kind == "destination-offer") 0.12 else 0.08) * 0.1.pow(i), 0.35)
        } else if (kind == "driver-online" || kind == "driver-offline") {
            gain = 3.0
            val layers = listOf(1.0 to 0.12, 2.0 to 0.025, 0.5 to 0.045)
            fun note(f: Double, at: Double, dur: Double, vol: Double = 1.0) {
                for ((h, g) in layers) voice(f * h, at, dur, maxOf(0.00011, g * vol), 0.035)
            }
            for (n in melody) note(n[0], n[1], n[2])
            note(if (kind == "driver-online") 659.25 else 261.63, 0.78, 0.9, 0.04)
        }

        // Écrêtage doux (limiteur) puis conversion 16 bits.
        val pcm = ShortArray(samples.size)
        for (i in samples.indices) {
            val x = samples[i] * gain
            val a = abs(x)
            val y = if (a <= 0.8) a else 0.8 + 0.15 * tanh((a - 0.8) / 0.15)
            pcm[i] = (maxOf(-1.0, minOf(1.0, if (x < 0) -y else y)) * 32000).toInt().toShort()
        }
        return pcm
    }
}

object Haptics {
    private val vibrator: Vibrator?
        get() = if (Build.VERSION.SDK_INT >= 31) Host.app.getSystemService(VibratorManager::class.java)?.defaultVibrator
        else @Suppress("DEPRECATION") Host.app.getSystemService(Vibrator::class.java)

    /** Motif Android : [attente, vibration, attente, vibration…] en millisecondes. */
    fun pattern(timings: LongArray) {
        try { vibrator?.vibrate(VibrationEffect.createWaveform(timings, -1)) } catch (_: Exception) { }
    }
}

// MARK: Réseau (bandeau hors connexion)

object NetworkWatcher {
    var offline by mutableStateOf(false)
    private var started = false

    fun start() {
        if (started) return
        started = true
        val cm = Host.app.getSystemService(ConnectivityManager::class.java) ?: return
        fun check() {
            val caps = cm.getNetworkCapabilities(cm.activeNetwork)
            offline = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) != true
        }
        check()
        try {
            cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { Main.post { offline = false } }
                override fun onLost(network: Network) { Main.post { check() } }
            })
        } catch (_: Exception) { }
    }
}

// MARK: Notifications : jeton push et rappels de réservation

object NativePush {
    const val OFFER_CHANNEL = "ride_offers"
    const val REMINDER_CHANNEL = "reservation_reminders"
    const val NOTIF_PERMISSION_CODE = 4402
    private var lastToken: String? = null

    fun start() {
        val ctx = Host.app
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(NotificationChannel(OFFER_CHANNEL, "Nouvelles courses", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Alerte quand une course vous est proposée"
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            })
            nm.createNotificationChannel(NotificationChannel(REMINDER_CHANNEL, "Rappels de réservation", NotificationManager.IMPORTANCE_HIGH))
        }
        // Canal Destination (son à part), aussi pour les notifications système.
        OfferNotifications.ensureChannels(ctx)
        if (!ask()) askFullScreenCalls()
        try {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (!token.isNullOrEmpty()) { lastToken = token; send(token) }
            }
        } catch (_: Exception) { /* Firebase indisponible (google-services.json absent) */ }
        lastToken?.let { send(it) }
    }

    /** Demande l'autorisation si elle manque. Vrai si la question vient d'être posée. */
    private fun ask(): Boolean {
        if (Build.VERSION.SDK_INT < 33 || answered || ContextCompat.checkSelfPermission(Host.app, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return false
        Host.activity?.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIF_PERMISSION_CODE)
        return true
    }

    private var answered = false

    /** Android ne pose qu'une question à la fois : si la position passe devant, celle des notifications est annulée ; on la repose ensuite. */
    fun permissionResult(code: Int, results: IntArray) {
        if (code == NOTIF_PERMISSION_CODE) { if (results.isNotEmpty()) answered = true } else ask()
    }

    /** Faux si Android n'affichera pas les courses : notifications ou « Nouvelles courses » coupées dans les réglages. */
    fun showsOffers(): Boolean {
        if (!androidx.core.app.NotificationManagerCompat.from(Host.app).areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT < 26) return true
        return Host.app.getSystemService(NotificationManager::class.java)?.getNotificationChannel(OFFER_CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
    }

    /** Jeton renouvelé par Firebase (appelé par OfferMessagingService). */
    fun tokenChanged(token: String) {
        lastToken = token
        if (NativeAPI.hasSession) send(token)
    }

    // offerActions : ce téléphone affiche lui-même les offres, avec le bouton « Accepter ».
    private fun send(token: String) {
        AppScope.launch { try { NativeAPI.call("POST", "/notifications/push-token", json("token" to token, "platform" to "android", "offerActions" to true, "tipActions" to true)) } catch (_: Exception) { } }
        // Ce téléphone sait sonner comme un vrai appel, appli fermée comprise.
        AppScope.launch { try { NativeAPI.call("POST", "/notifications/call-device", json("token" to token, "platform" to "android")) } catch (_: Exception) { } }
    }

    /** Rappel 30 minutes avant chaque réservation acceptée. */
    fun scheduleReminders(reservations: List<Json>) {
        schedule(reservations.mapNotNull { r ->
            val whenDate = parseIso(r.s("scheduled_at")) ?: return@mapNotNull null
            Reminder("resa-${r.s("id")}", whenDate.time - 30 * 60 * 1000, "Réservation dans 30 minutes", r.s("pickup_address"))
        })
    }

    data class Reminder(val id: String, val at: Long, val title: String, val body: String)

    /** Remplace tous les rappels de réservation (identifiants « resa-… ») par la liste reçue. */
    fun schedule(items: List<Reminder>) {
        val ctx = Host.app
        val am = ctx.getSystemService(AlarmManager::class.java) ?: return
        for (id in Prefs.stringList("sd-native-reminders")) {
            am.cancel(PendingIntent.getBroadcast(ctx, id.hashCode(), Intent(ctx, ReminderReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        }
        val ids = mutableListOf<String>()
        for (r in items) {
            if (!r.id.startsWith("resa-") || r.at - System.currentTimeMillis() < 5000) continue
            val intent = Intent(ctx, ReminderReceiver::class.java).putExtra("id", r.id).putExtra("title", r.title).putExtra("body", r.body)
            val pi = PendingIntent.getBroadcast(ctx, r.id.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.at, pi)
            ids.add(r.id)
        }
        Prefs.setStringList("sd-native-reminders", ids)
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(context, NativePush.REMINDER_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_strasdrive)
            .setContentTitle(intent.getStringExtra("title") ?: "StrasDrive")
            .setContentText(intent.getStringExtra("body") ?: "")
            .setAutoCancel(true)
            .setContentIntent(open)
            .build()
        try { nm.notify((intent.getStringExtra("id") ?: "resa").hashCode(), n) } catch (_: SecurityException) { }
    }
}

object ReviewPrompt {
    /** Demande l'avis Google Play après 5 courses terminées, au plus tous les 120 jours. */
    fun noteCompletedRide() {
        val count = Prefs.int("sd-native-completed") + 1
        Prefs.setInt("sd-native-completed", count)
        val last = Prefs.double("sd-native-review-at")
        val now = System.currentTimeMillis() / 1000.0
        if (count < 5 || now - last <= 120 * 86400) return
        Prefs.setDouble("sd-native-review-at", now)
        request()
    }

    fun request() {
        val act = Host.activity ?: return
        val manager = ReviewManagerFactory.create(act)
        manager.requestReviewFlow().addOnCompleteListener { task ->
            if (task.isSuccessful) manager.launchReviewFlow(act, task.result)
        }
    }
}

/** Petits utilitaires mathématiques partagés (lissage exponentiel de la caméra). */
fun smooth(dt: Double, tau: Double) = 1 - exp(-dt / tau)

/** Liste observable simple (Compose) utilisée par plusieurs écrans. */
fun <T> stateListOf(items: List<T>) = mutableStateListOf<T>().apply { addAll(items) }
