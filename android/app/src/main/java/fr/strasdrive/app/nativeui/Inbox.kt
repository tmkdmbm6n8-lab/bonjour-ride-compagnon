package fr.strasdrive.app.nativeui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
    var warnings by remember { mutableIntStateOf(0) }
    var read by remember { mutableStateOf(InboxRead.load().toMap()) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var compose by remember { mutableStateOf(false) }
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
        try { warnings = NativeAPI.call("GET", "/drivers/me").o("driver").i("activeWarningsCount") } catch (_: Exception) { }
    }
    // Actualisation toutes les 15 s, comme le site.
    LaunchedEffect(page, tick) { while (true) { load(); delay(15_000) } }

    fun open(t: Json) {
        selectedId = t.s("id")
        val next = read.toMutableMap(); next["support:${t.s("id")}"] = t.s("updatedAt"); read = next; InboxRead.save(next)
    }

    Column(
        Modifier.fillMaxSize().background(rgb(0x000000)).windowInsetsPadding(WindowInsets.statusBars).verticalScroll(rememberScrollState())
            .padding(start = 18.dp, end = 18.dp, top = 24.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Inbox", style = txt(30f, FontWeight.Bold, Color.White).copy(letterSpacing = (-0.9f).sp()), modifier = Modifier.weight(1f))
            Box(
                Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(rgb(0x1A1A1D)).border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(14.dp))
                    .clickable { compose = true; selectedId = null },
                contentAlignment = Alignment.Center,
            ) { Icon(Lucide.Plus, "Écrire à l'administration", tint = Color.White, modifier = Modifier.size(20.dp)) }
        }
        Text(
            "Administration", style = txt(13.6f, FontWeight.SemiBold, rgb(0xFFFFFF)),
            modifier = Modifier.clip(CircleShape).background(rgb(0xFFFFFF, 0.12f)).border(1.dp, rgb(0xFFFFFF, 0.35f), CircleShape).padding(horizontal = 16.dp, vertical = 8.dp),
        )
        if (warnings > 0) {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(rgb(0x1A1A1D)).border(1.dp, Theme.warning.copy(alpha = 0.45f), RoundedCornerShape(18.dp))
                    .clickable { warningOpen = true }.padding(horizontal = 16.dp, vertical = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Icon(Lucide.ShieldCheck, null, tint = Theme.warning, modifier = Modifier.size(20.dp))
                Column(Modifier.weight(1f)) {
                    Text("$warnings avertissement${if (warnings > 1) "s" else ""} actif${if (warnings > 1) "s" else ""}", style = txt(15f, FontWeight.Bold, Theme.warning))
                    Text("Appuyez pour voir les informations", style = txt(13f, color = Theme.muted))
                }
                Icon(Lucide.ChevronRight, null, tint = Theme.warning, modifier = Modifier.size(18.dp))
            }
        }
        if (error.isNotEmpty()) {
            ErrorText(error)
            GoldButton("Réessayer", filled = false, fill = false) { tick++ }
        }
        val list = threads
        if (list == null && error.isEmpty()) LoadingBox()
        if (list != null && list.isEmpty() && warnings == 0) {
            Column(Modifier.fillMaxWidth().padding(top = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Lucide.MessagesSquare, null, tint = rgb(0xA4A9B4), modifier = Modifier.size(36.dp))
                Text("Aucun message dans cette section.", style = txt(14f, color = rgb(0xA4A9B4)))
                Text(
                    "Écrire à l'administration", style = txt(14f, FontWeight.SemiBold, rgb(0x000000)),
                    modifier = Modifier.clip(CircleShape).background(rgb(0xFFFFFF)).clickable { compose = true; selectedId = null }.padding(horizontal = 18.dp, vertical = 10.dp),
                )
            }
        }
        list?.forEach { t ->
            SwipeDelete(onDelete = { deleteTarget = t; deleteError = "" }) {
                InboxCard(t, read["support:${t.s("id")}"] != t.s("updatedAt")) { open(t) }
            }
        }
        if (hasMore) GoldButton("Charger les échanges plus anciens", filled = false) { page++ }
    }

    if (warningOpen) WebModal("Avertissements", { warningOpen = false }) {
        Text("Un avertissement peut être attribué après vérification d’un signalement par l’administration. Les signalements très légers ne comptent pas comme avertissement.", style = txt(14f))
        Text("Selon les faits, un avertissement peut compter pendant 14 jours, pendant 30 jours ou sans expiration automatique. Le nombre affiché comprend uniquement les avertissements actifs.", style = txt(14f))
        Text("À trois avertissements actifs, votre compte chauffeur est suspendu définitivement. Des faits extrêmement graves peuvent entraîner une suspension immédiate après vérification par l’administration.", style = txt(14f))
        Text("La suspension concerne votre activité chauffeur. Pour toute question ou si vous pensez qu’une erreur a été commise, contactez l’assistance.", style = txt(14f))
        GoldButton("Fermer", filled = false) { warningOpen = false }
    }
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
    if (compose || selected != null) {
        ConversationSheet(selected, compose, onClose = { selectedId = null; compose = false }) { thread ->
            if (thread != null) {
                threads = listOf(thread) + (threads ?: emptyList()).filter { it.s("id") != thread.s("id") }
                selectedId = thread.s("id")
                val next = read.toMutableMap(); next["support:${thread.s("id")}"] = thread.s("updatedAt"); read = next; InboxRead.save(next)
            }
            compose = false; tick++
        }
    }
}

private fun Float.sp() = androidx.compose.ui.unit.TextUnit(this, androidx.compose.ui.unit.TextUnitType.Sp)

/** .drv-inbox-card : en-tête « Administration » + point non lu, objet, dernier message, nombre de messages. */
@Composable
private fun InboxCard(t: Json, unread: Boolean, onClick: () -> Unit) {
    val msgs = t.a("messages")
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(if (unread) rgb(0x1A1A1D) else rgb(0x1A1A1D))
            .border(1.dp, if (unread) rgb(0xFFFFFF, 0.35f) else Theme.cardLine, RoundedCornerShape(24.dp)).clickable(onClick = onClick)
            .padding(horizontal = 17.dp, vertical = 16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                Modifier.clip(RoundedCornerShape(6.dp)).background(rgb(0xFFFFFF, 0.15f)).padding(horizontal = 9.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Icon(Lucide.ShieldCheck, null, tint = rgb(0xFFFFFF), modifier = Modifier.size(13.dp))
                Text("Administration", style = txt(12f, FontWeight.SemiBold, rgb(0xFFFFFF)))
            }
            if (unread) Box(Modifier.size(8.dp).clip(CircleShape).background(rgb(0xFFFFFF)))
            Spacer(Modifier.weight(1f))
            Text(inboxTime(t.s("updatedAt"), "d MMM, HH:mm"), style = txt(11.5f, color = rgb(0xA4A9B4)))
        }
        Text(t.s("subject"), style = txt(15f, FontWeight.Bold, Color.White), modifier = Modifier.padding(top = 12.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(msgs.lastOrNull()?.s("text")?.ifEmpty { null } ?: "Nouvelle discussion ouverte", style = txt(13.5f, color = rgb(0xA4A9B4)),
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
        Box(Modifier.padding(top = 12.dp).fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.08f)))
        Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            val n = maxOf(1, msgs.size)
            Text("$n message${if (n > 1) "s" else ""}", style = txt(11.5f, color = rgb(0xA4A9B4)), modifier = Modifier.weight(1f))
            Icon(Lucide.ChevronRight, null, tint = rgb(0xA4A9B4), modifier = Modifier.size(15.dp))
        }
    }
}

/** Balayage vers la gauche pour faire apparaître la corbeille (rien sur un simple appui ou un défilement vertical). */
@Composable
private fun SwipeDelete(onDelete: () -> Unit, content: @Composable () -> Unit) {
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

@Composable
private fun ConversationSheet(thread: Json?, compose: Boolean, onClose: () -> Unit, onSent: (Json?) -> Unit) {
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("") }
    var other by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var pickOpen by remember { mutableStateOf(false) }
    val subject = if (category == "other") other.trim() else category
    val scroll = rememberScrollState()
    LaunchedEffect(thread?.a("messages")?.size) { scroll.scrollTo(scroll.maxValue) }
    FullSheet(onClose, title = if (compose) "Nouvel échange avec l'administration" else thread?.s("subject")) {
        Column(Modifier.fillMaxSize().imePadding().padding(horizontal = 16.dp)) {
            if (compose) {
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
                    thread?.a("messages")?.forEach { m ->
                        val mine = m.s("from") == "driver"
                        Box(Modifier.fillMaxWidth(), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
                            Column(
                                Modifier.widthIn(max = 300.dp).clip(RoundedCornerShape(16.dp)).background(if (mine) rgb(0xFFFFFF, 0.16f) else rgb(0x1A1A1D))
                                    .border(1.dp, if (mine) rgb(0xFFFFFF, 0.35f) else Color.White.copy(alpha = 0.08f), RoundedCornerShape(16.dp)).padding(12.dp),
                            ) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(when (m.s("from")) { "admin" -> "StrasDrive Régulation"; "driver" -> "Vous"; else -> "Passager" }, style = txt(11.5f, FontWeight.SemiBold, if (mine) rgb(0xFFFFFF) else rgb(0xA4A9B4)))
                                    Text(inboxTime(m.s("createdAt"), "HH:mm"), style = txt(11.5f, color = rgb(0xA4A9B4)))
                                }
                                Text(m.s("text"), style = txt(14.5f, color = Color.White), modifier = Modifier.padding(top = 4.dp))
                            }
                        }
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
                            sending = true; error = ""
                            scope.launch {
                                try {
                                    val body = json("text" to text)
                                    if (compose) body.put("subject", subject) else body.put("id", thread?.s("id"))
                                    val res = NativeAPI.call("POST", "/drivers/me/inbox/support", body)
                                    text = ""
                                    onSent(if (res.present("thread")) res.o("thread") else null)
                                } catch (e: Exception) { error = e.userMessage() }
                                sending = false
                            }
                        }.padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(Lucide.Send, null, tint = rgb(0x000000), modifier = Modifier.size(16.dp))
                    Text(if (sending) "Envoi…" else "Envoyer", style = txt(14.5f, FontWeight.Bold, rgb(0x000000)))
                }
            }
            if (compose && category.isEmpty() && error.isEmpty()) Text("Choisissez un objet ou précisez votre demande dans Autre.", style = txt(12f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp))
        }
    }
}
