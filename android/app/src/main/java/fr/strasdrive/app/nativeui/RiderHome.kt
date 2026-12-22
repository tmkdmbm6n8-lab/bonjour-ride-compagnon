package fr.strasdrive.app.nativeui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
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
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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

private val panelBg = rgb(0x141416)
private val inputBg = rgb(0x1A1A1D)
private val inputLine = Color.White.copy(alpha = 0.12f)
private val accentIcon = rgb(0xFFFFFF)
private val slate = rgb(0xA4A9B4)
private val chipBg = rgb(0x242428)

private val VEHICLES = listOf(
    Triple("economy", "StrasDrive Go", "Des courses au quotidien à prix avantageux"),
    Triple("comfort", "StrasDrive Comfort", "Voitures récentes, plus d’espace pour les jambes"),
    Triple("pet", "StrasDrive Pet", "Voyagez sereinement avec votre animal de compagnie"),
    Triple("xl", "StrasDrive XL", "Jusqu’à 8 passagers"),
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
    val nearby = remember { mutableStateOf(listOf<Json>()) }
    val availability = remember { mutableStateOf(Json()) }
    val booking = remember { BookingState() }
    var cancelOpen by remember { mutableStateOf(false) }
    var chatOpen by remember { mutableStateOf(false) }

    // Chauffeurs proches du départ (toutes les 10 s, comme le site).
    val pickup = booking.pickup
    LaunchedEffect(ride == null, pickup?.lat, pickup?.lng) {
        if (ride != null || pickup == null) { nearby.value = emptyList(); availability.value = Json(); return@LaunchedEffect }
        while (isActive) {
            try {
                val res = NativeAPI.call("GET", "/drivers/nearby?lat=${pickup.lat}&lng=${pickup.lng}")
                nearby.value = res.a("drivers"); availability.value = res.o("availability")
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
            if (ride.s("status") == "in_progress") geometry(ride.o("route").optJSONArray("geometry")) else emptyList()
        }
    } else {
        booking.pickup?.let { pins.add(MapPin("Départ", it.lat, it.lng, kind = PinKind.PICKUP)) }
        booking.dropoff?.let { pins.add(MapPin("Arrivée", it.lat, it.lng, kind = PinKind.DROPOFF)) }
        for (d in nearby.value) {
            val l = d.o("location")
            if (l.present("lat")) pins.add(MapPin("Chauffeur", l.d("lat"), l.d("lng"), kind = PinKind.CAR))
        }
        route = geometry(booking.estimate?.o("route")?.optJSONArray("geometry"))
    }

    Box(Modifier.fillMaxSize().background(Theme.bg)) {
        MapPane(pins, Modifier.fillMaxSize(), route = route, bottomPad = 260.0)
        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 22.dp)
                .heightIn(max = 560.dp),
        ) {
            when {
                ride == null && !model.loaded -> RiderPanel { Skeleton(22.dp, 0.55f); Gap(12); Skeleton(46.dp); Gap(10); Skeleton(46.dp) }
                ride == null -> BookingPanel(model, booking, availability.value)
                ride.s("status") == "searching" -> SearchingPanel(ride) { cancelOpen = true }
                else -> ActivePanel(model, ride, onCancel = { cancelOpen = true }, onChat = { chatOpen = true; model.unread = 0; model.lastMessage = null })
            }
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
    var estimate by mutableStateOf<Json?>(null)
    var estimating by mutableStateOf(false)
    var vehicle by mutableStateOf("economy")
    var payment by mutableStateOf("card")
    var favoriteSelected by mutableStateOf(false)
}

/** Volet du site (.card .rider-booking-card) : fond #10131B, rayon 20, bord doré 26 %, marge intérieure 20. */
@Composable
private fun RiderPanel(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(panelBg)
            .border(1.dp, Theme.cardLine, RoundedCornerShape(20.dp)).blockTouches()
            .verticalScroll(rememberScrollState()).padding(20.dp),
        content = content,
    )
}

@Composable
private fun Skeleton(h: androidx.compose.ui.unit.Dp, width: Float = 1f) {
    val t = rememberInfiniteTransition(label = "sk")
    val a by t.animateFloat(0.05f, 0.12f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "a")
    Box(Modifier.fillMaxWidth(width).height(h).clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = a)))
}

/** Champ d'adresse du site : 48 px, rayon 12, fond #141722, bord blanc 12 %, icône dorée 17 px. */
@Composable
private fun AddressInput(icon: ImageVector, value: String?, placeholder: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier.height(48.dp).clip(RoundedCornerShape(12.dp)).background(inputBg).border(1.dp, inputLine, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, null, tint = accentIcon, modifier = Modifier.size(17.dp))
        Text(
            value?.takeIf { it.isNotEmpty() } ?: placeholder, maxLines = 1, overflow = TextOverflow.Ellipsis,
            style = txt(16f, color = if (value.isNullOrEmpty()) slate else Theme.text),
        )
    }
}

@Composable
private fun BookingPanel(model: RiderModel, b: BookingState, availability: Json) {
    val scope = rememberCoroutineScope()
    var picking by remember { mutableStateOf<String?>(null) }
    var locating by remember { mutableStateOf(false) }
    var booking by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    fun estimate() {
        val p = b.pickup; val d = b.dropoff
        if (p == null || d == null) { b.estimate = null; return }
        b.estimating = true; error = ""
        scope.launch {
            try {
                val res = NativeAPI.call("POST", "/rides/estimate", json("pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng)))
                if (res.present("estimates")) {
                    b.estimate = res
                    if (res.o("favorite").s("status") != "available") b.favoriteSelected = false
                    if (!res.o("estimates").present(b.vehicle)) VEHICLES.firstOrNull { res.o("estimates").present(it.first) }?.let { b.vehicle = it.first }
                } else { b.estimate = null; error = res.s("error", "Impossible d’estimer le tarif — réessayez dans un instant") }
            } catch (e: Exception) { b.estimate = null; error = e.userMessage() }
            b.estimating = false
        }
    }

    fun locate() {
        locating = true
        NativeLocation.start(background = false)
        scope.launch {
            var waited = 0
            while (NativeLocation.last == null && waited < 10) { delay(1000); waited++ }
            val here = NativeLocation.last
            if (here == null) { locating = false; error = "Impossible d’obtenir votre position — autorisez la localisation"; return@launch }
            var address = "Position actuelle"
            try {
                NativeAPI.call("GET", "/geo/search?reverse=1&lat=${here.latitude}&lng=${here.longitude}").a("results").firstOrNull()?.let { address = it.s("address", address) }
            } catch (_: Exception) { }
            b.pickup = Place(address, address, here.latitude, here.longitude)
            locating = false
            estimate()
        }
    }

    // Départ = position actuelle au premier affichage.
    LaunchedEffect(Unit) { if (b.pickup == null) locate() }
    var card by remember { mutableStateOf<String?>(null) }
    var cardForm by remember { mutableStateOf<PayForm?>(null) }
    LaunchedEffect(Unit) { try { card = RiderCards.current() } catch (_: Exception) { } }

    val est = b.estimate
    val favorite = est?.o("favorite") ?: Json()
    val favoriteChosen = b.favoriteSelected && favorite.s("status") == "available" && favorite.present("fare")
    val selectedFare = if (favoriteChosen) favorite.o("fare") else est?.o("estimates")?.o(b.vehicle)
    val avail = availability.o(b.vehicle)
    val noDriver = !favoriteChosen && availability.present(b.vehicle) && avail.i("count") == 0

    RiderPanel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Où allez-vous ?", style = txt(20f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f))
            if (est != null) CloseCircle({ b.dropoff = null; b.estimate = null; b.estimating = false }, 44.dp)
        }
        Gap(14)
        if (est != null && !b.estimating) {
            // Résumé compact du trajet (.rider-route-summary-compact).
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(chipBg).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(12.dp))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Column(Modifier.weight(1f)) {
                    Text(b.pickup?.address ?: "Départ", style = txt(13.5f, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("➜ ${b.dropoff?.address ?: "Destination"}", style = txt(13.5f, color = rgb(0xA4A9B4)), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(
                    "Modifier", style = txt(12.5f, FontWeight.SemiBold),
                    modifier = Modifier.clip(RoundedCornerShape(9.dp)).background(rgb(0x2F2F33)).border(1.dp, rgb(0x6F737C), RoundedCornerShape(9.dp))
                        .clickable { b.estimate = null; b.favoriteSelected = false; picking = "dropoff" }.padding(horizontal = 10.dp, vertical = 8.dp),
                )
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                AddressInput(Lucide.Circle, b.pickup?.address, "Lieu de prise en charge", Modifier.weight(1f)) { picking = "pickup" }
                Box(
                    Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).background(rgb(0xFFFFFF, 0.10f))
                        .border(1.dp, rgb(0xFFFFFF, 0.35f), RoundedCornerShape(14.dp)).clickable(enabled = !locating) { locate() },
                    contentAlignment = Alignment.Center,
                ) {
                    if (locating) Spinner(rgb(0xFFFFFF), 18.dp) else Icon(Lucide.LocateFixed, "Me localiser", tint = rgb(0xFFFFFF), modifier = Modifier.size(18.dp))
                }
            }
            Gap(12)
            AddressInput(Lucide.MapPin, b.dropoff?.address, "Quelle est votre destination ?", Modifier.fillMaxWidth()) { picking = "dropoff" }
        }
        if (b.estimating) {
            Gap(16)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Spinner(slate, 16.dp); Text("Calcul des tarifs…", style = txt(13.6f, color = slate))
            }
        }
        if (est != null && !b.estimating) {
            val route = est.o("route")
            Gap(16)
            Text(
                "${kmLabel(route.d("distanceMeters"))} · ${if (route.b("approximate")) "~" else ""}${durationShort(route.d("durationSeconds"))} de trajet · arrivée vers ${clock(route.d("durationSeconds"))}",
                style = txt(12f, color = slate),
            )
            Text(routeQuality(route), style = txt(12f, color = if (route.b("approximate")) Theme.warning else rgb(0xA4A9B4)))
            Gap(8)
            if (favorite.s("status") == "available" && favorite.present("fare")) {
                FavoriteRow(favorite, favoriteChosen) { b.favoriteSelected = !b.favoriteSelected }
                Gap(8)
            }
            VehicleCarousel(est, b, availability, favoriteChosen)
            if (selectedFare != null) {
                Gap(8)
                val type = if (favoriteChosen) favorite.s("vehicleType") else b.vehicle
                Text(
                    "Deux minutes d’attente gratuites après l’arrivée du chauffeur. Ensuite, " +
                        (if (type == "pet") "0,72 € à 0,98 € par minute selon la catégorie du véhicule" else "${euro(waitingRate(type))} par minute") + ".",
                    style = txt(12f, color = slate),
                )
                if (selectedFare.d("discount") > 0) {
                    Gap(12)
                    Row {
                        Text(if (selectedFare.d("priceEndingDiscount") > 0) "Ajustement du prix" else "Remise de ${Math.round(selectedFare.d("discountRate") * 100)} % appliquée",
                            style = txt(12f, FontWeight.SemiBold), modifier = Modifier.weight(1f))
                        Text("−${euro(selectedFare.d("discount"))}", style = txt(12f))
                    }
                }
            }
            Gap(16)
            // Mode de paiement : carte / espèces (.rider-payment-option).
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                PaymentOption(Lucide.CreditCard, "Carte bancaire", card ?: "Ajouter une carte", b.payment == "card", Theme.cardBlue, Modifier.weight(1f)) { b.payment = "card" }
                PaymentOption(Lucide.Banknote, "Espèces", "Règlement au chauffeur", b.payment == "cash", rgb(0x3FBF87), Modifier.weight(1f)) { b.payment = "cash" }
            }
            if (b.payment == "cash") Text("Règlement direct en espèces au chauffeur", style = txt(12f, color = slate), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 4.dp))
            ErrorText(error)
            Gap(16)
            fun book() {
                val p = b.pickup ?: return; val d = b.dropoff ?: return
                booking = true; error = ""
                scope.launch {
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
            BookButton(
                busy = booking, enabled = !booking && !noDriver,
                label = if (noDriver) "Aucun chauffeur disponible" else if (b.payment == "card") "Payer et réserver" else "Commander et payer",
                amount = if (noDriver) null else euro(selectedFare?.d("total") ?: 0.0), card = b.payment == "card",
            ) {
                book()
            }
            Text(
                "Prix TTC garanti avant commande · Conditions d’annulation applicables", style = txt(12f, color = slate), textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp).clickable { Browser.open("https://strasdrive.fr/terms") },
            )
        } else if (!b.estimating) {
            ErrorText(error)
        }
    }

    picking?.let { kind ->
        PlaceSearchSheet(if (kind == "pickup") "Lieu de prise en charge" else "Quelle est votre destination ?", onDismiss = { picking = null }) { place ->
            if (kind == "pickup") { b.pickup = place; if (b.dropoff == null) picking = null } else b.dropoff = place
            b.favoriteSelected = false
            estimate()
        }
    }
}

/** Tarif d'attente par minute selon la catégorie (src/lib/ride-waiting.js). */
private fun waitingRate(type: String): Double = when (type) {
    "comfort" -> 0.60; "xl" -> 0.72; "pet" -> 0.72; else -> 0.50
}

@Composable
private fun FavoriteRow(favorite: Json, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (selected) rgb(0xFFFFFF, 0.10f) else Color.White.copy(alpha = 0.03f))
            .border(1.5.dp, if (selected) accentIcon else Color.White.copy(alpha = 0.06f), RoundedCornerShape(14.dp)).clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Lucide.Heart, null, tint = accentIcon, modifier = Modifier.size(22.dp))
        Column(Modifier.weight(1f)) {
            Text("Mon chauffeur favori", style = txt(13.6f, FontWeight.Bold))
            Text(favorite.o("driver").s("name", "Votre chauffeur"), style = txt(12f, color = slate))
        }
        Text(euro(favorite.o("fare").d("total")), style = txt(13.6f, FontWeight.Bold))
    }
}

/** Carrousel de catégories (.rider-vehicle-carousel) : flèches 34 × 48, carte sélectionnée, compteur « 1 / 4 ». */
@Composable
private fun VehicleCarousel(est: Json, b: BookingState, availability: Json, favoriteChosen: Boolean) {
    val types = VEHICLES.filter { est.o("estimates").present(it.first) }
    if (types.isEmpty()) return
    val index = maxOf(0, types.indexOfFirst { it.first == b.vehicle })
    val (type, label, blurb) = types[index]
    val fare = est.o("estimates").o(type)
    val avail = availability.o(type)
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            CarouselArrow(Lucide.ChevronLeft, "Catégorie précédente", index > 0) { b.favoriteSelected = false; b.vehicle = types[index - 1].first }
            Row(
                Modifier.weight(1f).heightIn(min = 64.dp).clip(RoundedCornerShape(14.dp))
                    .background(if (favoriteChosen) Color.White.copy(alpha = 0.03f) else rgb(0xFFFFFF, 0.08f))
                    .border(1.5.dp, if (favoriteChosen) Color.White.copy(alpha = 0.06f) else accentIcon, RoundedCornerShape(14.dp))
                    .padding(horizontal = 10.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                Icon(if (type == "pet") Lucide.PawPrint else if (type == "xl") Lucide.Users else Lucide.Car, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(25.dp))
                Column(Modifier.weight(1f)) {
                    Text(label, style = txt(13.6f, FontWeight.Bold), maxLines = 1)
                    Text(blurb, style = txt(12f, color = slate), maxLines = 2)
                    if (availability.present(type)) {
                        val count = avail.i("count")
                        Text(
                            if (count > 0) "$count chauffeur${if (count > 1) "s" else ""} disponible${if (count > 1) "s" else ""}${if (avail.i("etaMinutes") > 0) " · ${avail.i("etaMinutes")} min" else ""}"
                            else "Aucun chauffeur disponible",
                            style = txt(12f, FontWeight.SemiBold, if (count > 0) Theme.ok else rgb(0xA4A9B4)),
                        )
                    }
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(euro(fare.d("total")), style = txt(13.6f, FontWeight.Bold), maxLines = 1)
                    if (fare.d("discount") > 0 && fare.d("priceEndingDiscount") <= 0) {
                        Text(euro(fare.d("originalTotal")), style = txt(12f, color = slate).copy(textDecoration = TextDecoration.LineThrough))
                    }
                }
            }
            CarouselArrow(Lucide.ChevronRight, "Catégorie suivante", index < types.size - 1) { b.favoriteSelected = false; b.vehicle = types[index + 1].first }
        }
        Text("${index + 1} / ${types.size}", style = txt(12f, color = slate))
    }
}

@Composable
private fun CarouselArrow(icon: ImageVector, label: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.width(34.dp).heightIn(min = 48.dp).alpha(if (enabled) 1f else 0.35f).clip(RoundedCornerShape(12.dp)).background(rgb(0x242428))
            .border(1.dp, rgb(0x2F2F33), RoundedCornerShape(12.dp)).clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, label, tint = rgb(0xFFFFFF), modifier = Modifier.size(22.dp)) }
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
            .clickable(enabled = enabled) { NativeSound.play("ui-click"); onClick() }.padding(horizontal = 16.dp, vertical = 12.dp),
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

@Composable
private fun SearchingPanel(ride: Json, onCancel: () -> Unit) {
    val t = rememberInfiniteTransition(label = "pulse")
    val p by t.animateFloat(0f, 1f, infiniteRepeatable(tween(1600, easing = LinearEasing)), label = "p")
    RiderPanel {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.padding(top = 12.dp, bottom = 20.dp).size(64.dp), contentAlignment = Alignment.Center) {
                // .pulse-ring : onde dorée qui s'élargit autour du rond noir.
                Box(Modifier.size(64.dp).scale(1f + 0.6f * p).alpha(0.5f * (1 - p)).clip(CircleShape).background(accentIcon))
                Box(Modifier.size(64.dp).clip(CircleShape).background(rgb(0x000000)), contentAlignment = Alignment.Center) {
                    Icon(Lucide.Car, null, tint = Color.White, modifier = Modifier.size(26.dp))
                }
            }
            Text("Recherche de votre chauffeur…", style = txt(18.4f, FontWeight.Bold, Color.White))
            val sent = ride.i("offersSent")
            Text(
                if (sent > 0) "Nous contactons les chauffeurs à proximité ($sent contactés)" else "Nous contactons les chauffeurs proches de votre point de prise en charge",
                style = txt(13.6f, color = slate), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 4.dp),
            )
            Gap(24)
            GoldButton("Annuler la demande", filled = false, onClick = onCancel)
        }
    }
}

// MARK: Course en cours

@Composable
private fun ActivePanel(model: RiderModel, ride: Json, onCancel: () -> Unit, onChat: () -> Unit) {
    val status = ride.s("status")
    val driver = ride.o("driver")
    val live = ride.o("liveRoute")
    val toDestination = status == "in_progress"
    val hasLive = (status == "accepted" || status == "in_progress") && live.present("durationSeconds")
    val minutes = maxOf(1, Math.round(live.d("durationSeconds") / 60).toInt())
    RiderPanel {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SmallAction(Lucide.ShieldCheck, "Sécurité") { Browser.open("https://strasdrive.fr/contact?topic=safety&ride=${ride.s("id")}") }
            SmallAction(Lucide.Flag, "Signaler") { Browser.open("https://strasdrive.fr/contact?topic=ride_issue&ride=${ride.s("id")}") }
        }
        if (status != "in_progress") {
            Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Votre course", style = txt(15f, FontWeight.Bold), modifier = Modifier.weight(1f))
                Row(
                    Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0x242428)).border(1.dp, rgb(0xFF5C5C, 0.4f), RoundedCornerShape(12.dp))
                        .clickable(onClick = onCancel).padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(Lucide.X, null, tint = rgb(0xFF5C5C), modifier = Modifier.size(16.dp))
                    Text("Annuler la course", style = txt(13.6f, FontWeight.SemiBold, rgb(0xFF5C5C)))
                }
            }
        }
        if (status == "queued") {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(rgb(0xFFFFFF, 0.08f)).padding(12.dp)) {
                Text("Votre chauffeur termine actuellement une course à proximité.", style = txt(13.6f, FontWeight.Bold))
                val wait = ride.o("chaining").d("estimatedPickupWaitSeconds")
                Text("Il se dirigera ensuite vers vous${if (wait > 0) ", dans environ ${maxOf(1, Math.round(wait / 60).toInt())} minutes" else ""}.", style = txt(13.6f, color = slate))
            }
            Gap(12)
        } else {
            val unread = model.unread
            Row(
                Modifier.fillMaxWidth().height(44.dp).clip(RoundedCornerShape(12.dp))
                    .background(if (unread > 0) rgb(0xFFFFFF) else Color.White.copy(alpha = 0.06f))
                    .border(1.dp, if (unread > 0) Color.Transparent else Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
                    .clickable(onClick = onChat),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
            ) {
                val fg = if (unread > 0) rgb(0x000000) else Theme.text
                Icon(Lucide.MessageCircle, null, tint = fg, modifier = Modifier.size(17.dp))
                Text(
                    if (unread > 1) "$unread nouveaux messages" else if (unread == 1) "Nouveau message" else "Message au conducteur",
                    style = txt(15.2f, if (unread > 0) FontWeight.Bold else FontWeight.SemiBold, fg),
                )
            }
            Gap(12)
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            val badge = when (status) {
                "queued" -> "Chauffeur réservé · fin de la course précédente"
                "accepted" -> if (hasLive) "Chauffeur à ${if (live.b("approximate")) "~" else ""}$minutes min" else "Chauffeur en route"
                "arrived" -> "Votre chauffeur est là"
                "in_progress" -> if (hasLive) "${if (live.b("approximate")) "~" else ""}$minutes min jusqu’à destination" else "En route vers la destination"
                else -> ""
            }
            DotBadge(badge, if (status == "in_progress") rgb(0xFFFFFF) else accentIcon)
            Spacer(Modifier.weight(1f))
            if (hasLive) Text("${kmLabel(live.d("distanceMeters"))} ${if (toDestination) "restants" else "de distance"}", style = txt(12f, color = slate))
        }
        if (hasLive) {
            Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 8.dp)) {
                Text(routeQuality(live), style = txt(12f, color = if (live.b("approximate")) Theme.warning else rgb(0xFFFFFF)), modifier = Modifier.weight(1f))
                Text("${if (toDestination) "Arrivée à destination" else "Chauffeur là"} vers ${clock(live.d("durationSeconds"))}", style = txt(12f, FontWeight.Bold))
            }
            // Barre de progression du trajet (dégradé encre → or).
            val total = maxOf(1.0, ride.o("route").d("distanceMeters"))
            val pct = (if (toDestination) 100 - live.d("distanceMeters") / total * 100 else 100 - minOf(100.0, live.d("distanceMeters") / 3000 * 100)).coerceIn(4.0, 96.0)
            val w by animateFloatAsState((pct / 100).toFloat(), tween(900), label = "trip")
            Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(rgb(0x2F2F33))) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(w).clip(RoundedCornerShape(2.dp)).background(Brush.horizontalGradient(listOf(rgb(0x1A1A1D), rgb(0xFFFFFF)))))
            }
            Gap(14)
        } else Gap(12)
        if (ride.present("driver")) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Avatar(driver.s("name"), driver.s("avatar"), 56)
                Column(Modifier.weight(1f)) {
                    Text(driver.s("name", "Chauffeur"), style = txt(16f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Stars(driver.d("rating", 5.0))
                        if (driver.i("ratingCount") == 0) Text("Nouveau", style = txt(12f, FontWeight.SemiBold))
                        Text("${driver.i("totalTrips")} courses", style = txt(12f, color = slate))
                    }
                }
                Column(horizontalAlignment = Alignment.End) {
                    val v = driver.o("vehicle")
                    Text(listOf(v.s("color"), v.s("make"), v.s("model")).filter { it.isNotEmpty() }.joinToString(" "), style = txt(13.6f, FontWeight.Bold), maxLines = 1)
                    if (v.s("plate").isNotEmpty()) Text(v.s("plate"), style = txt(12f, FontWeight.SemiBold).copy(fontFamily = FontFamily.Monospace),
                        modifier = Modifier.padding(top = 4.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.08f)).padding(horizontal = 10.dp, vertical = 3.dp))
                }
            }
            Gap(16)
        }
        if ((status == "accepted" || status == "arrived") && ride.s("pin").isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(rgb(0xFFFFFF, 0.10f)).clickable {
                    val cm = Host.app.getSystemService(android.content.ClipboardManager::class.java)
                    cm?.setPrimaryClip(android.content.ClipData.newPlainText("PIN", ride.s("pin")))
                }.padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Lucide.ShieldCheck, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(18.dp))
                Text("Votre code PIN", style = txt(13.6f, FontWeight.SemiBold), modifier = Modifier.padding(start = 8.dp).weight(1f))
                Text(ride.s("pin"), style = txt(20.8f, FontWeight.ExtraBold, accentIcon).copy(letterSpacing = 5.sp))
                Icon(Lucide.Copy, "Copier le code PIN", tint = accentIcon, modifier = Modifier.padding(start = 8.dp).size(14.dp))
            }
            Gap(16)
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
        Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            AddressLine(Lucide.Circle, ride.o("pickup").s("address"))
            AddressLine(Lucide.MapPin, ride.o("dropoff").s("address"))
            Row(Modifier.padding(top = 8.dp)) {
                Text("Course", style = txt(13.6f, color = slate), modifier = Modifier.weight(1f))
                Text("${kmLabel(ride.o("route").d("distanceMeters"))} · ${if (ride.o("route").b("approximate")) "~" else ""}${durationShort(ride.o("route").d("durationSeconds"))} de trajet", style = txt(13.6f))
            }
            Row {
                Text("Tarif (${paymentLabel(ride.o("payment").s("method"))})", style = txt(13.6f, color = slate), modifier = Modifier.weight(1f))
                Text(euro(ride.o("fare").d("total")), style = txt(13.6f, FontWeight.Bold))
            }
        }
        if (status == "arrived") Text(
            "Une annulation maintenant entraîne des frais d’annulation tardive de 3,00 €", style = txt(12f, color = slate),
            textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
        )
    }
}

@Composable
private fun SmallAction(icon: ImageVector, label: String, onClick: () -> Unit) {
    Row(
        Modifier.height(36.dp).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.06f)).border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
            .clickable(onClick = onClick).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(icon, null, tint = Theme.text, modifier = Modifier.size(15.dp))
        Text(label, style = txt(13f, FontWeight.SemiBold))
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

@Composable
private fun AddressLine(icon: ImageVector, text: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(icon, null, tint = rgb(0xFFFFFF), modifier = Modifier.padding(top = 4.dp).size(14.dp))
        Text(text, style = txt(13.6f, color = slate), maxLines = 1, overflow = TextOverflow.Ellipsis)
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
            CloseCircle({ model.lastMessage = null }, 32.dp)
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
