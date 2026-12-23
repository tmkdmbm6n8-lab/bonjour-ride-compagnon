package fr.strasdrive.app.nativeui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material.icons.filled.PowerSettingsNew
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.outlined.Apartment
import androidx.compose.material.icons.outlined.Flight
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Pets
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.ReportProblem
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.outlined.Train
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.cos

// MARK: Fenêtres du site (même habillage)

private val modalBg = rgb(0x141416)
private val modalField = rgb(0x1A1A1D)
private val modalLabel = rgb(0xA4A9B4)
private val ringLine = rgb(0xFFFFFF)

@Composable
fun WebModal(title: String, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val screenH = LocalConfiguration.current.screenHeightDp
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.62f)).blockTouches().tap(onClose), contentAlignment = Alignment.Center) {
        Column(
            Modifier.padding(horizontal = 14.dp).clip(RoundedCornerShape(26.dp)).background(modalBg)
                .border(1.2.dp, ringLine.copy(alpha = 0.28f), RoundedCornerShape(26.dp)).tap { },
        ) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = txt(if (title.length > 16) 20f else 24f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f))
                CloseCircle(onClose)
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
            Column(Modifier.heightIn(max = (screenH * 0.62f).dp).verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp), content = content)
        }
    }
}

/** Fenêtre qui monte du bas de l'écran : idées, signalement, « ? », Mode Destination. */
@Composable
fun BottomModal(title: String, onClose: () -> Unit, subtitle: String = "", content: @Composable ColumnScope.() -> Unit) {
    val screenH = LocalConfiguration.current.screenHeightDp
    val shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    androidx.activity.compose.BackHandler(enabled = LocalTabActive.current, onBack = onClose)
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.62f)).blockTouches().tap(onClose).imePadding(), contentAlignment = Alignment.BottomCenter) {
        Column(Modifier.fillMaxWidth().clip(shape).background(modalBg).border(1.dp, frameLine, shape).tap { }) {
            Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 16.dp, top = 18.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(title, style = txt(21f, FontWeight.Bold, Color.White))
                    if (subtitle.isNotEmpty()) Text(subtitle, style = txt(14f, color = Theme.muted))
                }
                CloseCircle(onClose)
            }
            Column(Modifier.heightIn(max = (screenH * 0.68f).dp).verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp), content = content)
        }
    }
}

/** « Vos idées » et « Signaler un problème » (POST /drivers/me/feedback). */
@Composable
fun FeedbackModal(kind: String, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var message by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var sent by remember { mutableStateOf(false) }
    BottomModal(if (kind == "idea") "Vos idées" else "Signaler un problème", onClose) {
        Text(if (kind == "idea") "Dites-nous ce qui rendrait StrasDrive meilleur." else "Expliquez ce qui ne va pas, en quelques mots.", style = txt(14f, color = Theme.muted))
        BasicTextField(
            message, { message = it.take(2000) }, textStyle = txt(16f, color = Color.White), cursorBrush = SolidColor(Theme.accent),
            modifier = Modifier.fillMaxWidth().height(150.dp).clip(RoundedCornerShape(16.dp)).background(modalField)
                .border(1.dp, frameLine, RoundedCornerShape(16.dp)).padding(14.dp),
        )
        ErrorText(error)
        if (sent) Text(if (kind == "idea") "Idée envoyée" else "Signalement envoyé", style = txt(15f, color = Theme.ok))
        RpButton("Envoyer", busy = sending, enabled = message.trim().isNotEmpty() && !sent) {
            sending = true; error = ""
            scope.launch {
                try {
                    NativeAPI.call("POST", "/drivers/me/feedback", json("kind" to kind, "message" to message.trim()))
                    sent = true
                    delay(700)
                    onClose()
                } catch (e: Exception) { error = e.userMessage() }
                sending = false
            }
        }
    }
}

/** Bouton « ? » : les questions les plus posées, puis l'assistance. */
@Composable
fun FaqModal(onClose: () -> Unit, onSupport: () -> Unit) = BottomModal("Questions fréquentes", onClose) {
    DpFolds(driverFaq)
    RpButton("Contacter l’assistance") { onSupport() }
}

private class Shortcut(val id: String, val label: String, val icon: ImageVector, val place: Place?) { val editable get() = id == "home" || id == "favorite" }

private fun destinationKey(id: String) = "strasdrive.destination.${Session.user.s("id")}.$id"
private fun savedDestination(id: String): Place? = Prefs.json(destinationKey(id))?.let { Place(it.s("address"), it.s("address"), it.d("lat"), it.d("lng")) }
private fun shortcuts() = listOf(
    Shortcut("home", "Maison", Lucide.House, savedDestination("home")),
    Shortcut("favorite", "Favori", Lucide.Star, savedDestination("favorite")),
    Shortcut("center", "Centre-ville", Lucide.Building2, Place("Place Kléber, 67000 Strasbourg", "Place Kléber, 67000 Strasbourg", 48.5833, 7.7458)),
    Shortcut("station", "Gare", Lucide.TrainFront, STATION_PLACE),
    Shortcut("airport", "Aéroport", Lucide.Plane, AIRPORT_PLACE),
)

@Composable
private fun PlaceCircle(icon: ImageVector, on: Boolean) = Box(Modifier.size(44.dp).clip(CircleShape).background(if (on) Color.White else rgb(0x242428)), contentAlignment = Alignment.Center) {
    Icon(icon, null, tint = if (on) Color.Black else Color.White, modifier = Modifier.size(20.dp))
}

/** « Mode Destination » : une autre adresse, ou un lieu de la liste ; le crayon change Maison et Favori. */
@Composable
fun DestinationModal(onClose: () -> Unit, onChanged: () -> Unit) {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var target by remember { mutableStateOf<Place?>(null) }
    var name by remember { mutableStateOf("") }
    var picking by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<Shortcut?>(null) }
    var savedTick by remember { mutableStateOf(0) }
    val places = remember(savedTick) { shortcuts() }
    val st = status
    val active = st?.o("target")?.s("address")?.takeIf { st.b("active") && it.isNotEmpty() }
    val remaining = st?.i("remaining") ?: 0
    LaunchedEffect(Unit) {
        try { status = NativeAPI.call("GET", "/drivers/me/destination"); onChanged() } catch (e: Exception) { error = e.userMessage() }
    }
    fun change(action: String) {
        busy = true; error = ""
        val body = json("action" to action)
        if (action == "activate") target?.let { body.put("target", json("address" to it.address, "lat" to it.lat, "lng" to it.lng)) }
        scope.launch {
            try {
                status = NativeAPI.call("POST", "/drivers/me/destination", body)
                target = null; name = ""
                onChanged()
                if (action == "activate") onClose()
            } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    val left = if (st == null || active != null) "" else if (remaining > 0) "$remaining fois restante${if (remaining > 1) "s" else ""} aujourd’hui" else "Déjà utilisé deux fois aujourd’hui"
    BottomModal(if (active != null) "Mode Destination" else "Où allez-vous ?", onClose, left) {
        if (st == null) { if (error.isEmpty()) Text("Chargement…", style = txt(15f, color = Theme.muted)) }
        else if (active != null) {
            RpText("Vers ${places.firstOrNull { it.place?.address == active }?.label ?: shortAddress(active)}", active)
            RpButton("Arrêter", white = false, busy = busy) { change("deactivate") }
        } else {
            val other = target?.takeIf { t -> places.none { it.place?.address == t.address } }
            Row(
                Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(CircleShape).background(modalField).border(1.dp, if (other != null) Color.White else frameLine, CircleShape)
                    .clickable { editing = null; picking = true }.padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Icon(Lucide.Search, null, tint = Theme.muted, modifier = Modifier.size(19.dp))
                Text(other?.address ?: "Une autre adresse", style = txt(16f, color = if (other == null) Theme.muted else Color.White), maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            }
            Column {
                places.forEachIndexed { index, s ->
                    val on = s.place != null && target?.address == s.place.address
                    if (index > 0) RpLine()
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 64.dp).clickable(enabled = !busy) {
                            error = ""
                            if (s.place == null) { editing = s; picking = true } else { target = s.place; name = s.label }
                        },
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        PlaceCircle(s.icon, on)
                        RpText(s.label, s.place?.address ?: "Ajouter une adresse", Modifier.weight(1f))
                        if (s.editable) Box(Modifier.size(40.dp).clip(CircleShape).clickable { editing = s; picking = true }, contentAlignment = Alignment.Center) { Icon(Lucide.Pencil, "Modifier ${s.label}", tint = Theme.muted, modifier = Modifier.size(17.dp)) }
                        if (on) Icon(Lucide.CircleCheck, null, tint = Color.White, modifier = Modifier.size(21.dp))
                    }
                }
            }
            RpButton(if (target == null) "Activer" else "Activer vers $name", busy = busy, enabled = target != null && remaining > 0) { change("activate") }
        }
        ErrorText(error)
    }
    if (picking) PlaceSearchSheet(editing?.label ?: "Où allez-vous ?", onDismiss = { picking = false }) { p ->
        val address = p.address.ifEmpty { p.name }
        val s = editing
        if (s != null) {
            Prefs.setJson(destinationKey(s.id), json("address" to address, "lat" to p.lat, "lng" to p.lng))
            target = Place(address, address, p.lat, p.lng); name = s.label
            editing = null; savedTick++
        } else { target = Place(address, address, p.lat, p.lng); name = shortAddress(address) }
    }
}

/** Bandeau de l'accueil quand le mode est actif : « Vers Maison » et « Arrêter ». */
@Composable
private fun DestinationBar(address: String, onChanged: () -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    val known = remember(address) { shortcuts().firstOrNull { it.place?.address == address } }
    Row(
        Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 12.dp).clip(RoundedCornerShape(20.dp)).background(rgb(0x141416)).border(1.dp, rgb(0x3E3E42), RoundedCornerShape(20.dp)).tap { }.padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp),
    ) {
        PlaceCircle(known?.icon ?: Lucide.Pin, true)
        RpText("Vers ${known?.label ?: shortAddress(address)}", if (known != null) address else "", Modifier.weight(1f))
        RpSmall("Arrêter", enabled = !busy) {
            busy = true
            scope.launch { try { NativeAPI.call("POST", "/drivers/me/destination", json("action" to "deactivate")); onChanged() } catch (_: Exception) { }; busy = false }
        }
    }
}

// MARK: Accueil chauffeur (hors course)

private val SMALL = 36.dp

@Composable
fun DriverIdleView(model: DriverModel) {
    var modal by remember { mutableStateOf<String?>(null) }
    var showLast by remember { mutableStateOf(false) }
    var goldActive by remember { mutableStateOf(false) }
    var supportOpen by remember { mutableStateOf(false) }
    var statusOpen by remember { mutableStateOf(false) }
    var goldTick by remember { mutableStateOf(0) }
    OnSaved("/drivers/me/gold") { goldTick++ }
    LaunchedEffect(goldTick) {
        try { goldActive = NativeAPI.call("GET", "/drivers/me/gold").o("gold").b("active") } catch (_: Exception) { }
    }
    LaunchedEffect(model.online) { statusOpen = false }

    val petActive = model.driver.s("vehicleClass") == "pet" || model.driver.strings("acceptsClasses").contains("pet")
    val prefs = model.driver.o("tripPrefs")
    val cashActive = if (prefs.present("acceptCash")) prefs.b("acceptCash") else true
    val aim = model.driver.o("destination").o("target").takeIf { model.driver.o("destination").b("active") && it.s("address").isNotEmpty() }
    val destinationActive = aim != null
    // Ligne blanche vers la destination : l'itinéraire est demandé une seule fois par destination.
    var line by remember { mutableStateOf<List<com.mapbox.geojson.Point>>(emptyList()) }
    val aimKey = aim?.let { "${it.d("lat")},${it.d("lng")}" }.orEmpty()
    val located = NativeLocation.last != null
    LaunchedEffect(aimKey, located) {
        line = emptyList()
        val here = NativeLocation.last
        if (aimKey.isEmpty() || here == null) return@LaunchedEffect
        try {
            val points = NativeAPI.call("GET", "/drivers/me/destination?from=${here.latitude},${here.longitude}").optJSONArray("routeGeometry") ?: return@LaunchedEffect
            line = (0 until points.length()).mapNotNull { i -> points.optJSONArray(i)?.takeIf { it.length() >= 2 }?.let { com.mapbox.geojson.Point.fromLngLat(it.optDouble(0), it.optDouble(1)) } }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
    }

    Box(Modifier.fillMaxSize()) {
        MapPane(emptyList(), Modifier.fillMaxSize(), follow = true, online = model.online, showsPerson = false, route = line,
            aim = aim?.let { MapPin(it.s("address"), it.d("lat"), it.d("lng"), kind = PinKind.DROPOFF) })
        Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars)) {
            // Carte du haut : logo, état, boutons Pet / Espèces / Destination, gains du jour.
            // Même section que le site : rayon 24, fond gris, bord gris fin, ombre.
            Column(
                Modifier.padding(12.dp).shadow(24.dp, RoundedCornerShape(24.dp)).clip(RoundedCornerShape(24.dp)).background(rgb(0x141416))
                    .border(1.dp, rgb(0x3E3E42), RoundedCornerShape(24.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Fond noir : un bord blanc fin garde le logo visible.
                    StrasDriveLogo(Modifier.size(24.dp).border(1.dp, rgb(0xEBEBEE), RoundedCornerShape(7.dp)))
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("StrasDrive", style = txt(14f, FontWeight.Bold, Color.White))
                            if (goldActive) Text("Gold", style = txt(9.3f, FontWeight.SemiBold, Color.White),
                                modifier = Modifier.clip(RoundedCornerShape(5.dp)).border(1.dp, Color.White.copy(alpha = 0.45f), RoundedCornerShape(5.dp)).padding(horizontal = 5.dp, vertical = 1.dp))
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                            Box(Modifier.size(6.dp).then(if (model.online) Modifier.shadow(6.dp, CircleShape, ambientColor = Theme.accent, spotColor = Theme.accent) else Modifier)
                                .clip(CircleShape).background(if (model.online) Theme.ok else rgb(0x6F737C)))
                            Text(if (model.online) "EN LIGNE" else "HORS LIGNE", style = txt(10f, FontWeight.SemiBold, if (model.online) Theme.ok else rgb(0xA4A9B4)).copy(letterSpacing = 0.8.sp))
                        }
                    }
                    IslandButton(Lucide.PawPrint, "StrasDrive Pet", petActive, model.toggling == "pet") { model.togglePet() }
                    IslandButton(Lucide.Banknote, "Espèces", cashActive, model.toggling == "cash") { model.toggleCash() }
                    IslandButton(Lucide.Pin, "Mode destination", destinationActive, false) { modal = "destination" }
                }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
                // Gains : appui pour basculer entre « Aujourd'hui » et « Dernière course » (fondu comme le site).
                Column(Modifier.fillMaxWidth().tap { showLast = !showLast }, horizontalAlignment = Alignment.CenterHorizontally) {
                    androidx.compose.animation.Crossfade(showLast, label = "earn") { last ->
                        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(if (last) "Dernière course" else "Aujourd'hui", style = txt(12f, FontWeight.Medium, rgb(0xA4A9B4)))
                            Text(euro(if (last) model.lastRideEarnings else model.todayEarnings), style = txt(15f, FontWeight.Bold, Color.White))
                        }
                    }
                }
            }
            DebtBanner(model)
        }
        // Bas de l'écran : idées, signalement, SOS, GO, FAQ, bande « en ligne ».
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(bottom = if (model.online) 12.dp else 14.dp), verticalAlignment = Alignment.Bottom) {
                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    RoundButton(Lucide.LightbulbFilled, "Vos idées", rgb(0xFFFFFF), rgb(0x78787C)) { modal = "idea" }
                    RoundButton(Lucide.TriangleAlert, "Signaler un problème", rgb(0xFFFFFF), rgb(0x78787C)) { modal = "report" }
                    Box(
                        Modifier.size(44.dp).clip(CircleShape).background(rgb(0x141416)).border(1.dp, rgb(0xFF5C5C, 0.4f), CircleShape).clickable { modal = "sos" },
                        contentAlignment = Alignment.Center,
                    ) { Text("SOS", style = txt(12f, FontWeight.ExtraBold, rgb(0xFF5C5C))) }
                }
                Spacer(Modifier.weight(1f))
                if (!model.online) GoButton(model)
                Spacer(Modifier.weight(1f))
                RoundButton(Lucide.CircleHelp, "Aide", Color.White, rgb(0x78787C)) { modal = "faq" }
            }
            if (aim != null) DestinationBar(aim.s("address")) { model.reloadProfile() }
            AnimatedVisibility(model.online, enter = slideInVertically { it }, exit = slideOutVertically { it }) {
                OnlineStrip(model, statusOpen) { statusOpen = !statusOpen }
            }
        }
        // Message centré sous la carte du haut : il s'efface seul après 4 s, ou d'un appui.
        if (model.error.isNotEmpty()) {
            LaunchedEffect(model.error) { delay(4000); model.error = "" }
            Box(
                Modifier.align(Alignment.TopCenter).windowInsetsPadding(WindowInsets.statusBars).padding(top = 140.dp, start = 24.dp, end = 24.dp)
                    .clip(RoundedCornerShape(16.dp)).background(Theme.raised).border(1.dp, Theme.danger.copy(alpha = 0.5f), RoundedCornerShape(16.dp))
                    .clickable { model.error = "" }.padding(horizontal = 18.dp, vertical = 12.dp),
            ) { Text(model.error, style = txt(14f, FontWeight.SemiBold, Color.White), textAlign = TextAlign.Center) }
        }
        when (modal) {
            "idea", "report" -> FeedbackModal(modal!!) { modal = null }
            "faq" -> FaqModal(onClose = { modal = null }, onSupport = { modal = null; supportOpen = true })
            "destination" -> DestinationModal(onClose = { modal = null }, onChanged = { model.reloadProfile() })
            "sos" -> SOSView { modal = null }
        }
    }
    if (supportOpen) FullSheet({ supportOpen = false }) { DriverSupportView(onClose = { supportOpen = false }) }
}

/** Règle serveur : à −20 € de solde ou moins, plus de courses en espèces ; sous −25 €, plus de passage en ligne. */
@Composable
private fun DebtBanner(model: DriverModel) {
    val balance = model.walletBalance ?: return
    if (model.driver.b("cashDebtExempt") || balance > -20) return
    val blocked = balance < -25
    val orange = Theme.warning
    Row(
        Modifier.padding(horizontal = 12.dp, vertical = 8.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Theme.raised)
            .border(1.dp, orange.copy(alpha = 0.6f), RoundedCornerShape(14.dp)).padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Filled.Warning, null, tint = orange, modifier = Modifier.size(20.dp))
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(if (blocked) "Solde à régulariser" else "Courses en espèces suspendues", style = txt(15f, FontWeight.Bold, Color.White))
            Text(
                if (blocked) "Votre solde est de ${euro(balance)}. En dessous de −25 €, vous ne pouvez plus passer en ligne. Rechargez votre solde pour recevoir des courses."
                else "Votre solde est de ${euro(balance)}. À partir de −20 €, vous ne recevez plus de courses payées en espèces. Rechargez votre solde pour les recevoir à nouveau.",
                style = txt(13f, color = Color.White.copy(alpha = 0.8f)),
            )
        }
    }
}

/** 34 px, fond gris ; allumé = contour blanc, éteint = contour gris. */
@Composable
private fun IslandButton(icon: ImageVector, label: String, active: Boolean, busy: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.size(34.dp).alpha(if (busy) 0.6f else 1f).clip(CircleShape).background(rgb(0x242428))
            .border(1.5.dp, if (active) Color.White else rgb(0x2F2F33), CircleShape).clickable(enabled = !busy, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, label, tint = if (active) Color.White else rgb(0xA4A9B4), modifier = Modifier.size(18.dp)) }
}

/** Boutons latéraux : 44 px, fond gris, contour gris. */
@Composable
private fun RoundButton(icon: ImageVector, label: String, tint: Color, ring: Color, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).shadow(10.dp, CircleShape).clip(CircleShape).background(rgb(0x141416)).border(1.dp, ring, CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, label, tint = tint, modifier = Modifier.size(19.dp)) }
}

@Composable
private fun GoButton(model: DriverModel) {
    val t = rememberInfiniteTransition(label = "go")
    val phase by t.animateFloat(0f, 1f, infiniteRepeatable(tween(8000, easing = LinearEasing)), label = "ring")
    Box(Modifier.size(130.dp, 90.dp).offset(y = (-8).dp).silentClickable(enabled = !model.busy) { model.goOnline(true) }, contentAlignment = Alignment.Center) {
        if (!model.busy) {
            for (o in listOf(0f, 0.5f)) {
                val p = (phase + o) % 1f
                val opacity = if (p < 0.2f) 0.6f * (p / 0.2f) else 0.6f * (1 - (p - 0.2f) / 0.8f)
                Box(Modifier.size(93.dp, 55.dp).scale(1f + 0.45f * p).alpha(opacity).border(2.dp, Theme.accent, CircleShape))
            }
        }
        // Comme le site : 93 × 55, fond noir, contour blanc fin.
        Box(
            Modifier.size(93.dp, 55.dp).clip(CircleShape).background(Color.Black).border(1.dp, Color.White.copy(alpha = 0.4f), CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            if (model.busy) Spinner(Color.White, 20.dp) else Text("GO", style = txt(16f, FontWeight.ExtraBold, Color.White).copy(letterSpacing = 1.sp))
        }
    }
}

@Composable
private fun OnlineStrip(model: DriverModel, open: Boolean, toggle: () -> Unit) {
    val screenH = LocalConfiguration.current.screenHeightDp
    val panelH = maxOf(210f, screenH * 0.5f - 150f).dp
    Column(
        Modifier.fillMaxWidth().background(Color.Black).pointerInput(open) {
            var total = 0f
            detectVerticalDragGestures(onDragStart = { total = 0f }, onDragEnd = {
                if (total < -45 && !open) toggle() else if (total > 45 && open) toggle()
            }) { _, dy -> total += dy / density }
        },
    ) {
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).tap(toggle), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f).heightIn(min = 64.dp)) {
                WaveSweep(Modifier.matchParentSize())
                Column(Modifier.padding(horizontal = 18.dp).align(Alignment.CenterStart), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("Vous êtes en ligne", style = txt(14f, FontWeight.Medium, Color.White))
                    Text("En attente d’une course", style = txt(11f, color = Color(0.6f, 0.6f, 0.6f)))
                }
            }
            Column(Modifier.padding(end = 18.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Icon(Icons.Filled.KeyboardArrowUp, null, tint = Color(0.8f, 0.8f, 0.8f), modifier = Modifier.size(18.dp).rotate(if (open) 180f else 0f))
                SonarRadar(Modifier.size(30.dp))
            }
        }
        AnimatedVisibility(open, enter = expandVertically(tween(400, easing = FastOutSlowInEasing), Alignment.Top), exit = shrinkVertically(tween(400, easing = FastOutSlowInEasing), Alignment.Top)) {
            Column(Modifier.fillMaxWidth().height(panelH).padding(horizontal = 20.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.padding(top = 14.dp).size(7.dp).clip(CircleShape).background(Theme.ok))
                Text("Prêt pour votre prochaine course", style = txt(15f, FontWeight.Medium, Color.White))
                Text(
                    "Vous recevrez les nouvelles demandes ici. Vos clients privés peuvent voir votre position approximative tant que vous êtes en ligne.",
                    style = txt(12f, color = rgb(0xA4A9B4)), textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 320.dp),
                )
                Spacer(Modifier.weight(1f))
                Box(Modifier.clip(CircleShape).silentClickable(enabled = !model.busy) { model.goOnline(false) }) { PowerOrbit() }
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}

// MARK: Animations de l'état « en ligne » (identiques au site)

/** Radar : 3 cercles, croix, balayage tournant (1 tour / 4 s), vert « en ligne ». */
@Composable
fun SonarRadar(modifier: Modifier) {
    val c = Theme.ok
    val t = rememberInfiniteTransition(label = "radar")
    val angle by t.animateFloat(0f, 360f, infiniteRepeatable(tween(4000, easing = LinearEasing)), label = "sweep")
    Canvas(modifier) {
        val r = size.minDimension / 2
        drawCircle(c.copy(alpha = 0.9f), r - 0.5f, style = Stroke(1f))
        drawCircle(c.copy(alpha = 0.55f), r * 0.66f, style = Stroke(1f))
        drawCircle(c.copy(alpha = 0.4f), r * 0.33f, style = Stroke(1f))
        drawLine(c.copy(alpha = 0.35f), Offset(center.x, 0f), Offset(center.x, size.height), 1f)
        drawLine(c.copy(alpha = 0.35f), Offset(0f, center.y), Offset(size.width, center.y), 1f)
        rotate(angle - 90f) {
            drawCircle(Brush.sweepGradient(0f to c.copy(alpha = 0f), 0.7f to c.copy(alpha = 0f), 1f to c.copy(alpha = 0.7f)), r)
        }
    }
}

/** Vague lumineuse qui traverse la bande pendant les derniers 32 % de chaque cycle de 4 s. */
@Composable
fun WaveSweep(modifier: Modifier) {
    val t = rememberInfiniteTransition(label = "wave")
    val phase by t.animateFloat(0f, 1f, infiniteRepeatable(tween(4000, easing = LinearEasing)), label = "phase")
    Canvas(modifier) {
        if (phase <= 0.68f) return@Canvas
        val p = (phase - 0.68f) / 0.32f
        val w = size.width * 0.6f
        val x = (0.45f - 1.45f * p) * size.width
        drawRect(
            Brush.horizontalGradient(listOf(Color.Transparent, Theme.ok.copy(alpha = 0.16f * (1 - p * 0.6f)), Color.Transparent), startX = x, endX = x + w),
            topLeft = Offset(x, 0f), size = Size(w, size.height),
        )
    }
}

/** Bouton rouge d'arrêt avec anneau orbital (arcs haut/bas, -60° ↔ 120°, 8 s). */
@Composable
fun PowerOrbit() {
    val red = rgb(0xFF5C5C)
    val t = rememberInfiniteTransition(label = "orbit")
    val phase by t.animateFloat(0f, 1f, infiniteRepeatable(tween(8000, easing = LinearEasing), RepeatMode.Restart), label = "p")
    Box(Modifier.size(96.dp), contentAlignment = Alignment.Center) {
        Box(Modifier.size(72.dp).clip(CircleShape).background(Brush.verticalGradient(listOf(rgb(0x2A0B0E), rgb(0x141416)))).border(1.5.dp, red.copy(alpha = 0.45f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.PowerSettingsNew, "Passer hors ligne", tint = red, modifier = Modifier.size(32.dp))
        }
        val eased = 0.5f - 0.5f * cos(phase * 2 * Math.PI).toFloat()
        Canvas(Modifier.size(88.dp)) {
            rotate(-60f + 180f * eased) {
                val st = Stroke(3.dp.toPx(), cap = StrokeCap.Round)
                drawArc(red, 225f, 90f, false, style = st)
                drawArc(red, 45f, 90f, false, style = st)
            }
        }
    }
}

