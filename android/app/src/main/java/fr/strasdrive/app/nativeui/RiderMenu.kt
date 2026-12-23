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
    var due by remember { mutableStateOf(0.0) }
    var titleTaps by remember { mutableIntStateOf(0) }
    var logsOpen by remember { mutableStateOf(false) }
    // Relu à chaque retour sur le menu : nom, photo et note à jour.
    OnSaved("/users/me") { try { user = NativeAPI.call("GET", "/users/me?view=rider").o("user") } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { } }
    LaunchedEffect(nav.entries.isEmpty(), RiderFlow.tab.intValue) {
        if (nav.entries.isNotEmpty()) return@LaunchedEffect
        launch { try { due = NativeAPI.call("GET", "/riders/me/debts").a("debts").sumOf { it.d("dueCents") } / 100 } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { } }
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
            MenuCard(Lucide.Clock, "Mes courses", "Historique et reçus") { nav.push { RiderRidesView() } }
            MenuCard(Lucide.CreditCard, "Portefeuille", "Cartes et paiements") { nav.push { RiderWalletView() } }
            // Visible seulement quand il y a quelque chose à payer.
            if (due > 0) MenuCard(Lucide.CircleAlert, "Solde à régulariser", "${euro(due)} à payer", danger = true) { nav.push { DebtsView() } }
            MenuCard(Lucide.CircleHelp, "Assistance", "Une question, un problème") { nav.push { HelpDeskView() } }
            MenuCard(Lucide.ShieldCheck, "Mes données", "Autorisations, téléchargement, suppression") { nav.push { PrivacyView() } }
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
    var phoneProof by remember { mutableStateOf("") }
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
                                val res = NativeAPI.call("PATCH", "/users/me?view=rider", json("name" to name, "phone" to phone, "phoneVerificationId" to phoneProof, "email" to email))
                                user = if (res.present("user")) res.o("user") else Json(u.toString()).apply { put("name", name); put("phone", phone); put("email", email) }
                                Session.refreshUser(); editing = false
                            } catch (e: Exception) { error = e.userMessage() }
                            saving = false
                        }
                    }
                    CloseCircle({ editing = false })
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
                row("Téléphone", u.s("phone")) { Field("+33 6 12 34 56 78", phone, { phone = it }, keyboard = KeyboardType.Phone)
                    if (phone != u.s("phone")) PhoneCodeView(phone) { phoneProof = it }
                }
                row("E-mail", u.s("email")) { Field("you@example.com", email, { email = it }, keyboard = KeyboardType.Email) }
                row("Membre depuis", parseIso(u.s("createdAt"))?.let { formatDate(it, "MMMM yyyy") }, null)
            }
        }
    }
}
