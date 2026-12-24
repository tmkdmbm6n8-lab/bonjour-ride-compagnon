package fr.strasdrive.app.nativeui

import androidx.compose.ui.graphics.vector.ImageVector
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
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 76.dp).clip(RoundedCornerShape(20.dp)).background(rgb(0x141416, 0.7f))
                .border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).clickable { nav.push { RiderAccountView() } }.padding(horizontal = 16.dp, vertical = 9.dp),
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
        Text("MON ESPACE", style = txt(13f, FontWeight.SemiBold).copy(letterSpacing = 1.3.sp), modifier = Modifier.padding(top = 2.dp).tap { titleTaps++; if (titleTaps >= 5) { titleTaps = 0; logsOpen = true } })
        ErrorText(error)
        // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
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
        Box(Modifier.fillMaxWidth().padding(top = 2.dp), contentAlignment = Alignment.Center) {
            Row(
                Modifier.clip(CircleShape).background(rgb(0xFF5C5C, 0.10f)).border(1.dp, rgb(0xFF5C5C, 0.35f), CircleShape).clickable { confirmSignOut = true }.padding(horizontal = 36.dp, vertical = 11.dp),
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

/** Mon profil (client et chauffeur) : photo, nom, chiffres du client, puis les informations à toucher pour les modifier. */
@Composable
fun RiderAccountView(mode: String = "rider") {
    val scope = rememberCoroutineScope()
    var user by remember { mutableStateOf<Json?>(null) }
    var info by remember { mutableStateOf(Json()) }
    var ready by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    var sheet by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    var uploading by remember { mutableStateOf(false) }
    val locked = info.b("locked"); val pending = info.o("photoRequest").s("status") == "pending"
    suspend fun load() {
        try {
            user = NativeAPI.call("GET", "/users/me?view=$mode").o("user"); error = ""
            // Le profil s'affiche même si les vérifications ne répondent pas.
            try { info = NativeAPI.call("GET", "/users/me/identity"); ready = true } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(Unit) { load() }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) scope.launch {
            uploading = true; error = ""; notice = ""
            try {
                val avatar = withContext(Dispatchers.IO) { avatarDataUrl(uri) } ?: throw NativeError("Impossible de préparer cette image.")
                val body = json("avatar" to avatar); if (reason.isNotEmpty()) body.put("reason", reason)
                val res = NativeAPI.call("POST", "/users/me/avatar", body)
                notice = if (res.s("avatar").isEmpty()) "Demande envoyée. Votre photo actuelle reste affichée en attendant." else "Photo mise à jour."
                Session.refreshUser(); load()
            } catch (e: Exception) { error = e.userMessage() }
            uploading = false
        }
    }
    fun choose() = pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
    suspend fun patch(body: Json, message: String) {
        val res = NativeAPI.call("PATCH", "/users/me?view=$mode", body)
        if (res.present("user")) user = res.o("user")
        sheet = ""; notice = message; Session.refreshUser(); load()
    }
    @Composable
    fun row(icon: ImageVector, label: String, value: String, verified: Boolean?, lock: Boolean = false, onClick: () -> Unit) =
        Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
            RpIcon(icon)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(label, style = txt(13f, color = Theme.muted))
                    if (verified != null && value.isNotEmpty()) Text(if (verified) "Vérifié" else "À vérifier", style = txt(13f, FontWeight.SemiBold, if (verified) Theme.ok else Theme.warning))
                }
                Text(value.ifEmpty { "Ajouter" }, style = txt(16f, FontWeight.SemiBold))
            }
            Icon(if (lock) Lucide.Lock else Lucide.ChevronRight, if (lock) "Validé, non modifiable" else null, tint = Theme.muted, modifier = Modifier.size(17.dp))
        }
    @Composable
    fun figure(value: String, name: String, modifier: Modifier) = Column(
        modifier.clip(RoundedCornerShape(16.dp)).background(Theme.card).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(16.dp)).padding(vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally,
    ) { Text(value, style = txt(19f, FontWeight.Bold)); Text(name, style = txt(12.5f, color = Theme.muted)) }
    val u = user
    Screen("Mon profil") {
        ErrorText(error)
        if (u == null) { if (error.isEmpty()) LoadingBox() } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(17.dp)) {
                Box(Modifier.clickable(enabled = !uploading && !pending) { notice = ""; reason = ""; if (locked) sheet = "photo" else choose() }) {
                    Avatar(u.s("name"), u.s("avatar"), 68)
                    Box(Modifier.align(Alignment.BottomEnd).offset(x = 4.dp, y = 2.dp).size(27.dp).clip(CircleShape).background(Color.White).border(3.dp, Theme.bg, CircleShape), contentAlignment = Alignment.Center) {
                        if (uploading) Spinner(Color.Black, 11.dp) else Icon(Lucide.Camera, if (locked) "Demander un changement de photo" else "Changer la photo", tint = Color.Black, modifier = Modifier.size(13.dp))
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(u.s("name"), style = txt(20f, FontWeight.Bold))
                    parseIso(u.s("createdAt"))?.let { Text("Membre depuis ${formatDate(it, "MMMM yyyy")}", style = txt(14.5f, color = Theme.muted)) }
                }
            }
            if (pending) RpNote("Nouvelle photo en cours de vérification.")
            if (notice.isNotEmpty()) OkText(notice)
            info.o("refused").let { if (it.s("note").isNotEmpty()) ErrorText("${if (it.s("kind") == "photo") "Nouvelle photo refusée" else "À corriger"} : ${it.s("note")}") }
            if (mode == "rider") Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                figure(String.format(java.util.Locale.FRANCE, "%.2f", u.o("rating").d("average", 5.0)), "Note", Modifier.weight(1f))
                figure(if (ready) "${info.i("rides")}" else "—", "Courses", Modifier.weight(1f))
            }
            RpBox {
                row(Lucide.UserRound, "Nom", u.s("name"), if (locked) true else null, locked) { sheet = "name" }; RpLine()
                row(Lucide.Phone, "Téléphone", u.s("phone"), if (ready) info.b("phoneVerified") else null) { sheet = "phone" }; RpLine()
                row(Lucide.Mail, "E-mail", info.s("email").ifEmpty { u.s("email") }, if (ready) info.b("emailVerified") else null) { sheet = "email" }
            }
        }
    }
    when (sheet) {
        "name" -> RpSheet("Nom et prénom", { sheet = "" }) {
            if (locked) Text("Votre nom est validé et ne peut plus être changé. En cas d’erreur ou de changement officiel, écrivez à l’assistance.", style = txt(16f))
            else {
                var name by remember { mutableStateOf(u?.s("name") ?: "") }; var busy by remember { mutableStateOf(false) }; var failed by remember { mutableStateOf("") }
                Field("Nom et prénom", name, { name = it.take(100) })
                RpNote("Mettez votre vrai nom : il ne pourra plus être changé une fois validé.")
                ErrorText(failed)
                RpButton("Enregistrer", busy = busy, enabled = name.trim().length >= 2) {
                    busy = true; failed = ""
                    scope.launch { try { patch(json("name" to name), "Nom enregistré.") } catch (e: Exception) { failed = e.userMessage() }; busy = false }
                }
            }
        }
        "phone" -> RpSheet("Téléphone", { sheet = "" }) {
            var phone by remember { mutableStateOf(u?.s("phone") ?: "") }; var failed by remember { mutableStateOf("") }
            Field("Téléphone mobile", phone, { phone = it }, keyboard = KeyboardType.Phone)
            if (info.b("phoneVerified") && phone == u?.s("phone")) RpNote("Ce numéro est vérifié. Tapez-en un autre pour le changer.")
            else PhoneCodeView(phone) { proof ->
                if (proof.isNotEmpty()) { val number = phone; scope.launch { try { patch(json("phone" to number, "phoneVerificationId" to proof), "Numéro vérifié.") } catch (e: Exception) { failed = e.userMessage() } } }
            }
            ErrorText(failed)
        }
        "email" -> RpSheet("Adresse e-mail", { sheet = "" }) {
            var email by remember { mutableStateOf("") }
            Field("Nouvelle adresse e-mail", email, { email = it.trim() }, keyboard = KeyboardType.Email)
            androidx.compose.runtime.key(email) {
                CodeView("Recevoir le code par e-mail", email.contains("@"),
                    send = { NativeAPI.call("POST", "/users/me/email/send", json("email" to email)).s("id") },
                    verify = { id, code -> NativeAPI.call("POST", "/users/me/email/verify", json("id" to id, "code" to code)); scope.launch { sheet = ""; notice = "Adresse e-mail changée."; load() } })
            }
        }
        "photo" -> RpSheet("Changer de photo", { sheet = "" }) {
            Text("Votre photo est validée. Vous pouvez demander un changement si votre apparence a beaucoup changé.", style = txt(15.5f))
            val reasons = info.optJSONArray("reasons")?.let { list -> (0 until list.length()).map { list.getString(it) } } ?: emptyList()
            RpBox {
                reasons.forEachIndexed { i, text ->
                    if (i > 0) RpLine()
                    Row(Modifier.fillMaxWidth().heightIn(min = 54.dp).clickable { reason = text }, verticalAlignment = Alignment.CenterVertically) {
                        Text(text, style = txt(16f, FontWeight.SemiBold), modifier = Modifier.weight(1f))
                        Box(Modifier.size(20.dp).border(if (reason == text) 6.dp else 2.dp, if (reason == text) Color.White else rgb(0x55585F), CircleShape))
                    }
                }
            }
            RpButton("Choisir la nouvelle photo", enabled = reason.isNotEmpty()) { sheet = ""; choose() }
        }
    }
}
