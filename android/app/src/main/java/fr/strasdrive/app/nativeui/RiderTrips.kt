package fr.strasdrive.app.nativeui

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

/** Voyager au repos : grand bouton blanc, quatre raccourcis et dernier trajet. */
@Composable
fun VoyagerPanel(places: Json, busy: Boolean, error: String, onSearch: () -> Unit, onGo: (Place) -> Unit, onSet: (String) -> Unit) = Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Theme.bg).border(1.dp, frameLine, RoundedCornerShape(24.dp)).blockTouches().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
) {
    @Composable
    fun spot(name: String, detail: String, icon: ImageVector, modifier: Modifier, onClick: () -> Unit) = Column(
        modifier.clip(RoundedCornerShape(18.dp)).background(Brush.linearGradient(listOf(rgb(0x1F1F23), rgb(0x141416)))).border(1.dp, frameLine, RoundedCornerShape(18.dp)).clickable(enabled = !busy, onClick = onClick).padding(horizontal = 9.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.padding(bottom = 6.dp).size(21.dp))
        Text(name, style = txt(13.5f, FontWeight.Bold), maxLines = 1, softWrap = false)
        Text(detail, style = txt(12f, color = Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    @Composable
    fun saved(key: String, name: String, icon: ImageVector, modifier: Modifier) {
        val place = placeOf(places.o(key))
        spot(name, place?.let { shortAddress(it.address) } ?: "Ajouter", icon, modifier) { if (place != null) onGo(place) else onSet(key) }
    }
    Row(Modifier.fillMaxWidth().heightIn(min = 58.dp).clip(CircleShape).background(Color.White).clickable(onClick = onSearch), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp, Alignment.CenterHorizontally)) {
        Icon(Lucide.Search, null, tint = Color.Black, modifier = Modifier.size(21.dp)); Text("Où allez-vous ?", style = txt(17f, FontWeight.Bold, Color.Black))
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        saved("home", "Maison", Lucide.House, Modifier.weight(1f))
        saved("work", "Travail", Lucide.Building2, Modifier.weight(1f))
        spot("Gare", "Centrale", Lucide.TrainFront, Modifier.weight(1f)) { onGo(STATION_PLACE) }
        spot("Aéroport", "Entzheim", Lucide.Plane, Modifier.weight(1f)) { onGo(AIRPORT_PLACE) }
    }
    val last = placeOf(places.o("last"))
    if (busy) Row(Modifier.heightIn(min = 46.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Spinner(Color.White, 18.dp); Text("Calcul de votre trajet…", style = txt(14f, color = Theme.muted)) }
    else if (last != null) Row(Modifier.fillMaxWidth().clickable { onGo(last) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        RpIcon(Lucide.Clock)
        RpText(shortAddress(last.address), "Dernier trajet", Modifier.weight(1f))
        if (places.o("last").d("total") > 0) Text(euro(places.o("last").d("total")), style = txt(13f, color = Theme.muted))
    }
    ErrorText(error)
}

/** Affiché seulement quand personne ne peut venir : le passager ne voit rien des chauffeurs. */
@Composable
fun NoDriverBadge(availability: Json, modifier: Modifier = Modifier) {
    if (availability.isEmptyJson() || availability.keys().asSequence().any { availability.o(it).i("count") > 0 }) return
    Row(
        modifier.clip(CircleShape).background(Color.Black.copy(alpha = 0.85f)).border(1.dp, frameLine, CircleShape).padding(horizontal = 15.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(Theme.muted))
        Text("Aucun chauffeur disponible pour le moment", style = txt(13.5f, FontWeight.SemiBold))
    }
}

/** Page pleine : départ, arrivée, adresses enregistrées, récentes, ou un point sur la carte. */
@Composable
fun TripPage(b: BookingState, places: Json, setting: String, onPlaces: (Json) -> Unit, onDismiss: () -> Unit, onReady: () -> Unit) {
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(setting.ifEmpty { null }) }
    var picking by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { if (b.pickup == null) riderHere()?.let { if (b.pickup == null) { b.here = it; b.hereAt = System.currentTimeMillis(); b.pickup = it } } }
    // Départ et arrivée connus : on passe au choix du véhicule, seulement après une action du client.
    val opened = remember { "${b.pickup}|${b.dropoff}" }
    LaunchedEffect(b.pickup, b.dropoff) { if (b.pickup != null && b.dropoff != null && "${b.pickup}|${b.dropoff}" != opened) { onDismiss(); onReady() } }
    @Composable
    fun savedRow(key: String, name: String, icon: ImageVector) {
        val place = placeOf(places.o(key))
        Row(Modifier.fillMaxWidth().padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.weight(1f).clickable { if (place != null) b.dropoff = place else saving = key }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                RpIcon(icon); RpText(name, place?.address ?: "", Modifier.weight(1f))
            }
            RpSmall(if (place == null) "Ajouter" else "Changer") { saving = key }
        }
    }
    FullSheet(onDismiss) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            RpRound(Lucide.ChevronLeft, "Retour", onClick = onDismiss)
            Text("Votre trajet", style = txt(24f, FontWeight.Bold), modifier = Modifier.weight(1f), maxLines = 1)
            RpPill("Plus tard", Lucide.Clock) { val trip = RiderFlow.Trip(b.pickup, b.dropoff); onDismiss(); RiderFlow.book(trip) }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            RpRoute(b.pickup, b.dropoff, { b.pickup = it }, { b.dropoff = it }) { error = it }
            ErrorText(error)
            RpBox { savedRow("home", "Maison", Lucide.House); RpLine(); savedRow("work", "Travail", Lucide.Building2) }
            val recent = places.a("recent")
            if (recent.isNotEmpty()) {
                RpTitle("Récents")
                RpBox { recent.forEachIndexed { i, item -> if (i > 0) RpLine(); RpLink(Lucide.Clock, shortAddress(item.s("address")), item.s("address").substringAfter(",", "").trim()) { placeOf(item)?.let { b.dropoff = it } } } }
            }
            RpButton("Choisir sur la carte", icon = Lucide.MapPin, white = false) { picking = true }
        }
    }
    saving?.let { key ->
        PlaceSearchSheet(if (key == "home") "Adresse de la maison" else "Adresse du travail", { saving = null }) { place ->
            error = ""
            scope.launch { try { onPlaces(NativeAPI.call("POST", "/riders/me/places", json("key" to key, "place" to place.payload))); b.dropoff = place } catch (e: Exception) { error = e.userMessage() } }
        }
    }
    if (picking) MapPickSheet({ picking = false }) { b.dropoff = it }
}

/** La carte bouge sous l'épingle : l'arrivée est au centre. */
@Composable
private fun MapPickSheet(onDismiss: () -> Unit, onPick: (Place) -> Unit) {
    val scope = rememberCoroutineScope()
    var map by remember { mutableStateOf<MapView?>(null) }
    var busy by remember { mutableStateOf(false) }
    FullSheet(onDismiss, "Où allez-vous ?") {
        Box(Modifier.fillMaxSize()) {
            AndroidView({ context -> val here = NativeLocation.last; newMapView(context, here?.latitude ?: 48.5734, here?.longitude ?: 7.7521, 15.0).also { map = it } }, Modifier.fillMaxSize())
            Icon(Lucide.MapPin, null, tint = Color.White, modifier = Modifier.align(Alignment.Center).offset(y = (-20).dp).size(42.dp))
            RpButton("Aller ici", Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(16.dp), busy = busy, enabled = map != null) {
                val center = map?.mapboxMap?.cameraState?.center ?: return@RpButton
                busy = true
                scope.launch {
                    var address = "Point sur la carte"
                    try { NativeAPI.call("GET", "/geo/search?reverse=1&lat=${center.latitude()}&lng=${center.longitude()}").a("results").firstOrNull()?.let { address = it.s("address", address) } } catch (_: Exception) { }
                    busy = false; onDismiss(); onPick(Place(address, address, center.latitude(), center.longitude()))
                }
            }
        }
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
            try { board = NativeAPI.call("GET", "/riders/me/transport-board?day=${LocalDate.now(PARIS)}"); boardError = false } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { boardError = true }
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
        date = at.toInstant().atZone(PARIS).plusMinutes(if (arrival) 20 else if (flight) -105 else -40)
        if (arrival) { pickup = hub; if (dropoff?.address == hub.address) dropoff = null } else { dropoff = hub; if (pickup?.address == hub.address) pickup = null }
        transport = item; error = ""; info = ""; mode = "address"
    }
    Column(Modifier.fillMaxSize()) {
        Screen("Réservation", showBack = false, action = { RpPill("${requests.size}", Lucide.CalendarDays) { listOpen = true } }) {
            RpSegment(listOf(Triple("address", "Adresse", Lucide.MapPin), Triple("flight", "Vol", Lucide.Plane), Triple("train", "Train", Lucide.TrainFront)), mode) { mode = it; search = "" }
            if (mode == "address") {
                transport?.let { t ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(if (t.s("kind") == "flight") Lucide.Plane else Lucide.TrainFront, null, tint = Color.White, modifier = Modifier.size(18.dp))
                        Text("${t.s("number")} · ${t.s("city", "Strasbourg")} · ${isoFormat(t.s("estimated").ifEmpty { t.s("scheduled") }, "HH:mm")}", style = txt(14f, color = Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        RpSmall("Retirer") { transport = null }
                    }
                }
                RpRoute(pickup, dropoff, { pickup = it }, { dropoff = it }) { error = it }
                RpTitle("Quel jour ?")
                val setDay = { day: LocalDate -> date = day.atTime(date.toLocalTime()).atZone(PARIS) }
                RpDays(date.toLocalDate(), setDay)
                val far = date.toLocalDate() > LocalDate.now(PARIS).plusDays(13)
                RpBox { RpLink(Lucide.CalendarDays, if (far) upperFirst(formatDate(java.util.Date.from(date.toInstant()), "EEEE d MMMM")) else "Une date plus loin", square = false) { pickDay(date.toLocalDate(), setDay) } }
                RpTitle("À quelle heure ?")
                RpHour(date.toLocalTime()) { date = date.toLocalDate().atTime(it).atZone(PARIS) }
                ErrorText(error); OkText(info)
                RpButton("Voir le prix") {
                    info = ""
                    if (pickup == null || dropoff == null) error = "Choisissez le départ et l’arrivée."
                    else if (date.toInstant().toEpochMilli() - System.currentTimeMillis() < 20 * 60_000) error = "Réservez au moins 20 minutes à l’avance. Pour partir tout de suite, utilisez Voyager."
                    else { error = ""; price = true }
                }
            } else {
                val flight = mode == "flight"
                RpSegment(listOf(Triple("departure", "Je pars", null), Triple("arrival", "J’arrive", null)), direction, soft = true) { direction = it }
                BasicTextField(search, { search = it }, Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(16.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(16.dp)).padding(16.dp),
                    singleLine = true, textStyle = txt(16f), cursorBrush = SolidColor(Color.White),
                    decorationBox = { inner -> if (search.isEmpty()) Text(if (flight) "Numéro de vol ou ville" else "Numéro de train ou ville", style = txt(16f, color = Theme.muted)); inner() })
                val words = search.trim().lowercase()
                val items = (board?.a("items") ?: emptyList()).filter { it.s("kind") == mode && it.s("direction") == direction && it.s("status") !in listOf("completed", "cancelled") && (words.isEmpty() || "${it.s("number")} ${it.s("city")}".lowercase().contains(words)) }
                RpTitle(if (direction == "departure") "Prochains départs" else "Prochaines arrivées")
                RpBox {
                    if (items.isEmpty()) RpEmpty(if (board == null) (if (boardError) "Horaires indisponibles pour le moment." else "Chargement…") else if (flight) "Aucun vol pour le moment." else "Aucun train pour le moment.")
                    items.forEachIndexed { i, item ->
                        if (i > 0) RpLine()
                        Row(Modifier.fillMaxWidth().padding(vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text(isoFormat(item.s("scheduled"), "HH:mm"), style = txt(17f, FontWeight.Bold), modifier = Modifier.width(54.dp))
                            RpText(item.s("city", "Strasbourg"), listOf(item.s("number"), if (item.s("platform").isEmpty()) "" else "Voie ${item.s("platform")}", item.s("statusText")).filter { it.isNotEmpty() }.joinToString(" · "), Modifier.weight(1f), tint = if (item.s("status") == "delayed") Theme.warning else Theme.muted)
                            RpSmall("Choisir", white = true) { choose(item) }
                        }
                    }
                }
                RpNote(if (flight) "L’adresse de l’aéroport et l’heure se remplissent toutes seules." else "L’adresse de la gare et l’heure se remplissent toutes seules.", Lucide.Clock)
            }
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
    Screen("Trajets récurrents", showBack = false, action = if (list.isNullOrEmpty()) null else { { RpRound(Lucide.Plus, "Ajouter un trajet", white = true) { adding = true } } }) {
        if (list == null) LoadingBox() else if (list.isEmpty() && error.isEmpty()) NewTripForm { scope.launch { load() } } else {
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
    if (adding) RpSheet("Nouveau trajet", { adding = false }) { NewTripForm { adding = false; scope.launch { load() } } }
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

/** Nouveau trajet récurrent : trajet, jours, heure et retour. */
@Composable
private fun NewTripForm(onSaved: () -> Unit) {
    var label by remember { mutableStateOf("Travail") }
    var pickup by remember { mutableStateOf<Place?>(null) }
    var dropoff by remember { mutableStateOf<Place?>(null) }
    var days by remember { mutableStateOf(setOf(1, 2, 4, 5)) }
    var time by remember { mutableStateOf(LocalTime.of(7, 30)) }
    var back by remember { mutableStateOf(false) }
    var backTime by remember { mutableStateOf(LocalTime.of(18, 0)) }
    var price by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val rides = days.size * (if (back) 2 else 1)
    val count = "$rides course${if (rides > 1) "s" else ""}"
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        RpSegment(listOf("Travail", "École", "Loisirs", "Autre").map { Triple(it, it, null) }, label) { label = it }
        RpRoute(pickup, dropoff, { pickup = it }, { dropoff = it }) { error = it }
        RpTitle("Quels jours ?")
        Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            for ((day, letter, _) in WEEK) {
                val on = day in days
                Box(Modifier.weight(1f).height(48.dp).clip(RoundedCornerShape(15.dp)).background(if (on) Color.White else Theme.card).border(1.dp, if (on) Color.Transparent else frameLine, RoundedCornerShape(15.dp)).clickable { days = if (on) days - day else days + day }, contentAlignment = Alignment.Center) {
                    Text(letter, style = txt(16f, FontWeight.Bold, if (on) Color.Black else Theme.muted), textAlign = TextAlign.Center)
                }
            }
        }
        RpTitle("À quelle heure ?")
        RpHour(time) { time = it }
        RpBox {
            Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Lucide.Repeat2, null, tint = Color.White, modifier = Modifier.size(20.dp))
                RpText("Ajouter le retour", "Même trajet dans l’autre sens", Modifier.weight(1f))
                if (back) RpSmall(clockText(backTime)) { pickTime(backTime) { backTime = it } }
                RpSwitch(back, "Ajouter le retour") { back = !back }
            }
        }
        RpNote("${days.size} jour${if (days.size > 1) "s" else ""} par semaine · $count", Lucide.Repeat2)
        ErrorText(error)
        RpButton("Voir le prix") {
            error = if (pickup == null || dropoff == null) "Choisissez le départ et l’arrivée." else if (days.isEmpty()) "Choisissez au moins un jour." else if (back && backTime <= time) "L’heure du retour doit être après celle de l’aller." else ""
            if (error.isEmpty()) price = true
        }
    }
    val p = pickup; val d = dropoff
    if (price && p != null && d != null) PriceSheet(p, d, "Prix d’une course. $count par semaine, vous pouvez arrêter quand vous voulez.", "Enregistrer ce trajet", { price = false }) { vehicle, payment, total ->
        val body = json(
            "kind" to "recurring", "label" to label, "localTime" to clockText(time), "pickupAddress" to p.address, "dropoffAddress" to d.address,
            "pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng), "vehicleType" to vehicle, "paymentMethod" to payment, "estimatedPrice" to total,
        )
        body.put("weekdays", org.json.JSONArray(days.toList()))
        if (back) body.put("returnTime", clockText(backTime))
        NativeAPI.call("POST", "/riders/me/scheduled-requests", body)
        onSaved()
    }
}
