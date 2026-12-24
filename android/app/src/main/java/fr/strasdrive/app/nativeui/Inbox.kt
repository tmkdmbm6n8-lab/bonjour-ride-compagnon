package fr.strasdrive.app.nativeui

import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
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
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import kotlin.math.roundToInt

// Inbox chauffeur : copie de /driver/inbox (conversations avec l'administration).

private val INBOX_SUBJECTS = listOf(
    "Course et prise en charge", "Annulation de course", "Paiement d’une course", "Portefeuille et virement",
    "Documents professionnels", "Véhicule et gamme", "Comportement d’un passager", "Objet oublié",
    "Problème de GPS ou d’application", "Compte et accès",
)

private object InboxRead {
    private fun key() = "inbox-read:${Session.user.s("id").ifEmpty { "account" }}"
    fun load(): MutableMap<String, String> = try {
        val o = JSONObject(Prefs.string(key()) ?: "{}"); o.keys().asSequence().associateWith { o.optString(it) }.toMutableMap()
    } catch (_: Exception) { mutableMapOf() }
    fun save(map: Map<String, String>) { Prefs.setString(key(), JSONObject(map).toString()) }
}

private fun inboxTime(iso: String, pattern: String) = parseIso(iso)?.let { formatDate(it, pattern) } ?: ""

@Composable
fun InboxView() {
    val scope = rememberCoroutineScope()
    var threads by remember { mutableStateOf<List<Json>?>(null) }
    var page by remember { mutableIntStateOf(1) }
    var hasMore by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var warnings by remember { mutableStateOf<List<Json>>(emptyList()) }
    var write by remember { mutableStateOf<TeamNote?>(null) }
    var read by remember { mutableStateOf(InboxRead.load().toMap()) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var warningOpen by remember { mutableStateOf(false) }
    var deleteTarget by remember { mutableStateOf<Json?>(null) }
    var deleting by remember { mutableStateOf(false) }
    var deleteError by remember { mutableStateOf("") }
    var tick by remember { mutableIntStateOf(0) }
    val hidden = remember { HashMap<String, String>() }

    suspend fun load() {
        try {
            val res = NativeAPI.call("GET", "/drivers/me/inbox?page=$page")
            val next = res.a("threads")
            val merged = LinkedHashMap<String, Json>()
            if (page > 1) threads?.forEach { merged[it.s("id")] = it }
            next.forEach { merged[it.s("id")] = it }
            threads = merged.values.filter { hidden[it.s("id")] != it.s("updatedAt") }.sortedByDescending { parseIso(it.s("updatedAt"))?.time ?: 0L }
            hasMore = res.b("hasMore"); error = ""
        } catch (e: Exception) { error = e.userMessage() }
        try { warnings = NativeAPI.call("GET", "/drivers/me/warnings").a("warnings") } catch (_: Exception) { }
    }
    // Actualisation toutes les 15 s, comme le site.
    OnSaved("/drivers/me/inbox/support", "/drivers/me/feedback") { load() }
    LaunchedEffect(page, tick) { while (true) { load(); delay(15_000) } }

    fun open(t: Json) {
        selectedId = t.s("id")
        val next = read.toMutableMap(); next["support:${t.s("id")}"] = t.s("updatedAt"); read = next; InboxRead.save(next)
    }

    val worst = warnings.maxByOrNull { DEGREES.indexOf(it.s("degree")) }
    DriverTab("Inbox", action = {
        Box(Modifier.size(44.dp).clip(CircleShape).background(Theme.raised).border(1.dp, rgb(0x2F2F33), CircleShape).clickable { warningOpen = true }, contentAlignment = Alignment.Center) {
            Icon(if (worst == null) Lucide.ShieldCheck else Lucide.ShieldAlert, if (worst == null) "Aucun avertissement" else "Avertissements", tint = worst?.let { warningTint(it) } ?: Theme.ok, modifier = Modifier.size(21.dp))
        }
    }) {
        RpTitle("De quoi s’agit-il ?")
        for (pair in INBOX_TOPICS.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            for ((title, subject, icon) in pair) DpTile(icon, title, Modifier.weight(1f)) { write = TeamNote(subject, title) }
        }
        if (error.isNotEmpty()) { ErrorText(error); RpSmall("Réessayer") { tick++ } }
        val list = threads
        if (list == null && error.isEmpty()) LoadingBox()
        if (!list.isNullOrEmpty()) {
            RpTitle("Vos échanges")
            RpBox {
                list.forEachIndexed { i, t ->
                    if (i > 0) RpLine()
                    SwipeDelete(onDelete = { deleteTarget = t; deleteError = "" }) { InboxRow(t, read["support:${t.s("id")}"] != t.s("updatedAt")) { open(t) } }
                }
            }
        }
        if (hasMore) RpButton("Voir les échanges plus anciens", white = false) { page++ }
    }
    if (warningOpen) WarningsSheet(warnings, { warningOpen = false }) { warningOpen = false; write = it }
    write?.let { WriteTeam(it, { write = null }) { tick++ } }
    deleteTarget?.let { target ->
        WebModal("Supprimer cette conversation ?", { if (!deleting) deleteTarget = null }) {
            Text("Êtes-vous sûr de vouloir retirer cette conversation de votre Inbox ?", style = txt(14.5f))
            Text("L’administration conserve sa copie. Une nouvelle réponse fera réapparaître la conversation.", style = txt(13f, color = Theme.muted))
            ErrorText(deleteError)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GoldButton("Annuler", Modifier.weight(1f), filled = false, enabled = !deleting) { deleteTarget = null }
                GoldButton(if (deleting) "Suppression…" else "Supprimer", Modifier.weight(1f), enabled = !deleting) {
                    deleting = true; deleteError = ""
                    scope.launch {
                        try {
                            NativeAPI.call("DELETE", "/drivers/me/inbox/support", json("id" to target.s("id"), "expectedUpdatedAt" to target.s("updatedAt")))
                            hidden[target.s("id")] = target.s("updatedAt")
                            threads = threads?.filter { it.s("id") != target.s("id") }
                            if (selectedId == target.s("id")) selectedId = null
                            deleteTarget = null; tick++
                        } catch (e: Exception) { deleteError = e.userMessage() }
                        deleting = false
                    }
                }
            }
        }
    }
    val selected = threads?.firstOrNull { it.s("id") == selectedId }
    if (selected != null) {
        ConversationSheet(selected, null, onClose = { selectedId = null }) { thread ->
            if (thread != null) {
                threads = listOf(thread) + (threads ?: emptyList()).filter { it.s("id") != thread.s("id") }
                selectedId = thread.s("id")
                val next = read.toMutableMap(); next["support:${thread.s("id")}"] = thread.s("updatedAt"); read = next; InboxRead.save(next)
            }
            tick++
        }
    }
}

private val DEGREES = listOf("mild", "medium", "severe", "critical")
private val INBOX_TOPICS = listOf(
    Triple("Une course", "Course et prise en charge", Lucide.Route), Triple("Un virement", "Portefeuille et virement", Lucide.Wallet),
    Triple("Mes documents", "Documents professionnels", Lucide.FileText), Triple("Mon véhicule", "Véhicule et gamme", Lucide.Car),
    Triple("Un passager", "Comportement d’un passager", Lucide.UserRound), Triple("Autre chose", "Autre demande", Lucide.Plus),
)
fun warningTint(w: Json) = when (w.s("degree")) { "mild" -> rgb(0xEAB308); "medium" -> rgb(0xF97316); "critical" -> rgb(0xB91C1C); else -> rgb(0xEF4444) }

private fun subjectIcon(subject: String) = when {
    subject.contains("avertissement", true) -> Lucide.ShieldAlert
    subject.contains("oubli", true) -> Lucide.MapPin
    else -> INBOX_TOPICS.firstOrNull { it.second == subject }?.third ?: if (subject.contains("paiement", true)) Lucide.Wallet else if (subject.contains("course", true)) Lucide.Route else Lucide.MessagesSquare
}

@Composable
fun InboxRow(t: Json, changed: Boolean, onClick: () -> Unit) {
    val last = t.a("messages").lastOrNull() ?: Json()
    val answered = last.s("from") == "admin"; val done = t.s("status") == "resolved"; val sent = t.b("waitingHuman")
    Row(Modifier.fillMaxWidth().background(Theme.card).clickable(onClick = onClick).padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        RpIcon(subjectIcon(t.s("subject")))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Text(t.s("subject").substringBefore(" — "), style = txt(15.5f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (answered && changed) Box(Modifier.size(8.dp).clip(CircleShape).background(Color.White))
            }
            Text((if (!answered && last.s("text").isNotEmpty()) "Vous : " else "") + last.s("text", "Nouvel échange"), style = txt(13f, color = Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(if (done) "Terminé" else if (sent) "Transmis" else if (answered) "Répondu" else "En attente", style = txt(13f, FontWeight.SemiBold, if (!done && !sent && answered) Theme.ok else Theme.muted))
    }
}

/** Trois boucliers, chacun de la couleur de son avertissement, puis toutes les informations. */
@Composable
private fun WarningsSheet(warnings: List<Json>, onDismiss: () -> Unit, onContest: (TeamNote) -> Unit) {
    var picked by remember { mutableStateOf<Json?>(null) }
    val shown = if (warnings.size == 1) warnings.first() else picked
    val stopped = warnings.any { it.s("degree") == "critical" }
    @Composable
    fun shield(tint: Color?) = Box(Modifier.size(46.dp).clip(CircleShape).background(tint?.copy(alpha = 0.2f) ?: rgb(0x1F1F23)), contentAlignment = Alignment.Center) {
        Icon(if (tint == null) Lucide.ShieldCheck else Lucide.ShieldAlert, null, tint = tint ?: rgb(0x55585F), modifier = Modifier.size(21.dp))
    }
    RpSheet(if (warnings.isEmpty()) "Aucun avertissement" else if (warnings.size > 1 && shown == null) "Avertissements" else "Avertissement", onDismiss) {
        val order = warnings.reversed()
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { for (i in 0 until 3) shield(if (stopped) rgb(0xB91C1C) else order.getOrNull(i)?.let { warningTint(it) }) }
        Text(if (stopped) "Compte suspendu" else "${minOf(3, warnings.size)} sur 3. À 3, le compte est suspendu.", style = txt(14f, color = Theme.muted))
        if (shown != null) {
            val tint = warningTint(shown); val ends = shown.s("expiresAt")
            RpBox {
                Column(Modifier.padding(vertical = 13.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(shown.s("reason"), style = txt(16f, FontWeight.Bold)); Text("Un signalement a été vérifié par notre équipe.", style = txt(14f, color = rgb(0xC9CCD4)))
                }
                RpLine(); DpRow("Reçu le", isoFormat(shown.s("receivedAt"), "d MMMM"))
                RpLine(); DpRow("Gravité", shown.s("label"), tint)
                RpLine(); DpRow(if (ends.isEmpty()) "Durée" else "Disparaît le", if (ends.isEmpty()) "Sans limite" else isoFormat(ends, "d MMMM"))
            }
            RpButton("Contester") { onContest(TeamNote("Contester un avertissement", "Contester", "Avertissement « ${shown.s("reason")} » (${shown.s("label")}) reçu le ${isoFormat(shown.s("receivedAt"), "d MMMM")}.", "Expliquez pourquoi…")) }
            if (warnings.size > 1) RpButton("Tous les avertissements", icon = Lucide.ChevronLeft, white = false) { picked = null }
        } else if (warnings.isNotEmpty()) RpBox {
            warnings.forEachIndexed { i, w ->
                if (i > 0) RpLine()
                Row(Modifier.fillMaxWidth().clickable { picked = w }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    shield(warningTint(w))
                    RpText(w.s("reason"), isoFormat(w.s("receivedAt"), "d MMM") + " · " + if (w.s("expiresAt").isEmpty()) "sans limite" else "jusqu’au " + isoFormat(w.s("expiresAt"), "d MMM"), Modifier.weight(1f))
                    Text(w.s("label"), style = txt(14f, FontWeight.Bold, warningTint(w)))
                    Icon(Lucide.ChevronRight, null, tint = Theme.muted, modifier = Modifier.size(17.dp))
                }
            }
        }
    }
}

/** Balayage vers la gauche pour faire apparaître la corbeille (rien sur un simple appui ou un défilement vertical). */
@Composable
fun SwipeDelete(onDelete: () -> Unit, content: @Composable () -> Unit) {
    var offset by remember { mutableFloatStateOf(0f) }
    var open by remember { mutableStateOf(false) }
    val shown by animateFloatAsState(if (open) -84f else minOf(0f, offset), label = "swipe")
    Box {
        if (open || offset < -4) Box(
            Modifier.matchParentSize().clip(RoundedCornerShape(24.dp)).background(rgb(0xFF5C5C)).clickable { open = false; offset = 0f; onDelete() },
            contentAlignment = Alignment.CenterEnd,
        ) { Icon(Lucide.Trash2, "Supprimer", tint = Color.White, modifier = Modifier.padding(end = 30.dp).size(22.dp)) }
        Box(
            Modifier.offset { IntOffset((shown * density).roundToInt(), 0) }.pointerInput(Unit) {
                detectHorizontalDragGestures(
                    onDragEnd = { open = offset < -50; offset = 0f },
                    onDragCancel = { offset = 0f },
                ) { _, dx -> offset = (offset + dx / density).coerceIn(-120f, 0f); if (dx > 0 && open) open = false }
            },
        ) { content() }
    }
}

/** Bulle « en train d'écrire » : trois points qui montent l'un après l'autre. */
@Composable
fun TypingDots(modifier: Modifier = Modifier) {
    val move = rememberInfiniteTransition(label = "écrit")
    val t by move.animateFloat(0f, (2 * Math.PI).toFloat(), infiniteRepeatable(tween(1200, easing = LinearEasing)), label = "points")
    Row(modifier.height(18.dp).semantics { contentDescription = "L’assistant automatique écrit" }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (i in 0 until 3) Box(Modifier.size(7.dp).graphicsLayer {
            val wave = maxOf(0f, kotlin.math.sin(t - i * 0.75f))
            alpha = 0.35f + 0.65f * wave; translationY = -4.dp.toPx() * wave
        }.clip(CircleShape).background(Color.White))
    }
}

/** Un responsable suit déjà cette demande : l'assistant automatique n'écrira pas. */
fun humanFollows(thread: Json): Boolean {
    val last = thread.a("messages").lastOrNull { it.s("from") == "admin" } ?: return false
    return !last.b("bot") && thread.s("status") != "resolved"
}

@Composable
private fun SupportBubble(who: String, time: String, mine: Boolean, content: @Composable () -> Unit) = Box(Modifier.fillMaxWidth(), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
    Column(
        Modifier.widthIn(max = 300.dp).clip(RoundedCornerShape(16.dp)).background(if (mine) rgb(0xFFFFFF, 0.16f) else rgb(0x1A1A1D))
            .border(1.dp, if (mine) rgb(0xFFFFFF, 0.35f) else Color.White.copy(alpha = 0.08f), RoundedCornerShape(16.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (who.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(who, style = txt(11.5f, FontWeight.SemiBold, if (mine) rgb(0xFFFFFF) else rgb(0xA4A9B4)))
            if (time.isNotEmpty()) Text(time, style = txt(11.5f, color = rgb(0xA4A9B4)))
        }
        content()
    }
}

/** Conversation avec l'assistance. Sans `thread` : nouvelle demande, objet donné par `note` ou à choisir. */
@Composable
fun ConversationSheet(thread: Json?, note: TeamNote?, onClose: () -> Unit, onSent: (Json?) -> Unit) {
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("") }
    var other by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var pickOpen by remember { mutableStateOf(false) }
    val subject = note?.subject ?: if (category == "other") other.trim() else category
    // Conversation à jour après l'envoi, et message parti mais pas encore enregistré.
    var current by remember { mutableStateOf<Json?>(null) }
    var pending by remember { mutableStateOf("") }
    val shown = current?.let { mine -> if (thread != null && thread.s("id") == mine.s("id") && thread.s("updatedAt") > mine.s("updatedAt")) thread else mine } ?: thread
    val compose = shown == null
    val picking = compose && note == null && pending.isEmpty()
    val messages = shown?.a("messages") ?: emptyList()
    val scroll = rememberScrollState()
    LaunchedEffect(messages.size, pending) { withFrameNanos { }; if (pending.isEmpty() && current == null) scroll.scrollTo(scroll.maxValue) else scroll.animateScrollTo(scroll.maxValue) }
    // La réponse d'un responsable apparaît sans fermer la conversation.
    LaunchedEffect(shown?.s("id")) {
        val id = shown?.s("id") ?: return@LaunchedEffect
        while (id.isNotEmpty()) {
            delay(15_000)
            if (sending) continue
            val next = try { NativeAPI.call("GET", "/drivers/me/inbox?page=1").a("threads").firstOrNull { it.s("id") == id } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }
            if (next != null && !sending) current = next
        }
    }
    FullSheet(onClose, title = shown?.s("subject") ?: note?.title ?: if (pending.isEmpty()) "Écrire à l’équipe" else subject) {
        Column(Modifier.fillMaxSize().imePadding().padding(horizontal = 16.dp)) {
            if (picking) {
                Text("Objet de la demande", style = txt(13f, FontWeight.SemiBold), modifier = Modifier.padding(top = 12.dp, bottom = 6.dp))
                Row(
                    Modifier.fillMaxWidth().height(52.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0x1A1A1D))
                        .border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp)).clickable { pickOpen = !pickOpen }.padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(when (category) { "" -> "Choisissez un objet"; "other" -> "Autre"; else -> category }, style = txt(15f, color = if (category.isEmpty()) Theme.muted else Theme.text), modifier = Modifier.weight(1f))
                    Icon(Lucide.ChevronDown, null, tint = Theme.muted, modifier = Modifier.size(18.dp))
                }
                if (pickOpen) Column(Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(12.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp))) {
                    (INBOX_SUBJECTS + "other").forEach { opt ->
                        Text(if (opt == "other") "Autre" else opt, style = txt(14.5f, if (opt == category) FontWeight.Bold else FontWeight.Normal, if (opt == category) Theme.accent else Theme.text),
                            modifier = Modifier.fillMaxWidth().clickable { category = opt; pickOpen = false; error = "" }.padding(horizontal = 14.dp, vertical = 11.dp))
                    }
                }
                if (category == "other") Box(Modifier.padding(top = 8.dp)) { Field("Précisez l’objet de votre demande…", other, { other = it.take(160) }) }
                Spacer(Modifier.weight(1f))
            } else {
                Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (compose && note != null) SupportBubble("Assistant automatique", "", false) {
                        Text(if (note.hint.startsWith("Expliquez en")) "Expliquez-nous ce qui se passe. Je vous réponds tout de suite, et un responsable reprend si besoin." else note.hint, style = txt(14.5f, color = Color.White))
                    }
                    messages.forEach { m ->
                        val mine = m.s("from") == "driver"
                        SupportBubble(if (m.b("bot")) "Assistant automatique" else when (m.s("from")) { "admin" -> "Responsable StrasDrive"; "driver" -> "Vous"; else -> "Passager" }, inboxTime(m.s("createdAt"), "HH:mm"), mine) { Text(m.s("text"), style = txt(14.5f, color = Color.White)) }
                    }
                    if (pending.isNotEmpty()) {
                        SupportBubble("Vous", "", true) { Text(pending, style = txt(14.5f, color = Color.White)) }
                        if (shown == null || !humanFollows(shown)) SupportBubble("", "", false) { TypingDots() }
                    }
                }
            }
            ErrorText(error)
            Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                BasicTextField(
                    text, { text = it.take(4000) }, textStyle = txt(15f), cursorBrush = SolidColor(Theme.accent),
                    modifier = Modifier.weight(1f).heightIn(min = 52.dp).clip(RoundedCornerShape(14.dp)).background(rgb(0x1A1A1D))
                        .border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(14.dp)).padding(14.dp),
                    decorationBox = { inner -> Box { if (text.isEmpty()) Text("Écrivez votre message…", style = txt(15f, color = Theme.muted)); inner() } },
                )
                val canSend = !sending && text.isNotBlank() && (!compose || subject.isNotEmpty())
                Row(
                    Modifier.height(52.dp).alpha(if (canSend) 1f else 0.5f).clip(RoundedCornerShape(14.dp)).background(rgb(0xFFFFFF))
                        .clickable(enabled = canSend) {
                            // Le message s'affiche et le champ se vide tout de suite ; l'envoi continue derrière.
                            val message = text.trim().take(if (note?.feedback == null) 3800 else 2000)
                            sending = true; error = ""; pending = message; text = ""
                            scope.launch {
                                try {
                                    val res = if (shown == null && note?.feedback != null) NativeAPI.call("POST", "/drivers/me/feedback", json("kind" to note.feedback, "message" to message, "chat" to true))
                                    else NativeAPI.call("POST", "/drivers/me/inbox/support", if (shown != null) json("text" to message, "id" to shown.s("id")) else json("subject" to subject, "text" to (if (note?.intro.isNullOrEmpty()) message else note?.intro + "\n" + message)))
                                    if (res.present("thread")) current = res.o("thread")
                                    onSent(if (res.present("thread")) res.o("thread") else null)
                                } catch (e: Exception) { error = e.userMessage(); if (text.isEmpty()) text = message }
                                pending = ""; sending = false
                            }
                        }.padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(Lucide.Send, null, tint = rgb(0x000000), modifier = Modifier.size(16.dp))
                    Text("Envoyer", style = txt(14.5f, FontWeight.Bold, rgb(0x000000)))
                }
            }
            if (picking && category.isEmpty() && error.isEmpty()) Text("Choisissez un objet ou précisez votre demande dans Autre.", style = txt(12f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp))
        }
    }
}
