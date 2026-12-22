package fr.strasdrive.app.nativeui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Rect
import android.net.Uri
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
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

// Onglet Menu passager : copie de /profile (Devenir chauffeur, carte profil, demandes, données personnelles, déconnexion).

/** Avatar 256 × 256 recadré au centre sur fond blanc, JPEG 0,82 (prepareAvatar du site). */
private fun avatarDataUrl(uri: Uri): String? = try {
    val bmp = Host.app.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) } ?: null
    bmp?.let { b ->
        val size = minOf(b.width, b.height)
        val out = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888)
        val c = Canvas(out); c.drawColor(android.graphics.Color.WHITE)
        c.drawBitmap(b, Rect((b.width - size) / 2, (b.height - size) / 2, (b.width + size) / 2, (b.height + size) / 2), Rect(0, 0, 256, 256), null)
        val bytes = ByteArrayOutputStream().use { o -> out.compress(Bitmap.CompressFormat.JPEG, 82, o); o.toByteArray() }
        "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
    }
} catch (_: Exception) { null }

@Composable
fun RiderMenuView() {
    val nav = LocalNav.current
    var user by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var confirmSignOut by remember { mutableStateOf(false) }
    var titleTaps by remember { mutableIntStateOf(0) }
    var logsOpen by remember { mutableStateOf(false) }
    // Relu à chaque retour sur le menu : nom, photo et note à jour.
    LaunchedEffect(nav.entries.isEmpty()) {
        if (nav.entries.isNotEmpty()) return@LaunchedEffect
        try { user = NativeAPI.call("GET", "/users/me?view=rider").o("user"); error = "" } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { if (user == null) error = e.userMessage() }
    }
    val u = user ?: Session.user
    Column(
        Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState())
            .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 94.dp).clip(RoundedCornerShape(20.dp)).background(rgb(0x141416, 0.7f))
                .border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).clickable { nav.push { RiderAccountView() } }.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Avatar(u.s("name"), u.s("avatar"), 56)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(u.s("name").ifEmpty { "Mon compte" }, style = txt(18f, FontWeight.Bold), maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                Text("Voir et modifier mon profil", style = txt(13f, color = Theme.muted), maxLines = 1)
            }
            Row(Modifier.clip(CircleShape).background(rgb(0xFFFFFF, 0.12f)).padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Lucide.Star, null, tint = Color.White, modifier = Modifier.size(14.dp))
                Text(starsText(u.o("rating")), style = txt(13f, FontWeight.Bold))
            }
        }
        if (Session.canDrive) GoldButton("Passer en mode Chauffeur", filled = false, icon = Lucide.ArrowLeftRight) { Session.switchDriverMode(true) }
        // 5 appuis : journal de l'app.
        Text("MON ESPACE", style = txt(13f, FontWeight.SemiBold).copy(letterSpacing = 1.3.sp), modifier = Modifier.padding(top = 10.dp).tap { titleTaps++; if (titleTaps >= 5) { titleTaps = 0; logsOpen = true } })
        ErrorText(error)
        // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (user != null && !Session.canDrive && u.s("role") != "driver") MenuCard(Lucide.CarFront, "Devenir chauffeur", "Rejoindre StrasDrive", highlighted = true) { nav.push { BecomeDriverView() } }
            MenuCard(Lucide.Clock, "Mes courses", "Historique et reçus") { nav.push { RidesListView("rider") } }
            MenuCard(Lucide.CreditCard, "Portefeuille", "Solde, recharge et cartes bancaires") { nav.push { WalletView() } }
            MenuCard(Lucide.Receipt, "Solde à régulariser", "Frais en attente de paiement") { nav.push { DebtsView() } }
            MenuCard(Lucide.CircleHelp, "Assistance StrasDrive", "Mes demandes et réclamations") { nav.push { SupportView() } }
            MenuCard(Lucide.ShieldCheck, "Mes données personnelles", "Télécharger ou supprimer mon compte") { nav.push { PrivacyView() } }
            MenuCard(Lucide.FileText, "Conditions d’utilisation", "Règles, prix et annulation") { Browser.open("https://strasdrive.fr/terms") }
            MenuCard(Lucide.Info, "Mentions légales", "Informations sur StrasDrive") { Browser.open("https://strasdrive.fr/mentions-legales") }
        }
        Box(Modifier.fillMaxWidth().padding(top = 18.dp), contentAlignment = Alignment.Center) {
            Row(
                Modifier.clip(CircleShape).background(rgb(0xFF5C5C, 0.10f)).border(1.dp, rgb(0xFF5C5C, 0.35f), CircleShape).clickable { confirmSignOut = true }.padding(horizontal = 36.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(Lucide.LogOut, null, tint = rgb(0xFF5C5C), modifier = Modifier.size(16.dp))
                Text("Se déconnecter", style = txt(15f, FontWeight.Medium, rgb(0xFF5C5C)))
            }
        }
    }
    if (logsOpen) AppLogSheet { logsOpen = false }
    if (confirmSignOut) ConfirmDialog("Se déconnecter ?", null, "Se déconnecter", onConfirm = { Session.signOut() }, onDismiss = { confirmSignOut = false })
}

/** Profil du client : photo, nom, téléphone et e-mail. */
@Composable
fun RiderAccountView() {
    val scope = rememberCoroutineScope()
    var user by remember { mutableStateOf<Json?>(null) }
    var editing by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var uploading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { user = NativeAPI.call("GET", "/users/me?view=rider").o("user") } catch (e: Exception) { error = e.userMessage() }
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) scope.launch {
            uploading = true; error = ""
            try {
                val avatar = withContext(Dispatchers.IO) { avatarDataUrl(uri) } ?: throw NativeError("Impossible de préparer cette image.")
                val res = NativeAPI.call("POST", "/users/me/avatar", json("avatar" to avatar))
                user = user?.let { Json(it.toString()).apply { put("avatar", res.s("avatar")) } }
                Session.refreshUser()
            } catch (e: Exception) { error = e.userMessage() }
            uploading = false
        }
    }
    val u = user
    Screen("Mon profil") {
        ErrorText(error)
        if (u == null) { if (error.isEmpty()) LoadingBox() } else SdCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.clickable(enabled = !uploading) { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }) {
                    Avatar(u.s("name"), u.s("avatar"), 58)
                    Box(Modifier.align(Alignment.BottomEnd).offset(x = 2.dp, y = 2.dp).size(22.dp).clip(CircleShape).background(rgb(0xFFFFFF)).border(2.dp, Theme.card, CircleShape),
                        contentAlignment = Alignment.Center) {
                        if (uploading) Spinner(Color.Black, 10.dp) else Icon(Lucide.Camera, "Changer la photo", tint = Color.Black, modifier = Modifier.size(11.dp))
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(u.s("name"), style = txt(19.2f, FontWeight.Bold, Color.White))
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
                        Text("@${u.s("username")}", style = txt(12f, color = rgb(0xA4A9B4)))
                        val r = u.o("rating")
                        Stars(r.d("average", 5.0), 11)
                        Text(if (r.i("count") > 0) "${r.i("count")} avis" else "Nouveau", style = txt(12f, color = rgb(0xA4A9B4)))
                    }
                }
                if (!editing) GoldButton("Modifier", filled = false, fill = false, icon = Lucide.Pencil) {
                    name = u.s("name"); phone = u.s("phone"); email = u.s("email"); editing = true
                } else Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    GoldButton("Enregistrer", fill = false, loading = saving, icon = Lucide.Check) {
                        saving = true; error = ""
                        scope.launch {
                            try {
                                val res = NativeAPI.call("PATCH", "/users/me?view=rider", json("name" to name, "phone" to phone, "email" to email))
                                user = if (res.present("user")) res.o("user") else Json(u.toString()).apply { put("name", name); put("phone", phone); put("email", email) }
                                Session.refreshUser(); editing = false
                            } catch (e: Exception) { error = e.userMessage() }
                            saving = false
                        }
                    }
                    CloseCircle({ editing = false }, 44.dp)
                }
            }
            Column(Modifier.padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                @Composable
                fun row(label: String, value: String?, edit: (@Composable () -> Unit)?) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(label.uppercase(), style = txt(12f, FontWeight.SemiBold, rgb(0xA4A9B4)).copy(letterSpacing = 0.6.sp))
                        if (editing && edit != null) edit() else if (value.isNullOrEmpty()) Text("Non renseigné", style = txt(13.6f, color = rgb(0xA4A9B4))) else Text(value, style = txt(13.6f, color = Color.White))
                    }
                }
                row("Nom complet", u.s("name")) { Field("Nom complet", name, { name = it }) }
                row("Téléphone", u.s("phone")) { Field("+33 6 12 34 56 78", phone, { phone = it }, keyboard = KeyboardType.Phone) }
                row("E-mail", u.s("email")) { Field("you@example.com", email, { email = it }, keyboard = KeyboardType.Email) }
                row("Membre depuis", parseIso(u.s("createdAt"))?.let { formatDate(it, "MMMM yyyy") }, null)
            }
        }
    }
}

// MARK: Récurrents (ScheduledRequestsPage kind="recurring")

private val DAYS = listOf("Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi")

@Composable
fun RecurringView() {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf(listOf<Json>()) }
    var pickup by remember { mutableStateOf("") }
    var dropoff by remember { mutableStateOf("") }
    var weekday by remember { mutableStateOf("1") }
    var time by remember { mutableStateOf("07:00") }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    suspend fun load() {
        try { items = NativeAPI.call("GET", "/riders/me/scheduled-requests").a("requests").filter { it.s("kind") == "recurring" } } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(Unit) { load() }
    Screen("Trajets récurrents", showBack = false, subtitle = "Préparez un trajet hebdomadaire accessible à tous les chauffeurs disponibles, avec ou sans abonnement.") {
        Field("Adresse de départ", pickup, { pickup = it.take(240) })
        Field("Adresse d'arrivée", dropoff, { dropoff = it.take(240) })
        Text("Jour de la semaine", style = txt(13.6f, FontWeight.SemiBold))
        SelectBox(DAYS.mapIndexed { i, d -> i.toString() to d }, weekday) { weekday = it }
        Text("Heure habituelle", style = txt(13.6f, FontWeight.SemiBold))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
                .clickable {
                    val act = Host.activity ?: return@clickable
                    val parts = time.split(":").map { it.toIntOrNull() ?: 0 }
                    android.app.TimePickerDialog(act, android.R.style.Theme_DeviceDefault_Dialog, { _, h, m -> time = String.format("%02d:%02d", h, m) }, parts.getOrElse(0) { 7 }, parts.getOrElse(1) { 0 }, true).show()
                }.padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) { Text(time, style = txt(15f, color = Color.White)) }
        ErrorText(error)
        OkText(message)
        GoldButton(if (busy) "Enregistrement…" else "Enregistrer ma demande", enabled = !busy) {
            if (pickup.trim().length < 5 || dropoff.trim().length < 5) { error = "Indiquez des adresses complètes."; return@GoldButton }
            busy = true; error = ""; message = ""
            scope.launch {
                try {
                    NativeAPI.call("POST", "/riders/me/scheduled-requests", json(
                        "kind" to "recurring", "pickupAddress" to pickup, "dropoffAddress" to dropoff, "weekday" to weekday.toInt(), "localTime" to time,
                        "transportType" to "flight", "transportNumber" to "", "adjustmentConsent" to false,
                    ))
                    message = "Demande enregistrée. Elle n'est pas encore une course confirmée."
                    load()
                } catch (e: Exception) { error = e.userMessage() }
                busy = false
            }
        }
        Text("Mes demandes", style = txt(20f, FontWeight.Bold, Color.White), modifier = Modifier.padding(top = 16.dp))
        if (items.isEmpty()) Text("Aucune demande enregistrée.", style = txt(15f, color = Theme.muted))
        for (item in items) SdCard {
            Text("${item.s("pickup_address")} → ${item.s("dropoff_address")}", style = txt(15f, FontWeight.Bold))
            Text("${DAYS.getOrElse(item.i("weekday")) { "" }} à ${item.s("local_time").take(5)}", style = txt(14.5f), modifier = Modifier.padding(top = 6.dp))
            Text("Statut : ${when (item.s("status")) { "pending" -> "En attente"; "canceled" -> "Annulée"; else -> "Confirmée" }}", style = txt(14.5f), modifier = Modifier.padding(top = 6.dp))
            if (item.s("status") == "pending") Box(Modifier.padding(top = 10.dp)) {
                GoldButton("Annuler la demande", filled = false, fill = false, enabled = !busy) {
                    busy = true; error = ""
                    scope.launch {
                        try { NativeAPI.call("DELETE", "/riders/me/scheduled-requests", json("id" to item.s("id"))); load() } catch (e: Exception) { error = e.userMessage().ifEmpty { "Annulation impossible" } }
                        busy = false
                    }
                }
            }
        }
    }
}
