package fr.strasdrive.app.nativeui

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

@Composable
fun VehicleView() {
    val scope = rememberCoroutineScope()
    var make by remember { mutableStateOf("") }
    var model by remember { mutableStateOf("") }
    var plate by remember { mutableStateOf("") }
    var year by remember { mutableStateOf("") }
    var color by remember { mutableStateOf("") }
    var extra by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try {
            val v = NativeAPI.call("GET", "/drivers/me").o("driver").o("vehicle")
            make = v.s("make"); model = v.s("model"); plate = v.s("plate")
            year = if (v.present("year")) v.i("year").toString() else ""; color = v.s("color")
            extra = v
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Mon véhicule") {
        if (loading) LoadingBox()
        Field("Marque", make, { make = it })
        Field("Modèle", model, { model = it })
        Field("Plaque d’immatriculation", plate, { plate = it })
        Field("Année", year, { year = it }, keyboard = KeyboardType.Number)
        Field("Couleur", color, { color = it })
        ErrorText(error)
        OkText(message)
        GoldButton("Enregistrer", loading = saving, enabled = !loading) {
            val y = year.toIntOrNull() ?: run { error = "Indiquez une année valide."; return@GoldButton }
            saving = true; error = ""; message = ""
            scope.launch {
                val vehicle = extra.copy().apply {
                    put("make", make.trim()); put("model", model.trim()); put("plate", plate.trim().uppercase())
                    put("year", y); put("color", color.trim())
                    remove("operator"); remove("type")
                }
                try { NativeAPI.call("PATCH", "/drivers/me", json("vehicle" to vehicle)); message = "Véhicule enregistré." } catch (e: Exception) { error = e.userMessage() }
                saving = false
            }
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
    fun color(s: String) = when (s) { "approved" -> Theme.ok; "rejected", "expired" -> Theme.danger; else -> Theme.gold }
    Screen("Mes documents") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (problem.isNotEmpty()) SdCard { Text(problem, style = txt(14f, color = Theme.gold)) }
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

@Composable
fun PrivateClientsView() {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var clients by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    suspend fun load() {
        try { clients = NativeAPI.call("GET", "/drivers/me/private-clients").a("clients") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    Screen("Clients privés", showBack = false) {
        if (loading) LoadingBox()
        ErrorText(error)
        GoldButton("Afficher mon QR code d’invitation", filled = false) { nav.push { InvitationQRView() } }
        if (!loading && clients.isEmpty()) Text("Aucun client privé pour le moment.", style = txt(15f, color = Theme.muted))
        for (c in clients) {
            SdCard {
                Text(c.s("name"), style = txt(17f, FontWeight.SemiBold))
                Text("${c.i("completedTogether")} course(s) ensemble", style = txt(13f, color = Theme.muted)); Gap(8)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    GoldButton(if (c.b("blocked")) "Débloquer" else "Bloquer", Modifier.weight(1f), filled = false) {
                        scope.launch { try { NativeAPI.call("POST", "/drivers/me/private-clients/${c.s("id")}", json("blocked" to !c.b("blocked"))); load() } catch (e: Exception) { error = e.userMessage() } }
                    }
                    GoldButton("Retirer", Modifier.weight(1f), filled = false, danger = true) {
                        scope.launch { try { NativeAPI.call("DELETE", "/drivers/me/private-clients/${c.s("id")}"); load() } catch (e: Exception) { error = e.userMessage() } }
                    }
                }
            }
        }
    }
}

// MARK: Demande à venir (arrivées gares / aéroport)

@Composable
fun DiscoverView() {
    var items by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { items = NativeAPI.call("GET", "/drivers/me/discover").a("items") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Demande à venir", showBack = false) {
        if (loading) LoadingBox()
        ErrorText(error)
        if (!loading && items.isEmpty() && error.isEmpty()) Text("Rien à signaler pour le moment.", style = txt(15f, color = Theme.muted))
        for (it in items) {
            SdCard {
                val parts = listOf(it.s("number"), it.s("origin"), it.s("from"), it.s("name"), it.s("kind")).filter { s -> s.isNotEmpty() }
                Text(if (parts.isEmpty()) "Arrivée" else parts.joinToString(" · "), style = txt(16f, FontWeight.SemiBold))
                val time = it.s("estimated", it.s("scheduled"))
                if (time.isNotEmpty()) Text(shortDate(time), style = txt(14f, color = Theme.gold))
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
