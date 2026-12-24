package fr.strasdrive.app.nativeui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

private val star = "M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.5l-5.9 3.2 1.2-6.6L2.5 9.5l6.6-.9z"

/** Étoile pleine ou vide, de la même forme dans les deux cas. */
@Composable
private fun RateStar(on: Boolean) = androidx.compose.foundation.Canvas(Modifier.size(34.dp)) {
    val path = androidx.compose.ui.graphics.vector.PathParser().parsePathString(star).toPath()
    path.transform(androidx.compose.ui.graphics.Matrix().apply { scale(size.width / 24f, size.height / 24f) })
    if (on) drawPath(path, Color.White) else drawPath(path, rgb(0x55555C), style = androidx.compose.ui.graphics.drawscope.Stroke(1.6.dp.toPx(), join = androidx.compose.ui.graphics.StrokeJoin.Round))
}

/** Barre à faire défiler : 0 € au départ, un euro à la fois. */
@Composable
private fun TipRoll(value: Int, limit: Int, onChange: (Int) -> Unit) {
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val step = with(LocalDensity.current) { 68.dp.toPx() }
    // Montant au centre, entre deux chiffres pendant que le doigt glisse.
    val place = remember { Animatable(value.toFloat()) }
    fun pick(n: Int) { if (n != value) { onChange(n); haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove) } }
    fun settle(n: Int) { val end = n.coerceIn(0, limit); pick(end); scope.launch { place.animateTo(end.toFloat(), spring(0.86f, 380f)) } }
    val drag = rememberDraggableState { delta -> val next = (place.value - delta / step).coerceIn(0f, limit.toFloat()); scope.launch { place.snapTo(next) }; pick(next.roundToInt()) }
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Pourboire", style = txt(13.5f, color = Theme.muted))
        Box(
            Modifier.fillMaxWidth().height(54.dp).clip(CircleShape).background(Theme.card)
                .draggable(drag, Orientation.Horizontal, onDragStopped = { speed -> settle((place.value - speed * 0.12f / step).roundToInt()) })
                .semantics { contentDescription = "Pourboire, $value euros"; progressBarRangeInfo = ProgressBarRangeInfo(value.toFloat(), 0f..limit.toFloat(), limit - 1); setProgress { settle(it.roundToInt()); true } },
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.size(76.dp, 46.dp).clip(CircleShape).background(Color.White))
            for (n in 0..limit) {
                val away = abs(n - value)
                Box(
                    Modifier.offset { IntOffset(((n - place.value) * step).roundToInt(), 0) }.requiredSize(68.dp, 54.dp)
                        .clickable(remember { MutableInteractionSource() }, null) { settle(n) }.alpha(if (away == 0) 1f else if (away == 1) 0.75f else 0.35f),
                    contentAlignment = Alignment.Center,
                ) { Text("$n €", style = txt(16f, FontWeight.Bold, if (away == 0) Color.Black else rgb(0xC6C9D1)), maxLines = 1) }
            }
        }
        Text("Faites glisser", style = txt(12.5f, color = Theme.muted))
    }
}

/**
 * Fin de course : note, puis pourboire si la carte n'est pas encore débitée. Sans aucun geste, la page se ferme seule ;
 * le débit ne dépend jamais d'elle, le serveur le fait. `remind` : rappel à l'ouverture suivante, sans pourboire.
 */
@Composable
fun RideEndSheet(ride: Json, remind: Boolean = false, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    var rating by remember { mutableIntStateOf(0) }
    var outside by remember { mutableStateOf(false) }
    var comment by remember { mutableStateOf("") }
    var tip by remember { mutableIntStateOf(0) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    var gestures by remember { mutableIntStateOf(0) }
    var left by remember { mutableStateOf(false) }
    val open = !remind && ride.o("tip").b("open")
    val limit = maxOf(1, ride.o("tip").i("max"))
    val name = ride.o("driver").s("name").ifEmpty { "votre chauffeur" }
    val path = "/rides/${ride.s("id")}/finish"

    fun leave(body: Json) {
        if (left || sending) return
        left = true
        // Même sans réponse, le serveur débite la course seule : la page n'attend pas.
        AppScope.launch { try { NativeAPI.call("POST", path, body) } catch (_: Exception) { } }
        onDone()
    }
    fun touched() {
        gestures++
        // Premier geste : le serveur laisse la page ouverte plus longtemps.
        if (gestures == 1 && open) AppScope.launch { try { NativeAPI.call("POST", path, json("touch" to true)) } catch (_: Exception) { } }
    }
    // Deux minutes sans rien toucher : la page se ferme, la course est débitée seule.
    LaunchedEffect(gestures) { delay(120_000); if (!sending && notice.isEmpty()) leave(json("tip" to 0)) }

    FullSheet({ leave(json("tip" to 0, "closed" to true)) }) {
        Column(Modifier.fillMaxSize().background(Color.Black).padding(horizontal = 24.dp, vertical = 14.dp)) {
            Box(Modifier.align(Alignment.End).size(44.dp).clip(CircleShape).clickable { leave(json("tip" to 0, "closed" to true)) }, contentAlignment = Alignment.Center) { Icon(Lucide.X, "Fermer", tint = Theme.muted, modifier = Modifier.size(24.dp)) }
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = 34.dp, bottom = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                if (!remind) EndCheckCard(ride)
                Spacer(Modifier.height(10.dp))
                Avatar(name, ride.o("driver").s("avatar"), 76)
                Text("Votre course avec $name", style = txt(21f, FontWeight.Bold), textAlign = TextAlign.Center, modifier = Modifier.padding(top = 20.dp, bottom = 22.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    for (n in 1..5) Box(Modifier.size(46.dp).clip(CircleShape).clickable(onClickLabel = "$n étoile${if (n > 1) "s" else ""}") { rating = n; touched() }, contentAlignment = Alignment.Center) { RateStar(n <= rating) }
                }
                if (rating in 1..4) Column(Modifier.padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    OutsideToggle(outside) { outside = it; touched() }
                    BasicTextField(
                        comment, { comment = it.take(500); touched() }, textStyle = txt(16f), cursorBrush = SolidColor(Color.White),
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Theme.card).padding(15.dp),
                        decorationBox = { inner -> Box { if (comment.isEmpty()) Text("Un commentaire (facultatif)", style = txt(16f, color = Theme.muted)); inner() } },
                    )
                }
                if (open) { Spacer(Modifier.height(52.dp)); TipRoll(tip, limit) { tip = it; touched() } }
            }
            ErrorText(error)
            RpButton(if (remind) "Envoyer la note" else "Valider · ${euro(ride.o("fare").d("total") + if (open) tip else 0)}", Modifier.fillMaxWidth().height(56.dp), busy = sending, enabled = !remind || rating > 0) {
                if (left) return@RpButton
                sending = true; error = ""
                scope.launch {
                    try {
                        val body = json("tip" to (if (open) tip else 0), "closed" to true)
                        if (rating > 0) { body.put("rating", rating); body.put("comment", comment); body.put("outside", outside && rating < 5) }
                        val done = NativeAPI.call("POST", path, body)
                        if (done.b("refused")) notice = "Votre banque a refusé le pourboire. Seule la course est débitée."
                        else if (done.b("late")) notice = "Le délai est passé : seule la course est débitée."
                        else { left = true; onDone() }
                    } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() }
                    sending = false
                }
            }
        }
        if (notice.isNotEmpty()) ConfirmDialog("Course débitée", notice, "Compris", cancel = "Fermer", destructive = false, onConfirm = { left = true; onDone() }, onDismiss = { left = true; onDone() })
    }
}

/** À l'ouverture : un seul rappel pour noter la dernière course. Le serveur ne le redonne jamais. */
@Composable
fun RateBanner(ride: Json, modifier: Modifier, onOpen: () -> Unit, onClose: () -> Unit) {
    LaunchedEffect(Unit) { delay(12_000); onClose() }
    Row(
        modifier.padding(horizontal = 12.dp, vertical = 8.dp).shadow(20.dp, RoundedCornerShape(22.dp)).clip(RoundedCornerShape(22.dp)).background(Theme.card)
            .border(1.dp, rgb(0x2F2F33), RoundedCornerShape(22.dp)).clickable(onClick = onOpen).padding(start = 14.dp, top = 12.dp, bottom = 12.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp),
    ) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(rgb(0x242428)), contentAlignment = Alignment.Center) { Icon(Lucide.Star, null, tint = Color.White, modifier = Modifier.size(20.dp)) }
        Column(Modifier.weight(1f)) {
            Text("Notez votre course", style = txt(15.5f, FontWeight.Bold))
            Text("Avec ${ride.o("driver").s("name").ifEmpty { "votre chauffeur" }}, en un geste.", style = txt(13f, color = Theme.muted))
        }
        Box(Modifier.size(44.dp).clip(CircleShape).clickable(onClick = onClose), contentAlignment = Alignment.Center) { Icon(Lucide.X, "Fermer", tint = Theme.muted, modifier = Modifier.size(18.dp)) }
    }
}
