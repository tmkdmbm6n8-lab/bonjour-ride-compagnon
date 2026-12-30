package fr.strasdrive.app.nativeui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File
import java.util.Locale

// Menu du client : Mes courses, Reçu, Portefeuille, Solde à régulariser, Assistance et Mes données.

fun rideAt(ride: Json) = ride.s("completedAt").ifEmpty { ride.s("createdAt") }
fun ridePaid(ride: Json) = ride.s("status") == "completed" || ride.o("fare").d("cancellationFee") > 0
fun ridePrice(ride: Json) = euro(if (ride.s("status") == "completed") ride.o("fare").d("total") + ride.o("tip").d("amount") else ride.o("fare").d("cancellationFee"))
fun rideTrip(ride: Json) = RiderFlow.Trip(placeOf(ride.o("pickup")), placeOf(ride.o("dropoff")), ride.a("stops").mapNotNull { placeOf(it) })
private fun rideLabel(ride: Json) = "${shortAddress(ride.o("dropoff").s("address"))}, ${isoFormat(rideAt(ride), "d MMMM")}"

@Composable
private fun RideThumb(ride: Json) {
    val offer = remember(ride.s("id")) {
        json("rideId" to ride.s("id"), "pickup" to ride.o("pickup"), "dropoff" to ride.o("dropoff")).apply { ride.optJSONArray("stops")?.let { put("stops", it) }; ride.o("route").optJSONArray("geometry")?.let { put("routeGeometry", it) } }
    }
    Box(Modifier.fillMaxWidth().height(150.dp)) { OfferMiniMap(offer, Modifier.fillMaxSize(), still = true) }
}

/** Courses déjà lues : la page s'ouvre avec, puis se met à jour sans se voir. */
private object RiderRides {
    var rides by mutableStateOf(listOf<Json>())
    var loading by mutableStateOf(true)
    private var user = ""
    suspend fun refresh() {
        val id = Session.user.s("id").ifEmpty { "account" }
        if (id != user) { user = id; rides = emptyList(); loading = true }
        try {
            val fresh = NativeAPI.call("GET", "/rides?view=rider&limit=50").a("rides").filter { it.s("status") in listOf("completed", "cancelled") }
            if (id == user && fresh.toString() != rides.toString()) rides = fresh
        } finally { if (id == user) loading = false }
    }
}

@Composable
fun RiderRidesView() {
    val nav = LocalNav.current
    val rides = RiderRides.rides
    val loading = RiderRides.loading && rides.isEmpty()
    var error by remember { mutableStateOf("") }
    var openId by remember { mutableStateOf("") }
    var receipt by remember { mutableStateOf<Json?>(null) }
    LaunchedEffect(Unit) {
        try { RiderRides.refresh() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { if (RiderRides.rides.isEmpty()) error = e.userMessage() }
    }
    // La dernière course redevient grande quand on quitte l'onglet.
    LaunchedEffect(RiderFlow.tab.intValue) { openId = "" }
    fun order(trip: RiderFlow.Trip?) { nav.popToRoot(); RiderFlow.order(trip) }
    Screen("Mes courses") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (!loading && rides.isEmpty() && error.isEmpty()) RpHero(Lucide.Car, "Aucune course pour le moment", "Elles apparaîtront ici après votre premier trajet.") { RpButton("Commander une course") { order(null) } }
        val chosen = openId.ifEmpty { rides.firstOrNull()?.s("id") ?: "" }
        val groups = mutableListOf<MutableList<Json>>()
        for (ride in rides) {
            val last = groups.lastOrNull()
            if (ride.s("id") != chosen && last != null && last.first().s("id") != chosen) last.add(ride) else groups.add(mutableListOf(ride))
        }
        for (group in groups) androidx.compose.runtime.key(group.first().s("id")) {
            if (group.first().s("id") == chosen) BigRide(group.first(), group.first().s("id") == rides.first().s("id"), { nav.push { RiderRideDetail(group.first()) } }, { order(rideTrip(group.first())) }) { receipt = group.first() }
            else RpBox { group.forEachIndexed { i, ride -> if (i > 0) RpLine(); SmallRide(ride) { openId = ride.s("id") } } }
        }
    }
    receipt?.let { ReceiptSheet(it) { receipt = null } }
}

@Composable
private fun BigRide(ride: Json, first: Boolean, onOpen: () -> Unit, onAgain: () -> Unit, onReceipt: () -> Unit) = Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(20.dp)),
) {
    val cancelled = ride.s("status") == "cancelled"
    val driver = ride.o("driver").s("name")
    RideThumb(ride)
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = 15.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text((if (first) "Dernière course · " else "") + isoFormat(rideAt(ride), "EEEE d MMMM · HH:mm"), style = txt(13f, color = Theme.muted))
            Text(shortAddress(ride.o("dropoff").s("address")), style = txt(17f, FontWeight.Bold), maxLines = 1)
            Text(if (cancelled) "Annulée" else if (driver.isEmpty()) "Terminée" else "avec $driver", style = txt(13f, color = if (cancelled) Theme.danger else Theme.muted))
        }
        Text(ridePrice(ride), style = txt(18f, FontWeight.Bold))
        Icon(Lucide.ChevronRight, null, tint = Theme.muted, modifier = Modifier.size(18.dp))
    }
    Row(Modifier.padding(start = 13.dp, end = 13.dp, bottom = 13.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        RpButton("Refaire ce trajet", Modifier.weight(1.7f), Lucide.Repeat2, small = true, onClick = onAgain)
        if (ridePaid(ride)) RpButton("Reçu", Modifier.weight(1f), Lucide.ReceiptText, white = false, small = true, onClick = onReceipt)
    }
}

@Composable
private fun SmallRide(ride: Json, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    RpDate(rideAt(ride))
    RpText(shortAddress(ride.o("dropoff").s("address")), "${isoFormat(rideAt(ride), "HH:mm")} · ${shortAddress(ride.o("pickup").s("address"))}", Modifier.weight(1f))
    Column(horizontalAlignment = Alignment.End) {
        Text(ridePrice(ride), style = txt(15.5f, FontWeight.Bold))
        if (ride.s("status") == "cancelled") Text("Annulée", style = txt(13f, color = Theme.danger))
    }
}

@Composable
fun RiderRideDetail(ride: Json) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var full by remember { mutableStateOf(ride) }
    var favoriteId by remember { mutableStateOf("") }
    var addable by remember { mutableStateOf(listOf<String>()) }
    var receipt by remember { mutableStateOf(false) }
    var replace by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { NativeAPI.call("GET", "/rides/${ride.s("id")}").let { if (it.present("ride")) full = it.o("ride") } } catch (_: Exception) { }
        try { favoriteId = NativeAPI.call("GET", "/riders/me/favorite").o("driver").s("id") } catch (_: Exception) { }
        try { addable = NativeAPI.call("GET", "/riders/me/recent-drivers").a("drivers").map { it.s("id") } } catch (_: Exception) { }
    }
    val r = full
    val done = r.s("status") == "completed"
    val driver = r.o("driver"); val id = driver.s("id"); val mine = id.isNotEmpty() && id == favoriteId
    fun add(replacing: Boolean) {
        error = ""
        scope.launch {
            try {
                val body = json("driverId" to id, "confirmReplacement" to replacing)
                if (replacing) body.put("expectedDriverId", favoriteId)
                NativeAPI.call("POST", "/riders/me/favorite", body); favoriteId = id
            } catch (e: Exception) { error = e.userMessage() }
        }
    }
    @Composable
    fun leg(name: String, address: String, at: String) = Row(Modifier.fillMaxWidth().padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) { Text(name, style = txt(13f, color = Theme.muted)); Text(address, style = txt(15.5f, FontWeight.Bold)) }
        Text(isoFormat(at, "HH:mm"), style = txt(13f, color = Theme.muted))
    }
    Screen("Votre course") {
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(20.dp))) {
            RideThumb(r)
            Row(Modifier.fillMaxWidth().padding(15.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text(upperFirst(isoFormat(rideAt(r), "EEEE d MMMM")), style = txt(13f, color = Theme.muted)); Text(ridePrice(r), style = txt(18f, FontWeight.Bold)) }
                Text(if (done) "Terminée" else "Annulée", style = txt(13.5f, FontWeight.SemiBold, if (done) Theme.ok else Theme.danger))
            }
        }
        RpBox { leg("Départ", r.o("pickup").s("address"), r.s("started_at")); RpLine(); for (stop in r.a("stops")) { leg("Arrêt", stop.s("address"), stop.s("arrivedAt")); RpLine() }; leg("Arrivée", r.o("dropoff").s("address"), r.s("completedAt")) }
        if (r.present("driver")) RpBox {
            Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Avatar(driver.s("name"), driver.s("avatar"), 44)
                val note = r.o("rating").i("byRider")
                RpText(driver.s("name", "Chauffeur"), listOf("${driver.o("vehicle").s("make")} ${driver.o("vehicle").s("model")}".trim(), if (note > 0) "votre note $note ★" else "").filter { it.isNotEmpty() }.joinToString(" · "), Modifier.weight(1f))
                if (done && (mine || id in addable)) RpRound(Lucide.Heart, if (mine) "Votre chauffeur favori" else "Ajouter en favori", white = mine) { if (!mine) { if (favoriteId.isEmpty()) add(false) else replace = true } }
            }
        }
        RpBox {
            if (ridePaid(r)) { RpLink(Lucide.ReceiptText, "Reçu et facture", square = false) { receipt = true }; RpLine() }
            RpLink(Lucide.MessageCircle, "Objet oublié ou question", square = false) { nav.push { HelpDeskView(about = rideLabel(r)) } }
        }
        if (done) RideDisputeSection(r)
        ErrorText(error)
        RpButton("Refaire ce trajet", icon = Lucide.Repeat2) { nav.popToRoot(); RiderFlow.order(rideTrip(r)) }
    }
    if (receipt) ReceiptSheet(r) { receipt = false }
    if (replace) ConfirmDialog("Remplacer votre chauffeur favori ?", "${driver.s("name")} prendra sa place.", "Remplacer", destructive = false, onConfirm = { add(true) }, onDismiss = { replace = false })
}

// MARK: Reçu dans l'app

private fun receiptMethod(ride: Json): String {
    val p = ride.o("payment")
    val name = when (p.s("method")) { "cash" -> "Espèces"; "card" -> "Carte bancaire"; else -> "Solde" }
    return if (p.s("last4").isEmpty()) name else "$name •••• ${p.s("last4")}"
}

private fun receiptLines(ride: Json): List<Pair<String, Double>> {
    val f = ride.o("fare")
    if (ride.s("status") != "completed") return listOf("Frais d’annulation" to f.d("cancellationFee"))
    return listOf(
        "Prise en charge" to f.d("baseFare"), "Distance" to f.d("distanceFare"), "Durée" to f.d("timeFare"), "Prix minimum" to f.d("minimumFareSupplement"), "Supplément" to f.d("supplement"),
        "Majoration" to f.d("surgeFare"), "Frais de réservation" to f.d("bookingFee"), "Complément chauffeur" to f.d("driverFloorSupplement"), "Attente à la prise en charge" to f.o("pickupWaiting").d("amount"), "Arrêt ajouté" to f.d("stopExtra"), "Attente à l’arrêt" to f.d("stopWaiting"), "Remise" to -f.d("discount"), "Pourboire" to ride.o("tip").d("amount"),
    ).filter { it.second != 0.0 }
}

/** Reçu imprimé noir sur blanc, au format A4. */
private fun receiptPdf(ride: Json): File {
    val doc = PdfDocument()
    val page = doc.startPage(PdfDocument.PageInfo.Builder(595, 842, 1).create())
    var y = 56f
    fun write(text: String, size: Float, bold: Boolean = false, color: Int = android.graphics.Color.BLACK) {
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = size; this.color = color; typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT }
        val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint, 483).setAlignment(Layout.Alignment.ALIGN_NORMAL).build()
        page.canvas.save(); page.canvas.translate(56f, y); layout.draw(page.canvas); page.canvas.restore()
        y += layout.height + 8
    }
    write("StrasDrive", 24f, true)
    write("Reçu de course", 15f, true)
    write(upperFirst(isoFormat(rideAt(ride), "EEEE d MMMM yyyy, HH:mm")), 12f, color = android.graphics.Color.DKGRAY); y += 14
    write("Départ : ${ride.o("pickup").s("address")}", 12f)
    for (stop in ride.a("stops")) write("Arrêt : ${stop.s("address")}", 12f)
    write("Arrivée : ${ride.o("dropoff").s("address")}", 12f)
    ride.o("driver").s("name").let { if (it.isNotEmpty()) write("Chauffeur : $it", 12f) }; y += 14
    for ((name, value) in receiptLines(ride)) write("$name : ${euro(value)}", 12f)
    y += 6; write("Total : ${ridePrice(ride)}", 18f, true)
    write("Paiement : ${receiptMethod(ride)}", 12f); y += 14
    write("Référence : ${ride.s("id")}", 10f, color = android.graphics.Color.DKGRAY)
    write("Ce reçu n’est pas une facture.", 10f, color = android.graphics.Color.DKGRAY)
    doc.finishPage(page)
    val file = File(Host.app.cacheDir, "strasdrive-recu-${ride.s("id").take(8)}.pdf")
    file.outputStream().use { doc.writeTo(it) }
    doc.close()
    return file
}

@Composable
fun ReceiptSheet(ride: Json, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var invoice by remember { mutableStateOf("") }
    var asking by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val driver = ride.o("driver").s("name")
    RpSheet("Reçu", onDismiss) {
        Column {
            Text(upperFirst(isoFormat(rideAt(ride), "EEEE d MMMM · HH:mm")), style = txt(13.5f, color = Theme.muted))
            Text(ridePrice(ride), style = txt(40f, FontWeight.Bold))
            Text(receiptMethod(ride) + if (driver.isEmpty()) "" else " · avec $driver", style = txt(13.5f, color = Theme.muted))
        }
        RpBox {
            for ((i, leg) in (listOf("Départ" to ride.o("pickup")) + ride.a("stops").map { "Arrêt" to it } + ("Arrivée" to ride.o("dropoff"))).withIndex()) {
                if (i > 0) RpLine()
                Column(Modifier.padding(vertical = 11.dp)) { Text(leg.first, style = txt(13f, color = Theme.muted)); Text(leg.second.s("address"), style = txt(15.5f, FontWeight.Bold)) }
            }
        }
        RpBox {
            receiptLines(ride).forEachIndexed { i, (name, value) ->
                if (i > 0) RpLine()
                Row(Modifier.fillMaxWidth().padding(vertical = 11.dp)) { Text(name, style = txt(15f), modifier = Modifier.weight(1f)); Text(euro(value), style = txt(15f, FontWeight.Bold)) }
            }
        }
        RpButton("Enregistrer ou partager en PDF", icon = Lucide.Share2) {
            error = ""
            scope.launch { try { Browser.shareFile(withContext(Dispatchers.IO) { receiptPdf(ride) }, "application/pdf") } catch (_: Exception) { error = "Le PDF n’a pas pu être préparé. Réessayez." } }
        }
        RpButton(if (invoice.isEmpty()) "Demander une facture" else "Demande transmise", icon = Lucide.FileText, white = false, busy = asking, enabled = invoice.isEmpty()) {
            asking = true; error = ""
            scope.launch {
                try { invoice = NativeAPI.call("POST", "/rides/${ride.s("id")}/invoice", Json()).s("message", "Votre demande a été transmise à l’assistance.") } catch (e: Exception) { error = e.userMessage() }
                asking = false
            }
        }
        OkText(invoice)
        ErrorText(error)
    }
}

// MARK: Portefeuille du client : cartes et paiements

@Composable
fun RiderWalletView() {
    val scope = rememberCoroutineScope()
    var cards by remember { mutableStateOf(listOf<Json>()) }
    var payments by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var form by remember { mutableStateOf<PayForm?>(null) }
    var edit by remember { mutableStateOf<Json?>(null) }
    suspend fun load() {
        try { cards = NativeAPI.call("GET", "/rider/cards").a("cards") } catch (e: Exception) { error = e.userMessage() }
        try { payments = NativeAPI.call("GET", "/riders/me/payments") } catch (_: Exception) { }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    fun add() { error = ""; scope.launch { try { form = RiderCards.form() } catch (e: Exception) { error = e.userMessage() } } }
    fun act(path: String, id: String) { edit = null; scope.launch { try { NativeAPI.call("POST", path, json("cardId" to id)) } catch (e: Exception) { error = e.userMessage() }; load() } }
    Screen("Portefeuille") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (payments.d("remaining") > 0) RpNote("Il vous reste ${euro(payments.d("remaining"))}. Choisissez « Solde » en commandant.", Lucide.Wallet, Theme.ok)
        if (!loading && cards.isEmpty()) {
            RpHero(Lucide.CreditCard, "Ajoutez votre carte", "Payez vos courses sans y penser.", filled = true) { RpButton("Ajouter une carte", icon = Lucide.Plus) { add() } }
            RpNote("Paiement sécurisé par Stripe. StrasDrive ne voit jamais votre numéro de carte.", Lucide.Lock)
            RpTitle("Vous pouvez aussi payer")
            RpBox { Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) { RpIcon(Lucide.Banknote); RpText("En espèces", "Directement au chauffeur") } }
        } else if (cards.isNotEmpty()) {
            RpTitle("Mes cartes")
            RpBox {
                for (card in cards) {
                    val main = card.b("is_default")
                    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).clickable { edit = card }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RpIcon(Lucide.CreditCard)
                        RpText(RiderCards.label(card), if (main) "Carte principale" else String.format(Locale.FRANCE, "Expire en %02d/%02d", card.i("exp_month"), card.i("exp_year") % 100), Modifier.weight(1f))
                        Icon(if (main) Lucide.Check else Lucide.ChevronRight, null, tint = if (main) Color.White else Theme.muted, modifier = Modifier.size(19.dp))
                    }
                    RpLine()
                }
                RpLink(Lucide.Plus, "Ajouter une carte") { add() }
            }
        }
        val items = payments.a("items")
        if (items.isNotEmpty()) {
            RpTitle(upperFirst(payments.s("month")), "${euro(payments.d("monthTotal"))} de courses")
            RpBox {
                items.forEachIndexed { i, item ->
                    if (i > 0) RpLine()
                    val back = item.s("kind") == "refund"
                    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RpIcon(if (back) Lucide.RotateCcw else Lucide.Car)
                        RpText(shortAddress(item.s("title")), "${isoFormat(item.s("at"), "d MMMM")} · ${item.s("method")}", Modifier.weight(1f))
                        Text((if (back) "+" else "") + euro(item.d("amount")), style = txt(15.5f, FontWeight.Bold, if (back) Theme.ok else Color.White))
                    }
                }
            }
        }
    }
    edit?.let { card ->
        RpSheet(RiderCards.label(card), { edit = null }) {
            if (!card.b("is_default")) RpButton("En faire la carte principale") { act("/rider/cards/default", card.s("id")) }
            RpButton("Supprimer cette carte", white = false, tint = Theme.danger) { act("/rider/cards/delete", card.s("id")) }
        }
    }
    form?.let { PaySheet(it, { form = null }) { card -> AppScope.launch { try { RiderCards.save(card) } catch (e: Exception) { error = e.userMessage() }; load() } } }
}

// MARK: Solde à régulariser

@Composable
fun DebtsView() {
    val scope = rememberCoroutineScope()
    val nav = LocalNav.current
    var view by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var paying by remember { mutableStateOf(false) }
    var form by remember { mutableStateOf<PayForm?>(null) }
    suspend fun load() {
        try { view = NativeAPI.call("GET", "/riders/me/debts"); error = "" } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    fun reason(d: Json) = d.s("label", "Frais").replace(" impayés", "")
    val due = view.a("debts").filter { it.d("dueCents") > 0 }
    val paid = view.a("debts").filter { it.s("status") == "settled" }
    Screen("Solde à régulariser") {
        if (loading) LoadingBox()
        if (!loading && error.isEmpty() && due.isEmpty()) RpHero(Lucide.Check, "Tout est réglé", "Vous n’avez rien à payer.", filled = true) { RpButton("Commander une course") { nav.popToRoot(); RiderFlow.order(null) } }
        if (due.isNotEmpty()) {
            val total = due.sumOf { it.d("dueCents") } / 100
            RpPanel {
                Text("Reste à payer", style = txt(13f, color = Theme.muted))
                Text(euro(total), style = txt(40f, FontWeight.Bold))
                for (d in due) {
                    var detail = "${reason(d)} : ${euro(d.d("advancedCents") / 100)}"
                    if (d.d("feeCents") > 0) detail += " · frais de régularisation : ${euro(d.d("feeCents") / 100)}"
                    if (d.d("repaidCents") > 0) detail += " · déjà payé : ${euro(d.d("repaidCents") / 100)}"
                    RpStep("✓", "Course du ${isoFormat(d.s("createdAt"), "d MMMM")}", detail, Theme.ok)
                    RpStep("!", "Paiement non passé", "Ce montant n’a pas pu être prélevé", Theme.danger)
                }
                RpStep("3", "Régler le montant", "Puis vous pouvez commander de nouveau")
                Gap(6)
                RpButton("Payer ${euro(total)}", busy = paying) {
                    paying = true; error = ""
                    scope.launch {
                        try {
                            val res = NativeAPI.call("POST", "/riders/me/debts/checkout", json("inApp" to true, "origin" to "https://strasdrive.fr"))
                            form = PayForm("Solde à régulariser", "Payer ${euro(res.d("amountCents") / 100)}", "checkout", res)
                        } catch (e: Exception) { error = e.userMessage() }
                        paying = false
                    }
                }
            }
            RpBox { RpLink(Lucide.CircleHelp, "Ce montant me paraît faux", square = false) { nav.push { HelpDeskView("Un paiement", reason(due.first()), "Ce montant me paraît faux : ") } } }
        }
        ErrorText(error)
        if (paid.isNotEmpty()) {
            RpTitle("Déjà réglé")
            RpBox {
                paid.forEachIndexed { i, d ->
                    if (i > 0) RpLine()
                    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RpIcon(Lucide.Check)
                        RpText(reason(d), if (d.s("settledAt").isEmpty()) "Payé" else "Payé le ${isoFormat(d.s("settledAt"), "d MMMM")}", Modifier.weight(1f))
                        Text(euro(d.d("repaidCents") / 100), style = txt(15.5f, FontWeight.Bold))
                    }
                }
            }
        }
    }
    form?.let { f -> PaySheet(f, { form = null }) { AppScope.launch { try { NativeAPI.call("GET", "/riders/me/debts/checkout?session_id=${f.session}&hosted=1") } catch (_: Exception) { }; load() } } }
}

// MARK: Inbox

private val TOPICS = listOf("Une course" to Lucide.Car, "Un paiement" to Lucide.CreditCard, "Objet oublié" to Lucide.Search, "Mon compte" to Lucide.UserRound)

/** Choisir son problème, la course concernée, puis écrire. Avec « about » ou « topic », la demande s'ouvre directement. */
@Composable
fun HelpDeskView(topic: String = "", about: String = "", draft: String = "") {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    val direct = topic.isNotEmpty() || about.isNotEmpty()
    var rows by RiderInbox::rows
    var target by remember { mutableStateOf<Json?>(null) }
    var deleting by remember { mutableStateOf(false) }
    var rides by remember { mutableStateOf(listOf<Json>()) }
    var step by remember { mutableStateOf(if (direct) "write" else "home") }
    var subject by remember { mutableStateOf(topic.ifEmpty { "Une course" }) }
    var rideText by remember { mutableStateOf(about) }
    var openId by remember { mutableStateOf("") }
    var text by remember { mutableStateOf(draft) }
    var sending by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    suspend fun load() {
        try { RiderInbox.refresh() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
    }
    LaunchedEffect(Unit) {
        load()
        try { rides = NativeAPI.call("GET", "/rides?view=rider&limit=10").a("rides").filter { it.s("status") in listOf("completed", "cancelled") } } catch (_: Exception) { }
    }
    // Réponse de l'assistance : la conversation ouverte se met à jour toute seule.
    LaunchedEffect(openId) { while (openId.isNotEmpty()) { delay(15_000); load() } }
    // Conversation affichée : sa dernière réponse est lue.
    val shown = rows.firstOrNull { it.s("id") == openId }
    LaunchedEffect(shown?.s("updatedAt")) { shown?.let { RiderInbox.markRead(it) } }
    fun close() {
        if (step == "home" || (direct && step == "write")) { if (nav.entries.isNotEmpty()) nav.pop() } else { step = "home"; openId = ""; text = ""; error = ""; rideText = "" }
    }
    androidx.activity.compose.BackHandler(enabled = step != "home" && LocalTabActive.current) { close() }
    @Composable
    fun bubble(message: String, note: String, mine: Boolean) = Row(Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
        Column(Modifier.widthIn(max = 290.dp).clip(RoundedCornerShape(20.dp)).background(if (mine) Color.White else rgb(0x1F1F23)).padding(horizontal = 15.dp, vertical = 11.dp)) {
            Text(message, style = txt(15.5f, color = if (mine) Color.Black else Color.White))
            Text(note, style = txt(11.5f, color = if (mine) rgb(0x55585F) else Theme.muted), modifier = Modifier.padding(top = 3.dp))
        }
    }
    // Message parti mais pas encore enregistré, puis les trois points pendant que l'assistant écrit.
    @Composable
    fun waiting() {
        if (pending.isEmpty()) return
        bubble(pending, "Envoi", true)
        if (step == "write" || !humanFollows(rows.firstOrNull { it.s("id") == openId } ?: Json()))
            TypingDots(Modifier.clip(RoundedCornerShape(20.dp)).background(rgb(0x1F1F23)).padding(horizontal = 15.dp, vertical = 13.dp))
    }
    @Composable
    fun composer() = Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(26.dp)).padding(6.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        BasicTextField(text, { text = it.take(4000) }, Modifier.weight(1f).heightIn(min = 44.dp, max = 130.dp).padding(horizontal = 12.dp, vertical = 11.dp), textStyle = txt(16f), cursorBrush = SolidColor(Color.White),
            decorationBox = { inner -> if (text.isEmpty()) Text("Votre message", style = txt(16f, color = Theme.muted)); inner() })
        RpRound(Lucide.Send, "Envoyer", white = true, enabled = text.isNotBlank() && !sending) {
            // Le message s'affiche et le champ se vide tout de suite ; l'envoi continue derrière.
            val message = text.trim(); val from = step; val opened = openId
            val body = if (step == "thread") json("id" to openId, "text" to message) else json("subject" to if (rideText.isEmpty()) subject else "$subject — $rideText", "text" to message)
            sending = true; error = ""; pending = message; text = ""
            scope.launch {
                try {
                    val row = NativeAPI.call("POST", "/users/me/support", body).o("thread")
                    if (row.s("id").isNotEmpty()) {
                        RiderInbox.put(row)
                        if (step == from && openId == opened) { openId = row.s("id"); step = "thread" }
                    }
                } catch (e: Exception) { error = e.userMessage(); if (text.isEmpty()) text = message }
                pending = ""; sending = false
                load()
            }
        }
    }
    Screen(when (step) { "home" -> "Inbox"; "thread" -> "Votre demande"; else -> subject }, onClose = if (step == "home") null else ({ close() })) {
        when (step) {
            "home" -> {
                RpTitle("De quoi s’agit-il ?")
                for (pair in TOPICS.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    for ((name, icon) in pair) DpTile(icon, name, Modifier.weight(1f)) { subject = name; rideText = ""; text = ""; step = if (name != "Mon compte" && rides.isNotEmpty()) "ride" else "write" }
                }
                if (rows.isEmpty() && RiderInbox.loading && error.isEmpty()) LoadingBox()
                if (rows.isNotEmpty()) {
                    RpTitle("Vos échanges")
                    RpBox {
                        rows.forEachIndexed { i, row ->
                            if (i > 0) RpLine()
                            SwipeDelete(onDelete = { target = row; error = "" }) { InboxRow(row, RiderInbox.isUnread(row)) { openId = row.s("id"); text = ""; step = "thread" } }
                        }
                    }
                }
                RpNote("Pour une urgence, appelez le 17, le 15 ou le 112.")
            }
            "ride" -> {
                RpTitle("Quelle course ?")
                RpBox {
                    for (ride in rides) {
                        Row(Modifier.fillMaxWidth().clickable { rideText = rideLabel(ride); step = "write" }.padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            RpDate(rideAt(ride))
                            val driver = ride.o("driver").s("name")
                            RpText("${shortAddress(ride.o("dropoff").s("address"))} · ${ridePrice(ride)}", isoFormat(rideAt(ride), "HH:mm") + if (driver.isEmpty()) "" else " · avec $driver", Modifier.weight(1f))
                        }
                        RpLine()
                    }
                    RpLink(Lucide.MoreHorizontal, "Une autre course, ou aucune", square = false) { rideText = ""; step = "write" }
                }
            }
            "write" -> {
                if (rideText.isNotEmpty()) RpNote(rideText, Lucide.Car)
                bubble(if (subject == "Objet oublié") "Décrivez l’objet et l’endroit où vous étiez assis. L’assistant automatique note tout, puis un responsable contacte votre chauffeur." else "Expliquez-nous ce qui s’est passé. L’assistant automatique vous répond tout de suite, et un responsable reprend si besoin.", "Assistant automatique", false)
                waiting()
                composer()
            }
            else -> {
                val row = rows.firstOrNull { it.s("id") == openId } ?: Json()
                Text(row.s("subject"), style = txt(15f, FontWeight.SemiBold, Theme.muted))
                for (m in row.a("messages")) { val admin = m.s("from") == "admin"; bubble(m.s("text"), (if (m.b("bot")) "Assistant automatique · " else if (admin) "Responsable StrasDrive · " else "") + isoFormat(m.s("createdAt"), "d MMM, HH:mm"), !admin) }
                waiting()
                composer()
            }
        }
        ErrorText(error)
    }
    target?.let { row ->
        ConfirmDialog(
            "Supprimer cette conversation ?", "Elle disparaît de votre Inbox. StrasDrive garde sa copie, et une nouvelle réponse la fera réapparaître.", if (deleting) "Suppression…" else "Supprimer",
            onConfirm = {
                if (!deleting) {
                    deleting = true
                    scope.launch {
                        try {
                            NativeAPI.call("DELETE", "/users/me/support", json("id" to row.s("id"), "expectedUpdatedAt" to row.s("updatedAt")))
                            rows = rows.filter { it.s("id") != row.s("id") }
                        } catch (e: Exception) { error = e.userMessage() }
                        deleting = false; target = null
                    }
                }
            },
            onDismiss = { if (!deleting) target = null },
        )
    }
}

// MARK: Mes données

private fun granted(permission: String) = ContextCompat.checkSelfPermission(Host.app, permission) == PackageManager.PERMISSION_GRANTED

@Composable
fun PrivacyView() {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var tick by remember { mutableIntStateOf(0) }
    var closing by remember { mutableStateOf(false) }
    var exporting by remember { mutableStateOf(false) }
    var assistant by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { try { assistant = NativeAPI.call("GET", "/users/me/assistant").s("choice") } catch (_: Exception) { } }
    var saved by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var asked by remember { mutableStateOf(setOf<String>()) }
    // Relu en continu : l'état change aussi depuis les réglages du téléphone.
    LaunchedEffect(Unit) { while (true) { delay(1500); tick++ } }
    fun settings() { try { Host.activity?.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + Host.app.packageName))) } catch (_: Exception) { } }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> tick++; if (!ok) settings() }
    fun export() {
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
                    if (result.isEmptyJson()) result = data.copy()
                    for (key in keys) for (row in data.a(key)) {
                        val id = row.s("id")
                        if (id.isNotEmpty() && !seen.getValue(key).add(id)) continue
                        collections.getValue(key).put(row)
                    }
                    if (!data.o("pagination").b("hasMore") || page > 400) break
                    page++
                }
                for ((k, v) in collections) result.put(k, v)
                result.remove("pagination")
                val file = File(Host.app.cacheDir, "strasdrive-mes-donnees.json")
                withContext(Dispatchers.IO) { file.writeText(result.toString(2)) }
                saved = true
                Browser.shareFile(file, "application/json")
            } catch (e: Exception) { error = e.userMessage() }
            exporting = false
        }
    }
    @Composable
    fun permission(name: String, icon: ImageVector, on: Boolean, permission: String?, modifier: Modifier) = Column(
        modifier.clip(RoundedCornerShape(18.dp)).background(Theme.raised).border(1.dp, frameLine, RoundedCornerShape(18.dp)).clickable {
            if (on || permission == null || permission in asked) settings() else { asked = asked + permission; ask.launch(permission) }
        }.padding(vertical = 13.dp, horizontal = 4.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.size(23.dp))
        Text(name, style = txt(13f, FontWeight.Bold), maxLines = 1)
        Text(if (on) "Autorisé" else "Refusé", style = txt(13f, color = if (on) Theme.ok else Theme.muted))
    }
    Screen("Mes données") {
        val now = tick
        RpTitle("Autorisations")
        Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            permission("Position", Lucide.MapPin, now >= 0 && (granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION)), Manifest.permission.ACCESS_FINE_LOCATION, Modifier.weight(1f))
            permission("Notifications", Lucide.BellRing, now >= 0 && NotificationManagerCompat.from(Host.app).areNotificationsEnabled(), if (Build.VERSION.SDK_INT >= 33) Manifest.permission.POST_NOTIFICATIONS else null, Modifier.weight(1f))
            permission("Appareil photo", Lucide.Camera, now >= 0 && granted(Manifest.permission.CAMERA), Manifest.permission.CAMERA, Modifier.weight(1f))
        }
        RpTitle("Ce que nous gardons")
        RpBox {
            RpLink(Lucide.UserRound, "Mon profil", "Nom, téléphone, e-mail") { nav.push { RiderAccountView() } }; RpLine()
            RpLink(Lucide.Car, "Mes courses", "Trajets, dates et prix") { nav.push { RiderRidesView() } }; RpLine()
            RpLink(Lucide.CreditCard, "Mes paiements", "Jamais votre numéro de carte") { nav.push { RiderWalletView() } }; RpLine()
            RpLink(Lucide.MessageCircle, "Mes messages", "Chauffeurs et assistance") { nav.push { HelpDeskView() } }
        }
        RpTitle("Ce que vous pouvez faire")
        RpBox {
            RpLink(Lucide.FileText, "Politique de confidentialité", "Ce que nous en faisons") { Browser.open("https://strasdrive.fr/privacy") }; RpLine()
            RpLink(Lucide.MessageCircle, "Assistant automatique", when (assistant) { "yes" -> "Accepté : Claude, d’Anthropic"; "no" -> "Refusé : une personne vous répond"; else -> "Demandé à votre premier message" }) {
                scope.launch { val choice = AssistantConsent.ask() ?: return@launch; try { assistant = NativeAPI.call("POST", "/users/me/assistant", json("choice" to choice)).s("choice") } catch (e: Exception) { error = e.userMessage() } }
            }; RpLine()
            RpLink(Lucide.Download, "Télécharger mes données", if (exporting) "Préparation du fichier…" else "Un fichier à garder") { if (!exporting) export() }; RpLine()
            RpLink(Lucide.Trash2, "Supprimer mon compte", "Définitif", danger = true) { closing = true }
        }
        ErrorText(error)
    }
    if (closing) CloseAccountSheet(saved, exporting, { export() }) { closing = false }
}

/** Avant de supprimer : ce qui bloque, ce qui part, et une dernière chance de garder ses données. */
@Composable
private fun CloseAccountSheet(saved: Boolean, exporting: Boolean, onExport: () -> Unit, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var checked by remember { mutableStateOf(false) }
    var debt by remember { mutableStateOf(false) }
    var riding by remember { mutableStateOf(false) }
    var plans by remember { mutableIntStateOf(0) }
    var confirm by remember { mutableStateOf(false) }
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { debt = NativeAPI.call("GET", "/riders/me/debts").a("debts").any { it.d("dueCents") > 0 } } catch (_: Exception) { }
        try { riding = NativeAPI.call("GET", "/rides/active?view=rider").present("ride") } catch (_: Exception) { }
        try { plans = NativeAPI.call("GET", "/riders/me/scheduled-requests").a("requests").count { it.s("kind") == "transport" } } catch (_: Exception) { }
        checked = true
    }
    RpSheet("Supprimer mon compte", onDismiss) {
        RpPanel {
            Text("Avant de partir", style = txt(18f, FontWeight.Bold))
            if (!checked) RpEmpty("Vérification…") else {
                RpStep(if (debt) "!" else "✓", if (debt) "Un montant reste à payer" else "Rien à payer", if (debt) "Réglez-le avant de supprimer le compte" else "Votre solde est réglé", if (debt) Theme.danger else Theme.ok)
                RpStep(if (riding) "!" else "✓", if (riding) "Une course est en cours" else "Aucune course en cours", when (plans) { 0 -> "Et aucune réservation à venir"; 1 -> "1 réservation sera annulée"; else -> "$plans réservations seront annulées" }, if (riding) Theme.danger else Theme.ok)
                RpStep(if (saved) "✓" else "!", if (saved) "Données téléchargées" else "Données non téléchargées", if (saved) "Le fichier est prêt" else "Vous ne pourrez plus les récupérer", if (saved) Theme.ok else Theme.danger)
            }
            if (!saved) { Gap(6); RpButton("Télécharger mes données", icon = Lucide.Download, white = false, busy = exporting, onClick = onExport) }
        }
        RpTitle("Ce qui sera supprimé")
        RpBox {
            Text("Profil, photo, cartes, favori et messages", style = txt(15f), modifier = Modifier.padding(vertical = 14.dp)); RpLine()
            Text("Si vous avez déjà payé une course, le montant et la date restent dans nos comptes, sans votre nom.", style = txt(15f), modifier = Modifier.padding(vertical = 14.dp))
        }
        ErrorText(error)
        GoldButton("Supprimer mon compte", danger = true, loading = working, enabled = checked && !debt && !riding) { confirm = true }
        Box(Modifier.fillMaxWidth().heightIn(min = 44.dp).clip(CircleShape).clickable(onClick = onDismiss), contentAlignment = Alignment.Center) { Text("Garder mon compte", style = txt(15.5f, FontWeight.SemiBold, Theme.muted)) }
    }
    if (confirm) ConfirmDialog("Supprimer le compte ?", "C’est définitif.", "Supprimer", cancel = "Garder", onConfirm = {
        working = true; error = ""
        scope.launch { try { NativeAPI.call("POST", "/users/me/deletion-request", Json()); Session.signOut() } catch (e: Exception) { error = e.userMessage() }; working = false }
    }, onDismiss = { confirm = false })
}
