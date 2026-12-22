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
            .apply { if (call != null) appendQueryParameter("call", call); if (answer) appendQueryParameter("auto", "1") }.build().toString()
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
        audio(true)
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
        audio(false)
        CallService.stop()
        Host.activity?.let { overLock(it, false) }
    }

    private fun allowMic(request: PermissionRequest) {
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
    private const val CHANNEL = "incoming_calls"

    private fun id(call: String) = ("call-$call").hashCode()
    fun cancel(ctx: Context, call: String) { ctx.getSystemService(NotificationManager::class.java)?.cancel(id(call)) }

    fun received(ctx: Context, data: Map<String, String>) {
        val call = data["callId"].orEmpty()
        if (call.isEmpty()) return
        if (data["type"] == "ride_call_end") { cancel(ctx, call); return }
        if (!NativeAPI.hasSession || CallCenter.active) return
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        val ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Appels entrants", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Sonne quand votre chauffeur ou votre passager vous appelle"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 800, 600, 800, 600)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setSound(ringtone, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            })
        }
        val name = data["name"] ?: "StrasDrive"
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
            .setSound(ringtone, AudioManager.STREAM_RING)
            .setOngoing(true)
            .setTimeoutAfter((data["seconds"]?.toLongOrNull() ?: 40L) * 1000)
            .setContentIntent(open(false))
            .setFullScreenIntent(open(false), true)
            .build().apply { flags = flags or Notification.FLAG_INSISTENT }
        // Appli déjà ouverte : le panneau d'appel de la course suffit.
        if (Host.activity?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) == true) {
            AppScope.launch(Dispatchers.Main) { Host.activity?.let { CallCenter.fromIntent(it, Intent().putExtra(CALL, call).putExtra(RIDE, data["rideId"].orEmpty()).putExtra(NAME, name)) } }
            return
        }
        try { nm.notify(id(call), n) } catch (_: SecurityException) { }
    }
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
