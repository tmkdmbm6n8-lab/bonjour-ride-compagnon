package fr.strasdrive.app.nativeui

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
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
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.Window
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import fr.strasdrive.app.MainActivity
import fr.strasdrive.app.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Appel vocal pendant la course : panneau au-dessus de l'écran, qui reste utilisable dessous.
 * La page /call.html du site gère le son ; l'app fait les requêtes à sa place : elle ne reçoit jamais le jeton.
 */
@SuppressLint("StaticFieldLeak")
object CallCenter {
    var active by mutableStateOf(false)
        private set
    private var dialog: Dialog? = null
    private var web: WebView? = null
    private var rideId = ""
    private val seen = mutableSetOf<String>()

    /** À chaque mise à jour de la course : un appel entrant arrive comme dernier message. */
    fun inspect(ride: Json, me: String) {
        StopCheck.inspect(ride, me)
        if (active) return
        val last = ride.a("messages").lastOrNull() ?: return
        if (last.s("type") != "call" || last.s("from") == me) return
        val call = last.s("id"); val id = ride.s("id")
        if (call.isEmpty() || !seen.add(call)) return
        AppScope.launch(Dispatchers.Main) {
            val state = try { NativeAPI.call("POST", "/rides/$id/call", json("action" to "state", "callId" to call)) } catch (_: Exception) { return@launch }
            if (state.s("status") == "ringing") { CallNotifications.cancel(Host.app, call); open(id, if (me == "rider") "Votre chauffeur" else "Passager", call) }
        }
    }

    fun start(ride: String, me: String) = open(ride, if (me == "rider") "Votre chauffeur" else "Passager", null)

    /** Ouverture depuis la sonnerie : écran allumé et affiché au-dessus du verrouillage le temps de l'appel. */
    fun fromIntent(act: ComponentActivity, intent: Intent?) {
        val call = intent?.getStringExtra(CallNotifications.CALL) ?: return
        val ride = intent.getStringExtra(CallNotifications.RIDE).orEmpty()
        val name = intent.getStringExtra(CallNotifications.NAME).orEmpty()
        val answer = intent.getBooleanExtra(CallNotifications.ANSWER, false)
        intent.removeExtra(CallNotifications.CALL)
        if (ride.isEmpty()) return
        seen.add(call)
        overLock(act, true)
        if (answer) CallNotifications.cancel(act, call)
        // La fenêtre doit être prête avant d'y poser le panneau.
        act.window.decorView.post { CallNotifications.cancel(act, call); open(ride, name, call, answer) }
    }

    private fun overLock(act: ComponentActivity, on: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) { act.setShowWhenLocked(on); act.setTurnScreenOn(on) }
        else @Suppress("DEPRECATION") (WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON).let { if (on) act.window.addFlags(it) else act.window.clearFlags(it) }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(ride: String, name: String, call: String?, answer: Boolean = false) {
        val act = Host.activity ?: return
        if (active || act.isFinishing || act.isDestroyed) return
        rideId = ride; active = true
        val url = Uri.parse("https://strasdrive.fr/call.html").buildUpon()
            .appendQueryParameter("role", if (call == null) "caller" else "callee")
            .appendQueryParameter("name", name)
            .apply { if (call != null) appendQueryParameter("call", call).appendQueryParameter("ring", "app"); if (answer) appendQueryParameter("auto", "1") }.build().toString()
        val view = WebView(act).apply {
            setBackgroundColor(Color.TRANSPARENT)
            settings.javaScriptEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            addJavascriptInterface(Bridge(), "StrasDriveCall")
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) = allowMic(request)
            }
            // Page absente ou hors réseau : le panneau se ferme au lieu de rester vide.
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) { if (request.isForMainFrame) close() }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) { if (request.isForMainFrame) close() }
            }
        }
        val density = act.resources.displayMetrics.density
        val panel = Dialog(act).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(view)
            setCancelable(false)
            window?.apply {
                setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
                clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
                addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                setGravity(Gravity.TOP)
                setLayout(minOf(act.resources.displayMetrics.widthPixels - (20 * density).toInt(), (420 * density).toInt()), (84 * density).toInt())
                attributes = attributes.apply { y = (8 * density).toInt() }
            }
        }
        dialog = panel; web = view
        try { panel.show() } catch (_: Exception) { close(); return }
        // Appel reçu : le téléphone sonne avec sa vraie sonnerie jusqu'à la réponse ; le mode « appel » viendrait l'étouffer.
        if (call != null && !answer) CallRinger.start(act) else audio(true)
        view.loadUrl(url)
    }

    private fun audio(on: Boolean) {
        try { (Host.app.getSystemService(Context.AUDIO_SERVICE) as AudioManager).mode = if (on) AudioManager.MODE_IN_COMMUNICATION else AudioManager.MODE_NORMAL } catch (_: Exception) { }
    }

    private fun close() {
        if (!active) return
        try { dialog?.dismiss() } catch (_: Exception) { }
        // Détruite après l'événement en cours : la fermeture peut venir de la page elle-même.
        web?.let { it.post { it.destroy() } }
        dialog = null; web = null; active = false
        CallRinger.stop()
        audio(false)
        CallService.stop()
        Host.activity?.let { overLock(it, false) }
    }

    /** La page demande le micro : la personne a répondu. */
    private fun allowMic(request: PermissionRequest) {
        CallRinger.stop(); audio(true)
        val act = Host.activity
        val wanted = arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
        if (act == null || request.origin.host != "strasdrive.fr" || !request.resources.contains(wanted[0])) { request.deny(); return }
        if (ContextCompat.checkSelfPermission(act, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { CallService.start(); request.grant(wanted); return }
        var launcher: ActivityResultLauncher<String>? = null
        launcher = act.activityResultRegistry.register("strasdrive-call-mic", ActivityResultContracts.RequestPermission()) { granted ->
            launcher?.unregister()
            if (granted) { CallService.start(); request.grant(wanted) } else request.deny()
        }
        launcher.launch(Manifest.permission.RECORD_AUDIO)
    }

    private class Bridge {
        @JavascriptInterface
        fun post(text: String) {
            val m = try { JSONObject(text) } catch (_: Exception) { return }
            AppScope.launch(Dispatchers.Main) {
                if (m.s("type") == "close") { close(); return@launch }
                if (m.s("type") != "api") return@launch
                val args = JSONArray().put(m.i("id"))
                try { args.put(NativeAPI.call("POST", "/rides/$rideId/call", m.o("body"))).put(JSONObject.NULL) }
                catch (e: Exception) { args.put(JSONObject.NULL).put(e.userMessage()) }
                web?.evaluateJavascript("window.callReply(...$args);0", null)
            }
        }
    }
}

/** Sonnerie d'un appel entrant, appli fermée ou téléphone verrouillé : plein écran, avec Répondre et Refuser. */
object CallNotifications {
    const val CALL = "callId"
    const val RIDE = "callRide"
    const val NAME = "callName"
    const val ANSWER = "callAnswer"
    private const val CHANNEL = "incoming_calls_ring"

    private fun id(call: String) = ("call-$call").hashCode()
    fun cancel(ctx: Context, call: String) {
        CallRingService.stop(ctx)
        ctx.getSystemService(NotificationManager::class.java)?.cancel(id(call))
    }

    fun received(ctx: Context, data: Map<String, String>) {
        val call = data["callId"].orEmpty()
        if (call.isEmpty()) return
        if (data["type"] == "ride_call_end") { cancel(ctx, call); return }
        if (!NativeAPI.hasSession || CallCenter.active) return
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Appels entrants", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Sonne quand votre chauffeur ou votre passager vous appelle"
                // L'app joue elle-même la sonnerie et le vibreur, en continu : un canal ne donne qu'un son de notification sur certains Samsung.
                enableVibration(false)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setSound(null, null)
            })
            nm.deleteNotificationChannel("incoming_calls")
        }
        val name = data["name"] ?: "StrasDrive"
        val seconds = data["seconds"]?.toLongOrNull() ?: 40L
        fun open(answer: Boolean) = PendingIntent.getActivity(
            ctx, id(call) + if (answer) 1 else 0,
            Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(CALL, call).putExtra(RIDE, data["rideId"].orEmpty()).putExtra(NAME, name).putExtra(ANSWER, answer),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val decline = PendingIntent.getBroadcast(
            ctx, id(call), Intent(ctx, CallDeclineReceiver::class.java).putExtra(CALL, call).putExtra(RIDE, data["rideId"].orEmpty()),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_strasdrive)
            .setColor(0xFFF5B800.toInt())
            .setContentTitle(name).setContentText("Appel entrant")
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(Person.Builder().setName(name).setImportant(true).build(), decline, open(true)))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setTimeoutAfter(seconds * 1000)
            .setContentIntent(open(false))
            .setFullScreenIntent(open(false), true)
            .build()
        // Appli déjà ouverte : le panneau d'appel de la course suffit.
        if (Host.activity?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) == true) {
            AppScope.launch(Dispatchers.Main) { Host.activity?.let { CallCenter.fromIntent(it, Intent().putExtra(CALL, call).putExtra(RIDE, data["rideId"].orEmpty()).putExtra(NAME, name)) } }
            return
        }
        CallRingService.start(ctx, id(call), n, seconds)
    }
}

/** Vraie sonnerie du téléphone, en boucle, avec le vibreur ; silencieux et « Ne pas déranger » sont respectés. */
object CallRinger {
    private var player: android.media.MediaPlayer? = null
    private var vibrator: android.os.Vibrator? = null
    private val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()

    @Synchronized
    fun start(ctx: Context) {
        if (player != null || vibrator != null) return
        val mode = (ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager).ringerMode
        if (mode == AudioManager.RINGER_MODE_NORMAL) {
            val choices = listOfNotNull(RingtoneManager.getActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_RINGTONE), RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM))
            for (uri in choices) {
                val next = android.media.MediaPlayer()
                try {
                    next.setAudioAttributes(sound); next.setDataSource(ctx, uri); next.isLooping = true
                    next.prepare(); next.start(); player = next; break
                } catch (_: Exception) { next.release() }
            }
        }
        if (mode != AudioManager.RINGER_MODE_SILENT) try {
            @Suppress("DEPRECATION") val v = ctx.getSystemService(Context.VIBRATOR_SERVICE) as android.os.Vibrator
            val pattern = longArrayOf(0, 900, 700)
            @Suppress("DEPRECATION")
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(android.os.VibrationEffect.createWaveform(pattern, 0), sound) else v.vibrate(pattern, 0)
            vibrator = v
        } catch (_: Exception) { }
    }

    @Synchronized
    fun stop() {
        try { player?.stop() } catch (_: Exception) { }
        player?.release(); player = null
        try { vibrator?.cancel() } catch (_: Exception) { }
        vibrator = null
    }
}

/** Appel entrant, app fermée ou en arrière-plan : garde l'app éveillée pour sonner jusqu'à la réponse, le refus ou la fin. */
class CallRingService : Service() {
    private val end = Runnable { stopSelf() }
    private val clock = android.os.Handler(android.os.Looper.getMainLooper())
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val ring = waiting ?: run { stopSelf(); return START_NOT_STICKY }
        try {
            ServiceCompat.startForeground(this, ring.id, ring.notification, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL else 0)
        } catch (_: Exception) { try { getSystemService(NotificationManager::class.java)?.notify(ring.id, ring.notification) } catch (_: SecurityException) { } }
        CallRinger.start(this)
        clock.removeCallbacks(end); clock.postDelayed(end, ring.seconds * 1000)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        clock.removeCallbacks(end)
        // Le panneau d'appel de l'app a pris la suite : c'est lui qui arrête la sonnerie.
        if (!CallCenter.active) CallRinger.stop()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private class Ring(val id: Int, val notification: Notification, val seconds: Long)
    companion object {
        private var waiting: Ring? = null
        fun start(ctx: Context, id: Int, notification: Notification, seconds: Long) {
            waiting = Ring(id, notification, seconds)
            try { ContextCompat.startForegroundService(ctx, Intent(ctx, CallRingService::class.java)) }
            catch (_: Exception) {
                // Android refuse le service : la notification sonne quand même, tant que l'app est éveillée.
                try { ctx.getSystemService(NotificationManager::class.java)?.notify(id, notification) } catch (_: SecurityException) { }
                CallRinger.start(ctx)
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ if (!CallCenter.active) CallRinger.stop() }, seconds * 1000)
            }
        }
        fun stop(ctx: Context) {
            if (waiting == null) return
            waiting = null
            ctx.stopService(Intent(ctx, CallRingService::class.java))
            if (!CallCenter.active) CallRinger.stop()
        }
    }
}

/** Android 14 et plus : l'affichage plein écran des appels peut être coupé ; on propose une fois de l'autoriser. */
fun askFullScreenCalls() {
    val act = Host.activity ?: return
    if (Build.VERSION.SDK_INT < 34) return
    val nm = act.getSystemService(NotificationManager::class.java) ?: return
    if (nm.canUseFullScreenIntent() || Prefs.stringList("strasdrive.native.fullScreenCalls").isNotEmpty()) return
    Prefs.setStringList("strasdrive.native.fullScreenCalls", listOf("asked"))
    android.app.AlertDialog.Builder(act).setTitle("Recevoir les appels")
        .setMessage("Pour que votre chauffeur ou votre passager puisse vous appeler comme un vrai appel, autorisez StrasDrive à s’afficher en plein écran.")
        .setPositiveButton("Autoriser") { _, _ ->
            try { act.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + act.packageName))) } catch (_: Exception) { }
        }.setNegativeButton("Plus tard", null).show()
}

/** Bouton « Refuser » de la sonnerie : l'appelant est prévenu sans ouvrir l'appli. */
class CallDeclineReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ctx = context.applicationContext
        val call = intent.getStringExtra(CallNotifications.CALL) ?: return
        Host.ensure(ctx)
        CallNotifications.cancel(ctx, call)
        val pending = goAsync()
        AppScope.launch {
            try { NativeAPI.call("POST", "/rides/${intent.getStringExtra(CallNotifications.RIDE)}/call", json("action" to "end", "callId" to call)) } catch (_: Exception) { }
            finally { pending.finish() }
        }
    }
}

/** Garde le micro actif si l'on quitte l'appli pendant l'appel ; Android exige une notification visible. */
class CallService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel("ongoing_call", "Appel en cours", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(this, "ongoing_call")
            .setSmallIcon(R.drawable.ic_stat_strasdrive).setColor(0xFFF5B800.toInt())
            .setContentTitle("Appel en cours").setContentText("Touchez pour revenir à l’appel")
            .setOngoing(true).setSilent(true).setContentIntent(open).build()
        try { ServiceCompat.startForeground(this, 42, n, if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0) } catch (_: Exception) { stopSelf() }
        return START_NOT_STICKY
    }

    companion object {
        fun start() { try { ContextCompat.startForegroundService(Host.app, Intent(Host.app, CallService::class.java)) } catch (_: Exception) { } }
        fun stop() { Host.app.stopService(Intent(Host.app, CallService::class.java)) }
    }
}
