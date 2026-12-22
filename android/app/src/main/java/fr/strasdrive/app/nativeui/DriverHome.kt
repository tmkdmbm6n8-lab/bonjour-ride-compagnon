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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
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
                Text(title, style = txt(24f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f))
                RingClose(onClose)
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
            Column(Modifier.heightIn(max = (screenH * 0.72f).dp).verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp), content = content)
        }
    }
}

@Composable
private fun RingClose(onClose: () -> Unit) {
    Box(Modifier.size(44.dp).clip(CircleShape).border(1.2.dp, ringLine.copy(alpha = 0.45f), CircleShape).clickable(onClick = onClose), contentAlignment = Alignment.Center) {
        Icon(Icons.Filled.Close, "Fermer", tint = Theme.text, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun ModalPill(title: String, enabled: Boolean = true, outlined: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.fillMaxWidth().height(56.dp).clip(CircleShape)
            .background(if (outlined) Color.Transparent else if (enabled) Theme.accent else Color(0.06f, 0.06f, 0.06f))
            .then(if (outlined) Modifier.border(1.2.dp, Color.White.copy(alpha = 0.18f), CircleShape) else Modifier)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Text(title, style = txt(18f, FontWeight.SemiBold, if (outlined) Color.White else if (enabled) Color.Black else Color.White.copy(alpha = 0.4f))) }
}

/** « Vos idées » et « Signaler un problème » (POST /drivers/me/feedback). */
@Composable
fun FeedbackModal(kind: String, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var message by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var sent by remember { mutableStateOf(false) }
    WebModal(if (kind == "idea") "Vos idées" else "Signaler un problème", onClose) {
        Text(if (kind == "idea") "Votre idée" else "Décrivez le problème", style = txt(20f, FontWeight.SemiBold, modalLabel))
        BasicTextField(
            message, { message = it }, textStyle = txt(16f, color = Color.White), cursorBrush = SolidColor(Theme.accent),
            modifier = Modifier.fillMaxWidth().height(150.dp).clip(RoundedCornerShape(18.dp)).background(modalField)
                .border(1.5.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(18.dp)).padding(12.dp),
        )
        ErrorText(error)
        if (sent) Text(if (kind == "idea") "Idée envoyée" else "Signalement envoyé", style = txt(15f, color = Theme.ok))
        val ok = message.trim().isNotEmpty() && !sending
        ModalPill(if (sending) "Envoi…" else "Envoyer", enabled = ok) {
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

/** « Assistance Chauffeur & FAQ » : fenêtre compacte en bas d'écran, tout est visible sans défiler. */
@Composable
fun FaqModal(onClose: () -> Unit, onSupport: () -> Unit) {
    val items = listOf(
        "Comment fonctionne l'attribution des courses ?" to "Chaque course est d'abord proposée au chauffeur le plus proche, seul pendant 5 secondes, puis à deux autres chauffeurs proches ; elle reste ouverte 15 secondes et le premier qui accepte la prend. Vous pouvez accepter depuis la notification, ou refuser sans aucune pénalité. Pour que chacun ait sa part, un chauffeur qui gagne nettement plus par heure en ligne que les autres peut laisser passer son tour. Votre position doit être à jour pour recevoir des courses. Si une attribution vous semble injuste, demandez à l'assistance : une personne la réexamine.",
        "Puis-je refuser les paiements en espèces ?" to "Oui, utilisez le bouton Billet en haut à droite pour désactiver ou réactiver les courses en espèces à tout moment.",
        "Où trouver ma feuille de route ?" to "Dès qu'une course est acceptée, le bouton \"Feuille de route\" s'affiche directement sur votre écran de navigation pour justification légale immédiate.",
        "Quand sont versés mes gains ?" to "Les virements automatiques sont émis chaque lundi à minuit directement sur votre compte bancaire.",
    )
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.62f)).blockTouches().tap(onClose), contentAlignment = Alignment.BottomCenter) {
        Column(
            Modifier.padding(6.dp).clip(RoundedCornerShape(26.dp)).background(modalBg).border(1.2.dp, ringLine.copy(alpha = 0.28f), RoundedCornerShape(26.dp))
                .tap { }.padding(horizontal = 16.dp, vertical = 18.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Assistance Chauffeur & FAQ", style = txt(20f, FontWeight.Bold, Color.White), maxLines = 1, modifier = Modifier.weight(1f))
                RingClose(onClose)
            }
            for ((q, a) in items) {
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(16.dp))
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Text(q, style = txt(15f, FontWeight.Bold, Color.White))
                    Text(a, style = txt(14f, color = rgb(0xA4A9B4)).copy(lineHeight = 19.sp))
                }
            }
            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.weight(1f).height(44.dp).clip(CircleShape).border(1.2.dp, Color.White.copy(alpha = 0.18f), CircleShape).clickable(onClick = onSupport), contentAlignment = Alignment.Center) {
                    Text("Contacter le support", style = txt(16f, FontWeight.SemiBold, Color.White), maxLines = 1)
                }
                Box(Modifier.weight(1f).height(44.dp).clip(CircleShape).background(Color(0.04f, 0.04f, 0.05f)).clickable(onClick = onClose), contentAlignment = Alignment.Center) {
                    Text("Compris", style = txt(16f, FontWeight.SemiBold, Color.White))
                }
            }
        }
    }
}

/** « Mode Destination » : raccourcis, recherche d'adresse, Activer / Désactiver. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun DestinationModal(onClose: () -> Unit, onChanged: () -> Unit) {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var target by remember { mutableStateOf<Place?>(null) }
    var picking by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<String?>(null) }
    var savedTick by remember { mutableStateOf(0) }
    val storeKey = "strasdrive.destination.${Session.user.s("id")}."
    fun saved(id: String): Place? = Prefs.json(storeKey + id)?.let { Place(it.s("address"), it.s("address"), it.d("lat"), it.d("lng")) }
    data class Shortcut(val id: String, val label: String, val icon: ImageVector, val place: Place?)
    val shortcuts = remember(savedTick) {
        listOf(
            Shortcut("home", "Maison", Icons.Outlined.Home, saved("home")),
            Shortcut("favorite", "Favori", Icons.Outlined.StarOutline, saved("favorite")),
            Shortcut("center", "Centre-ville", Icons.Outlined.Apartment, Place("Place Kléber, 67000 Strasbourg", "Place Kléber, 67000 Strasbourg", 48.5833, 7.7458)),
            Shortcut("station", "Gare", Icons.Outlined.Train, Place("Gare de Strasbourg", "Gare de Strasbourg", 48.5851, 7.7346)),
            Shortcut("airport", "Aéroport", Icons.Outlined.Flight, Place("Aéroport de Strasbourg · SXB", "Aéroport de Strasbourg · SXB", 48.5385, 7.6282)),
        )
    }
    val st = status
    val isActive = (st?.b("active") ?: false) && (st?.o("target")?.s("address") ?: "").isNotEmpty()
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
                if (action == "deactivate") target = null
                onChanged()
            } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    val muted = rgb(0xA4A9B4)
    WebModal("Mode Destination", onClose) {
        if (st == null) {
            Text(error.ifEmpty { "Chargement des activations…" }, style = txt(16f, color = if (error.isEmpty()) modalLabel else Theme.danger))
        } else {
            Text("$remaining / 2 activations restantes aujourd’hui", style = txt(20f, color = muted))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (s in shortcuts) {
                    val selected = s.place != null && (if (isActive) st.o("target").s("address") else target?.address) == s.place.address
                    Column(
                        Modifier.weight(1f).combinedClickable(
                            onClick = {
                                error = ""
                                when {
                                    s.place == null -> { editing = s.id; picking = true }
                                    isActive -> error = "Désactivez d’abord la destination en cours."
                                    remaining <= 0 -> error = "Vous avez utilisé vos deux activations du jour."
                                    else -> target = s.place
                                }
                            },
                            onLongClick = { if (s.id == "home" || s.id == "favorite") { editing = s.id; picking = true } },
                        ),
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(
                            Modifier.size(58.dp).clip(RoundedCornerShape(16.dp)).background(if (selected) Theme.accent.copy(alpha = 0.12f) else rgb(0x1A1A1D))
                                .border(1.4.dp, if (selected) Theme.accent else Color.White.copy(alpha = 0.12f), RoundedCornerShape(16.dp)),
                            contentAlignment = Alignment.Center,
                        ) { Icon(s.icon, s.label, tint = if (selected) Theme.accent else Color(0.85f, 0.85f, 0.85f), modifier = Modifier.size(22.dp)) }
                        Text(s.label, style = txt(12.5f, color = Color(0.85f, 0.85f, 0.85f)), maxLines = 1)
                    }
                }
            }
            Text("Appui long sur Maison ou Favori pour modifier l’adresse.", style = txt(16f, color = muted))
            if (isActive) {
                Text("Destination active", style = txt(17f, FontWeight.Bold, Color.White))
                Text(st.o("target").s("address"), style = txt(15f, color = modalLabel))
                ModalPill("Désactiver", enabled = !busy, outlined = true) { change("deactivate") }
            } else if (remaining > 0) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 62.dp).clip(RoundedCornerShape(22.dp)).background(modalField)
                        .border(1.5.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(22.dp)).clickable { editing = null; picking = true }
                        .padding(horizontal = 18.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(Icons.Outlined.PushPin, null, tint = Color(0.6f, 0.6f, 0.6f))
                    Text(target?.address ?: "Rechercher une adresse", style = txt(18f, color = if (target == null) Color(0.55f, 0.55f, 0.55f) else Color.White), maxLines = 1)
                }
                ModalPill("Activer", enabled = target != null && !busy) { change("activate") }
            }
            ErrorText(error)
        }
    }
    if (picking) PlaceSearchSheet(if (editing == null) "Ma destination" else "Adresse", onDismiss = { picking = false }) { p ->
        val address = p.address.ifEmpty { p.name }
        val id = editing
        if (id != null) {
            Prefs.setJson(storeKey + id, json("address" to address, "lat" to p.lat, "lng" to p.lng))
            editing = null; savedTick++
        } else target = Place(address, address, p.lat, p.lng)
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
    LaunchedEffect(Unit) {
        try { goldActive = NativeAPI.call("GET", "/drivers/me/gold").o("gold").b("active") } catch (_: Exception) { }
    }
    LaunchedEffect(model.online) { statusOpen = false }

    val petActive = model.driver.s("vehicleClass") == "pet" || model.driver.strings("acceptsClasses").contains("pet")
    val prefs = model.driver.o("tripPrefs")
    val cashActive = if (prefs.present("acceptCash")) prefs.b("acceptCash") else true
    val destinationActive = model.driver.o("destination").b("active")

    Box(Modifier.fillMaxSize()) {
        MapPane(emptyList(), Modifier.fillMaxSize(), follow = true, online = model.online)
        Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars)) {
            // Carte du haut : logo, état, boutons Pet / Espèces / Destination, gains du jour.
            // .drv-cockpit-hud du site : rayon 24, fond rgba(14,16,22,.78), bord blanc 8 %, ombre.
            Column(
                Modifier.padding(12.dp).shadow(24.dp, RoundedCornerShape(24.dp)).clip(RoundedCornerShape(24.dp)).background(rgb(0x141416, 0.92f))
                    .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(24.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    StrasDriveLogo(Modifier.size(24.dp))
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("StrasDrive", style = txt(14f, FontWeight.Bold, Color.White))
                            if (goldActive) Text("Gold", style = txt(9.3f, FontWeight.SemiBold, rgb(0xE5B869)),
                                modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(rgb(0xE5B869, 0.12f)).border(1.dp, rgb(0xE5B869, 0.55f), RoundedCornerShape(5.dp)).padding(horizontal = 5.dp, vertical = 1.dp))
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
                    RoundButton(Lucide.Lightbulb, "Vos idées", rgb(0xFFFFFF), Color.White.copy(alpha = 0.08f)) { modal = "idea" }
                    RoundButton(Lucide.TriangleAlert, "Signaler un problème", rgb(0xFFFFFF), rgb(0xFFFFFF, 0.4f)) { modal = "report" }
                    Box(
                        Modifier.size(44.dp).clip(CircleShape).background(rgb(0x141416, 0.88f)).border(1.dp, rgb(0xFF5C5C, 0.4f), CircleShape).clickable { modal = "sos" },
                        contentAlignment = Alignment.Center,
                    ) { Text("SOS", style = txt(12f, FontWeight.ExtraBold, rgb(0xFF5C5C))) }
                }
                Spacer(Modifier.weight(1f))
                if (!model.online) GoButton(model)
                Spacer(Modifier.weight(1f))
                RoundButton(Lucide.CircleHelp, "Aide", Color.White, Color.White.copy(alpha = 0.08f)) { modal = "faq" }
            }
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
    if (supportOpen) FullSheet({ supportOpen = false }, title = "Assistance") { val n = remember { NavStack() }; NavHost(n) { SupportView(showBack = false) } }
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

/** .drv-island-btn : 34 px ; actif = fond or 20 %, bord #F3F4F6 et halo. */
@Composable
private fun IslandButton(icon: ImageVector, label: String, active: Boolean, busy: Boolean, onClick: () -> Unit) {
    val glow by androidx.compose.animation.core.animateFloatAsState(if (active) 1f else 0f, tween(250), label = "glow")
    Box(
        Modifier.size(34.dp).alpha(if (busy) 0.6f else 1f).shadow((8 * glow).dp, CircleShape, ambientColor = rgb(0xFFFFFF), spotColor = rgb(0xFFFFFF))
            .clip(CircleShape).background(if (active) rgb(0xFFFFFF, 0.2f) else Color.White.copy(alpha = 0.06f))
            .border(1.5.dp, if (active) rgb(0xFFFFFF) else Color.White.copy(alpha = 0.1f), CircleShape).clickable(enabled = !busy, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, label, tint = if (active) Color.White else rgb(0xA4A9B4), modifier = Modifier.size(18.dp)) }
}

/** Boutons latéraux du site : 44 px, fond rgba(14,16,22,.88). */
@Composable
private fun RoundButton(icon: ImageVector, label: String, tint: Color, ring: Color, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).shadow(10.dp, CircleShape).clip(CircleShape).background(rgb(0x141416, 0.88f)).border(1.dp, ring, CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, label, tint = tint, modifier = Modifier.size(19.dp)) }
}

@Composable
private fun GoButton(model: DriverModel) {
    val t = rememberInfiniteTransition(label = "go")
    val phase by t.animateFloat(0f, 1f, infiniteRepeatable(tween(8000, easing = LinearEasing)), label = "ring")
    Box(Modifier.size(130.dp, 90.dp).offset(y = (-8).dp).clickable(enabled = !model.busy) { model.goOnline(true) }, contentAlignment = Alignment.Center) {
        if (!model.busy) {
            for (o in listOf(0f, 0.5f)) {
                val p = (phase + o) % 1f
                val opacity = if (p < 0.2f) 0.6f * (p / 0.2f) else 0.6f * (1 - (p - 0.2f) / 0.8f)
                Box(Modifier.size(93.dp, 55.dp).scale(1f + 0.45f * p).alpha(opacity).border(2.dp, Theme.accent, CircleShape))
            }
        }
        // .drv-go-btn.is-offline : 93 × 55, dégradé #1F1B11 → #12100A, bord or 40 %, anneau #FACC15 2 px.
        Box(
            Modifier.size(93.dp, 55.dp).border(2.dp, rgb(0xFFFFFF), CircleShape).padding(2.dp).clip(CircleShape)
                .background(Color.White),
            contentAlignment = Alignment.Center,
        ) {
            if (model.busy) Spinner(Color.Black, 20.dp) else Text("GO", style = txt(16f, FontWeight.ExtraBold, Color.Black).copy(letterSpacing = 1.sp))
        }
    }
}

@Composable
private fun OnlineStrip(model: DriverModel, open: Boolean, toggle: () -> Unit) {
    val screenH = LocalConfiguration.current.screenHeightDp
    val panelH = maxOf(210f, screenH * 0.5f - 150f).dp
    Column(
        Modifier.fillMaxWidth().background(rgb(0x141416)).pointerInput(open) {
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
                Box(Modifier.clip(CircleShape).clickable(enabled = !model.busy) { model.goOnline(false) }) { PowerOrbit() }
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

