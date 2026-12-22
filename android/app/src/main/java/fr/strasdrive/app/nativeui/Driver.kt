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
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.foundation.layout.widthIn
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
    /** Passage en ligne refusé : l'appli peut être coupée en arrière-plan (économie de batterie). */
    var needsBackground by mutableStateOf(false)
    var error by mutableStateOf("")
    var loaded by mutableStateOf(false)
    var todayEarnings by mutableStateOf(0.0)
    var lastRideEarnings by mutableStateOf(0.0)
    /** Solde du portefeuille chauffeur (négatif = somme due à StrasDrive). null tant qu'il n'est pas connu. */
    var walletBalance by mutableStateOf<Double?>(null)
    var toggling by mutableStateOf<String?>(null)

    private var loop: Job? = null
    private var lastSent = 0L
    private var lastPoint: Location? = null
    private var lastOfferId = ""
    private var expiredOffer = ""
    /** Une même course peut revenir plus tard (nouveau tour) : chaque tour a sa propre clé. */
    private fun turnKey(o: Json) = o.s("rideId") + "|" + o.s("phase") + "|" + o.s("offerIssuedAt")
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
        NativeLive.start()
        loop = AppScope.launch {
            var tick = 0
            var profileAt = 0L
            while (isActive) {
                refreshRide()
                // Course en cours : le chargement reste affiché jusqu'à la carte du guidage, sans passer par l'accueil.
                if (tick == 0) { if (ride?.s("status") in listOf("accepted", "arrived", "in_progress")) StartupCover.advance(0.7f) else StartupCover.finish() }
                // Profil, solde et gains : toutes les 5 s sans canal temps réel, toutes les 2 min avec.
                val now = System.currentTimeMillis()
                if (now - profileAt >= (if (NativeLive.ready) 120_000L else 5_000L)) { profileAt = now; refreshProfile() }
                if (tick % 4 == 0) {
                    AppLog.log("chauffeur en ligne=$online course=${ride?.s("id") ?: "aucune"} statut=${ride?.s("status") ?: "-"} offre=${offer?.s("rideId") ?: "aucune"}")
                }
                if (online || ride != null) refreshOffer()
                if (online && ride == null && offer == null) refreshReservation() else if (reservation != null) clearReservation()
                tick++
                // Le serveur réveille l'appli dès qu'une offre ou la course change ; sinon vérification
                // à l'échéance de l'offre affichée, ou de secours (voir NativeLive.nextDelay).
                NativeLive.waitFor(NativeLive.nextDelay("driver", ride?.s("status"), offer?.let { isoMillis(it.s("expiresAt")) }))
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
            ride?.let { CallCenter.inspect(it, "driver") }
            updateTracking()
        } catch (_: Exception) { }
    }

    private suspend fun refreshOffer() {
        val asked = System.currentTimeMillis()
        val res = try { NativeAPI.call("GET", "/drivers/offers") } catch (e: Exception) {
            AppLog.log("ERREUR lecture des offres : ${e.userMessage()}", "error"); return
        }
        // Une réponse (accepter, refuser) est en route : la fenêtre ne bouge pas avant le résultat.
        if (busy) return
        // Fin calculée depuis l'envoi de la demande : le compte à rebours n'a jamais de retard sur le serveur.
        val next = (if (res.present("offer")) res.o("offer") else null)?.takeIf { turnKey(it) != expiredOffer }
            ?.let { it.copy().put("deadline", asked / 1000.0 + it.i("expiresInSeconds")) }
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

    /** Compte à rebours terminé sans réponse : la fenêtre se ferme tout de suite, sans message. */
    fun offerExpired(id: String) {
        val current = offer
        if (busy || current == null || current.s("rideId") != id) return
        expiredOffer = turnKey(current)
        stopRing?.invoke(); stopRing = null
        lastOfferWasMine = true
        offer = null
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
        // Toutes les 5 s en course ; sinon toutes les 30 s ou après 300 m (comme Uber, voir src/lib/live-poll.js).
        val last = lastPoint
        val moved = if (last == null) Float.MAX_VALUE else last.distanceTo(loc)
        val due = if (ride != null) now - lastSent >= 5_000 else now - lastSent >= 30_000 || moved >= 300f
        if (!due) return
        lastSent = now
        lastPoint = Location(loc)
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
                    // Égalité entre chauffeurs : en ligne seulement si la position part aussi appli en arrière-plan.
                    val pm = Host.app.getSystemService(android.os.PowerManager::class.java)
                    if (pm != null && !pm.isIgnoringBatteryOptimizations(Host.app.packageName)) {
                        needsBackground = true
                        throw NativeError("Désactivez l’économie de batterie pour StrasDrive pour passer en ligne.")
                    }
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
            if (action == "accept") {
                // Course prise ou terminée : on ferme la fenêtre ; si elle est encore valable (réseau), elle revient.
                stopRing?.invoke(); stopRing = null; lastOfferWasMine = true
                busy = false
                refreshOffer()
            }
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
            WebTab("Accueil", Lucide.Gauge), WebTab("Réserv", Lucide.CalendarDays),
            WebTab("Clients", Lucide.QrCode), WebTab("Trafic", Lucide.Route),
            WebTab("Revenus", Lucide.Wallet), WebTab("Inbox", Lucide.MessagesSquare),
            WebTab("Menu", Lucide.Menu),
        ),
        pages = listOf(
            { val n = remember { NavStack() }; NavHost(n) { DriverHomeView(model) } },
            { val n = remember { NavStack() }; NavHost(n) { ReservationsView() } },
            { val n = remember { NavStack() }; NavHost(n) { PrivateClientsView() } },
            { val n = remember { NavStack() }; NavHost(n) { DiscoverView() } },
            { val n = remember { NavStack() }; NavHost(n) { EarningsView() } },
            { val n = remember { NavStack() }; NavHost(n) { InboxView() } },
            { val n = remember { NavStack() }; NavHost(n) { DriverMenuView(onInbox = { tab.intValue = 5 }) } },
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
                Text(number, style = txt(24f, FontWeight.Bold, Theme.accent))
            }
        }
    }
}

// MARK: Offre

/** Notification de course : même habillage que le site, les adresses remplacées par une carte. */
@Composable
fun OfferView(model: DriverModel, offer: Json) {
    val scope = rememberCoroutineScope()
    val current by rememberUpdatedState(offer)
    fun secondsLeft() = ceil(current.d("deadline") - System.currentTimeMillis() / 1000.0).toInt().coerceAtLeast(0)
    val left = remember(offer.s("rideId")) { secondsLeft() }
    var remaining by remember(offer.s("rideId")) { mutableIntStateOf(left) }
    val duration = remember(offer.s("rideId")) { maxOf(1, if (left > 0) left else 45) }
    LaunchedEffect(offer.s("rideId")) {
        while (true) {
            remaining = secondsLeft()
            if (remaining == 0) model.offerExpired(current.s("rideId"))
            delay(500)
        }
    }

    val goldTitle = rgb(0xFFFFFF); val goldBorder = rgb(0x2F2F33)
    val green = rgb(0x3FBF87)
    val red = rgb(0xFF5C5C); val soft = rgb(0xA4A9B4)
    val title = when {
        offer.b("isChained") -> "Prochaine course"
        offer.present("airportReturn") -> "Retour aéroport possible"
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
            .clip(RoundedCornerShape(30.dp)).background(Brush.verticalGradient(listOf(rgb(0x141416), rgb(0x141416))))
            .border(1.dp, goldBorder, RoundedCornerShape(30.dp)).padding(horizontal = 20.dp, vertical = 20.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Filled.EventAvailable, null, tint = goldTitle, modifier = Modifier.size(22.dp))
            Text(title, style = txt(20f, FontWeight.Bold, goldTitle), maxLines = 1, modifier = Modifier.weight(1f))
            Icon(payIcon, if (payment == "cash") "Paiement en espèces" else if (payment == "card") "Paiement par carte" else "Paiement portefeuille",
                tint = if (payment == "cash") green else if (payment == "card") Theme.cardBlue else Theme.text, modifier = Modifier.size(24.dp))
            CountdownRing(remaining, duration)
            Box(Modifier.size(44.dp).clip(CircleShape).border(1.5.dp, goldBorder, CircleShape).clickable(enabled = !model.busy) { decline() }, contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Close, "Refuser", tint = Theme.text)
            }
        }
        // Même montant que le site : gain attendu (calcul de rentabilité) sinon gain net de l'offre.
        val profit = offer.o("profitability")
        val price = if (profit.present("expectedEarnings")) profit.d("expectedEarnings") else offer.d("earnings")
        // Course très rentable (prioritaires) : carte verte, comme la notification.
        val best = profit.s("level") == "very_profitable"
        if (best) Text("★ Course très rentable", style = txt(14f, FontWeight.Bold, rgb(0x3FBF87)), modifier = Modifier.padding(top = 18.dp))
        Row(
            Modifier.padding(top = if (best) 8.dp else 22.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(rgb(if (best) 0x15251D else 0x1A1A1D))
                .border(if (best) 2.dp else 1.dp, rgb(if (best) 0x3FBF87 else 0x2F2F33), RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 18.dp),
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
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.raised).border(1.dp, Theme.line, RoundedCornerShape(18.dp))
                    .clickable(enabled = !model.busy) { decline() },
                contentAlignment = Alignment.Center,
            ) { Text("Refuser", style = txt(19f, FontWeight.Black, red)) }
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.muted)
                    .clickable(enabled = !model.busy && remaining > 0) { scope.launch { model.rideAction(offer.s("rideId"), "accept") } },
            ) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Color.White))
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    if (model.busy) Spinner(Color.Black, 22.dp) else Text("Accepter · $remaining s", style = txt(19f, FontWeight.Black, Color.Black), maxLines = 1)
                }
            }
        }
    }
}

/** Réservation à l'avance : même fenêtre que sur le site (« COURSE PLANIFIÉE »). */
@Composable
fun ReservationOfferView(model: DriverModel, reservation: Json) {
    val scope = rememberCoroutineScope()
    val blue = rgb(0xFFFFFF); val blueSoft = rgb(0xFFFFFF); val blueBox = rgb(0x242428)
    val red = rgb(0xFF5C5C); val soft = rgb(0xA4A9B4)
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
            .clip(RoundedCornerShape(30.dp)).background(Brush.verticalGradient(listOf(rgb(0x1A1A1D), rgb(0x141416))))
            .border(1.dp, Theme.line, RoundedCornerShape(30.dp)).padding(18.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Filled.EventAvailable, null, tint = blue, modifier = Modifier.size(22.dp))
            Text("COURSE PLANIFIÉE", style = txt(18f, FontWeight.Bold, blue), modifier = Modifier.weight(1f), maxLines = 1)
            Icon(if (payment == "cash") Icons.Filled.Payments else Icons.Filled.CreditCard, null, tint = Theme.payment(payment == "cash"), modifier = Modifier.size(24.dp))
            Box(Modifier.size(44.dp).clip(CircleShape).border(1.5.dp, Theme.line, CircleShape).clickable(enabled = !model.busy) { model.dismissReservation() }, contentAlignment = Alignment.Center) {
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
                AddressLine(Icons.Outlined.LocationOn, rgb(0x3FBF87), "Départ", reservation.s("pickup_address"), Modifier.padding(top = 18.dp))
                AddressLine(Icons.Outlined.Flag, red, "Arrivée", reservation.s("dropoff_address"), Modifier.padding(top = 14.dp))
                Spacer(Modifier.weight(1f))
            }
            else -> Box(Modifier.padding(top = 12.dp).weight(1f).heightIn(min = 150.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(rgb(0x1A1A1D)), contentAlignment = Alignment.Center) { Spinner(blue) }
        }
        Box(Modifier.padding(top = 8.dp)) { ErrorText(model.error) }
        Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.raised).border(1.dp, Theme.line, RoundedCornerShape(18.dp))
                    .clickable(enabled = !model.busy) { model.dismissReservation() },
                contentAlignment = Alignment.Center,
            ) { Text("Refuser", style = txt(19f, FontWeight.Black, red)) }
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.muted)
                    .clickable(enabled = !model.busy && remaining > 0) { scope.launch { model.acceptReservation() } },
            ) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Color.White))
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    if (model.busy) Spinner(Color.Black, 22.dp) else Text("Accepter · $remaining s", style = txt(19f, FontWeight.Black, Color.Black), maxLines = 1)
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
            Text(title, style = txt(13f, color = rgb(0xA4A9B4)))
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

/** Onglet Réserv du site : planning, filtres, réservations acceptées, modifications à confirmer. */
@Composable
fun ReservationsView() {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<Json>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf("all") }
    var cancelId by remember { mutableStateOf<String?>(null) }
    val blue = rgb(0xFFFFFF); val soft = rgb(0xA4A9B4)
    suspend fun load() {
        try {
            items = NativeAPI.call("GET", "/drivers/me/accepted-reservations").a("reservations")
            NativePush.scheduleReminders(items)
            error = ""
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(Unit) { while (true) { load(); delay(30_000) } }
    val sorted = items.sortedBy { parseIso(it.s("scheduled_at"))?.time ?: Long.MAX_VALUE }
    val pending = items.count { it.s("status") == "modified_pending" }
    val next = sorted.firstOrNull()
    val visible = if (filter == "changes") sorted.filter { it.s("status") == "modified_pending" } else sorted
    fun longDate(iso: String) = parseIso(iso)?.let { formatDate(it, "EEEE d MMMM 'à' HH:mm") } ?: "—"
    @Composable
    fun blueCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
        Column(modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.card).border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).padding(18.dp), content = content)
    }
    Column(
        Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState())
            .padding(start = 18.dp, end = 18.dp, top = 24.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column {
            Text("Réservations", style = txt(30f, FontWeight.Bold, Color.White).copy(letterSpacing = (-0.9).sp))
            Text("Organisez vos prochaines courses à l’avance.", style = txt(15f, color = rgb(0xA4A9B4)), modifier = Modifier.padding(top = 4.dp))
        }
        blueCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Lucide.CalendarDays, null, tint = blue, modifier = Modifier.size(20.dp))
                Text("Votre planning", style = txt(16f, FontWeight.Bold, blue))
            }
            Row(Modifier.padding(top = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for ((label, value, icon) in listOf(Triple("À venir", items.size, Lucide.CalendarDays), Triple("À confirmer", pending, Lucide.CircleAlert))) {
                    Column(
                        Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.07f), RoundedCornerShape(16.dp)).padding(14.dp),
                    ) {
                        Icon(icon, null, tint = blue, modifier = Modifier.size(17.dp))
                        Text("$value", style = txt(28f, FontWeight.Bold, Color.White), modifier = Modifier.padding(top = 8.dp))
                        Text(label, style = txt(13f, color = soft), modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }
            Box(Modifier.padding(vertical = 16.dp).fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Lucide.Clock, null, tint = blue, modifier = Modifier.size(18.dp))
                Column {
                    Text("Prochaine prise en charge", style = txt(13f, color = soft))
                    Text(next?.let { longDate(it.s("scheduled_at")) } ?: "Aucune réservation planifiée", style = txt(14f, FontWeight.Bold, Color.White), modifier = Modifier.padding(top = 2.dp))
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            for ((key, label) in listOf("all" to "Toutes", "changes" to "À confirmer")) {
                val on = filter == key
                Box(
                    Modifier.weight(1f).height(46.dp).clip(RoundedCornerShape(12.dp)).background(if (on) rgb(0x242428) else rgb(0x1A1A1D))
                        .border(1.dp, if (on) blue else Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp)).clickable { filter = key },
                    contentAlignment = Alignment.Center,
                ) { Text(label, style = txt(15f, FontWeight.SemiBold, if (on) blue else Color.White)) }
            }
        }
        Text("VOS PROCHAINES COURSES", style = txt(13f, FontWeight.SemiBold, Color.White).copy(letterSpacing = 1.3.sp), modifier = Modifier.padding(top = 6.dp))
        ErrorText(error)
        if (loading) LoadingBox()
        if (!loading && visible.isEmpty()) blueCard {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.padding(bottom = 14.dp).size(56.dp).clip(CircleShape).background(blue.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) {
                    Icon(Lucide.CalendarDays, null, tint = blue, modifier = Modifier.size(28.dp))
                }
                Text(if (filter == "changes") "Aucune modification à confirmer" else "Aucune réservation à venir", style = txt(15f, FontWeight.Bold))
                Text(
                    if (filter == "changes") "Les changements demandés par vos clients apparaîtront ici." else "Vos réservations acceptées apparaîtront ici, dans l’ordre des prises en charge.",
                    style = txt(13.5f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
        for (item in visible) blueCard {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(if (item.s("transport_type") == "flight") Lucide.Plane else Lucide.TrainFront, null, tint = blue, modifier = Modifier.size(19.dp))
                Text("Réservation", style = txt(15f, FontWeight.Bold, blue), modifier = Modifier.weight(1f))
                Text(item.s("transport_number"), style = txt(12f, color = soft))
            }
            Text(longDate(item.s("scheduled_at")), style = txt(15f, FontWeight.Bold, Color.White), modifier = Modifier.padding(vertical = 12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Lucide.MapPin, null, tint = rgb(0x3FBF87), modifier = Modifier.size(17.dp)); Text(item.s("pickup_address"), style = txt(15f))
            }
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Lucide.Flag, null, tint = rgb(0xFF5C5C), modifier = Modifier.size(17.dp)); Text(item.s("dropoff_address"), style = txt(15f))
            }
            if (item.s("status") == "modified_pending") {
                Column(
                    Modifier.padding(vertical = 12.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(blue.copy(alpha = 0.12f)).border(1.dp, blue, RoundedCornerShape(12.dp)).padding(12.dp),
                ) {
                    Text("⚠️ Le client a modifié les horaires ou adresses", style = txt(13f, FontWeight.Bold, blue))
                    Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        GoldButton("Confirmer", Modifier.weight(1f)) {
                            scope.launch {
                                try {
                                    NativeAPI.call("POST", "/drivers/me/accepted-reservations/confirm-change", json("id" to item.s("id")))
                                    items = items.map { if (it.s("id") == item.s("id")) Json(it.toString()).apply { put("status", "confirmed") } else it }
                                    error = ""
                                } catch (e: Exception) { error = e.userMessage() }
                            }
                        }
                        GoldButton("Refuser", Modifier.weight(1f), filled = false) { cancelId = item.s("id") }
                    }
                }
            } else {
                Text("Acceptée" + (if (item.present("estimated_price")) " · ${euro(item.d("estimated_price"))}" else ""), style = txt(12f, color = rgb(0x3FBF87)), modifier = Modifier.padding(vertical = 12.dp))
                GoldButton("Annuler la réservation", filled = false, fill = false) { cancelId = item.s("id") }
            }
        }
        blueCard(Modifier.padding(top = 2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Icon(Lucide.Info, null, tint = blue, modifier = Modifier.size(19.dp))
                Text("Bien préparer vos réservations", style = txt(15f, FontWeight.Bold))
            }
            for ((icon, title, body) in listOf(
                Triple(Lucide.Clock, "Anticipez votre départ", "Prévoyez suffisamment de temps pour rejoindre le lieu de prise en charge."),
                Triple(Lucide.MapPin, "Vérifiez votre trajet", "Consultez les adresses et les références de train ou de vol disponibles."),
                Triple(Lucide.CircleCheckBig, "Restez attentif aux changements", "Confirmez les modifications du client depuis cette page."),
            )) {
                Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Icon(icon, null, tint = blue, modifier = Modifier.padding(top = 2.dp).size(18.dp))
                    Column {
                        Text(title, style = txt(13f, FontWeight.Bold))
                        Text(body, style = txt(13.5f, color = Theme.muted), modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }
        }
    }
    cancelId?.let { id ->
        ConfirmDialog("Annuler cette réservation ?", "Elle sera proposée à un autre chauffeur.", "Annuler la réservation", onConfirm = {
            cancelId = null
            scope.launch {
                try { NativeAPI.call("POST", "/drivers/me/accepted-reservations/cancel", json("id" to id)); items = items.filter { it.s("id") != id } }
                catch (e: Exception) { error = e.userMessage() }
            }
        }, onDismiss = { cancelId = null })
    }
}

// MARK: Revenus

private val parisZone = java.time.ZoneId.of("Europe/Paris")
private fun parisDay(): String = java.time.LocalDate.now(parisZone).toString()
private fun shiftDay(day: String, n: Long): String = java.time.LocalDate.parse(day).plusDays(n).toString()
private fun dayLabel(day: String): String = try {
    java.time.LocalDate.parse(day).format(java.time.format.DateTimeFormatter.ofPattern("d MMM", Locale.FRANCE))
} catch (_: Exception) { day }
private fun workDuration(seconds: Double): String { val m = (maxOf(0.0, seconds) / 60).toInt(); return "${m / 60} h ${String.format(Locale.FRANCE, "%02d", m % 60)}" }

/** Onglet Revenus du site : semaine, jour choisi, histogramme, temps de connexion, courses du jour, solde. */
@Composable
fun EarningsView() {
    val nav = LocalNav.current
    var day by remember { mutableStateOf(parisDay()) }
    var selectedDay by remember { mutableStateOf(parisDay()) }
    var data by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var reload by remember { mutableIntStateOf(0) }
    var payoutOpen by remember { mutableStateOf(false) }
    // Passage à minuit (heure de Paris) : retour sur aujourd'hui.
    LaunchedEffect(Unit) {
        var observed = parisDay()
        while (true) { delay(60_000); val now = parisDay(); if (now != observed) { observed = now; day = now; selectedDay = now } }
    }
    LaunchedEffect(day, reload) {
        try { data = NativeAPI.call("GET", "/drivers/me/earnings?day=$day"); error = "" } catch (e: Exception) { error = e.userMessage() }
    }
    val faint = rgb(0xFFFFFF, 0.62f)
    @Composable
    fun stat(label: String, value: String, modifier: Modifier, onClick: (() -> Unit)? = null) {
        Column(
            modifier.heightIn(min = 114.dp).clip(RoundedCornerShape(20.dp)).background(rgb(0x1A1A1D)).border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp))
                .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(14.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(value, style = txt(20f, FontWeight.Bold, rgb(0xFFFFFF)))
            Text(label, style = txt(12f, color = faint))
        }
    }
    Column(
        Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState())
            .padding(start = 18.dp, end = 18.dp, top = 28.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Revenus", style = txt(30f, FontWeight.Bold, Color.White).copy(letterSpacing = (-0.9).sp))
        val d = data
        if (d == null) {
            if (error.isNotEmpty()) { ErrorText(error); GoldButton("Réessayer", filled = false, fill = false) { reload++ } } else LoadingBox()
            return@Column
        }
        if (error.isNotEmpty()) ErrorText("Les données n’ont pas pu être actualisées. $error")
        val week = d.o("week")
        val byDay = week.a("byDay")
        val selected = byDay.firstOrNull { it.s("_id") == selectedDay }
        // Semaine : pilule #1C1917 avec flèches rondes #292524.
        Row(
            Modifier.fillMaxWidth().height(52.dp).clip(CircleShape).background(rgb(0x1A1A1D)).border(1.dp, rgb(0xFFFFFF, 0.07f), CircleShape).padding(horizontal = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val nextOk = week.s("end") <= parisDay()
            Box(Modifier.size(38.dp).clip(CircleShape).background(rgb(0x242428)).clickable { day = shiftDay(day, -7); selectedDay = day }, contentAlignment = Alignment.Center) {
                Icon(Lucide.ChevronLeft, "Semaine précédente", tint = rgb(0xFFFFFF), modifier = Modifier.size(18.dp))
            }
            Text(
                "${dayLabel(week.s("start"))} – ${if (week.s("end").isNotEmpty()) dayLabel(shiftDay(week.s("end"), -1)) else ""}",
                style = txt(15f, FontWeight.SemiBold, rgb(0xFFFFFF)), textAlign = TextAlign.Center, modifier = Modifier.weight(1f),
            )
            Box(Modifier.size(38.dp).alpha(if (nextOk) 1f else 0.35f).clip(CircleShape).background(rgb(0x242428)).clickable(enabled = nextOk) { day = shiftDay(day, 7); selectedDay = day }, contentAlignment = Alignment.Center) {
                Icon(Lucide.ChevronRight, "Semaine suivante", tint = rgb(0xFFFFFF), modifier = Modifier.size(18.dp))
            }
        }
        // Vue d'ensemble : dégradé, montant 39 px, jours L M M J V S D avec barres.
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Brush.linearGradient(listOf(rgb(0x2F2F33), rgb(0x1A1A1D))))
                .border(1.dp, Theme.cardLine, RoundedCornerShape(24.dp)).padding(horizontal = 21.dp, vertical = 22.dp),
        ) {
            Text((selected?.let { dayLabel(it.s("_id")) } ?: "Cette semaine").uppercase(Locale.FRANCE), style = txt(12f, FontWeight.SemiBold, faint).copy(letterSpacing = 1.sp))
            Text(euro(selected?.d("earnings") ?: week.d("total")), style = txt(39f, FontWeight.Bold, rgb(0xFFFFFF)).copy(letterSpacing = (-1).sp), modifier = Modifier.padding(top = 4.dp))
            val max = maxOf(1.0, byDay.maxOfOrNull { it.d("earnings") } ?: 1.0)
            Row(Modifier.fillMaxWidth().padding(top = 18.dp).height(64.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
                byDay.forEachIndexed { i, row ->
                    val sel = row.s("_id") == selectedDay
                    Column(
                        Modifier.weight(1f).fillMaxHeight().clickable { day = row.s("_id"); selectedDay = row.s("_id") },
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Bottom,
                    ) {
                        val e = row.d("earnings")
                        if (e > 0) Box(Modifier.width(6.dp).height((24 * maxOf(0.03, e / max)).dp).clip(RoundedCornerShape(3.dp)).background(rgb(0xFFFFFF, if (sel) 1f else 0.5f)))
                        Gap(4)
                        Box(
                            Modifier.size(30.dp).clip(CircleShape).then(
                                if (sel) Modifier.background(rgb(0xFFFFFF, 0.15f)).border(1.dp, rgb(0xFFFFFF), CircleShape) else Modifier,
                            ),
                            contentAlignment = Alignment.Center,
                        ) { Text(listOf("L", "M", "M", "J", "V", "S", "D").getOrElse(i) { "" }, style = txt(12f, if (sel) FontWeight.ExtraBold else FontWeight.Medium, if (sel) rgb(0xFFFFFF) else faint)) }
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            stat("Temps de connexion", workDuration(selected?.d("onlineSeconds") ?: week.d("onlineSeconds")), Modifier.weight(1f))
            stat("Courses", "${selected?.i("trips") ?: week.i("trips")}", Modifier.weight(1f))
            stat("Note chauffeur", String.format(Locale.FRANCE, "%.2f", d.o("stats").d("averageRating", 5.0)).replace(',', '.'), Modifier.weight(1f)) { nav.push { RatingsView() } }
        }
        val comps = d.a("cancellationCompensations")
        if (comps.isNotEmpty()) {
            Text("Dédommagements d’annulation", style = txt(15f, FontWeight.SemiBold), modifier = Modifier.padding(top = 6.dp))
            for (c in comps) Row {
                Text("${if (c.s("reason") == "no_show") "Absence du passager" else "Annulation du passager"} · ${if (c.s("status") == "succeeded") "Crédité" else "En cours de vérification"}",
                    style = txt(13.5f), modifier = Modifier.weight(1f))
                Text(euro(c.d("driver_cents") / 100), style = txt(13.5f, FontWeight.Bold))
            }
        }
        val rides = d.a("recentRides")
        if (rides.isEmpty()) Text("Aucune course terminée le ${dayLabel(day)}.", style = txt(14f, color = Theme.muted))
        for (r in rides) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.card).border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).padding(20.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(parseIso(r.s("completedAt"))?.let { formatDate(it, "d MMM, HH:mm") } ?: "", style = txt(12f, color = Theme.muted), modifier = Modifier.weight(1f))
                    DotBadge("Terminée", rgb(0x3FBF87))
                }
                Gap(12)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Lucide.Circle, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(12.dp))
                    Text("Prise en charge à ${r.o("pickup").s("city").ifEmpty { r.o("pickup").s("address", "Départ") }}", style = txt(13.6f))
                }
                Gap(4)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Lucide.MapPin, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(12.dp))
                    Text("Dépose à ${r.o("dropoff").s("city").ifEmpty { r.o("dropoff").s("address", "Destination") }}", style = txt(13.6f))
                }
                Box(Modifier.padding(top = 12.dp).fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
                Row(Modifier.padding(top = 10.dp)) {
                    Text("Vous avez gagné", style = txt(12f, color = Theme.muted), modifier = Modifier.weight(1f))
                    Text("+${euro(r.o("fare").d("driverEarnings"))}", style = txt(13.6f, FontWeight.Bold, rgb(0x3FBF87)))
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(rgb(0x1A1A1D)).border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp))
                .clickable { nav.push { WalletView() } }.padding(horizontal = 18.dp, vertical = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Solde", style = txt(16f, FontWeight.Medium, Color.White), modifier = Modifier.weight(1f))
            val bal = d.o("wallet").d("balance")
            Text(euro(bal), style = txt(16f, FontWeight.Bold, if (bal < 0) rgb(0xFFFFFF) else Color.White))
            Icon(Lucide.ChevronRight, null, tint = rgb(0xA4A9B4), modifier = Modifier.padding(start = 12.dp).size(21.dp))
        }
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(rgb(0x1A1A1D)).border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp))
                .clickable { nav.push { WalletView() } }.padding(horizontal = 18.dp, vertical = 18.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("▶", style = txt(12f, color = Color.White))
            Text("Versements et retraits", style = txt(16f, FontWeight.Bold, Color.White))
        }
    }
}

// MARK: Menu chauffeur

@Composable
fun DriverMenuView(onInbox: () -> Unit = {}) {
    val nav = LocalNav.current
    var confirmSignOut by remember { mutableStateOf(false) }
    var titleTaps by remember { mutableIntStateOf(0) }
    var lastTitleTap by remember { mutableLongStateOf(0L) }
    var logsOpen by remember { mutableStateOf(false) }
    var waybillOpen by remember { mutableStateOf(false) }
    var safetyOpen by remember { mutableStateOf(false) }
    var vehicle by remember { mutableStateOf<Json?>(null) }
    LaunchedEffect(Unit) { vehicle = try { NativeAPI.call("GET", "/drivers/me").o("driver").o("vehicle") } catch (_: Exception) { null } }
    val tileGold = rgb(0xFFFFFF); val grey = rgb(0xA4A9B4)

    /** .drv-tile : rayon 18, fond rgba(18,20,28,.7), bord or 26 %, icône 40 px. */
    @Composable
    fun tile(icon: ImageVector, title: String, subtitle: String, modifier: Modifier, external: Boolean = false, open: () -> Unit) {
        Column(
            modifier.heightIn(min = 160.dp).clip(RoundedCornerShape(18.dp)).background(rgb(0x141416, 0.7f)).border(1.dp, Theme.cardLine, RoundedCornerShape(18.dp))
                .clickable(onClick = open).padding(16.dp),
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                Icon(if (external) Lucide.ArrowUpRight else Lucide.ChevronRight, null, tint = grey, modifier = Modifier.size(16.dp))
            }
            Spacer(Modifier.weight(1f))
            Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0xFFFFFF, 0.12f)), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = tileGold, modifier = Modifier.size(22.dp))
            }
            Text(title, style = txt(15f, FontWeight.SemiBold, Color.White), modifier = Modifier.padding(top = 12.dp))
            Text(subtitle, style = txt(11.5f, color = grey), modifier = Modifier.padding(top = 4.dp))
        }
    }

    Column(
        Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState()).padding(horizontal = 18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Gap(6)
        // Carte chauffeur (.drv-hero-card) : ouvre le profil et les distinctions.
        Row(
            Modifier.fillMaxWidth().heightIn(min = 94.dp).clip(RoundedCornerShape(20.dp)).background(rgb(0x141416, 0.7f))
                .border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).clickable { nav.push { RatingsView() } }.padding(horizontal = 16.dp, vertical = 16.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Avatar(Session.name, Session.user.s("avatar"), 56)
            Column(Modifier.weight(1f)) {
                // 5 appuis rapides sur le nom : journal de l'app (diagnostic).
                Text(Session.name.ifEmpty { "Chauffeur StrasDrive" }, style = txt(18f, FontWeight.Bold, Color.White), maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.tap {
                        val now = System.currentTimeMillis()
                        titleTaps = if (now - lastTitleTap < 1200) titleTaps + 1 else 1
                        lastTitleTap = now
                        if (titleTaps >= 5) { titleTaps = 0; logsOpen = true }
                    })
                val v = vehicle
                Text(if (v != null && v.s("plate").isNotEmpty()) "${v.s("make")} ${v.s("model")} · ${v.s("plate")}" else "Véhicule en cours",
                    style = txt(13f, color = grey), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            val rating = Session.user.o("rating")
            Row(
                Modifier.clip(CircleShape).background(rgb(0xFFFFFF, 0.12f)).padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(Lucide.Star, null, tint = tileGold, modifier = Modifier.size(14.dp))
                Text(if (rating.i("count") > 0) String.format(Locale.FRANCE, "%.2f", rating.d("average")) else "—", style = txt(13f, FontWeight.Bold, tileGold))
            }
        }
        GoldButton("Passer en mode Passager", filled = false, icon = Lucide.ArrowLeftRight) { Session.switchDriverMode(false) }
        Text("ESPACE DE CONDUITE", style = txt(13f, FontWeight.SemiBold, Color.White).copy(letterSpacing = 1.3.sp), modifier = Modifier.padding(top = 10.dp))
        FleetInvitationBanner { nav.push { FleetMemberView() } }
        Box {
            GoldButton("Ma flotte et mon véhicule", filled = false, fill = false) { nav.push { FleetMemberView() } }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            tile(Lucide.Crown, "StrasDrive Gold", "Gérer mon abonnement", Modifier.weight(1f)) { nav.push { GoldView() } }
            tile(Lucide.Car, "Véhicule & Documents", "Gérer l'agrément et l'assurance", Modifier.weight(1f)) { nav.push { DocumentsView() } }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            tile(Lucide.CreditCard, "Portefeuille & Virements", "Solde et retraits automatiques", Modifier.weight(1f)) { nav.push { WalletView() } }
            tile(Lucide.SlidersHorizontal, "Préférences de course", "Espèces, note min, GPS", Modifier.weight(1f)) { nav.push { DriverPrefsView() } }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            tile(Lucide.FileCheck, "Feuille de route VTC", "Registre officiel de la journée", Modifier.weight(1f), external = true) { waybillOpen = true }
            Spacer(Modifier.weight(1f))
        }
        Column(Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(20.dp)).background(rgb(0x1A1A1D, 0.6f)).border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp))) {
            ListRow(Lucide.CircleHelp, "Assistance StrasDrive", "Discuter avec l’équipe de régulation", onInbox)
            Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.07f)))
            ListRow(Lucide.ShieldCheck, "Sécurité & Charte", "Conseils et respect de la législation") { safetyOpen = true }
        }
        // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
        // .drv-logout-btn : pilule rouge centrée.
        Box(Modifier.fillMaxWidth().padding(top = 18.dp), contentAlignment = Alignment.Center) {
            Row(
                Modifier.clip(CircleShape).background(rgb(0xFF5C5C, 0.10f)).border(1.dp, rgb(0xFF5C5C, 0.35f), CircleShape)
                    .clickable { confirmSignOut = true }.padding(horizontal = 36.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(Lucide.LogOut, null, tint = rgb(0xFF5C5C), modifier = Modifier.size(16.dp))
                Text("Se déconnecter", style = txt(15f, FontWeight.Medium, rgb(0xFF5C5C)))
            }
        }
        Gap(28)
    }
    if (logsOpen) AppLogSheet { logsOpen = false }
    if (waybillOpen) FullSheet({ waybillOpen = false }, title = "Feuille de route") { val n = remember { NavStack() }; NavHost(n) { WaybillView() } }
    if (safetyOpen) WebModal("Sécurité & Assistance", { safetyOpen = false }) {
        Text("Retrouvez vos documents professionnels, la discussion avec le client et les informations de votre course dans l’application.", style = txt(14.5f))
        Text("Mes documents", style = txt(14.5f, FontWeight.SemiBold, Theme.accent), modifier = Modifier.clickable { safetyOpen = false; nav.push { DocumentsView() } })
        Text("Contacter l’administration", style = txt(14.5f, FontWeight.SemiBold, Theme.accent), modifier = Modifier.clickable { safetyOpen = false; onInbox() })
    }
    if (confirmSignOut) ConfirmDialog("Se déconnecter ?", null, "Se déconnecter", onConfirm = { Session.signOut() }, onDismiss = { confirmSignOut = false })
}

@Composable
private fun ListRow(icon: ImageVector, title: String, subtitle: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Box(Modifier.size(36.dp).clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.05f)), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(18.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = txt(15f, FontWeight.Medium, Color.White))
            Text(subtitle, style = txt(12.5f, color = rgb(0xA4A9B4)), modifier = Modifier.padding(top = 2.dp))
        }
        Icon(Lucide.ChevronRight, null, tint = rgb(0xA4A9B4), modifier = Modifier.size(18.dp))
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
        style = txt(12f, FontWeight.SemiBold, rgb(0x3FBF87)),
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(rgb(0x3FBF87, 0.15f)).padding(horizontal = 4.dp, vertical = 2.dp),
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
            drawArc(Theme.accent, -90f, 360f * fraction, false, topLeft, arcSize,
                style = androidx.compose.ui.graphics.drawscope.Stroke(stroke, cap = androidx.compose.ui.graphics.StrokeCap.Round))
        }
        Text("$remaining", style = txt(14f, FontWeight.Bold, Color.White))
    }
}
