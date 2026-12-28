package fr.strasdrive.app.nativeui

import android.app.DatePickerDialog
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.util.Locale

// Pages du client : briques communes (mêmes dessins que le site et l'iPhone).

val PARIS: ZoneId = ZoneId.of("Europe/Paris")
val frameLine = rgb(0x2F2F33)
private val rowLine = rgb(0x242428)
private val panelBrush = Brush.verticalGradient(listOf(rgb(0x1F1F23), rgb(0x141416)))
val AIRPORT_PLACE = Place("Aéroport de Strasbourg · SXB", "Aéroport de Strasbourg · SXB", 48.5385, 7.6282)
val STATION_PLACE = Place("Gare de Strasbourg", "Gare de Strasbourg", 48.5851, 7.7346)

/** Passage d'un onglet à l'autre : trajet à refaire, réservation pour plus tard, chauffeur favori. */
/** Conversations du client avec l'assistance : une seule liste pour l'onglet Inbox et sa pastille. */
object RiderInbox {
    var rows by mutableStateOf<List<Json>>(emptyList())
    var loading by mutableStateOf(true)
    var read by mutableStateOf<Map<String, String>>(emptyMap())
    private var user = ""
    private fun key() = "rider-inbox-read:$user"
    val unread get() = rows.count { isUnread(it) }

    fun isUnread(row: Json) = row.a("messages").lastOrNull()?.s("from") == "admin" && row.s("status") != "resolved" && read[row.s("id")] != row.s("updatedAt")

    suspend fun refresh() {
        val id = Session.user.s("id").ifEmpty { "account" }
        if (id != user) { user = id; rows = emptyList(); loading = true; read = emptyMap() }
        val res = NativeAPI.call("GET", "/users/me/support?page=0")
        val fresh = res.a("requests")
        val stored = Prefs.string(key())
        // Première ouverture sur ce téléphone : les anciennes réponses ne sont pas annoncées comme nouvelles.
        if (stored == null) keep(fresh.associate { it.s("id") to it.s("updatedAt") })
        else if (read.isEmpty()) read = try { val o = org.json.JSONObject(stored); o.keys().asSequence().associateWith { o.optString(it) } } catch (_: Exception) { emptyMap() }
        if (fresh.toString() != rows.toString()) rows = fresh
        loading = false
    }

    fun markRead(row: Json) { if (read[row.s("id")] != row.s("updatedAt")) keep(read + (row.s("id") to row.s("updatedAt"))) }
    fun put(row: Json) { rows = listOf(row) + rows.filter { it.s("id") != row.s("id") } }
    private fun keep(next: Map<String, String>) { read = next; Prefs.setString(key(), org.json.JSONObject(next).toString()) }
}

object RiderFlow {
    class Trip(val pickup: Place?, val dropoff: Place?, val stops: List<Place> = emptyList())
    val tab = mutableIntStateOf(0)
    var again by mutableStateOf<Trip?>(null)
    var later by mutableStateOf<Trip?>(null)
    var favorite by mutableStateOf(false)
    fun order(trip: Trip?, withFavorite: Boolean = false) { favorite = withFavorite; again = trip; tab.intValue = 0 }
    fun book(trip: Trip?) { later = trip; tab.intValue = 2 }
}

fun placeOf(j: Json): Place? = if (!j.present("lat") || !j.present("lng") || j.s("address").isEmpty()) null else Place(j.s("address"), j.s("address"), j.d("lat"), j.d("lng"))
/** Arrêts d'une course, dans l'ordre : à venir, sur place (« arrivedAt »), passés (« leftAt »). */
fun stopHere(ride: Json): Json? = ride.a("stops").firstOrNull { it.present("arrivedAt") && !it.present("leftAt") }
fun stopNext(ride: Json): Json? = ride.a("stops").firstOrNull { !it.present("arrivedAt") }
/** Où va la voiture : le client, puis chaque arrêt, puis la destination. Pendant un arrêt, elle n'a pas bougé. */
fun rideTarget(ride: Json): Json = if (ride.s("status") != "in_progress") ride.o("pickup") else stopHere(ride) ?: stopNext(ride) ?: ride.o("dropoff")

fun shortAddress(address: String) = address.substringBefore(",").trim()
fun upperFirst(text: String) = text.replaceFirstChar { it.uppercase(Locale.FRANCE) }
fun isoFormat(iso: String, pattern: String) = parseIso(iso)?.let { formatDate(it, pattern) } ?: ""
fun starNote(value: Double) = "★ " + String.format(Locale.FRANCE, "%.2f", value)

/** Position du client et son adresse ; null s'il refuse la localisation. */
suspend fun riderHere(): Place? {
    val here = NativeLocation.here() ?: return null
    var address = "Position actuelle"
    try { NativeAPI.call("GET", "/geo/search?reverse=1&lat=${here.latitude}&lng=${here.longitude}").a("results").firstOrNull()?.let { address = it.s("address", address) } } catch (_: Exception) { }
    return Place(address, address, here.latitude, here.longitude)
}

@Composable
fun RpBox(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) = Column(
    modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(18.dp)).padding(horizontal = 14.dp), content = content,
)

@Composable
fun RpPanel(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) = Column(
    modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(panelBrush).border(1.dp, frameLine, RoundedCornerShape(20.dp)).padding(16.dp), content = content,
)

@Composable
fun RpLine() = Box(Modifier.fillMaxWidth().height(1.dp).background(rowLine))

@Composable
fun RpTitle(text: String, side: String = "") = Row(Modifier.fillMaxWidth().padding(start = 2.dp, end = 2.dp, top = 6.dp)) {
    Text(text, style = txt(15.5f, FontWeight.Bold), modifier = Modifier.weight(1f))
    if (side.isNotEmpty()) Text(side, style = txt(15f, color = Theme.muted))
}

@Composable
fun RpIcon(icon: ImageVector, danger: Boolean = false) = Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(if (danger) Theme.danger.copy(alpha = 0.12f) else rowLine), contentAlignment = Alignment.Center) {
    Icon(icon, null, tint = if (danger) Theme.danger else Color.White, modifier = Modifier.size(20.dp))
}

@Composable
fun RpDate(iso: String) = Column(Modifier.size(46.dp, 50.dp).clip(RoundedCornerShape(14.dp)).background(rowLine), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
    Text(isoFormat(iso, "d"), style = txt(18f, FontWeight.Bold))
    Text(isoFormat(iso, "MMM").uppercase(Locale.FRANCE), style = txt(10f, FontWeight.SemiBold, Theme.muted), maxLines = 1)
}

@Composable
fun RpText(title: String, detail: String = "", modifier: Modifier = Modifier, tint: Color = Theme.muted, titleTint: Color = Color.White) = Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Text(title, style = txt(15.5f, FontWeight.Bold, titleTint), maxLines = 1, overflow = TextOverflow.Ellipsis)
    if (detail.isNotEmpty()) Text(detail, style = txt(13f, color = tint), maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** Ligne à toucher : icône, titre, détail, flèche. */
@Composable
fun RpLink(icon: ImageVector, title: String, detail: String = "", danger: Boolean = false, square: Boolean = true, onClick: () -> Unit) = Row(
    Modifier.fillMaxWidth().heightIn(min = 62.dp).clickable(onClick = onClick).padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
) {
    if (square) RpIcon(icon, danger) else Icon(icon, null, tint = if (danger) Theme.danger else Color.White, modifier = Modifier.size(20.dp))
    RpText(title, detail, Modifier.weight(1f), titleTint = if (danger) Theme.danger else Color.White)
    Icon(Lucide.ChevronRight, null, tint = Theme.muted, modifier = Modifier.size(18.dp))
}

@Composable
fun RpButton(title: String, modifier: Modifier = Modifier.fillMaxWidth(), icon: ImageVector? = null, white: Boolean = true, tint: Color = Color.White, busy: Boolean = false, enabled: Boolean = true, small: Boolean = false, onClick: () -> Unit) = Row(
    modifier.heightIn(min = if (small) 44.dp else 50.dp).alpha(if (enabled) 1f else 0.5f).clip(CircleShape).background(if (white) Color.White else Theme.raised)
        .border(1.dp, if (white) Color.Transparent else frameLine, CircleShape).clickable(enabled = enabled && !busy, onClick = onClick).padding(horizontal = 14.dp),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp, Alignment.CenterHorizontally),
) {
    val color = if (white) Color.Black else tint
    if (busy) Spinner(color, 20.dp) else {
        if (icon != null) Icon(icon, null, tint = color, modifier = Modifier.size(18.dp))
        Text(title, style = txt(if (small) 14f else 15.5f, FontWeight.Bold, color), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun RpSmall(title: String, white: Boolean = false, tint: Color = Color.White, enabled: Boolean = true, onClick: () -> Unit) = Box(
    Modifier.heightIn(min = 38.dp).alpha(if (enabled) 1f else 0.5f).clip(CircleShape).background(if (white) Color.White else Color.White.copy(alpha = 0.08f)).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 15.dp),
    contentAlignment = Alignment.Center,
) { Text(title, style = txt(13.5f, FontWeight.Bold, if (white) Color.Black else tint)) }

@Composable
fun RpRound(icon: ImageVector, label: String, white: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) = Box(
    Modifier.size(44.dp).alpha(if (enabled) 1f else 0.5f).clip(CircleShape).background(if (white) Color.White else Theme.raised).border(1.dp, if (white) Color.Transparent else frameLine, CircleShape).clickable(enabled = enabled, onClick = onClick),
    contentAlignment = Alignment.Center,
) { Icon(icon, label, tint = if (white) Color.Black else Color.White, modifier = Modifier.size(19.dp)) }

@Composable
fun RpPill(title: String, icon: ImageVector, onClick: () -> Unit) = Row(
    Modifier.heightIn(min = 42.dp).clip(CircleShape).background(Theme.raised).border(1.dp, frameLine, CircleShape).clickable(onClick = onClick).padding(horizontal = 14.dp),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp),
) { Icon(icon, null, tint = Color.White, modifier = Modifier.size(16.dp)); Text(title, style = txt(14f, FontWeight.Bold)) }

/** La pastille glisse jusqu'à l'option touchée. */
@Composable
fun RpSegment(options: List<Triple<String, String, ImageVector?>>, value: String, soft: Boolean = false, onSelect: (String) -> Unit) = SlidingTabs(
    options.map { it.first }, value, onSelect, Modifier.fillMaxWidth().clip(CircleShape).background(Theme.card).border(1.dp, frameLine, CircleShape).padding(4.dp),
    CircleShape, if (soft) Color.White.copy(alpha = 0.12f) else Color.White, 42,
) { i, on ->
    val (_, name, icon) = options[i]
    val color by androidx.compose.animation.animateColorAsState(if (!on) Theme.muted else if (soft) Color.White else Color.Black, androidx.compose.animation.core.tween(160), label = "texte")
    if (icon != null) { Icon(icon, null, tint = color, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(7.dp)) }
    Text(name, style = txt(14.5f, FontWeight.SemiBold, color), maxLines = 1)
}

@Composable
fun SlidingTabs(keys: List<String>, value: String, onSelect: (String) -> Unit, modifier: Modifier, shape: androidx.compose.ui.graphics.Shape, fill: Color, height: Int, content: @Composable androidx.compose.foundation.layout.RowScope.(Int, Boolean) -> Unit) {
    val at by androidx.compose.animation.core.animateFloatAsState(keys.indexOf(value).coerceAtLeast(0).toFloat(), androidx.compose.animation.core.spring(dampingRatio = 0.86f, stiffness = 500f), label = "pastille")
    Box(modifier) {
        androidx.compose.foundation.layout.BoxWithConstraints(Modifier.matchParentSize()) {
            val width = constraints.maxWidth / keys.size.toFloat()
            Box(Modifier.width(maxWidth / keys.size).fillMaxHeight().graphicsLayer { translationX = at * width }.clip(shape).background(fill))
        }
        Row {
            keys.forEachIndexed { i, key ->
                Row(Modifier.weight(1f).heightIn(min = height.dp).clip(shape).clickable { onSelect(key) }.padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) { content(i, key == value) }
            }
        }
    }
}

/** Petit titre gris au-dessus d'un choix : « Jour », « Heure ». */
@Composable
fun RpLabel(text: String) = Text(text, style = txt(13.5f, color = Theme.muted), modifier = Modifier.padding(start = 2.dp, top = 4.dp))

/** Départ et arrivée l'un sous l'autre ; on écrit directement dans chaque ligne. [start] : ligne où le clavier s'ouvre dès l'affichage. */
@Composable
fun RpRoute(pickup: Place?, dropoff: Place?, onPickup: (Place?) -> Unit, onDropoff: (Place?) -> Unit, modifier: Modifier = Modifier, start: String? = null, plain: Boolean = false, onClose: (() -> Unit)? = null, below: (@Composable () -> Unit)? = null, onError: (String) -> Unit) = Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
    val scope = rememberCoroutineScope()
    val finder = rememberAddressFinder()
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    var locating by remember { mutableStateOf(false) }
    val pick = { place: Place ->
        val key = finder.active
        finder.active = null; finder.clear(); focus.clearFocus()
        if (key == "pickup") onPickup(place) else onDropoff(place)
    }
    Row(Modifier.fillMaxWidth().then(if (plain) Modifier else Modifier.clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(18.dp))).padding(start = 14.dp, end = if (onClose == null) 14.dp else 4.dp, top = if (plain) 0.dp else 4.dp, bottom = if (plain) 0.dp else 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Box(Modifier.size(10.dp).clip(CircleShape).background(Color.White))
            Box(Modifier.size(2.dp, 34.dp).background(rgb(0x3A3A40)))
            Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color.White))
        }
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                AddressInput("pickup", "Lieu de départ", pickup, finder, Modifier.weight(1f), start == "pickup", { onPickup(null) }, pick)
                Box(Modifier.size(44.dp).clip(CircleShape).clickable(enabled = !locating) {
                    locating = true
                    scope.launch { val here = riderHere(); if (here != null) { if (finder.active == "pickup") { finder.active = null; finder.clear(); focus.clearFocus() }; onPickup(here) } else onError("Impossible d’obtenir votre position. Autorisez la localisation."); locating = false }
                }, contentAlignment = Alignment.Center) { if (locating) Spinner(Color.White, 18.dp) else Icon(Lucide.LocateFixed, "Partir de ma position", tint = Color.White, modifier = Modifier.size(19.dp)) }
            }
            RpLine()
            AddressInput("dropoff", "Où allez-vous ?", dropoff, finder, Modifier.fillMaxWidth(), start == "dropoff", { onDropoff(null) }, pick)
        }
        if (onClose != null) CloseCircle { focus.clearFocus(); onClose() }
    }
    if (finder.active != null && finder.query.isNotEmpty()) AddressHits(finder, onPick = pick) else below?.invoke()
}

fun pickDay(start: LocalDate, onPick: (LocalDate) -> Unit) {
    val activity = Host.activity ?: return
    DatePickerDialog(activity, android.R.style.Theme_DeviceDefault_Dialog, { _, y, m, d -> onPick(LocalDate.of(y, m + 1, d)) }, start.year, start.monthValue - 1, start.dayOfMonth).apply { datePicker.minDate = System.currentTimeMillis() - 1000 }.show()
}

fun clockText(time: LocalTime): String = String.format(Locale.FRANCE, "%02d:%02d", time.hour, time.minute)

private val HOURS = (0..23).map { "%02d".format(it) }
private val MINUTES = (0..55 step 5).map { "%02d".format(it) }

/** Heures et minutes en grand, à faire défiler au doigt. */
@Composable
fun RpHour(time: LocalTime, onChange: (LocalTime) -> Unit) {
    // Toujours la dernière heure : les deux roulettes peuvent tourner en même temps.
    val now by androidx.compose.runtime.rememberUpdatedState(time)
    val change by androidx.compose.runtime.rememberUpdatedState(onChange)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally)) {
        Wheel(HOURS, time.hour, "Heure") { change(LocalTime.of(it, now.minute)) }
        Text(":", style = txt(34f, FontWeight.Bold), modifier = Modifier.padding(bottom = 6.dp))
        Wheel(MINUTES, time.minute / 5, "Minutes") { change(LocalTime.of(now.hour, it * 5)) }
    }
}

/** Roulette sans fin : la valeur du milieu est grande et blanche, ses voisines petites et grises. */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun Wheel(values: List<String>, index: Int, name: String, onPick: (Int) -> Unit) {
    val turns = 400
    val start = values.size * turns / 2
    val list = androidx.compose.foundation.lazy.rememberLazyListState(start + index)
    val scope = rememberCoroutineScope()
    val view = androidx.compose.ui.platform.LocalView.current
    val row = 46.dp
    val rowPx = with(androidx.compose.ui.platform.LocalDensity.current) { row.roundToPx() }
    fun middle() = list.firstVisibleItemIndex + if (list.firstVisibleItemScrollOffset > rowPx / 2) 1 else 0
    val pick by androidx.compose.runtime.rememberUpdatedState(onPick)
    val wanted by androidx.compose.runtime.rememberUpdatedState(index)
    LaunchedEffect(Unit) {
        androidx.compose.runtime.snapshotFlow { middle() }.collect {
            val value = it % values.size
            if (list.isScrollInProgress && value != wanted) { view.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK); pick(value) }
        }
    }
    // Valeur changée ailleurs (vol choisi) : la roulette la rejoint, sauf si le doigt est dessus.
    LaunchedEffect(index) { if (!list.isScrollInProgress && middle() % values.size != index) list.scrollToItem(start + index) }
    androidx.compose.foundation.lazy.LazyColumn(
        Modifier.width(96.dp).height(row * 3).semantics(mergeDescendants = true) { contentDescription = "$name : ${values[index]}" },
        state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = row),
        flingBehavior = androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior(list),
    ) {
        items(values.size * turns) { i ->
            Box(
                Modifier.width(96.dp).height(row).graphicsLayer {
                    val far = kotlin.math.abs(i - list.firstVisibleItemIndex - list.firstVisibleItemScrollOffset / rowPx.toFloat())
                    val scale = 1f - minOf(far, 1f) * 0.5f
                    scaleX = scale; scaleY = scale
                    alpha = if (far < 1f) 1f - far * 0.62f else maxOf(0f, 0.38f - (far - 1f) * 0.38f)
                }.silentClickable { scope.launch { list.animateScrollToItem(i) } },
                contentAlignment = Alignment.Center,
            ) { Text(values[i % values.size], style = txt(42f, FontWeight.Bold), maxLines = 1, softWrap = false) }
        }
    }
}

@Composable
fun RpSwitch(on: Boolean, label: String, enabled: Boolean = true, onClick: () -> Unit) = Box(
    Modifier.size(48.dp, 29.dp).clip(CircleShape).background(if (on) Color.White else rgb(0x3A3A40)).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 3.dp),
    contentAlignment = if (on) Alignment.CenterEnd else Alignment.CenterStart,
) { Box(Modifier.size(23.dp).clip(CircleShape).background(if (on) Color.Black else Color.White), contentAlignment = Alignment.Center) { Icon(Lucide.Check, label, tint = Color.Transparent, modifier = Modifier.size(1.dp)) } }

@Composable
fun RpStep(mark: String, title: String, detail: String, tint: Color = Color.White) = Row(Modifier.fillMaxWidth().padding(vertical = 9.dp), horizontalArrangement = Arrangement.spacedBy(13.dp)) {
    Box(Modifier.size(30.dp).clip(CircleShape).background(tint), contentAlignment = Alignment.Center) { Text(mark, style = txt(14f, FontWeight.ExtraBold, if (tint == Theme.danger) Color.White else Color.Black)) }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) { Text(title, style = txt(15.5f, FontWeight.Bold)); Text(detail, style = txt(13f, color = Theme.muted)) }
}

@Composable
fun RpHero(icon: ImageVector, title: String, text: String, filled: Boolean = false, content: @Composable ColumnScope.() -> Unit) = RpPanel {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(94.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.05f)), contentAlignment = Alignment.Center) {
            Box(Modifier.size(76.dp).clip(CircleShape).background(if (filled) Color.White else Color.White.copy(alpha = 0.11f)), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = if (filled) Color.Black else Color.White, modifier = Modifier.size(34.dp))
            }
        }
        Text(title, style = txt(20f, FontWeight.Bold), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 14.dp))
        Text(text, style = txt(14.5f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 5.dp, bottom = 14.dp))
        content()
    }
}

@Composable
fun RpEmpty(text: String) = Text(text, style = txt(14.5f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp))

@Composable
fun RpNote(text: String, icon: ImageVector? = null, color: Color = Theme.muted) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(horizontal = 4.dp)) {
    if (icon != null) Icon(icon, null, tint = color, modifier = Modifier.size(18.dp))
    Text(text, style = txt(14f, color = color))
}

/** « Disponible · 4 min », « En course » ou « Hors ligne ». */
@Composable
fun FavoriteState(state: String, minutes: Int?) {
    val tint = when (state) { "available" -> Theme.ok; "busy" -> Theme.warning; else -> Theme.muted }
    val text = when (state) { "available" -> "Disponible" + (minutes?.let { " · $it min" } ?: ""); "busy" -> "En course"; "" -> "Vérification…"; else -> "Hors ligne" }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(tint)); Text(text, style = txt(13.5f, FontWeight.SemiBold, tint))
    }
}

/** Fenêtre plein écran dont le contenu défile. */
@Composable
fun RpSheet(title: String, onDismiss: () -> Unit, content: @Composable ColumnScope.() -> Unit) = FullSheet(onDismiss, title) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
}

private val CLASSES = listOf(Triple("economy", "Go", "Le trajet du quotidien"), Triple("comfort", "Comfort", "Plus d’espace, voiture récente"), Triple("pet", "Pet", "Avec votre animal"), Triple("xl", "XL", "Jusqu’à 8 passagers"))

/** Prix par gamme, moyen de paiement et confirmation d'une réservation ou d'un trajet récurrent. */
@Composable
fun PriceSheet(pickup: Place, dropoff: Place, summary: String, confirm: String, onDismiss: () -> Unit, onConfirm: suspend (String, String, Double) -> Unit) {
    val scope = rememberCoroutineScope()
    var estimates by remember { mutableStateOf<Json?>(null) }
    var vehicle by remember { mutableStateOf("economy") }
    var payment by remember { mutableStateOf("cash") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try {
            val res = NativeAPI.call("POST", "/rides/estimate", json("pickup" to json("lat" to pickup.lat, "lng" to pickup.lng), "dropoff" to json("lat" to dropoff.lat, "lng" to dropoff.lng)))
            if (!res.present("estimates")) throw NativeError(res.s("error", "Prix indisponible. Réessayez."))
            estimates = res.o("estimates")
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
    }
    RpSheet("Votre prix", onDismiss) {
        Text(summary, style = txt(14.5f, color = Theme.muted))
        val found = estimates
        if (found == null) { if (error.isEmpty()) RpEmpty("Calcul du prix…") } else RpBox {
            CLASSES.filter { found.present(it.first) }.forEachIndexed { i, (type, name, text) ->
                if (i > 0) RpLine()
                Row(Modifier.fillMaxWidth().heightIn(min = 62.dp).clickable { vehicle = type }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    RpText(name, text, Modifier.weight(1f))
                    Text(euro(found.o(type).d("total")), style = txt(15.5f, FontWeight.Bold))
                    Box(Modifier.size(22.dp).border(if (vehicle == type) 7.dp else 2.dp, if (vehicle == type) Color.White else rgb(0x55585F), CircleShape))
                }
            }
        }
        RpSegment(listOf(Triple("cash", "Espèces", Lucide.Banknote), Triple("card", "Carte", Lucide.CreditCard)), payment) { payment = it }
        Text(if (payment == "card") "Prix estimé aujourd’hui. Votre carte est vérifiée 10 minutes avant le départ." else "Prix estimé aujourd’hui. Vous payez le chauffeur à la fin de la course.", style = txt(13f, color = Theme.muted))
        ErrorText(error)
        RpButton(confirm, busy = busy, enabled = found != null) {
            busy = true; error = ""
            scope.launch {
                try { onConfirm(vehicle, payment, found?.o(vehicle)?.d("total") ?: 0.0); onDismiss() } catch (e: Exception) { error = e.userMessage() }
                busy = false
            }
        }
    }
}

/** Cinq prochains jours, puis « Autre » qui ouvre le calendrier. */
@Composable
fun RpDays(selected: LocalDate, onSelect: (LocalDate) -> Unit) = Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
    val today = LocalDate.now(PARIS)
    fun short(day: LocalDate, pattern: String) = upperFirst(day.format(java.time.format.DateTimeFormatter.ofPattern(pattern, Locale.FRANCE)))
    @Composable
    fun tile(on: Boolean, small: String, big: String?, onClick: () -> Unit) = Column(
        Modifier.weight(1f).height(62.dp).clip(RoundedCornerShape(15.dp)).background(if (on) Color.White else Theme.card).border(1.dp, if (on) Color.Transparent else frameLine, RoundedCornerShape(15.dp)).clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        if (big == null) Icon(Lucide.CalendarDays, null, tint = Color.White, modifier = Modifier.padding(bottom = 3.dp).size(20.dp))
        Text(small, style = txt(12f, color = if (on) rgb(0x55585F) else Theme.muted), maxLines = 1)
        if (big != null) Text(big, style = txt(18f, FontWeight.Bold, if (on) Color.Black else Color.White))
    }
    for (i in 0L..4L) { val day = today.plusDays(i); tile(day == selected, if (i == 0L) "Auj." else short(day, "EEE"), "${day.dayOfMonth}") { onSelect(day) } }
    val other = selected > today.plusDays(4)
    tile(other, if (other) short(selected, "MMM") else "Autre", if (other) "${selected.dayOfMonth}" else null) { pickDay(selected, onSelect) }
}
