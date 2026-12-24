package fr.strasdrive.app.nativeui

import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.width
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.mutableIntStateOf
import kotlinx.coroutines.delay
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.draw.rotate
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.border
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.unit.sp
import android.graphics.Bitmap
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import java.io.File
import java.io.IOException
import java.util.Locale

// MARK: Documents

data class DocSpec(val type: String, val label: String, val date: String?, val numberLabel: String?)

val driverDocSpecs = listOf(
    DocSpec("identity", "Pièce d’identité", "expiry", null),
    DocSpec("driving_license", "Permis de conduire B", "expiry", null),
    DocSpec("vtc_card", "Carte professionnelle VTC", "expiry", "Numéro de carte"),
    DocSpec("company", "Immatriculation de l’entreprise", "issued", "Numéro SIRET"),
    DocSpec("vtc_register", "Inscription au registre VTC", "expiry", "Numéro d’inscription"),
    DocSpec("vehicle_registration", "Carte grise du véhicule", null, null),
    DocSpec("vehicle_insurance", "Assurance transport de personnes", "expiry", null),
    DocSpec("rc_pro", "Responsabilité civile professionnelle", "expiry", null),
    DocSpec("vtc_sticker", "Signalétique VTC (macaron)", null, null),
    DocSpec("urssaf", "Attestation de vigilance URSSAF", "issued", null),
    DocSpec("technical_inspection", "Contrôle technique", "expiry", null),
)

/** Envoi direct vers le stockage de fichiers, avec la session de l'utilisateur. */
object StorageUpload {
    private const val BASE = "https://c--8f236c42-e7ef-4299-af54-7ffbb54f968a-prod.lovable.cloud"
    private const val KEY = "sb_publishable_1A4l23vsgMi8WjCECHvpgQ_MTtAX0zh"

    suspend fun put(bucket: String, path: String, data: ByteArray, mime: String) = withContext(Dispatchers.IO) {
        val token = NativeAPI.validAccessToken() ?: throw NativeError("Votre session a expiré : reconnectez-vous", "SESSION_EXPIRED")
        val req = Request.Builder().url("$BASE/storage/v1/object/$bucket/$path")
            .header("apikey", KEY).header("Authorization", "Bearer $token")
            .post(data.toRequestBody(mime.toMediaType())).build()
        val ok = try { Http.client.newCall(req).execute().use { it.isSuccessful } } catch (_: IOException) {
            throw NativeError("Connexion indisponible. Vérifiez votre réseau.", "OFFLINE")
        }
        if (!ok) throw NativeError("Envoi du fichier impossible, réessayez.")
    }

    suspend fun remove(bucket: String, path: String) = withContext(Dispatchers.IO) {
        val token = NativeAPI.validAccessToken() ?: return@withContext
        val req = Request.Builder().url("$BASE/storage/v1/object/$bucket/$path").header("apikey", KEY).header("Authorization", "Bearer $token").delete().build()
        try { Http.client.newCall(req).execute().close() } catch (_: IOException) { }
    }
}

// MARK: Clients privés

/** Onglet Clients du site : « Votre clientèle privée », bouton QR (aperçu 5 s, luminosité max), liste avec Infos. */
@Composable
fun PrivateClientsView() {
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var qrLink by remember { mutableStateOf("") }
    var qrError by remember { mutableStateOf("") }
    var qrAttempt by remember { mutableIntStateOf(0) }
    var preview by remember { mutableStateOf(false) }
    var expanded by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf<String?>(null) }
    var actionError by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf<Pair<Json, String>?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    OnSaved("/drivers/me/gold") { reload++ }
    LaunchedEffect(reload) {
        while (true) {
            try { data = NativeAPI.call("GET", "/drivers/me/private-clients"); error = "" } catch (e: Exception) { error = e.userMessage() }
            delay(15_000)
        }
    }
    val goldActive = data?.o("gold")?.b("active") == true && error.isEmpty()
    LaunchedEffect(goldActive, qrAttempt) {
        qrLink = ""; qrError = ""
        if (!goldActive) return@LaunchedEffect
        try {
            val res = NativeAPI.call("POST", "/drivers/me/private-clients/qr", Json())
            if (res.s("token").isEmpty()) throw NativeError(res.s("error", "Impossible de charger le QR code."))
            qrLink = "https://strasdrive.fr/join#invite=${res.s("token")}"
        } catch (e: Exception) { qrError = e.userMessage() }
    }
    val qrImage = remember(qrLink) { if (qrLink.isEmpty()) null else qrBitmap(qrLink) }
    val canPreview = goldActive && qrImage != null
    DriverTab("Clients") {
        ErrorText(actionError)
        val clients = data?.a("clients")
        if (error.isNotEmpty()) { ErrorText(error); RpSmall("Réessayer") { reload++ } }
        else if (clients == null) LoadingBox()
        else {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                if (goldActive) Column(Modifier.width(62.dp).alpha(if (canPreview) 1f else 0.5f).clickable(enabled = canPreview) { preview = true }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.size(62.dp).clip(CircleShape).background(Theme.raised), contentAlignment = Alignment.Center) {
                        androidx.compose.foundation.Canvas(Modifier.fillMaxSize()) {
                            drawCircle(rgb(0x6F737C), size.minDimension / 2 - 1.dp.toPx(), style = androidx.compose.ui.graphics.drawscope.Stroke(2.dp.toPx(), pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx()))))
                        }
                        Icon(Lucide.QrCode, null, tint = Color.White, modifier = Modifier.size(22.dp))
                    }
                    Text("Inviter", style = txt(12f))
                }
                for (c in clients) Column(Modifier.width(62.dp).alpha(if (c.b("blocked")) 0.5f else 1f).clickable { expanded = c.s("id") }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.size(62.dp).border(2.dp, if (c.b("blocked")) rgb(0x3A3A40) else Color.White, CircleShape), contentAlignment = Alignment.Center) { Avatar(c.s("name"), c.s("avatar"), 52) }
                    Text(c.s("name", "Client").substringBefore(" "), style = txt(12f), maxLines = 1)
                }
            }
            if (clients.isEmpty()) RpHero(Lucide.Users, "Aucun client pour le moment", if (goldActive) "Faites scanner votre QR code : le client vous retrouve en favori." else "Vos clients favoris arrivent ici.") {}
            val activity = data?.a("activity") ?: emptyList()
            for ((title, items) in listOf("Aujourd’hui" to activity.filter { it.b("today") }, "Cette semaine" to activity.filter { !it.b("today") })) if (items.isNotEmpty()) {
                RpTitle(title)
                RpBox {
                    items.forEachIndexed { i, item ->
                        if (i > 0) RpLine()
                        Row(Modifier.fillMaxWidth().clickable { expanded = item.s("clientId") }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Box {
                                Avatar(item.s("name"), item.s("avatar"), 44)
                                Box(Modifier.align(Alignment.BottomEnd).offset(4.dp, 3.dp).size(21.dp).clip(CircleShape).background(Color.White), contentAlignment = Alignment.Center) {
                                    Icon(when (item.s("kind")) { "favorite" -> Lucide.Heart; "booking" -> Lucide.CalendarDays; else -> Lucide.Car }, null, tint = Color.Black, modifier = Modifier.size(12.dp))
                                }
                            }
                            RpText(item.s("name") + " " + item.s("title"), item.s("detail"), Modifier.weight(1f))
                            Text(item.s("when"), style = txt(13f, color = Theme.muted))
                        }
                    }
                }
            }
            if (activity.isEmpty() && clients.isNotEmpty()) RpNote("Rien de nouveau cette semaine.")
        }
        ErrorText(qrError)
        if (error.isEmpty() && data?.present("gold") == true && !goldActive) RpNote("Le QR code pour inviter vos clients est disponible avec StrasDrive Gold.")
    }
    data?.a("clients")?.firstOrNull { it.s("id") == expanded }?.let { c ->
        RpSheet(c.s("name", "Client"), { expanded = null }) {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Avatar(c.s("name"), c.s("avatar"), 84)
                Text("Client depuis le ${isoFormat(c.s("since"), "d MMMM yyyy")}" + if (c.b("blocked")) " · Bloqué" else "", style = txt(14f, color = Theme.muted))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                val together = c.i("completedTogether")
                for ((value, label) in listOf("$together" to (if (together > 1) "courses ensemble" else "course ensemble"), isoFormat(c.s("lastRideAt"), "d MMM").ifEmpty { "—" } to "dernière course"))
                    Column(Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(Theme.raised).padding(vertical = 13.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(value, style = txt(21f, FontWeight.Bold)); Text(label, style = txt(13f, color = Theme.muted))
                    }
            }
            RpButton(if (c.b("blocked")) "Débloquer" else "Bloquer", white = false, busy = busy == c.s("id")) { confirm = c to "block" }
            RpButton("Retirer de mes clients", white = false, tint = Theme.danger, busy = busy == c.s("id")) { confirm = c to "remove" }
        }
    }
    confirm?.let { (c, action) ->
        val label = if (action == "remove") "retirer de vos clients privés" else if (c.b("blocked")) "débloquer" else "bloquer"
        ConfirmDialog("Voulez-vous $label ${c.s("name").ifEmpty { "ce client" }} ?", null, "Confirmer", onConfirm = {
            confirm = null; busy = c.s("id"); actionError = ""
            scope.launch {
                try {
                    val path = "/drivers/me/private-clients/${enc(c.s("id"))}"
                    if (action == "remove") NativeAPI.call("DELETE", path) else NativeAPI.call("POST", path, json("blocked" to !c.b("blocked")))
                    data = NativeAPI.call("GET", "/drivers/me/private-clients")
                } catch (e: Exception) { actionError = e.userMessage() }
                busy = null
            }
        }, onDismiss = { confirm = null })
    }
    if (preview && qrImage != null) QrPreview(qrImage) { preview = false }
}

/** Aperçu plein écran du QR (5 s, luminosité au maximum, fermé au toucher). */
@Composable
private fun QrPreview(image: Bitmap, onClose: () -> Unit) {
    LaunchedEffect(Unit) { delay(5000); onClose() }
    androidx.compose.runtime.DisposableEffect(Unit) {
        val window = Host.activity?.window
        val before = window?.attributes?.screenBrightness
        window?.let { w -> w.attributes = w.attributes.apply { screenBrightness = 1f } }
        onDispose { window?.let { w -> w.attributes = w.attributes.apply { screenBrightness = before ?: -1f } } }
    }
    androidx.compose.ui.window.Dialog(onDismissRequest = onClose, properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.9f)).clickable(onClick = onClose), contentAlignment = Alignment.Center) {
            Image(image.asImageBitmap(), "QR code à scanner par votre client", contentScale = ContentScale.Fit, filterQuality = FilterQuality.None,
                modifier = Modifier.widthIn(max = 340.dp).fillMaxWidth().padding(24.dp).clip(RoundedCornerShape(16.dp)).background(Color.White))
        }
    }
}

// MARK: Demande à venir (arrivées gares / aéroport)

/** Onglet Trafic du site (StrasDrive Gold) : aéroport / gare, arrivées / départs, changements d'horaires, favoris. */
@Composable
fun DiscoverView() {
    val nav = LocalNav.current
    var gold by remember { mutableStateOf<Boolean?>(null) }
    var goldError by remember { mutableStateOf("") }
    var goldTry by remember { mutableIntStateOf(0) }
    OnSaved("/drivers/me/gold") { goldTry++ }
    LaunchedEffect(goldTry) {
        goldError = ""
        try { gold = NativeAPI.call("GET", "/drivers/me/gold").o("gold").b("active") } catch (e: Exception) { goldError = e.userMessage() }
    }
    val page = Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState())
        .padding(start = 18.dp, end = 18.dp, top = 24.dp, bottom = 24.dp)
    when {
        goldError.isNotEmpty() -> Column(page, verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("Trafic", style = txt(30f, FontWeight.Bold, Color.White)); ErrorText(goldError); GoldButton("Réessayer", filled = false, fill = false) { goldTry++ }
        }
        gold == null -> Box(Modifier.fillMaxSize().background(rgb(0x000000))) { LoadingBox() }
        gold == false -> Column(page, verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("Trafic", style = txt(30f, FontWeight.Bold, Color.White))
            Text("Les arrivées en gare et à l’aéroport sont incluses dans StrasDrive Gold.", style = txt(15f))
            GoldButton("Découvrir SDGold") { nav.push { GoldView() } }
        }
        else -> TrafficPage()
    }
}

private fun planned(item: Json) = item.s("status") == "scheduled" || item.s("statusText") in listOf("", "Prévu", "Statut non publié")
private fun statusLabel(item: Json) = if (planned(item)) "Prévu" else item.s("statusText")

private fun statusColor(item: Json) = when { item.s("status") == "cancelled" -> rgb(0xFF5C5C); item.s("status") == "delayed" -> rgb(0xE9A23B); planned(item) -> rgb(0xA4A9B4); else -> rgb(0x3FBF87) }

/** Un vol ou un train : départ, arrivée, heure, voie ou porte. La même fiche pour le chauffeur et le client. */
@Composable
fun TransportCard(item: Json, notes: List<String> = emptyList(), onClick: (() -> Unit)? = null, corner: (@Composable () -> Unit)? = null, bottom: (@Composable () -> Unit)? = null) {
    val clock = { iso: String -> isoFormat(iso, "HH:mm") }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(rgb(0x141416)).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).then(if (onClick == null) Modifier else Modifier.clickable(onClick = onClick)).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(38.dp).clip(RoundedCornerShape(11.dp)).background(Color.White.copy(alpha = 0.1f)), contentAlignment = Alignment.Center) {
                Icon(if (item.s("kind") == "flight") Lucide.Plane else Lucide.TrainFront, null, tint = Color.White, modifier = Modifier.size(20.dp))
            }
            Text(remember(item) { listOf(item.s("carrier"), if (item.s("kind") == "flight" && item.s("carrier").isNotEmpty()) item.s("number").replace(Regex("^[A-Z0-9]{2}\\s*(?=\\d)"), "") else item.s("number")).filter { it.isNotEmpty() }.joinToString(" ") },
                style = txt(15.5f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(statusLabel(item), style = txt(12f, FontWeight.SemiBold, statusColor(item)), maxLines = 1,
                modifier = Modifier.clip(CircleShape).background(statusColor(item).copy(alpha = 0.13f)).padding(horizontal = 10.dp, vertical = 5.dp))
            corner?.invoke()
        }
        Box(Modifier.padding(top = 12.dp, bottom = 6.dp).fillMaxWidth().height(1.dp).background(rgb(0x242428)))
        Box {
            if (item.s("kind") != "flight") Box(Modifier.matchParentSize().padding(start = 4.dp, top = 28.dp, bottom = 28.dp)) { Box(Modifier.width(2.dp).fillMaxHeight().background(rgb(0x3A3A40))) }
            Column { TrainEnd(item, clock, true); if (item.s("kind") == "flight") FlightLine(item); TrainEnd(item, clock, false) }
        }
        for (note in notes) Text(note, style = txt(12.5f, FontWeight.SemiBold, rgb(0xE9A23B)), modifier = Modifier.padding(top = 4.dp))
        if (bottom != null) { Spacer(Modifier.height(12.dp)); bottom() }
    }
}

/** L'avion glisse du départ jusqu'à sa place à l'ouverture, puis avance avec le temps. Même calcul que le site. */
@Composable
private fun FlightLine(item: Json) {
    val here = parseIso(item.s("actual").ifEmpty { item.s("estimated").ifEmpty { item.s("scheduled") } })?.time ?: System.currentTimeMillis()
    val duration = (if (item.d("durationMinutes") > 0) item.d("durationMinutes") else 110.0) * 60_000
    val left = here - System.currentTimeMillis()
    val minutes = maxOf(1L, Math.round(left / 60_000.0))
    val wait = if (minutes < 60) "$minutes min" else "${minutes / 60} h ${"%02d".format(minutes % 60)}"
    val (at, text) = when {
        item.s("status") == "cancelled" -> null to "Ce vol est annulé"
        item.s("direction") == "departure" -> if (left > 0) 0f to "Décolle dans $wait" else minOf(1.0, -left / duration).toFloat() to "En vol"
        left <= 0 || item.s("status") == "completed" -> 1f to "Atterri"
        left > duration -> 0f to "Pas encore parti"
        else -> (1 - left / duration).toFloat() to "Atterrit dans $wait"
    }
    val shown = remember(item.s("id")) { androidx.compose.animation.core.Animatable(0f) }
    LaunchedEffect(at) { shown.animateTo(at ?: 0f, androidx.compose.animation.core.tween(1600)) }
    Column(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
        androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth().height(24.dp), contentAlignment = Alignment.CenterStart) {
            Box(Modifier.fillMaxWidth().height(3.dp).clip(CircleShape).background(rgb(0x2F2F33)))
            if (at != null) {
                Box(Modifier.width(maxWidth * shown.value).height(3.dp).clip(CircleShape).background(Color.White))
                Box(Modifier.offset(x = (maxWidth - 28.dp) * shown.value).size(28.dp, 24.dp).background(rgb(0x141416)), contentAlignment = Alignment.Center) {
                    Icon(Lucide.Plane, null, tint = Color.White, modifier = Modifier.size(20.dp).rotate(45f))
                }
            }
        }
        Text(text, style = txt(13f, color = if (at == null) rgb(0xFF5C5C) else Color.White))
    }
}

@Composable
private fun TrainEnd(item: Json, clock: (String) -> String, from: Boolean) {
    val here = from == (item.s("direction") == "departure") // cette ligne est Strasbourg
    val late = here && item.s("status") != "cancelled" && item.s("estimated").isNotEmpty() && item.s("estimated") != item.s("scheduled")
    val flight = item.s("kind") == "flight"
    val voie = if (flight) item.s("gate") else if (here) item.s("platform") else item.s("otherPlatform")
    val on = here && voie.isNotEmpty()
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(10.dp).clip(if (from) CircleShape else RoundedCornerShape(2.dp)).background(if (from) rgb(0x3FBF87) else rgb(0xFF5C5C)))
        Column(Modifier.weight(1f)) {
            Text(if (from) "Départ" else "Arrivée", style = txt(11.5f, color = rgb(0xA4A9B4)))
            Text(if (here) "Strasbourg" else item.s("city").ifEmpty { "—" }, style = txt(15.5f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (here) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (late) Text(clock(item.s("scheduled")), style = txt(13f, color = rgb(0x6F737C)).copy(textDecoration = androidx.compose.ui.text.style.TextDecoration.LineThrough))
                Text(clock(if (late) item.s("estimated") else item.s("scheduled")), style = txt(17f, FontWeight.Bold, if (late) rgb(0xE9A23B) else Color.White))
            }
        }
        if (!flight || (here && voie.isNotEmpty())) Column(
            Modifier.widthIn(min = 52.dp).heightIn(min = 46.dp).clip(RoundedCornerShape(12.dp)).background(if (on) Color.White else if (voie.isEmpty()) rgb(0x1A1A1D) else rgb(0x242428)).padding(horizontal = 6.dp, vertical = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
        ) {
            Text(if (flight) "Porte" else "Voie", style = txt(10f, color = if (on) rgb(0x55585F) else rgb(0xA4A9B4)))
            Text(voie.ifEmpty { "–" }, style = txt(17f, FontWeight.Bold, if (on) Color.Black else if (voie.isEmpty()) rgb(0x6F737C) else Color.White), maxLines = 1)
        }
    }
}

@Composable
private fun TrafficPage() {
    var kind by remember { mutableStateOf("flight") }
    var direction by remember { mutableStateOf("arrival") }
    var data by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var tick by remember { mutableIntStateOf(0) }
    // Voie, porte ou terminal modifiés : écrits sur la carte concernée.
    var notes by remember { mutableStateOf(mapOf<String, Map<String, String>>()) }
    var selected by remember { mutableStateOf<Json?>(null) }
    val savedKey = "saved-transports:${Session.user.s("id").ifEmpty { "account" }}"
    var saved by remember { mutableStateOf(Prefs.string(savedKey)?.split(",")?.filter { it.isNotEmpty() } ?: emptyList()) }
    LaunchedEffect(tick) {
        while (true) {
            val day = java.time.LocalDate.now(java.time.ZoneId.of("Europe/Paris")).toString()
            try {
                val next = NativeAPI.call("GET", "/drivers/me/discover?day=$day")
                val prev = data
                if (prev != null && prev.s("day") == next.s("day")) {
                    val old = prev.a("items").associateBy { it.s("id") }
                    for (item in next.a("items")) {
                        val id = item.s("id"); val o = old[id] ?: continue
                        for ((f, label) in listOf("platform" to "Voie changée", "gate" to "Porte changée", "terminal" to "Terminal changé")) {
                            val before = o.s(f); val after = item.s(f)
                            if (before.isNotEmpty() && after.isNotEmpty() && before != after) notes = notes + (id to ((notes[id] ?: emptyMap()) + (f to "$label : $before → $after")))
                        }
                    }
                } else notes = emptyMap()
                if (!sameJson(data, next)) data = next
                error = ""
            } catch (e: Exception) { error = e.userMessage() }
            delay(60_000)
        }
    }
    fun clock(iso: String) = isoFormat(iso, "HH:mm")
    val now = System.currentTimeMillis()
    val items = remember(data, kind, direction, now / 60_000) { (data?.a("items") ?: emptyList()).filter {
        // Les vols restent 20 minutes de plus, le temps de voir l'avion arrivé.
        it.s("kind") == kind && it.s("direction") == direction && (kind == "flight" || it.s("status") != "completed") &&
            (parseIso(it.s("actual").ifEmpty { it.s("estimated").ifEmpty { it.s("scheduled") } })?.time ?: 0L) > now - (if (kind == "flight") 1_200_000 else 0)
    }.distinctBy { it.s("id") } }
    val gold = rgb(0xFFFFFF)
    val list = rememberLazyListState()
    LazyColumn(
        Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars), state = list,
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 24.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item(key = "haut") { Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Trafic", style = txt(30f, FontWeight.Bold, Color.White).copy(letterSpacing = (-0.9).sp), modifier = Modifier.weight(1f))
                Box(
                    Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(14.dp)).clickable { tick++ },
                    contentAlignment = Alignment.Center,
                ) { Icon(Lucide.RefreshCw, "Actualiser les flux", tint = Color.White, modifier = Modifier.size(20.dp)) }
            }
            // Aéroport / Gare : la pastille glisse.
            val places = listOf(Triple("flight", "Aéroport d'Entzheim", Lucide.Plane), Triple("train", "Gare Centrale", Lucide.TrainFront))
            SlidingTabs(
                places.map { it.first }, kind, { kind = it },
                Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(24.dp)).padding(5.dp),
                RoundedCornerShape(20.dp), rgb(0x242428), 54,
            ) { index, on ->
                val color = if (on) gold else rgb(0xA4A9B4)
                Icon(places[index].third, null, tint = color, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp))
                Text(places[index].second, style = txt(14.5f, FontWeight.SemiBold, color), textAlign = TextAlign.Center)
            }
            Row(
                Modifier.clip(CircleShape).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.08f), CircleShape).padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Icon(Lucide.Clock, null, tint = rgb(0xA4A9B4), modifier = Modifier.size(14.dp))
                Text("Aujourd'hui · ${formatDate(java.util.Date(), "EEEE d MMMM")}", style = txt(12.5f, color = rgb(0xA4A9B4)))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for ((d, label) in listOf("arrival" to "Arrivées", "departure" to "Départs")) {
                    val on = direction == d
                    Box(
                        Modifier.weight(1f).height(42.dp).clip(RoundedCornerShape(14.dp)).background(if (on) rgb(0x1A1A1D) else rgb(0x1A1A1D))
                            .border(1.dp, if (on) gold.copy(alpha = 0.45f) else Color.White.copy(alpha = 0.08f), RoundedCornerShape(14.dp)).clickable { direction = d },
                        contentAlignment = Alignment.Center,
                    ) { Text(label, style = txt(14.5f, FontWeight.SemiBold, if (on) Color.White else rgb(0x6F737C))) }
                }
            }
            if (error.isNotEmpty()) { ErrorText(error); GoldButton("Réessayer", filled = false, fill = false) { tick++ } }
            if (data == null && error.isEmpty()) LoadingBox()
            if (data != null && items.isEmpty()) {
                Box(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(20.dp)).padding(horizontal = 20.dp, vertical = 28.dp),
                    contentAlignment = Alignment.Center,
                ) { Text("Aucun flux ${if (direction == "arrival") "d'arrivée" else "de départ"} répertorié pour le moment.", style = txt(15f, color = rgb(0xA4A9B4)), textAlign = TextAlign.Center) }
            }
        } }
        items(items, key = { it.s("id") }) { item ->
            val isSaved = item.s("id") in saved
            TransportCard(item, notes[item.s("id")]?.values?.toList() ?: emptyList(), onClick = { selected = item }, corner = {
                Box(Modifier.size(36.dp).clip(CircleShape).background(Color.White.copy(alpha = if (isSaved) 0.15f else 0.05f)).clickable {
                    saved = if (isSaved) saved - item.s("id") else (saved + item.s("id")).takeLast(300)
                    Prefs.setString(savedKey, saved.joinToString(","))
                }, contentAlignment = Alignment.Center) {
                    Icon(Lucide.Bookmark, if (isSaved) "Retirer" else "Enregistrer", tint = if (isSaved) Color.White else rgb(0xA4A9B4), modifier = Modifier.size(16.dp))
                }
            })
        }
    }
    selected?.let { sel ->
        WebModal("${sel.s("number")} · ${sel.s("city")}", { selected = null }) {
            for ((label, value) in listOf(
                "Trajet" to (if (sel.s("direction") == "arrival") "${sel.s("city")} → Strasbourg" else "Strasbourg → ${sel.s("city")}"),
                "Heure prévue" to clock(sel.s("scheduled")), "Heure estimée" to clock(sel.s("estimated")), "Statut" to statusLabel(sel),
                "Transporteur" to sel.s("carrier"), "Voie à Strasbourg" to sel.s("platform"), "Voie à ${sel.s("city")}" to sel.s("otherPlatform"), "Porte" to sel.s("gate"), "Terminal" to sel.s("terminal"),
                "Dernière mise à jour" to clock(sel.s("updatedAt")),
            ).filter { it.second.isNotEmpty() }) {
                Row {
                    Text(label, style = txt(14f, color = Theme.muted), modifier = Modifier.weight(1f))
                    Text(value, style = txt(14f, FontWeight.SemiBold))
                }
            }
        }
    }
}

// MARK: QR code d'invitation

fun qrBitmap(text: String, size: Int = 640): Bitmap? = try {
    val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 1))
    val pixels = IntArray(size * size) { i -> if (matrix.get(i % size, i / size)) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
    Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
} catch (_: Exception) { null }

@Composable
fun InvitationQRView() {
    var link by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(Unit) {
        try {
            val res = NativeAPI.call("POST", "/drivers/me/private-clients/qr", Json())
            if (res.s("token").isEmpty()) throw NativeError(res.s("error", "QR code indisponible"))
            link = "https://strasdrive.fr/join#invite=${res.s("token")}"
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Mon QR code") {
        ErrorText(error)
        if (loading) LoadingBox()
        val image = remember(link) { if (link.isEmpty()) null else qrBitmap(link) }
        if (image != null) {
            SdCard {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Image(
                        image.asImageBitmap(), "QR code d’invitation", contentScale = ContentScale.Fit, filterQuality = FilterQuality.None,
                        modifier = Modifier.widthIn(max = 260.dp).clip(RoundedCornerShape(12.dp)).background(Color.White).padding(12.dp),
                    )
                    Text("Faites scanner ce code à vos passagers : ils vous retrouvent en favori.", style = txt(14f, color = Theme.muted), textAlign = TextAlign.Center)
                }
            }
            GoldButton("Partager le lien", icon = Icons.Filled.Share) { Browser.shareText(link) }
        }
        Spacer(Modifier.padding(4.dp))
    }
}
