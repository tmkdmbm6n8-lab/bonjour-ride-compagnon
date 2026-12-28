package fr.strasdrive.app.nativeui

import android.location.Location
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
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
    /** Notifications coupées : les courses reçues hors de l'appli ne s'afficheraient pas. */
    var needsNotifications by mutableStateOf(false)
    var error by mutableStateOf("")
    /** Course acceptée trop tard : pourquoi elle n'est plus là (autre chauffeur, client). */
    var gone by mutableStateOf("")
    var loaded by mutableStateOf(false)
    var todayEarnings by mutableStateOf(0.0)
    var lastRideEarnings by mutableStateOf(0.0)
    /** Pourboire tout juste reçu : montré 3 secondes à côté des montants d'avant, puis additionné. */
    var tip by mutableStateOf<Json?>(null)
    var tipThanked by mutableStateOf(false)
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
    private var statusJob: Job? = null
    /** En ligne / hors ligne déjà affiché, pas encore confirmé par le serveur. */
    private var switching = false
    /** Change à chaque réglage enregistré (espèces, Pet, destination, véhicule), depuis n'importe quel écran. */
    private var savedVersion = 0
    private var savedJob: Job? = null

    fun start() {
        loop?.cancel()
        // Fin de course signalée par le guidage : l'accueil oublie la course tout de suite et se met à jour.
        NativeGuidance.onRideEnded = { ride = null; nextRide = null; AppScope.launch { refreshRide() } }
        NativeLive.onTip = { got -> AppScope.launch { show(got) } }
        NativeLocation.onFix = { loc -> sendLocation(loc) }
        NativeLive.start()
        savedJob?.cancel()
        savedJob = AppScope.launch { Saved.flow.collect { changed(it) } }
        OfferLink.onAccept = { id -> AppScope.launch { acceptOutside(id) } }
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
                // À l'arrêt, le téléphone peut ne plus donner de position : on renvoie la dernière reçue.
                if (System.currentTimeMillis() - lastSent >= (if (ride != null) 25_000L else 30_000L)) NativeLocation.live?.let { sendLocation(it) }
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
        savedJob?.cancel()
        NativeLocation.onFix = null
        NativeLive.onTip = null
    }

    private suspend fun refreshProfile() {
        val version = statusVersion; val saves = savedVersion
        try {
            val res = NativeAPI.call("GET", "/drivers/me")
            // Un réglage vient d'être enregistré pendant cette lecture : la réponse est déjà ancienne, on relit.
            if (saves != savedVersion) { refreshProfile(); return }
            val fresh = res.o("driver")
            // Réponse partie avant un changement d'état : on garde l'état que l'on vient d'enregistrer.
            if (version != statusVersion || busy || switching) fresh.put("isOnline", online)
            if (!sameJson(driver, fresh)) driver = fresh
            try {
                val me = NativeAPI.call("GET", "/users/me")
                val w = if (me.o("user").o("wallet").present("balance")) me.o("user").o("wallet") else me.o("wallet")
                if (w.present("balance")) walletBalance = w.d("balance")
            } catch (_: Exception) { }
            try {
                val e = NativeAPI.call("GET", "/drivers/me/earnings")
                val recent = e.a("recentRides").firstOrNull() ?: Json()
                // Pourboire à l'écran : les montants d'avant restent, l'addition suit.
                if (tip == null) { todayEarnings = e.o("today").d("earnings"); lastRideEarnings = recent.o("fare").d("driverEarnings") + recent.o("tip").d("amount") }
            } catch (_: Exception) { }
            if (!busy && !switching && version == statusVersion) online = driver.b("isOnline")
            updateTracking()
        } catch (_: Exception) { }
        loaded = true
    }

    private suspend fun show(got: Json) {
        if (got.d("tip") <= 0) return
        tipThanked = false; tip = got
        NativeSound.play("offer-accepted")
        delay(3_000)
        if (tip?.s("rideId") != got.s("rideId")) return
        tip = null
        refreshProfile()
    }

    fun thankForTip() {
        val id = tip?.s("rideId").orEmpty()
        if (id.isEmpty() || tipThanked) return
        tipThanked = true
        AppScope.launch { try { NativeAPI.call("POST", "/rides/$id/thank", Json()) } catch (_: Exception) { } }
    }

    fun reloadProfile() { AppScope.launch { refreshProfile() } }

    /** Réglage enregistré sur un autre écran (Préférences, Véhicules, Flotte, Virements) : les boutons de l'accueil suivent tout de suite. */
    private fun changed(saved: Saved) {
        if (saved.touches("/drivers/me/classes", "/drivers/me/preferences") && saved.result.present("driver")) {
            savedVersion++
            // La réponse est plus courte que le profil complet (ni destination ni avertissements) : on garde le reste.
            val fresh = Json(driver.toString())
            saved.result.o("driver").let { next -> for (key in next.keys()) fresh.put(key, next.get(key)) }
            fresh.put("isOnline", online)
            driver = fresh
        } else if (saved.touches("/drivers/me/classes", "/drivers/me/preferences", "/drivers/me/destination", "/drivers/me/vehicle", "/drivers/me/documents", "/drivers/me/payouts", "/fleet")) {
            savedVersion++
            reloadProfile()
        } else if (saved.touches("/drivers/me/accepted-reservations/start")) {
            // Réservation démarrée : la course s'ouvre tout de suite.
            AppScope.launch { refreshRide() }
        }
    }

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
                NativeAPI.call("PATCH", path, body)
            } catch (e: Exception) { error = e.userMessage() }
            toggling = null
        }
    }

    suspend fun refreshRide() {
        try {
            val res = NativeAPI.call("GET", "/rides/active?view=driver")
            // Rien de nouveau : l'écran n'est pas redessiné.
            val now = if (res.present("ride")) res.o("ride") else null
            val after = if (res.present("nextRide")) res.o("nextRide") else null
            if (!sameJson(ride, now)) ride = now
            if (!sameJson(nextRide, after)) nextRide = after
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
                OfferNotifications.cancel(lastOfferId)
                stopRing?.invoke(); stopRing = null
                if (!lastOfferWasMine) NativeSound.play("cancelled")
            }
            lastOfferId = ""; lastOfferWasMine = false
        }
        offer = next
        announce(next)
    }

    private var announced = ""

    /** Appli en arrière-plan : la sonnerie est accompagnée de la notification, sans attendre le message push. */
    private fun announce(next: Json?) {
        val id = next?.s("rideId").orEmpty()
        if (announced.isNotEmpty() && announced != id) { OfferNotifications.cancel(announced); announced = "" }
        if (next == null || id.isEmpty() || Host.visible || announced == id) return
        val left = (next.d("deadline") - System.currentTimeMillis() / 1000.0).toInt()
        if (left <= 0) return
        announced = id
        val profit = next.o("profitability"); val destination = next.s("phase") == "destination"
        val price = if (profit.present("expectedEarnings")) profit.d("expectedEarnings") else next.d("earnings")
        val lines = listOf(
            "Approche : ${maxOf(1, next.i("etaMinutes"))} min · ${kmLabel(next.d("distanceToPickupMeters"))}",
            "Trajet : ${kmLabel(next.d("distanceMeters"))} · ${minutesLabel(next.d("durationSeconds"))}",
            listOf(next.o("pickup"), next.o("dropoff")).map { shortAddress(it.s("address")) }.filter { it.isNotEmpty() }.joinToString(" → "),
        ).filter { it.isNotEmpty() }
        OfferNotifications.show(Host.app, mapOf(
            "rideId" to id, "title" to "${if (destination) "Course Destination" else "Nouvelle course"} — ${euro(price)}", "body" to lines.joinToString("\n"),
            "ttl" to "$left", "destination" to if (destination) "1" else "0", "path" to "/driver/dashboard?offer=$id",
        ))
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
        if (!expired) {
            NativeSound.play("offer-dismissed")
            // Client dont il est le favori : la course s'ouvre aussitôt aux autres chauffeurs.
            AppScope.launch { try { NativeAPI.call("POST", "/drivers/me/advance-reservations/decline", json("id" to r.s("id"))) } catch (_: Exception) { } }
        }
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
        // Toutes les 5 s en course ; sinon toutes les 30 s ou après 300 m (voir src/lib/live-poll.js).
        val last = lastPoint
        val moved = if (last == null) Float.MAX_VALUE else last.distanceTo(loc)
        val due = if (ride != null) now - lastSent >= 5_000 else now - lastSent >= 30_000 || moved >= 300f
        if (!due) return
        lastSent = now
        lastPoint = Location(loc)
        val body = json("lat" to loc.latitude, "lng" to loc.longitude)
        if (loc.hasBearing()) body.put("heading", loc.bearing.toDouble())
        if (loc.hasSpeed()) body.put("speed", loc.speed.toDouble())
        // Temps restant calculé par la navigation : le client le voit.
        NativeGuidance.secondsLeft?.let { body.put("etaSeconds", it) }
        AppScope.launch { try { NativeAPI.call("POST", "/drivers/location", body) } catch (_: Exception) { } }
    }

    /** L'écran change tout de suite ; la position et le serveur suivent sans se voir. En cas d'échec, retour en arrière avec un message. */
    fun goOnline(on: Boolean) {
        if (on == online) return
        if (on) {
            // Égalité entre chauffeurs : en ligne seulement si la position part aussi appli en arrière-plan.
            val pm = Host.app.getSystemService(android.os.PowerManager::class.java)
            if (pm != null && !pm.isIgnoringBatteryOptimizations(Host.app.packageName)) {
                needsBackground = true
                error = "Désactivez l’économie de batterie pour StrasDrive pour passer en ligne."
                return
            }
            // On passe en ligne quand même : appli ouverte, les courses s'affichent.
            if (!NativePush.showsOffers()) needsNotifications = true
        }
        val mine = ++statusVersion; val before = statusJob
        error = ""; gone = ""; switching = true
        show(on)
        NativeSound.play(if (on) "driver-online" else "driver-offline")
        statusJob = AppScope.launch {
            // Deux appuis rapprochés : dans l'ordre, et seul le dernier compte.
            before?.join()
            if (mine != statusVersion) return@launch
            try {
                val body = json("online" to on)
                if (on) {
                    val loc = NativeLocation.freshFix() ?: throw NativeError("Position GPS introuvable pour le moment. Vérifiez la localisation puis réessayez.")
                    if (mine != statusVersion) return@launch
                    body.put("location", json(
                        "lat" to loc.latitude, "lng" to loc.longitude,
                        "heading" to if (loc.hasBearing()) loc.bearing.toDouble() else 0.0,
                        "speed" to if (loc.hasSpeed()) loc.speed.toDouble() else 0.0,
                    ))
                    body.put("securitySignals", NativeLocation.securitySignals())
                }
                NativeAPI.call("POST", "/drivers/me/status", body)
            } catch (e: Exception) { if (mine == statusVersion) { show(!on); error = e.userMessage() } }
            if (mine == statusVersion) { statusVersion++; switching = false }
        }
    }

    private fun show(on: Boolean) {
        online = on
        driver = driver.with("isOnline", on)
        if (!on) { offer = null; stopRing?.invoke(); stopRing = null; clearReservation() }
        updateTracking()
    }

    /** « Accepter » touché sur la notification : l'appli s'ouvre et envoie la réponse. */
    suspend fun acceptOutside(id: String) {
        if (busy || ride?.s("id") == id) return
        if (offer?.s("rideId") != id) refreshOffer()
        rideAction(id, "accept")
    }

    suspend fun rideAction(id: String, action: String, body: Json = Json()): Boolean {
        AppLog.log("action course $action (course $id)")
        busy = true; error = ""; gone = ""
        return try {
            if (action == "arrive" || action == "start") NativeLocation.pushNow()
            if (action == "accept" || action == "decline") {
                // Réponse au doigt : la sonnerie s'arrête tout de suite ; un refus ferme aussi la fenêtre sans attendre le serveur.
                stopRing?.invoke(); stopRing = null; lastOfferWasMine = true
                if (action == "decline") {
                    NativeSound.play("offer-dismissed")
                    offer?.takeIf { it.s("rideId") == id }?.let { expiredOffer = turnKey(it) }
                    offer = null
                }
            }
            val res = NativeAPI.call("POST", "/rides/$id/$action", body)
            if (action == "accept" || action == "decline") OfferNotifications.cancel(id)
            if (action == "complete") { ReviewPrompt.noteCompletedRide(); NativeSound.play("completed") }
            if (action == "accept") NativeSound.play("offer-accepted")
            // La réponse contient déjà la course : passage direct à la navigation, sous le petit rond, sans revoir l'accueil.
            if (action == "accept" && res.o("ride").s("status") == "accepted" && !NativeGuidance.active) {
                if (offer != null) StartupCover.hold(offerSpinner)
                ride = res.o("ride")
                updateTracking()
            } else refreshRide()
            offer = null
            true
        } catch (e: Exception) {
            // Refus non transmis : l'offre expire toute seule côté serveur, rien à signaler au chauffeur.
            val reason = e.userMessage()
            val explained = action == "accept" && goneExplains(reason)
            if (action != "decline" && !explained) error = reason
            AppLog.log("action $action refusée : ${e.userMessage()}", "error")
            if (action == "accept") {
                // Course prise ou terminée : on ferme la fenêtre ; si elle est encore valable (réseau), elle revient.
                stopRing?.invoke(); stopRing = null; lastOfferWasMine = true
                busy = false
                if (explained) {
                    OfferNotifications.cancel(id)
                    offer?.takeIf { it.s("rideId") == id }?.let { expiredOffer = turnKey(it) }
                    offer = null; gone = reason
                    NativeSound.play("cancelled")
                } else refreshOffer()
            }
            false
        } finally { busy = false }
    }
}

// MARK: Racine chauffeur

@Composable
fun DriverRootView(model: DriverModel) {
    val tab = remember { mutableIntStateOf(0) }
    androidx.compose.runtime.SideEffect { TipNotifications.homeOnScreen = tab.intValue == 0 }
    // Réservation démarrée : l'accueil ouvre la course et son guidage.
    OnSaved("/drivers/me/accepted-reservations/start") { tab.intValue = 0 }
    // Invitation de flotte ou document refusé : pastille rouge sur Menu, visible de tous les onglets.
    LaunchedEffect(Unit) { while (true) { MenuBadge.refresh(); kotlinx.coroutines.delay(60_000) } }
    WatchReservations()
    WebTabHost(
        tabs = listOf(
            WebTab("Accueil", Lucide.Gauge), WebTab("Réserv", Lucide.CalendarDays) { ReservationNews.count },
            WebTab("Clients", Lucide.QrCode), WebTab("Trafic", Lucide.Route),
            WebTab("Revenus", Lucide.Wallet), WebTab("Inbox", Lucide.MessagesSquare),
            WebTab("Menu", Lucide.Menu) { MenuBadge.count },
        ),
        pages = listOf(
            { val n = remember { NavStack() }; NavHost(n) { DriverHomeView(model) } },
            { val n = remember { NavStack() }; NavHost(n) { ReservationsView() } },
            { val n = remember { NavStack() }; NavHost(n) { PrivateClientsView() } },
            { val n = remember { NavStack() }; NavHost(n) { DiscoverView() } },
            { val n = remember { NavStack() }; NavHost(n) { EarningsView() } },
            { val n = remember { NavStack() }; NavHost(n) { InboxView() } },
            { val n = remember { NavStack() }; ResetWhenLeft(n); NavHost(n) { DriverMenuView() } },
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
    // Course, offre, réservation ou attente : l'écran arrive en fondu.
    val stage = if (ride != null) 1 else if (offer != null) 2 else if (reservation != null) 3 else 0
    val shown = remember { androidx.compose.animation.core.Animatable(1f) }
    LaunchedEffect(stage) { shown.snapTo(0f); shown.animateTo(1f, androidx.compose.animation.core.tween(180)) }
    Box(Modifier.fillMaxSize().background(Theme.bg).graphicsLayer { alpha = shown.value }) {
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
            CloseCircle(onClose)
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
    // Hors de la fenêtre : la réponse part même si la fenêtre se ferme aussitôt.
    fun decline() { AppScope.launch { model.rideAction(offer.s("rideId"), "decline") } }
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
            if (!model.busy) CountdownRing(remaining, duration)
            CloseMark(Modifier.silentClickable(enabled = !model.busy) { decline() }, "Refuser")
        }
        // Même montant que le site : gain attendu (calcul de rentabilité) sinon gain net de l'offre.
        val profit = offer.o("profitability")
        val price = if (profit.present("expectedEarnings")) profit.d("expectedEarnings") else offer.d("earnings")
        Row(
            Modifier.padding(top = 22.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(rgb(0x1A1A1D))
                .border(1.dp, rgb(0x2F2F33), RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Net chauffeur", style = txt(15f, color = Theme.text.copy(alpha = 0.9f)))
            Spacer(Modifier.weight(1f))
            PriceText(price)
        }
        if (offer.s("scheduledAt").isNotEmpty())
            Text("Réservé pour ${parseIso(offer.s("scheduledAt"))?.let { formatDate(it, "HH:mm") } ?: ""}", style = txt(17f, FontWeight.Bold), modifier = Modifier.padding(top = 14.dp))
        Text("Prise en charge à ${maxOf(1, offer.i("etaMinutes"))} min · ${kmLabel(offer.d("distanceToPickupMeters"))}",
            style = txt(14f, color = soft), modifier = Modifier.padding(top = 16.dp, bottom = 12.dp))
        OfferMiniMap(offer, Modifier.weight(1f).heightIn(min = 150.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(20.dp)))
        val stops = offer.a("stops").size
        Text("${kmLabel(offer.d("distanceMeters"))} · ${minutesLabel(offer.d("durationSeconds"))}${if (stops == 0) "" else " · $stops arrêt${if (stops > 1) "s" else ""}"}", style = txt(14f, color = soft), modifier = Modifier.padding(top = 12.dp, bottom = 16.dp))
        ErrorText(model.error)
        if (model.busy) OfferSpinner() else Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.raised).border(1.dp, Theme.line, RoundedCornerShape(18.dp))
                    .silentClickable(enabled = !model.busy) { decline() },
                contentAlignment = Alignment.Center,
            ) { Text("Refuser", style = txt(19f, FontWeight.Black, red)) }
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.muted)
                    .silentClickable(enabled = !model.busy && remaining > 0) { AppScope.launch { model.rideAction(offer.s("rideId"), "accept") } },
            ) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Color.White))
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("Accepter · $remaining s", style = txt(19f, FontWeight.Black, Color.Black), maxLines = 1)
                }
            }
        }
    }
}

/** Place du petit rond à l'écran, reprise pendant que la navigation se prépare. */
private var offerSpinner: androidx.compose.ui.geometry.Rect? = null

/** Réponse envoyée : les deux boutons laissent la place à un petit rond blanc, sans fond, le temps de vérifier. */
@Composable
private fun OfferSpinner(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(58.dp), contentAlignment = Alignment.Center) {
    Box(Modifier.onGloballyPositioned { offerSpinner = it.boundsInWindow() }) { Spinner(Color.White, 26.dp) }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { offerSpinner = null } }
}

fun goneExplains(text: String) = listOf("autre chauffeur", "annulé la course", "plus disponible").any { it in text }

/** La course vient d'échapper au chauffeur : la raison, en clair. */
@Composable
fun GoneNotice(reason: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val taken = "autre chauffeur" in reason; val shape = RoundedCornerShape(22.dp)
    Row(modifier.fillMaxWidth().shadow(10.dp, shape).clip(shape).background(Theme.card).border(1.dp, rgb(0x2F2F33), shape).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
        Box(Modifier.size(42.dp).clip(CircleShape).background(rgb(0x242428)), contentAlignment = Alignment.Center) {
            Icon(if (taken) Lucide.UserRoundCheck else if ("annulé" in reason) Lucide.X else Lucide.Clock, null, tint = Color.White, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(if (taken) "Course déjà prise" else if ("annulé" in reason) "Course annulée" else "Course terminée", style = txt(16f, FontWeight.Bold))
            Text(reason, style = txt(14f, color = Theme.muted))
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
            CloseMark(Modifier.silentClickable(enabled = !model.busy) { model.dismissReservation() }, "Fermer la demande")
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
        if (model.busy) OfferSpinner(Modifier.padding(top = 14.dp)) else Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.raised).border(1.dp, Theme.line, RoundedCornerShape(18.dp))
                    .silentClickable(enabled = !model.busy) { model.dismissReservation() },
                contentAlignment = Alignment.Center,
            ) { Text("Refuser", style = txt(19f, FontWeight.Black, red)) }
            Box(
                Modifier.weight(1f).height(58.dp).clip(RoundedCornerShape(18.dp)).background(Theme.muted)
                    .silentClickable(enabled = !model.busy && remaining > 0) { scope.launch { model.acceptReservation() } },
            ) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Color.White))
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("Accepter · $remaining s", style = txt(19f, FontWeight.Black, Color.Black), maxLines = 1)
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
    val target = rideTarget(ride)
    val here = stopHere(ride); val ahead = stopNext(ride)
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
                InfoRow(if (status != "in_progress") "Prise en charge" else if (here != null || ahead != null) "Arrêt" else "Destination", target.s("address"))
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
            "in_progress" -> {
                if (here != null) GoldButton("Repartir", enabled = !model.busy) { scope.launch { model.rideAction(id, "stop", json("action" to "leave", "index" to here.i("index"))) } }
                else if (ahead != null) GoldButton("Arrivé à l’arrêt", enabled = !model.busy) { scope.launch { model.rideAction(id, "stop", json("action" to "arrive", "index" to ahead.i("index"))) } }
                GoldButton("Terminer la course", enabled = !model.busy) { scope.launch { model.rideAction(id, "complete") } }
            }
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

// MARK: Menu chauffeur

@Composable
fun DriverMenuView() {
    val nav = LocalNav.current
    var confirmSignOut by remember { mutableStateOf(false) }
    var titleTaps by remember { mutableIntStateOf(0) }
    var lastTitleTap by remember { mutableLongStateOf(0L) }
    var logsOpen by remember { mutableStateOf(false) }
    var papers by remember { mutableStateOf("") }
    // Relu à chaque retour sur le menu.
    var changes by remember { mutableIntStateOf(0) }
    OnSaved("/drivers/me/vehicle", "/drivers/me/documents", "/fleet") { changes++ }
    LaunchedEffect(nav.entries.isEmpty(), changes) {
        if (nav.entries.isNotEmpty()) return@LaunchedEffect
        MenuBadge.refresh()
        try { papers = NativeAPI.call("GET", "/drivers/me/documents").o("page").s("summary") } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
    }
    var vehicle by remember { mutableStateOf<Json?>(null) }
    LaunchedEffect(nav.entries.isEmpty(), changes) { if (nav.entries.isEmpty()) vehicle = try { NativeAPI.call("GET", "/drivers/me").o("driver").o("vehicle") } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { vehicle } }
    val tileGold = rgb(0xFFFFFF); val grey = rgb(0xA4A9B4)

    Column(
        Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState()).padding(horizontal = 18.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Gap(2)
        // Carte chauffeur (.drv-hero-card) : ouvre le profil et les distinctions.
        Row(
            Modifier.fillMaxWidth().heightIn(min = 76.dp).clip(RoundedCornerShape(20.dp)).background(rgb(0x141416, 0.7f))
                .border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).clickable { nav.push { DriverProfileView() } }.padding(horizontal = 16.dp, vertical = 9.dp),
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
                Text(starsText(rating), style = txt(13f, FontWeight.Bold, tileGold))
            }
        }
        GoldButton("Passer en mode Passager", filled = false, icon = Lucide.ArrowLeftRight) { Session.switchDriverMode(false) }
        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
            MenuCard(Lucide.Crown, "StrasDrive Gold", "Gérer mon abonnement") { nav.push { GoldView() } }
            MenuCard(Lucide.CreditCard, "Portefeuille & Virements", "Solde et retraits automatiques") { nav.push { PayoutsView() } }
            MenuCard(Lucide.SlidersHorizontal, "Préférences de course", "Espèces, note minimum") { nav.push { DriverPrefsView() } }
            // La ligne Flotte n'existe que pour un chauffeur invité ou déjà membre.
            val role = MenuBadge.role
            if (role == "invited" || role == "driver") MenuCard(Lucide.Users, "Flotte", if (role == "invited") "${MenuBadge.name} vous invite" else "Véhicules, documents et gérant", count = MenuBadge.count) { nav.push { FleetMemberView() } }
            if (role != "driver") {
                val car = "${vehicle?.s("make").orEmpty()} ${vehicle?.s("model").orEmpty()}".trim()
                MenuCard(Lucide.Car, "Véhicules", car.ifEmpty { "Votre voiture" }) { nav.push { VehiclesView() } }
                MenuCard(Lucide.FileCheck, "Documents", papers.ifEmpty { "Vos papiers et leurs dates" }) { nav.push { DriverDocumentsView() } }
            }
            MenuCard(Lucide.CircleHelp, "Assistance StrasDrive", "Questions fréquentes et messages") { nav.push { DriverSupportView() } }
            MenuCard(Lucide.ShieldCheck, "Sécurité & Charte", "Urgences, conseils et règles VTC") { nav.push { SafetyView() } }
        }
        // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
        // .drv-logout-btn : pilule rouge centrée.
        Box(Modifier.fillMaxWidth().padding(top = 2.dp), contentAlignment = Alignment.Center) {
            Row(
                Modifier.clip(CircleShape).background(rgb(0xFF5C5C, 0.10f)).border(1.dp, rgb(0xFF5C5C, 0.35f), CircleShape)
                    .clickable { confirmSignOut = true }.padding(horizontal = 36.dp, vertical = 11.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(Lucide.LogOut, null, tint = rgb(0xFF5C5C), modifier = Modifier.size(16.dp))
                Text("Se déconnecter", style = txt(15f, FontWeight.Medium, rgb(0xFF5C5C)))
            }
        }
        Gap(28)
    }
    if (logsOpen) AppLogSheet { logsOpen = false }
    if (confirmSignOut) ConfirmDialog("Se déconnecter ?", null, "Se déconnecter", onConfirm = { Session.signOut() }, onDismiss = { confirmSignOut = false })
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
