package fr.strasdrive.app.nativeui

import org.json.JSONObject
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.statusBarsPadding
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
    /** Dernière course jamais notée : rappelée une seule fois, à l'ouverture. */
    var remind by mutableStateOf<Json?>(null)
    private var askedAt = 0L
    var loaded by mutableStateOf(false)
    var unread by mutableStateOf(0)
    var lastMessage by mutableStateOf<Json?>(null)
    /** La recherche n'a pas abouti : dit au client sans parler des chauffeurs. */
    var missed by mutableStateOf(false)
    var chatOpen = false
    private var seenDriverMessages = -1
    private var job: Job? = null
    /** Prochaine étape du dispatch pendant la recherche : l'appli revient à cette heure-là. */
    private var nextAt: Long? = null

    fun start() {
        job?.cancel()
        NativeLive.start()
        NativeLive.onCarMoved = { lat, lng, heading ->
            ride?.let { current ->
                val next = current.copy()
                val driver = next.optJSONObject("driver") ?: Json().also { next.put("driver", it) }
                driver.put("location", Json().put("lat", lat).put("lng", lng).put("heading", heading ?: JSONObject.NULL))
                carAt = System.currentTimeMillis()
                ride = next
            }
        }
        job = AppScope.launch {
            while (isActive) {
                refresh()
                NativeLive.waitFor(NativeLive.nextDelay("rider", ride?.s("status"), nextAt))
            }
        }
    }

    fun stop() { job?.cancel() }

    /** Dernière position de la voiture reçue en direct. */
    private var carAt = 0L

    suspend fun refresh() {
        try {
            val asked = System.currentTimeMillis()
            val res = NativeAPI.call("GET", "/rides/active?view=rider")
            nextAt = isoMillis(res.s("nextAt"))
            val next = if (res.present("ride")) res.o("ride") else null
            if (next != null) {
                // Une position reçue en direct pendant cette lecture est plus récente : la voiture ne recule pas.
                if (carAt > asked && ride?.s("id") == next.s("id") && next.o("driver").o("location").present("lat"))
                    next.optJSONObject("driver")?.put("location", ride!!.o("driver").o("location"))
                val before = ride?.s("status") ?: ""
                val after = next.s("status")
                if (before.isNotEmpty() && before != after) {
                    when (after) {
                        "accepted" -> NativeSound.play("driver-found")
                        "arrived" -> NativeSound.play("arrived")
                        "in_progress" -> NativeSound.play("started")
                    }
                }
                // Messages du chauffeur : son, vibration, bandeau et compteur (comme le site).
                val fromDriver = next.a("messages").filter { it.s("from") == "driver" && it.s("type") != "call" }
                if (seenDriverMessages < 0 || ride?.s("id") != next.s("id")) seenDriverMessages = fromDriver.size
                else if (fromDriver.size > seenDriverMessages) {
                    val added = fromDriver.size - seenDriverMessages
                    seenDriverMessages = fromDriver.size
                    NativeSound.play("message")
                    if (!chatOpen) { unread += added; lastMessage = fromDriver.last(); Haptics.pattern(longArrayOf(0, 120, 60, 120)) }
                }
                if (!sameJson(ride, next)) ride = next
                CallCenter.inspect(next, "rider")
            } else ride?.let { old ->
                seenDriverMessages = -1; unread = 0; lastMessage = null
                ride = null
                loadCompleted(old.s("id"))
            }
            loaded = true; StartupCover.finish()
            askReminder()
        } catch (_: Exception) { loaded = true; StartupCover.finish() }
    }

    /** App ouverte sans course en cours : la page de fin encore ouverte, ou l'unique rappel pour noter. */
    private suspend fun askReminder() {
        val now = System.currentTimeMillis()
        if (ride != null || completed != null || remind != null || !Host.visible || now - askedAt < 300_000) return
        askedAt = now
        val res = NativeAPI.call("POST", "/riders/me/rate-reminder", Json())
        if (res.present("page")) completed = res.o("page") else if (res.present("remind")) remind = res.o("remind")
    }
    /** Retour dans l'app : le rappel est redemandé tout de suite. */
    fun reopened() { askedAt = 0L; NativeLive.poke() }

    private suspend fun loadCompleted(id: String) {
        if (id.isEmpty()) return
        val res = try { NativeAPI.call("GET", "/rides/$id") } catch (_: Exception) { return }
        val r = if (res.present("ride")) res.o("ride") else res
        if (r.s("status") == "completed") { completed = r; NativeSound.play("completed") }
        else if (r.s("status") == "cancelled") NativeSound.play("cancelled")
        else if (r.s("status") == "no_drivers") { missed = true; NativeSound.play("cancelled") }
    }
}

// MARK: Racine passager

@Composable
fun RiderRootView() {
    val model = remember { RiderModel() }
    DisposableEffect(Unit) {
        RiderFlow.tab.intValue = 0
        model.start()
        NativeLocation.start(background = false)
        onDispose { model.stop() }
    }
    // Pastille de l'Inbox : relue toutes les minutes.
    LaunchedEffect(Unit) {
        while (true) {
            try { RiderInbox.refresh() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
            kotlinx.coroutines.delay(60_000)
        }
    }
    var rating by remember { mutableStateOf<Json?>(null) }
    val owner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val watch = androidx.lifecycle.LifecycleEventObserver { _, event -> if (event == androidx.lifecycle.Lifecycle.Event.ON_START) model.reopened() }
        owner.lifecycle.addObserver(watch)
        onDispose { owner.lifecycle.removeObserver(watch) }
    }
    Box(Modifier.fillMaxSize()) {
    WebTabHost(
        tabs = listOf(
            WebTab("Voyager", Lucide.Navigation), WebTab("Favori", Lucide.Heart),
            WebTab("Réservation", Lucide.CalendarClock), WebTab("Récurrents", Lucide.Repeat2),
            WebTab("Inbox", Lucide.MessagesSquare) { RiderInbox.unread }, WebTab("Menu", Lucide.Menu),
        ),
        pages = listOf(
            { val n = remember { NavStack() }; NavHost(n) { RiderHomeView(model) } },
            { val n = remember { NavStack() }; NavHost(n) { FavoriteView(showBack = false) } },
            { val n = remember { NavStack() }; NavHost(n) { TransportView() } },
            { val n = remember { NavStack() }; NavHost(n) { RecurringView() } },
            { val n = remember { NavStack() }; NavHost(n) { HelpDeskView() } },
            { val n = remember { NavStack() }; ResetWhenLeft(n); NavHost(n) { RiderMenuView() } },
        ),
        selectedState = RiderFlow.tab,
    )
    model.remind?.let { late -> RateBanner(late, Modifier.align(Alignment.TopCenter).statusBarsPadding(), onOpen = { rating = late; model.remind = null }, onClose = { model.remind = null }) }
    }
    rating?.let { late -> RideEndSheet(late, remind = true) { rating = null } }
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
                Text(if (view == "driver") euro(fare.d("driverEarnings", fare.d("total"))) else euro(fare.d("total")), style = txt(16f, FontWeight.Bold, Theme.accent))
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
        if (ride.s("status") == "completed" && view == "rider") RideDisputeSection(ride)
    }
}

// MARK: Cartes bancaires

@Composable
fun CardsView() {
    val scope = rememberCoroutineScope()
    var cards by remember { mutableStateOf(listOf<Json>()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var form by remember { mutableStateOf<PayForm?>(null) }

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
                    if (c.b("is_default")) Text("Par défaut", style = txt(13f, FontWeight.SemiBold, Theme.accent))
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
                    form = RiderCards.form()
                } catch (e: Exception) { error = e.userMessage() }
            }
        }
    }
    form?.let { PaySheet(it, { form = null }) { card -> AppScope.launch { try { RiderCards.save(card) } catch (e: Exception) { error = e.userMessage() }; load() } } }
}
