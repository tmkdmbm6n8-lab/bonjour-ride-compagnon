package fr.strasdrive.app.nativeui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId

// MARK: Espace flotte (gérant d'une société VTC) — mêmes fonctions SQL que le bureau flotte du site

object FleetAPI {
    /** Actions de gestion (sd_fleet). */
    suspend fun fleet(action: String, payload: Json = Json()): Json =
        NativeAPI.call("POST", "/fleet", json("action" to action, "payload" to payload)).o("result")

    /** Bureau (sd_fleet_desk) : documents, messages, limite espèces. */
    suspend fun desk(action: String, payload: Json = Json()): Json =
        NativeAPI.call("POST", "/fleet", json("desk" to true, "action" to action, "payload" to payload)).o("result")

    /** Relevé par chauffeur sur une période (tableau). */
    suspend fun report(from: String, to: String): List<Json> =
        NativeAPI.call("POST", "/fleet", json("desk" to true, "action" to "report", "payload" to json("from" to from, "to" to to))).a("result")
}

private val FLEET_DOCS = listOf("Assurance professionnelle", "Registre VTC", "Justificatif d’entreprise")
private fun parisDay(plusDays: Long = 0): String = LocalDate.now(ZoneId.of("Europe/Paris")).plusDays(plusDays).toString()

@Composable
fun FleetSpace() {
    var tab by remember { mutableIntStateOf(0) }
    var fleet by remember { mutableStateOf<Json?>(null) }
    var desk by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var revision by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(revision) {
        while (true) {
            try {
                fleet = FleetAPI.fleet("view")
                desk = FleetAPI.desk("view")
                error = ""
            } catch (e: Exception) { error = e.message ?: "Connexion impossible" }
            delay(15_000)
        }
    }
    fun act(action: String, payload: Json = Json(), done: () -> Unit = {}) {
        if (busy) return
        busy = true; error = ""
        scope.launch {
            try { fleet = FleetAPI.fleet(action, payload); done() } catch (e: Exception) { error = e.message ?: "Action impossible" }
            busy = false
        }
    }

    Column(Modifier.fillMaxSize().background(Theme.bg)) {
        Column(Modifier.padding(horizontal = 16.dp).padding(top = 20.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StrasDriveLogo()
                Column(Modifier.padding(start = 12.dp).weight(1f)) {
                    Text(fleet?.s("name")?.ifEmpty { null } ?: Session.user.s("fleetName", "Ma flotte"), style = txt(13f, FontWeight.SemiBold, Theme.gold))
                    Text(listOf("Accueil", "Chauffeurs", "Véhicules", "Revenus", "Compte")[tab], style = txt(26f, FontWeight.Bold, Color.White))
                }
            }
            Segmented(listOf(0 to "Accueil", 1 to "Équipe", 2 to "Autos", 3 to "Revenus", 4 to "Compte"), tab) { tab = it }
        }
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            ErrorText(error)
            val f = fleet
            if (f == null) { Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Spinner() }; return@Column }
            when (tab) {
                0 -> FleetHome(f, desk) { tab = it }
                1 -> FleetDrivers(f, busy, ::act)
                2 -> FleetVehicles(f, busy, ::act)
                3 -> FleetRevenue()
                else -> FleetAccount(f, desk) { revision++ }
            }
        }
    }
}

@Composable
private fun Metric(value: String, label: String, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.clip(RoundedCornerShape(14.dp)).background(Theme.card).border(1.dp, Theme.cardLine, RoundedCornerShape(14.dp)).tap(onClick).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(value, style = txt(22f, FontWeight.Bold, Theme.gold))
        Text(label, style = txt(12.5f, color = Theme.muted))
    }
}

private fun docState(d: Json?): String {
    if (d == null || d.length() == 0) return "À déposer"
    val expiry = d.s("expiry")
    return when {
        d.s("review") == "Refusé" -> "Refusé"
        expiry.isNotEmpty() && expiry < parisDay() -> "Expiré"
        expiry.isNotEmpty() && expiry <= parisDay(30) -> "Expire bientôt"
        else -> d.s("review", "En attente")
    }
}

@Composable
private fun FleetHome(f: Json, desk: Json?, go: (Int) -> Unit) {
    val drivers = f.a("drivers"); val vehicles = f.a("vehicles"); val today = f.o("today")
    SdCard {
        Text("Revenus chauffeurs aujourd’hui", style = txt(13f, color = Theme.gold))
        Text(euro(today.d("net")), style = txt(32f, FontWeight.Bold, Color.White))
        Text("${today.i("count")} course${if (today.i("count") > 1) "s" else ""} terminée${if (today.i("count") > 1) "s" else ""} · ${euro(today.d("gross"))} TTC", style = txt(14f, color = Theme.muted))
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Metric("${drivers.count { it.b("online") }}", "En ligne", Modifier.weight(1f)) { go(1) }
        Metric("${drivers.count { it.b("accepted") && !it.b("online") }}", "Hors ligne", Modifier.weight(1f)) { go(1) }
        Metric("${vehicles.count { !it.b("taken") }}", "Autos libres", Modifier.weight(1f)) { go(2) }
    }
    val files = desk?.a("files") ?: emptyList()
    val alerts = FLEET_DOCS.count { k -> docState(files.firstOrNull { it.s("kind") == k }) in listOf("À déposer", "Refusé", "Expiré", "Expire bientôt") }
    SdCard {
        Text("À suivre", style = txt(17f, FontWeight.SemiBold))
        Gap(8)
        InfoRow("Documents à compléter ou renouveler", "$alerts")
        Gap(6)
        InfoRow("Invitations en attente", "${drivers.count { !it.b("accepted") }}")
        Gap(6)
        InfoRow("Messages non lus", "${(desk?.a("news") ?: emptyList()).count { it.s("read_at").isEmpty() || it.s("read_at") == "null" }}")
    }
}

@Composable
private fun FleetDrivers(f: Json, busy: Boolean, act: (String, Json, () -> Unit) -> Unit) {
    var email by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf<Json?>(null) }
    val vehicles = f.a("vehicles")
    SdCard {
        Text("Inviter un chauffeur", style = txt(17f, FontWeight.SemiBold))
        Gap(10)
        Field("E-mail de son compte chauffeur StrasDrive", email, { email = it }, keyboard = KeyboardType.Email)
        Gap(10)
        GoldButton("Envoyer l’invitation", enabled = email.contains("@"), loading = busy) { act("invite", json("email" to email.trim())) { email = "" } }
    }
    val drivers = f.a("drivers")
    if (drivers.isEmpty()) Text("Aucun chauffeur dans la flotte.", style = txt(15f, color = Theme.muted))
    for (d in drivers) {
        val car = vehicles.firstOrNull { it.s("driver") == d.s("id") }
        SdCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(d.s("name", "Chauffeur"), style = txt(16f, FontWeight.SemiBold))
                    Text(car?.let { "${it.s("model")} · ${it.s("plate")}" } ?: "Aucun véhicule", style = txt(13f, color = Theme.muted))
                }
                Pill(
                    if (!d.b("accepted")) "Invitation" else if (d.b("online")) "En ligne" else "Hors ligne",
                    if (!d.b("accepted")) Theme.warning else if (d.b("online")) Theme.ok else Theme.muted,
                )
            }
            Gap(10)
            GoldButton(if (d.b("accepted")) "Retirer de la flotte" else "Annuler l’invitation", filled = false, danger = true, enabled = !busy) { confirm = d }
        }
    }
    confirm?.let { d ->
        ConfirmDialog(
            title = "Retirer ${d.s("name", "ce chauffeur")} ?",
            message = "Son véhicule sera libéré et il ne fera plus partie de la flotte.",
            confirm = "Retirer",
            onConfirm = { confirm = null; act("remove", json("driver" to d.s("id"))) {} },
            onDismiss = { confirm = null },
        )
    }
}

@Composable
private fun FleetVehicles(f: Json, busy: Boolean, act: (String, Json, () -> Unit) -> Unit) {
    var model by remember { mutableStateOf("") }
    var plate by remember { mutableStateOf("") }
    val drivers = f.a("drivers")
    SdCard {
        Text("Ajouter un véhicule", style = txt(17f, FontWeight.SemiBold))
        Gap(10)
        Field("Marque et modèle", model, { model = it })
        Gap(8)
        Field("Immatriculation (AB-123-CD)", plate, { plate = it.uppercase() })
        Gap(10)
        GoldButton("Enregistrer", enabled = model.isNotBlank() && plate.length >= 2, loading = busy) {
            act("vehicle", json("model" to model.trim(), "plate" to plate.trim())) { model = ""; plate = "" }
        }
    }
    val vehicles = f.a("vehicles")
    if (vehicles.isEmpty()) Text("Aucun véhicule enregistré.", style = txt(15f, color = Theme.muted))
    for (v in vehicles) {
        SdCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(v.s("model"), style = txt(16f, FontWeight.SemiBold))
                    Text(v.s("plate"), style = txt(13f, color = Theme.muted))
                }
                Pill(if (v.b("taken")) drivers.firstOrNull { it.s("id") == v.s("driver") }?.s("name") ?: "Attribué" else "Disponible", if (v.b("taken")) Theme.gold else Theme.ok)
            }
            if (v.b("taken")) {
                Gap(10)
                GoldButton("Libérer le véhicule", filled = false, enabled = !busy) { act("release", json("id" to v.s("id"), "driver" to v.s("driver"))) {} }
            }
        }
    }
}

@Composable
private fun FleetRevenue() {
    var period by remember { mutableIntStateOf(0) }
    var rows by remember { mutableStateOf<List<Json>?>(null) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(period) {
        rows = null; error = ""
        val today = LocalDate.now(ZoneId.of("Europe/Paris"))
        val from = when (period) { 0 -> today; 1 -> today.minusDays(6); else -> today.withDayOfMonth(1) }
        try { rows = FleetAPI.report(from.toString(), today.toString()) } catch (e: Exception) { error = e.message ?: "Relevé indisponible" }
    }
    Segmented(listOf(0 to "Aujourd’hui", 1 to "7 jours", 2 to "Ce mois"), period) { period = it }
    ErrorText(error)
    val r = rows ?: run { if (error.isEmpty()) Box(Modifier.fillMaxWidth().padding(30.dp), contentAlignment = Alignment.Center) { Spinner() }; return }
    val gross = r.sumOf { it.d("gross") }; val net = r.sumOf { it.d("net") }
    SdCard {
        Text("Courses terminées", style = txt(17f, FontWeight.SemiBold))
        Gap(10)
        InfoRow("Montant TTC", euro(gross))
        Gap(4); InfoRow("dont TVA 10 %", euro(gross / 11))
        Gap(4); InfoRow("Commission et frais", euro(gross - net))
        Gap(4); InfoRow("Revenus chauffeurs", euro(net))
    }
    SectionTitle("Par chauffeur")
    if (r.isEmpty()) Text("Aucune course terminée sur cette période.", style = txt(15f, color = Theme.muted))
    for (row in r) {
        SdCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(row.s("driver", "Chauffeur"), style = txt(16f, FontWeight.SemiBold))
                    Text("${row.i("trips")} courses · ${"%.1f".format(row.d("hours")).replace('.', ',')} h en ligne${row.s("vehicle").let { if (it.isNotEmpty() && it != "null") " · $it" else "" }}", style = txt(13f, color = Theme.muted))
                }
                Text(euro(row.d("net")), style = txt(16f, FontWeight.Bold, Theme.gold))
            }
        }
    }
    Text("L’export Excel (CSV) du relevé se fait depuis le site, rubrique Revenus.", style = txt(12.5f, color = Theme.faint))
}

@Composable
private fun FleetAccount(f: Json, desk: Json?, refresh: () -> Unit) {
    val files = desk?.a("files") ?: emptyList()
    SdCard {
        Text("Documents de la société", style = txt(17f, FontWeight.SemiBold))
        Gap(8)
        for (k in FLEET_DOCS) {
            val d = files.firstOrNull { it.s("kind") == k }
            val state = docState(d)
            Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(k, style = txt(15f))
                    d?.s("expiry")?.takeIf { it.isNotEmpty() && it != "null" }?.let { Text("Échéance $it", style = txt(12.5f, color = Theme.muted)) }
                }
                Pill(state, if (state in listOf("À déposer", "Refusé", "Expiré")) Theme.danger else if (state == "Expire bientôt") Theme.warning else Theme.ok)
            }
        }
        Gap(10)
        GoldButton("Déposer ou remplacer (site)", filled = false) { WebFallback.open("/contact?topic=fleet") }
    }
    val news = desk?.a("news") ?: emptyList()
    if (news.isNotEmpty()) SdCard {
        Text("Messages", style = txt(17f, FontWeight.SemiBold))
        for (n in news.take(15)) {
            Gap(8)
            Text(n.s("message"), style = txt(14.5f, if (n.s("read_at").isEmpty() || n.s("read_at") == "null") FontWeight.SemiBold else FontWeight.Normal))
        }
    }
    SdCard {
        Text(f.s("name"), style = txt(17f, FontWeight.SemiBold))
        Text("${f.a("drivers").count { it.b("accepted") }} chauffeur(s) · ${f.a("vehicles").size} véhicule(s)", style = txt(13.5f, color = Theme.muted))
        Gap(12)
        GoldButton("Ouvrir le bureau complet (site)", filled = false) { WebFallback.open("/contact?topic=fleet") }
        Gap(8)
        GoldButton("Actualiser", filled = false) { refresh() }
        Gap(8)
        GoldButton("Se déconnecter", filled = false, danger = true) { Session.signOut() }
    }
}
