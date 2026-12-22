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
import androidx.compose.foundation.clickable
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

// MARK: Réservations à l'avance (passager)

@Composable
fun ScheduledListView(kind: String? = null) {
    val scope = rememberCoroutineScope()
    var requests by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var creating by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        try { requests = NativeAPI.call("GET", "/riders/me/scheduled-requests").a("requests") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }

    fun statusText(s: String) = when (s) {
        "pending" -> "En attente"
        "confirmed" -> "Confirmée"
        "modified_pending" -> "Modification en attente"
        "canceled" -> "Annulée"
        else -> s
    }
    val days = listOf("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")
    val shown = requests.filter { kind == null || it.s("kind") == kind }

    Screen(if (kind == "recurring") "Réservations récurrentes" else if (kind == "transport") "Réservation" else "Réservations à l’avance", showBack = false) {
        ErrorText(error)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (kind != "recurring") GoldButton("Vol ou train", Modifier.weight(1f)) { creating = "transport" }
            if (kind != "transport") GoldButton("Récurrente", Modifier.weight(1f), filled = kind == "recurring") { creating = "recurring" }
        }
        if (loading) LoadingBox()
        if (!loading && shown.isEmpty()) Text("Aucune réservation.", style = txt(15f, color = Theme.muted))
        for (r in shown) {
            SdCard {
                Row {
                    Text(
                        if (r.s("kind") == "transport") "${if (r.s("transport_type") == "flight") "Vol" else "Train"} ${r.s("transport_number")}" else "Course récurrente",
                        style = txt(16f, FontWeight.Bold), modifier = Modifier.weight(1f),
                    )
                    Text(statusText(r.s("status")), style = txt(13f, FontWeight.SemiBold, if (r.s("status") == "canceled") Theme.danger else Theme.accent))
                }
                if (r.present("scheduled_at")) Text(shortDate(r.s("scheduled_at")), style = txt(14f, color = Theme.accent))
                if (r.s("kind") == "recurring") Text("${days.getOrElse(r.i("weekday")) { "" }} à ${r.s("local_time")}", style = txt(14f, color = Theme.accent))
                Text(r.s("pickup_address"), style = txt(14f))
                Text("→ ${r.s("dropoff_address")}", style = txt(14f))
                if (r.s("status") in listOf("pending", "confirmed", "modified_pending")) {
                    Gap(6)
                    GoldButton("Annuler", filled = false, danger = true) {
                        scope.launch {
                            try { NativeAPI.call("DELETE", "/riders/me/scheduled-requests", json("id" to r.s("id"))); load() } catch (e: Exception) { error = e.userMessage() }
                        }
                    }
                }
            }
        }
    }
    creating?.let { k -> NewScheduledSheet(k, onDismiss = { creating = null }) { scope.launch { load() } } }
}

@Composable
fun NewScheduledSheet(kind: String, onDismiss: () -> Unit, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var pickup by remember { mutableStateOf<Place?>(null) }
    var dropoff by remember { mutableStateOf<Place?>(null) }
    var picking by remember { mutableStateOf<String?>(null) }
    var transportType by remember { mutableStateOf("flight") }
    var number by remember { mutableStateOf("") }
    var date by remember { mutableLongStateOf(System.currentTimeMillis() + 24 * 3600 * 1000) }
    var weekday by remember { mutableIntStateOf(0) }
    var payment by remember { mutableStateOf("wallet") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    fun pickDateTime(dateToo: Boolean) {
        val act = Host.activity ?: return
        val cal = Calendar.getInstance().apply { timeInMillis = date }
        val time = {
            TimePickerDialog(act, android.R.style.Theme_DeviceDefault_Dialog, { _, h, m ->
                cal.set(Calendar.HOUR_OF_DAY, h); cal.set(Calendar.MINUTE, m); date = cal.timeInMillis
            }, cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), true).show()
        }
        if (!dateToo) { time(); return }
        DatePickerDialog(act, android.R.style.Theme_DeviceDefault_Dialog, { _, y, mo, d ->
            cal.set(y, mo, d); date = cal.timeInMillis; time()
        }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)).apply {
            datePicker.minDate = System.currentTimeMillis() - 1000
        }.show()
    }

    FullSheet(onDismiss, title = if (kind == "transport") "Vol ou train" else "Course récurrente") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            AddressRow("Départ", pickup) { picking = "pickup" }
            AddressRow("Destination", dropoff) { picking = "dropoff" }
            if (kind == "transport") {
                Segmented(listOf("flight" to "Vol", "train" to "Train"), transportType) { transportType = it }
                Field("Numéro de vol ou de train", number, { number = it })
                ValueRow("Date et heure", formatDate(Date(date), "EEE d MMM yyyy 'à' HH:mm")) { pickDateTime(true) }
                Segmented(listOf("wallet" to "Portefeuille", "card" to "Carte", "cash" to "Espèces"), payment) { payment = it }
            } else {
                Segmented(listOf("Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim").mapIndexed { i, l -> i to l }, weekday) { weekday = it }
                ValueRow("Heure", formatDate(Date(date), "HH:mm")) { pickDateTime(false) }
            }
            ErrorText(error)
            GoldButton("Réserver", loading = sending) {
                val p = pickup; val d = dropoff
                if (p == null || d == null) { error = "Choisissez les deux adresses."; return@GoldButton }
                val body = json("kind" to kind, "pickupAddress" to p.address, "dropoffAddress" to d.address)
                val cal = Calendar.getInstance().apply { timeInMillis = date }
                if (kind == "transport") {
                    val f = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply { timeZone = java.util.TimeZone.getTimeZone("UTC") }
                    body.put("transportType", transportType); body.put("transportNumber", number)
                    body.put("scheduledAt", f.format(Date(date))); body.put("paymentMethod", payment)
                } else {
                    body.put("weekday", weekday)
                    body.put("localTime", String.format(Locale.FRANCE, "%02d:%02d", cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE)))
                }
                sending = true; error = ""
                scope.launch {
                    try { NativeAPI.call("POST", "/riders/me/scheduled-requests", body); onDone(); onDismiss() } catch (e: Exception) { error = e.userMessage() }
                    sending = false
                }
            }
        }
    }
    picking?.let { k ->
        PlaceSearchSheet(if (k == "pickup") "Départ" else "Destination", onDismiss = { picking = null }) { if (k == "pickup") pickup = it else dropoff = it }
    }
}

@Composable
fun AddressRow(title: String, place: Place?, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.card).clickable(onClick = onClick).padding(14.dp)) {
        Text(title, style = txt(12f, color = Theme.muted))
        Text(place?.address?.ifEmpty { place.name } ?: "Choisir une adresse", style = txt(15f, color = if (place == null) Theme.muted else Color.White), maxLines = 2)
    }
}

@Composable
fun ValueRow(title: String, value: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.card).clickable(onClick = onClick).padding(14.dp)) {
        Text(title, style = txt(15f), modifier = Modifier.weight(1f))
        Text(value, style = txt(15f, FontWeight.SemiBold, Theme.accent))
    }
}

// MARK: Transports (arrivées)

@Composable
fun TransportBoardView() {
    var items by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { items = NativeAPI.call("GET", "/riders/me/transport-board").a("items") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Arrivées gare et aéroport") {
        if (loading) LoadingBox()
        ErrorText(error)
        for (it in items) {
            SdCard {
                Text(listOf(it.s("number"), it.s("origin"), it.s("from")).filter { s -> s.isNotEmpty() }.joinToString(" · "), style = txt(16f, FontWeight.SemiBold))
                val time = it.s("estimated", it.s("scheduled"))
                if (time.isNotEmpty()) Text(shortDate(time), style = txt(14f, color = Theme.accent))
            }
        }
    }
}

// MARK: Chauffeur favori

/** Onglet Favori du site : explication, bouton doré « Scanner », carte du chauffeur avec position en direct. */
@Composable
fun FavoriteView(showBack: Boolean = true) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var driver by remember { mutableStateOf<Json?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var confirming by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var removeError by remember { mutableStateOf("") }
    suspend fun load() {
        try {
            val res = NativeAPI.call("GET", "/riders/me/favorite")
            driver = if (res.present("driver")) res.o("driver") else null; error = ""
        } catch (e: Exception) { error = e.userMessage(); driver = null }
        loading = false
    }
    LaunchedEffect(nav.entries.size) { load() }
    Screen("Chauffeur favori", showBack) {
        Text(
            "Votre chauffeur favori apparaît en tête de vos recherches avec son temps d’arrivée. Si vous le choisissez, la course lui est proposée en premier ; sinon le choix d’une gamme se fait comme d’habitude.",
            style = txt(13.6f, color = rgb(0xA4A9B4)),
        )
        Box(Modifier.heightIn(min = 52.dp)) { GoldButton("Scanner le QR code d’un chauffeur", icon = Lucide.ScanLine) { nav.push { ScanFavoriteView() } } }
        when {
            loading -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) { Spinner(Theme.muted, 16.dp); Text("Chargement…", style = txt(13.6f, color = Theme.muted)) }
            error.isNotEmpty() -> SdCard { Text(error, style = txt(15f)); Gap(12); GoldButton("Réessayer", filled = false, fill = false) { scope.launch { load() } } }
            driver == null -> SdCard {
                Text("Aucun chauffeur favori", style = txt(22f, FontWeight.Bold, Color.White))
                Text("Scannez le QR code d’un chauffeur ou ajoutez-le en favori après une course.", style = txt(15f, color = rgb(0xA4A9B4)), modifier = Modifier.padding(top = 4.dp))
            }
            else -> {
                val d = driver!!
                SdCard {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Avatar(d.s("name"), d.s("avatar"), 56)
                        Column {
                            Text(d.s("name").ifEmpty { "Chauffeur StrasDrive" }, style = txt(20f, FontWeight.Bold, Color.White))
                            if (d.present("rating")) Text("★ ${String.format(java.util.Locale.FRANCE, "%.1f", d.d("rating"))}", style = txt(15f, color = rgb(0xA4A9B4)))
                        }
                    }
                    val v = d.o("vehicle")
                    val car = listOf(v.s("color"), v.s("make"), v.s("model")).filter { it.isNotEmpty() }.joinToString(" ")
                    if (car.isNotEmpty()) Text("Véhicule : $car", style = txt(13.6f), modifier = Modifier.padding(top = 16.dp))
                    if (d.present("completedTogether")) { val n = d.i("completedTogether"); Text("$n course${if (n == 1) "" else "s"} ensemble", style = txt(13.6f, color = Theme.muted), modifier = Modifier.padding(top = 8.dp)) }
                    FavoriteLiveMap(d.s("id"))
                    ErrorText(removeError)
                    if (confirming) {
                        Text("Retirer ce chauffeur de vos favoris ? Il en sera informé.", style = txt(13.6f), modifier = Modifier.padding(top = 16.dp))
                        Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            GoldButton("Annuler", filled = false, fill = false, enabled = !busy) { confirming = false }
                            GoldButton(if (busy) "Suppression…" else "Confirmer", fill = false, enabled = !busy) {
                                busy = true; removeError = ""
                                scope.launch {
                                    try { NativeAPI.call("DELETE", "/riders/me/favorite"); driver = null; confirming = false }
                                    catch (e: Exception) { removeError = e.userMessage().ifEmpty { "Impossible de retirer ce chauffeur. Réessayez." } }
                                    busy = false
                                }
                            }
                        }
                    } else Box(Modifier.padding(top = 16.dp)) { GoldButton("Retirer des favoris", filled = false, fill = false) { confirming = true } }
                }
            }
        }
    }
}

/** Position du favori en direct (toutes les 5 s, effacée à l'expiration), comme FavoriteDriverLiveMap. */
@Composable
private fun FavoriteLiveMap(driverId: String) {
    var pos by remember { mutableStateOf<Pair<Double, Double>?>(null) }
    LaunchedEffect(driverId) {
        var expiresAt = 0L
        while (true) {
            val started = System.currentTimeMillis()
            try {
                val res = NativeAPI.call("GET", "/riders/me/favorite/location")
                val p = res.o("position")
                val remaining = res.d("expiresInMs") - (System.currentTimeMillis() - started)
                if (res.s("driverId") == driverId && res.s("status") == "online" && p.present("lat") && remaining > 0) {
                    pos = p.d("lat") to p.d("lng"); expiresAt = System.currentTimeMillis() + remaining.toLong()
                } else pos = null
            } catch (_: Exception) { pos = null }
            delay(5000)
            if (expiresAt in 1..System.currentTimeMillis()) pos = null
        }
    }
    val p = pos
    Box(Modifier.padding(top = 16.dp).fillMaxWidth().height(240.dp).clip(RoundedCornerShape(14.dp))) {
        MapPane(if (p != null) listOf(MapPin("Chauffeur", p.first, p.second, kind = PinKind.CAR)) else emptyList(), Modifier.fillMaxSize(), follow = p != null)
    }
}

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

// MARK: Solde impayé

@Composable
fun DebtsView() {
    val scope = rememberCoroutineScope()
    var view by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var form by remember { mutableStateOf<PayForm?>(null) }
    suspend fun load() {
        try { view = NativeAPI.call("GET", "/riders/me/debts") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    Screen("Solde à régulariser") {
        if (loading) LoadingBox()
        ErrorText(error)
        val debts = view.a("debts").filter { it.d("dueCents") > 0 }
        if (debts.isEmpty() && !loading) Text("Aucun montant à régulariser.", style = txt(15f, color = Theme.muted))
        for (d in debts) {
            SdCard {
                if (d.s("label").isNotEmpty()) { InfoRow("Motif", d.s("label")); Gap(6) }
                InfoRow("Reste à payer", euro(d.d("dueCents") / 100)); Gap(6)
                InfoRow("Date", shortDate(d.s("createdAt")))
            }
        }
        if (debts.isNotEmpty()) {
            GoldButton("Régulariser maintenant") {
                scope.launch {
                    try {
                        val res = NativeAPI.call("POST", "/riders/me/debts/checkout", json("inApp" to true, "origin" to "https://strasdrive.fr"))
                        form = PayForm("Solde à régulariser", "Payer ${euro(res.d("amountCents") / 100)}", "checkout", res)
                    } catch (e: Exception) { error = e.userMessage() }
                }
            }
        }
    }
    form?.let { f ->
        PaySheet(f, { form = null }) {
            AppScope.launch { try { NativeAPI.call("GET", "/riders/me/debts/checkout?session_id=${f.session}&hosted=1") } catch (_: Exception) { }; load() }
        }
    }
}

// MARK: Assistance

@Composable
fun SupportView(showBack: Boolean = true) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf(listOf<Json>()) }
    var text by remember { mutableStateOf("") }
    var subject by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    suspend fun load() {
        try {
            val res = NativeAPI.call("GET", "/users/me/support?page=0")
            items = res.a("threads").ifEmpty { res.a("requests") }
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    Screen("Assistance", showBack) {
        ErrorText(error)
        Field("Sujet", subject, { subject = it })
        Field("Votre message", text, { text = it }, singleLine = false, minHeight = 96.dp)
        GoldButton("Envoyer à l’assistance", loading = sending, enabled = text.trim().length >= 3) {
            sending = true; error = ""
            scope.launch {
                try { NativeAPI.call("POST", "/users/me/support", json("subject" to subject, "text" to text)); text = ""; subject = ""; load() }
                catch (e: Exception) { error = e.userMessage() }
                sending = false
            }
        }
        if (loading) LoadingBox()
        for (t in items) {
            SdCard {
                Text(t.s("subject", "Demande"), style = txt(16f, FontWeight.Bold)); Gap(6)
                for (m in t.a("messages").takeLast(3)) {
                    Text("${if (m.s("from") == "admin") "Assistance" else "Vous"} : ${m.s("text")}", style = txt(13f, color = Theme.muted))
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
            // Gold offert, sans abonnement payant à côté : rien à payer ni à résilier.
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
                    Text(if (free) "Offert" else price, style = txt(34f, FontWeight.Bold))
                    if (!free) Text("par mois", style = txt(15f, color = Theme.muted), modifier = Modifier.padding(bottom = 6.dp))
                }
                Gap(6)
                Text(when {
                    free -> "Gold est offert sur votre compte : aucun prélèvement."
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
            if (included && subscribed) Text("Gold est aussi offert sur votre compte. Si vous résiliez, vous gardez 0 % sur vos clients favoris, mais plus les 5 % sur les autres courses.", style = txt(13.5f, color = Theme.muted))
            Text(if (a.b("gold") || free) "Vos avantages" else "Ce que Gold vous apporte", style = txt(18f, FontWeight.Bold), modifier = Modifier.padding(top = 8.dp))
            SdCard {
                GoldBenefit(Lucide.QrCode, "0 % sur vos clients favoris", if (included) "Aucune commission quand un client qui vous a mis en favori voyage avec vous." else "Aucune commission quand un client qui vous a mis en favori voyage avec vous, dès le premier paiement.")
                if (!free) GoldBenefit(Lucide.Percent, "5 % sur les autres courses", "Au lieu de 10 % sans Gold, dès le premier paiement.")
                GoldBenefit(Lucide.Clock, "45 secondes rien que pour vous", "La demande d’un client favori vous est proposée à vous seul en premier.")
                GoldBenefit(Lucide.Users, "Votre clientèle à vous", "Partagez votre QR code : vos clients favoris vous retrouvent en premier.")
                GoldBenefit(Lucide.TrainFront, "Trafic en direct", "Arrivées des trains et des avions, pour savoir où aller et quand.")
                GoldBenefit(Lucide.Plane, "Courses avec retour possible", "Des courses vers la gare ou l’aéroport, au moment des arrivées. Le retour dépend des réservations.")
                if (included) GoldBenefit(Lucide.Star, "Vous passez en premier", "Votre compte est prioritaire : une nouvelle course vous est proposée avant les autres si vous êtes à portée.")
                if (free) GoldBenefit(Lucide.Percent, "10 % sur les autres courses", "La commission normale. Les 5 % sont réservés à l’abonnement payant.")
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
