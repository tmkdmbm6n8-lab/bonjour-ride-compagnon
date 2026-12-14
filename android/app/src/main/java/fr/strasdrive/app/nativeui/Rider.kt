package fr.strasdrive.app.nativeui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Message
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.Navigation
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Locale

// MARK: Modèle de course passager

class RiderModel {
    var ride by mutableStateOf<Json?>(null)
    var completed by mutableStateOf<Json?>(null)
    var loaded by mutableStateOf(false)
    private var job: Job? = null

    fun start() {
        job?.cancel()
        job = AppScope.launch {
            while (isActive) {
                refresh()
                delay(3000)
            }
        }
    }

    fun stop() { job?.cancel() }

    suspend fun refresh() {
        try {
            val res = NativeAPI.call("GET", "/rides/active?view=rider")
            val next = if (res.present("ride")) res.o("ride") else null
            if (next != null) {
                val before = ride?.s("status") ?: ""
                val after = next.s("status")
                if (before.isNotEmpty() && before != after) {
                    when (after) {
                        "accepted" -> NativeSound.play("driver-found")
                        "arrived" -> NativeSound.play("arrived")
                        "in_progress" -> NativeSound.play("started")
                    }
                }
                ride = next
            } else ride?.let { old ->
                ride = null
                loadCompleted(old.s("id"))
            }
            loaded = true
        } catch (_: Exception) { loaded = true }
    }

    private suspend fun loadCompleted(id: String) {
        if (id.isEmpty()) return
        val res = try { NativeAPI.call("GET", "/rides/$id") } catch (_: Exception) { return }
        val r = if (res.present("ride")) res.o("ride") else res
        if (r.s("status") == "completed") { completed = r; NativeSound.play("completed") }
        else if (r.s("status") == "cancelled") NativeSound.play("cancelled")
    }
}

// MARK: Racine passager

@Composable
fun RiderRootView() {
    val model = remember { RiderModel() }
    DisposableEffect(Unit) {
        model.start()
        NativeLocation.start(background = false)
        onDispose { model.stop() }
    }
    WebTabHost(
        tabs = listOf(
            WebTab("Voyager", Icons.Outlined.Navigation), WebTab("Favori", Icons.Outlined.FavoriteBorder),
            WebTab("Réservation", Icons.Outlined.EventAvailable), WebTab("Récurrents", Icons.Filled.Repeat),
            WebTab("Menu", Icons.Filled.Menu),
        ),
        pages = listOf(
            { val n = remember { NavStack() }; NavHost(n) { RiderHomeView(model) } },
            { val n = remember { NavStack() }; NavHost(n) { FavoriteView(showBack = false) } },
            { val n = remember { NavStack() }; NavHost(n) { ScheduledListView("transport") } },
            { val n = remember { NavStack() }; NavHost(n) { ScheduledListView("recurring") } },
            { val n = remember { NavStack() }; NavHost(n) { ProfileView(showBack = false) } },
        ),
    )
}

// MARK: Accueil passager

@Composable
fun RiderHomeView(model: RiderModel) {
    val ride = model.ride
    val done = model.completed
    when {
        ride != null -> ActiveRideView(model, ride)
        done != null -> RateRideView(done) { model.completed = null }
        else -> BookingView(model)
    }
}

// MARK: Réservation

@Composable
fun BookingView(model: RiderModel) {
    val scope = rememberCoroutineScope()
    var pickup by remember { mutableStateOf<Place?>(null) }
    var dropoff by remember { mutableStateOf<Place?>(null) }
    var estimate by remember { mutableStateOf<Json?>(null) }
    var vehicle by remember { mutableStateOf("economy") }
    var payment by remember { mutableStateOf("wallet") }
    var picking by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    var booking by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val vehicles = listOf("economy" to "Éco", "comfort" to "Confort", "pet" to "Animaux", "xl" to "XL")

    fun refreshEstimate() {
        val p = pickup; val d = dropoff
        if (p == null || d == null) { estimate = null; return }
        loading = true; error = ""
        scope.launch {
            try {
                val res = NativeAPI.call("POST", "/rides/estimate", json("pickup" to p.payload, "dropoff" to d.payload))
                estimate = res
                if (!res.o("estimates").present(vehicle)) vehicles.firstOrNull { res.o("estimates").present(it.first) }?.let { vehicle = it.first }
            } catch (e: Exception) { error = e.userMessage(); estimate = null }
            loading = false
        }
    }

    val here = NativeLocation.last
    LaunchedEffect(here != null) {
        if (pickup != null || here == null) return@LaunchedEffect
        pickup = Place("Ma position", "Ma position", here.latitude, here.longitude)
        try {
            val res = NativeAPI.call("GET", "/geo/search?reverse=1&lat=${here.latitude}&lng=${here.longitude}")
            res.a("results").firstOrNull()?.let { pickup = Place(it); refreshEstimate() }
        } catch (_: Exception) { }
    }

    val pins = listOfNotNull(
        pickup?.let { MapPin("Départ", it.lat, it.lng, PIN_GREEN) },
        dropoff?.let { MapPin("Destination", it.lat, it.lng, PIN_YELLOW) },
    )
    val selectedTotal = estimate?.o("estimates")?.o(vehicle)?.d("total") ?: 0.0

    Box(Modifier.fillMaxSize().background(Theme.bg)) {
        MapPane(pins, Modifier.fillMaxSize())
        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().heightIn(max = 470.dp).padding(8.dp)
                .clip(RoundedCornerShape(22.dp)).background(Theme.bg.copy(alpha = 0.96f))
                .verticalScroll(rememberScrollState()).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SdCard {
                AddressButton("Départ", pickup, Theme.ok) { picking = "pickup" }
                Spacer(Modifier.height(10.dp))
                AddressButton("Destination", dropoff, Theme.gold) { picking = "dropoff" }
            }
            if (loading) LoadingBox()
            estimate?.let { est ->
                val route = est.o("route")
                SdCard {
                    InfoRow("Distance", kmLabel(route.d("distanceMeters")))
                    Spacer(Modifier.height(8.dp))
                    InfoRow("Durée estimée", minutesLabel(route.d("durationSeconds")))
                }
                for ((key, label) in vehicles.filter { est.o("estimates").present(it.first) }) {
                    val fare = est.o("estimates").o(key)
                    val on = vehicle == key
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (on) Theme.gold else Theme.card)
                            .clickable { vehicle = key }.padding(16.dp),
                    ) {
                        Text(label, style = txt(17f, FontWeight.SemiBold, if (on) Color.Black else Color.White))
                        Spacer(Modifier.weight(1f))
                        Text(euro(fare.d("total")), style = txt(17f, FontWeight.Bold, if (on) Color.Black else Color.White))
                    }
                }
                Segmented(listOf("wallet" to "Portefeuille", "card" to "Carte", "cash" to "Espèces"), payment) { payment = it }
            }
            ErrorText(error)
            if (estimate != null) {
                GoldButton("Commander · ${euro(selectedTotal)}", loading = booking) {
                    val p = pickup ?: return@GoldButton; val d = dropoff ?: return@GoldButton
                    booking = true; error = ""
                    scope.launch {
                        try {
                            val res = NativeAPI.call("POST", "/rides", json(
                                "pickup" to p.payload, "dropoff" to d.payload, "vehicleType" to vehicle, "paymentMethod" to payment,
                                "favorite" to false, "deviceKey" to InstallKey.value,
                            ))
                            if (res.present("ride")) model.ride = res.o("ride")
                            model.refresh()
                        } catch (e: Exception) {
                            error = e.userMessage()
                            if (error.lowercase().contains("carte")) Browser.open("https://strasdrive.fr/wallet")
                        }
                        booking = false
                    }
                }
            }
        }
    }
    picking?.let { kind ->
        PlaceSearchSheet(if (kind == "pickup") "Point de départ" else "Destination", onDismiss = { picking = null }) { place ->
            if (kind == "pickup") pickup = place else dropoff = place
            refreshEstimate()
        }
    }
}

@Composable
private fun AddressButton(title: String, place: Place?, tint: Color, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(tint))
        Spacer(Modifier.width(12.dp))
        Column {
            Text(title, style = txt(12f, color = Theme.muted))
            Text(
                place?.name?.takeIf { it.isNotEmpty() } ?: "Choisir une adresse",
                style = txt(16f, FontWeight.Medium, if (place == null) Theme.muted else Color.White), maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

// MARK: Course en cours (passager)

@Composable
fun ActiveRideView(model: RiderModel, ride: Json) {
    val scope = rememberCoroutineScope()
    var showChat by remember { mutableStateOf(false) }
    var confirmCancel by remember { mutableStateOf(false) }
    var policy by remember { mutableStateOf(Json()) }
    var error by remember { mutableStateOf("") }
    val status = ride.s("status")
    val driver = ride.o("driver")

    val pins = buildList {
        val p = ride.o("pickup"); val d = ride.o("dropoff"); val loc = driver.o("location")
        if (p.present("lat")) add(MapPin("Départ", p.d("lat"), p.d("lng"), PIN_GREEN))
        if (d.present("lat")) add(MapPin("Arrivée", d.d("lat"), d.d("lng"), PIN_YELLOW))
        if (loc.present("lat")) add(MapPin("Chauffeur", loc.d("lat"), loc.d("lng"), PIN_WHITE))
    }
    val title = when (status) {
        "searching" -> "Recherche d’un chauffeur…"
        "accepted" -> "Votre chauffeur arrive"
        "arrived" -> "Votre chauffeur est arrivé"
        "in_progress" -> "Course en cours"
        "queued" -> "Chauffeur en fin de course"
        else -> "Course"
    }
    val detail = when (status) {
        "searching" -> "Nous contactons les chauffeurs proches de vous."
        "accepted" -> if (driver.present("name")) "${driver.s("name")} se dirige vers votre point de départ." else ""
        "arrived" -> "Rejoignez-le et donnez-lui votre code PIN."
        "in_progress" -> "Bon trajet !"
        "queued" -> "Votre chauffeur termine une course puis vient vous chercher."
        else -> ""
    }

    Column(Modifier.fillMaxSize().background(Theme.bg)) {
        MapPane(pins, Modifier.fillMaxWidth().height(260.dp))
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SdCard {
                Text(title, style = txt(22f, FontWeight.Bold))
                if (status == "searching") { Gap(8); Spinner() }
                Gap(8)
                Text(detail, style = txt(15f, color = Theme.muted))
            }
            if (ride.present("driver")) {
                val v = driver.o("vehicle")
                SdCard {
                    Text(driver.s("name", "Chauffeur"), style = txt(18f, FontWeight.Bold))
                    Text("★ ${String.format(Locale.FRANCE, "%.1f", driver.d("rating", 5.0))} · ${driver.i("totalTrips")} courses", style = txt(14f, color = Theme.muted))
                    val car = listOf(v.s("make"), v.s("model"), v.s("color")).filter { it.isNotEmpty() }.joinToString(" ")
                    if (car.isNotEmpty()) Text(car, style = txt(15f))
                    if (v.s("plate").isNotEmpty()) Text(v.s("plate"), style = txt(17f, FontWeight.Bold, Theme.gold).copy(fontFamily = FontFamily.Monospace))
                }
            }
            if (status in listOf("accepted", "arrived") && ride.s("pin").isNotEmpty()) {
                SdCard {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("Code PIN à donner au chauffeur", style = txt(13f, color = Theme.muted))
                        Text(ride.s("pin"), style = txt(40f, FontWeight.Bold, Theme.gold).copy(fontFamily = FontFamily.Monospace))
                    }
                }
            }
            SdCard {
                InfoRow("Départ", ride.o("pickup").s("address")); Gap(8)
                InfoRow("Arrivée", ride.o("dropoff").s("address")); Gap(8)
                InfoRow("Prix", euro(ride.o("fare").d("total")))
            }
            ErrorText(error)
            if (status in listOf("accepted", "arrived", "in_progress")) {
                GoldButton("Message au chauffeur", filled = false, icon = Icons.AutoMirrored.Filled.Message) { showChat = true }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    GoldButton("Police 17", Modifier.weight(1f), filled = false, danger = true) { Browser.dial("17") }
                    GoldButton("Urgences 112", Modifier.weight(1f), filled = false, danger = true) { Browser.dial("112") }
                }
            }
            if (status != "in_progress") {
                GoldButton("Annuler la course", filled = false, danger = true) {
                    scope.launch {
                        policy = try { NativeAPI.call("GET", "/rides/${ride.s("id")}/cancellation-policy") } catch (_: Exception) { Json() }
                        confirmCancel = true
                    }
                }
            }
        }
    }
    if (showChat) ChatSheet(ride.s("id"), "rider") { showChat = false }
    if (confirmCancel) {
        val fee = policy.d("fee")
        ConfirmDialog(
            "Annuler la course",
            if (policy.b("enabled") && fee > 0) "Des frais d’annulation de ${euro(fee)} s’appliquent." else "Voulez-vous vraiment annuler cette course ?",
            confirm = "Annuler la course", cancel = "Retour",
            onConfirm = {
                error = ""
                scope.launch {
                    val body = json("reason" to "Annulation par le passager")
                    if (policy.b("enabled")) body.put("expectedCancellationCents", Math.round(fee * 100))
                    try {
                        NativeAPI.call("POST", "/rides/${ride.s("id")}/cancel", body)
                        model.ride = null
                        model.refresh()
                    } catch (e: Exception) { error = e.userMessage() }
                }
            },
            onDismiss = { confirmCancel = false },
        )
    }
}

// MARK: Note de fin de course

@Composable
fun RateRideView(ride: Json, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var rating by remember { mutableStateOf(5) }
    var comment by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    Screen("Course terminée", showBack = false) {
        SdCard {
            Text("Merci d’avoir voyagé avec StrasDrive", style = txt(20f, FontWeight.Bold)); Gap(10)
            InfoRow("Total", euro(ride.o("fare").d("total"))); Gap(10)
            InfoRow("Trajet", "${ride.o("pickup").s("address")} → ${ride.o("dropoff").s("address")}")
        }
        SdCard {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Notez votre chauffeur", style = txt(15f, color = Theme.muted))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (n in 1..5) {
                        Icon(if (n <= rating) Icons.Filled.Star else Icons.Filled.StarBorder, "$n étoiles", tint = Theme.gold,
                            modifier = Modifier.size(38.dp).clickable { rating = n })
                    }
                }
                Field("Commentaire (facultatif)", comment, { comment = it })
            }
        }
        ErrorText(error)
        GoldButton("Envoyer ma note", loading = sending) {
            sending = true; error = ""
            scope.launch {
                try { NativeAPI.call("POST", "/rides/${ride.s("id")}/rate", json("rating" to rating, "comment" to comment)); onDone() }
                catch (e: Exception) { error = e.userMessage() }
                sending = false
            }
        }
        Text("Passer", style = txt(15f, color = Theme.muted), modifier = Modifier.fillMaxWidth().clickable { onDone() }.padding(8.dp),
            textAlign = androidx.compose.ui.text.style.TextAlign.Center)
    }
}

// MARK: Historique des courses (passager et chauffeur)

@Composable
fun RidesListView(view: String) {
    val nav = LocalNav.current
    var rides by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { rides = NativeAPI.call("GET", "/rides?view=$view&limit=50").a("rides") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Mes courses") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (!loading && rides.isEmpty() && error.isEmpty()) Text("Aucune course pour le moment.", style = txt(15f, color = Theme.muted))
        for (r in rides) {
            SdCard(Modifier.clickable { nav.push { RideDetailView(r, view) } }) {
                Row {
                    Text(shortDate(r.s("createdAt")), style = txt(13f, color = Theme.muted))
                    Spacer(Modifier.weight(1f))
                    Text(statusLabel(r.s("status")), style = txt(13f, FontWeight.SemiBold, statusColor(r.s("status"))))
                }
                Gap(6)
                Text(r.o("pickup").s("address"), style = txt(15f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("→ ${r.o("dropoff").s("address")}", style = txt(15f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Gap(6)
                val fare = r.o("fare")
                Text(if (view == "driver") euro(fare.d("driverEarnings", fare.d("total"))) else euro(fare.d("total")), style = txt(16f, FontWeight.Bold, Theme.gold))
            }
        }
    }
}

@Composable
fun RideDetailView(ride: Json, view: String) {
    Screen("Détail de la course") {
        SdCard {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                InfoRow("Date", shortDate(ride.s("createdAt")))
                InfoRow("Statut", statusLabel(ride.s("status")))
                InfoRow("Départ", ride.o("pickup").s("address"))
                InfoRow("Arrivée", ride.o("dropoff").s("address"))
                InfoRow("Distance", kmLabel(ride.o("route").d("distanceMeters")))
                InfoRow("Durée", minutesLabel(ride.o("route").d("durationSeconds")))
                InfoRow("Total", euro(ride.o("fare").d("total")))
                if (view == "driver") InfoRow("Gains", euro(ride.o("fare").d("driverEarnings")))
            }
        }
        if (ride.s("status") == "completed") GoldButton("Voir la facture", filled = false) { WebFallback.open("/rides/${ride.s("id")}") }
    }
}

// MARK: Portefeuille

@Composable
fun WalletView() {
    val scope = rememberCoroutineScope()
    val nav = LocalNav.current
    var balance by remember { mutableDoubleStateOf(0.0) }
    var transactions by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var paying by remember { mutableStateOf(false) }

    suspend fun load() {
        try {
            val res = NativeAPI.call("GET", "/wallet")
            balance = res.o("wallet").d("balance")
            transactions = res.a("transactions")
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }

    fun label(type: String) = when (type) {
        "topup" -> "Recharge"
        "ride_payment" -> "Course"
        "ride_earning" -> "Gain de course"
        "cash_commission" -> "Course en espèces"
        "payout" -> "Virement"
        "refund" -> "Remboursement"
        else -> type.ifEmpty { "Opération" }
    }

    Screen("Portefeuille") {
        SdCard {
            Text("Solde", style = txt(14f, color = Theme.muted))
            Text(euro(balance), style = txt(34f, FontWeight.Bold, Theme.gold))
        }
        SdCard {
            Text("Recharger", style = txt(13f, color = Theme.muted)); Gap(10)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (amount in listOf(10, 20, 50, 100)) {
                    GoldButton("$amount €", Modifier.weight(1f), filled = false, enabled = !paying) {
                        paying = true; error = ""
                        scope.launch {
                            try {
                                val res = NativeAPI.call("POST", "/wallet/checkout", json("amount" to amount, "hosted" to true, "origin" to "https://strasdrive.fr", "view" to "rider"))
                                val url = res.s("url")
                                if (url.isEmpty() || !res.present("sessionId")) throw NativeError(res.s("error", "Recharge indisponible pour le moment."))
                                val id = res.s("sessionId")
                                Browser.open(url) {
                                    AppScope.launch {
                                        try { NativeAPI.call("GET", "/wallet/checkout?session_id=$id&hosted=1") } catch (_: Exception) { }
                                        Session.refreshUser()
                                        load()
                                    }
                                }
                            } catch (e: Exception) { error = e.userMessage() }
                            paying = false
                        }
                    }
                }
            }
        }
        GoldButton("Mes cartes bancaires", filled = false) { nav.push { CardsView() } }
        ErrorText(error)
        if (loading) LoadingBox()
        for (t in transactions) {
            SdCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(label(t.s("type")), style = txt(15f, FontWeight.Medium))
                        Text(shortDate(t.s("created_at")), style = txt(12f, color = Theme.muted))
                    }
                    val amount = t.d("amount")
                    Text("${if (amount >= 0) "+" else "−"}${euro(kotlin.math.abs(amount))}", style = txt(15f, FontWeight.Bold, if (amount >= 0) Theme.ok else Color.White))
                }
            }
        }
    }
}

// MARK: Profil (commun passager / chauffeur)

@Composable
fun ProfileView(showBack: Boolean = true) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(Session.name) }
    var phone by remember { mutableStateOf(Session.user.s("phone")) }
    var message by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var confirmSignOut by remember { mutableStateOf(false) }
    Screen("Profil", showBack) {
        SdCard {
            Text(Session.name.ifEmpty { "Mon compte" }, style = txt(22f, FontWeight.Bold))
            Text(Session.user.s("email"), style = txt(15f, color = Theme.muted))
            Text("★ ${String.format(Locale.FRANCE, "%.1f", Session.user.o("rating").d("average", 5.0))}", style = txt(15f, color = Theme.gold))
        }
        Field("Nom", name, { name = it })
        Field("Téléphone", phone, { phone = it }, keyboard = KeyboardType.Phone)
        OkText(message)
        GoldButton("Enregistrer", loading = saving) {
            saving = true; message = ""
            scope.launch {
                try {
                    NativeAPI.call("PATCH", "/users/me", json("name" to name, "phone" to phone))
                    Session.refreshUser()
                    message = "Profil enregistré."
                } catch (e: Exception) { message = e.userMessage() }
                saving = false
            }
        }
        if (Session.canDrive) {
            GoldButton(if (Session.driverMode) "Passer en mode passager" else "Passer en mode chauffeur", filled = false) {
                Session.switchDriverMode(!Session.driverMode)
            }
        }
        if (Session.isAdmin) GoldButton("Administration", filled = false) { WebFallback.open("/admin") }
        if (!Session.canDrive && !Session.isAdmin) GoldButton("Devenir chauffeur", filled = false) { nav.push { BecomeDriverView() } }
        ChevronRow("Mes courses") { nav.push { RidesListView("rider") } }
        ChevronRow("Portefeuille") { nav.push { WalletView() } }
        ChevronRow("Arrivées gare et aéroport") { nav.push { TransportBoardView() } }
        ChevronRow("Mon chauffeur favori") { nav.push { FavoriteView() } }
        ChevronRow("Solde à régulariser") { nav.push { DebtsView() } }
        ChevronRow("Assistance") { nav.push { SupportView() } }
        ChevronRow("Aide et contact") { Browser.open("https://strasdrive.fr/contact") }
        ChevronRow("Conditions d’utilisation") { Browser.open("https://strasdrive.fr/terms") }
        ChevronRow("Politique de confidentialité") { Browser.open("https://strasdrive.fr/privacy") }
        ChevronRow("Mentions légales") { Browser.open("https://strasdrive.fr/mentions-legales") }
        GoldButton("Données personnelles et suppression du compte", filled = false) { nav.push { PrivacyView() } }
        GoldButton("Se déconnecter", filled = false, danger = true) { confirmSignOut = true }
    }
    if (confirmSignOut) ConfirmDialog("Se déconnecter ?", null, "Se déconnecter", onConfirm = { Session.signOut() }, onDismiss = { confirmSignOut = false })
}

// MARK: Cartes bancaires

@Composable
fun CardsView() {
    val scope = rememberCoroutineScope()
    var cards by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }

    suspend fun load() {
        try { cards = NativeAPI.call("GET", "/rider/cards").a("cards") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    fun act(path: String, id: String) {
        scope.launch {
            try { NativeAPI.call("POST", path, json("cardId" to id)); load() } catch (e: Exception) { error = e.userMessage() }
        }
    }

    Screen("Mes cartes") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (!loading && cards.isEmpty()) Text("Aucune carte enregistrée.", style = txt(15f, color = Theme.muted))
        for (c in cards) {
            SdCard {
                Row {
                    Text("${c.s("brand").replaceFirstChar { it.uppercase() }} •••• ${c.s("last4")}", style = txt(17f, FontWeight.SemiBold))
                    Spacer(Modifier.weight(1f))
                    if (c.b("is_default")) Text("Par défaut", style = txt(13f, FontWeight.SemiBold, Theme.gold))
                }
                Text("Expire ${String.format(Locale.FRANCE, "%02d", c.i("exp_month"))}/${c.i("exp_year")}", style = txt(13f, color = Theme.muted))
                Gap(8)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (!c.b("is_default")) GoldButton("Par défaut", Modifier.weight(1f), filled = false) { act("/rider/cards/default", c.s("id")) }
                    GoldButton("Supprimer", Modifier.weight(1f), filled = false, danger = true) { act("/rider/cards/delete", c.s("id")) }
                }
            }
        }
        GoldButton("Ajouter une carte") {
            error = ""
            scope.launch {
                try {
                    val res = NativeAPI.call("POST", "/rider/cards/hosted-setup", Json())
                    val url = res.s("url")
                    if (url.isEmpty()) throw NativeError("Ajout de carte indisponible.")
                    val id = res.s("sessionId")
                    Browser.open(url) {
                        AppScope.launch {
                            if (id.isNotEmpty()) try { NativeAPI.call("POST", "/rider/cards/hosted-save", json("sessionId" to id)) } catch (e: Exception) { error = e.userMessage() }
                            load()
                        }
                    }
                } catch (e: Exception) { error = e.userMessage() }
            }
        }
    }
}
