package fr.strasdrive.app.nativeui

import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Alignment
import kotlinx.coroutines.delay
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.json.JSONArray
import java.util.Calendar
import java.util.Date
import java.util.Locale

// MARK: Devenir chauffeur

@Composable
fun BecomeDriverView() {
    val scope = rememberCoroutineScope()
    var confirmed by remember { mutableStateOf(setOf<String>()) }
    var status by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { status = NativeAPI.call("GET", "/users/me/driver-application").o("application").s("status") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Devenir chauffeur") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (status.isNotEmpty()) {
            SdCard { Text(if (status == "pending") "Votre candidature est en cours d’examen." else "Statut de votre candidature : $status.", style = txt(15f, color = Theme.accent)) }
        } else if (!loading) {
            Text("Confirmez que vous possédez tous les documents obligatoires :", style = txt(15f, color = Theme.muted))
            for (spec in driverDocSpecs.filter { it.type != "technical_inspection" }) {
                SdSwitchRow(spec.label, confirmed.contains(spec.type), { on -> confirmed = if (on) confirmed + spec.type else confirmed - spec.type })
            }
            GoldButton("Envoyer ma candidature", loading = sending) {
                sending = true; error = ""
                scope.launch {
                    try {
                        val res = NativeAPI.call("POST", "/users/me/driver-application", json("confirmedDocuments" to JSONArray(confirmed.toList())))
                        status = res.o("application").s("status", "pending")
                        Session.refreshUser()
                    } catch (e: Exception) { error = e.userMessage() }
                    sending = false
                }
            }
        }
    }
}

// MARK: Chauffeur : Gold, destination, feuille de route, notes

@Composable
private fun GoldBenefit(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, text: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.11f)), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, style = txt(15.5f, FontWeight.SemiBold))
            Text(text, style = txt(13.5f, color = Theme.muted))
        }
    }
}

/** Abonnement Gold géré entièrement ici : état, prix, prochain paiement, carte, factures, résiliation. */
@Composable
fun GoldView() {
    val scope = rememberCoroutineScope()
    var account by remember { mutableStateOf<Json?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var info by remember { mutableStateOf("") }
    var form by remember { mutableStateOf<PayForm?>(null) }
    var confirmCancel by remember { mutableStateOf(false) }
    var allInvoices by remember { mutableStateOf(false) }
    val price = euro((account?.d("monthlyCents", 1999.0) ?: 1999.0) / 100)
    fun day(iso: String) = parseIso(iso)?.let { formatDate(it, "d MMMM yyyy") }.orEmpty()

    suspend fun load(body: Json, quiet: Boolean = false) {
        if (busy) return
        busy = true; error = ""; info = ""
        try {
            val res = try { NativeAPI.call("POST", "/drivers/me/gold/account", body) }
                catch (e: Exception) { if (quiet) NativeAPI.call("GET", "/drivers/me/gold/account") else throw e }
            if (res.present("form")) {
                val f = res.o("form"); val setup = f.s("type") == "setup"
                form = PayForm(if (setup) "Carte de l’abonnement" else "Activer Gold", if (setup) "Enregistrer la carte" else "Payer $price par mois", f.s("type"), f)
            }
            if (res.present("account")) account = res.o("account")
            info = res.s("message")
        } catch (e: Exception) { error = e.userMessage() }
        busy = false
    }
    fun act(action: String) { scope.launch { load(json("action" to action)) } }
    LaunchedEffect(Unit) { load(json("action" to "refresh"), quiet = true) }

    Screen("StrasDrive Gold") {
        val a = account
        if (a == null && error.isEmpty()) LoadingBox()
        ErrorText(error)
        OkText(info)
        if (a != null) {
            val included = a.b("included"); val status = a.s("status"); val ending = a.b("canceling") && a.b("gold")
            val subscribed = status in listOf("trialing", "active", "past_due")
            // Accès sans abonnement payant : rien à payer ni à résilier.
            val free = included && !subscribed
            val label = when { free -> "Actif"; ending -> "Résilié"; status == "trialing" -> "Essai gratuit"; status == "active" -> "Actif"; status == "past_due" -> "Paiement refusé"; else -> "Inactif" }
            val tint = when { status == "past_due" -> Theme.danger; ending -> Theme.warning; a.b("gold") || free -> Theme.ok; else -> Theme.muted }
            SdCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.Crown, null, tint = Color.White, modifier = Modifier.size(24.dp)); Grow()
                    Pill(label, tint, 13.sp)
                }
                Gap(10)
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(if (free) "Gold" else price, style = txt(34f, FontWeight.Bold))
                    if (!free) Text("par mois", style = txt(15f, color = Theme.muted), modifier = Modifier.padding(bottom = 6.dp))
                }
                Gap(6)
                Text(when {
                    free -> "Votre accès Gold est actif."
                    ending -> "Actif jusqu’au ${day(a.s("endsAt"))}, puis plus aucun prélèvement."
                    status == "trialing" -> if (a.present("renewsAt")) "Gratuit jusqu’au ${day(a.s("renewsAt"))}, puis $price par mois." else "Gratuit jusqu’au ${day(a.s("endsAt"))}."
                    status == "active" -> "Prochain paiement de $price le ${day(a.s("renewsAt"))}."
                    status == "past_due" -> "Votre banque a refusé le dernier paiement. Changez de carte pour garder Gold."
                    else -> "Développez votre clientèle privée et retrouvez vos clients favoris en priorité."
                }, style = txt(14.5f, color = Theme.muted))
            }
            if (subscribed) SdCard {
                val card = a.o("card"); val none = card.isEmptyJson()
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Icon(Lucide.CreditCard, null, tint = Theme.cardBlue, modifier = Modifier.size(22.dp))
                    Column(Modifier.weight(1f)) {
                        Text(if (none) "Aucune carte" else RiderCards.label(card), style = txt(16f, FontWeight.SemiBold))
                        Text(if (none) "Ajoutez-en une pour continuer après l’essai" else "Expire ${card.i("expMonth")}/${card.i("expYear")}", style = txt(13f, color = Theme.muted))
                    }
                    GoldButton(if (none) "Ajouter" else "Changer", filled = false, fill = false, enabled = !busy) { act("card") }
                }
            }
            if (!free) {
                if (!subscribed) {
                    val trial = a.b("trialAvailable")
                    GoldButton(if (trial) "Essayer ${a.i("trialDays", 7)} jours gratuits" else "Activer Gold · $price par mois", loading = busy) { act("start") }
                    Text(if (trial) "Sans carte. Ensuite $price par mois si vous en ajoutez une." else "Sans engagement, résiliable ici à tout moment.", style = txt(13f, color = Theme.muted))
                } else if (a.b("canceling")) GoldButton("Reprendre mon abonnement", loading = busy) { act("resume") }
                else GoldButton("Résilier", filled = false, danger = true, loading = busy) { confirmCancel = true }
            }
            Text(if (a.b("gold") || free) "Vos avantages" else "Ce que Gold vous apporte", style = txt(18f, FontWeight.Bold), modifier = Modifier.padding(top = 8.dp))
            SdCard {
                GoldBenefit(Lucide.QrCode, "0 % sur vos clients favoris", if (included) "Aucune commission quand un client qui vous a mis en favori voyage avec vous." else "Aucune commission quand un client qui vous a mis en favori voyage avec vous, dès le premier paiement.")
                if (!free) GoldBenefit(Lucide.Percent, "5 % sur les autres courses", "Au lieu de 10 % sans Gold, dès le premier paiement.")
                GoldBenefit(Lucide.Clock, "45 secondes rien que pour vous", "La demande d’un client favori vous est proposée à vous seul en premier.")
                GoldBenefit(Lucide.Users, "Votre clientèle à vous", "Partagez votre QR code : vos clients favoris vous retrouvent en premier.")
                GoldBenefit(Lucide.TrainFront, "Trafic en direct", "Arrivées des trains et des avions, pour savoir où aller et quand.")
                GoldBenefit(Lucide.Plane, "Courses avec retour possible", "Des courses vers la gare ou l’aéroport, au moment des arrivées. Le retour dépend des réservations.")
            }
            val invoices = a.a("invoices")
            if (invoices.isNotEmpty()) {
                Text("Factures", style = txt(18f, FontWeight.Bold), modifier = Modifier.padding(top = 8.dp))
                SdCard {
                    invoices.take(if (allInvoices) 100 else 4).forEachIndexed { index, f ->
                        if (index > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.line))
                        val paid = f.s("status") == "paid"
                        Row(Modifier.fillMaxWidth().clickable(enabled = f.s("pdf").isNotEmpty()) { Browser.open(f.s("pdf")) }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(day(f.s("createdAt")), style = txt(15f, FontWeight.SemiBold))
                                Text(if (paid) "Payée" else "À payer", style = txt(13f, color = if (paid) Theme.muted else Theme.danger))
                            }
                            Text(euro(f.d("cents") / 100), style = txt(15f, FontWeight.SemiBold))
                            Icon(Lucide.Download, null, tint = Theme.muted, modifier = Modifier.padding(start = 10.dp).size(18.dp))
                        }
                    }
                }
                if (invoices.size > 4 && !allInvoices) GoldButton("Voir toutes les factures", filled = false) { allInvoices = true }
            }
        }
    }
    form?.let { f ->
        PaySheet(f, { form = null }) { card -> scope.launch { load(if (f.type == "setup") json("action" to "card-save", "paymentMethodId" to card) else json("action" to "refresh")) } }
    }
    if (confirmCancel) ConfirmDialog("Résilier StrasDrive Gold ?", "Vous gardez Gold jusqu’à la fin de la période en cours. Rien ne sera prélevé ensuite.", "Résilier", cancel = "Garder Gold", onConfirm = { act("cancel") }, onDismiss = { confirmCancel = false })
}

@Composable
fun DestinationModeView() {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var picking by remember { mutableStateOf(false) }
    val active = status.b("active") || status.s("status") == "active"
    LaunchedEffect(Unit) {
        try { status = NativeAPI.call("GET", "/drivers/me/destination") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    fun send(body: Json) {
        scope.launch { try { status = NativeAPI.call("POST", "/drivers/me/destination", body) } catch (e: Exception) { error = e.userMessage() } }
    }
    Screen("Mode destination") {
        if (loading) LoadingBox()
        ErrorText(error)
        SdCard {
            Text(if (active) "Mode destination actif" else "Mode destination inactif", style = txt(20f, FontWeight.Bold, if (active) Theme.ok else Color.White))
            if (active && status.o("target").s("address").isNotEmpty()) Text(status.o("target").s("address"), style = txt(15f, color = Theme.muted))
            Text("Ne recevez que les courses qui vont dans votre direction.", style = txt(14f, color = Theme.muted))
        }
        if (active) GoldButton("Désactiver", filled = false, danger = true) { send(json("action" to "deactivate")) }
        else GoldButton("Choisir une destination") { picking = true }
    }
    if (picking) PlaceSearchSheet("Ma destination", onDismiss = { picking = false }) { p ->
        send(json("action" to "activate", "target" to json("address" to p.address.ifEmpty { p.name }, "lat" to p.lat, "lng" to p.lng)))
    }
}

@Composable
fun WaybillView() {
    var doc by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { doc = NativeAPI.call("GET", "/drivers/me/waybill").o("document") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Feuille de route") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (doc.isEmptyJson() && !loading) Text("Aucune course en cours : pas de feuille de route.", style = txt(15f, color = Theme.muted))
        if (!doc.isEmptyJson()) {
            SdCard {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (key in doc.keys().asSequence().sorted()) {
                        val value = doc.opt(key) as? String
                        if (!value.isNullOrEmpty()) InfoRow(key, value)
                    }
                }
            }
        }
    }
}

@Composable
fun RatingsView() {
    var data by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { data = NativeAPI.call("GET", "/drivers/me/ratings") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Mes notes") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (data.b("locked")) {
            SdCard { Text("Vos notes s’affichent après ${data.i("threshold")} courses notées (${data.i("count")} pour l’instant).", style = txt(15f, color = Theme.muted)) }
        } else if (!data.isEmptyJson()) {
            SdCard {
                Text("★ ${String.format(Locale.FRANCE, "%.2f", data.d("average"))}", style = txt(34f, FontWeight.Bold, Theme.accent))
                Text("${data.i("count")} courses notées", style = txt(15f, color = Theme.muted))
            }
            for (row in data.a("distribution")) SdCard { InfoRow("${row.i("stars")} étoiles", "${row.i("count")}") }
            for (c in data.a("comments")) SdCard { Text(c.s("comment", c.s("text")), style = txt(14f)) }
        }
    }
}
