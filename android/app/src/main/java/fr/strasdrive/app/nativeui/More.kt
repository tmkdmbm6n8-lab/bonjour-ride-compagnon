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
import androidx.compose.foundation.layout.size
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

// MARK: Préférences de course

@Composable
fun DriverPrefsView() {
    val scope = rememberCoroutineScope()
    var acceptCash by remember { mutableStateOf(true) }
    var minRating by remember { mutableDoubleStateOf(0.0) }
    var minPay by remember { mutableDoubleStateOf(0.0) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    val ratings = listOf(0.0, 4.0, 4.3, 4.5, 4.7, 4.8)
    val pays = listOf(0.0, 1.25, 1.5, 1.75, 2.0, 2.5)
    LaunchedEffect(Unit) {
        try {
            val prefs = NativeAPI.call("GET", "/drivers/me").o("driver").o("tripPrefs")
            acceptCash = if (prefs.present("acceptCash")) prefs.b("acceptCash") else true
            minRating = prefs.d("minRiderRating"); minPay = prefs.d("minPayPerKm")
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Préférences de course") {
        if (loading) LoadingBox()
        SdCard { SdSwitchRow("Accepter les paiements en espèces", acceptCash, { acceptCash = it }) }
        SdCard {
            Text("Note minimale du passager", style = txt(13f, color = Theme.muted)); Gap(10)
            Segmented(ratings.map { it to if (it == 0.0) "Aucune" else String.format(Locale.FRANCE, "%.1f", it) }, minRating) { minRating = it }
        }
        SdCard {
            Text("Gain net minimum par km", style = txt(13f, color = Theme.muted)); Gap(10)
            Segmented(pays.map { it to if (it == 0.0) "Aucun" else String.format(Locale.FRANCE, "%.2f", it) }, minPay) { minPay = it }
        }
        ErrorText(error)
        OkText(message)
        GoldButton("Enregistrer", loading = saving, enabled = !loading) {
            saving = true; error = ""; message = ""
            scope.launch {
                val prefs = json("acceptCash" to acceptCash, "minRiderRating" to if (minRating == 0.0) null else minRating, "minPayPerKm" to if (minPay == 0.0) null else minPay)
                try { NativeAPI.call("PATCH", "/drivers/me/preferences", json("tripPrefs" to prefs)); message = "Préférences enregistrées." }
                catch (e: Exception) { error = e.userMessage() }
                saving = false
            }
        }
    }
}

// MARK: Véhicule

/** Le chauffeur donne sa plaque ; StrasDrive remplit la fiche et les photos à la validation. */
@Composable
fun VehicleView() {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Json?>(null) }
    var plate by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        while (true) {
            try { val latest = NativeAPI.call("GET", "/drivers/me/vehicle"); if (!busy) state = latest }
            catch (e: kotlinx.coroutines.CancellationException) { throw e }
            catch (e: Exception) { if (state == null) error = e.userMessage() }
            kotlinx.coroutines.delay(30_000)
        }
    }
    Screen("Mon véhicule") {
        ErrorText(error)
        val s = state
        if (s == null) { if (error.isEmpty()) LoadingBox() } else {
            val car = s.o("current"); val request = s.o("request")
            val has = car.s("plate").isNotEmpty(); val status = request.s("status")
            if (has) SdCard {
                if (status == "approved") VehiclePhotos(request)
                Text("${car.s("make")} ${car.s("model")}".trim(), style = txt(17f, FontWeight.SemiBold))
                Text(car.s("plate"), style = txt(14f, color = Theme.muted))
                if (status == "approved") Text(vehicleFacts(request.o("specs")), style = txt(14f, color = Theme.muted))
            }
            if (status == "pending") Text("Plaque ${request.s("plate")} en cours de vérification. Vous serez prévenu dès qu’elle est validée." + if (has) " Vous pouvez continuer à rouler avec votre véhicule actuel." else "", style = txt(15f, color = Theme.accent))
            if (status == "refused") Text("Plaque ${request.s("plate")} refusée : ${request.s("reason")}", style = txt(15f, color = Theme.danger))
            if (editing || !(has || status == "pending")) {
                Field("Plaque d’immatriculation (AB-123-CD)", plate, { plate = it.uppercase() })
                Text("StrasDrive vérifie le véhicule, puis ajoute sa fiche et ses photos.", style = txt(13f, color = Theme.muted))
                GoldButton("Envoyer en vérification", loading = busy, enabled = plate.trim().length >= 2) {
                    busy = true; error = ""
                    scope.launch {
                        try { state = NativeAPI.call("POST", "/drivers/me/vehicle", json("plate" to plate)); plate = ""; editing = false } catch (e: Exception) { error = e.userMessage() }
                        busy = false
                    }
                }
            } else GoldButton(if (status == "pending") "Corriger la plaque" else "Changer de véhicule", filled = false) { editing = true }
        }
    }
}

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

@Composable
fun DocumentsView() {
    val scope = rememberCoroutineScope()
    var docs by remember { mutableStateOf(listOf<Json>()) }
    var problem by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<DocSpec?>(null) }
    suspend fun load() {
        try {
            val res = NativeAPI.call("GET", "/drivers/me/documents")
            docs = res.a("documents"); problem = res.o("compliance").s("problem")
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    fun label(s: String) = when (s) { "approved" -> "Validé"; "pending" -> "En vérification"; "rejected" -> "Refusé"; "expired" -> "Expiré"; else -> s }
    fun color(s: String) = when (s) { "approved" -> Theme.ok; "rejected", "expired" -> Theme.danger; else -> Theme.accent }
    Screen("Mes documents") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (problem.isNotEmpty()) SdCard { Text(problem, style = txt(14f, color = Theme.accent)) }
        for (spec in driverDocSpecs) {
            val current = docs.firstOrNull { it.s("type") == spec.type }
            SdCard {
                Row {
                    Text(spec.label, style = txt(16f, FontWeight.SemiBold), modifier = Modifier.weight(1f))
                    Text(if (current == null) "Manquant" else label(current.s("status")), style = txt(13f, FontWeight.SemiBold, if (current == null) Theme.danger else color(current.s("status"))))
                }
                if (current != null && current.s("validUntil").isNotEmpty()) Text("Valable jusqu’au ${current.s("validUntil")}", style = txt(13f, color = Theme.muted))
                if (current != null && current.s("rejectionReason").isNotEmpty()) Text(current.s("rejectionReason"), style = txt(13f, color = Theme.danger))
                Gap(8)
                GoldButton(if (current == null) "Envoyer" else "Remplacer", filled = false) { editing = spec }
            }
        }
    }
    editing?.let { spec -> DocumentUploadSheet(spec, onDismiss = { editing = null }) { scope.launch { load() } } }
}

@Composable
fun DocumentUploadSheet(spec: DocSpec, onDismiss: () -> Unit, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var file by remember { mutableStateOf<Uri?>(null) }
    var fileName by remember { mutableStateOf("") }
    var date by remember { mutableStateOf("") }
    var number by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            file = uri
            fileName = Host.app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            } ?: "document"
        }
    }
    FullSheet(onDismiss, title = spec.label) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            GoldButton(if (file == null) "Choisir un fichier (PDF ou photo)" else fileName, filled = false, icon = Icons.Filled.Description) {
                picker.launch(arrayOf("application/pdf", "image/jpeg", "image/png", "image/*"))
            }
            spec.date?.let { kind ->
                Field(if (kind == "expiry") "Date de fin de validité (AAAA-MM-JJ)" else "Date de délivrance (AAAA-MM-JJ)", date, { date = it })
            }
            spec.numberLabel?.let { Field(it, number, { v -> number = v }) }
            ErrorText(error)
            GoldButton("Envoyer le document", loading = sending, enabled = file != null) {
                val uri = file ?: return@GoldButton
                val userId = Session.user.s("id")
                if (userId.isEmpty()) { error = "Session indisponible, reconnectez-vous."; return@GoldButton }
                sending = true; error = ""
                scope.launch {
                    var uploaded: String? = null
                    try {
                        val data = withContext(Dispatchers.IO) { Host.app.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                        if (data == null || data.size > 10 * 1024 * 1024) throw NativeError("Fichier illisible ou trop lourd (10 Mo maximum).")
                        val mime = Host.app.contentResolver.getType(uri) ?: "image/jpeg"
                        val ext = when (mime) { "application/pdf" -> "pdf"; "image/png" -> "png"; "image/webp" -> "webp"; else -> "jpg" }
                        val path = "$userId/${spec.type}-${System.currentTimeMillis()}.$ext"
                        StorageUpload.put("driver-documents", path, data, mime)
                        uploaded = path
                        val body = json("type" to spec.type, "path" to path, "fileName" to fileName)
                        if (spec.date != null) body.put("date", date.trim())
                        if (spec.numberLabel != null) body.put("number", number)
                        NativeAPI.call("POST", "/drivers/me/documents", body)
                        onDone(); onDismiss()
                    } catch (e: Exception) {
                        error = e.userMessage()
                        uploaded?.let { StorageUpload.remove("driver-documents", it) }
                    }
                    sending = false
                }
            }
        }
    }
}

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
    Column(
        Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState())
            .padding(start = 18.dp, end = 18.dp, top = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Text("Votre clientèle privée", style = txt(30f, FontWeight.Bold, Color.White).copy(letterSpacing = (-0.9).sp), modifier = Modifier.weight(1f).padding(top = 4.dp))
            Box(
                Modifier.size(44.dp).alpha(if (canPreview) 1f else 0.5f).clip(CircleShape).background(rgb(0x1A1A1D)).border(1.dp, Theme.cardLine, CircleShape)
                    .clickable(enabled = canPreview) { preview = true },
                contentAlignment = Alignment.Center,
            ) { Icon(Lucide.QrCode, "Afficher mon QR code", tint = rgb(0xFFFFFF), modifier = Modifier.size(22.dp)) }
        }
        if (error.isEmpty()) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.card).border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).padding(20.dp)) {
                Text("VOS CLIENTS PRIVÉS", style = txt(13f, FontWeight.SemiBold, Color.White).copy(letterSpacing = 1.3.sp), modifier = Modifier.padding(top = 10.dp, start = 4.dp))
                ErrorText(actionError)
                val clients = data?.a("clients")
                when {
                    clients == null -> Text("Chargement…", style = txt(13.6f, color = Theme.muted), modifier = Modifier.padding(top = 12.dp))
                    clients.isEmpty() -> Text("Vous n’avez pas encore de client privé.", style = txt(13.6f, color = rgb(0xA4A9B4)), modifier = Modifier.padding(top = 12.dp, bottom = 10.dp))
                    else -> Column(Modifier.padding(top = 16.dp).alpha(if (goldActive) 1f else 0.55f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        for (c in clients) {
                            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color.White.copy(alpha = 0.03f)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(16.dp)).padding(14.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Avatar(c.s("name"), c.s("avatar"), 36)
                                    Text("${c.s("name").ifEmpty { "Client StrasDrive" }}${if (c.b("blocked")) " · Bloqué" else ""}", style = txt(14.5f, FontWeight.Bold), modifier = Modifier.weight(1f))
                                    GoldButton("Infos", filled = false, fill = false) { expanded = if (expanded == c.s("id")) null else c.s("id") }
                                }
                                if (expanded == c.s("id")) Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Client privé depuis : ${parseIso(c.s("since"))?.let { formatDate(it, "dd/MM/yyyy") } ?: "Date inconnue"}", style = txt(13.6f))
                                    Text("Courses terminées ensemble : ${c.i("completedTogether")}", style = txt(13.6f))
                                    Text("Les coordonnées personnelles du passager ne sont pas divulguées depuis cette liste.", style = txt(13.6f, color = Theme.muted))
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        GoldButton(if (c.b("blocked")) "Débloquer" else "Bloquer", filled = false, fill = false, enabled = busy != c.s("id")) { confirm = c to "block" }
                                        GoldButton("Supprimer", filled = false, fill = false, enabled = busy != c.s("id")) { confirm = c to "remove" }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            ErrorText(error); GoldButton("Réessayer", filled = false, fill = false) { reload++ }
        }
        if (qrError.isNotEmpty()) { ErrorText(qrError); GoldButton("Réessayer", filled = false, fill = false) { qrAttempt++ } }
        if (error.isEmpty() && data?.present("gold") == true && !goldActive) Text("Le QR code est disponible avec StrasDrive Gold.", style = txt(13.6f, color = Theme.muted))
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
        else -> TrafficPage(page)
    }
}

private fun planned(item: Json) = item.s("status") == "scheduled" || item.s("statusText") in listOf("", "Prévu", "Statut non publié")
private fun statusLabel(item: Json) = if (planned(item)) "Prévu" else item.s("statusText")

private fun statusColor(item: Json) = when { item.s("status") == "cancelled" -> rgb(0xFF5C5C); item.s("status") == "delayed" -> rgb(0xE9A23B); planned(item) -> rgb(0xA4A9B4); else -> rgb(0x3FBF87) }

/** Train : départ et arrivée, chacun avec sa voie. Strasbourg en blanc. */
@Composable
private fun TrainCard(item: Json, clock: (String) -> String, notes: List<String>, isSaved: Boolean, onSave: () -> Unit, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(rgb(0x141416)).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).clickable(onClick = onClick).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(38.dp).clip(RoundedCornerShape(11.dp)).background(Color.White.copy(alpha = 0.1f)), contentAlignment = Alignment.Center) {
                Icon(Lucide.TrainFront, null, tint = Color.White, modifier = Modifier.size(20.dp))
            }
            Text(listOf(item.s("carrier"), item.s("number")).filter { it.isNotEmpty() }.joinToString(" "), style = txt(15.5f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(statusLabel(item), style = txt(12f, FontWeight.SemiBold, statusColor(item)), maxLines = 1,
                modifier = Modifier.clip(CircleShape).background(statusColor(item).copy(alpha = 0.13f)).padding(horizontal = 10.dp, vertical = 5.dp))
            Box(Modifier.size(36.dp).clip(CircleShape).background(Color.White.copy(alpha = if (isSaved) 0.15f else 0.05f)).clickable(onClick = onSave), contentAlignment = Alignment.Center) {
                Icon(Lucide.Bookmark, if (isSaved) "Retirer" else "Enregistrer", tint = if (isSaved) Color.White else rgb(0xA4A9B4), modifier = Modifier.size(16.dp))
            }
        }
        Box(Modifier.padding(top = 12.dp, bottom = 6.dp).fillMaxWidth().height(1.dp).background(rgb(0x242428)))
        Box {
            Box(Modifier.matchParentSize().padding(start = 4.dp, top = 28.dp, bottom = 28.dp)) { Box(Modifier.width(2.dp).fillMaxHeight().background(rgb(0x3A3A40))) }
            Column { TrainEnd(item, clock, true); TrainEnd(item, clock, false) }
        }
        for (note in notes) Text(note, style = txt(12.5f, FontWeight.SemiBold, rgb(0xE9A23B)), modifier = Modifier.padding(top = 4.dp))
    }
}

@Composable
private fun TrainEnd(item: Json, clock: (String) -> String, from: Boolean) {
    val here = from == (item.s("direction") == "departure") // cette ligne est Strasbourg
    val late = here && item.s("status") != "cancelled" && item.s("estimated").isNotEmpty() && item.s("estimated") != item.s("scheduled")
    val voie = if (here) item.s("platform") else item.s("otherPlatform")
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
        Column(
            Modifier.widthIn(min = 52.dp).heightIn(min = 46.dp).clip(RoundedCornerShape(12.dp)).background(if (on) Color.White else if (voie.isEmpty()) rgb(0x1A1A1D) else rgb(0x242428)).padding(horizontal = 6.dp, vertical = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
        ) {
            Text("Voie", style = txt(10f, color = if (on) rgb(0x55585F) else rgb(0xA4A9B4)))
            Text(voie.ifEmpty { "–" }, style = txt(17f, FontWeight.Bold, if (on) Color.Black else if (voie.isEmpty()) rgb(0x6F737C) else Color.White), maxLines = 1)
        }
    }
}

@Composable
private fun TrafficPage(page: Modifier) {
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
                data = next; error = ""
            } catch (e: Exception) { error = e.userMessage() }
            delay(60_000)
        }
    }
    fun clock(iso: String) = parseIso(iso)?.let { formatDate(it, "HH:mm") } ?: ""
    val now = System.currentTimeMillis()
    val items = (data?.a("items") ?: emptyList()).filter {
        it.s("kind") == kind && it.s("direction") == direction && it.s("status") != "completed" &&
            (parseIso(it.s("actual").ifEmpty { it.s("estimated").ifEmpty { it.s("scheduled") } })?.time ?: 0L) > now
    }
    val gold = rgb(0xFFFFFF)
    Column(page, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Trafic", style = txt(30f, FontWeight.Bold, Color.White).copy(letterSpacing = (-0.9).sp), modifier = Modifier.weight(1f))
            Box(
                Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(14.dp)).clickable { tick++ },
                contentAlignment = Alignment.Center,
            ) { Icon(Lucide.RefreshCw, "Actualiser les flux", tint = Color.White, modifier = Modifier.size(20.dp)) }
        }
        // Aéroport / Gare (.drv-traffic-tabs).
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(24.dp)).padding(5.dp)) {
            for ((k, label, icon) in listOf(Triple("flight", "Aéroport d'Entzheim", Lucide.Plane), Triple("train", "Gare Centrale", Lucide.TrainFront))) {
                val on = kind == k
                Row(
                    Modifier.weight(1f).heightIn(min = 54.dp).clip(RoundedCornerShape(20.dp)).background(if (on) rgb(0x242428) else Color.Transparent).clickable { kind = k }
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                ) {
                    Icon(icon, null, tint = if (on) gold else rgb(0xA4A9B4), modifier = Modifier.size(18.dp))
                    Text(label, style = txt(14.5f, FontWeight.SemiBold, if (on) gold else rgb(0xA4A9B4)), textAlign = TextAlign.Center)
                }
            }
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
        for (item in items) {
            val isSaved = item.s("id") in saved
            if (item.s("kind") == "train") {
                TrainCard(item, ::clock, notes[item.s("id")]?.values?.toList() ?: emptyList(), isSaved, onSave = {
                    saved = if (isSaved) saved - item.s("id") else (saved + item.s("id")).takeLast(300)
                    Prefs.setString(savedKey, saved.joinToString(","))
                }) { selected = item }
                continue
            }
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(rgb(0x1A1A1D)).border(1.dp, Theme.cardLine, RoundedCornerShape(18.dp)),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(Modifier.weight(1f).clickable { selected = item }.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(gold.copy(alpha = 0.1f)), contentAlignment = Alignment.Center) {
                        Icon(if (item.s("kind") == "flight") Lucide.Plane else Lucide.TrainFront, null, tint = gold, modifier = Modifier.size(22.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(clock(item.s("scheduled")), style = txt(15f, FontWeight.Bold))
                            if (item.s("status") != "cancelled" && item.s("estimated").isNotEmpty() && item.s("estimated") != item.s("scheduled")) Text(" → ${clock(item.s("estimated"))}", style = txt(15f, FontWeight.Bold, rgb(0xE9A23B)))
                            Spacer(Modifier.weight(1f))
                            Text(statusLabel(item), style = txt(11.5f, FontWeight.SemiBold, when { item.s("status") == "cancelled" -> rgb(0xFF5C5C); item.s("status") == "delayed" -> rgb(0xE9A23B); planned(item) -> rgb(0xA4A9B4); else -> rgb(0x3FBF87) }))
                        }
                        Text("${item.s("number")} · ${item.s("city").ifEmpty { "Strasbourg" }}", style = txt(14.5f, FontWeight.SemiBold, Color.White), modifier = Modifier.padding(top = 2.dp))
                        Text(listOfNotNull(item.s("carrier").ifEmpty { null }, item.s("platform").takeIf { it.isNotEmpty() }?.let { "Voie $it" }, item.s("terminal").takeIf { it.isNotEmpty() }?.let { "T$it" }, item.s("gate").takeIf { it.isNotEmpty() }?.let { "Porte $it" }).joinToString(" · "),
                            style = txt(12.5f, color = rgb(0xA4A9B4)))
                        for (note in notes[item.s("id")]?.values ?: emptyList()) Text(note, style = txt(12.5f, FontWeight.SemiBold, rgb(0xE9A23B)), modifier = Modifier.padding(top = 3.dp))
                    }
                }
                Box(Modifier.padding(end = 10.dp).size(36.dp).clip(CircleShape).background(if (isSaved) gold.copy(alpha = 0.15f) else Color.White.copy(alpha = 0.05f)).clickable {
                    saved = if (isSaved) saved - item.s("id") else (saved + item.s("id")).takeLast(300)
                    Prefs.setString(savedKey, saved.joinToString(","))
                }, contentAlignment = Alignment.Center) {
                    Icon(Lucide.Bookmark, if (isSaved) "Retirer" else "Enregistrer", tint = if (isSaved) gold else rgb(0xA4A9B4), modifier = Modifier.size(16.dp))
                }
            }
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

// MARK: Données personnelles et suppression du compte

@Composable
fun PrivacyView() {
    val scope = rememberCoroutineScope()
    var confirm by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    var exporting by remember { mutableStateOf(false) }
    Screen("Données personnelles") {
        SdCard { Text("Vous pouvez demander l’export de vos données depuis le site, ou supprimer définitivement votre compte ici.", style = txt(14f, color = Theme.muted)) }
        GoldButton("Exporter mes données", filled = false, loading = exporting) {
            exporting = true; error = ""
            scope.launch {
                try {
                    var result = Json()
                    val keys = listOf("rides", "walletTransactions", "supportRequests")
                    val collections = keys.associateWith { JSONArray() }
                    val seen = keys.associateWith { mutableSetOf<String>() }
                    var page = 0
                    while (true) {
                        var path = "/users/me/export?page=$page"
                        if (result.present("exportedAt")) path += "&until=" + enc(result.s("exportedAt"))
                        val data = NativeAPI.call("GET", path)
                        if (result.isEmptyJson()) result = data
                        for (key in keys) for (row in data.a(key)) {
                            val id = row.s("id")
                            if (id.isNotEmpty()) { if (seen.getValue(key).contains(id)) continue; seen.getValue(key).add(id) }
                            collections.getValue(key).put(row)
                        }
                        if (!data.o("pagination").b("hasMore") || page > 400) break
                        page++
                    }
                    for ((k, v) in collections) result.put(k, v)
                    result.remove("pagination")
                    val file = File(Host.app.cacheDir, "strasdrive-mes-donnees.json")
                    withContext(Dispatchers.IO) { file.writeText(result.toString(2)) }
                    Browser.shareFile(file, "application/json")
                } catch (e: Exception) { error = e.userMessage() }
                exporting = false
            }
        }
        ErrorText(error)
        GoldButton("Supprimer mon compte", filled = false, danger = true, loading = working) { confirm = true }
    }
    if (confirm) ConfirmDialog(
        "Supprimer le compte ?", "Cette action est définitive. Votre compte et vos données personnelles seront effacés.", "Supprimer",
        onConfirm = {
            working = true; error = ""
            scope.launch {
                try { NativeAPI.call("POST", "/users/me/deletion-request", Json()); Session.signOut() } catch (e: Exception) { error = e.userMessage() }
                working = false
            }
        },
        onDismiss = { confirm = false },
    )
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
