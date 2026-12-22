package fr.strasdrive.app.nativeui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Calendar
import java.util.Date

// Onglet Réservation passager : copie de PassengerTraffic (vols / trains + formulaire de réservation).

private val AIRPORT = Place("Aéroport de Strasbourg · SXB", "Aéroport de Strasbourg · SXB", 48.5385, 7.6282)
private val STATION = Place("Gare de Strasbourg", "Gare de Strasbourg", 48.5851, 7.7346)
private val WEEKDAYS = listOf("Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi")
private val surface = rgb(0x1A1A1D)
private val line = Color.White.copy(alpha = 0.1f)
private val text2 = rgb(0xA4A9B4)
private val goldT = rgb(0xFFFFFF)

@Composable
fun TransportView() {
    val scope = rememberCoroutineScope()
    var accordion by remember { mutableStateOf<String?>(null) }
    var direction by remember { mutableStateOf("arrival") }
    var board by remember { mutableStateOf<Json?>(null) }
    var boardError by remember { mutableStateOf("") }
    var boardTick by remember { mutableIntStateOf(0) }
    var bookingType by remember { mutableStateOf("onetime") }
    var selectedTransport by remember { mutableStateOf<Json?>(null) }
    var pickup by remember { mutableStateOf<Place?>(null) }
    var dropoff by remember { mutableStateOf<Place?>(null) }
    var scheduledAt by remember { mutableStateOf<Long?>(null) }
    var weekday by remember { mutableIntStateOf(1) }
    var recurringTime by remember { mutableStateOf("08:00") }
    var vehicle by remember { mutableStateOf("economy") }
    var payment by remember { mutableStateOf("cash") }
    var estimates by remember { mutableStateOf<Json?>(null) }
    var estimating by remember { mutableStateOf(false) }
    var showMine by remember { mutableStateOf(false) }
    var requests by remember { mutableStateOf(listOf<Json>()) }
    var resLoading by remember { mutableStateOf(true) }
    var resError by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf("") }
    var success by remember { mutableStateOf("") }
    var locating by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf<String?>(null) }
    var editing by remember { mutableStateOf<Json?>(null) }
    var cancelId by remember { mutableStateOf<String?>(null) }
    val scroll = rememberScrollState()

    LaunchedEffect(boardTick) {
        while (true) {
            val day = java.time.LocalDate.now(java.time.ZoneId.of("Europe/Paris")).toString()
            try { board = NativeAPI.call("GET", "/riders/me/transport-board?day=$day"); boardError = "" } catch (e: Exception) { boardError = e.userMessage() }
            delay(60_000)
        }
    }
    LaunchedEffect(Unit) {
        while (true) {
            try { requests = NativeAPI.call("GET", "/riders/me/scheduled-requests").a("requests"); resError = "" } catch (e: Exception) { resError = e.userMessage() }
            resLoading = false
            delay(30_000)
        }
    }
    LaunchedEffect(pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng) {
        val p = pickup; val d = dropoff
        estimates = null
        if (p == null || d == null) { estimating = false; return@LaunchedEffect }
        estimating = true
        try {
            val res = NativeAPI.call("POST", "/rides/estimate", json("pickup" to json("lat" to p.lat, "lng" to p.lng), "dropoff" to json("lat" to d.lat, "lng" to d.lng)))
            if (res.present("estimates")) estimates = res.o("estimates")
        } catch (_: Exception) { }
        estimating = false
    }

    fun selectTransport(item: Json) {
        val hub = if (item.s("kind") == "flight") AIRPORT else STATION
        selectedTransport = item; bookingType = "onetime"; errorMessage = ""; success = ""
        val target = parseIso(item.s("estimated").ifEmpty { item.s("scheduled") })?.time ?: return
        if (item.s("direction") == "arrival") { pickup = hub; scheduledAt = target + 20 * 60_000 }
        else { dropoff = hub; scheduledAt = target - (if (item.s("kind") == "flight") 105 else 40) * 60_000L }
        scope.launch { delay(150); scroll.animateScrollTo(scroll.maxValue) }
    }

    fun locate() {
        locating = true; errorMessage = ""
        NativeLocation.start(background = false)
        scope.launch {
            var waited = 0
            while (NativeLocation.last == null && waited < 10) { delay(1000); waited++ }
            val here = NativeLocation.last
            if (here == null) { errorMessage = "Impossible d’obtenir votre position — autorisez la localisation"; locating = false; return@launch }
            var address = "Ma position"
            try { NativeAPI.call("GET", "/geo/search?reverse=1&lat=${here.latitude}&lng=${here.longitude}").a("results").firstOrNull()?.let { address = it.s("address", address) } } catch (_: Exception) { }
            pickup = Place(address, address, here.latitude, here.longitude)
            locating = false
        }
    }

    fun book() {
        val p = pickup; val d = dropoff
        if (p == null || d == null || busy) { errorMessage = "Veuillez renseigner les adresses de départ et de destination."; return }
        val price = estimates?.o(vehicle)?.takeIf { it.present("total") }?.d("total")
        val payload = if (bookingType == "recurring") json(
            "kind" to "recurring", "pickupAddress" to p.address, "dropoffAddress" to d.address, "weekday" to weekday, "localTime" to recurringTime,
            "paymentMethod" to payment, "estimatedPrice" to price,
        ) else {
            val at = scheduledAt
            if (at == null || at <= System.currentTimeMillis()) { errorMessage = "Veuillez sélectionner une date et heure de départ future."; return }
            json(
                "kind" to "transport", "pickupAddress" to p.address, "dropoffAddress" to d.address,
                "transportType" to (selectedTransport?.s("kind")?.ifEmpty { null } ?: "flight"),
                "transportNumber" to (selectedTransport?.s("number")?.ifEmpty { null } ?: "RESERVATION"),
                "scheduledAt" to isoOf(at), "paymentMethod" to payment, "estimatedPrice" to price,
            )
        }
        busy = true; errorMessage = ""; success = ""
        scope.launch {
            try {
                val res = NativeAPI.call("POST", "/riders/me/scheduled-requests", payload)
                if (res.present("request")) requests = listOf(res.o("request")) + requests
                success = "Votre réservation a été enregistrée avec succès !"
                selectedTransport = null; pickup = null; dropoff = null; scheduledAt = null
            } catch (e: Exception) { errorMessage = e.userMessage() }
            busy = false
        }
    }

    Column(
        Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(scroll)
            .padding(start = 18.dp, end = 18.dp, top = 24.dp, bottom = 60.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Lucide.CalendarClock, null, tint = goldT, modifier = Modifier.size(26.dp))
            Text("Réservation", style = txt(24f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f))
            IconSquare(Lucide.RefreshCw, "Actualiser") { boardTick++ }
        }
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (showMine) goldT.copy(alpha = 0.15f) else surface)
                .border(1.dp, if (showMine) goldT else line, RoundedCornerShape(14.dp)).clickable { showMine = !showMine }.padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(9.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Lucide.CalendarDays, null, tint = if (showMine) goldT else Color.White, modifier = Modifier.size(18.dp))
            Text("Mes réservations${if (requests.isNotEmpty()) " (${requests.size})" else ""}", style = txt(15f, FontWeight.SemiBold, if (showMine) goldT else Color.White))
        }
        if (showMine) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (resLoading) Text("Chargement des réservations…", style = txt(13.6f, color = Theme.muted))
            ErrorText(resError)
            if (!resLoading && requests.isEmpty()) Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(surface).padding(24.dp), contentAlignment = Alignment.Center) {
                Text("Aucune réservation enregistrée pour le moment.", style = txt(14f, color = Theme.muted), textAlign = TextAlign.Center)
            }
            for (req in requests) RequestCard(req, onEdit = { editing = req }, onCancel = { cancelId = req.s("id") })
        }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Brush.linearGradient(listOf(goldT.copy(alpha = 0.12f), rgb(0x1A1A1D, 0.85f))))
                .border(1.dp, goldT.copy(alpha = 0.25f), RoundedCornerShape(16.dp)).padding(horizontal = 20.dp, vertical = 16.dp),
        ) {
            Text("✈️ Vous avez un vol ou un train à prendre ?", style = txt(15f, FontWeight.Bold, goldT))
            Text("Réservez en un clic sur votre trajet ci-dessous : les adresses et horaires s'adaptent automatiquement.", style = txt(13f, color = text2), modifier = Modifier.padding(top = 4.dp))
        }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for ((kind, label, icon) in listOf(Triple("flight", "Vols · Aéroport d'Entzheim", Lucide.Plane), Triple("train", "Trains · Gare Centrale", Lucide.TrainFront))) {
                val open = accordion == kind
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(surface).border(1.dp, if (open) goldT.copy(alpha = 0.4f) else line, RoundedCornerShape(16.dp))) {
                    Row(Modifier.fillMaxWidth().clickable { accordion = if (open) null else kind }.padding(horizontal = 18.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(icon, null, tint = goldT, modifier = Modifier.size(20.dp))
                        Text(label, style = txt(15.5f, FontWeight.SemiBold, Color.White), modifier = Modifier.weight(1f))
                        Icon(if (open) Lucide.ChevronUp else Lucide.ChevronDown, null, tint = rgb(0xA4A9B4), modifier = Modifier.size(18.dp))
                    }
                    if (open) Column(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(bottom = 4.dp)) {
                            for ((dir, dl) in listOf("arrival" to "Arrivées", "departure" to "Départs")) {
                                val on = direction == dir
                                Box(Modifier.weight(1f).height(40.dp).clip(RoundedCornerShape(12.dp)).background(if (on) rgb(0x1A1A1D) else rgb(0x000000))
                                    .border(1.dp, if (on) rgb(0xFFFFFF, 0.45f) else line, RoundedCornerShape(12.dp)).clickable { direction = dir }, contentAlignment = Alignment.Center) {
                                    Text(dl, style = txt(14f, FontWeight.SemiBold, if (on) Color.White else rgb(0x6F737C)))
                                }
                            }
                        }
                        val all = board?.a("items") ?: emptyList()
                        val shown = all.filter { it.s("kind") == kind && it.s("direction") == direction && it.s("status") != "completed" && it.s("status") != "cancelled" }
                        if (board == null && boardError.isEmpty()) Text(if (kind == "flight") "Chargement des vols…" else "Chargement des trains…", style = txt(13.6f, color = Theme.muted))
                        ErrorText(boardError)
                        if (board != null && shown.isEmpty()) Text(if (kind == "flight") "Aucun vol répertorié pour le moment." else "Aucun train répertorié pour le moment.", style = txt(13.6f, color = Theme.muted), modifier = Modifier.padding(vertical = 10.dp))
                        for (item in shown) TransportRow(item, selectedTransport?.s("id") == item.s("id")) { selectTransport(item) }
                    }
                }
            }
        }
        // Formulaire de réservation.
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(surface).border(1.dp, line, RoundedCornerShape(20.dp)).padding(horizontal = 20.dp, vertical = 22.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val st = selectedTransport
                Text(if (st != null) "Trajet associé : ${st.s("number")}" else "RÉSERVER VOTRE COURSE",
                    style = txt(18f, FontWeight.Bold, Color.White).copy(letterSpacing = if (st == null) 1.5.sp else 0.sp), modifier = Modifier.weight(1f))
                if (st != null) GoldButton("Réinitialiser", filled = false, fill = false) { selectedTransport = null }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ModeButton("Course ponctuelle", Lucide.CalendarClock, bookingType == "onetime", Modifier.weight(1f)) { bookingType = "onetime" }
                ModeButton("Trajet récurrent", Lucide.Repeat2, bookingType == "recurring", Modifier.weight(1f)) { bookingType = "recurring"; selectedTransport = null }
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    FormLabel("Lieu de départ", Modifier.weight(1f))
                    Row(
                        Modifier.clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.06f)).border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
                            .clickable(enabled = !locating) { locate() }.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (locating) Spinner(Color.White, 14.dp) else Icon(Lucide.LocateFixed, null, tint = Color.White, modifier = Modifier.size(15.dp))
                        Text(if (locating) "Localisation…" else "Ma position", style = txt(13.5f, FontWeight.SemiBold))
                    }
                }
                InputBox(Lucide.MapPin, pickup?.address, "Ex : 12 rue du Dôme, Strasbourg") { picking = "pickup" }
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                FormLabel("Lieu de destination")
                InputBox(Lucide.Flag, dropoff?.address, "Ex : Gare Centrale ou Aéroport") { picking = "dropoff" }
            }
            if (bookingType == "onetime") Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                FormLabel("Date et heure de départ souhaitées")
                InputBox(null, scheduledAt?.let { formatDate(Date(it), "dd/MM/yyyy HH:mm") }, "jj/mm/aaaa --:--") {
                    pickDateTime(scheduledAt ?: (System.currentTimeMillis() + 3600_000)) { scheduledAt = it }
                }
            } else Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    FormLabel("Jour de la semaine")
                    SelectBox(WEEKDAYS.mapIndexed { i, d -> i.toString() to d }, weekday.toString()) { weekday = it.toInt() }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    FormLabel("Heure")
                    InputBox(null, recurringTime, "08:00") {
                        val act = Host.activity ?: return@InputBox
                        val (h, m) = recurringTime.split(":").map { it.toIntOrNull() ?: 0 }.let { (it.getOrElse(0) { 8 }) to (it.getOrElse(1) { 0 }) }
                        TimePickerDialog(act, android.R.style.Theme_DeviceDefault_Dialog, { _, hh, mm -> recurringTime = String.format("%02d:%02d", hh, mm) }, h, m, true).show()
                    }
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    FormLabel("Catégorie de véhicule", Modifier.weight(1f))
                    estimates?.o("economy")?.takeIf { it.present("total") }?.let { Text("À partir de ${euro(it.d("total"))}", style = txt(13f, FontWeight.Bold, rgb(0x3FBF87))) }
                }
                fun lbl(k: String, n: String) = n + (estimates?.o(k)?.takeIf { it.present("total") }?.let { " · ${euro(it.d("total"))}" } ?: "")
                SelectBox(listOf("economy" to lbl("economy", "StrasDrive Go"), "comfort" to lbl("comfort", "StrasDrive Confort"), "xl" to lbl("xl", "StrasDrive XL"), "pet" to lbl("pet", "StrasDrive Pet")), vehicle) { vehicle = it }
                if (estimating) Text("Calcul du tarif en cours…", style = txt(13.6f, color = Theme.muted))
                if (!estimating && (pickup == null || dropoff == null)) Text("Indiquez le départ et l'arrivée pour voir le tarif exact.", style = txt(13.6f, color = rgb(0xA4A9B4)))
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                FormLabel("Mode de paiement")
                SelectBox(listOf("cash" to "Espèces au chauffeur", "card" to "Carte bancaire"), payment) { payment = it }
            }
            ErrorText(errorMessage)
            OkText(success)
            Box(Modifier.alpha(if (pickup == null || dropoff == null) 0.55f else 1f)) {
                GoldButton(if (busy) "Enregistrement…" else "Enregistrer ma réservation", enabled = !busy, loading = busy) { book() }
            }
        }
    }
    picking?.let { kind ->
        PlaceSearchSheet(if (kind == "pickup") "Lieu de départ" else "Lieu de destination", onDismiss = { picking = null }) { place ->
            if (kind == "pickup") pickup = place else dropoff = place
            picking = null
        }
    }
    editing?.let { req -> EditRequestSheet(req, onDismiss = { editing = null }) { updated -> requests = requests.map { if (it.s("id") == updated.s("id")) updated else it }; editing = null; success = "Réservation modifiée. Elle sera confirmée par votre chauffeur." } }
    cancelId?.let { id ->
        ConfirmDialog("Annuler cette réservation ?", null, "Annuler la réservation", onConfirm = {
            cancelId = null
            scope.launch {
                try { NativeAPI.call("DELETE", "/riders/me/scheduled-requests", json("id" to id)); requests = requests.filter { it.s("id") != id } }
                catch (e: Exception) { resError = e.userMessage() }
            }
        }, onDismiss = { cancelId = null })
    }
}

private fun isoOf(ms: Long): String = java.time.Instant.ofEpochMilli(ms).toString()

private fun pickDateTime(start: Long, onPicked: (Long) -> Unit) {
    val act = Host.activity ?: return
    val cal = Calendar.getInstance().apply { timeInMillis = start }
    DatePickerDialog(act, android.R.style.Theme_DeviceDefault_Dialog, { _, y, mo, d ->
        cal.set(y, mo, d)
        TimePickerDialog(act, android.R.style.Theme_DeviceDefault_Dialog, { _, h, m ->
            cal.set(Calendar.HOUR_OF_DAY, h); cal.set(Calendar.MINUTE, m); onPicked(cal.timeInMillis)
        }, cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), true).show()
    }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)).apply { datePicker.minDate = System.currentTimeMillis() - 1000 }.show()
}

@Composable
private fun IconSquare(icon: ImageVector, label: String, onClick: () -> Unit) {
    Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(surface).border(1.dp, line, RoundedCornerShape(14.dp)).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(icon, label, tint = Color.White, modifier = Modifier.size(20.dp))
    }
}

@Composable
private fun FormLabel(text: String, modifier: Modifier = Modifier) { Text(text, style = txt(13f, FontWeight.SemiBold, text2), modifier = modifier) }

@Composable
private fun ModeButton(label: String, icon: ImageVector, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Row(
        modifier.heightIn(min = 44.dp).clip(if (on) CircleShape else RoundedCornerShape(12.dp))
            .background(if (on) Brush.linearGradient(listOf(rgb(0xFFFFFF), rgb(0xFFFFFF))) else Brush.linearGradient(listOf(Color.White.copy(alpha = 0.06f), Color.White.copy(alpha = 0.06f))))
            .border(1.dp, if (on) Color.Transparent else Color.White.copy(alpha = 0.12f), if (on) CircleShape else RoundedCornerShape(12.dp))
            .clickable(onClick = onClick).padding(10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
    ) {
        if (!on) Icon(icon, null, tint = Color.White, modifier = Modifier.size(16.dp))
        Text(label, style = txt(14f, FontWeight.SemiBold, if (on) Color.Black else Color.White), maxLines = 1)
    }
}

@Composable
private fun InputBox(icon: ImageVector?, value: String?, placeholder: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().height(48.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
            .clickable(onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (icon != null) Icon(icon, null, tint = rgb(0xA4A9B4), modifier = Modifier.size(17.dp))
        Text(value?.ifEmpty { null } ?: placeholder, style = txt(15f, color = if (value.isNullOrEmpty()) rgb(0xA4A9B4) else Color.White), maxLines = 1)
    }
}

/** Liste déroulante (équivalent du <select> du site). */
@Composable
fun SelectBox(options: List<Pair<String, String>>, value: String, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column {
        Row(
            Modifier.fillMaxWidth().height(48.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
                .clickable { open = !open }.padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(options.firstOrNull { it.first == value }?.second ?: "", style = txt(15f, color = Color.White), modifier = Modifier.weight(1f), maxLines = 1)
            Icon(if (open) Lucide.ChevronUp else Lucide.ChevronDown, null, tint = Color.White, modifier = Modifier.size(18.dp))
        }
        if (open) Column(Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))) {
            for ((k, l) in options) Text(l, style = txt(14.5f, if (k == value) FontWeight.Bold else FontWeight.Normal, if (k == value) goldT else Color.White),
                modifier = Modifier.fillMaxWidth().clickable { onChange(k); open = false }.padding(horizontal = 14.dp, vertical = 12.dp))
        }
    }
}

@Composable
private fun TransportRow(item: Json, selected: Boolean, onClick: () -> Unit) {
    fun clock(iso: String) = parseIso(iso)?.let { formatDate(it, "HH:mm") } ?: ""
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(rgb(0x000000)).border(1.dp, if (selected) goldT else line, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick).padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0xFFFFFF, 0.1f)), contentAlignment = Alignment.Center) {
            Icon(if (item.s("kind") == "flight") Lucide.Plane else Lucide.TrainFront, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f)) {
            Row {
                Text(clock(item.s("scheduled")), style = txt(14.5f, FontWeight.Bold))
                if (item.s("estimated").isNotEmpty() && item.s("estimated") != item.s("scheduled")) Text(" → ${clock(item.s("estimated"))}", style = txt(14.5f, FontWeight.Bold, rgb(0xE9A23B)))
                Spacer(Modifier.weight(1f))
                Text(item.s("statusText"), style = txt(11.5f, FontWeight.SemiBold, when (item.s("status")) { "delayed" -> rgb(0xE9A23B); else -> rgb(0x3FBF87) }))
            }
            Text("${item.s("number")} · ${item.s("city").ifEmpty { "Strasbourg" }}", style = txt(14f, FontWeight.SemiBold, Color.White))
            val extra = if (item.s("kind") == "flight") item.s("terminal").takeIf { it.isNotEmpty() }?.let { " · Terminal $it" } else item.s("platform").takeIf { it.isNotEmpty() }?.let { " · Voie $it" }
            Text(item.s("carrier") + (extra ?: ""), style = txt(12.5f, color = rgb(0xA4A9B4)))
        }
    }
}

@Composable
private fun RequestCard(req: Json, onEdit: () -> Unit, onCancel: () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(surface).border(1.dp, rgb(0xFFFFFF, 0.12f), RoundedCornerShape(16.dp)).padding(18.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(if (req.s("kind") == "recurring") Lucide.Repeat2 else if (req.s("transport_type") == "flight") Lucide.Plane else Lucide.TrainFront, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(19.dp))
            Text(if (req.s("kind") == "recurring") "Trajet Récurrent" else "Réservation ${req.s("transport_number")}", style = txt(15f, FontWeight.Bold, rgb(0xFFFFFF)), modifier = Modifier.weight(1f))
            if (req.present("estimated_price")) Text(euro(req.d("estimated_price")), style = txt(15f, FontWeight.Bold, rgb(0x3FBF87)))
        }
        Text(
            if (req.s("kind") == "recurring") "Tous les ${WEEKDAYS.getOrElse(req.i("weekday")) { "" }.lowercase()}s à ${req.s("local_time")}"
            else parseIso(req.s("scheduled_at"))?.let { formatDate(it, "EEEE d MMMM HH:mm") } ?: "",
            style = txt(14.5f, FontWeight.SemiBold, text2), modifier = Modifier.padding(top = 10.dp, bottom = 14.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Icon(Lucide.MapPin, null, tint = rgb(0x3FBF87), modifier = Modifier.padding(top = 2.dp).size(17.dp)); Text(req.s("pickup_address"), style = txt(14f)) }
        Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) { Icon(Lucide.Flag, null, tint = rgb(0xFF5C5C), modifier = Modifier.padding(top = 2.dp).size(17.dp)); Text(req.s("dropoff_address"), style = txt(14f)) }
        val st = req.s("status")
        Text(
            when (st) { "confirmed" -> "✓ Chauffeur confirmé"; "modified_pending" -> "⚠️ Modification en attente"; else -> "⏳ En attente d'un chauffeur" },
            style = txt(13f, color = when (st) { "confirmed" -> rgb(0x3FBF87); "modified_pending" -> rgb(0xFFFFFF); else -> goldT }),
            modifier = Modifier.padding(top = 14.dp, bottom = 10.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            GoldButton("Modifier", Modifier.weight(1f), filled = false, onClick = onEdit)
            GoldButton("Annuler", Modifier.weight(1f), filled = false, danger = true, onClick = onCancel)
        }
    }
}

@Composable
private fun EditRequestSheet(req: Json, onDismiss: () -> Unit, onSaved: (Json) -> Unit) {
    val scope = rememberCoroutineScope()
    var pickupAddress by remember { mutableStateOf(req.s("pickup_address")) }
    var dropoffAddress by remember { mutableStateOf(req.s("dropoff_address")) }
    var at by remember { mutableStateOf(parseIso(req.s("scheduled_at"))?.time) }
    var payment by remember { mutableStateOf(req.s("payment_method").ifEmpty { "cash" }) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    FullSheet(onDismiss, title = "Modifier la réservation") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Field("Départ", pickupAddress, { pickupAddress = it })
            Field("Destination", dropoffAddress, { dropoffAddress = it })
            FormLabel("Date et heure")
            InputBox(null, at?.let { formatDate(Date(it), "dd/MM/yyyy HH:mm") }, "jj/mm/aaaa --:--") { pickDateTime(at ?: System.currentTimeMillis()) { at = it } }
            FormLabel("Paiement")
            SelectBox(listOf("cash" to "Espèces", "card" to "Carte bancaire"), payment) { payment = it }
            Text("Après modification, la course devra être de nouveau confirmée par un chauffeur.", style = txt(13.6f, color = Theme.muted))
            ErrorText(error)
            GoldButton("Enregistrer", loading = busy) {
                val when_ = at
                if (when_ == null || when_ <= System.currentTimeMillis()) { error = "Choisissez une date et une heure futures."; return@GoldButton }
                busy = true; error = ""
                scope.launch {
                    try {
                        val res = NativeAPI.call("PATCH", "/riders/me/scheduled-requests", json(
                            "id" to req.s("id"), "pickupAddress" to pickupAddress, "dropoffAddress" to dropoffAddress, "paymentMethod" to payment,
                            "estimatedPrice" to (if (req.present("estimated_price")) req.d("estimated_price") else null), "scheduledAt" to isoOf(when_),
                        ))
                        onSaved(res.o("request"))
                    } catch (e: Exception) { error = e.userMessage() }
                    busy = false
                }
            }
        }
    }
}
