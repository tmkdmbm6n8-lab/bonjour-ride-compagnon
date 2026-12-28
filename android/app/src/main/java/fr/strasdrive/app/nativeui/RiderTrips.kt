package fr.strasdrive.app.nativeui

import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.mapbox.maps.MapView
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZonedDateTime

// Onglets du client : Voyager (raccourcis, « Votre trajet »), Favori, Réservation et Récurrents.

// MARK: Voyager

/**
 * Voyager : un seul bouton. Au toucher, le clavier, le départ, l'arrivée et quatre logos apparaissent sur la carte.
 * [setting] : adresse à enregistrer, « home », « work » ou vide.
 */
@Composable
fun VoyagerPanel(
    b: BookingState, places: Json, opened: Boolean, setting: String, busy: Boolean, error: String,
    onOpen: (Boolean) -> Unit, onSetting: (String) -> Unit, onGo: (Place) -> Unit, onPickup: (Place) -> Unit, onSave: (String, Place) -> Unit,
) = Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    var problem by remember { mutableStateOf("") }
    val block = RoundedCornerShape(24.dp)
    ErrorText(problem.ifEmpty { error })
    if (busy) Row(Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(CircleShape).background(Theme.bg).border(1.dp, frameLine, CircleShape), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally)) {
        Spinner(Color.White, 18.dp); Text("Calcul de votre trajet…", style = txt(15f, FontWeight.SemiBold))
    }
    else if (!opened) Row(Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(CircleShape).background(Theme.bg).border(1.dp, frameLine, CircleShape).clickable { problem = ""; onOpen(true) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally)) {
        Icon(Lucide.Search, null, tint = Color.White, modifier = Modifier.size(19.dp)); Text("Où allez-vous ?", style = txt(16f, FontWeight.Bold))
    }
    else Column(Modifier.fillMaxWidth().clip(block).background(Theme.bg).border(1.dp, frameLine, block).blockTouches().padding(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (setting.isEmpty()) RpRoute(b.pickup, b.dropoff, { if (it != null) onPickup(it) else b.pickup = null }, { if (it != null) onGo(it) else b.dropoff = null },
            start = "dropoff", plain = true, onClose = { problem = ""; onOpen(false) }, below = {
                Row {
                    for ((key, name, icon) in listOf(Triple("home", "Maison", Lucide.House), Triple("work", "Travail", Lucide.Building2))) {
                        val place = placeOf(places.o(key))
                        // Appui long : changer l'adresse enregistrée.
                        Logo(name, icon, Modifier.weight(1f), { onSetting(key) }) { if (place != null) onGo(place) else onSetting(key) }
                    }
                    Logo("Gare", Lucide.TrainFront, Modifier.weight(1f)) { onGo(STATION_PLACE) }
                    Logo("Aéroport", Lucide.Plane, Modifier.weight(1f)) { onGo(AIRPORT_PLACE) }
                }
            }) { problem = it }
        else {
            Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                RpIcon(if (setting == "home") Lucide.House else Lucide.Building2)
                RpText(if (setting == "home") "Adresse de la maison" else "Adresse du travail", modifier = Modifier.weight(1f))
                RpSmall("Annuler") { onSetting("") }
            }
            androidx.compose.runtime.key(setting) { AddressField("Écrivez l’adresse", start = true) { place -> if (place != null) { val key = setting; onSetting(""); onSave(key, place) } } }
        }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun Logo(name: String, icon: ImageVector, modifier: Modifier, onLong: (() -> Unit)? = null, onClick: () -> Unit) = Box(modifier, contentAlignment = Alignment.Center) {
    Box(Modifier.size(48.dp).clip(CircleShape).background(rgb(0x242428)).combinedClickable(onLongClick = onLong, onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(icon, name, tint = Color.White, modifier = Modifier.size(20.dp))
    }
}

// MARK: Favori

@Composable
fun FavoriteView(showBack: Boolean = true) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var driver by remember { mutableStateOf<Json?>(null) }
    var recent by remember { mutableStateOf<List<Json>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var removing by remember { mutableStateOf(false) }
    var adding by remember { mutableStateOf("") }
    var live by remember { mutableStateOf(Json()) }
    val tab = RiderFlow.tab.intValue
    suspend fun load() {
        try {
            val res = NativeAPI.call("GET", "/riders/me/favorite")
            driver = if (res.present("driver")) res.o("driver") else null; error = ""
            if (driver == null) recent = try { NativeAPI.call("GET", "/riders/me/recent-drivers").a("drivers") } catch (_: Exception) { emptyList() }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    LaunchedEffect(nav.entries.size, tab) { load() }
    OnSaved("/riders/me/favorite", "/private-clients/") { load() }
    // État et position relus toutes les 5 secondes, seulement quand l'onglet est ouvert.
    val id = driver?.s("id") ?: ""
    LaunchedEffect(id) { live = Json() }
    LaunchedEffect(id, tab) {
        while (id.isNotEmpty() && (tab == 1 || showBack)) {
            val here = NativeLocation.last
            try {
                val res = NativeAPI.call("GET", "/riders/me/favorite/location" + if (here == null) "" else "?lat=${here.latitude}&lng=${here.longitude}")
                live = if (res.s("driverId") == id) res else json("availability" to "offline")
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
            delay(5000)
        }
    }
    fun add(driverId: String) {
        adding = driverId; error = ""
        scope.launch { try { NativeAPI.call("POST", "/riders/me/favorite", json("driverId" to driverId)); load() } catch (e: Exception) { error = e.userMessage() }; adding = "" }
    }
    fun scan() = nav.push { ScanFavoriteView() }
    Screen("Chauffeur favori", showBack) {
        ErrorText(error)
        val d = driver
        if (loading) LoadingBox() else if (d == null) {
            RpHero(Lucide.Heart, "Gardez votre chauffeur préféré", "Choisissez-le en commandant : il reçoit la course en premier.") { RpButton("Scanner son QR code", icon = Lucide.ScanLine) { scan() } }
            val list = recent
            if (list != null && list.isEmpty()) {
                RpTitle("Comment ça marche")
                RpBox {
                    RpStep("1", "Trouvez-le", "Scannez son QR code, ou choisissez-le après une course."); RpLine()
                    RpStep("2", "Commandez", "Il s’affiche en haut, avec son temps d’arrivée."); RpLine()
                    RpStep("3", "Il reçoit la course en premier", "S’il ne répond pas, un autre chauffeur arrive.")
                }
            } else if (list != null) {
                RpTitle("Vos derniers chauffeurs")
                RpBox {
                    list.forEachIndexed { i, r ->
                        if (i > 0) RpLine()
                        Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Avatar(r.s("name"), r.s("avatar"), 46)
                            RpText(r.s("name"), listOf(if (r.present("rating")) starNote(r.d("rating")) else "", isoFormat(r.s("lastAt"), "d MMMM"), if (r.i("rides") > 1) "${r.i("rides")} courses" else "").filter { it.isNotEmpty() }.joinToString(" · "), Modifier.weight(1f))
                            if (adding == r.s("id")) Spinner(Color.White, 22.dp) else RpRound(Lucide.Heart, "Ajouter ${r.s("name")} en favori") { add(r.s("id")) }
                        }
                    }
                }
            }
        } else {
            val v = d.o("vehicle")
            val state = if (live.isEmptyJson()) "" else live.s("availability", "offline")
            RpPanel {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Avatar(d.s("name"), d.s("avatar"), 74)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(d.s("name", "Votre chauffeur"), style = txt(20f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(listOf(if (d.present("rating")) starNote(d.d("rating")) else "", listOf(v.s("make"), v.s("model"), v.s("color")).filter { it.isNotEmpty() }.joinToString(" ")).filter { it.isNotEmpty() }.joinToString(" · "), style = txt(13f, color = Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        FavoriteState(state, if (live.present("etaMinutes")) live.i("etaMinutes") else null)
                    }
                    Icon(Lucide.Heart, null, tint = Color.White, modifier = Modifier.size(24.dp))
                }
                Row(Modifier.padding(vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    val rides = d.i("completedTogether")
                    for ((value, name) in listOf("$rides" to if (rides > 1) "courses ensemble" else "course ensemble", (if (d.present("yourRating")) "${d.i("yourRating")} ★" else "–") to "votre note")) Column(
                        Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.05f)).padding(vertical = 11.dp), horizontalAlignment = Alignment.CenterHorizontally,
                    ) { Text(value, style = txt(19f, FontWeight.Bold)); Text(name, style = txt(13f, color = Theme.muted)) }
                }
                RpButton("Commander avec ${d.s("name").substringBefore(" ").ifEmpty { "lui" }}", icon = Lucide.Car, enabled = state == "available") { nav.popToRoot(); RiderFlow.order(null, withFavorite = true) }
            }
            val p = live.o("position")
            if (live.s("status") == "online" && p.present("lat")) Box(Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(20.dp)).border(1.dp, frameLine, RoundedCornerShape(20.dp))) {
                FavoriteMap(p.d("lat"), p.d("lng"))
            }
            RpBox {
                RpLink(Lucide.CalendarDays, "Réserver pour plus tard", square = false) { RiderFlow.book(null) }; RpLine()
                RpLink(Lucide.ScanLine, "Changer de chauffeur favori", square = false) { scan() }; RpLine()
                RpLink(Lucide.Trash2, "Retirer des favoris", danger = true, square = false) { removing = true }
            }
        }
    }
    if (removing) ConfirmDialog("Retirer ce chauffeur de vos favoris ?", "Il en sera informé.", "Retirer", cancel = "Garder", onConfirm = {
        scope.launch { try { NativeAPI.call("DELETE", "/riders/me/favorite"); driver = null; load() } catch (e: Exception) { error = e.userMessage() } }
    }, onDismiss = { removing = false })
}

@Composable
private fun FavoriteMap(lat: Double, lng: Double) {
    val map = remember { arrayOfNulls<MapView>(1) }
    Box(Modifier.fillMaxSize()) {
        AndroidView({ context -> newMapView(context, lat, lng, 14.0).also { map[0] = it } }, Modifier.fillMaxSize(), update = {
            it.mapboxMap.setCamera(com.mapbox.maps.CameraOptions.Builder().center(com.mapbox.geojson.Point.fromLngLat(lng, lat)).build())
        })
        Box(Modifier.fillMaxSize().blockTouches())
        Box(Modifier.align(Alignment.Center).size(38.dp).clip(CircleShape).background(Color.White), contentAlignment = Alignment.Center) { Icon(Lucide.CarFront, "Chauffeur", tint = Color.Black, modifier = Modifier.size(21.dp)) }
    }
}

// MARK: Réservation

private fun firstSlot(): ZonedDateTime {
    val step = 300_000L
    val at = (System.currentTimeMillis() + 3_600_000 + step - 1) / step * step
    return java.time.Instant.ofEpochMilli(at).atZone(PARIS)
}

@Composable
fun TransportView() {
    var mode by remember { mutableStateOf("address") }
    var direction by remember { mutableStateOf("departure") }
    var search by remember { mutableStateOf("") }
    var board by remember { mutableStateOf<Json?>(null) }
    var boardError by remember { mutableStateOf(false) }
    var transport by remember { mutableStateOf<Json?>(null) }
    var pickup by remember { mutableStateOf<Place?>(null) }
    var dropoff by remember { mutableStateOf<Place?>(null) }
    var date by remember { mutableStateOf(firstSlot()) }
    var requests by remember { mutableStateOf(listOf<Json>()) }
    var listOpen by remember { mutableStateOf(false) }
    var price by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var info by remember { mutableStateOf("") }
    val tab = RiderFlow.tab.intValue
    suspend fun load() {
        try { requests = NativeAPI.call("GET", "/riders/me/scheduled-requests").a("requests").filter { it.s("kind") == "transport" && it.s("status") != "canceled" } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
    }
    OnSaved("/riders/me/scheduled-requests") { load() }
    LaunchedEffect(tab) {
        while (tab == 2) {
            try { val fresh = NativeAPI.call("GET", "/riders/me/transport-board?day=${LocalDate.now(PARIS)}"); if (!sameJson(board, fresh)) board = fresh; boardError = false } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { boardError = true }
            load(); delay(30_000)
        }
    }
    // « Plus tard » depuis Voyager : le trajet est déjà rempli.
    LaunchedEffect(tab, RiderFlow.later) {
        val trip = RiderFlow.later
        if (tab == 2 && trip != null) { pickup = trip.pickup; dropoff = trip.dropoff; mode = "address"; transport = null; RiderFlow.later = null }
    }
    fun choose(item: Json) {
        val flight = item.s("kind") == "flight"; val arrival = item.s("direction") == "arrival"
        val hub = if (flight) AIRPORT_PLACE else STATION_PLACE
        val at = parseIso(item.s("estimated").ifEmpty { item.s("scheduled") }) ?: return
        // Arrivée : 20 min pour sortir. Départ : 1 h 45 avant un vol, 40 min avant un train.
        // De 5 en 5 minutes, comme la roulette : plus tard à l'arrivée, plus tôt au départ.
        val wanted = at.time + (if (arrival) 20 else if (flight) -105 else -40) * 60_000L
        date = java.time.Instant.ofEpochMilli((if (arrival) wanted + 299_999 else wanted) / 300_000 * 300_000).atZone(PARIS)
        if (arrival) { pickup = hub; if (dropoff?.address == hub.address) dropoff = null } else { dropoff = hub; if (pickup?.address == hub.address) pickup = null }
        transport = item; error = ""; info = ""; mode = "address"
    }
    val words = search.trim().lowercase()
    val minute = System.currentTimeMillis() / 60_000
    val items = remember(board, mode, direction, words, minute) {
        (board?.a("items") ?: emptyList()).filter {
            it.s("kind") == mode && it.s("direction") == direction && it.s("status") !in listOf("completed", "cancelled") && (words.isEmpty() || "${it.s("number")} ${it.s("city")}".lowercase().contains(words)) &&
                (parseIso(it.s("estimated").ifEmpty { it.s("scheduled") })?.time ?: 0L) > minute * 60_000 // déjà parti : plus rien à réserver
        }.distinctBy { it.s("id") }
    }
    val flight = mode == "flight"
    LazyScreen("Réservation", action = { RpPill("${requests.size}", Lucide.CalendarDays) { listOpen = true } }) {
        item(key = "onglets") { RpSegment(listOf(Triple("address", "Adresse", Lucide.MapPin), Triple("flight", "Vol", Lucide.Plane), Triple("train", "Train", Lucide.TrainFront)), mode) { mode = it; search = "" } }
        if (mode == "address") item(key = "adresse") { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            transport?.let { t -> TransportCard(t, bottom = { RpButton(if (t.s("kind") == "flight") "Retirer ce vol" else "Retirer ce train", white = false, small = true) { transport = null } }) }
            RpRoute(pickup, dropoff, { pickup = it }, { dropoff = it }) { error = it }
            RpLabel("Jour")
            RpDays(date.toLocalDate()) { day -> date = day.atTime(date.toLocalTime()).atZone(PARIS) }
            RpLabel("Heure")
            RpHour(date.toLocalTime()) { date = date.toLocalDate().atTime(it).atZone(PARIS) }
            ErrorText(error); OkText(info)
            RpButton("Voir le prix") {
                info = ""
                if (pickup == null) error = "Il manque le départ. Dites-nous d’où vous partez."
                else if (dropoff == null) error = "Il manque l’arrivée. Dites-nous où vous allez."
                else if (date.toInstant().toEpochMilli() - System.currentTimeMillis() < 20 * 60_000) error = "C’est trop tôt. Réservez au moins 20 minutes à l’avance, ou partez tout de suite avec Voyager."
                else { error = ""; price = true }
            }
        } } else {
            item(key = "recherche") { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                RpSegment(listOf(Triple("departure", "Je pars", null), Triple("arrival", "J’arrive", null)), direction, soft = true) { direction = it }
                BasicTextField(search, { search = it }, Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(16.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(16.dp)).padding(16.dp),
                    singleLine = true, textStyle = txt(16f), cursorBrush = SolidColor(Color.White),
                    decorationBox = { inner -> if (search.isEmpty()) Text(if (flight) "Numéro de vol ou ville" else "Numéro de train ou ville", style = txt(16f, color = Theme.muted)); inner() })
                if (items.isEmpty()) RpBox { RpEmpty(if (board == null) (if (boardError) "Horaires indisponibles pour le moment." else "Chargement…") else if (flight) "Aucun vol pour le moment." else "Aucun train pour le moment.") }
            } }
            items(items, key = { it.s("id") }) { item -> TransportCard(item, bottom = { RpButton(if (flight) "Choisir ce vol" else "Choisir ce train") { choose(item) } }) }
        }
    }
    val p = pickup; val d = dropoff
    if (price && p != null && d != null) PriceSheet(p, d, upperFirst(formatDate(java.util.Date.from(date.toInstant()), "EEEE d MMMM 'à' HH:mm")), "Réserver", { price = false }) { vehicle, payment, total ->
        NativeAPI.call("POST", "/riders/me/scheduled-requests", json(
            "kind" to "transport", "pickupAddress" to p.address, "dropoffAddress" to d.address, "pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng),
            "transportType" to (transport?.s("kind", "flight") ?: "flight"), "transportNumber" to (transport?.s("number", "RESERVATION") ?: "RESERVATION"),
            "scheduledAt" to date.toInstant().toString(), "vehicleType" to vehicle, "paymentMethod" to payment, "estimatedPrice" to total,
        ))
        info = "C’est réservé. Vous serez prévenu dès qu’un chauffeur accepte."
        AppScope.launch { load() }
    }
    // Formulaire vidé une fois la réservation faite et la fenêtre fermée.
    LaunchedEffect(price, info) { if (!price && info.isNotEmpty()) { pickup = null; dropoff = null; transport = null; date = firstSlot() } }
    if (listOpen) ReservationsSheet(requests, { listOpen = false }) { load() }
}

/** Mes réservations à venir. */
@Composable
private fun ReservationsSheet(requests: List<Json>, onDismiss: () -> Unit, reload: suspend () -> Unit) {
    val scope = rememberCoroutineScope()
    var cancelId by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf("") }
    RpSheet("Mes réservations", onDismiss) {
        ErrorText(error)
        if (requests.isEmpty()) RpEmpty("Aucune réservation à venir.")
        for (item in requests) RpPanel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(upperFirst(isoFormat(item.s("scheduled_at"), "EEEE d MMMM, HH:mm")), style = txt(16f, FontWeight.Bold), modifier = Modifier.weight(1f))
                if (item.present("estimated_price")) Text(euro(item.d("estimated_price")), style = txt(16f, FontWeight.Bold))
            }
            Text(item.s("pickup_address"), style = txt(13.5f, color = Theme.muted), modifier = Modifier.padding(top = 8.dp))
            Text("→ ${item.s("dropoff_address")}", style = txt(13.5f, color = Theme.muted), modifier = Modifier.padding(top = 2.dp))
            val state = item.s("status")
            Text(when (state) { "confirmed" -> "Chauffeur trouvé"; "modified_pending" -> "Le chauffeur doit confirmer la modification"; else -> "En attente d’un chauffeur" } + if (item.b("recurring")) " · ${item.s("label", "Trajet récurrent")}" else "",
                style = txt(13.5f, FontWeight.SemiBold, if (state == "confirmed") Theme.ok else Theme.warning), modifier = Modifier.padding(top = 9.dp, bottom = 11.dp))
            RpSmall("Annuler", tint = Theme.danger) { cancelId = item.s("id") }
        }
    }
    cancelId?.let { id ->
        ConfirmDialog("Annuler cette réservation ?", null, "Annuler la réservation", cancel = "Garder", onConfirm = {
            error = ""
            scope.launch { try { NativeAPI.call("DELETE", "/riders/me/scheduled-requests", json("id" to id)) } catch (e: Exception) { error = e.userMessage() }; reload() }
        }, onDismiss = { cancelId = null })
    }
}

// MARK: Récurrents

private val WEEK = listOf(Triple(1, "L", "lundi"), Triple(2, "M", "mardi"), Triple(3, "M", "mercredi"), Triple(4, "J", "jeudi"), Triple(5, "V", "vendredi"), Triple(6, "S", "samedi"), Triple(0, "D", "dimanche"))
private fun tripIcon(label: String) = when (label) { "Travail" -> Lucide.Building2; "École" -> Lucide.Bookmark; "Loisirs" -> Lucide.Star; else -> Lucide.Repeat2 }
private fun tripDay(iso: String) = upperFirst(isoFormat(iso, "EEEE d 'à' HH:mm"))

@Composable
fun RecurringView() {
    val scope = rememberCoroutineScope()
    var trips by remember { mutableStateOf<List<Json>?>(null) }
    var adding by remember { mutableStateOf(false) }
    var openId by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val tab = RiderFlow.tab.intValue
    suspend fun load() {
        try { trips = NativeAPI.call("GET", "/riders/me/scheduled-requests").a("trips"); error = "" } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage(); if (trips == null) trips = emptyList() }
    }
    LaunchedEffect(tab) { if (tab == 3) load() }
    OnSaved("/riders/me/scheduled-requests") { load() }
    fun act(group: String, action: String, occurrence: String? = null) {
        if (busy) return
        busy = true; error = ""
        scope.launch {
            try {
                val body = json("groupId" to group, "action" to action)
                if (occurrence != null) body.put("occurrenceId", occurrence)
                trips = NativeAPI.call("PATCH", "/riders/me/scheduled-requests", body).a("trips")
                if (action == "delete") openId = null
            } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    val list = trips
    // Aucun trajet : les trois questions occupent tout l'onglet.
    if (list != null && list.isEmpty() && error.isEmpty()) {
        NewTripForm(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars)) { scope.launch { load() } }
        return
    }
    Screen("Trajets récurrents", showBack = false, action = if (list.isNullOrEmpty()) null else { { RpRound(Lucide.Plus, "Ajouter un trajet", white = true) { adding = true } } }) {
        if (list == null) LoadingBox() else {
            for (trip in list) {
                val paused = trip.b("paused"); val days = trip.optJSONArray("days"); val on = (0 until (days?.length() ?: 0)).map { days!!.optInt(it) }
                RpPanel {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(Modifier.weight(1f).alpha(if (paused) 0.5f else 1f).clickable { openId = trip.s("id") }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            RpIcon(tripIcon(trip.s("label"))); RpText(trip.s("label"), "${shortAddress(trip.s("pickup"))} → ${shortAddress(trip.s("dropoff"))}", Modifier.weight(1f))
                        }
                        RpSwitch(!paused, if (paused) "Reprendre ce trajet" else "Mettre en pause", enabled = !busy) { act(trip.s("id"), if (paused) "resume" else "pause") }
                    }
                    Row(Modifier.fillMaxWidth().padding(top = 13.dp).alpha(if (paused) 0.5f else 1f), verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                            for ((day, letter, _) in WEEK) Box(Modifier.size(28.dp).clip(CircleShape).background(if (day in on) Color.White else Color.White.copy(alpha = 0.05f)), contentAlignment = Alignment.Center) { Text(letter, style = txt(12.5f, FontWeight.Bold, if (day in on) Color.Black else Theme.faint)) }
                        }
                        Text(trip.s("time"), style = txt(20f, FontWeight.Bold))
                    }
                }
            }
            val next = list.filter { !it.b("paused") }.flatMap { t -> t.a("occurrences").filter { it.s("status") != "skipped" }.map { it.s("at") to t.s("label") } }.minByOrNull { parseIso(it.first)?.time ?: Long.MAX_VALUE }
            if (next != null) RpNote("Prochain : ${tripDay(next.first)}, ${next.second}", Lucide.Clock)
            ErrorText(error)
            RpButton("Ajouter un trajet", icon = Lucide.Plus, white = false) { adding = true }
        }
    }
    if (adding) FullSheet({ adding = false }, "Nouveau trajet") { NewTripForm(Modifier.fillMaxSize()) { adding = false; scope.launch { load() } } }
    val open = list?.firstOrNull { it.s("id") == openId }
    if (open != null) TripSheet(open, busy, error, ::act) { openId = null }
}

/** Un trajet ouvert : les courses des 7 prochains jours, à sauter ou à remettre. */
@Composable
private fun TripSheet(trip: Json, busy: Boolean, error: String, act: (String, String, String?) -> Unit, onDismiss: () -> Unit) {
    var asking by remember { mutableStateOf(false) }
    val id = trip.s("id"); val paused = trip.b("paused"); val rides = trip.a("occurrences")
    @Composable
    fun time(name: String, value: String) = Row(Modifier.padding(vertical = 14.dp)) { Text(name, style = txt(15.5f, FontWeight.Bold), modifier = Modifier.weight(1f)); Text(value, style = txt(17f, FontWeight.Bold)) }
    RpSheet(trip.s("label", "Trajet"), onDismiss) {
        RpBox {
            Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f)) { Text(trip.s("pickup"), style = txt(15.5f, FontWeight.Bold)); Text("→ ${trip.s("dropoff")}", style = txt(14f, color = Theme.muted)) }
                RpSwitch(!paused, if (paused) "Reprendre ce trajet" else "Mettre en pause", enabled = !busy) { act(id, if (paused) "resume" else "pause", null) }
            }
            RpLine(); time("Aller", trip.s("time"))
            if (trip.s("returnTime").isNotEmpty()) { RpLine(); time("Retour", trip.s("returnTime")) }
        }
        RpTitle("Les 7 prochains jours")
        RpBox {
            if (paused) RpEmpty("Ce trajet est en pause.") else if (rides.isEmpty()) RpEmpty("Aucune course prévue.") else rides.forEachIndexed { i, item ->
                if (i > 0) RpLine()
                val state = item.s("status"); val skipped = state == "skipped"
                Row(Modifier.padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    RpText(tripDay(item.s("at")), (if (state == "confirmed") "Chauffeur trouvé" else if (skipped) "Sautée" else "Prévue") + if (item.b("back")) " · retour" else "", Modifier.weight(1f), tint = if (state == "confirmed") Theme.ok else Theme.muted)
                    RpSmall(if (skipped) "Remettre" else "Sauter", enabled = !busy) { act(id, if (skipped) "unskip" else "skip", item.s("id")) }
                }
            }
        }
        ErrorText(error)
        RpButton("Supprimer ce trajet", white = false, tint = Theme.danger, enabled = !busy) { asking = true }
    }
    if (asking) ConfirmDialog("Supprimer ce trajet ?", "Ses prochaines courses seront annulées.", "Supprimer", cancel = "Garder", onConfirm = { act(id, "delete", null) }, onDismiss = { asking = false })
}

private val RECURRING_CLASSES = listOf(Triple("economy", "Go", Lucide.Car), Triple("comfort", "Comfort", Lucide.Star), Triple("pet", "Pet", Lucide.PawPrint), Triple("xl", "XL", Lucide.Users))

/** Nouveau trajet récurrent : une question par écran (quel trajet, quels jours, à quelle heure). */
@Composable
private fun NewTripForm(modifier: Modifier = Modifier, onSaved: () -> Unit) {
    var step by remember { mutableStateOf(0) }
    var pickup by remember { mutableStateOf<Place?>(null) }
    var dropoff by remember { mutableStateOf<Place?>(null) }
    // Gamme choisie, ou « favorite » pour le chauffeur favori.
    var choice by remember { mutableStateOf("economy") }
    var estimate by remember { mutableStateOf<Json?>(null) }
    var estimating by remember { mutableStateOf(false) }
    var retry by remember { mutableStateOf(0) }
    var days by remember { mutableStateOf(setOf<Int>()) }
    var time by remember { mutableStateOf(LocalTime.of(7, 30)) }
    var back by remember { mutableStateOf(false) }
    var backTime by remember { mutableStateOf(LocalTime.of(16, 30)) }
    // Roulette ouverte : « out », « back » ou aucune.
    var wheel by remember { mutableStateOf("out") }
    var paying by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val key = listOf(pickup, dropoff).joinToString(";") { if (it == null) "" else "${it.lat},${it.lng}" }
    val favorite = estimate?.o("favorite") ?: Json()
    val hasFavorite = favorite.s("id").isNotEmpty() && favorite.present("fare")
    val favoriteName = favorite.s("name", "Favori").substringBefore(" ")
    val chosenName = if (choice == "favorite") favoriteName else RECURRING_CLASSES.firstOrNull { it.first == choice }?.second ?: "Go"
    val price = estimate?.let { found -> (if (choice == "favorite") favorite.o("fare") else found.o("estimates").o(choice)).takeIf { it.present("total") }?.d("total") }
    LaunchedEffect(key, retry) {
        estimate = null
        val p = pickup; val d = dropoff
        if (p == null || d == null) { estimating = false; return@LaunchedEffect }
        estimating = true; error = ""
        try {
            val res = NativeAPI.call("POST", "/rides/estimate", json("pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng)))
            if (!res.present("estimates")) throw NativeError(res.s("error", "Prix indisponible. Réessayez."))
            estimate = res
            if (choice == "favorite" && (res.o("favorite").s("id").isEmpty() || !res.o("favorite").present("fare"))) choice = "economy"
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
        estimating = false
    }
    fun next() {
        when (step) {
            0 -> if (pickup == null) error = "Il manque le départ. Dites-nous d’où vous partez."
                else if (dropoff == null) error = "Il manque l’arrivée. Dites-nous où vous allez."
                else if (price == null) { if (!estimating) retry++ } else { error = ""; step = 1 }
            1 -> if (days.isEmpty()) error = "Il manque les jours. Choisissez au moins un jour." else { error = ""; step = 2 }
            else -> if (back && backTime <= time) error = "Le retour est trop tôt. Choisissez une heure après l’aller." else { error = ""; paying = true }
        }
    }
    @Composable
    fun hourRow(name: String, value: LocalTime, id: String, onChange: (LocalTime) -> Unit) {
        val open = wheel == id
        Row(Modifier.fillMaxWidth().height(62.dp).clickable { wheel = if (open) "" else id }, verticalAlignment = Alignment.CenterVertically) {
            Text(name, style = txt(17f), modifier = Modifier.weight(1f))
            Text(clockText(value), style = txt(19f, color = if (open) Color.White else Theme.muted))
        }
        if (open) Box(Modifier.padding(bottom = 14.dp)) { RpHour(value, onChange) }
    }
    Column(modifier.padding(horizontal = 16.dp).padding(top = 6.dp, bottom = 14.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            // Barre déjà passée : on y revient d'un appui.
            for (i in 0..2) Box(Modifier.weight(1f).clickable(enabled = i < step) { error = ""; step = i }.padding(vertical = 10.dp)) {
                Box(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(if (i <= step) Color.White else frameLine))
            }
        }
        Text(listOf("Quel trajet ?", "Quels jours ?", "À quelle heure ?")[step], style = txt(26f, FontWeight.SemiBold), modifier = Modifier.padding(top = 14.dp, bottom = 18.dp))
        androidx.compose.runtime.key(step) {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(bottom = 12.dp)) {
                when (step) {
                    0 -> Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        RpRoute(pickup, dropoff, { pickup = it }, { dropoff = it }) { error = it }
                        Row {
                            if (hasFavorite) TripCircle(favoriteName, choice == "favorite", { choice = "favorite" }) {
                                Box(Modifier.size(56.dp).border(if (choice == "favorite") 3.dp else 0.dp, if (choice == "favorite") Color.White else Color.Transparent, CircleShape)) { Avatar(favorite.s("name"), favorite.s("avatar"), 56) }
                                Box(Modifier.align(Alignment.BottomEnd).offset(3.dp, 3.dp).size(22.dp).clip(CircleShape).background(Color.Black), contentAlignment = Alignment.Center) { Icon(Lucide.Heart, null, tint = Color.White, modifier = Modifier.size(12.dp)) }
                            }
                            for ((id, name, icon) in RECURRING_CLASSES) TripCircle(name, choice == id, { choice = id }) {
                                Box(Modifier.size(56.dp).clip(CircleShape).background(if (choice == id) Color.White else Theme.card).border(1.dp, if (choice == id) Color.Transparent else frameLine, CircleShape), contentAlignment = Alignment.Center) {
                                    Icon(icon, null, tint = if (choice == id) Color.Black else Color.White, modifier = Modifier.size(22.dp))
                                }
                            }
                        }
                        if (price != null) Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("$chosenName · par course", style = txt(15f, color = Theme.muted), modifier = Modifier.weight(1f))
                            Text(euro(price), style = txt(21f, FontWeight.Bold))
                        } else if (estimating) Box(Modifier.fillMaxWidth().padding(vertical = 8.dp), contentAlignment = Alignment.Center) { Spinner(Color.White, 20.dp) }
                        val route = estimate?.o("route"); val p = pickup; val d = dropoff
                        if (route != null && p != null && d != null) androidx.compose.runtime.key(key) {
                            Box(Modifier.fillMaxWidth().height(210.dp).clip(RoundedCornerShape(22.dp)).border(1.dp, frameLine, RoundedCornerShape(22.dp))) {
                                val shown = remember { json("rideId" to key, "pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng)).also { it.put("routeGeometry", route.optJSONArray("geometry")) } }
                                OfferMiniMap(shown, Modifier.fillMaxSize(), still = true)
                                Text("${maxOf(1, Math.round(route.d("durationSeconds") / 60).toInt())} min · ${kmLabel(route.d("distanceMeters")).replace(".", ",")}", style = txt(14f, FontWeight.Bold),
                                    modifier = Modifier.align(Alignment.BottomStart).padding(12.dp).clip(RoundedCornerShape(14.dp)).background(Color.Black).padding(horizontal = 13.dp, vertical = 8.dp))
                            }
                        }
                    }
                    1 -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        for ((day, _, name) in WEEK) {
                            val on = day in days
                            Row(Modifier.fillMaxWidth().height(56.dp).clip(RoundedCornerShape(17.dp)).background(if (on) Color.White else Theme.card).border(1.dp, if (on) Color.Transparent else frameLine, RoundedCornerShape(17.dp))
                                .clickable { days = if (on) days - day else days + day; error = "" }.padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(upperFirst(name), style = txt(17f, if (on) FontWeight.SemiBold else FontWeight.Normal, if (on) Color.Black else Theme.muted), modifier = Modifier.weight(1f))
                                if (on) Icon(Lucide.Check, null, tint = Color.Black, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                    else -> Column {
                        RpLine(); hourRow("Départ", time, "out") { time = it }
                        RpLine()
                        Row(Modifier.fillMaxWidth().height(62.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Retour", style = txt(17f), modifier = Modifier.weight(1f))
                            RpSwitch(back, "Ajouter le retour") { back = !back; wheel = if (back) "back" else "out"; error = "" }
                        }
                        RpLine()
                        if (back) { hourRow("Départ du retour", backTime, "back") { backTime = it }; RpLine() }
                    }
                }
            }
        }
        ErrorText(error)
        RpButton(if (step == 2) "Confirmer" else "Continuer", Modifier.fillMaxWidth().padding(top = 8.dp)) { next() }
    }
    val p = pickup; val d = dropoff
    if (paying && p != null && d != null && price != null) RecurringPaySheet(price, days.size * (if (back) 2 else 1), { paying = false }) { payment ->
        val body = json(
            "kind" to "recurring", "label" to shortAddress(d.address).take(30), "localTime" to clockText(time), "pickupAddress" to p.address, "dropoffAddress" to d.address,
            "pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng),
            "vehicleType" to (if (choice == "favorite") favorite.s("vehicleType", "economy") else choice), "favorite" to (choice == "favorite"), "paymentMethod" to payment, "estimatedPrice" to price,
        )
        body.put("weekdays", org.json.JSONArray(days.toList()))
        if (back) body.put("returnTime", clockText(backTime))
        NativeAPI.call("POST", "/riders/me/scheduled-requests", body)
        paying = false
        onSaved()
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.TripCircle(name: String, on: Boolean, onClick: () -> Unit, mark: @Composable androidx.compose.foundation.layout.BoxScope.() -> Unit) = Column(
    Modifier.weight(1f).clickable(onClick = onClick), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(7.dp),
) {
    Box(content = mark)
    Text(name, style = txt(13f, FontWeight.Medium, if (on) Color.White else Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** Dernier geste du trajet récurrent : espèces ou carte. */
@Composable
private fun RecurringPaySheet(total: Double, rides: Int, onDismiss: () -> Unit, onConfirm: suspend (String) -> Unit) {
    var payment by remember { mutableStateOf("cash") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    RpSheet("Paiement", onDismiss) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("$rides course${if (rides > 1) "s" else ""} par semaine", style = txt(15f, color = Theme.muted), modifier = Modifier.weight(1f))
            Text("${euro(total)} la course", style = txt(19f, FontWeight.Bold))
        }
        RpSegment(listOf(Triple("cash", "Espèces", Lucide.Banknote), Triple("card", "Carte", Lucide.CreditCard)), payment) { payment = it }
        Text(if (payment == "card") "Prix estimé aujourd’hui. Votre carte est vérifiée 10 minutes avant le départ." else "Prix estimé aujourd’hui. Vous payez le chauffeur à la fin de la course.", style = txt(13f, color = Theme.muted))
        ErrorText(error)
        RpButton("Enregistrer ce trajet", busy = busy) {
            busy = true; error = ""
            AppScope.launch { try { onConfirm(payment) } catch (e: Exception) { error = e.userMessage() }; busy = false }
        }
    }
}
