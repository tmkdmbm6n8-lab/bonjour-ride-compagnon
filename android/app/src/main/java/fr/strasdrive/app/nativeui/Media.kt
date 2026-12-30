package fr.strasdrive.app.nativeui

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PauseCircle
import androidx.compose.material.icons.filled.Photo
import androidx.compose.material.icons.filled.PlayCircle
import androidx.compose.material.icons.filled.ReportProblem
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File

// MARK: Chat (texte, photos, messages vocaux)

@Composable
fun ChatSheet(rideId: String, me: String, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = Host.app
    var messages by remember { mutableStateOf(listOf<Json>()) }
    var text by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    val voice = remember { VoiceRecorder() }
    val listState = rememberLazyListState()

    LaunchedEffect(rideId) {
        while (isActive) {
            try { messages = NativeAPI.call("GET", "/rides/$rideId/messages").a("messages") } catch (_: Exception) { }
            delay(2500)
        }
    }
    LaunchedEffect(messages.size) { if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex) }
    DisposableEffect(Unit) { onDispose { voice.cancel() } }

    fun upload(mime: String, data: ByteArray, duration: Double? = null) {
        scope.launch {
            try {
                val body = json("mime" to mime, "data" to Base64.encodeToString(data, Base64.NO_WRAP))
                if (duration != null) body.put("duration", duration)
                NativeAPI.call("POST", "/rides/$rideId/attachment", body)
            } catch (e: Exception) { error = e.userMessage() }
        }
    }

    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) scope.launch {
            val data = withContext(Dispatchers.IO) { compressImage(uri) }
            if (data != null) upload("image/jpeg", data) else error = "Photo illisible."
        }
    }
    val askMic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) voice.start() else error = "Autorisez le micro pour envoyer un message vocal."
    }

    var notice by remember { mutableStateOf("") }
    fun moderate(action: String, body: Json, done: String) {
        error = ""; notice = ""
        scope.launch { try { NativeAPI.call("POST", "/rides/$rideId/$action", body); notice = done } catch (e: Exception) { error = e.userMessage() } }
    }
    fun report(id: String) {
        val act = Host.activity ?: return
        android.app.AlertDialog.Builder(act, android.R.style.Theme_DeviceDefault_Dialog_Alert).setTitle("Message déplacé ou menaçant ?")
            .setItems(arrayOf("Signaler ce message", if (me == "rider") "Bloquer ce chauffeur" else "Bloquer ce client")) { _, which ->
                if (which == 0) moderate("report-message", json("messageId" to id), "Signalement envoyé à StrasDrive.")
                else moderate("block", json(), "Personne bloquée pour vos prochaines courses.")
            }.setNegativeButton("Annuler", null).show()
    }

    fun sendVoice() {
        if (!voice.recording) return
        val result = voice.stop()
        if (result == null) error = "Enregistrement trop long ou vide." else upload("audio/mp4", result.first, result.second)
    }
    LaunchedEffect(voice.full) { if (voice.full) sendVoice() }

    FullSheet(onDismiss, title = "Messages") {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.padding(horizontal = 14.dp, vertical = 6.dp)) { GoldButton("Appeler", filled = false, enabled = !CallCenter.active) { CallCenter.start(rideId, me) } }
            LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 14.dp), state = listState, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                itemsIndexed(messages) { _, m ->
                    val mine = m.s("from") == me
                    val kind = m.s("type")
                    Row(Modifier.fillMaxWidth()) {
                        if (mine) Spacer(Modifier.weight(1f))
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (kind == "image" || kind == "audio") ChatMediaView(rideId, m, mine)
                        else Text(
                            if (kind == "location") "📍 Position partagée" else m.s("text"),
                            style = txt(15f, color = if (mine) Color.Black else Color.White),
                            modifier = Modifier.widthIn(max = 280.dp).clip(RoundedCornerShape(14.dp)).background(if (mine) Theme.accent else Theme.card).padding(10.dp),
                        )
                        if (!mine && m.s("id").isNotEmpty()) Text("Signaler", style = txt(12f, color = Theme.muted), modifier = Modifier.clickable { report(m.s("id")) }.padding(horizontal = 4.dp, vertical = 2.dp))
                        }
                        if (!mine) Spacer(Modifier.weight(1f))
                    }
                }
            }
            Box(Modifier.padding(horizontal = 14.dp)) { ErrorText(error); OkText(notice) }
            if (voice.recording) VoiceBar(voice, Modifier.padding(12.dp), onCancel = { voice.cancel() }, onSend = { sendVoice() })
            else Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Filled.Photo, "Photo", tint = Theme.accent, modifier = Modifier.clip(CircleShape).clickable {
                    pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                }.padding(10.dp))
                Icon(Icons.Filled.Mic, "Enregistrer un vocal", tint = Theme.accent, modifier = Modifier.clip(CircleShape).clickable {
                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) voice.start()
                    else askMic.launch(Manifest.permission.RECORD_AUDIO)
                }.padding(10.dp))
                BasicTextField(
                    value = text, onValueChange = { text = it }, textStyle = txt(15f), cursorBrush = SolidColor(Theme.accent),
                    modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(Theme.card).padding(12.dp),
                    decorationBox = { inner -> Box { if (text.isEmpty()) Text("Votre message", style = txt(15f, color = Theme.muted)); inner() } },
                )
                val canSend = text.trim().isNotEmpty()
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(if (canSend) Theme.accent else Theme.raised).clickable(enabled = canSend) {
                        val t = text.trim(); text = ""
                        scope.launch {
                            try {
                                NativeAPI.call("POST", "/rides/$rideId/messages", json("text" to t))
                                messages = NativeAPI.call("GET", "/rides/$rideId/messages").a("messages")
                            } catch (e: Exception) { error = e.userMessage() }
                        }
                    },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.AutoMirrored.Filled.Send, "Envoyer", tint = Color.Black, modifier = Modifier.size(20.dp)) }
            }
        }
    }
}

/** Photo réduite à 1600 px (côté le plus long), JPEG qualité 70 %, comme sur l'iPhone. */
fun compressImage(uri: Uri): ByteArray? = try {
    val resolver = Host.app.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    var sample = 1
    while (bounds.outWidth / (sample * 2) >= 1600 || bounds.outHeight / (sample * 2) >= 1600) sample *= 2
    val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
    decoded?.let { b ->
        val longest = maxOf(b.width, b.height)
        val scaled = if (longest > 1600) {
            val ratio = 1600f / longest
            Bitmap.createScaledBitmap(b, (b.width * ratio).toInt(), (b.height * ratio).toInt(), true)
        } else b
        ByteArrayOutputStream().use { out -> scaled.compress(Bitmap.CompressFormat.JPEG, 70, out); out.toByteArray() }
    }
} catch (_: Exception) { null }

@Composable
fun ChatMediaView(rideId: String, message: Json, mine: Boolean) {
    var url by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    val audio = remember { AudioPlayback() }
    LaunchedEffect(message.s("id")) {
        val res = try { NativeAPI.call("GET", "/rides/$rideId/media?messageId=${message.s("id")}") } catch (_: Exception) { null }
        val u = res?.s("url") ?: ""
        if (u.isNotEmpty()) url = u else failed = true
    }
    DisposableEffect(Unit) { onDispose { audio.release() } }
    Box(Modifier.clip(RoundedCornerShape(14.dp)).background(if (mine) Theme.accent else Theme.card).padding(10.dp)) {
        if (message.s("type") == "image") {
            if (url != null) RemoteImage(url, Modifier.widthIn(max = 220.dp).heightIn(max = 260.dp))
            else Text(if (failed) "Photo indisponible" else "Chargement…", style = txt(14f, color = Theme.muted))
        } else {
            Row(
                Modifier.clickable(enabled = url != null) { audio.toggle(url) },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                val tint = if (mine) Color.Black else Color.White
                Icon(if (audio.playing) Icons.Filled.PauseCircle else Icons.Filled.PlayCircle, null, tint = tint, modifier = Modifier.size(28.dp))
                Text("Message vocal · ${message.d("duration").toInt()} s", style = txt(15f, color = tint))
            }
        }
    }
}

class AudioPlayback {
    var playing by mutableStateOf(false)
    private var player: MediaPlayer? = null

    fun toggle(url: String?) {
        if (playing) { player?.pause(); playing = false; return }
        if (url == null) return
        release()
        try {
            player = MediaPlayer().apply {
                setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                setDataSource(url)
                setOnPreparedListener { it.start(); playing = true }
                setOnCompletionListener { playing = false }
                setOnErrorListener { _, _, _ -> playing = false; true }
                prepareAsync()
            }
        } catch (_: Exception) { playing = false }
    }

    fun release() {
        try { player?.release() } catch (_: Exception) { }
        player = null
        playing = false
    }
}

class VoiceRecorder {
    var recording by mutableStateOf(false)
    /** Passe à vrai au bout d'une minute : le vocal part tout seul. */
    var full by mutableStateOf(false)
    /** Volume de la voix, de 0 à 1, un point toutes les 55 ms. */
    val levels = ArrayDeque<Float>()
    var lastLevel = 0L
        private set
    private var loud = 0f
    private var recorder: MediaRecorder? = null
    var startedAt = 0L
        private set
    private val file = File(Host.app.cacheDir, "vocal.m4a")

    fun start() {
        try {
            file.delete()
            val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(Host.app) else @Suppress("DEPRECATION") MediaRecorder()
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioSamplingRate(22050)
            r.setAudioChannels(1)
            r.setAudioEncodingBitRate(32000)
            r.setMaxDuration(61_000)
            r.setOutputFile(file.absolutePath)
            r.prepare()
            r.start()
            recorder = r
            startedAt = System.currentTimeMillis()
            levels.clear(); loud = 0f; lastLevel = System.nanoTime(); full = false
            recording = true
        } catch (_: Exception) { cancel() }
    }

    fun measure() {
        val sound = try { recorder?.maxAmplitude ?: 0 } catch (_: Exception) { 0 }
        val decibels = 20 * kotlin.math.log10(maxOf(1, sound) / 32767f)
        loud = maxOf(((decibels + 42f) / 38f).coerceIn(0f, 1f), loud * 0.7f)
        levels.addLast(loud)
        while (levels.size > 200) levels.removeFirst()
        lastLevel = System.nanoTime()
        if (System.currentTimeMillis() - startedAt >= 59_500) full = true
    }

    /** Arrête l'enregistrement et renvoie (données, durée en secondes). */
    fun stop(): Pair<ByteArray, Double>? {
        val r = recorder ?: return null
        recording = false
        recorder = null
        try { r.stop() } catch (_: Exception) { }
        r.release()
        val duration = maxOf(1.0, minOf(60.0, (System.currentTimeMillis() - startedAt) / 1000.0))
        val data = try { file.readBytes() } catch (_: Exception) { return null }
        if (data.isEmpty() || data.size > 1_000_000) return null
        return data to Math.round(duration).toDouble()
    }

    fun cancel() {
        try { recorder?.release() } catch (_: Exception) { }
        recorder = null
        recording = false
    }
}

private const val WAVE_MS = 55L

/** Vocal en cours : supprimer, ondes qui suivent la voix, durée, envoyer. */
@Composable
private fun VoiceBar(voice: VoiceRecorder, modifier: Modifier, onCancel: () -> Unit, onSend: () -> Unit) {
    var frame by remember { mutableStateOf(System.nanoTime()) }
    LaunchedEffect(voice) { while (isActive) { delay(WAVE_MS); voice.measure() } }
    LaunchedEffect(voice) { while (isActive) androidx.compose.runtime.withFrameNanos { frame = System.nanoTime() } }
    val shape = RoundedCornerShape(30.dp)
    Row(
        modifier.fillMaxWidth().clip(shape).background(rgb(0x1A1A1D)).border(1.dp, rgb(0x2F2F33), shape).padding(6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(rgb(0x2A2A2F)).clickable(onClick = onCancel), contentAlignment = Alignment.Center) { Icon(Icons.Filled.Close, "Supprimer le vocal", tint = Color.White, modifier = Modifier.size(20.dp)) }
        androidx.compose.foundation.Canvas(Modifier.weight(1f).height(34.dp)) {
            val step = 5.dp.toPx(); val bar = 3.dp.toPx(); val edge = 28.dp.toPx()
            val slide = ((frame - voice.lastLevel) / 1e6f / WAVE_MS).coerceIn(0f, 1f) * step
            for (i in 0..(size.width / step).toInt() + 1) {
                val x = size.width - i * step - slide
                val level = voice.levels.getOrNull(voice.levels.size - 1 - i)
                val tall = maxOf(bar, (level ?: 0f) * size.height * (if (i == 0) slide / step else 1f))
                // Le bord gauche s'efface ; avant le premier mot, de simples points.
                val alpha = (x / edge).coerceIn(0f, 1f) * (if (level == null) 0.3f else 1f)
                drawRoundRect(Color.White.copy(alpha = alpha), androidx.compose.ui.geometry.Offset(x, (size.height - tall) / 2), androidx.compose.ui.geometry.Size(bar, tall), androidx.compose.ui.geometry.CornerRadius(bar / 2))
            }
        }
        val seconds = ((frame / 1_000_000_000L).let { System.currentTimeMillis() - voice.startedAt } / 1000).toInt().coerceIn(0, 60)
        Text("%d:%02d".format(seconds / 60, seconds % 60), style = txt(14f, FontWeight.SemiBold))
        Box(Modifier.size(40.dp).clip(CircleShape).background(Color.White).clickable(onClick = onSend), contentAlignment = Alignment.Center) { Icon(Icons.Filled.ArrowUpward, "Envoyer le vocal", tint = Color.Black, modifier = Modifier.size(20.dp)) }
    }
}

// MARK: Scanner de QR code (chauffeur favori)

@Composable
fun ScanFavoriteView() {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var claim by remember { mutableStateOf<Json?>(null) }
    var message by remember { mutableStateOf("") }
    var needsConfirm by remember { mutableStateOf(false) }
    var working by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf(false) }

    fun token(raw: String): String? {
        val uri = try { Uri.parse(raw) } catch (_: Exception) { return null }
        if (uri.host != "strasdrive.fr" || uri.path != "/join") return null
        val fragment = uri.encodedFragment ?: return null
        for (part in fragment.split("&")) if (part.startsWith("invite=")) {
            val value = Uri.decode(part.removePrefix("invite="))
            if (value.length == 43) return value
        }
        return null
    }

    val scanner = rememberLauncherForActivityResult(ScanContract()) { result ->
        val raw = result.contents ?: return@rememberLauncherForActivityResult
        val t = token(raw)
        if (t == null) { message = "Ce QR code ne provient pas de StrasDrive."; return@rememberLauncherForActivityResult }
        scope.launch {
            try { claim = NativeAPI.call("POST", "/private-clients/scan", json("token" to t)) } catch (e: Exception) { message = e.userMessage() }
        }
    }
    fun scan() {
        scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("Scannez le QR code de votre chauffeur").setBeepEnabled(false).setOrientationLocked(false))
    }
    LaunchedEffect(Unit) { scan() }

    Screen("Scanner un chauffeur") {
        val c = claim
        when {
            done -> {
                Text("Chauffeur ajouté en favori", style = txt(22f, FontWeight.Bold, Theme.ok))
                GoldButton("Terminer") { nav.pop() }
            }
            c != null -> {
                Text(c.o("driver").s("name", "Votre chauffeur"), style = txt(24f, FontWeight.Bold))
                Text(
                    if (needsConfirm) "Vous avez déjà un chauffeur favori. Le remplacer par celui-ci ?"
                    else "Il verra votre prénom dans sa liste de clients privés. Vous pourrez le retirer à tout moment.",
                    style = txt(15f, color = Theme.muted),
                )
                ErrorText(message)
                GoldButton(if (needsConfirm) "Remplacer" else "Ajouter en favori", loading = working) {
                    working = true; message = ""
                    scope.launch {
                        try {
                            val res = NativeAPI.call("POST", "/private-clients/redeem", json("claimToken" to c.s("claimToken"), "confirmReplacement" to needsConfirm))
                            when {
                                res.b("requiresConfirmation") -> needsConfirm = true
                                res.b("ok") || res.has("ok") -> done = true
                                else -> message = res.s("error", "Impossible d’ajouter ce chauffeur")
                            }
                        } catch (e: Exception) { message = e.userMessage() }
                        working = false
                    }
                }
            }
            else -> {
                Text(message.ifEmpty { "Scannez le QR code de votre chauffeur" }, style = txt(15f, color = Theme.muted))
                GoldButton("Ouvrir l’appareil photo", icon = Icons.Filled.CameraAlt) { message = ""; scan() }
            }
        }
    }
}

// MARK: Alertes routières (chauffeur)

@Composable
fun RoadAlertsView() {
    val scope = rememberCoroutineScope()
    var alerts by remember { mutableStateOf(listOf<Json>()) }
    var message by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    val here = NativeLocation.last

    suspend fun load() {
        val h = NativeLocation.last ?: return
        try { alerts = NativeAPI.call("GET", "/drivers/me/road-alerts?lat=${h.latitude}&lng=${h.longitude}").a("alerts") } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(Unit) { NativeLocation.start(background = false) }
    LaunchedEffect(here != null) { load() }

    fun report(kind: String) {
        val h = NativeLocation.last ?: run { error = "Position GPS indisponible."; return }
        error = ""; message = ""
        scope.launch {
            try {
                val res = NativeAPI.call("POST", "/drivers/me/road-alerts", json("kind" to kind, "lat" to h.latitude, "lng" to h.longitude))
                message = if (res.b("merged")) "Signalement confirmé." else "Signalement envoyé, merci !"
                alerts = res.a("alerts")
            } catch (e: Exception) { error = e.userMessage() }
        }
    }

    Screen("Alertes routières") {
        ErrorText(error)
        OkText(message)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            GoldButton("Police", Modifier.weight(1f), icon = Icons.Filled.ReportProblem) { report("police") }
            GoldButton("Radar", Modifier.weight(1f), filled = false, icon = Icons.Filled.CameraAlt) { report("radar") }
        }
        if (alerts.isEmpty()) Text("Aucune alerte à proximité.", style = txt(15f, color = Theme.muted))
        for (a in alerts) {
            SdCard {
                Row {
                    Text(if (a.s("kind") == "radar") "Radar" else "Contrôle de police", style = txt(16f, FontWeight.Bold))
                    Spacer(Modifier.weight(1f))
                    if (a.present("lat")) NativeLocation.distance(a.d("lat"), a.d("lng"))?.let { Text(kmLabel(it), style = txt(15f, color = Theme.accent)) }
                }
                val id = a.s("id")
                if (a.s("kind") == "police" && id.isNotEmpty() && !id.startsWith("osm")) {
                    Gap(8)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        GoldButton("Toujours là", Modifier.weight(1f), filled = false) {
                            scope.launch { try { NativeAPI.call("POST", "/drivers/me/road-alerts/$id/vote", json("present" to true)); load() } catch (e: Exception) { error = e.userMessage() } }
                        }
                        GoldButton("Plus là", Modifier.weight(1f), filled = false, danger = true) {
                            scope.launch { try { NativeAPI.call("POST", "/drivers/me/road-alerts/$id/vote", json("present" to false)); load() } catch (e: Exception) { error = e.userMessage() } }
                        }
                    }
                }
            }
        }
    }
}
