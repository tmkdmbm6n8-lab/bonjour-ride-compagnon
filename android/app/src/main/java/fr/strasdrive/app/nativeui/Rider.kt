package fr.strasdrive.app.nativeui

import org.json.JSONObject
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
    var unread by mutableStateOf(0)
    var lastMessage by mutableStateOf<Json?>(null)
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

    suspend fun refresh() {
        try {
            val res = NativeAPI.call("GET", "/rides/active?view=rider")
            nextAt = isoMillis(res.s("nextAt"))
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
                // Messages du chauffeur : son, vibration, bandeau et compteur (comme le site).
                val fromDriver = next.a("messages").filter { it.s("from") == "driver" }
                if (seenDriverMessages < 0 || ride?.s("id") != next.s("id")) seenDriverMessages = fromDriver.size
                else if (fromDriver.size > seenDriverMessages) {
                    val added = fromDriver.size - seenDriverMessages
                    seenDriverMessages = fromDriver.size
                    NativeSound.play("message")
                    if (!chatOpen) { unread += added; lastMessage = fromDriver.last(); Haptics.pattern(longArrayOf(0, 120, 60, 120)) }
                }
                ride = next
                CallCenter.inspect(next, "rider")
            } else ride?.let { old ->
                seenDriverMessages = -1; unread = 0; lastMessage = null
                ride = null
                loadCompleted(old.s("id"))
            }
            loaded = true; StartupCover.finish()
        } catch (_: Exception) { loaded = true; StartupCover.finish() }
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
            WebTab("Voyager", Lucide.Navigation), WebTab("Favori", Lucide.Heart),
            WebTab("Réservation", Lucide.CalendarClock), WebTab("Récurrents", Lucide.Repeat2),
            WebTab("Menu", Lucide.Menu),
        ),
        pages = listOf(
            { val n = remember { NavStack() }; NavHost(n) { RiderHomeView(model) } },
            { val n = remember { NavStack() }; NavHost(n) { FavoriteView(showBack = false) } },
            { val n = remember { NavStack() }; NavHost(n) { TransportView() } },
            { val n = remember { NavStack() }; NavHost(n) { RecurringView() } },
            { val n = remember { NavStack() }; NavHost(n) { RiderMenuView() } },
        ),
    )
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
            Text(euro(balance), style = txt(34f, FontWeight.Bold, Theme.accent))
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
            Text("★ ${String.format(Locale.FRANCE, "%.1f", Session.user.o("rating").d("average", 5.0))}", style = txt(15f, color = Theme.accent))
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
        // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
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
