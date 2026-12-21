package fr.strasdrive.app.nativeui

import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.Normalizer
import java.time.LocalDate
import java.time.ZoneId

// MARK: Espace flotte (gérant d'une société VTC) : les 9 pages du site, en natif

object FleetAPI {
    /** Actions de gestion (invitations, véhicules, attributions). */
    suspend fun fleet(action: String, payload: Json = Json()): Json =
        NativeAPI.call("POST", "/fleet", json("action" to action, "payload" to payload)).o("result")

    /** Bureau : documents, messages, limite espèces. */
    suspend fun desk(action: String, payload: Json = Json()): Json =
        NativeAPI.call("POST", "/fleet", json("desk" to true, "action" to action, "payload" to payload)).o("result")

    /** Relevé par chauffeur sur une période (tableau). */
    suspend fun report(from: String, to: String): List<Json> =
        NativeAPI.call("POST", "/fleet", json("desk" to true, "action" to "report", "payload" to json("from" to from, "to" to to))).a("result")
}

private typealias FleetAct = (String, Json, () -> Unit) -> Unit

private val FLEET_DOCS = listOf("Assurance professionnelle", "Registre VTC", "Justificatif d’entreprise")
private val FLEET_ALERTS = listOf("À déposer", "Refusé", "Expiré", "Expire bientôt")
private val FLEET_ENERGIES = listOf("Essence", "Diesel", "Hybride", "Hybride rechargeable", "Électrique")
private val FLEET_COLORS = listOf("Noir", "Gris", "Argent", "Blanc", "Bleu", "Rouge")

private fun today(plusDays: Long = 0): String = LocalDate.now(ZoneId.of("Europe/Paris")).plusDays(plusDays).toString()
private fun frenchDay(day: String): String = day.take(10).split("-").let { if (it.size == 3) "${it[2]}/${it[1]}/${it[0]}" else day }
private fun plain(text: String) = Normalizer.normalize(text, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()
private fun matches(text: String, query: String) = plain(text).contains(plain(query.trim()))
private fun hours(h: Double) = "%.1f".format(java.util.Locale.US, h).replace('.', ',')

private enum class FleetPage(val title: String, val section: String, val subtitle: String, val accent: Color, val icon: ImageVector) {
    HOME("Accueil", "Pilotage", "L’activité de votre flotte en temps réel", rgb(0xEAB308), Lucide.LayoutDashboard),
    MAP("Carte en direct", "Pilotage", "Position de vos chauffeurs en ligne", rgb(0x22D3EE), Lucide.MapPin),
    DRIVERS("Chauffeurs", "Équipe", "Invitez, suivez et gérez vos chauffeurs", rgb(0xF59E0B), Lucide.Users),
    VEHICLES("Véhicules", "Équipe", "Votre parc et les attributions", rgb(0x38BDF8), Lucide.Car),
    REVENUE("Revenus", "Argent", "Montants TTC, TVA 10 % et revenus des chauffeurs", rgb(0x34D399), Lucide.Wallet),
    STATS("Performances", "Argent", "Courses et heures en ligne par chauffeur ou véhicule", rgb(0x818CF8), Lucide.ChartColumn),
    NEWS("Messagerie", "Société", "Messages de StrasDrive", rgb(0x2DD4BF), Lucide.Mail),
    DOCUMENTS("Documents", "Société", "Pièces obligatoires de la société et leurs échéances", rgb(0xFB7185), Lucide.FileText),
    ACCOUNT("Compte société", "Société", "Informations et accès de votre compte", rgb(0xA78BFA), Lucide.Settings),
}

private fun docState(d: Json?): String {
    if (d == null || d.length() == 0) return "À déposer"
    val expiry = d.s("expiry")
    return when {
        d.s("review") == "Refusé" -> "Refusé"
        expiry.isNotEmpty() && expiry < today() -> "Expiré"
        expiry.isNotEmpty() && expiry <= today(30) -> "Expire bientôt"
        else -> d.s("review", "En attente")
    }
}

// MARK: Petits composants

@Composable
private fun Heading(text: String) = Text(text, style = txt(17f, FontWeight.SemiBold))

@Composable
private fun Note(text: String, color: Color = Theme.muted) = Text(text, style = txt(13.5f, color = color), modifier = Modifier.fillMaxWidth())

@Composable
private fun Loading() = Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Spinner() }

private class Kpi(val label: String, val value: String, val hint: String, val tap: (() -> Unit)? = null)

/** Indicateurs du haut de page (mêmes chiffres que sur le site), deux par ligne. */
@Composable
private fun Kpis(vararg items: Kpi) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (pair in items.toList().chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            for (k in pair) Column(
                Modifier.weight(1f).heightIn(min = 104.dp).clip(RoundedCornerShape(16.dp)).background(Theme.card)
                    .border(1.dp, Theme.cardLine, RoundedCornerShape(16.dp))
                    .then(k.tap?.let { Modifier.clickable(onClick = it) } ?: Modifier).padding(13.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(k.label, style = txt(12.5f, FontWeight.SemiBold, Theme.muted))
                Text(k.value, style = txt(21f, FontWeight.Bold, Color.White), maxLines = 1)
                Text(k.hint, style = txt(11.5f, color = Theme.muted))
            }
            if (pair.size == 1) Box(Modifier.weight(1f))
        }
    }
}

@Composable
private fun Box48(onClick: () -> Unit, label: String, value: String, empty: Boolean = false) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (label.isNotEmpty()) Text(label, style = txt(13.5f, FontWeight.SemiBold, Theme.muted))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(Theme.radiusSm)).background(Theme.raised)
                .border(1.5.dp, Theme.line, RoundedCornerShape(Theme.radiusSm)).clickable(onClick = onClick).padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(value, style = txt(16f, color = if (empty) Theme.muted else Theme.text), modifier = Modifier.weight(1f))
            Text("▾", style = txt(14f, color = Theme.muted))
        }
    }
}

@Composable
private fun Choice(label: String, options: List<String>, value: String, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Box48({ open = true }, label, value.ifEmpty { "Choisir" }, value.isEmpty())
        DropdownMenu(open, { open = false }, containerColor = Theme.raised) {
            for (o in options) DropdownMenuItem(text = { Text(o, style = txt(16f)) }, onClick = { open = false; onChange(o) })
        }
    }
}

/** Date au format AAAA-MM-JJ, choisie dans le calendrier du téléphone. */
@Composable
private fun DayField(label: String, value: String, min: String? = null, max: String? = null, onChange: (String) -> Unit) {
    fun millis(day: String) = LocalDate.parse(day).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
    Box48({
        val act = Host.activity
        val start = try { LocalDate.parse(value) } catch (_: Exception) { LocalDate.now() }
        if (act != null) DatePickerDialog(act, android.R.style.Theme_DeviceDefault_Dialog, { _, y, m, d -> onChange(LocalDate.of(y, m + 1, d).toString()) }, start.year, start.monthValue - 1, start.dayOfMonth).apply {
            min?.let { datePicker.minDate = millis(it) }
            max?.let { datePicker.maxDate = millis(it) }
        }.show()
    }, label, if (value.isEmpty()) "Choisir une date" else frenchDay(value), value.isEmpty())
}

/** Vue 3D du véhicule : la même que sur le site. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun Vehicle3D(model: String, specs: Json) {
    val url = Uri.parse("https://strasdrive.fr/vehicle-3d.html").buildUpon()
        .appendQueryParameter("model", model).appendQueryParameter("color", specs.s("color", "Noir"))
        .apply { specs.s("firstRegistration").take(4).takeIf { it.isNotEmpty() }?.let { appendQueryParameter("year", it) } }.build().toString()
    AndroidView(
        modifier = Modifier.fillMaxWidth().height(180.dp),
        factory = { ctx ->
            WebView(ctx).apply {
                setBackgroundColor(android.graphics.Color.TRANSPARENT)
                settings.javaScriptEnabled = true
                isVerticalScrollBarEnabled = false; isHorizontalScrollBarEnabled = false
                contentDescription = "Vue 3D : $model"
                // Page absente ou hors réseau : la zone reste vide, jamais une page d'erreur du site.
                webViewClient = object : WebViewClient() {
                    override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) { view.visibility = android.view.View.VISIBLE }
                    override fun onReceivedHttpError(view: WebView, request: android.webkit.WebResourceRequest, response: android.webkit.WebResourceResponse) { if (request.isForMainFrame) view.visibility = android.view.View.INVISIBLE }
                    override fun onReceivedError(view: WebView, request: android.webkit.WebResourceRequest, error: android.webkit.WebResourceError) { if (request.isForMainFrame) view.visibility = android.view.View.INVISIBLE }
                }
            }
        },
        update = { if (it.tag != url) { it.tag = url; it.loadUrl(url) } },
        onRelease = { it.destroy() },
    )
}

// MARK: Coque : en-tête, page, barre d'onglets et menu complet

@Composable
fun FleetSpace() {
    var page by remember { mutableStateOf(FleetPage.HOME) }
    var filter by remember { mutableStateOf("Tous") }
    var fleet by remember { mutableStateOf<Json?>(null) }
    var desk by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        var failures = 0
        while (true) {
            try {
                val latest = FleetAPI.fleet("view")
                if (!busy) fleet = latest
                desk = FleetAPI.desk("view")
                if (failures > 0) error = ""
                failures = 0
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                // Une seule coupure de quelques secondes ne mérite pas de message rouge : les chiffres restent affichés.
                failures++
                if (failures > 1 || fleet == null) error = e.userMessage()
            }
            delay(15_000)
        }
    }
    val act: FleetAct = { action, payload, done ->
        if (!busy) {
            busy = true; error = ""; notice = ""
            scope.launch {
                try { val r = FleetAPI.fleet(action, payload); fleet = r; notice = r.s("notice"); done() } catch (e: Exception) { error = e.userMessage() }
                busy = false
            }
        }
    }
    fun go(next: FleetPage, selected: String = "Tous") { page = next; filter = selected; menu = false; error = ""; notice = "" }
    BackHandler(enabled = page != FleetPage.HOME) { go(FleetPage.HOME) }
    val name = fleet?.s("name")?.ifEmpty { null } ?: Session.user.s("fleetName", "Ma flotte")

    Column(Modifier.fillMaxSize().background(Theme.bg)) {
        key(page) {
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = 18.dp, bottom = 32.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(name, style = txt(13f, FontWeight.SemiBold, Theme.gold))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(page.icon, null, tint = page.accent, modifier = Modifier.size(15.dp))
                        Text(page.section.uppercase(), style = txt(11.5f, FontWeight.Bold, page.accent))
                    }
                    Text(page.title, style = txt(30f, FontWeight.Bold, Color.White))
                    Text(page.subtitle, style = txt(14.5f, color = Theme.muted))
                }
                ErrorText(error)
                OkText(notice)
                val f = fleet
                if (f == null) Loading() else when (page) {
                    FleetPage.HOME -> HomePage(f, desk, ::go)
                    FleetPage.MAP -> LiveMapPage(f)
                    FleetPage.DRIVERS -> DriversPage(f, busy, filter, { filter = it }, act)
                    FleetPage.VEHICLES -> VehiclesPage(f, busy, filter, { filter = it }, act)
                    FleetPage.REVENUE -> ReportPage(false, f.s("name"), desk) { desk = it }
                    FleetPage.STATS -> ReportPage(true, f.s("name"), desk) { desk = it }
                    FleetPage.NEWS -> NewsPage(desk) { desk = it }
                    FleetPage.DOCUMENTS -> DocumentsPage(desk) { desk = it }
                    FleetPage.ACCOUNT -> SdCard {
                        Heading(f.s("name"))
                        Note("${f.a("drivers").count { it.b("accepted") }} chauffeur(s) · ${f.a("vehicles").size} véhicule(s)")
                        Gap(12)
                        GoldButton("Contacter l’assistance", filled = false) { WebFallback.open("/contact") }
                        Gap(8)
                        GoldButton("Se déconnecter", filled = false, danger = true) { Session.signOut() }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().background(Theme.card).border(1.dp, Theme.cardLine).padding(vertical = 8.dp)) {
            @Composable
            fun tab(title: String, icon: ImageVector, on: Boolean, tap: () -> Unit) = Column(
                Modifier.weight(1f).heightIn(min = 48.dp).clickable(onClick = tap),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
            ) {
                Icon(icon, null, tint = if (on) Theme.gold else Theme.muted, modifier = Modifier.size(20.dp))
                Text(title, style = txt(11f, FontWeight.SemiBold, if (on) Theme.gold else Theme.muted))
            }
            val main = listOf(FleetPage.HOME to "Accueil", FleetPage.DRIVERS to "Équipe", FleetPage.VEHICLES to "Autos", FleetPage.REVENUE to "Revenus")
            for ((p, title) in main) tab(title, p.icon, page == p) { go(p) }
            tab("Plus", Lucide.LayoutDashboard, main.none { it.first == page }) { menu = true }
        }
    }
    if (menu) FullSheet({ menu = false }, title = name) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for ((section, items) in FleetPage.entries.groupBy { it.section }) {
                Text(section, style = txt(13f, color = Theme.muted), modifier = Modifier.padding(top = 10.dp))
                for (p in items) Row(
                    Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(RoundedCornerShape(12.dp))
                        .background(if (p == page) p.accent.copy(alpha = 0.14f) else Color.Transparent).clickable { go(p) }.padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Icon(p.icon, null, tint = if (p == page) p.accent else Theme.text, modifier = Modifier.size(20.dp))
                    Text(p.title, style = txt(16.5f, FontWeight.Medium, if (p == page) p.accent else Theme.text))
                }
            }
        }
    }
}

// MARK: Accueil

@Composable
private fun HomePage(f: Json, desk: Json?, go: (FleetPage, String) -> Unit) {
    val drivers = f.a("drivers"); val vehicles = f.a("vehicles"); val day = f.o("today"); val files = desk?.a("files").orEmpty()
    Kpis(
        Kpi("Revenus chauffeurs aujourd’hui", euro(day.d("net")), "${day.i("count")} course(s) terminée(s)") { go(FleetPage.REVENUE, "Tous") },
        Kpi("En ligne", "${drivers.count { it.b("online") }}", "Chauffeurs disponibles") { go(FleetPage.DRIVERS, "En ligne") },
        Kpi("Hors ligne", "${drivers.count { it.b("accepted") && !it.b("online") }}", "Chauffeurs de la flotte") { go(FleetPage.DRIVERS, "Hors ligne") },
        Kpi("Véhicules libres", "${vehicles.count { !it.b("taken") }}", "Sur ${vehicles.size} véhicule(s)") { go(FleetPage.VEHICLES, "Disponibles") },
    )
    @Composable
    fun follow(title: String, value: String, tap: () -> Unit) = Box(Modifier.fillMaxWidth().clickable(onClick = tap).padding(vertical = 11.dp)) { InfoRow(title, value) }
    SdCard {
        Heading("À suivre")
        follow("Documents à compléter ou renouveler", if (desk == null) "…" else "${FLEET_DOCS.count { k -> docState(files.firstOrNull { it.s("kind") == k }) in FLEET_ALERTS }}") { go(FleetPage.DOCUMENTS, "Tous") }
        follow("Invitations en attente", "${drivers.count { !it.b("accepted") }}") { go(FleetPage.DRIVERS, "Invitations") }
        follow("Messages non lus", if (desk == null) "…" else "${desk.a("news").count { !it.present("read_at") }}") { go(FleetPage.NEWS, "Tous") }
    }
}

// MARK: Carte en direct

@Composable
private fun LiveMapPage(f: Json) {
    var query by remember { mutableStateOf("") }
    val cars = f.a("vehicles")
    fun plate(d: Json) = cars.firstOrNull { it.s("driver") == d.s("id") }?.s("plate").orEmpty()
    val located = f.a("drivers").filter { it.b("online") && it.o("location").present("lat") && matches("${it.s("name")} ${plate(it)}", query) }
    Field("Nom du chauffeur ou plaque", query, { query = it })
    MapPane(located.map { MapPin(it.s("name"), it.o("location").d("lat"), it.o("location").d("lng"), GOLD_ARGB) }, Modifier.fillMaxWidth().height(420.dp).clip(RoundedCornerShape(20.dp)))
    Note("${located.size} chauffeur(s) localisé(s)")
    for (d in located) SdCard { InfoRow(d.s("name", "Chauffeur"), plate(d).ifEmpty { "Sans véhicule" }) }
}

// MARK: Chauffeurs

@Composable
private fun DriversPage(f: Json, busy: Boolean, filter: String, setFilter: (String) -> Unit, act: FleetAct) {
    var email by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf<Json?>(null) }
    val vehicles = f.a("vehicles"); val all = f.a("drivers")
    fun car(d: Json) = vehicles.firstOrNull { it.s("driver") == d.s("id") }
    Kpis(
        Kpi("Chauffeurs", "${all.count { it.b("accepted") }}", "Membres de la flotte") { setFilter("Tous") },
        Kpi("En ligne", "${all.count { it.b("online") }}", "Disponibles en ce moment") { setFilter("En ligne") },
        Kpi("Invitations", "${all.count { !it.b("accepted") }}", "En attente de réponse") { setFilter("Invitations") },
        Kpi("Sans véhicule", "${all.count { it.b("accepted") && car(it) == null }}", "À équiper") { setFilter("Sans véhicule") },
    )
    SdCard {
        Heading("Inviter un chauffeur"); Gap(10)
        Field("E-mail de son compte chauffeur StrasDrive", email, { email = it }, keyboard = KeyboardType.Email); Gap(10)
        GoldButton("Envoyer l’invitation", enabled = email.contains("@"), loading = busy) { act("invite", json("email" to email.trim())) { email = "" } }; Gap(8)
        Note("Il reçoit une notification et un e-mail pour accepter ou refuser.")
    }
    Field("Nom ou immatriculation", query, { query = it })
    Choice("", listOf("Tous", "En ligne", "Hors ligne", "Sans véhicule", "Invitations"), filter, setFilter)
    val shown = all.filter { d ->
        matches("${d.s("name")} ${car(d)?.s("plate").orEmpty()}", query) && when (filter) {
            "En ligne" -> d.b("online")
            "Hors ligne" -> d.b("accepted") && !d.b("online")
            "Sans véhicule" -> d.b("accepted") && car(d) == null
            "Invitations" -> !d.b("accepted")
            else -> true
        }
    }
    if (shown.isEmpty()) Note("Aucun chauffeur correspondant.")
    for (d in shown) SdCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(d.s("name", "Chauffeur"), style = txt(16f, FontWeight.SemiBold))
                Note(car(d)?.let { "${it.s("model")} · ${it.s("plate")}" } ?: "Aucun véhicule attribué")
            }
            Pill(
                if (!d.b("accepted")) "Invitation" else if (d.b("online")) "En ligne" else "Hors ligne",
                if (!d.b("accepted")) Theme.warning else if (d.b("online")) Theme.ok else Theme.muted,
            )
        }
        Gap(10)
        if (!d.b("accepted")) { GoldButton("Renvoyer l’invitation", filled = false, enabled = !busy) { act("remind", json("driver" to d.s("id"))) {} }; Gap(8) }
        GoldButton(if (d.b("accepted")) "Retirer de la flotte" else "Annuler l’invitation", filled = false, danger = true, enabled = !busy) { confirm = d }
    }
    confirm?.let { d ->
        ConfirmDialog(
            title = "Retirer ${d.s("name", "ce chauffeur")} ?", message = "Son véhicule sera libéré et il ne fera plus partie de la flotte.", confirm = "Retirer",
            onConfirm = { confirm = null; act("remove", json("driver" to d.s("id"))) {} }, onDismiss = { confirm = null },
        )
    }
}

// MARK: Véhicules

@Composable
private fun VehiclesPage(f: Json, busy: Boolean, filter: String, setFilter: (String) -> Unit, act: FleetAct) {
    var query by remember { mutableStateOf("") }
    var adding by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf<Json?>(null) }
    val drivers = f.a("drivers"); val all = f.a("vehicles")
    Kpis(
        Kpi("Véhicules", "${all.size}", "Dans votre parc") { setFilter("Tous") },
        Kpi("Disponibles", "${all.count { !it.b("taken") }}", "Libres pour un chauffeur") { setFilter("Disponibles") },
        Kpi("Attribués", "${all.count { it.b("taken") }}", "En service") { setFilter("Attribués") },
    )
    if (adding) SdCard { VehicleForm(null, busy, { adding = false }) { act("vehicle", it) { adding = false } } }
    else GoldButton("Ajouter un véhicule") { adding = true }
    Field("Plaque ou modèle", query, { query = it })
    Choice("", listOf("Tous", "Disponibles", "Attribués"), filter, setFilter)
    val shown = all.filter { matches("${it.s("model")} ${it.s("plate")}", query) && (filter == "Tous" || (filter == "Attribués") == it.b("taken")) }
    if (shown.isEmpty()) Note("Aucun véhicule correspondant.")
    for (v in shown) key(v.s("id")) {
        val specs = v.o("specs")
        SdCard {
            Vehicle3D(v.s("model"), specs)
            Gap(8)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(v.s("model"), style = txt(16f, FontWeight.SemiBold))
                    Note(v.s("plate"))
                }
                Pill(if (v.b("taken")) drivers.firstOrNull { it.s("id") == v.s("driver") }?.s("name") ?: "Attribué" else "Disponible", if (v.b("taken")) Theme.gold else Theme.ok)
            }
            Gap(6)
            if (specs.s("energy").isEmpty()) Note("Caractéristiques à compléter", Theme.warning)
            else Note("${specs.s("energy")} · ${specs.i("seats")} places · depuis le ${frenchDay(specs.s("firstRegistration"))}")
            Gap(10)
            if (editing == v.s("id")) VehicleForm(v, busy, { editing = "" }) { act("vehicle_update", it.with("id", v.s("id"))) { editing = "" } }
            else {
                GoldButton("Modifier", filled = false, enabled = !busy) { editing = v.s("id") }
                Gap(8)
                if (v.b("taken")) GoldButton("Libérer le véhicule", filled = false, enabled = !busy) { act("release", json("id" to v.s("id"), "driver" to v.s("driver"))) {} }
                else GoldButton("Supprimer", filled = false, danger = true, enabled = !busy) { confirm = v }
            }
        }
    }
    confirm?.let { v ->
        ConfirmDialog(
            title = "Supprimer ${v.s("model")} ?", message = "Immatriculation ${v.s("plate")}. Les relevés passés sont conservés.", confirm = "Supprimer",
            onConfirm = { confirm = null; act("vehicle_delete", json("id" to v.s("id"))) {} }, onDismiss = { confirm = null },
        )
    }
}

/** Ajout ou modification. Le serveur vérifie les normes VTC et refuse un véhicule non conforme en donnant les motifs. */
@Composable
private fun VehicleForm(vehicle: Json?, busy: Boolean, cancel: () -> Unit, save: (Json) -> Unit) {
    val s = remember { vehicle?.o("specs") ?: Json() }
    var model by remember { mutableStateOf(vehicle?.s("model").orEmpty()) }
    var plate by remember { mutableStateOf(vehicle?.s("plate").orEmpty()) }
    var energy by remember { mutableStateOf(s.s("energy")) }
    var color by remember { mutableStateOf(s.s("color", "Noir")) }
    var date by remember { mutableStateOf(s.s("firstRegistration")) }
    var seats by remember { mutableStateOf(s.s("seats")) }
    var doors by remember { mutableStateOf(s.s("doors")) }
    var length by remember { mutableStateOf(s.s("length")) }
    var width by remember { mutableStateOf(s.s("width")) }
    var power by remember { mutableStateOf(s.s("power")) }
    // Plaque complète : le serveur retrouve la fiche du véhicule et remplit les cases.
    val code = plate.filter { it in 'A'..'Z' || it in '0'..'9' }
    var asked by remember { mutableStateOf(code) }
    var search by remember { mutableStateOf("") }
    LaunchedEffect(code) {
        if (code == asked || !Regex("[A-Z]{2}[0-9]{3}[A-Z]{2}").matches(code)) return@LaunchedEffect
        asked = code; search = "Recherche du véhicule…"
        try {
            val r = FleetAPI.fleet("plate", json("plate" to code))
            fun fill(key: String, set: (String) -> Unit) { r.s(key).takeIf { it.isNotEmpty() }?.let(set) }
            fill("model") { model = it }; fill("energy") { energy = it }; fill("color") { color = it }; fill("firstRegistration") { date = it }
            fill("seats") { seats = it }; fill("doors") { doors = it }; fill("power") { power = it }
            search = "Fiche remplie avec la plaque. Vérifiez-la, puis enregistrez."
        } catch (e: CancellationException) { throw e } catch (e: Exception) { search = e.userMessage() }
    }
    // La photo suit le modèle, une fois la saisie terminée.
    var preview by remember { mutableStateOf("") }
    LaunchedEffect(model) { if (vehicle == null) { delay(900); preview = model.trim().takeIf { ' ' in it }.orEmpty() } }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Heading(if (vehicle == null) "Ajouter un véhicule" else "Modifier le véhicule")
        Field("Immatriculation (AB-123-CD)", plate, { plate = it.uppercase() })
        if (search.isNotEmpty()) Note(search)
        if (preview.isNotEmpty()) Vehicle3D(preview, json("color" to color))
        Field("Marque et modèle", model, { model = it })
        Choice("Énergie", FLEET_ENERGIES, energy) { energy = it }
        DayField("1re immatriculation", date, max = today()) { date = it }
        Field("Places (conducteur compris)", seats, { seats = it }, keyboard = KeyboardType.Number)
        Choice("Couleur", FLEET_COLORS, color) { color = it }
        if (energy == "Essence" || energy == "Diesel") {
            Field("Portes", doors, { doors = it }, keyboard = KeyboardType.Number)
            Field("Longueur (m)", length, { length = it }, keyboard = KeyboardType.Decimal)
            Field("Largeur (m)", width, { width = it }, keyboard = KeyboardType.Decimal)
            Field("Puissance (kW, case P.2)", power, { power = it }, keyboard = KeyboardType.Number)
        }
        Note("Un véhicule qui ne respecte pas les normes VTC est refusé.")
        GoldButton("Enregistrer", enabled = model.isNotBlank() && plate.length >= 2 && energy.isNotEmpty() && seats.isNotEmpty() && date.isNotEmpty(), loading = busy) {
            save(json("model" to model.trim(), "plate" to plate.trim(), "energy" to energy, "color" to color, "firstRegistration" to date, "seats" to seats, "doors" to doors, "length" to length, "width" to width, "power" to power))
        }
        GoldButton("Annuler", filled = false, onClick = cancel)
    }
}

// MARK: Revenus et Performances

private class Line(val label: String, val trips: Int, val net: Double, val hours: Double)

@Composable
private fun ReportPage(stats: Boolean, fleetName: String, desk: Json?, setDesk: (Json) -> Unit) {
    var from by remember { mutableStateOf(today()) }
    var to by remember { mutableStateOf(today()) }
    var rows by remember { mutableStateOf<List<Json>?>(null) }
    var error by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var group by remember { mutableStateOf("Tous") }
    LaunchedEffect(from, to) {
        rows = null; error = ""
        try { rows = FleetAPI.report(from, to) } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.weight(1f)) { DayField("Du", from, max = to) { from = it } }
        Box(Modifier.weight(1f)) { DayField("Au", to, min = from) { to = it } }
    }
    ErrorText(error)
    if (stats && desk != null) CashLimit(desk, setDesk)
    val r = rows ?: run { if (error.isEmpty()) Loading(); return }
    if (!stats) {
        val gross = r.sumOf { it.d("gross") }; val net = r.sumOf { it.d("net") }
        Kpis(
            Kpi("Montant TTC", euro(gross), "${r.sumOf { it.i("trips") }} courses terminées"),
            Kpi("dont TVA 10 %", euro(gross / 11), "HT : ${euro(gross - gross / 11)}"),
            Kpi("Commission et frais", euro(gross - net), "StrasDrive et paiement"),
            Kpi("Revenus chauffeurs", euro(net), "Après commission"),
        )
        GoldButton("Exporter le relevé (CSV, Excel)", filled = false, enabled = r.isNotEmpty()) {
            try { exportReport(r, from, to, fleetName) } catch (_: Exception) { error = "Export impossible, réessayez." }
        }
    }
    Field("Rechercher", query, { query = it })
    if (stats) Choice("", listOf("Tous", "Chauffeurs", "Véhicules"), group) { group = it }
    val byCar = stats && group == "Véhicules"
    val lines = r.groupBy { if (byCar) it.s("vehicle", "Véhicule") else it.s("driver_id") }.map { (k, list) ->
        Line(if (byCar) k else list.first().s("driver", "Chauffeur"), list.sumOf { it.i("trips") }, list.sumOf { it.d("net") }, list.sumOf { it.d("hours") })
    }.filter { matches(it.label, query) }
    if (lines.isEmpty()) Note("Aucune course terminée sur cette période.")
    for (l in lines) SdCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(l.label, style = txt(16f, FontWeight.SemiBold))
                Note("${l.trips} courses" + if (stats) " · ${hours(l.hours)} h en ligne" else "")
            }
            Text(euro(l.net), style = txt(16f, FontWeight.Bold, Theme.gold))
        }
    }
}

@Composable
private fun CashLimit(desk: Json, setDesk: (Json) -> Unit) {
    val scope = rememberCoroutineScope()
    var limit by remember { mutableStateOf(desk.s("cashLimit")) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    SdCard {
        Heading("Limite par course en espèces · ${if (desk.present("cashLimit")) euro(desk.d("cashLimit")) else "Désactivée"}"); Gap(10)
        Field("Maximum en euros · 0 pour bloquer, vide pour désactiver", limit, { limit = it }, keyboard = KeyboardType.Decimal)
        ErrorText(error); Gap(10)
        GoldButton("Enregistrer la limite", filled = false, loading = saving) {
            saving = true; error = ""
            scope.launch {
                try { setDesk(FleetAPI.desk("cash", json("limit" to limit.trim().replace(',', '.')))) } catch (e: Exception) { error = e.userMessage() }
                saving = false
            }
        }
    }
}

/** Même fichier que sur le site : séparateur « ; », virgule décimale. */
private fun exportReport(rows: List<Json>, from: String, to: String, fleetName: String) {
    fun n(v: Double) = "%.2f".format(java.util.Locale.US, v).replace('.', ',')
    fun cell(v: String) = if (v.any { it in ";\"\n" }) "\"" + v.replace("\"", "\"\"") + "\"" else v
    val lines = mutableListOf(listOf("Chauffeur", "Véhicule", "Courses", "Heures en ligne", "Montant TTC (€)", "dont TVA 10 % (€)", "Montant HT (€)", "Commission et frais (€)", "Revenus chauffeur (€)"))
    for (x in rows) {
        val g = x.d("gross"); val net = x.d("net")
        lines += listOf(x.s("driver"), x.s("vehicle"), "${x.i("trips")}", hours(x.d("hours")), n(g), n(g / 11), n(g - g / 11), n(g - net), n(net))
    }
    val file = File(Host.app.cacheDir, "releve-${fleetName.replace(Regex("[^\\p{L}\\p{N}]+"), "-")}-$from-au-$to.csv")
    file.writeText("\uFEFF" + lines.joinToString("\r\n") { it.joinToString(";", transform = ::cell) })
    Browser.shareFile(file, "text/csv")
}

// MARK: Messagerie

@Composable
private fun NewsPage(desk: Json?, setDesk: (Json) -> Unit) {
    val scope = rememberCoroutineScope()
    var filter by remember { mutableStateOf("Tous") }
    var error by remember { mutableStateOf("") }
    Choice("", listOf("Tous", "Non lus"), filter) { filter = it }
    ErrorText(error)
    if (desk == null) { Loading(); return }
    val news = desk.a("news").filter { filter == "Tous" || !it.present("read_at") }
    if (news.isEmpty()) Note("Aucun message à afficher.")
    for (m in news) SdCard {
        val unread = !m.present("read_at")
        Text(m.s("message"), style = txt(15.5f, if (unread) FontWeight.SemiBold else FontWeight.Normal))
        Gap(6); Note(shortDate(m.s("created_at")))
        if (unread) {
            Gap(10)
            GoldButton("Marquer comme lu", filled = false) {
                scope.launch { try { setDesk(FleetAPI.desk("read", json("id" to m.s("id")))) } catch (e: Exception) { error = e.userMessage() } }
            }
        }
    }
}

// MARK: Documents

@Composable
private fun DocumentsPage(desk: Json?, setDesk: (Json) -> Unit) {
    if (desk == null) { Loading(); return }
    val files = desk.a("files")
    val states = FLEET_DOCS.map { k -> docState(files.firstOrNull { it.s("kind") == k }) }
    Kpis(
        Kpi("À jour", "${states.count { it !in FLEET_ALERTS }}", "Sur ${FLEET_DOCS.size} pièces obligatoires"),
        Kpi("À déposer ou refusés", "${states.count { it in listOf("À déposer", "Refusé", "Expiré") }}", "Bloquent l’activité"),
        Kpi("Expirent bientôt", "${states.count { it == "Expire bientôt" }}", "Dans les 30 jours"),
    )
    Note("Une alerte apparaît 30 jours avant l’échéance. Pensez à indiquer la date de fin de validité.")
    GoldButton("Consulter les conditions générales", filled = false) { WebFallback.open("/terms") }
    for (kind in FLEET_DOCS) key(kind) { DocumentCard(kind, files.firstOrNull { it.s("kind") == kind }, setDesk) }
}

@Composable
private fun DocumentCard(kind: String, file: Json?, setDesk: (Json) -> Unit) {
    val scope = rememberCoroutineScope()
    var picked by remember { mutableStateOf<Uri?>(null) }
    var pickedName by remember { mutableStateOf("") }
    var expiry by remember { mutableStateOf(file?.s("expiry").orEmpty()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            picked = uri
            pickedName = Host.app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null } ?: "document.pdf"
        }
    }
    fun run(work: suspend () -> Unit) {
        busy = true; error = ""
        scope.launch { try { work() } catch (e: Exception) { error = e.userMessage() }; busy = false }
    }
    val state = docState(file)
    SdCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { Heading(kind) }
            Pill(state, if (state in listOf("À déposer", "Refusé", "Expiré")) Theme.danger else if (state == "Expire bientôt") Theme.warning else Theme.ok)
        }
        Gap(8)
        if (file != null) {
            Note(listOf(file.s("name"), file.s("review"), file.s("reason"), file.s("expiry").let { if (it.isEmpty()) "" else "Échéance ${frenchDay(it)}" }).filter { it.isNotEmpty() }.joinToString(" · "))
            Gap(10)
            GoldButton("Télécharger", filled = false, enabled = !busy) {
                run {
                    val d = FleetAPI.desk("download", json("kind" to kind))
                    val data = Base64.decode(d.s("file"), Base64.DEFAULT)
                    if (data.isEmpty()) throw NativeError("Document indisponible")
                    val out = File(Host.app.cacheDir, File(d.s("name", "document.pdf")).name)
                    withContext(Dispatchers.IO) { out.writeBytes(data) }
                    Browser.shareFile(out, "application/pdf")
                }
            }
            Gap(8)
        }
        GoldButton(pickedName.ifEmpty { "Choisir un PDF · 2 Mo maximum" }, filled = false) { picker.launch(arrayOf("application/pdf")) }
        Gap(10)
        DayField("Échéance facultative", expiry) { expiry = it }
        ErrorText(error); Gap(10)
        GoldButton(if (file == null) "Déposer" else "Remplacer", enabled = picked != null, loading = busy) {
            val uri = picked ?: return@GoldButton
            run {
                val data = withContext(Dispatchers.IO) { Host.app.contentResolver.openInputStream(uri)?.use { it.readBytes() } } ?: throw NativeError("Lecture du PDF impossible")
                if (!data.take(5).toByteArray().contentEquals("%PDF-".toByteArray())) throw NativeError("Choisissez un fichier PDF.")
                if (data.size > 2 * 1024 * 1024) throw NativeError("Choisissez un PDF de 2 Mo maximum.")
                setDesk(FleetAPI.desk("upload", json("kind" to kind, "name" to pickedName, "file" to Base64.encodeToString(data, Base64.NO_WRAP), "expiry" to expiry)))
                picked = null; pickedName = ""
            }
        }
    }
}

// MARK: Côté chauffeur : invitation et choix du véhicule

/** Bandeau du menu chauffeur, visible seulement quand une flotte l'a invité. */
@Composable
fun FleetInvitationBanner(open: () -> Unit) {
    var name by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { try { FleetAPI.fleet("view").let { if (it.s("role") == "invited") name = it.s("name", "Une flotte") } } catch (_: Exception) { } }
    if (name.isNotEmpty()) Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Theme.gold.copy(alpha = 0.12f))
            .border(1.dp, Theme.gold, RoundedCornerShape(16.dp)).clickable(onClick = open).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text("Invitation à rejoindre une flotte", style = txt(15.5f, FontWeight.Bold, Color.White))
        Text("$name · Répondre", style = txt(13.5f, color = Theme.gold))
    }
}

@Composable
fun FleetMemberView() {
    val scope = rememberCoroutineScope()
    var fleet by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        while (true) {
            try { val latest = FleetAPI.fleet("view"); if (!busy) fleet = latest } catch (e: CancellationException) { throw e } catch (e: Exception) { if (fleet == null) error = e.userMessage() }
            delay(15_000)
        }
    }
    fun act(action: String, payload: Json = Json()) {
        if (busy) return
        busy = true; error = ""
        scope.launch { try { fleet = FleetAPI.fleet(action, payload) } catch (e: Exception) { error = e.userMessage() }; busy = false }
    }
    Screen("Ma flotte") {
        ErrorText(error)
        val f = fleet
        if (f == null) { if (error.isEmpty()) Loading() } else when (f.s("role")) {
            "invited" -> SdCard {
                Heading("Invitation à rejoindre ${f.s("name")}"); Gap(8)
                Note("Si vous acceptez, le gérant voit vos courses et votre position quand vous êtes en ligne."); Gap(12)
                GoldButton("Accepter", loading = busy) { act("accept") }; Gap(8)
                GoldButton("Refuser", filled = false, enabled = !busy) { act("decline") }
            }
            "driver" -> {
                Heading(f.s("name"))
                val all = f.a("vehicles"); val me = f.s("me"); val mine = all.any { it.s("driver") == me }
                if (all.isEmpty()) Note("Aucun véhicule enregistré.")
                for (v in all) key(v.s("id")) {
                    val own = v.s("driver") == me
                    SdCard {
                        Vehicle3D(v.s("model"), v.o("specs"))
                        Gap(8)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) { Text(v.s("model"), style = txt(16f, FontWeight.SemiBold)); Note(v.s("plate")) }
                            Pill(if (own) "Votre véhicule" else if (v.b("taken")) "Occupé" else "Disponible", if (own) Theme.gold else if (v.b("taken")) Theme.muted else Theme.ok)
                        }
                        if (own) { Gap(10); GoldButton("Libérer", filled = false, enabled = !busy) { act("release", json("id" to v.s("id"), "driver" to me)) } }
                        else if (!mine && !v.b("taken")) { Gap(10); GoldButton("Choisir", enabled = !busy) { act("claim", json("id" to v.s("id"))) } }
                    }
                }
            }
            else -> Note("Aucun rattachement pour ce compte. Votre gérant peut vous inviter avec votre adresse e-mail chauffeur.")
        }
    }
}
