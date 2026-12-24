package fr.strasdrive.app.nativeui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Page d'un onglet du chauffeur : fond noir, grand titre, contenu qui défile. */
@Composable
fun DriverTab(title: String, action: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState()).padding(start = 18.dp, end = 18.dp, top = 18.dp, bottom = 28.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
) {
    Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = txt(30f, FontWeight.Bold), modifier = Modifier.weight(1f))
        action?.invoke()
    }
    content()
}

@Composable
fun RouteDots(gap: Int = 14) = Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
    Box(Modifier.size(8.dp).clip(CircleShape).background(Color.White))
    Box(Modifier.size(2.dp, gap.dp).background(rgb(0x3A3A40)))
    Box(Modifier.size(8.dp).clip(RoundedCornerShape(2.dp)).background(Color.White))
}

private fun until(iso: String): String {
    val minutes = maxOf(0L, ((parseIso(iso)?.time ?: 0L) - System.currentTimeMillis()) / 60_000)
    return when {
        minutes < 60 -> "Dans $minutes min"
        minutes < 1440 -> "Dans ${minutes / 60} h" + if (minutes % 60 > 0) " %02d".format(minutes % 60) else ""
        else -> "Dans ${minutes / 1440} jour" + if (minutes >= 2880) "s" else ""
    }
}

/** Réservations du chauffeur, lues même onglet fermé : une annulation du client allume la pastille de « Réserv ». */
object ReservationNews {
    var items by mutableStateOf<List<Json>>(emptyList())
    /** Acceptées puis annulées par le client : affichées jusqu'à « Compris ». */
    var canceled by mutableStateOf<List<Json>>(emptyList())
    var loading by mutableStateOf(true)
    var error by mutableStateOf("")
    val count get() = canceled.size + items.count { it.s("status") == "modified_pending" }

    suspend fun refresh() {
        try {
            val res = NativeAPI.call("GET", "/drivers/me/accepted-reservations")
            val fresh = res.a("reservations"); val gone = res.a("canceled")
            if (fresh.toString() != items.toString()) items = fresh
            if (gone.toString() != canceled.toString()) canceled = gone
            NativePush.scheduleReminders(fresh)
            error = ""
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }

    /** Si l'envoi échoue, la liste revient toute seule à la prochaine lecture. */
    suspend fun dismiss() {
        val ids = org.json.JSONArray(canceled.map { it.s("id") })
        canceled = emptyList()
        try { NativeAPI.call("POST", "/drivers/me/accepted-reservations/seen", json("ids" to ids)) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
    }
}

/** Relit les réservations toutes les 30 secondes et dès qu'un changement est annoncé. */
@Composable
fun WatchReservations() {
    LaunchedEffect(Unit) { ReservationNews.items = emptyList(); ReservationNews.canceled = emptyList(); ReservationNews.loading = true; while (true) { ReservationNews.refresh(); delay(30_000) } }
    OnSaved("/drivers/me/accepted-reservations", "/drivers/me/advance-reservations", "/rides/") { ReservationNews.refresh() }
}

/** Onglet Réserv : la prochaine course en grand, le reste dessous. */
@Composable
fun ReservationsView() {
    val scope = rememberCoroutineScope()
    var items by ReservationNews::items
    val loading = ReservationNews.loading
    var error by ReservationNews::error
    val canceled = ReservationNews.canceled
    var picked by remember { mutableStateOf("") }
    var cancelId by remember { mutableStateOf<String?>(null) }
    var starting by remember { mutableStateOf(false) }
    val sorted = items.sortedBy { parseIso(it.s("scheduled_at"))?.time ?: Long.MAX_VALUE }
    val next = sorted.firstOrNull { it.s("id") == picked } ?: sorted.firstOrNull()
    val later = sorted.filter { it !== next }
    DriverTab("Réservations") {
        ErrorText(error)
        if (loading) LoadingBox()
        if (canceled.isNotEmpty()) RpBox {
            for (item in canceled) Row(Modifier.fillMaxWidth().padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                RpDate(item.s("scheduled_at"))
                RpText(isoFormat(item.s("scheduled_at"), "HH:mm") + " · " + item.s("dropoff_address").substringBefore(","), "Annulée par le client", Modifier.weight(1f), tint = rgb(0xFF6B6B))
            }
            RpButton("Compris", Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 14.dp), white = false, small = true) { scope.launch { ReservationNews.dismiss() } }
        }
        if (!loading && error.isEmpty() && next == null && canceled.isEmpty()) RpHero(Lucide.CalendarDays, "Aucune réservation", "Vos courses acceptées à l’avance arrivent ici.") {}
        if (next != null) {
            val changed = next.s("status") == "modified_pending"
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.card).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(20.dp))) {
                Box(Modifier.fillMaxWidth().height(150.dp).background(Theme.raised)) {
                    if (next.o("pickup").present("lat")) key(next.s("id")) { OfferMiniMap(Json(next.toString()).apply { put("rideId", next.s("id")) }, Modifier.fillMaxSize()) }
                    Box(Modifier.fillMaxSize().blockTouches())
                    Row(Modifier.padding(12.dp).clip(CircleShape).background(Color.White).padding(horizontal = 13.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(Lucide.Clock, null, tint = Color.Black, modifier = Modifier.size(16.dp))
                        Text(until(next.s("scheduled_at")), style = txt(13.5f, FontWeight.Bold, Color.Black))
                    }
                }
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text((if (next === sorted.first()) "Prochaine · " else "") + isoFormat(next.s("scheduled_at"), "EEEE d MMMM"), style = txt(13f, color = Theme.muted))
                            Text(isoFormat(next.s("scheduled_at"), "HH:mm"), style = txt(29f, FontWeight.Bold))
                        }
                        if (next.present("estimated_price")) Text(euro(next.d("estimated_price")), style = txt(21f, FontWeight.Bold))
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RouteDots()
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(next.s("pickup_address"), style = txt(15f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(next.s("dropoff_address"), style = txt(15f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Text(next.s("transport_number"), style = txt(13f, color = Theme.muted))
                    }
                    if (changed) Text("Le client a changé l’heure ou l’adresse.", style = txt(14f, FontWeight.SemiBold, Theme.warning))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (changed) RpButton("Confirmer", Modifier.weight(3f)) {
                            scope.launch {
                                try {
                                    NativeAPI.call("POST", "/drivers/me/accepted-reservations/confirm-change", json("id" to next.s("id")))
                                    items = items.map { if (it.s("id") == next.s("id")) Json(it.toString()).apply { put("status", "confirmed") } else it }
                                    error = ""
                                } catch (e: Exception) { error = e.userMessage() }
                            }
                        } else RpButton(if (canStart(next)) "Démarrer" else startText(next), Modifier.weight(3f), icon = Lucide.Play, white = canStart(next), busy = starting, enabled = canStart(next)) {
                            // Même écran que pour une course normale ; le client est prévenu.
                            starting = true; error = ""
                            scope.launch {
                                try { NativeAPI.call("POST", "/drivers/me/accepted-reservations/start", json("id" to next.s("id"))) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
                                starting = false
                            }
                        }
                        RpButton(if (changed) "Refuser" else "Annuler", Modifier.weight(2f), white = false) { cancelId = next.s("id") }
                    }
                }
            }
        }
        if (later.isNotEmpty()) {
            RpTitle("Ensuite", "${later.size} course${if (later.size > 1) "s" else ""} · ${euro(later.sumOf { it.d("estimated_price") })}")
            RpBox {
                later.forEachIndexed { i, item ->
                    if (i > 0) RpLine()
                    val changed = item.s("status") == "modified_pending"
                    Row(Modifier.fillMaxWidth().clickable { picked = item.s("id") }.padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RpDate(item.s("scheduled_at"))
                        RpText(isoFormat(item.s("scheduled_at"), "HH:mm") + " · " + shortAddress(item.s("dropoff_address")), if (changed) "À confirmer" else "Acceptée", Modifier.weight(1f), tint = if (changed) Theme.warning else Theme.ok)
                        if (item.present("estimated_price")) Text(euro(item.d("estimated_price")), style = txt(15.5f, FontWeight.Bold))
                    }
                }
            }
        }
    }
    cancelId?.let { id ->
        ConfirmDialog("Annuler cette réservation ?", "Elle sera proposée à un autre chauffeur.", "Annuler la réservation", onConfirm = {
            cancelId = null
            scope.launch {
                try { NativeAPI.call("POST", "/drivers/me/accepted-reservations/cancel", json("id" to id)); items = items.filter { it.s("id") != id } }
                catch (e: Exception) { error = e.userMessage() }
            }
        }, onDismiss = { cancelId = null })
    }
}

/** « Démarrer » s'ouvre 45 minutes avant l'heure (START_BEFORE_MS du site). */
private const val START_BEFORE = 45 * 60 * 1000L
private fun canStart(item: Json) = (parseIso(item.s("scheduled_at"))?.time ?: Long.MAX_VALUE) - START_BEFORE <= System.currentTimeMillis()
private fun startText(item: Json): String {
    val opens = (parseIso(item.s("scheduled_at"))?.time ?: return "Démarrer") - START_BEFORE
    return if (opens - System.currentTimeMillis() < 12 * 3600000L) "Dès " + formatDate(java.util.Date(opens), "HH:mm") else "45 min avant"
}
