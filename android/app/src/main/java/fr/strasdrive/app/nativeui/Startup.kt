package fr.strasdrive.app.nativeui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

// MARK: Chargement : la flèche StrasDrive monte la route du logo

/**
 * Un seul écran, au-dessus de tous les autres, jusqu'à ce que le bon écran soit vraiment prêt :
 * connexion, accueil, ou carte de la course en cours. Aucun écran intermédiaire n'est visible.
 */
object StartupCover {
    const val START = 50f / 480f
    var visible by mutableStateOf(true)
        private set
    internal var shown by mutableFloatStateOf(START)
    private var goal = 0.25f
    private var finishing = false
    private var turn = 0

    fun show(from: Float = START) {
        if (visible) return
        shown = from; goal = from; finishing = false; visible = true
        guard()
    }
    fun advance(to: Float) { goal = max(goal, to) }
    fun finish() { if (visible) { finishing = true; goal = 1f; val mine = turn; AppScope.launch { delay(1200); if (mine == turn && finishing) visible = false } } }

    /** Réseau très lent : on ne bloque jamais l'appli. */
    fun guard() { turn++; val mine = turn; AppScope.launch { delay(12_000); if (mine == turn && visible) finish() } }

    internal fun step(dt: Float) {
        if (finishing) {
            shown = min(1f, shown + max(1.8f * dt, (1 - shown) * 5 * dt))
            if (shown >= 1f) visible = false
        } else {
            goal = min(0.94f, goal + 0.03f * dt)
            shown += (max(goal, shown) - shown) * (1 - exp(-3 * dt))
        }
    }
}

@Composable
fun StartupOverlay() {
    LaunchedEffect(Unit) { StartupCover.guard() }
    AnimatedVisibility(StartupCover.visible, enter = EnterTransition.None, exit = fadeOut(tween(250))) {
        LaunchedEffect(Unit) {
            var last = 0L
            while (true) withFrameNanos { now -> if (last != 0L) StartupCover.step(min((now - last) / 1e9f, 0.1f)); last = now }
        }
        Box(Modifier.fillMaxSize().background(rgb(0x0E0F12)).blockTouches(), contentAlignment = Alignment.Center) { StartupRoad(StartupCover.shown) }
    }
}

/** Point de la route (repère 48 × 48 du logo, du bas vers le haut) et direction de la flèche en degrés. */
private fun place(p: Float): Pair<Offset, Float> {
    val d = p * 480; val low = d <= 240
    val a = (if (low) 150 - d else 90 + d - 240) * PI / 180
    val turn = if (low) -1 else 1
    return Offset((24 + 6 * cos(a)).toFloat(), ((if (low) 30 else 18) + 6 * sin(a)).toFloat()) to (atan2(turn * cos(a), -turn * sin(a)) * 180 / PI + 90).toFloat()
}

private fun road(from: Float, to: Float) = Path().apply {
    val steps = max(2, (abs(to - from) * 120).toInt())
    for (i in 0..steps) { val o = place(from + (to - from) * i / steps).first; if (i == 0) moveTo(o.x, o.y) else lineTo(o.x, o.y) }
}

@Composable
private fun StartupRoad(p: Float) {
    Canvas(Modifier.size(128.dp).semantics { contentDescription = "Chargement de StrasDrive" }) {
        scale(size.width / 48f, Offset.Zero) {
            drawPath(road(0f, 1f), Brush.linearGradient(listOf(rgb(0xFAFAF9), rgb(0xE7E5E4)), Offset(14f, 8f), Offset(34f, 40f)), style = Stroke(8f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            // Devant : les pointillés du logo. Derrière : le chemin déjà fait, en doré.
            if (p < 0.94f) drawPath(road(1f, min(1f, p + 0.052f)), rgb(0x44403C), style = Stroke(1.2f, cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2.2f, 2.4f))))
            if (p > StartupCover.START + 0.01f) drawPath(road(StartupCover.START, p), rgb(0xEAB308), style = Stroke(1.6f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            val (o, angle) = place(p)
            translate(o.x, o.y) {
                rotate(angle, Offset.Zero) {
                    drawCircle(Brush.radialGradient(listOf(rgb(0xEAB308).copy(alpha = 0.35f), rgb(0xEAB308).copy(alpha = 0f)), Offset.Zero, 6f), 6f, Offset.Zero)
                    val arrow = Path().apply { moveTo(0f, -3.5f); lineTo(2.9f, 3f); lineTo(0f, 1.5f); lineTo(-2.9f, 3f); close() }
                    drawPath(arrow, Brush.linearGradient(listOf(rgb(0xEAB308), rgb(0xA16207)), Offset(0f, -3.5f), Offset(0f, 3f)))
                    drawPath(arrow, rgb(0x0C0A09), style = Stroke(0.7f, join = StrokeJoin.Round))
                }
            }
        }
    }
}
