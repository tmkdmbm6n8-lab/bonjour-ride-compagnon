package fr.strasdrive.app.nativeui

import android.Manifest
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
import android.media.ToneGenerator
import android.os.SystemClock
import androidx.activity.ComponentDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import org.webrtc.PeerConnection

/**
 * Appel vocal pendant la course, entièrement natif (mêmes échanges que l'iPhone et le site). Le panneau est posé
 * au-dessus de l'écran, qui reste utilisable dessous.
 */
object CallCenter {
    class Call(val ride: String, val name: String, val outgoing: Boolean) { var id = "" }

    var call by mutableStateOf<Call?>(null)
        private set
    val active get() = call != null
    var name by mutableStateOf("")
        private set
    var status by mutableStateOf("")
        private set
    /** Heure du début de la conversation (SystemClock.elapsedRealtime). */
    var connectedAt by mutableStateOf<Long?>(null)
        private set
    var muted by mutableStateOf(false)
        private set
    var speaker by mutableStateOf(false)
        private set
    /** Répondu (appel reçu) ou décroché en face (appel émis). */
    var answered by mutableStateOf(false)
        private set

    private var panel: ComponentDialog? = null
    private var peer: CallPeer? = null
    private var follow: Job? = null
    private var watchdog: Job? = null
    private var hiding: Job? = null
    private var tone: ToneGenerator? = null
    private var lostAt = 0L
    private val seen = mutableSetOf<String>()
    private val audio get() = Host.app.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private fun launch(block: suspend () -> Unit) = AppScope.launch(Dispatchers.Main) { block() }
    private suspend fun api(ride: String, body: Json) = NativeAPI.call("POST", "/rides/$ride/call", body)

    /** À chaque mise à jour de la course : un appel entrant arrive comme dernier message. */
    fun inspect(ride: Json, me: String) {
        StopCheck.inspect(ride, me)
        if (active) return
        // App en arrière-plan : la sonnerie du téléphone s'en occupe. Ouvrir le panneau ici effacerait son bandeau.
        if (Host.activity?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) != true) return
        val last = ride.a("messages").lastOrNull() ?: return
        if (last.s("type") != "call" || last.s("from") == me) return
        val id = last.s("id"); val rideId = ride.s("id")
        if (id.isEmpty() || !seen.add(id)) return
        launch {
            val state = try { api(rideId, json("action" to "state", "callId" to id)) } catch (_: Exception) { return@launch }
            if (state.s("status") == "ringing") incoming(rideId, if (me == "rider") "Votre chauffeur" else "Passager", id, false)
        }
    }

    /** Ouverture depuis la sonnerie : écran allumé et affiché au-dessus du verrouillage le temps de l'appel. */
    fun fromIntent(act: ComponentActivity, intent: Intent?) {
        val id = intent?.getStringExtra(CallNotifications.CALL) ?: return
        val ride = intent.getStringExtra(CallNotifications.RIDE).orEmpty()
        val from = intent.getStringExtra(CallNotifications.NAME).orEmpty()
        val answer = intent.getBooleanExtra(CallNotifications.ANSWER, false)
        intent.removeExtra(CallNotifications.CALL)
        if (ride.isEmpty()) return
        seen.add(id)
        overLock(act, true)
        // La fenêtre doit être prête avant d'y poser le panneau.
        act.window.decorView.post {
            if (call?.id == id) { if (answer) answer() } else incoming(ride, from, id, answer)
        }
    }

    private fun overLock(act: ComponentActivity, on: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) { act.setShowWhenLocked(on); act.setTurnScreenOn(on) }
        else @Suppress("DEPRECATION") (WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON).let { if (on) act.window.addFlags(it) else act.window.clearFlags(it) }
    }

    private fun begin(c: Call, text: String) {
        hiding?.cancel()
        call = c; name = c.name; status = text
        connectedAt = null; muted = false; speaker = false; answered = false; lostAt = 0L
        showPanel()
    }

    private fun incoming(ride: String, from: String, id: String, answer: Boolean) {
        if (active || Host.activity == null) return
        begin(Call(ride, from.ifEmpty { "StrasDrive" }, false).also { it.id = id }, "Appel entrant…")
        // Le panneau est là : il prend la suite du bandeau et de la sonnerie.
        CallNotifications.cancel(Host.app, id)
        if (answer) answer() else CallRinger.start(Host.app)
        watch()
    }

    fun start(ride: String, me: String) {
        if (active || Host.activity == null) return
        val c = Call(ride, if (me == "rider") "Votre chauffeur" else "Passager", true)
        begin(c, "Appel…")
        withMic(c) { talk(true); launch { dial(c) } }
    }

    fun answer() {
        val c = call ?: return
        if (c.outgoing || answered) return
        answered = true
        CallRinger.stop()
        withMic(c) { status = "Connexion…"; talk(true); giveUpLater(); launch { pickUp(c) } }
    }

    /** Le micro doit être autorisé avant de parler ; Android exige aussi une notification visible pendant l'appel. */
    private fun withMic(c: Call, ready: () -> Unit) {
        val act = Host.activity ?: return finish("Appel impossible")
        fun go(granted: Boolean) {
            if (call !== c) return
            if (granted) { CallService.start(); ready() } else finish("Autorisez le micro pour appeler.")
        }
        if (ContextCompat.checkSelfPermission(act, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return go(true)
        var launcher: ActivityResultLauncher<String>? = null
        launcher = act.activityResultRegistry.register("strasdrive-call-mic", ActivityResultContracts.RequestPermission()) { granted -> launcher?.unregister(); go(granted) }
        launcher.launch(Manifest.permission.RECORD_AUDIO)
    }

    private suspend fun connect(c: Call, known: List<Json>): CallPeer {
        val servers = known.ifEmpty { api(c.ride, json("action" to "ice")).a("iceServers") }
        if (call !== c) throw NativeError("Appel terminé")
        return CallPeer(servers, { state -> if (call === c) changed(c, state) }, { if (call === c) finish("Appel terminé", tell = false) }).also { peer = it }
    }

    private suspend fun dial(c: Call) {
        try {
            // L'autre téléphone sonne d'abord ; la liaison se prépare pendant ce temps.
            val ready = api(c.ride, json("action" to "start"))
            val id = ready.s("callId")
            if (call !== c) { try { api(c.ride, json("action" to "end", "callId" to id)) } catch (_: Exception) { }; return }
            c.id = id; status = "Ça sonne…"; ringback(true); watch()
            val offer = connect(c, ready.a("iceServers")).offer()
            if (call === c) api(c.ride, json("action" to "offer", "callId" to id, "offer" to offer))
        } catch (e: Exception) { if (call === c && connectedAt == null) finish(e.userMessage()) }
    }

    private suspend fun pickUp(c: Call) {
        try {
            val offer = api(c.ride, json("action" to "state", "callId" to c.id, "wait" to true)).s("offer")
            if (offer.isEmpty()) throw NativeError("Appel terminé")
            val answer = connect(c, emptyList()).answer(offer)
            if (call === c) api(c.ride, json("action" to "answer", "callId" to c.id, "answer" to answer))
        } catch (e: Exception) { if (call === c) finish(e.userMessage()) }
    }

    /** Suit l'appel côté serveur : réponse, refus, fin. */
    private fun watch() {
        val c = call ?: return
        follow?.cancel()
        follow = launch {
            var failures = 0; var first = true
            while (call === c) {
                if (!first) delay(if (connectedAt != null) 10_000 else if (c.outgoing) 700 else 1_500)
                first = false
                if (call !== c) return@launch
                try {
                    val s = api(c.ride, json("action" to "state", "callId" to c.id)); failures = 0
                    if (call !== c) return@launch
                    when (s.s("status")) {
                        "declined" -> return@launch finish("Appel refusé", tell = false)
                        "missed" -> return@launch finish(if (c.outgoing) "Pas de réponse" else "Appel manqué", tell = false)
                        "ended" -> return@launch finish("Appel terminé", tell = false)
                    }
                    if (c.outgoing && !answered && s.present("answer")) {
                        answered = true; ringback(false); status = "Connexion…"; giveUpLater()
                        try { peer?.accept(s.s("answer")) } catch (_: Exception) { if (call === c) finish("Appel impossible, réessayez"); return@launch }
                    }
                } catch (e: CancellationException) { throw e } catch (_: Exception) {
                    if (++failures > 5 && connectedAt == null) return@launch finish("Appel impossible", tell = false)
                }
            }
        }
    }

    private fun giveUpLater() {
        watchdog?.cancel()
        watchdog = launch { delay(25_000); if (active && connectedAt == null) finish("Connexion impossible sur ce réseau") }
    }

    private fun changed(c: Call, state: PeerConnection.PeerConnectionState) {
        when (state) {
            PeerConnection.PeerConnectionState.CONNECTED -> { lostAt = 0L; if (connectedAt == null) { ringback(false); connectedAt = SystemClock.elapsedRealtime() } }
            PeerConnection.PeerConnectionState.DISCONNECTED -> {
                val lost = SystemClock.elapsedRealtime(); lostAt = lost
                launch { delay(12_000); if (lostAt == lost && call === c) finish("Connexion perdue") }
            }
            PeerConnection.PeerConnectionState.FAILED -> finish("Connexion impossible sur ce réseau")
            else -> {}
        }
    }

    fun hangUp() { val c = call ?: return; finish(if (c.outgoing || answered) "Appel terminé" else "Appel refusé") }
    fun toggleMute() { muted = !muted; peer?.mute(muted) }
    fun toggleSpeaker() { speaker = !speaker; route() }

    private fun route() {
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                val loud = audio.availableCommunicationDevices.firstOrNull { it.type == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                if (speaker && loud != null) audio.setCommunicationDevice(loud) else audio.clearCommunicationDevice()
            } else @Suppress("DEPRECATION") { audio.isSpeakerphoneOn = speaker }
        } catch (_: Exception) { }
    }

    /** Mode « conversation » du téléphone : seulement une fois décroché, il étoufferait la sonnerie. */
    private fun talk(on: Boolean) {
        if (!on) { speaker = false; route() }
        try { audio.mode = if (on) AudioManager.MODE_IN_COMMUNICATION else AudioManager.MODE_NORMAL } catch (_: Exception) { }
    }

    private fun ringback(on: Boolean) {
        try { tone?.stopTone(); tone?.release() } catch (_: Exception) { }
        tone = null
        if (on) try { tone = ToneGenerator(AudioManager.STREAM_VOICE_CALL, 60).also { it.startTone(ToneGenerator.TONE_SUP_RINGTONE) } } catch (_: Exception) { }
    }

    private fun finish(text: String, tell: Boolean = true) {
        val c = call ?: return
        call = null; status = text; connectedAt = null
        follow?.cancel(); watchdog?.cancel()
        CallRinger.stop(); ringback(false); talk(false)
        CallService.stop()
        if (c.id.isNotEmpty()) CallNotifications.cancel(Host.app, c.id)
        val old = peer; peer = null
        old?.bye()
        AppScope.launch {
            if (tell && c.id.isNotEmpty()) try { api(c.ride, json("action" to "end", "callId" to c.id)) } catch (_: Exception) { }
            delay(300); old?.close()
        }
        hiding?.cancel()
        hiding = launch {
            delay(2_000)
            if (!active) { hidePanel(); Host.activity?.let { overLock(it, false) } }
        }
    }

    private fun showPanel() {
        if (panel != null) return
        val act = Host.activity ?: return
        if (act.isFinishing || act.isDestroyed) return
        val density = act.resources.displayMetrics.density
        val next = ComponentDialog(act).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(ComposeView(act).apply { setContent { CallPanel() } })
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
        try { next.show(); panel = next } catch (_: Exception) { }
    }

    private fun hidePanel() { try { panel?.dismiss() } catch (_: Exception) { }; panel = null }

    /** L'écran de l'app est recréé ou détruit : le panneau est rattaché au nouvel écran. */
    fun attach() { if (active) { hidePanel(); showPanel() } }
}

@Composable
private fun CallPanel() {
    val c = CallCenter.call
    val waiting = c != null && !c.outgoing && !CallCenter.answered
    val since = CallCenter.connectedAt
    var now by remember { mutableStateOf(SystemClock.elapsedRealtime()) }
    LaunchedEffect(since) { while (since != null) { now = SystemClock.elapsedRealtime(); delay(500) } }
    val shape = RoundedCornerShape(20.dp)
    Row(
        Modifier.fillMaxSize().clip(shape).background(rgb(0x1A1A1D)).border(1.dp, rgb(0x2F2F33), shape).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(CallCenter.name, style = txt(17f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
            val seconds = since?.let { ((now - it) / 1000).coerceAtLeast(0) }
            Text(if (seconds != null) "%02d:%02d".format(seconds / 60, seconds % 60) else CallCenter.status, style = txt(14f, color = Theme.muted), maxLines = 2)
        }
        if (c != null) {
            if (since != null) CallButton(if (CallCenter.muted) Icons.Filled.MicOff else Icons.Filled.Mic, if (CallCenter.muted) "Rétablir le micro" else "Couper le micro", CallCenter.muted) { CallCenter.toggleMute() }
            if (!waiting) CallButton(Icons.AutoMirrored.Filled.VolumeUp, "Haut-parleur", CallCenter.speaker) { CallCenter.toggleSpeaker() }
            Box(Modifier.size(50.dp).clip(CircleShape).background(rgb(0xDC2626)).clickable { CallCenter.hangUp() }, contentAlignment = Alignment.Center) { Icon(Icons.Filled.CallEnd, if (waiting) "Refuser" else "Raccrocher", tint = androidx.compose.ui.graphics.Color.White) }
            if (waiting) Box(Modifier.size(50.dp).clip(CircleShape).background(rgb(0x16A34A)).clickable { CallCenter.answer() }, contentAlignment = Alignment.Center) { Icon(Icons.Filled.Call, "Répondre", tint = androidx.compose.ui.graphics.Color.White) }
        }
    }
}

@Composable
private fun CallButton(icon: ImageVector, label: String, on: Boolean, tap: () -> Unit) = Box(
    Modifier.size(46.dp).clip(CircleShape).background(if (on) androidx.compose.ui.graphics.Color.White else rgb(0x2A2A2F)).clickable(onClick = tap), contentAlignment = Alignment.Center,
) { Icon(icon, label, tint = if (on) androidx.compose.ui.graphics.Color.Black else androidx.compose.ui.graphics.Color.White) }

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
