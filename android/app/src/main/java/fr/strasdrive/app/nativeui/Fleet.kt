package fr.strasdrive.app.nativeui

import android.app.DatePickerDialog
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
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

private fun today(plusDays: Long = 0): String = LocalDate.now(ZoneId.of("Europe/Paris")).plusDays(plusDays).toString()
private fun frenchDay(day: String): String = day.take(10).split("-").let { if (it.size == 3) "${it[2]}/${it[1]}/${it[0]}" else day }
private fun plain(text: String) = Normalizer.normalize(text, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()
private fun matches(text: String, query: String) = plain(text).contains(plain(query.trim()))
private fun hours(h: Double) = "%.1f".format(java.util.Locale.US, h).replace('.', ',')

private enum class FleetPage(val title: String, val section: String, val subtitle: String, val accent: Color, val icon: ImageVector) {
    HOME("Accueil", "Pilotage", "L’activité de votre flotte en temps réel", rgb(0xFFFFFF), Lucide.LayoutDashboard),
    MAP("Carte en direct", "Pilotage", "Position de vos chauffeurs en ligne", rgb(0xFFFFFF), Lucide.MapPin),
    DRIVERS("Chauffeurs", "Équipe", "Invitez, suivez et gérez vos chauffeurs", rgb(0xE9A23B), Lucide.Users),
    VEHICLES("Véhicules", "Équipe", "Votre parc et les attributions", rgb(0xFFFFFF), Lucide.Car),
    REVENUE("Revenus", "Argent", "Montants TTC, TVA 10 % et revenus des chauffeurs", rgb(0x3FBF87), Lucide.Wallet),
    STATS("Performances", "Argent", "Courses et heures en ligne par chauffeur ou véhicule", rgb(0xFFFFFF), Lucide.ChartColumn),
    NEWS("Messagerie", "Société", "Messages de StrasDrive", rgb(0xFFFFFF), Lucide.Mail),
    DOCUMENTS("Documents", "Société", "Pièces obligatoires de la société et leurs échéances", rgb(0xFF5C5C), Lucide.FileText),
    ACCOUNT("Compte société", "Société", "Informations et accès de votre compte", rgb(0xFFFFFF), Lucide.Settings),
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

/** Seul un véhicule validé par StrasDrive peut être choisi. Sans statut : base pas encore mise à jour. */
private fun usable(v: Json) = v.s("status").let { it.isEmpty() || it == "approved" }

/** Photos ajoutées par StrasDrive à la validation. */
@Composable
fun VehiclePhotos(v: Json) {
    val urls = if (v.s("status") == "approved") v.strings("photos") else emptyList()
    if (urls.isEmpty()) Box(Modifier.fillMaxWidth().height(90.dp), contentAlignment = Alignment.Center) { Note("Photos ajoutées à la validation") }
    else Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (url in urls) key(url) {
            Box(Modifier.size(280.dp, 180.dp).clip(RoundedCornerShape(14.dp)).background(Theme.line)) { RemoteImage(url, Modifier.fillMaxSize(), crop = true) }
        }
    }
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
                    Text(name, style = txt(13f, FontWeight.SemiBold, Theme.accent))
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
                        GoldButton("Contacter l’assistance", filled = false) { Browser.open("https://strasdrive.fr/contact") }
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
                Icon(icon, null, tint = if (on) Theme.accent else Theme.muted, modifier = Modifier.size(20.dp))
                Text(title, style = txt(11f, FontWeight.SemiBold, if (on) Theme.accent else Theme.muted))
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
        Kpi("Véhicules libres", "${vehicles.count { !it.b("taken") && usable(it) }}", "Sur ${vehicles.size} véhicule(s)") { go(FleetPage.VEHICLES, "Disponibles") },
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
    MapPane(located.map { MapPin(it.s("name"), it.o("location").d("lat"), it.o("location").d("lng"), MARK_GREEN) }, Modifier.fillMaxWidth().height(420.dp).clip(RoundedCornerShape(20.dp)))
    Note("${located.size} chauffeur(s) localisé(s)")
    for (d in located) SdCard { InfoRow(d.s("name", "Chauffeur"), plate(d).ifEmpty { "Sans véhicule" }) }
}

// MARK: Chauffeurs

@Composable
private fun DriversPage(f: Json, busy: Boolean, filter: String, setFilter: (String) -> Unit, act: FleetAct) {
    var email by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf<Json?>(null) }
    var docsOf by remember { mutableStateOf<Json?>(null) }
    docsOf?.let { DriverDocs(it) { docsOf = null } }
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
        if (d.b("accepted")) { GoldButton("Documents du chauffeur", filled = false) { docsOf = d }; Gap(8) }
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
        Kpi("Disponibles", "${all.count { !it.b("taken") && usable(it) }}", "Libres pour un chauffeur") { setFilter("Disponibles") },
        Kpi("Attribués", "${all.count { it.b("taken") }}", "En service") { setFilter("Attribués") },
    )
    if (adding) SdCard { VehicleForm(null, busy, { adding = false }) { act("vehicle", it) { adding = false } } }
    else GoldButton("Ajouter un véhicule") { adding = true }
    Field("Plaque ou modèle", query, { query = it })
    Choice("", listOf("Tous", "Disponibles", "Attribués", "En vérification"), filter, setFilter)
    val shown = all.filter { matches("${it.s("model")} ${it.s("plate")}", query) && when (filter) { "Disponibles" -> !it.b("taken") && usable(it); "Attribués" -> it.b("taken"); "En vérification" -> !usable(it); else -> true } }
    if (shown.isEmpty()) Note("Aucun véhicule correspondant.")
    for (v in shown) key(v.s("id")) {
        val specs = v.o("specs")
        SdCard {
            VehiclePhotos(v)
            Gap(8)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(v.s("model").ifEmpty { v.s("plate") }, style = txt(16f, FontWeight.SemiBold))
                    Note(v.s("plate"))
                }
                Pill(if (v.b("taken")) drivers.firstOrNull { it.s("id") == v.s("driver") }?.s("name") ?: "Attribué" else if (usable(v)) "Disponible" else if (v.s("status") == "refused") "Refusé" else "En vérification", if (v.b("taken")) Theme.accent else if (usable(v)) Theme.ok else Theme.warning)
            }
            if (v.s("status") == "refused") { Gap(6); Note("Motif : ${v.s("reason")}. Corrigez la plaque pour la renvoyer.", Theme.warning) }
            Gap(6)
            if (vehicleFacts(specs).isNotEmpty()) Note(vehicleFacts(specs))
            Gap(10)
            if (editing == v.s("id")) VehicleForm(v, busy, { editing = "" }) { act("vehicle_update", it.with("id", v.s("id"))) { editing = "" } }
            else {
                if (v.b("taken")) GoldButton("Libérer le véhicule", filled = false, enabled = !busy) { act("release", json("id" to v.s("id"), "driver" to v.s("driver"))) {} }
                else {
                    GoldButton("Changer la plaque", filled = false, enabled = !busy) { editing = v.s("id") }
                    Gap(8)
                    GoldButton("Supprimer", filled = false, danger = true, enabled = !busy) { confirm = v }
                }
            }
        }
    }
    confirm?.let { v ->
        ConfirmDialog(
            title = "Supprimer ce véhicule ?", message = "Immatriculation ${v.s("plate")}. Les relevés passés sont conservés.", confirm = "Supprimer",
            onConfirm = { confirm = null; act("vehicle_delete", json("id" to v.s("id"))) {} }, onDismiss = { confirm = null },
        )
    }
}

/** Le gérant ne donne que la plaque : StrasDrive remplit la fiche et les photos à la validation. */
@Composable
private fun VehicleForm(vehicle: Json?, busy: Boolean, cancel: () -> Unit, save: (Json) -> Unit) {
    var plate by remember { mutableStateOf(vehicle?.s("plate").orEmpty()) }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Heading(if (vehicle == null) "Ajouter un véhicule" else "Changer la plaque")
        Field("Immatriculation (AB-123-CD)", plate, { plate = it.uppercase() })
        Note("StrasDrive vérifie le véhicule, puis ajoute sa fiche et ses photos.")
        GoldButton("Envoyer en vérification", enabled = plate.trim().length >= 2, loading = busy) { save(json("plate" to plate.trim())) }
        GoldButton("Annuler", filled = false, onClick = cancel)
    }
}

/** Caractéristiques lisibles d’un véhicule validé. */
fun vehicleFacts(s: Json) = listOfNotNull(
    s.s("energy").ifEmpty { null }, s.s("color").ifEmpty { null },
    s.i("seats").takeIf { it > 0 }?.let { "$it places" },
    s.s("firstRegistration").ifEmpty { null }?.let { "depuis le ${frenchDay(it)}" },
    s.i("doors").takeIf { it > 0 }?.let { "$it portes" }, s.i("power").takeIf { it > 0 }?.let { "$it kW" },
).joinToString(" · ")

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
            Text(euro(l.net), style = txt(16f, FontWeight.Bold, Theme.accent))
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
    GoldButton("Consulter les conditions générales", filled = false) { Browser.open("https://strasdrive.fr/terms") }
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

private fun docState(status: String) = when (status) {
    "approved" -> "Validé" to Theme.ok
    "refused" -> "Refusé" to Theme.danger
    "pending" -> "En attente" to Theme.warning
    else -> "À envoyer" to Theme.muted
}

/** Invitation, puis « Gérer la flotte » : véhicule, documents remis au gérant, contact, départ. */
@Composable
fun FleetMemberView() {
    val scope = rememberCoroutineScope()
    var fleet by remember { mutableStateOf<Json?>(null) }
    var member by remember { mutableStateOf(Json()) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var target by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf("") }
    var leaving by remember { mutableStateOf(false) }
    var open by remember { mutableStateOf<Json?>(null) }
    var papers by remember { mutableStateOf<Json?>(null) }
    val nav = LocalNav.current
    LaunchedEffect(Unit) {
        while (true) {
            try {
                val latest = FleetAPI.fleet("view")
                if (!busy) fleet = latest
                if (latest.s("role") == "driver") { val details = FleetAPI.fleet("member"); if (sending.isEmpty()) member = details
                    try { papers = NativeAPI.call("GET", "/drivers/me/documents").o("page") } catch (e: CancellationException) { throw e } catch (_: Exception) { } }
            } catch (e: CancellationException) { throw e } catch (e: Exception) { if (fleet == null) error = e.userMessage() }
            delay(15_000)
        }
    }
    fun act(action: String, payload: Json = Json()) {
        if (busy) return
        busy = true; error = ""
        scope.launch {
            try {
                fleet = FleetAPI.fleet(action, payload)
                if (action == "accept") member = FleetAPI.fleet("member")
                MenuBadge.refresh()
            } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val type = target
        if (uri != null && type.isNotEmpty()) {
            sending = type; error = ""
            scope.launch {
                var path = ""
                try {
                    val user = Session.user.s("id").ifEmpty { throw NativeError("Session indisponible, reconnectez-vous.") }
                    val data = withContext(Dispatchers.IO) { Host.app.contentResolver.openInputStream(uri)?.use { it.readBytes() } }
                    if (data == null || data.size > 10 * 1024 * 1024) throw NativeError("Fichier illisible ou trop lourd (10 Mo maximum).")
                    val mime = Host.app.contentResolver.getType(uri) ?: "image/jpeg"
                    val ext = mapOf("application/pdf" to "pdf", "image/png" to "png", "image/webp" to "webp", "image/heic" to "heic", "image/jpeg" to "jpg")[mime] ?: throw NativeError("Choisissez un PDF ou une photo.")
                    val file = "$user/flotte-$type-${System.currentTimeMillis()}.$ext"
                    StorageUpload.put("driver-documents", file, data, mime); path = file
                    member = FleetAPI.fleet("doc_send", json("type" to type, "path" to path)); open = null; MenuBadge.refresh()
                } catch (e: Exception) {
                    error = e.userMessage()
                    if (path.isNotEmpty()) StorageUpload.remove("driver-documents", path)
                }
                sending = ""
            }
        }
    }
    val role = fleet?.s("role").orEmpty()
    fun initials(name: String) = name.split(" ").filter { it.isNotEmpty() }.take(2).joinToString("") { it.take(1) }.uppercase()
    @Composable
    fun face(name: String, size: Int) = Box(Modifier.size(size.dp).clip(CircleShape).background(rgb(0x2B3F4E)), contentAlignment = Alignment.Center) { Text(initials(name), style = txt(size * 0.33f, FontWeight.Bold)) }
    fun photo(v: Json) = if (v.s("status") == "approved") v.strings("photos").firstOrNull().orEmpty() else ""
    Screen(if (role == "invited") "Invitation" else "Flotte") {
        if (open == null) ErrorText(error)
        val f = fleet
        if (f == null) { if (error.isEmpty()) Loading() } else when (role) {
            "invited" -> {
                Column(Modifier.fillMaxWidth().padding(top = 26.dp, bottom = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    face(f.s("name"), 84)
                    Text("${f.s("name", "Une flotte")}\nvous invite", style = txt(24f, FontWeight.Bold), textAlign = TextAlign.Center)
                }
                RpBox {
                    val points = listOf(Triple(Lucide.Car, "Vous roulez avec ses véhicules", ""), Triple(Lucide.MapPin, "Le gérant voit votre position", "Quand vous êtes en ligne"), Triple(Lucide.Route, "Il voit aussi vos courses", ""), Triple(Lucide.LogOut, "Vous partez quand vous voulez", ""))
                    points.forEachIndexed { i, (icon, title, text) ->
                        if (i > 0) RpLine()
                        Row(Modifier.fillMaxWidth().heightIn(min = 54.dp).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) { Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp)); RpText(title, text, Modifier.weight(1f)) }
                    }
                }
                RpButton("Rejoindre la flotte", busy = busy) { act("accept") }
                RpButton("Refuser", white = false, enabled = !busy) { act("decline") }
            }
            "driver" -> {
                val manager = member.o("manager")
                RpBox {
                    Row(Modifier.fillMaxWidth().heightIn(min = 70.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        face(manager.s("name").ifEmpty { f.s("name") }, 44)
                        RpText(f.s("name"), if (manager.s("name").isEmpty()) "" else "Gérant : ${manager.s("name")}", Modifier.weight(1f))
                        if (manager.s("phone").isNotEmpty()) RpRound(Lucide.Phone, "Appeler le gérant") { Browser.dial(manager.s("phone")) }
                        if (manager.s("email").isNotEmpty()) RpRound(Lucide.Mail, "Écrire au gérant") {
                            try { Host.activity?.startActivity(android.content.Intent(android.content.Intent.ACTION_SENDTO, Uri.parse("mailto:${manager.s("email")}"))) } catch (_: Exception) { }
                        }
                    }
                }
                val me = f.s("me"); val mine = f.a("vehicles").firstOrNull { it.s("driver") == me }; val others = f.a("vehicles").filter { it.s("driver") != me }
                if (mine != null) DrivenCar(photo(mine), mine.o("specs").s("color")) {
                    Row(Modifier.padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Column(Modifier.weight(1f)) { Text(mine.s("model").ifEmpty { mine.s("plate") }, style = txt(20f, FontWeight.Bold), maxLines = 1); Text(plateText(mine.s("plate")), style = txt(13f, color = Theme.muted)) }
                        RpSmall("Libérer", enabled = !busy) { act("release", json("id" to mine.s("id"), "driver" to me)) }
                    }
                } else RpNote(if (others.isNotEmpty()) "Prenez un véhicule en bas de la page." else "Le gérant n’a pas encore ajouté de véhicule.")
                val documents = member.a("documents")
                if (documents.isNotEmpty()) {
                    RpTitle("Documents")
                    RpBox {
                        for (d in documents) key(d.s("type")) {
                            val (text, dot) = when (d.s("status")) { "approved" -> "Validé" to "ok"; "pending" -> "En vérification" to "wait"; "refused" -> "Refusé" to "bad"; else -> "Ajouter" to null }
                            DpLink(if (d.s("type") == "other" && d.s("status") == "missing") Lucide.Plus else documentIcon(d.s("type")), memberDocName(d), if (sending == d.s("type")) "Envoi…" else text, if (dot == "bad") Theme.danger else Theme.muted, dot) { error = ""; open = d }
                            RpLine()
                        }
                        val todo = papers?.a("todo").orEmpty(); val summary = papers?.s("summary").orEmpty()
                        DpLink(DriverIcons.Folder, "Documents StrasDrive", summary, dot = if (papers == null) null else if (todo.any { it.s("tone") == "bad" }) "bad" else if (todo.isNotEmpty()) "warn" else if (summary == "À jour") "ok" else "wait") { nav.push { DriverDocumentsView() } }
                    }
                }
                if (others.isNotEmpty()) {
                    RpTitle(if (mine != null) "Changer de véhicule" else "Prendre un véhicule")
                    RpBox {
                        others.forEachIndexed { i, v ->
                            if (i > 0) RpLine()
                            val free = !v.b("taken") && usable(v)
                            Row(Modifier.fillMaxWidth().heightIn(min = 68.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                                CarPicture(photo(v), v.o("specs").s("color"), small = true)
                                RpText(v.s("model").ifEmpty { v.s("plate") }, plateText(v.s("plate")), Modifier.weight(1f))
                                if (free) RpSmall("Prendre", white = true, enabled = !busy) { act(if (mine != null) "switch" else "claim", json("id" to v.s("id"))) }
                                else Text(if (v.b("taken")) "Occupé" else "En vérification", style = txt(13.5f, color = Theme.muted))
                            }
                        }
                    }
                }
                Text("Quitter la flotte", style = txt(15.5f, FontWeight.Bold, Theme.danger), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().clickable(enabled = !busy) { leaving = true }.padding(vertical = 12.dp))
            }
            else -> RpNote("Vous ne faites partie d’aucune flotte. Un gérant peut vous inviter avec votre adresse e-mail chauffeur.")
        }
    }
    open?.let { d ->
        RpSheet(memberDocName(d), { open = null }) {
            if (d.s("reason").isNotEmpty()) Text("Refusé : ${d.s("reason")}", style = txt(14.5f, color = Theme.danger))
            if (d.s("url").isNotEmpty()) RpButton("Voir le document", white = false) { Browser.open(d.s("url")) }
            RpButton(if (d.s("status") == "missing") "Choisir une photo ou un PDF" else "Remplacer", busy = sending.isNotEmpty()) { target = d.s("type"); picker.launch(arrayOf("application/pdf", "image/*")) }
            ErrorText(error)
            DpNote("Seul votre gérant voit ce document.")
        }
    }
    if (leaving) ConfirmDialog("Quitter la flotte ?", "Votre véhicule sera libéré et vos documents remis au gérant seront supprimés.", "Quitter", onConfirm = { act("leave") }, onDismiss = { leaving = false })
}

private fun memberDocName(d: Json) = when (d.s("type")) { "driving_license" -> "Permis de conduire"; "vtc_card" -> "Carte VTC"; else -> d.s("label") }

/** Côté gérant : documents remis par un chauffeur, à valider ou refuser. */
@Composable
private fun DriverDocs(driver: Json, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var documents by remember { mutableStateOf<List<Json>?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var refusing by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { try { documents = FleetAPI.fleet("docs", json("driver" to driver.s("id"))).a("documents") } catch (e: Exception) { error = e.userMessage() } }
    fun review(type: String, approve: Boolean) {
        busy = true; error = ""
        scope.launch {
            try {
                documents = FleetAPI.fleet("doc_review", json("driver" to driver.s("id"), "type" to type, "approve" to approve, "reason" to reason)).a("documents")
                refusing = ""; reason = ""
            } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    FullSheet(onClose, title = driver.s("name", "Chauffeur")) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            ErrorText(error)
            if (documents == null && error.isEmpty()) Loading()
            for (d in documents.orEmpty()) SdCard {
                val type = d.s("type"); val status = d.s("status"); val (label, color) = docState(status)
                Row(verticalAlignment = Alignment.CenterVertically) { Text(d.s("label"), style = txt(16f, FontWeight.SemiBold), modifier = Modifier.weight(1f)); Pill(if (status == "missing") "Non reçu" else label, color) }
                if (d.s("reason").isNotEmpty()) Text(d.s("reason"), style = txt(14f, color = Theme.danger))
                if (d.s("url").isNotEmpty()) { Gap(10); GoldButton("Ouvrir le document", filled = false) { Browser.open(d.s("url")) } }
                if (refusing == type) {
                    Gap(10); Field("Motif du refus", reason, { reason = it }); Gap(10)
                    GoldButton("Confirmer le refus", filled = false, danger = true, enabled = !busy && reason.trim().length >= 3) { review(type, false) }
                } else if (status != "missing") {
                    Gap(10)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (status != "refused") GoldButton("Refuser", Modifier.weight(1f), filled = false, danger = true, enabled = !busy) { refusing = type; reason = "" }
                        if (status != "approved") GoldButton("Valider", Modifier.weight(1f), enabled = !busy) { review(type, true) }
                    }
                }
            }
        }
    }
}
