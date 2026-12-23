package fr.strasdrive.app.nativeui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.TemporalAdjusters
import java.util.Locale

private val paris = ZoneId.of("Europe/Paris")
fun parisToday(): LocalDate = LocalDate.now(paris)
private fun say(day: LocalDate, pattern: String) = day.format(DateTimeFormatter.ofPattern(pattern, Locale.FRANCE))
private fun hours(seconds: Double): String { val m = (seconds / 60).toInt(); return "${m / 60} h ${"%02d".format(m % 60)}" }
private fun whole(value: Double) = euro(Math.round(value).toDouble()).replace(",00", "")
private fun monday(day: LocalDate) = day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
private fun weekText(start: LocalDate): String { val end = start.plusDays(6); return say(start, if (start.month == end.month) "d" else "d MMM") + " – " + say(end, "d MMM") }
private class Sum(val total: Double, val trips: Int, val seconds: Double)

/** Une ligne par jour : [gain, courses, secondes en ligne]. */
private fun sumDays(days: Json, from: LocalDate, to: LocalDate): Sum {
    var total = 0.0; var trips = 0; var seconds = 0.0
    val a = from.toString(); val b = to.toString()
    for (day in days.keys()) if (day >= a && day < b) { val row = days.optJSONArray(day) ?: continue; total += row.optDouble(0); trips += row.optInt(1); seconds += row.optDouble(2) }
    return Sum(total, trips, seconds)
}

@Composable
private fun NumberCard(value: String, label: String, modifier: Modifier) = Column(modifier.clip(RoundedCornerShape(18.dp)).background(Theme.raised).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
    Text(value, style = txt(18f, FontWeight.Bold), maxLines = 1); Text(label, style = txt(13f, color = Theme.muted))
}

/** Onglet Revenus : anneau de l'objectif ; le choix du jour, de la semaine ou du mois prend sa place. */
@Composable
fun EarningsView() {
    val nav = LocalNav.current
    var period by remember { mutableStateOf("day") }
    var day by remember { mutableStateOf(parisToday()) }
    var view by remember { mutableStateOf(YearMonth.from(parisToday())) }
    var open by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    var main by remember { mutableStateOf<Json?>(null) }
    var years by remember { mutableStateOf(mapOf<Int, Json>()) }
    var error by remember { mutableStateOf("") }
    var reload by remember { mutableIntStateOf(0) }
    OnSaved("/drivers/me/payouts", "/drivers/me/preferences", "/rides/") { reload++ }
    LaunchedEffect(view.year, day.year, reload) {
        while (true) {
            try {
                val year = view.year
                val res = NativeAPI.call("GET", "/drivers/me/revenue?year=$year")
                years = years + (year to res); error = ""
                // Le total choisi reste affiché pendant qu'on feuillette une autre année.
                if (main == null || year == day.year) main = res
            } catch (e: Exception) { error = e.userMessage() }
            delay(30_000)
        }
    }
    val today = parisToday()
    val from = when (period) { "week" -> monday(day); "month" -> day.withDayOfMonth(1); else -> day }
    val to = when (period) { "week" -> from.plusDays(7); "month" -> from.plusMonths(1); else -> from.plusDays(1) }
    val now = !today.isBefore(from) && today.isBefore(to)
    fun choose(next: LocalDate) { day = next; view = YearMonth.from(next); open = false }
    DriverTab("Revenus", action = { RpPill("Objectif", Lucide.Pencil) { if (main != null) editing = true } }) {
        ErrorText(error)
        val d = main
        if (d == null) { if (error.isEmpty()) LoadingBox() else RpSmall("Réessayer") { reload++ }; return@DriverTab }
        val sum = sumDays(d.o("days"), from, to)
        Row(Modifier.fillMaxWidth().clip(CircleShape).background(Theme.card).border(1.dp, rgb(0x2F2F33), CircleShape).padding(4.dp)) {
            for ((key, name) in listOf(
                "day" to if (period == "day" && !now) say(day, "d MMM") else "Aujourd’hui",
                "week" to if (period == "week" && !now) weekText(from) else "Semaine",
                "month" to if (period == "month" && !now) upperFirst(say(day, "MMMM")) else "Mois",
            )) {
                val on = period == key
                Box(Modifier.weight(1f).height(42.dp).clip(CircleShape).background(if (on) rgb(0x2A2A2E) else Color.Transparent).clickable {
                    if (open && on) open = false else {
                        if (!on) { period = key; day = today; view = YearMonth.from(today) }
                        open = true
                    }
                }, contentAlignment = Alignment.Center) { Text(name, style = txt(14.5f, FontWeight.SemiBold, if (on) Color.White else Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center) }
            }
        }
        if (open) Picker(period, day, today, view, { view = it }, years[view.year]?.o("days") ?: Json(), (years[today.year] ?: d).o("days"), ::choose)
        else {
            val title = when (period) {
                "week" -> if (now) "Cette semaine" else weekText(from)
                "month" -> upperFirst(say(day, if (day.year == today.year) "MMMM" else "MMMM yyyy"))
                else -> if (now) "Aujourd’hui" else upperFirst(say(day, "EEEE d MMM"))
            }
            Ring(sum.total, d.o("goals").d(period).let { if (it > 0) it else 100.0 }, now, title)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            NumberCard(hours(sum.seconds), "en ligne", Modifier.weight(1f))
            NumberCard("${sum.trips}", if (sum.trips > 1) "courses" else "course", Modifier.weight(1f))
            NumberCard(if (sum.seconds >= 600) euro(sum.total / sum.seconds * 3600) else "—", "par heure", Modifier.weight(1f))
        }
        Row(Modifier.fillMaxWidth().heightIn(min = 66.dp).clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).clickable { nav.push { PayoutsView() } }.padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(Lucide.Wallet, null, tint = Color.White, modifier = Modifier.size(21.dp))
            RpText("Solde", "Virement lundi ${isoFormat(d.s("nextPayoutAt"), "d")}", Modifier.weight(1f))
            Text(euro(d.d("balance")), style = txt(15.5f, FontWeight.Bold))
            Icon(Lucide.ChevronRight, null, tint = Theme.muted, modifier = Modifier.size(19.dp))
        }
        if (d.present("last")) {
            val last = d.o("last")
            val sameDay = isoFormat(last.s("at"), "yyyy-MM-dd") == today.toString()
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).clickable { nav.push { DriverTripsView() } }.padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                Text("Dernière course", style = txt(13f, color = Theme.muted))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    RpIcon(if (last.b("cash")) Lucide.Banknote else Lucide.CreditCard)
                    RpText(last.s("title"), isoFormat(last.s("at"), if (sameDay) "HH:mm" else "d MMM, HH:mm") + (if (last.i("minutes") > 0) " · ${last.i("minutes")} min" else "") + if (last.b("cash")) " · Espèces" else " · Carte", Modifier.weight(1f))
                    Text("+" + euro(last.d("earnings")), style = txt(15.5f, FontWeight.Bold, Theme.ok))
                }
            }
        }
    }
    val d = main
    if (editing && d != null) GoalsSheet(d.o("goals"), { editing = false }) { goals -> main = Json(d.toString()).apply { put("goals", goals) }; editing = false }
}

@Composable
private fun Ring(total: Double, goal: Double, now: Boolean, name: String) = Column(Modifier.fillMaxWidth().heightIn(min = 316.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically)) {
    Box(Modifier.size(226.dp), contentAlignment = Alignment.Center) {
        val part = androidx.compose.animation.core.animateFloatAsState((total / goal).coerceIn(0.0, 1.0).toFloat(), androidx.compose.animation.core.tween(600), label = "goal").value
        Canvas(Modifier.fillMaxSize().padding(9.dp)) {
            val w = 17.dp.toPx()
            drawCircle(rgb(0x242428), size.minDimension / 2, style = Stroke(w))
            if (total > 0) drawArc(Color.White, -90f, 360f * part, false, style = Stroke(w, cap = StrokeCap.Round))
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(name, style = txt(13f, color = Theme.muted))
            Text(if (total < 1000) euro(total) else whole(total), style = txt(35f, FontWeight.Bold), maxLines = 1)
            Text("sur " + whole(goal), style = txt(13f, color = Theme.muted))
        }
    }
    val missing = goal - total
    Text(buildAnnotatedString {
        val bold = SpanStyle(fontWeight = FontWeight.Bold)
        if (missing <= 0) withStyle(bold) { append("Objectif atteint") }
        else { append(if (now) "Encore " else "Il manquait "); withStyle(bold) { append(euro(missing)) }; if (now) append(" pour votre objectif") }
    }, style = txt(15f))
}

@Composable
private fun Picker(period: String, day: LocalDate, today: LocalDate, view: YearMonth, setView: (YearMonth) -> Unit, days: Json, thisYear: Json, choose: (LocalDate) -> Unit) {
    val grey = rgb(0x54545C)
    @Composable
    fun arrows(title: String, last: Boolean, step: Long) = Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        @Composable
        fun round(icon: ImageVector, label: String, on: Boolean, n: Long) = Box(Modifier.size(40.dp).alpha(if (on) 1f else 0.35f).clip(CircleShape).background(Color.White.copy(alpha = 0.08f)).clickable(enabled = on) { setView(view.plusMonths(n)) }, contentAlignment = Alignment.Center) { Icon(icon, label, tint = Color.White, modifier = Modifier.size(17.dp)) }
        round(Lucide.ChevronLeft, "Avant", true, -step)
        Text(title, style = txt(15.5f, FontWeight.Bold), textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
        round(Lucide.ChevronRight, "Après", !last, step)
    }
    Column(Modifier.fillMaxWidth().heightIn(min = 316.dp).clip(RoundedCornerShape(22.dp)).background(rgb(0x2A2A2E)).padding(14.dp), verticalArrangement = Arrangement.Center) {
        when (period) {
            "week" -> Column(Modifier.height(288.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                for (i in 0 until 12) {
                    val start = monday(today).minusWeeks(i.toLong())
                    Row(Modifier.fillMaxWidth().heightIn(min = 54.dp).clip(RoundedCornerShape(14.dp)).background(if (monday(day) == start) grey else Color.Transparent).clickable { choose(start) }.padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(weekText(start), style = txt(15f, FontWeight.Bold))
                            if (i < 2) Text(if (i == 0) "Cette semaine" else "Semaine dernière", style = txt(13f, color = rgb(0xC9CCD4)))
                        }
                        Text(euro(sumDays(thisYear, start, start.plusDays(7)).total), style = txt(15f, FontWeight.Bold))
                    }
                }
            }
            "month" -> {
                arrows("${view.year}", view.year >= today.year, 12)
                for (row in 0 until 4) Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (col in 0 until 3) {
                        val first = LocalDate.of(view.year, row * 3 + col + 1, 1)
                        val total = sumDays(days, first, first.plusMonths(1)).total
                        Column(Modifier.weight(1f).height(54.dp).clip(RoundedCornerShape(14.dp)).background(if (YearMonth.from(day) == YearMonth.from(first)) grey else Color.Transparent).clickable(enabled = !first.isAfter(today)) { choose(first) },
                            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                            Text(listOf("Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc.")[row * 3 + col], style = txt(15f, FontWeight.Bold, if (total > 0) Color.White else rgb(0x8A8D96)))
                            if (total > 0) Text(whole(total), style = txt(12f, color = rgb(0xC9CCD4)))
                        }
                    }
                }
            }
            else -> {
                arrows(upperFirst(say(view.atDay(1), "MMMM yyyy")), view >= YearMonth.from(today), 1)
                Row { for (l in listOf("L", "M", "M", "J", "V", "S", "D")) Text(l, style = txt(12f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.weight(1f)) }
                val shift = view.atDay(1).dayOfWeek.value - 1
                val rows = (shift + view.lengthOfMonth() + 6) / 7
                for (row in 0 until rows) Row(Modifier.padding(top = 3.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    for (col in 0 until 7) {
                        val n = row * 7 + col - shift + 1
                        if (n !in 1..view.lengthOfMonth()) { Spacer(Modifier.weight(1f)); continue }
                        val value = view.atDay(n)
                        Column(Modifier.weight(1f).height(38.dp).alpha(if (value.isAfter(today)) 0.4f else 1f).clip(RoundedCornerShape(11.dp)).background(if (value == day) grey else Color.Transparent).clickable(enabled = !value.isAfter(today)) { choose(value) },
                            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically)) {
                            Text("$n", style = txt(14f, FontWeight.Bold))
                            Box(Modifier.size(5.dp).clip(CircleShape).background(if ((days.optJSONArray(value.toString())?.optInt(1) ?: 0) > 0) Color.White else Color.Transparent))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GoalsSheet(goals: Json, onDismiss: () -> Unit, onSaved: (Json) -> Unit) {
    val scope = rememberCoroutineScope()
    var values by remember { mutableStateOf(listOf("day", "week", "month").associateWith { "${goals.i(it)}" }) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    RpSheet("Vos objectifs", onDismiss) {
        for ((key, label) in listOf("day" to "Par jour", "week" to "Par semaine", "month" to "Par mois"))
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(16.dp)).background(Theme.raised).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(label, style = txt(15f), modifier = Modifier.weight(1f))
                BasicTextField(values[key].orEmpty(), { v -> values = values + (key to v.filter { it.isDigit() }.take(5)) }, singleLine = true, textStyle = txt(20f, FontWeight.Bold).copy(textAlign = TextAlign.End), cursorBrush = SolidColor(Color.White), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.width(110.dp))
                Text("€", style = txt(16f, FontWeight.Bold))
            }
        ErrorText(error)
        RpButton("Enregistrer", busy = busy) {
            busy = true; error = ""
            scope.launch {
                try {
                    val body = Json(); for ((k, v) in values) body.put(k, v.toIntOrNull() ?: 0)
                    onSaved(NativeAPI.call("PATCH", "/drivers/me/revenue", json("goals" to body)).o("goals"))
                } catch (e: Exception) { error = e.userMessage() }
                busy = false
            }
        }
    }
}

// MARK: Mes courses

private fun whenText(iso: String): String {
    val hour = isoFormat(iso, "HH:mm"); val day = isoFormat(iso, "yyyy-MM-dd"); val today = parisToday()
    return when {
        day == today.toString() -> "Aujourd’hui"
        day == today.minusDays(1).toString() -> "Hier"
        day > today.minusDays(7).toString() -> upperFirst(isoFormat(iso, "EEEE"))
        else -> upperFirst(isoFormat(iso, "EEE d MMM"))
    } + ", " + hour
}

@Composable
fun DriverTripsView() {
    var month by remember { mutableStateOf(YearMonth.from(parisToday())) }
    var filter by remember { mutableStateOf("all") }
    var trips by remember { mutableStateOf<List<Json>?>(null) }
    var error by remember { mutableStateOf("") }
    var picking by remember { mutableStateOf(false) }
    var opened by remember { mutableStateOf<Json?>(null) }
    LaunchedEffect(month, filter) {
        trips = null
        try { trips = NativeAPI.call("GET", "/drivers/me/trips?month=$month&status=$filter").a("trips"); error = "" } catch (e: Exception) { error = e.userMessage() }
    }
    fun name(m: YearMonth) = upperFirst(say(m.atDay(1), "MMMM yyyy"))
    Screen("Mes courses") {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            RpButton(name(month), Modifier.weight(1f), icon = Lucide.CalendarDays, white = false, small = true) { picking = !picking }
            RpButton(when (filter) { "completed" -> "Terminées"; "cancelled" -> "Annulées"; else -> "Toutes" }, Modifier.width(118.dp), white = false, small = true) {
                filter = when (filter) { "all" -> "completed"; "completed" -> "cancelled"; else -> "all" }
            }
        }
        if (picking) RpBox {
            for (i in 0 until 12) {
                val value = YearMonth.from(parisToday()).minusMonths(i.toLong())
                if (i > 0) RpLine()
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { month = value; picking = false }, verticalAlignment = Alignment.CenterVertically) {
                    Text(name(value), style = txt(15f, FontWeight.Bold), modifier = Modifier.weight(1f))
                    if (value == month) Icon(Lucide.Check, null, tint = Color.White, modifier = Modifier.size(18.dp))
                }
            }
        }
        ErrorText(error)
        if (trips == null && error.isEmpty()) LoadingBox()
        if (trips?.isEmpty() == true) RpHero(Lucide.Car, "Aucune course", "Rien pour ${name(month).lowercase(Locale.FRANCE)}.") {}
        for (trip in trips ?: emptyList()) Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).clickable { opened = trip }.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            TripShape(trip.optJSONArray("shape"), Modifier.size(86.dp).clip(RoundedCornerShape(16.dp)))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(whenText(trip.s("at")), style = txt(13f, color = Theme.muted))
                Text(trip.s("from"), style = txt(15.5f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(trip.s("to"), style = txt(15.5f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (trip.s("status") == "completed") Text("+" + euro(trip.d("earnings")), style = txt(15.5f, FontWeight.Bold, Theme.ok)) else Text("Annulée", style = txt(15f, FontWeight.Bold, Theme.muted))
                Icon(if (trip.b("cash")) Lucide.Banknote else Lucide.CreditCard, null, tint = Theme.muted, modifier = Modifier.size(18.dp))
            }
        }
    }
    opened?.let { TripDetail(it) { opened = null } }
}

/** Le trajet en petit : sa forme seulement, sur un fond dessiné. */
@Composable
fun TripShape(shape: JSONArray?, modifier: Modifier) = Canvas(modifier.background(rgb(0x1C1D20))) {
    val side = size.minDimension; val left = (size.width - side) / 2
    val road = rgb(0x303237)
    for ((a, b) in listOf(0.16f to 0.30f, 0.74f to 0.66f, -0.5f to -0.35f, 1.35f to 1.25f)) drawLine(road, Offset(left + a * side, 0f), Offset(left + b * side, size.height), 5.dp.toPx())
    for ((a, b) in listOf(0.38f to 0.22f, 0.82f to 0.68f)) drawLine(road, Offset(0f, a * size.height), Offset(size.width, b * size.height), 5.dp.toPx())
    if (shape == null || shape.length() < 2) return@Canvas
    val line = Path()
    for (i in 0 until shape.length()) {
        val p = shape.optJSONArray(i) ?: continue
        val x = left + side * (0.14f + p.optDouble(0).toFloat() * 0.0072f); val y = side * (0.14f + p.optDouble(1).toFloat() * 0.0072f)
        if (i == 0) line.moveTo(x, y) else line.lineTo(x, y)
    }
    drawPath(line, Color.Black.copy(alpha = 0.5f), style = Stroke(7.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    drawPath(line, Color.White, style = Stroke(4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
}

@Composable
private fun TripDetail(trip: Json, onDismiss: () -> Unit) {
    var write by remember { mutableStateOf<TeamNote?>(null) }
    val at = trip.s("at"); val done = trip.s("status") == "completed"
    val about = "Course ${trip.s("from")} → ${trip.s("to")}, le ${isoFormat(at, "d MMMM 'à' HH:mm")} (réf. ${trip.s("id").take(8)})."
    RpSheet("${trip.s("from")} → ${trip.s("to")}", onDismiss) {
        TripShape(trip.optJSONArray("shape"), Modifier.fillMaxWidth().height(170.dp).clip(RoundedCornerShape(20.dp)).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(20.dp)))
        RpBox {
            DpRow(upperFirst(isoFormat(at, "EEEE d MMMM")), if (done) isoFormat(trip.s("startAt"), "HH:mm") + " → " + isoFormat(at, "HH:mm") else isoFormat(at, "HH:mm"))
            if (trip.d("km") > 0) { RpLine(); DpRow("Distance", String.format(Locale.FRANCE, "%.1f km", trip.d("km"))) }
            RpLine(); DpRow("Payée par", if (trip.b("cash")) "Espèces" else "Carte")
        }
        if (done) RpBox {
            DpRow("Prix de la course", euro(trip.d("price")))
            if (trip.d("commission") > 0) { RpLine(); DpRow("Commission StrasDrive (${trip.i("commissionRate")} %)", "−" + euro(trip.d("commission"))) }
            RpLine(); DpRow("Vous gagnez", euro(trip.d("earnings")), Theme.ok)
        } else RpNote("Cette course a été annulée.")
        RpBox {
            RpLink(Lucide.Archive, "Un objet a été oublié") { write = TeamNote("Objet oublié", "Un objet a été oublié", about, "Décrivez l’objet trouvé…") }
            RpLine()
            RpLink(Lucide.Flag, "Signaler un problème") { write = TeamNote("Course et prise en charge", "Signaler un problème", about) }
        }
    }
    write?.let { WriteTeam(it, { write = null }) }
}

/** Libellé à gauche, valeur à droite. */
@Composable
fun DpRow(label: String, value: String, tint: Color = Color.White) = Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
    Text(label, style = txt(14.5f, color = Theme.muted), modifier = Modifier.weight(1f))
    Text(value, style = txt(15f, FontWeight.Bold, tint), textAlign = TextAlign.End)
}

/** Tuile : icône en haut, titre en bas. */
@Composable
fun DpTile(icon: ImageVector, title: String, modifier: Modifier, onClick: () -> Unit) = Column(
    modifier.heightIn(min = 84.dp).clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).clickable(onClick = onClick).padding(14.dp), verticalArrangement = Arrangement.spacedBy(14.dp),
) { Icon(icon, null, tint = Color.White, modifier = Modifier.size(21.dp)); Text(title, style = txt(14.5f, FontWeight.Bold)) }

/** Écrire à l'équipe : l'objet est déjà choisi, il ne reste que le message. */
class TeamNote(val subject: String, val title: String, val intro: String = "", val hint: String = "Expliquez en quelques mots…")

@Composable
fun WriteTeam(note: TeamNote, onDismiss: () -> Unit, onSent: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    RpSheet(note.title, onDismiss) {
        if (sent) {
            Text("Message envoyé. L’assistant automatique a répondu dans Inbox ; un responsable reprend si besoin.", style = txt(15.5f))
            RpButton("Fermer") { onDismiss() }
        } else {
            BasicTextField(text, { text = it.take(3800) }, textStyle = txt(16f), cursorBrush = SolidColor(Color.White), modifier = Modifier.fillMaxWidth().heightIn(min = 150.dp).clip(RoundedCornerShape(16.dp)).background(Theme.raised).padding(16.dp),
                decorationBox = { inner -> Box { if (text.isEmpty()) Text(note.hint, style = txt(16f, color = Theme.muted)); inner() } })
            ErrorText(error)
            RpButton("Envoyer", busy = busy, enabled = text.isNotBlank()) {
                busy = true; error = ""
                scope.launch {
                    try {
                        NativeAPI.call("POST", "/drivers/me/inbox/support", json("subject" to note.subject, "text" to (if (note.intro.isEmpty()) text.trim() else note.intro + "\n" + text.trim())))
                        sent = true; onSent()
                    } catch (e: Exception) { error = e.userMessage() }
                    busy = false
                }
            }
        }
    }
}
