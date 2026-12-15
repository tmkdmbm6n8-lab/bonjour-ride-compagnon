package fr.strasdrive.app.nativeui

import android.location.Location
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.Message
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.EventAvailable
import androidx.compose.material.icons.filled.Flight
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Navigation
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Train
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.ReportProblem
import androidx.compose.material.icons.outlined.Route
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.outlined.WorkspacePremium
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material3.Icon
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import org.json.JSONArray
import java.util.Locale
import kotlin.math.ceil

// MARK: Modèle chauffeur

class DriverModel {
    var driver by mutableStateOf(Json())
    var online by mutableStateOf(false)
    var offer by mutableStateOf<Json?>(null)
    /** Réservation à l'avance proposée (comme sur le site : /api/drivers/me/advance-reservations). */
    var reservation by mutableStateOf<Json?>(null)
    var ride by mutableStateOf<Json?>(null)
    var nextRide by mutableStateOf<Json?>(null)
    var busy by mutableStateOf(false)
    var error by mutableStateOf("")
    var loaded by mutableStateOf(false)
    var todayEarnings by mutableStateOf(0.0)
    var lastRideEarnings by mutableStateOf(0.0)
    /** Solde du portefeuille chauffeur (négatif = somme due à StrasDrive). null tant qu'il n'est pas connu. */
    var walletBalance by mutableStateOf<Double?>(null)
    var toggling by mutableStateOf<String?>(null)

    private var loop: Job? = null
    private var lastSent = 0L
    private var lastOfferId = ""
    private var stopRing: (() -> Unit)? = null
    private var lastOfferWasMine = false
    private var reservationRing: (() -> Unit)? = null
    private val handledKey = "strasdrive.native.handledReservations"
    /** Réservations déjà acceptées, refusées ou expirées sur ce téléphone : elles ne sonnent plus. */
    private val handledReservations = Prefs.stringList(handledKey).toMutableList()
    /** Change à chaque passage en ligne / hors ligne : une lecture du profil partie avant ne doit pas écraser le nouvel état. */
    private var statusVersion = 0

    fun start() {
        loop?.cancel()
        // Fin de course signalée par le guidage : l'accueil oublie la course tout de suite et se met à jour.
        NativeGuidance.onRideEnded = { ride = null; nextRide = null; AppScope.launch { refreshRide() } }
        NativeLocation.onFix = { loc -> sendLocation(loc) }
        loop = AppScope.launch {
            var tick = 0
            while (isActive) {
                refreshRide()
                if (tick % 2 == 0) refreshProfile()
                if (tick % 4 == 0) {
                    AppLog.log("chauffeur en ligne=$online course=${ride?.s("id") ?: "aucune"} statut=${ride?.s("status") ?: "-"} offre=${offer?.s("rideId") ?: "aucune"}")
                }
                if (online || ride != null) refreshOffer()
                if (online && ride == null && offer == null) refreshReservation() else if (reservation != null) clearReservation()
                tick++
                delay(2500)
            }
        }
    }

    fun stop() {
        loop?.cancel()
        NativeLocation.onFix = null
    }

    private suspend fun refreshProfile() {
        val version = statusVersion
        try {
            val res = NativeAPI.call("GET", "/drivers/me")
            val fresh = res.o("driver")
            // Réponse partie avant un changement d'état : on garde l'état que l'on vient d'enregistrer.
            if (version != statusVersion || busy) fresh.put("isOnline", online)
            driver = fresh
            try {
                val me = NativeAPI.call("GET", "/users/me")
                val w = if (me.o("user").o("wallet").present("balance")) me.o("user").o("wallet") else me.o("wallet")
                if (w.present("balance")) walletBalance = w.d("balance")
            } catch (_: Exception) { }
            try {
                val e = NativeAPI.call("GET", "/drivers/me/earnings")
                todayEarnings = e.o("today").d("earnings")
                lastRideEarnings = (e.a("recentRides").firstOrNull() ?: Json()).o("fare").d("driverEarnings")
            } catch (_: Exception) { }
            if (!busy && version == statusVersion) online = driver.b("isOnline")
            updateTracking()
        } catch (_: Exception) { }
        loaded = true
    }

    fun reloadProfile() { AppScope.launch { refreshProfile() } }

    /** StrasDrive Pet : ajoute ou retire la gamme « pet » des gammes acceptées. */
    fun togglePet() {
        if (toggling != null) return
        if (driver.s("vehicleClass") == "pet") { error = "StrasDrive Pet est votre gamme principale."; return }
        val classes = driver.strings("acceptsClasses").toMutableList()
        if (classes.contains("pet")) classes.remove("pet") else classes.add("pet")
        save("pet", "/drivers/me/classes", json("acceptsClasses" to JSONArray(classes)))
    }

    /** Courses en espèces : accepte ou refuse. */
    fun toggleCash() {
        if (toggling != null) return
        val prefs = driver.o("tripPrefs")
        val current = if (prefs.present("acceptCash")) prefs.b("acceptCash") else true
        save("cash", "/drivers/me/preferences", json("tripPrefs" to json("acceptCash" to !current)))
    }

    private fun save(key: String, path: String, body: Json) {
        toggling = key; error = ""
        AppScope.launch {
            try {
                val res = NativeAPI.call("PATCH", path, body)
                if (res.present("driver")) driver = res.o("driver")
            } catch (e: Exception) { error = e.userMessage() }
            toggling = null
        }
    }

    suspend fun refreshRide() {
        try {
            val res = NativeAPI.call("GET", "/rides/active?view=driver")
            ride = if (res.present("ride")) res.o("ride") else null
            nextRide = if (res.present("nextRide")) res.o("nextRide") else null
            updateTracking()
        } catch (_: Exception) { }
    }

    private suspend fun refreshOffer() {
        val res = try { NativeAPI.call("GET", "/drivers/offers") } catch (e: Exception) {
            AppLog.log("ERREUR lecture des offres : ${e.userMessage()}", "error"); return
        }
        val next = if (res.present("offer")) res.o("offer") else null
        if (next != null && next.s("rideId") != lastOfferId) {
            AppLog.log("nouvelle offre reçue : ${next.s("rideId")}")
            lastOfferId = next.s("rideId")
            stopRing?.invoke()
            val kind = if (next.s("rideId").isEmpty()) "reservation-offer" else if (next.s("phase") == "destination") "destination-offer" else "offer"
            stopRing = NativeSound.ring(kind)
        }
        if (next == null) {
            if (lastOfferId.isNotEmpty()) {
                stopRing?.invoke(); stopRing = null
                if (!lastOfferWasMine) NativeSound.play("cancelled")
            }
            lastOfferId = ""; lastOfferWasMine = false
        }
        offer = next
    }

    private suspend fun refreshReservation() {
        val res = try { NativeAPI.call("GET", "/drivers/me/advance-reservations") } catch (_: Exception) { return }
        if (!online || ride != null || offer != null) return
        val list = res.a("reservations")
        val current = reservation
        if (current != null && list.any { it.s("id") == current.s("id") }) return
        val next = list.firstOrNull { !handledReservations.contains(it.s("id")) }
        if (next != null) {
            val r = next.copy().put("deadline", System.currentTimeMillis() / 1000.0 + 45)
            reservationRing?.invoke()
            reservationRing = NativeSound.ring("reservation-offer")
            AppLog.log("réservation proposée ${r.s("id")}")
            reservation = r
        } else if (reservation != null) clearReservation()
    }

    private fun clearReservation() {
        reservationRing?.invoke(); reservationRing = null
        reservation = null
    }

    private fun rememberReservation(id: String) {
        if (id.isEmpty() || handledReservations.contains(id)) return
        handledReservations.add(id)
        while (handledReservations.size > 250) handledReservations.removeAt(0)
        Prefs.setStringList(handledKey, handledReservations)
    }

    /** Refus (ou délai écoulé) : la réservation reste ouverte aux autres chauffeurs, elle ne sonne plus ici. */
    fun dismissReservation(expired: Boolean = false) {
        val r = reservation ?: return
        rememberReservation(r.s("id"))
        clearReservation()
        if (!expired) NativeSound.play("offer-dismissed")
    }

    suspend fun acceptReservation() {
        val r = reservation ?: return
        AppLog.log("acceptation réservation ${r.s("id")}")
        busy = true; error = ""
        try {
            NativeAPI.call("POST", "/drivers/me/advance-reservations/accept", json("id" to r.s("id")))
            rememberReservation(r.s("id")); clearReservation()
            NativeSound.play("offer-accepted")
        } catch (e: Exception) {
            error = e.userMessage()
            rememberReservation(r.s("id")); clearReservation()
        }
        busy = false
    }

    private fun updateTracking() {
        if (online || ride != null) {
            Host.keepAwake(true)
            NativeLocation.start(background = true)
        } else {
            Host.keepAwake(false)
            NativeLocation.stop()
        }
    }

    private fun sendLocation(loc: Location) {
        if (!online && ride == null) return
        val now = System.currentTimeMillis()
        if (now - lastSent < 3500) return
        lastSent = now
        val body = json("lat" to loc.latitude, "lng" to loc.longitude)
        if (loc.hasBearing()) body.put("heading", loc.bearing.toDouble())
        if (loc.hasSpeed()) body.put("speed", loc.speed.toDouble())
        AppScope.launch { try { NativeAPI.call("POST", "/drivers/location", body) } catch (_: Exception) { } }
    }

    fun goOnline(on: Boolean) {
        if (busy) return
        busy = true; error = ""
        statusVersion++
        AppScope.launch {
            try {
                val body = json("online" to on)
                if (on) {
                    NativeLocation.start(background = true)
                    val loc = NativeLocation.last ?: throw NativeError("Position GPS indisponible. Autorisez la localisation puis réessayez.")
                    body.put("location", json(
                        "lat" to loc.latitude, "lng" to loc.longitude,
                        "heading" to if (loc.hasBearing()) loc.bearing.toDouble() else 0.0,
                        "speed" to if (loc.hasSpeed()) loc.speed.toDouble() else 0.0,
                    ))
                    body.put("securitySignals", NativeLocation.securitySignals())
                }
                NativeAPI.call("POST", "/drivers/me/status", body)
                statusVersion++
                online = on
                driver = driver.with("isOnline", on)
                NativeSound.play(if (on) "driver-online" else "driver-offline")
                if (!on) { offer = null; stopRing?.invoke(); stopRing = null; clearReservation() }
                updateTracking()
            } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }

    suspend fun rideAction(id: String, action: String, body: Json = Json()): Boolean {
        AppLog.log("action course $action (course $id)")
        busy = true; error = ""
        return try {
            if (action == "arrive" || action == "start") NativeLocation.pushNow()
            NativeAPI.call("POST", "/rides/$id/$action", body)
            if (action == "complete") { ReviewPrompt.noteCompletedRide(); NativeSound.play("completed") }
            if (action == "accept" || action == "decline") {
                stopRing?.invoke(); stopRing = null; lastOfferWasMine = true
                NativeSound.play(if (action == "accept") "offer-accepted" else "offer-dismissed")
            }
            offer = null
            refreshRide()
            true
        } catch (e: Exception) {
            error = e.userMessage()
            AppLog.log("action $action refusée : ${e.userMessage()}", "error")
            false
        } finally { busy = false }
    }
}

// MARK: Racine chauffeur

@Composable
fun DriverRootView(model: DriverModel) {
    val tab = remember { mutableIntStateOf(0) }
    WebTabHost(
        tabs = listOf(
            WebTab("Accueil", Icons.Outlined.Speed), WebTab("Réserv", Icons.Outlined.CalendarMonth),
            WebTab("Clients", Icons.Outlined.QrCode2), WebTab("Trafic", Icons.Outlined.Route),
            WebTab("Revenus", Icons.Outlined.AccountBalanceWallet), WebTab("Inbox", Icons.AutoMirrored.Outlined.Chat),
            WebTab("Menu", Icons.Filled.Menu),
        ),
        pages = listOf(
            { val n = remember { NavStack() }; NavHost(n) { DriverHomeView(model) } },
            { val n = remember { NavStack() }; NavHost(n) { ReservationsView() } },
            { val n = remember { NavStack() }; NavHost(n) { PrivateClientsView() } },
            { val n = remember { NavStack() }; NavHost(n) { DiscoverView() } },
            { val n = remember { NavStack() }; NavHost(n) { EarningsView() } },
            { val n = remember { NavStack() }; NavHost(n) { InboxView() } },
            { val n = remember { NavStack() }; NavHost(n) { DriverMenuView() } },
        ),
        selectedState = tab,
    )
}

// MARK: Accueil chauffeur

@Composable
fun DriverHomeView(model: DriverModel) {
    val ride = model.ride
    val offer = model.offer
    val reservation = model.reservation
    Box(Modifier.fillMaxSize().background(Theme.bg)) {
        when {
            ride != null -> DriverRideView(model, ride)
            offer != null -> OfferView(model, offer)
            reservation != null -> androidx.compose.runtime.key(reservation.s("id")) { ReservationOfferView(model, reservation) }
            else -> DriverIdleView(model)
        }
    }
}

@Composable
fun SOSView(onClose: () -> Unit) {
    val items = listOf(
        Triple("SAMU", "Urgence médicale", "15"), Triple("Police / Gendarmerie", "Danger, agression, accident", "17"),
        Triple("Sapeurs-pompiers", "Incendie, accident, secours", "18"), Triple("Urgences européennes", "Tous types d’urgence", "112"),
        Triple("Urgence par SMS", "Personnes sourdes, malentendantes ou ne pouvant pas parler", "114"),
        Triple("Enfance en danger", "Enfant en danger ou en risque de l’être", "119"), Triple("Prévention du suicide", "Détresse psychologique", "3114"),
    )
    Column(
        Modifier.fillMaxSize().background(Theme.bg).blockTouches().windowInsetsPadding(WindowInsets.statusBars)
            .verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("SOS — Urgences en France", style = txt(18f, FontWeight.Bold), modifier = Modifier.weight(1f))
            CloseCircle(onClose, 34.dp)
        }
        Text(
            "Mode discret. StrasDrive n’avertit pas le passager lorsque vous utilisez ces raccourcis d’urgence. StrasDrive ne contacte pas les secours à votre place. Pour votre sécurité, arrêtez-vous dès que possible dans un endroit sûr.",
            style = txt(13.5f, color = Theme.muted),
        )
        for ((title, detail, number) in items) {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.card).border(1.dp, Theme.line, RoundedCornerShape(12.dp))
                    .clickable { Browser.dial(number) }.padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(title, style = txt(15f, FontWeight.Bold))
                    Text(detail, style = txt(12f, color = Theme.muted))
                }
                Text(number, style = txt(24f, FontWeight.Bold, Theme.gold))
            }
        }
    }
}

// MARK: Offre

/** Notification de course : même habillage que le site, les adresses remplacées par une carte. */
@Composable
fun OfferView(model: DriverModel, offer: Json) {
    val scope = rememberCoroutineScope()
    val left = maxOf(0, offer.i("expiresInSeconds"))
    var remaining by remember(offer.s("rideId")) { mutableIntStateOf(left) }
    val duration = remember(offer.s("rideId")) { maxOf(1, if (left > 0) left else 45) }
    LaunchedEffect(offer.s("rideId")) { while (remaining > 0) { delay(1000); remaining-- } }

    val goldTitle = rgb(0xF5C518); val goldBorder = rgb(0x3A3020)
    val green = rgb(0x2EE07B); val greenDark = rgb(0x16A34A)
    val red = rgb(0xFF3B5C); val redBorder = rgb(0xE11D48); val soft = rgb(0xA9ADB8)
    val title = when {
        offer.b("isChained") -> "Prochaine course"
        offer.present("airportReturn") -> "Course Gold"
        else -> when (offer.s("rideClass")) {
            "economy" -> "StrasDrive Go"; "comfort" -> "StrasDrive Comfort"; "pet" -> "StrasDrive Pet"; "xl" -> "StrasDrive XL"
            else -> "Nouvelle course"
        }
    }
    val payment = offer.s("paymentMethod", "wallet")
    val payIcon = when (payment) { "cash" -> Icons.Filled.Payments; "card" -> Icons.Filled.CreditCard; else -> Icons.Filled.AccountBalanceWallet }
    fun decline() { scope.launch { model.rideAction(offer.s("rideId"), "decline") } }
    val progress by animateFloatAsState(minOf(1f, remaining.toFloat() / duration), tween(1000, easing = LinearEasing), label = "offer")

    Column(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).padding(horizontal = 16.dp, vertical = 10.dp)
            .clip(RoundedCornerShape(30.dp)).background(Brush.verticalGradient(listOf(rgb(0x11141D), rgb(0x0B0D13))))
            .border(1.dp, goldBorder, RoundedCornerShape(30.dp)).padding(horizontal = 20.dp, vertical = 20.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Filled.EventAvailable, null, tint = goldTitle, modifier = Modifier.size(22.dp))
            Text(title, style = txt(20f, FontWeight.Bold, goldTitle), maxLines = 1, modifier = Modifier.weight(1f))
            Icon(payIcon, if (payment == "cash") "Paiement en espèces" else if (payment == "card") "Paiement par carte" else "Paiement portefeuille",
                tint = if (payment == "cash") green else Theme.text, modifier = Modifier.size(24.dp))
            CountdownRing(remaining, duration)
            Box(Modifier.size(44.dp).clip(CircleShape).border(1.5.dp, goldBorder, CircleShape).clickable(enabled = !model.busy) { decline() }, contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Close, "Refuser", tint = Theme.text)
            }
        }
        // Même montant que le site : gain attendu (calcul de rentabilité) sinon gain net de l'offre.
        val profit = offer.o("profitability")
        val price = if (profit.present("expectedEarnings")) profit.d("expectedEarnings") else offer.d("earnings")
        Row(
            Modifier.padding(top = 22.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(rgb(0x1D1B19))
                .border(1.dp, rgb(0x4A3D1C), RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Net chauffeur", style = txt(15f, color = Theme.text.copy(alpha = 0.9f)))
                if (profit.present("perHour")) ProfitBadge(profit.d("perHour"))
            }
            Spacer(Modifier.weight(1f))
            PriceText(price)
        }
        Text("Prise en charge à ${maxOf(1, offer.i("etaMinutes"))} min · ${kmLabel(offer.d("distanceToPickupMeters"))}",
            style = txt(14f, color = soft), modifier = Modifier.padding(top = 16.dp, bottom = 12.dp))
        OfferMiniMap(offer, Modifier.weight(1f).heightIn(min = 150.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(20.dp)))
        Text("${kmLabel(offer.d("distanceMeters"))} · ${minutesLabel(offer.d("durationSeconds"))}", style = txt(14f, color = soft), modifier = Modifier.padding(top = 12.dp, bottom = 16.dp))
        ErrorText(model.error)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(rgb(0x1C0D14)).border(2.dp, redBorder, RoundedCornerShape(18.dp))
                    .clickable(enabled = !model.busy) { decline() },
                contentAlignment = Alignment.Center,
            ) { Text("Refuser", style = txt(19f, FontWeight.Black, red)) }
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(rgb(0x12301F)).border(2.dp, green, RoundedCornerShape(18.dp))
                    .clickable(enabled = !model.busy && remaining > 0) { scope.launch { model.rideAction(offer.s("rideId"), "accept") } },
            ) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Brush.horizontalGradient(listOf(greenDark, green))))
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    if (model.busy) Spinner(Color.White, 22.dp) else Text("Accepter · $remaining s", style = txt(19f, FontWeight.Black, Color.White), maxLines = 1)
                }
            }
        }
    }
}

/** Réservation à l'avance : même fenêtre bleue que sur le site (« COURSE PLANIFIÉE »). */
@Composable
fun ReservationOfferView(model: DriverModel, reservation: Json) {
    val scope = rememberCoroutineScope()
    val blue = rgb(0x60A5FA); val blueSoft = rgb(0x93C5FD); val blueBorder = rgb(0x4388E8); val blueBox = rgb(0x14243D)
    val red = rgb(0xFF3B5C); val redBorder = rgb(0xE11D48); val soft = rgb(0xA9ADB8)
    val deadline = reservation.d("deadline")
    fun left() = if (deadline > 0) ceil(deadline - System.currentTimeMillis() / 1000.0).toInt().coerceIn(0, 45) else 45
    var remaining by remember { mutableIntStateOf(left()) }
    var mapData by remember { mutableStateOf<Json?>(null) }
    var mapFailed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        while (true) {
            remaining = left()
            if (remaining == 0 && !model.busy) { model.dismissReservation(expired = true); break }
            delay(1000)
        }
    }
    LaunchedEffect(reservation.s("id")) {
        val data = ReservationRoute.load(reservation.s("id"), reservation.s("pickup_address"), reservation.s("dropoff_address"))
        if (data != null) mapData = data else mapFailed = true
    }
    val date = parseIso(reservation.s("scheduled_at"))
    val payment = reservation.s("payment_method", "wallet")
    val transport = reservation.s("transport_type")
    val transportLabel = when (transport) { "flight", "plane", "avion" -> "Vol"; "train" -> "Train"; else -> transport.replaceFirstChar { it.uppercase() } }
    val progress by animateFloatAsState(minOf(1f, remaining / 45f), tween(1000, easing = LinearEasing), label = "resa")

    Column(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).padding(horizontal = 16.dp, vertical = 10.dp)
            .clip(RoundedCornerShape(30.dp)).background(Brush.verticalGradient(listOf(rgb(0x111B2B), rgb(0x0C1018))))
            .border(1.dp, blueBorder, RoundedCornerShape(30.dp)).padding(18.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Filled.EventAvailable, null, tint = blue, modifier = Modifier.size(22.dp))
            Text("COURSE PLANIFIÉE", style = txt(18f, FontWeight.Bold, blue), modifier = Modifier.weight(1f), maxLines = 1)
            Icon(if (payment == "cash") Icons.Filled.Payments else Icons.Filled.CreditCard, null, tint = if (payment == "cash") rgb(0x2EE07B) else Theme.text, modifier = Modifier.size(24.dp))
            Box(Modifier.size(44.dp).clip(CircleShape).border(1.5.dp, blueBorder.copy(alpha = 0.5f), CircleShape).clickable(enabled = !model.busy) { model.dismissReservation() }, contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Close, "Fermer la demande", tint = Theme.text)
            }
        }
        Row(
            Modifier.padding(top = 16.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(blueBox).border(1.dp, blue.copy(alpha = 0.25f), RoundedCornerShape(16.dp))
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("PRISE EN CHARGE PRÉVUE", style = txt(10f, FontWeight.Bold, blueSoft).copy(letterSpacing = 0.8.sp))
                Text(date?.let { formatDate(it, "EEE d MMM") } ?: "Date indisponible", style = txt(15f, FontWeight.Bold, Color.White), maxLines = 1)
                if (date != null) Text(formatDate(date, "HH:mm"), style = txt(26f, FontWeight.Black, blue))
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Tarif estimé", style = txt(12f, color = Theme.text.copy(alpha = 0.85f)))
                Text(if (reservation.present("estimated_price")) euro(reservation.d("estimated_price")) else "—", style = txt(26f, FontWeight.Black, blue), maxLines = 1)
            }
        }
        if (transport.isNotEmpty() || reservation.s("transport_number").isNotEmpty()) {
            Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(if (transport in listOf("flight", "plane", "avion")) Icons.Filled.Flight else Icons.Filled.Train, null, tint = blueSoft, modifier = Modifier.size(16.dp))
                Text("$transportLabel ${reservation.s("transport_number")}", style = txt(14f, FontWeight.SemiBold, blueSoft))
            }
        }
        val data = mapData
        when {
            data != null -> {
                OfferMiniMap(data, Modifier.padding(top = 12.dp).weight(1f).heightIn(min = 150.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(20.dp)))
                if (data.d("distanceMeters") > 0) Text("${kmLabel(data.d("distanceMeters"))} · ${minutesLabel(data.d("durationSeconds"))}", style = txt(14f, color = soft), modifier = Modifier.padding(top = 8.dp))
            }
            mapFailed -> {
                AddressLine(Icons.Outlined.LocationOn, rgb(0x2EE07B), "Départ", reservation.s("pickup_address"), Modifier.padding(top = 18.dp))
                AddressLine(Icons.Outlined.Flag, red, "Arrivée", reservation.s("dropoff_address"), Modifier.padding(top = 14.dp))
                Spacer(Modifier.weight(1f))
            }
            else -> Box(Modifier.padding(top = 12.dp).weight(1f).heightIn(min = 150.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(rgb(0x1B1C20)), contentAlignment = Alignment.Center) { Spinner(blue) }
        }
        Box(Modifier.padding(top = 8.dp)) { ErrorText(model.error) }
        Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(rgb(0x1C0D14)).border(2.dp, redBorder, RoundedCornerShape(18.dp))
                    .clickable(enabled = !model.busy) { model.dismissReservation() },
                contentAlignment = Alignment.Center,
            ) { Text("Refuser", style = txt(19f, FontWeight.Black, red)) }
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(blueBox).border(2.dp, blue, RoundedCornerShape(18.dp))
                    .clickable(enabled = !model.busy && remaining > 0) { scope.launch { model.acceptReservation() } },
            ) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Brush.horizontalGradient(listOf(rgb(0x1D4ED8), rgb(0x3B82F6)))))
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    if (model.busy) Spinner(Color.White, 22.dp) else Text("Accepter · $remaining s", style = txt(19f, FontWeight.Black, Color.White), maxLines = 1)
                }
            }
        }
    }
}

@Composable
private fun AddressLine(icon: ImageVector, tint: Color, title: String, value: String, modifier: Modifier = Modifier) {
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(icon, null, tint = tint, modifier = Modifier.size(20.dp))
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = txt(13f, color = rgb(0xA9ADB8)))
            Text(value.ifEmpty { "—" }, style = txt(16f))
        }
    }
}

/** Adresses de réservation → positions GPS (recherche d'adresse du site) + tracé routier Mapbox. */
object ReservationRoute {
    private val cache = HashMap<String, Json>()

    suspend fun load(id: String, pickup: String, dropoff: String): Json? {
        cache[id]?.let { return it }
        val a = geocode(pickup) ?: return null
        val b = geocode(dropoff) ?: return null
        val data = json(
            "rideId" to "reservation-$id",
            "pickup" to json("address" to pickup, "lat" to a.first, "lng" to a.second),
            "dropoff" to json("address" to dropoff, "lat" to b.first, "lng" to b.second),
        )
        directions(a, b)?.let { (geometry, distance, duration) ->
            data.put("routeGeometry", geometry); data.put("distanceMeters", distance); data.put("durationSeconds", duration)
        }
        cache[id] = data
        return data
    }

    private suspend fun geocode(address: String): Pair<Double, Double>? {
        val q = address.trim()
        if (q.length < 3) return null
        val first = try { NativeAPI.call("GET", "/geo/search?q=${enc(q)}").a("results").firstOrNull() } catch (_: Exception) { null } ?: return null
        val lat = first.d("lat"); val lng = first.d("lng")
        return if (lat == 0.0 && lng == 0.0) null else lat to lng
    }

    private suspend fun directions(a: Pair<Double, Double>, b: Pair<Double, Double>): Triple<JSONArray, Double, Double>? =
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            val token = Host.app.getString(fr.strasdrive.app.R.string.mapbox_access_token)
            if (token.isEmpty()) return@withContext null
            val url = "https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${a.second},${a.first};${b.second},${b.first}".toHttpUrl().newBuilder()
                .addQueryParameter("geometries", "geojson").addQueryParameter("overview", "full").addQueryParameter("access_token", token).build()
            try {
                Http.client.newCall(Request.Builder().url(url).build()).execute().use { r ->
                    if (!r.isSuccessful) return@use null
                    val route = Json(r.body?.string() ?: "").a("routes").firstOrNull() ?: return@use null
                    val coords = route.o("geometry").optJSONArray("coordinates") ?: return@use null
                    if (coords.length() < 2) null else Triple(coords, route.d("distance"), route.d("duration"))
                }
            } catch (_: Exception) { null }
        }
}

// MARK: Course en cours (chauffeur)

@Composable
fun DriverRideView(model: DriverModel, ride: Json) {
    val scope = rememberCoroutineScope()
    var pin by remember { mutableStateOf("") }
    var showChat by remember { mutableStateOf(false) }
    var confirmCancel by remember { mutableStateOf(false) }
    var guideError by remember { mutableStateOf("") }
    val status = ride.s("status")
    val id = ride.s("id")
    // Course acceptée : le guidage Mapbox intégré (carte + volet comme sur le site) s'ouvre tout seul.
    LaunchedEffect(id) { NativeGuidance.autoBegin(ride) { guideError = it } }
    val target = if (status == "in_progress") ride.o("dropoff") else ride.o("pickup")
    val pins = if (target.present("lat")) listOf(MapPin(if (status == "in_progress") "Arrivée" else "Passager", target.d("lat"), target.d("lng"), PIN_YELLOW)) else emptyList()
    val title = when (status) { "accepted" -> "En route vers le passager"; "arrived" -> "Arrivé chez le passager"; "in_progress" -> "Course en cours"; else -> "Course" }

    Column(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState()).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        MapPane(pins, Modifier.fillMaxWidth().height(220.dp).clip(RoundedCornerShape(18.dp)))
        SdCard {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(title, style = txt(22f, FontWeight.Bold))
                InfoRow("Passager", ride.o("rider").s("name", "Passager"))
                InfoRow(if (status == "in_progress") "Destination" else "Prise en charge", target.s("address"))
                InfoRow("Gains estimés", euro(ride.o("fare").d("driverEarnings")))
            }
        }
        GoldButton("Ouvrir le guidage GPS", icon = Icons.Filled.Navigation) {
            guideError = ""
            NativeGuidance.begin(ride) { guideError = it ?: "" }
        }
        ErrorText(guideError)
        val phone = ride.o("rider").s("phone")
        if (phone.isNotEmpty()) GoldButton("Appeler le passager", filled = false, icon = Icons.Filled.Phone) { Browser.dial(phone) }
        GoldButton("Messages", filled = false, icon = Icons.AutoMirrored.Filled.Message) { showChat = true }
        ErrorText(model.error)
        when (status) {
            "accepted" -> GoldButton("Je suis arrivé", enabled = !model.busy) { scope.launch { model.rideAction(id, "arrive") } }
            "arrived" -> {
                Field("Code PIN du passager", pin, { pin = it.filter { c -> c.isDigit() }.take(4) }, keyboard = KeyboardType.NumberPassword)
                GoldButton("Démarrer la course", enabled = !model.busy && pin.length >= 4) {
                    scope.launch { if (model.rideAction(id, "start", json("pin" to pin))) pin = "" }
                }
            }
            "in_progress" -> GoldButton("Terminer la course", enabled = !model.busy) { scope.launch { model.rideAction(id, "complete") } }
        }
        if (status != "in_progress") GoldButton("Annuler la course", filled = false, danger = true) { confirmCancel = true }
    }
    if (showChat) ChatSheet(id, "driver") { showChat = false }
    if (confirmCancel) ConfirmDialog(
        "Annuler la course ?", "Le passager sera prévenu et la course relancée.", "Annuler la course", cancel = "Retour",
        onConfirm = { scope.launch { model.rideAction(id, "cancel", json("reason" to "Annulation par le chauffeur")) } },
        onDismiss = { confirmCancel = false },
    )
}

// MARK: Réservations

@Composable
fun ReservationsView() {
    val scope = rememberCoroutineScope()
    var pending by remember { mutableStateOf(listOf<Json>()) }
    var accepted by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    suspend fun load() {
        try {
            accepted = NativeAPI.call("GET", "/drivers/me/accepted-reservations").a("reservations")
            NativePush.scheduleReminders(accepted)
            val p = NativeAPI.call("GET", "/drivers/me/advance-reservations")
            pending = p.a("reservations").ifEmpty { p.a("requests") }
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { load() }
    fun act(path: String, id: String) {
        scope.launch { try { NativeAPI.call("POST", path, json("id" to id)); load() } catch (e: Exception) { error = e.userMessage() } }
    }
    @Composable
    fun card(r: Json, actions: @Composable ColumnScope.() -> Unit) {
        SdCard {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(shortDate(r.s("scheduled_at")), style = txt(16f, FontWeight.Bold, Theme.gold))
                Text(r.s("pickup_address"), style = txt(15f))
                Text("→ ${r.s("dropoff_address")}", style = txt(15f))
                if (r.present("estimated_price")) Text(euro(r.d("estimated_price")), style = txt(15f, color = Theme.muted))
                actions()
            }
        }
    }
    Screen("Réservations", showBack = false) {
        ErrorText(error)
        if (loading) LoadingBox()
        Text("Acceptées", style = txt(18f, FontWeight.Bold))
        if (accepted.isEmpty() && !loading) Text("Aucune réservation acceptée.", style = txt(15f, color = Theme.muted))
        for (r in accepted) card(r) { GoldButton("Me retirer", filled = false, danger = true) { act("/drivers/me/accepted-reservations/cancel", r.s("id")) } }
        Text("Disponibles", style = txt(18f, FontWeight.Bold), modifier = Modifier.padding(top = 8.dp))
        if (pending.isEmpty() && !loading) Text("Aucune réservation disponible.", style = txt(15f, color = Theme.muted))
        for (r in pending) card(r) { GoldButton("Accepter") { act("/drivers/me/advance-reservations/accept", r.s("id")) } }
    }
}

// MARK: Revenus

@Composable
fun EarningsView() {
    val nav = LocalNav.current
    var data by remember { mutableStateOf(Json()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { data = NativeAPI.call("GET", "/drivers/me/earnings") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    @Composable
    fun tile(value: String, label: String, modifier: Modifier) {
        Column(
            modifier.clip(RoundedCornerShape(16.dp)).background(Theme.card).border(1.dp, Theme.line, RoundedCornerShape(16.dp)).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(value, style = txt(24f, FontWeight.Bold))
            Text(label, style = txt(12.5f, color = Theme.muted))
        }
    }
    Screen("Revenus", showBack = false) {
        ErrorText(error)
        if (loading) LoadingBox()
        val week = data.o("week")
        SdCard {
            SectionTitle("Aujourd’hui", 12f)
            Text(euro(data.o("today").d("earnings")), style = txt(40f, FontWeight.Bold))
            Row {
                Text("Cette semaine", style = txt(14f, color = Theme.muted))
                Spacer(Modifier.weight(1f))
                Text(euro(week.d("earnings", week.d("total"))), style = txt(15f, FontWeight.Bold, Theme.gold))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            tile("${data.o("stats").i("totalTrips")}", "Courses", Modifier.weight(1f))
            tile(String.format(Locale.FRANCE, "%.2f", data.o("stats").d("rating", 5.0)), "Note chauffeur", Modifier.weight(1f))
        }
        for (day in week.a("byDay")) {
            Row(Modifier.padding(horizontal = 6.dp)) {
                Text(day.s("_id"), style = txt(14f, color = Theme.muted))
                Spacer(Modifier.weight(1f))
                Text(euro(day.d("earnings")), style = txt(15f, FontWeight.SemiBold))
            }
        }
        SectionTitle("Courses du jour")
        for (r in data.a("recentRides")) {
            SdCard {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Pill("Terminée", Theme.ok)
                    Text(r.o("pickup").s("address"), style = txt(14.5f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(r.o("dropoff").s("address"), style = txt(14.5f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Row {
                        Text("Vous avez gagné", style = txt(13f, color = Theme.muted))
                        Spacer(Modifier.weight(1f))
                        Text("+" + euro(r.o("fare").d("driverEarnings")), style = txt(15f, FontWeight.Bold, Theme.gold))
                    }
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Theme.card).border(1.dp, Theme.line, RoundedCornerShape(16.dp)).padding(16.dp),
        ) {
            Text("Solde", style = txt(16f, FontWeight.SemiBold))
            Spacer(Modifier.weight(1f))
            Text(euro(data.o("wallet").d("balance")), style = txt(17f, FontWeight.Bold, Theme.gold))
        }
        GoldButton("Historique complet", filled = false) { nav.push { RidesListView("driver") } }
    }
}

// MARK: Menu chauffeur

@Composable
fun DriverMenuView() {
    val nav = LocalNav.current
    var confirmSignOut by remember { mutableStateOf(false) }
    var titleTaps by remember { mutableIntStateOf(0) }
    var lastTitleTap by remember { mutableLongStateOf(0L) }
    var logsOpen by remember { mutableStateOf(false) }

    @Composable
    fun tile(icon: ImageVector, title: String, subtitle: String, modifier: Modifier, open: () -> Unit) {
        Column(
            modifier.heightIn(min = 150.dp).clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, Theme.line, RoundedCornerShape(18.dp))
                .clickable(onClick = open).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row {
                Box(Modifier.size(46.dp).clip(RoundedCornerShape(12.dp)).background(Theme.gold.copy(alpha = 0.10f)), contentAlignment = Alignment.Center) {
                    Icon(icon, null, tint = Theme.gold, modifier = Modifier.size(22.dp))
                }
                Spacer(Modifier.weight(1f))
                Text("›", style = txt(16f, color = Theme.muted))
            }
            Text(title, style = txt(15.5f, FontWeight.SemiBold))
            Text(subtitle, style = txt(12.5f, color = Theme.muted))
        }
    }
    val tiles: List<Triple<ImageVector, Pair<String, String>, @Composable () -> Unit>> = listOf(
        Triple(Icons.Outlined.AccountBalanceWallet, "Portefeuille & Virements" to "Solde et retraits automatiques") { WalletView() },
        Triple(Icons.Outlined.Tune, "Préférences de course" to "Espèces, note min, GPS") { DriverPrefsView() },
        Triple(Icons.Outlined.TaskAlt, "Feuille de route VTC" to "Registre officiel de la journée") { WaybillView() },
        Triple(Icons.Outlined.WorkspacePremium, "StrasDrive Gold" to "Gérer mon abonnement") { GoldView() },
        Triple(Icons.Outlined.Description, "Véhicule & Documents" to "Gérer l’agrément et l’assurance") { DocumentsView() },
        Triple(Icons.Outlined.Person, "Mon profil" to "Informations du compte") { ProfileView() },
        Triple(Icons.Outlined.StarOutline, "Mes notes" to "Avis des passagers") { RatingsView() },
        Triple(Icons.Outlined.ReportProblem, "Alertes routières" to "Police et radars") { RoadAlertsView() },
        Triple(Icons.Outlined.LocationOn, "Mode destination" to "Courses vers ma direction") { DestinationModeView() },
        Triple(Icons.Outlined.DirectionsCar, "Mon véhicule" to "Modèle, plaque, couleur") { VehicleView() },
    )

    Column(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // 5 appuis rapides sur « Menu » : journal de l'app (diagnostic).
        Text("Menu", style = txt(30f, FontWeight.Bold), modifier = Modifier.padding(top = 6.dp).tap {
            val now = System.currentTimeMillis()
            titleTaps = if (now - lastTitleTap < 1200) titleTaps + 1 else 1
            lastTitleTap = now
            if (titleTaps >= 5) { titleTaps = 0; logsOpen = true }
        })
        SdCard {
            Text(Session.name.ifEmpty { "Chauffeur" }, style = txt(22f, FontWeight.Bold))
            Text(Session.user.s("email"), style = txt(15f, color = Theme.muted))
            Text("★ ${String.format(Locale.FRANCE, "%.1f", Session.user.o("rating").d("average", 5.0))}", style = txt(15f, color = Theme.gold))
        }
        for (pair in tiles.chunked(2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                for ((icon, labels, screen) in pair) tile(icon, labels.first, labels.second, Modifier.weight(1f)) { nav.push(content = screen) }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
        Text("ASSISTANCE & LÉGAL", style = txt(13f, FontWeight.Bold).copy(letterSpacing = 1.sp), modifier = Modifier.padding(top = 14.dp))
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, Theme.line, RoundedCornerShape(18.dp))) {
            ListRow(Icons.Outlined.HelpOutline, "Assistance StrasDrive", "Discuter avec l’équipe de régulation") { nav.push { SupportView() } }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.line))
            ListRow(Icons.Outlined.VerifiedUser, "Sécurité & Charte", "Conseils et respect de la législation") { Browser.open("https://strasdrive.fr/terms") }
        }
        if (Session.isAdmin) GoldButton("Administration", filled = false) { WebFallback.open("/admin") }
        GoldButton("Passer en mode passager", filled = false) { Session.switchDriverMode(false) }
        GoldButton("Se déconnecter", filled = false, danger = true, icon = Icons.AutoMirrored.Filled.Logout) { confirmSignOut = true }
        Gap(24)
    }
    if (logsOpen) AppLogSheet { logsOpen = false }
    if (confirmSignOut) ConfirmDialog("Se déconnecter ?", null, "Se déconnecter", onConfirm = { Session.signOut() }, onDismiss = { confirmSignOut = false })
}

@Composable
private fun ListRow(icon: ImageVector, title: String, subtitle: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(icon, null, tint = Theme.gold, modifier = Modifier.width(28.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = txt(15.5f, FontWeight.SemiBold))
            Text(subtitle, style = txt(12.5f, color = Theme.muted))
        }
        Text("›", style = txt(16f, color = Theme.muted))
    }
}

@Composable
fun InboxView() {
    var items by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try {
            val res = NativeAPI.call("GET", "/drivers/me/inbox")
            items = res.a("messages").ifEmpty { res.a("items") }
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Assistance", showBack = false) {
        ErrorText(error)
        if (loading) LoadingBox()
        if (!loading && items.isEmpty()) Text("Aucun message.", style = txt(15f, color = Theme.muted))
        for (m in items) {
            SdCard {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(m.s("subject", m.s("title", "Message")), style = txt(16f, FontWeight.Bold))
                    Text(m.s("message", m.s("body", m.s("text"))), style = txt(14f, color = Theme.muted))
                    if (m.present("created_at")) Text(shortDate(m.s("created_at")), style = txt(12f, color = Theme.muted))
                }
            }
        }
    }
}


/** Tarif de l'offre : 32 sp gras blanc, centimes surélevés (comme sur le site). */
@Composable
fun PriceText(value: Double) {
    val cents = Math.round(value * 100)
    val euros = cents / 100
    val rest = String.format(Locale.FRANCE, "%02d", kotlin.math.abs(cents % 100))
    Text(
        androidx.compose.ui.text.buildAnnotatedString {
            append(String.format(Locale.FRANCE, "%,d", euros).replace('\u202F', ' ').replace('\u00A0', ' '))
            pushStyle(androidx.compose.ui.text.SpanStyle(fontSize = 18.sp, baselineShift = androidx.compose.ui.text.style.BaselineShift(0.55f)))
            append(",$rest")
            pop()
            append(" €")
        },
        style = txt(32f, FontWeight.Bold, Color.White), maxLines = 1,
    )
}

/** Badge de rentabilité (net €/h) : fond émeraude 15 %, texte #10B981, rayon 8 dp. */
@Composable
fun ProfitBadge(perHour: Double) {
    Text(
        "${euro(perHour)}/h net",
        style = txt(12f, FontWeight.SemiBold, rgb(0x10B981)),
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(rgb(0x059669, 0.15f)).padding(horizontal = 4.dp, vertical = 2.dp),
    )
}

/** Compte à rebours de l'offre : anneau doré (trait 4 dp) de 44 dp, secondes au centre. */
@Composable
fun CountdownRing(remaining: Int, total: Int) {
    val fraction by animateFloatAsState(minOf(1f, remaining.toFloat() / maxOf(1, total)), tween(1000, easing = LinearEasing), label = "ring")
    Box(Modifier.size(44.dp), contentAlignment = Alignment.Center) {
        androidx.compose.foundation.Canvas(Modifier.size(44.dp)) {
            val stroke = 4.dp.toPx()
            val inset = stroke / 2
            val arcSize = androidx.compose.ui.geometry.Size(size.width - stroke, size.height - stroke)
            val topLeft = androidx.compose.ui.geometry.Offset(inset, inset)
            drawArc(Color.White.copy(alpha = 0.1f), 0f, 360f, false, topLeft, arcSize, style = androidx.compose.ui.graphics.drawscope.Stroke(stroke))
            drawArc(Theme.gold, -90f, 360f * fraction, false, topLeft, arcSize,
                style = androidx.compose.ui.graphics.drawscope.Stroke(stroke, cap = androidx.compose.ui.graphics.StrokeCap.Round))
        }
        Text("$remaining", style = txt(14f, FontWeight.Bold, Color.White))
    }
}
