package fr.strasdrive.app.nativeui

import androidx.compose.ui.geometry.Offset
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mapbox.geojson.Point
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Date
import java.util.Locale

// Accueil passager : copie de /dashboard du site (carte plein écran + volet « Où allez-vous ? »,
// recherche du chauffeur, course en cours, fin de course avec note).

private val panelBg = rgb(0x000000)
private val inputBg = rgb(0x1A1A1D)
private val inputLine = Color.White.copy(alpha = 0.12f)
private val accentIcon = rgb(0xFFFFFF)
private val slate = rgb(0xA4A9B4)
private val chipBg = rgb(0x242428)

private val VEHICLES = listOf(
    Triple("economy", "Go", "Des courses au quotidien à prix avantageux"),
    Triple("comfort", "Comfort", "Voitures récentes, plus d’espace pour les jambes"),
    Triple("pet", "Pet", "Voyagez sereinement avec votre animal de compagnie"),
    Triple("xl", "XL", "Jusqu’à 8 passagers"),
)

private val CANCEL_REASONS = listOf(
    "Le chauffeur met trop de temps",
    "Réservation faite par erreur",
    "Mes plans ont changé",
    "J’ai trouvé un autre moyen de transport",
)

private fun vehicleLabel(type: String) = VEHICLES.firstOrNull { it.first == type }?.second ?: type

private fun paymentLabel(method: String) = when (method) {
    "cash" -> "espèces"; "card" -> "carte"; else -> "portefeuille"
}

private fun clock(secondsFromNow: Double): String = formatDate(Date(System.currentTimeMillis() + (secondsFromNow * 1000).toLong()), "HH:mm")

private fun routeQuality(route: Json): String = when {
    route.b("approximate") -> "Itinéraire approximatif"
    route.s("source") == "mapbox" || route.s("source") == "google" -> "Trafic en temps réel"
    else -> "Itinéraire calculé"
}

private fun durationShort(seconds: Double): String {
    val m = Math.round(seconds / 60).toInt()
    return if (m < 60) "${maxOf(1, m)} min" else "${m / 60} h ${String.format(Locale.FRANCE, "%02d", m % 60)}"
}

private fun geometry(arr: org.json.JSONArray?): List<Point> {
    if (arr == null) return emptyList()
    val out = ArrayList<Point>(arr.length())
    for (i in 0 until arr.length()) {
        val p = arr.optJSONArray(i) ?: continue
        if (p.length() >= 2) out.add(Point.fromLngLat(p.optDouble(0), p.optDouble(1)))
    }
    return out
}

@Composable
fun RiderHomeView(model: RiderModel) {
    val ride = model.ride
    val done = model.completed
    val availability = remember { mutableStateOf(Json()) }
    var seen by remember { mutableStateOf(false) }
    val booking = remember { BookingState() }
    var cancelOpen by remember { mutableStateOf(false) }
    var chatOpen by remember { mutableStateOf(false) }

    // Un chauffeur peut-il venir ? (toutes les 10 s, comme le site).
    val pickup = booking.pickup
    LaunchedEffect(ride == null, pickup?.lat, pickup?.lng) {
        if (ride != null || pickup == null) { availability.value = Json(); seen = false; return@LaunchedEffect }
        while (isActive) {
            try {
                val res = NativeAPI.call("GET", "/drivers/nearby?lat=${pickup.lat}&lng=${pickup.lng}")
                availability.value = res.o("availability"); seen = true
            } catch (_: Exception) { }
            delay(10_000)
        }
    }

    val pins = mutableListOf<MapPin>()
    var route = emptyList<Point>()
    if (ride != null) {
        val p = ride.o("pickup"); val d = ride.o("dropoff"); val loc = ride.o("driver").o("location")
        if (p.present("lat")) pins.add(MapPin("Départ", p.d("lat"), p.d("lng"), kind = PinKind.PICKUP))
        if (d.present("lat")) pins.add(MapPin("Arrivée", d.d("lat"), d.d("lng"), kind = PinKind.DROPOFF))
        if (loc.present("lat")) pins.add(MapPin("Chauffeur", loc.d("lat"), loc.d("lng"), kind = PinKind.CAR))
        route = geometry(ride.o("liveRoute").optJSONArray("geometry")).ifEmpty {
            if (ride.s("status") == "in_progress" || ride.s("status") == "searching") geometry(ride.o("route").optJSONArray("geometry")) else emptyList()
        }
    } else {
        booking.pickup?.let { pins.add(MapPin("Départ", it.lat, it.lng, kind = PinKind.PICKUP)) }
        booking.dropoff?.let { pins.add(MapPin("Arrivée", it.lat, it.lng, kind = PinKind.DROPOFF)) }
        route = geometry(booking.estimate?.o("route")?.optJSONArray("geometry"))
    }

    Box(Modifier.fillMaxSize().background(Theme.bg)) {
        val choosing = ride == null && booking.estimate != null
        MapPane(pins, Modifier.fillMaxSize(), route = route, bottomPad = if (choosing) minOf(460.0, LocalConfiguration.current.screenHeightDp * 0.55) else 260.0, topPad = if (route.isEmpty()) 0.0 else 80.0, showsPerson = !choosing && ride?.s("status") != "in_progress")
        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 22.dp)
                .heightIn(max = 560.dp),
        ) {
            when {
                ride == null && !model.loaded -> RiderPanel { Skeleton(22.dp, 0.55f); Gap(12); Skeleton(46.dp); Gap(10); Skeleton(46.dp) }
                ride == null -> BookingPanel(model, booking, availability.value)
                ride.s("status") == "searching" -> SearchingPanel { cancelOpen = true }
                else -> ActivePanel(model, ride, onCancel = { cancelOpen = true }, onChat = { chatOpen = true; model.unread = 0; model.lastMessage = null })
            }
        }
        Box(Modifier.align(Alignment.TopCenter).fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).padding(horizontal = 12.dp, vertical = 8.dp)) {
            if (ride != null) {
                TripCard(ride.o("pickup").s("address"), ride.o("dropoff").s("address"))
            } else if (model.loaded && booking.estimate != null && !booking.estimating) {
                TripCard(booking.pickup?.address ?: "Départ", booking.dropoff?.address ?: "Destination", onPickup = { booking.picking = "pickup" }, onDropoff = { booking.picking = "dropoff" }) {
                    booking.dropoff = null; booking.estimate = null; booking.favoriteSelected = false
                }
            } else if (model.loaded && seen) NoDriverBadge(availability.value, Modifier.align(Alignment.Center))
        }
        if (ride != null && !chatOpen) MessageAlert(model, ride) { chatOpen = true; model.unread = 0; model.lastMessage = null }
    }
    LaunchedEffect(chatOpen) { model.chatOpen = chatOpen }
    if (chatOpen && ride != null) ChatSheet(ride.s("id"), "rider") { chatOpen = false }
    if (cancelOpen && ride != null) CancelSheet(model, ride) { cancelOpen = false }
    if (done != null) CompletedSheet(done) { model.completed = null }
}

class BookingState {
    var pickup by mutableStateOf<Place?>(null)
    var dropoff by mutableStateOf<Place?>(null)
    /** Départ rempli tout seul avec la position du client, et l'heure de la mesure. Un départ choisi à la main n'y touche pas. */
    var here: Place? = null
    var hereAt = 0L
    val followsMe get() = pickup.let { it != null && it.lat == here?.lat && it.lng == here?.lng }
    var estimate by mutableStateOf<Json?>(null)
    var estimating by mutableStateOf(false)
    var vehicle by mutableStateOf("economy")
    var payment by mutableStateOf("card")
    var favoriteSelected by mutableStateOf(false)
    /** Adresse en cours de modification : « pickup » ou « dropoff ». */
    var picking by mutableStateOf<String?>(null)
}

/** Volet du bas. Le pied (paiement, réserver) reste visible ; au-delà de la hauteur permise, seul le haut défile. */
@Composable
private fun RiderPanel(inset: androidx.compose.ui.unit.Dp = 20.dp, footer: (@Composable ColumnScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(panelBg)
            .border(1.dp, rgb(0x2F2F33), RoundedCornerShape(22.dp)).blockTouches(),
    ) {
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(inset), content = content)
        if (footer != null) Column(Modifier.fillMaxWidth().padding(start = inset, end = inset, bottom = inset), content = footer)
    }
}

/** Départ et arrivée, en haut de la carte pendant le choix du véhicule et la recherche. */
@Composable
private fun TripCard(pickup: String, dropoff: String, onPickup: (() -> Unit)? = null, onDropoff: (() -> Unit)? = null, onClose: (() -> Unit)? = null) {
    @Composable
    fun line(color: Color, round: Boolean, text: String, action: (() -> Unit)?) = Row(
        Modifier.fillMaxWidth().heightIn(min = 32.dp).then(if (action != null) Modifier.clickable(onClick = action) else Modifier),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(9.dp).clip(if (round) CircleShape else RoundedCornerShape(2.dp)).background(color))
        Text(text, style = txt(14.5f), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(panelBg).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).blockTouches()
            .padding(start = 14.dp, end = if (onClose == null) 14.dp else 8.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f)) { line(Theme.ok, true, pickup, onPickup); line(Theme.danger, false, dropoff, onDropoff) }
        if (onClose != null) CloseCircle(onClose)
    }
}

@Composable
private fun Skeleton(h: androidx.compose.ui.unit.Dp, width: Float = 1f) {
    val t = rememberInfiniteTransition(label = "sk")
    val a by t.animateFloat(0.05f, 0.12f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "a")
    Box(Modifier.fillMaxWidth(width).height(h).clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = a)))
}

@Composable
private fun BookingPanel(model: RiderModel, b: BookingState, availability: Json) {
    val scope = rememberCoroutineScope()
    var payOpen by remember { mutableStateOf(false) }
    var locating by remember { mutableStateOf(false) }
    var booking by remember { mutableStateOf(false) }
    /** Départ relu par le client quand le GPS ne répond pas. */
    var confirmed by remember { mutableStateOf<Place?>(null) }
    var error by remember { mutableStateOf("") }
    var places by remember { mutableStateOf(Json()) }
    var planning by remember { mutableStateOf(false) }
    var setting by remember { mutableStateOf("") }

    fun estimate() {
        val p = b.pickup; val d = b.dropoff
        if (p == null || d == null) { b.estimate = null; return }
        b.estimating = true; error = ""
        scope.launch {
            try {
                val res = NativeAPI.call("POST", "/rides/estimate", json("pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng)))
                if (res.present("estimates")) {
                    b.estimate = res
                    val free = res.o("favorite").s("status") == "available" && res.o("favorite").present("fare")
                    if (!free) b.favoriteSelected = false else if (RiderFlow.favorite) b.favoriteSelected = true
                    RiderFlow.favorite = false
                    if (!res.o("estimates").present(b.vehicle)) VEHICLES.firstOrNull { res.o("estimates").present(it.first) }?.let { b.vehicle = it.first }
                } else { b.estimate = null; error = res.s("error", "Impossible d’estimer le tarif — réessayez dans un instant") }
            } catch (e: Exception) { b.estimate = null; error = e.userMessage() }
            b.estimating = false
        }
    }

    suspend fun startFrom(here: android.location.Location) {
        var address = "Position actuelle"
        try {
            NativeAPI.call("GET", "/geo/search?reverse=1&lat=${here.latitude}&lng=${here.longitude}").a("results").firstOrNull()?.let { address = it.s("address", address) }
        } catch (_: Exception) { }
        val place = Place(address, address, here.latitude, here.longitude)
        b.here = place; b.hereAt = System.currentTimeMillis(); b.pickup = place
        estimate()
    }

    /** Le départ est-il toujours là où se trouve le client ? Sinon il est corrigé et le prix recalculé. null : pas de GPS. */
    suspend fun checkHere(): Boolean? {
        val old = b.pickup ?: return null
        val here = NativeLocation.here() ?: return null
        if (!b.followsMe) return true
        val out = FloatArray(1)
        android.location.Location.distanceBetween(here.latitude, here.longitude, old.lat, old.lng, out)
        if (out[0] <= maxOf(150f, here.accuracy * 2)) { b.hereAt = System.currentTimeMillis(); return true }
        startFrom(here)
        return false
    }

    fun locate() {
        locating = true
        scope.launch {
            val here = NativeLocation.here()
            if (here == null) { locating = false; if (b.dropoff != null) { setting = ""; planning = true }; return@launch }
            startFrom(here)
            locating = false
        }
    }

    // Départ = position actuelle au premier affichage.
    LaunchedEffect(Unit) { if (b.pickup == null) locate() }
    // App rouverte ailleurs : le départ suit le client au lieu de rester à l'ancien endroit.
    DisposableEffect(Unit) {
        val life = Host.activity?.lifecycle
        val watch = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME && b.followsMe && System.currentTimeMillis() - b.hereAt > 60_000) scope.launch { checkHere() }
        }
        life?.addObserver(watch)
        onDispose { life?.removeObserver(watch) }
    }
    // Retour sur Voyager depuis un autre onglet : trajet à refaire, ou commande avec le chauffeur favori.
    val tab = RiderFlow.tab.intValue
    LaunchedEffect(tab) {
        if (tab != 0) return@LaunchedEffect
        val trip = RiderFlow.again
        if (trip != null) {
            RiderFlow.again = null
            if (trip.pickup != null) b.pickup = trip.pickup
            b.dropoff = trip.dropoff; estimate()
        } else if (RiderFlow.favorite && b.estimate == null) { setting = ""; planning = true }
        try { places = NativeAPI.call("GET", "/riders/me/places") } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
    }
    // Libre, en course ou hors ligne : l'état du favori suit pendant que le client choisit.
    val favoriteId = b.estimate?.o("favorite")?.s("id") ?: ""
    LaunchedEffect(favoriteId) {
        while (favoriteId.isNotEmpty()) {
            delay(8000)
            val p = b.pickup ?: continue
            try {
                val live = NativeAPI.call("GET", "/riders/me/favorite/location?lat=${p.lat}&lng=${p.lng}")
                val now = b.estimate ?: continue
                if (live.s("driverId") != favoriteId || now.o("favorite").s("id") != favoriteId) continue
                var f = now.o("favorite").with("status", live.s("availability", "offline"))
                if (live.present("etaMinutes")) f = f.with("etaMinutes", live.i("etaMinutes"))
                b.estimate = now.with("favorite", f)
                if (f.s("status") != "available") b.favoriteSelected = false
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
        }
    }
    var card by remember { mutableStateOf<String?>(null) }
    var cardForm by remember { mutableStateOf<PayForm?>(null) }
    LaunchedEffect(Unit) { try { card = RiderCards.current() } catch (_: Exception) { } }
    OnSaved("/rider/cards") { if (it.path != "/rider/cards/setup") try { card = RiderCards.current() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { } }
    // Chauffeur favori ajouté ou retiré ailleurs : la liste des véhicules se recalcule.
    OnSaved("/riders/me/favorite", "/private-clients/") { if (b.estimate != null) estimate() }

    val est = b.estimate
    val favorite = est?.o("favorite") ?: Json()
    val favoriteChosen = b.favoriteSelected && favorite.s("status") == "available" && favorite.present("fare")
    val selectedFare = if (favoriteChosen) favorite.o("fare") else est?.o("estimates")?.o(b.vehicle)
    val avail = availability.o(b.vehicle)
    val noDriver = !favoriteChosen && availability.present(b.vehicle) && avail.i("count") == 0

    fun book() {
        val p = b.pickup ?: return; val d = b.dropoff ?: return
        booking = true; error = ""
        scope.launch {
            if (b.followsMe) {
                val ok = checkHere()
                if (ok != true) {
                    // Une seule fois sans GPS : le client a relu l'adresse, il décide.
                    val again = ok == null && confirmed == p
                    confirmed = if (ok == null) p else null
                    if (!again) { error = if (ok == null) "Position GPS non confirmée. Vérifiez l’adresse de départ, puis touchez encore une fois." else "Votre position a changé : le départ est corrigé. Vérifiez le prix, puis commandez."; booking = false; return@launch }
                }
            }
            try {
                // Payer par carte sans carte enregistrée : le formulaire s'ouvre ici, puis la course part toute seule.
                if (b.payment == "card") {
                    card = RiderCards.current()
                    if (card == null) { cardForm = RiderCards.form(); booking = false; return@launch }
                }
                val type = if (favoriteChosen) favorite.s("vehicleType") else b.vehicle
                val res = NativeAPI.call("POST", "/rides", json(
                    "pickup" to p.payload, "dropoff" to d.payload, "vehicleType" to type, "paymentMethod" to b.payment,
                    "favorite" to favoriteChosen, "deviceKey" to InstallKey.value,
                ))
                if (res.present("ride")) model.ride = res.o("ride")
                model.unread = 0; model.lastMessage = null
                model.refresh()
            } catch (e: Exception) { error = e.userMessage() }
            booking = false
        }
    }
    cardForm?.let { f ->
        PaySheet(f, { cardForm = null }) { id ->
            booking = true; error = ""
            scope.launch { try { RiderCards.save(id); book() } catch (e: Exception) { error = e.userMessage(); booking = false } }
        }
    }
    if (est != null && !b.estimating) RiderPanel(12.dp, footer = {
        PaymentLine(b.payment, card, est.d("remaining").takeIf { it > 0 && it >= (selectedFare?.d("total") ?: Double.MAX_VALUE) }, payOpen, onToggle = { payOpen = !payOpen }) { b.payment = it; payOpen = false }
        ErrorText(error)
        Gap(10)
        BookButton(
            busy = booking, enabled = !booking && !noDriver,
            label = if (noDriver) "Aucun chauffeur disponible" else if (b.payment == "card") "Payer et réserver" else "Commander et payer",
            amount = if (noDriver) null else euro(selectedFare?.d("total") ?: 0.0), card = b.payment == "card",
        ) { book() }
        Text(
            "Prix TTC garanti · Conditions d’annulation applicables", style = txt(11.5f, color = slate), textAlign = TextAlign.Center, maxLines = 1,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp).clickable { Browser.open("https://strasdrive.fr/terms") },
        )
    }) {
        if (favorite.s("id").isNotEmpty()) { FavoriteRow(favorite, favoriteChosen) { b.favoriteSelected = !b.favoriteSelected }; Gap(4) }
        for (item in VEHICLES.filter { est.o("estimates").present(it.first) }) VehicleRow(item, est.o("estimates").o(item.first), if (availability.present(item.first)) availability.o(item.first) else null, !favoriteChosen && b.vehicle == item.first) {
            b.favoriteSelected = false; b.vehicle = item.first
        }
        if (selectedFare != null) {
            val route = est.o("route")
            // Trajet et remise : tout ce qu'il faut savoir avant de payer, en petit.
            Column(Modifier.padding(start = 8.dp, end = 8.dp, top = 8.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("${kmLabel(route.d("distanceMeters"))} · ${if (route.b("approximate")) "~" else ""}${durationShort(route.d("durationSeconds"))} de trajet · arrivée vers ${clock(route.d("durationSeconds"))}${if (route.b("approximate")) " (approximatif)" else ""}", style = txt(12f, color = slate))
                if (selectedFare.d("discount") > 0) Text("${if (selectedFare.d("priceEndingDiscount") > 0) "Ajustement du prix" else "Remise de ${Math.round(selectedFare.d("discountRate") * 100)} %"} : −${euro(selectedFare.d("discount"))}", style = txt(12f))
            }
        }
    } else VoyagerPanel(places, busy = b.estimating || (locating && b.dropoff != null), error = error, onSearch = { setting = ""; planning = true }, onGo = { place ->
        // Raccourci : l'arrivée est connue, le départ est la position du client.
        b.dropoff = place; b.favoriteSelected = false
        if (b.pickup != null && (!b.followsMe || System.currentTimeMillis() - b.hereAt < 60_000)) estimate() else locate()
    }, onSet = { setting = it; planning = true })
    if (planning) TripPage(b, places, setting, onPlaces = { places = it }, onDismiss = { planning = false }) { estimate() }

    b.picking?.let { kind ->
        PlaceSearchSheet(if (kind == "pickup") "Lieu de prise en charge" else "Quelle est votre destination ?", onDismiss = { b.picking = null }) { place ->
            if (kind == "pickup") b.pickup = place else b.dropoff = place
            b.picking = null
            b.favoriteSelected = false
            estimate()
        }
    }
}

@Composable
private fun FavoriteRow(favorite: Json, selected: Boolean, onClick: () -> Unit) {
    val free = favorite.s("status") == "available" && favorite.present("fare")
    Row(
        Modifier.fillMaxWidth().alpha(if (free) 1f else 0.6f).clip(RoundedCornerShape(14.dp)).background(if (selected) rgb(0xFFFFFF, 0.10f) else Color.White.copy(alpha = 0.03f))
            .border(1.5.dp, if (selected) accentIcon else Color.White.copy(alpha = 0.06f), RoundedCornerShape(14.dp)).clickable(enabled = free, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        Avatar(favorite.s("name"), favorite.s("avatar"), 42)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(favorite.s("name", "Votre chauffeur"), style = txt(15f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Icon(Lucide.Heart, null, tint = accentIcon, modifier = Modifier.size(13.dp))
            }
            FavoriteState(favorite.s("status", "offline"), if (favorite.present("etaMinutes")) favorite.i("etaMinutes") else null)
        }
        if (favorite.present("fare")) Text(euro(favorite.o("fare").d("total")), style = txt(15f, FontWeight.Bold))
    }
}

/** Un véhicule par ligne : icône, nom, temps d'arrivée, prix. */
@Composable
private fun VehicleRow(item: Triple<String, String, String>, fare: Json, avail: Json?, selected: Boolean, onClick: () -> Unit) {
    val (type, label, blurb) = item
    val free = avail == null || avail.i("count") > 0
    val sub = if (avail == null) blurb else if (!free) "Aucun chauffeur disponible" else if (avail.i("etaMinutes") > 0) "${avail.i("etaMinutes")} min" else "Disponible"
    val grow by animateFloatAsState(if (selected) 1f else 0f, spring(dampingRatio = 0.72f, stiffness = 380f), label = "choix")
    Row(
        Modifier.fillMaxWidth().heightIn(min = (58f + 18f * grow).dp).alpha(if (free || selected) 1f else 0.55f).clip(RoundedCornerShape(16.dp)).background(if (selected) rgb(0x242428) else Color.Transparent)
            .border(2.dp, if (selected) Color.White else Color.Transparent, RoundedCornerShape(16.dp)).clickable(onClick = onClick).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Icon(when (type) { "pet" -> Lucide.PawPrint; "xl" -> Lucide.Users; "comfort" -> Lucide.Star; else -> Lucide.Car }, null, tint = Color.White, modifier = Modifier.size((24f + 6f * grow).dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, style = txt(16f + 3f * grow, FontWeight.Bold))
            Text(sub, style = txt(13f, color = slate), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(euro(fare.d("total")), style = txt(16f + 3f * grow, FontWeight.Bold), maxLines = 1)
            if (fare.d("discount") > 0 && fare.d("priceEndingDiscount") <= 0) Text(euro(fare.d("originalTotal")), style = txt(12f, color = slate).copy(textDecoration = TextDecoration.LineThrough))
        }
    }
}

/** Paiement sur une ligne ; un appui montre carte et espèces. */
@Composable
private fun PaymentLine(method: String, card: String?, left: Double?, open: Boolean, onToggle: () -> Unit, onPick: (String) -> Unit) {
    val cash = method == "cash"; val wallet = method == "wallet"
    Row(
        Modifier.fillMaxWidth().heightIn(min = 46.dp).clip(RoundedCornerShape(14.dp)).background(rgb(0x141416)).clickable(onClick = onToggle).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(if (cash) Lucide.Banknote else if (wallet) Lucide.Wallet else Lucide.CreditCard, null, tint = if (cash) Theme.ok else if (wallet) Color.White else Theme.cardBlue, modifier = Modifier.size(20.dp))
        Text(if (cash) "Espèces, au chauffeur" else if (wallet) "Solde" else card ?: "Ajouter une carte", style = txt(15f, FontWeight.SemiBold), modifier = Modifier.weight(1f))
        Icon(if (open) Lucide.ChevronDown else Lucide.ChevronRight, null, tint = slate, modifier = Modifier.size(18.dp))
    }
    if (open) Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        PaymentOption(Lucide.CreditCard, "Carte bancaire", card ?: "Ajouter une carte", method == "card", Theme.cardBlue, Modifier.weight(1f)) { onPick("card") }
        PaymentOption(Lucide.Banknote, "Espèces", "Règlement au chauffeur", cash, Theme.ok, Modifier.weight(1f)) { onPick("cash") }
    }
    // Reste d'une ancienne recharge, proposé seulement s'il couvre la course.
    if (open && left != null) Row(Modifier.padding(top = 8.dp)) { PaymentOption(Lucide.Wallet, "Solde", "Il vous reste ${euro(left)}", wallet, Color.White, Modifier.fillMaxWidth()) { onPick("wallet") } }
}

@Composable
private fun PaymentOption(icon: ImageVector, title: String, detail: String, selected: Boolean, detailColor: Color, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.heightIn(min = 58.dp).clip(RoundedCornerShape(14.dp))
            .background(if (selected) rgb(0xFFFFFF, 0.10f) else chipBg)
            .border(if (selected) 1.5.dp else 1.dp, if (selected) accentIcon else rgb(0x2F2F33), RoundedCornerShape(14.dp))
            .clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Icon(icon, null, tint = if (selected) accentIcon else Theme.text, modifier = Modifier.size(18.dp))
            Text(title, style = txt(13.5f, FontWeight.SemiBold), maxLines = 1)
        }
        Text(detail, style = txt(11.5f, color = if (selected) detailColor else slate), maxLines = 1)
    }
}

/** Bouton principal du site (.btn-primary .btn-lg) : pilule dorée en dégradé, 52 px, montant à droite. */
@Composable
private fun BookButton(busy: Boolean, enabled: Boolean, label: String, amount: String?, card: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).alpha(if (enabled || busy) 1f else 0.5f).clip(CircleShape)
            .background(Color.White)
            .clickable(enabled = enabled) { onClick() }.padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) Spinner(Color.Black, 20.dp) else {
            if (card) Icon(Lucide.CreditCard, null, tint = Color.Black, modifier = Modifier.size(18.dp))
            Text(label, style = txt(16f, FontWeight.Bold, Color.Black))
            if (amount != null) Text(amount, style = txt(16f, FontWeight.ExtraBold, Color.Black),
                modifier = Modifier.clip(CircleShape).background(Color.Black.copy(alpha = 0.12f)).padding(horizontal = 10.dp, vertical = 2.dp))
        }
    }
}

// MARK: Recherche du chauffeur

/** Reflet clair qui traverse un bloc vide. */
private fun Modifier.shimmer(t: Float) = background(Brush.linearGradient(
    listOf(rgb(0x242428), rgb(0x4A4A50), rgb(0x242428)), Offset(t * 900f - 450f, 0f), Offset(t * 900f - 150f, 80f)))

@Composable
private fun SearchingPanel(onCancel: () -> Unit) {
    val move = rememberInfiniteTransition(label = "shimmer")
    val t by move.animateFloat(0f, 1f, infiniteRepeatable(tween(1600, easing = LinearEasing)), label = "t")
    RiderPanel(12.dp) {
        // Place du chauffeur : sa photo, son nom et sa voiture arrivent ici dès qu'il accepte.
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(rgb(0x141416)).padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
            Box(Modifier.size(56.dp).clip(CircleShape).shimmer(t))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.width(120.dp).height(12.dp).clip(CircleShape).shimmer(t))
                Box(Modifier.width(76.dp).height(12.dp).clip(CircleShape).shimmer(t))
            }
            Box(Modifier.width(62.dp).height(28.dp).clip(RoundedCornerShape(8.dp)).shimmer(t))
        }
        Text("Recherche en cours", style = txt(17f, FontWeight.Bold), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 16.dp))
        Box(Modifier.fillMaxWidth().padding(top = 4.dp).heightIn(min = 46.dp).clip(CircleShape).clickable(onClick = onCancel), contentAlignment = Alignment.Center) {
            Text("Annuler", style = txt(15.5f, FontWeight.SemiBold, slate))
        }
    }
}

// MARK: Course en cours

@Composable
private fun ActivePanel(model: RiderModel, ride: Json, onCancel: () -> Unit, onChat: () -> Unit) {
    val status = ride.s("status")
    val live = ride.o("liveRoute")
    val hasLive = (status == "accepted" || status == "in_progress") && live.present("durationSeconds")
    var opened by remember { mutableStateOf(false) }
    var safety by remember { mutableStateOf(false) }
    var report by remember { mutableStateOf(false) }
    if (safety) RiderSafetySheet(ride) { safety = false }
    if (report) RiderReportSheet(ride) { report = false }
    RiderPanel(16.dp) {
        // Quatre traits : accepté, en route, arrivé, en course.
        val step = when (status) { "accepted" -> 1; "arrived" -> 2; "in_progress" -> 3; else -> 0 }
        val total = maxOf(1.0, if (step == 3) ride.o("route").d("distanceMeters") else 3000.0)
        val part by animateFloatAsState(if (hasLive) (1 - live.d("distanceMeters") / total).coerceIn(0.08, 0.96).toFloat() else 0.08f, tween(900), label = "trajet")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (i in 0..3) Box(Modifier.weight(1f).height(5.dp).clip(CircleShape).background(rgb(0x2F2F33))) {
                val w = if (i < step) 1f else if (i > step) 0f else if (step == 1 || step == 3) part else 1f
                Box(Modifier.fillMaxHeight().fillMaxWidth(w).clip(CircleShape).background(Color.White))
            }
        }
        val wait = ride.o("chaining").d("estimatedPickupWaitSeconds")
        Row(Modifier.fillMaxWidth().padding(top = 11.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                when (status) { "queued" -> "Chauffeur réservé"; "accepted" -> "En route"; "arrived" -> "Votre chauffeur est là"; "in_progress" -> "Vers la destination"; else -> "" },
                style = txt(20f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            val seconds = if (status == "queued") wait else if (hasLive) live.d("durationSeconds") else 0.0
            if (hasLive || seconds > 0) Text("${if (hasLive && live.b("approximate")) "~" else ""}${maxOf(1, Math.round(seconds / 60).toInt())} min", style = txt(20f, FontWeight.Bold), modifier = Modifier.padding(start = 10.dp))
        }
        if (status == "queued") Text("Il termine une course à proximité, puis il vient vers vous.", style = txt(13.5f, color = slate), modifier = Modifier.padding(top = 4.dp))
        if (ride.present("driver")) DriverRow(ride.o("driver"))
        Row(Modifier.fillMaxWidth().padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Prix de la course · ${paymentLabel(ride.o("payment").s("method"))}", style = txt(14.5f, color = slate), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(euro(ride.o("fare").d("total")), style = txt(19f, FontWeight.Bold))
        }
        Row(Modifier.fillMaxWidth().padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val pin = ride.s("pin")
            val hasPin = (status == "accepted" || status == "arrived") && pin.isNotEmpty()
            Row(
                Modifier.weight(1f).height(48.dp).clip(CircleShape).background(rgb(0x141416)).clickable {
                    if (hasPin) Host.app.getSystemService(android.content.ClipboardManager::class.java)?.setPrimaryClip(android.content.ClipData.newPlainText("PIN", pin))
                    else safety = true
                },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
            ) {
                if (hasPin) {
                    Text("Code", style = txt(14f, color = slate))
                    Text(pin, style = txt(20f, FontWeight.ExtraBold).copy(letterSpacing = 4.sp), maxLines = 1)
                } else {
                    Icon(Lucide.ShieldCheck, null, tint = Color.White, modifier = Modifier.size(18.dp))
                    Text("Sécurité", style = txt(15f, FontWeight.SemiBold))
                }
            }
            if (status != "queued") {
                Box {
                    RoundAction(Lucide.MessageCircle, "Message au chauffeur", on = model.unread > 0, onClick = onChat)
                    if (model.unread > 0) Box(Modifier.align(Alignment.TopEnd).size(19.dp).clip(CircleShape).background(rgb(0xFF5C5C)), contentAlignment = Alignment.Center) {
                        Text("${minOf(9, model.unread)}", style = txt(11f, FontWeight.Bold))
                    }
                }
                RoundAction(Lucide.Phone, "Appeler le chauffeur", enabled = !CallCenter.active) { CallCenter.start(ride.s("id"), "rider") }
            }
            RoundAction(if (opened) Lucide.ChevronDown else Lucide.ChevronUp, if (opened) "Fermer les détails" else "Voir les détails") { opened = !opened }
        }
        // Le reste, derrière la flèche.
        if (opened) Column(Modifier.padding(top = 14.dp)) {
            val route = ride.o("route")
            DetailLine(Lucide.Route, "Trajet", "${kmLabel(route.d("distanceMeters"))} · ${if (route.b("approximate")) "~" else ""}${durationShort(route.d("durationSeconds"))}")
            if (hasLive) DetailLine(Lucide.Clock, if (status == "in_progress") "Arrivée à destination" else "Chauffeur là", "vers ${clock(live.d("durationSeconds"))}${if (live.b("approximate")) " environ" else ""}")
            if (status == "accepted" || status == "arrived") DetailLine(Lucide.ShieldCheck, "Sécurité") { safety = true }
            DetailLine(Lucide.Flag, "Signaler un problème") { report = true }
            if (status != "in_progress") DetailLine(Lucide.X, "Annuler la course", if (status == "arrived") "3,00 € de frais" else "", rgb(0xFF5C5C), onCancel)
        }
    }
}

/** Ce que veut dire la distinction du chauffeur. */
@Composable
private fun BadgeSheet(name: String, badge: Json, onDismiss: () -> Unit) {
    androidx.compose.ui.window.Dialog(onDismiss, androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().tap(onDismiss), contentAlignment = Alignment.BottomCenter) {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)).background(Theme.card).tap { }.padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(Modifier.align(Alignment.End)) { CloseCircle(onDismiss) }
                StarBadge(badge.i("threshold"), size = 110.dp)
                Text(badge.s("name"), style = txt(21f, FontWeight.Bold), modifier = Modifier.padding(top = 14.dp, bottom = 6.dp))
                Text("$name a reçu plus de ${java.text.NumberFormat.getIntegerInstance(java.util.Locale.FRANCE).format(badge.i("threshold"))} étoiles de ses passagers.",
                    style = txt(15f, color = rgb(0xC9CCD4)), textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.padding(horizontal = 10.dp).padding(bottom = 24.dp))
            }
        }
    }
}

@Composable
private fun DriverRow(driver: Json) {
    val v = driver.o("vehicle")
    val badge = driver.o("badge").takeIf { it.i("threshold") > 0 }
    var explain by remember { mutableStateOf(false) }
    if (explain && badge != null) BadgeSheet(driver.s("name", "Votre chauffeur"), badge) { explain = false }
    Row(Modifier.fillMaxWidth().padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (badge == null) Avatar(driver.s("name"), driver.s("avatar"), 52)
        else Box(Modifier.padding(end = 6.dp).tap { explain = true }) {
            Avatar(driver.s("name"), driver.s("avatar"), 52)
            Box(Modifier.align(Alignment.BottomEnd).offset(x = 9.dp, y = 7.dp).size(32.dp).clip(CircleShape).background(Color.Black).border(1.dp, frameLine, CircleShape), contentAlignment = Alignment.Center) { StarBadge(badge.i("threshold"), size = 26.dp) }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(driver.s("name", "Chauffeur"), style = txt(17f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("★ ${"%.2f".format(java.util.Locale.FRANCE, driver.d("rating", 5.0))}${if (driver.i("ratingCount") == 0) " · Nouveau" else if (badge != null) " · ${badge.s("name")}" else ""}", style = txt(13f, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(5.dp)) {
            // Plaque : fond blanc, bandes noires.
            if (v.s("plate").isNotEmpty()) Row(
                Modifier.height(27.dp).clip(RoundedCornerShape(5.dp)).background(Color.White).border(1.5.dp, Color.White, RoundedCornerShape(5.dp)).padding(1.5.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Box(Modifier.width(7.dp).fillMaxHeight().background(Color.Black))
                Text(v.s("plate"), style = txt(15f, FontWeight.ExtraBold, Color.Black).copy(letterSpacing = 0.5.sp), maxLines = 1)
                Box(Modifier.width(7.dp).fillMaxHeight().background(Color.Black))
            }
            Text(listOf(v.s("make"), v.s("model"), v.s("color")).filter { it.isNotEmpty() }.joinToString(" "), style = txt(12.5f, color = slate), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 170.dp))
        }
    }
}

@Composable
private fun RoundAction(icon: ImageVector, label: String, on: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier.size(48.dp).alpha(if (enabled) 1f else 0.45f).clip(CircleShape).background(if (on) Color.White else rgb(0x1A1A1D)).border(1.dp, rgb(0x2F2F33), CircleShape).clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, label, tint = if (on) Color.Black else Color.White, modifier = Modifier.size(20.dp)) }
}

@Composable
private fun DetailLine(icon: ImageVector, label: String, value: String = "", color: Color = Color.White, onClick: (() -> Unit)? = null) {
    Box(Modifier.fillMaxWidth().height(1.dp).background(rgb(0x242428)))
    Row(
        Modifier.fillMaxWidth().heightIn(min = 46.dp).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, null, tint = color, modifier = Modifier.size(19.dp))
        Text(label, style = txt(15f, FontWeight.SemiBold, color), modifier = Modifier.weight(1f))
        if (value.isNotEmpty()) Text(value, style = txt(14f, color = slate), maxLines = 1)
    }
}

@Composable
fun DotBadge(text: String, color: Color) {
    Row(
        Modifier.clip(CircleShape).background(color.copy(alpha = 0.15f)).border(1.dp, color.copy(alpha = 0.3f), CircleShape).padding(horizontal = 10.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(color))
        Text(text, style = txt(12f, FontWeight.SemiBold, color), maxLines = 1)
    }
}

/** Avatar du site : photo ronde, sinon initiale sur fond sombre cerclé d'or. */
@Composable
fun Avatar(name: String, url: String, size: Int) {
    Box(
        Modifier.size(size.dp).clip(CircleShape).background(rgb(0x1A1A1D)).border(1.dp, rgb(0xFFFFFF, 0.36f), CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(name.trim().take(1).uppercase().ifEmpty { "?" }, style = txt(size * 0.4f, FontWeight.Bold, Color.White))
        if (url.isNotEmpty()) RemoteImage(url, Modifier.fillMaxSize(), crop = true)
    }
}

@Composable
fun Stars(value: Double, size: Int = 13) {
    Row(horizontalArrangement = Arrangement.spacedBy(1.dp), verticalAlignment = Alignment.CenterVertically) {
        for (i in 1..5) Icon(Lucide.Star, null, tint = if (i <= Math.round(value)) rgb(0xFFFFFF) else Color.White.copy(alpha = 0.2f), modifier = Modifier.size(size.dp))
        Text(String.format(Locale.FRANCE, "%.2f", value), style = txt(12f, FontWeight.SemiBold), modifier = Modifier.padding(start = 4.dp))
    }
}

// MARK: Nouveau message (bandeau MessageAlert du site)

@Composable
private fun MessageAlert(model: RiderModel, ride: Json, onOpen: () -> Unit) {
    val msg = model.lastMessage ?: return
    Box(Modifier.fillMaxSize().padding(12.dp), contentAlignment = Alignment.TopCenter) {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(rgb(0x141416)).border(1.dp, Theme.cardLine, RoundedCornerShape(16.dp))
                .clickable(onClick = onOpen).padding(14.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.size(38.dp).clip(CircleShape).background(rgb(0xFFFFFF)), contentAlignment = Alignment.Center) {
                Icon(Lucide.MessageCircle, null, tint = Color.Black, modifier = Modifier.size(18.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(ride.o("driver").s("name", "Votre chauffeur"), style = txt(14f, FontWeight.Bold))
                Text(
                    when (msg.s("type")) { "image" -> "Photo"; "audio" -> "Message vocal"; "location" -> "Position partagée"; else -> msg.s("text") },
                    style = txt(13.6f, color = slate), maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
            }
            CloseCircle({ model.lastMessage = null })
        }
    }
}

// MARK: Annulation (motifs du site)

@Composable
private fun CancelSheet(model: RiderModel, ride: Json, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var policy by remember { mutableStateOf<Json?>(null) }
    var cancelling by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        policy = try { NativeAPI.call("GET", "/rides/${ride.s("id")}/cancellation-policy") } catch (_: Exception) { Json() }
    }
    fun cancel(reason: String) {
        val p = policy ?: return
        cancelling = true; error = ""
        scope.launch {
            try {
                val body = json("reason" to reason)
                if (p.b("enabled")) body.put("expectedCancellationCents", Math.round(p.d("fee") * 100))
                NativeAPI.call("POST", "/rides/${ride.s("id")}/cancel", body)
                model.ride = null
                NativeSound.play("cancelled")
                onDismiss()
                model.refresh()
            } catch (e: Exception) { error = e.userMessage() }
            cancelling = false
        }
    }
    FullSheet(onDismiss, title = "Annuler cette course ?") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val p = policy
            if (p == null) LoadingBox() else {
                if (p.b("enabled") && p.d("fee") > 0) Text("Des frais d’annulation de ${euro(p.d("fee"))} s’appliquent.", style = txt(13.6f))
                else if (ride.s("status") == "arrived") Text("Des frais d’annulation tardive peuvent s’appliquer : 3,00 € selon les conditions de la course.", style = txt(13.6f))
                else Text("Aucuns frais pour cette annulation.", style = txt(13.6f, color = slate))
            }
            Gap(4)
            for (r in CANCEL_REASONS) {
                Box(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.03f))
                        .border(1.dp, Color.White.copy(alpha = 0.06f), RoundedCornerShape(14.dp)).clickable(enabled = !cancelling && p != null) { cancel(r) }
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                ) { Text(r, style = txt(13.6f)) }
            }
            ErrorText(error)
            GoldButton("Annuler sans motif", danger = true, loading = cancelling, enabled = p != null) { cancel("") }
            Text("Conserver ma course", style = txt(15.2f, FontWeight.SemiBold), textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().clip(CircleShape).clickable(onClick = onDismiss).padding(12.dp))
        }
    }
}

// MARK: Fin de course : reçu + note

@Composable
private fun CompletedSheet(ride: Json, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var rating by remember { mutableIntStateOf(0) }
    var outside by remember { mutableStateOf(false) }
    var comment by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val fare = ride.o("fare")
    FullSheet(onDone, title = "Course terminée") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            EndCheckCard(ride)
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Color.White.copy(alpha = 0.04f)).padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                FareLine("Prise en charge + distance + durée", fare.d("baseFare") + fare.d("distanceFare") + fare.d("timeFare"))
                if (fare.d("minimumFareSupplement") > 0) FareLine("Application du prix minimum", fare.d("minimumFareSupplement"))
                if (fare.d("supplement") > 0) FareLine("Supplément", fare.d("supplement"))
                FareLine("Frais de réservation", fare.d("bookingFee"))
                if (fare.o("pickupWaiting").d("amount") > 0) FareLine("Attente à la prise en charge", fare.o("pickupWaiting").d("amount"))
                if (fare.d("discount") > 0) FareLine(if (fare.d("priceEndingDiscount") > 0) "Ajustement du prix" else "Remise (${Math.round(fare.d("discountRate") * 100)} %)", -fare.d("discount"))
                Box(Modifier.padding(top = 6.dp).fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
                Row(Modifier.padding(top = 4.dp)) {
                    Text("Total (${paymentLabel(ride.o("payment").s("method"))})", style = txt(15f, FontWeight.Bold), modifier = Modifier.weight(1f))
                    Text(euro(fare.d("total")), style = txt(15f, FontWeight.Bold))
                }
            }
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                val name = ride.o("driver").s("name")
                Text("Comment s’est passée votre course${if (name.isNotEmpty()) " avec $name" else ""} ?", style = txt(13.6f, color = slate), textAlign = TextAlign.Center)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (n in 1..5) Icon(Lucide.Star, "$n étoiles", tint = if (n <= rating) rgb(0xFFFFFF) else Color.White.copy(alpha = 0.25f),
                        modifier = Modifier.size(38.dp).clip(CircleShape).clickable { rating = n }.padding(3.dp))
                }
                if (rating in 1..4) OutsideToggle(outside) { outside = it }
                if (rating > 0) {
                    BasicTextField(
                        comment, { comment = it.take(500) }, textStyle = txt(16f), cursorBrush = SolidColor(accentIcon),
                        modifier = Modifier.fillMaxWidth().heightIn(min = 72.dp).clip(RoundedCornerShape(12.dp)).background(inputBg)
                            .border(1.dp, inputLine, RoundedCornerShape(12.dp)).padding(14.dp),
                        decorationBox = { inner -> Box { if (comment.isEmpty()) Text("Laisser un commentaire (facultatif)", style = txt(16f, color = slate)); inner() } },
                    )
                }
            }
            ErrorText(error)
            GoldButton(if (rating > 0) "Envoyer la note" else "Terminé", loading = sending) {
                if (rating == 0) { onDone(); return@GoldButton }
                sending = true; error = ""
                scope.launch {
                    try { NativeAPI.call("POST", "/rides/${ride.s("id")}/rate", json("rating" to rating, "comment" to comment, "outside" to (outside && rating < 5))); onDone() }
                    catch (e: Exception) { error = e.userMessage() }
                    sending = false
                }
            }
        }
    }
}

@Composable
private fun FareLine(label: String, amount: Double) {
    Row {
        Text(label, style = txt(13.6f, color = slate), modifier = Modifier.weight(1f))
        Text(if (amount < 0) "−${euro(-amount)}" else euro(amount), style = txt(13.6f))
    }
}
