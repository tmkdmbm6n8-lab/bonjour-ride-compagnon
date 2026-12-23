package fr.strasdrive.app.nativeui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlin.math.cos
import kotlin.math.sin

// Pages du Menu chauffeur : briques communes (mêmes dessins que le site et l'iPhone).

/** Icônes lucide des pages du Menu, absentes du fichier généré. */
object DriverIcons {
    val IdCard: ImageVector by lazy { lucide("IdCard", "M16 10h2", "M16 14h2", "M6.17 15a3 3 0 0 1 5.66 0", "M7,11a2,2 0 1,0 4,0a2,2 0 1,0 -4,0", "M4,5h16a2,2 0 0 1 2,2v10a2,2 0 0 1 -2,2h-16a2,2 0 0 1 -2,-2v-10a2,2 0 0 1 2,-2Z") }
    val Contact: ImageVector by lazy { lucide("Contact", "M16 2v2", "M7 22v-2a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2", "M8 2v2", "M9,11a3,3 0 1,0 6,0a3,3 0 1,0 -6,0", "M5,4h14a2,2 0 0 1 2,2v14a2,2 0 0 1 -2,2h-14a2,2 0 0 1 -2,-2v-14a2,2 0 0 1 2,-2Z") }
    val Landmark: ImageVector by lazy { lucide("Landmark", "M10 18v-7", "M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z", "M14 18v-7", "M18 18v-7", "M3 22h18", "M6 18v-7") }
    val BookOpen: ImageVector by lazy { lucide("BookOpen", "M12 7v14", "M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z") }
    val Umbrella: ImageVector by lazy { lucide("Umbrella", "M12 13v7a2 2 0 0 0 4 0", "M12 2v2", "M20.992 13a1 1 0 0 0 .97-1.274 10.284 10.284 0 0 0-19.923 0A1 1 0 0 0 3 13z") }
    val Sticker: ImageVector by lazy { lucide("Sticker", "M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z", "M15 3v5a1 1 0 0 0 1 1h5", "M8 13h.01", "M16 13h.01", "M10 16s.8 1 2 1c1.3 0 2-1 2-1") }
    val Folder: ImageVector by lazy { lucide("Folder", "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z") }
    val Coins: ImageVector by lazy { lucide("Coins", "M13.744 17.736a6 6 0 1 1-7.48-7.48", "M15 6h1v4", "m6.134 14.768.866-.5 2 3.464", "M10,8a6,6 0 1,0 12,0a6,6 0 1,0 -12,0") }
    val ListOrdered: ImageVector by lazy { lucide("ListOrdered", "M11 5h10", "M11 12h10", "M11 19h10", "M4 4h1v5", "M4 9h2", "M6.5 20H3.4c0-1 2.6-1.925 2.6-3.5a1.5 1.5 0 0 0-2.6-1.02") }
}

/** Un point rond : vert valide, orange bientôt fini, rouge à refaire, gris en vérification. */
@Composable
fun DpDot(tone: String) = Box(Modifier.size(9.dp).clip(CircleShape).background(when (tone) { "ok" -> Theme.ok; "warn" -> Theme.warning; "bad" -> Theme.danger; else -> rgb(0x6B6E76) }))

/** Ligne de réglage : icône, nom, valeur à droite, point, flèche. */
@Composable
fun DpLink(icon: ImageVector, title: String, value: String = "", tint: Color = Theme.muted, dot: String? = null, onClick: () -> Unit) = Row(
    Modifier.fillMaxWidth().heightIn(min = 54.dp).clickable(onClick = onClick), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
) {
    Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp))
    Text(title, style = txt(15.5f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    if (value.isNotEmpty()) Text(value, style = txt(13.5f, color = tint), maxLines = 1)
    if (dot != null) DpDot(dot)
    Icon(Lucide.ChevronRight, null, tint = Theme.muted, modifier = Modifier.size(17.dp))
}

@Composable
fun DpNote(text: String) = Text(text, style = txt(13.5f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())

private val CAR_COLORS = listOf(
    Triple(Regex("blanc|white"), 0xE8E9EC, 0xB9BCC4), Triple(Regex("noir|black"), 0x3A3B40, 0x17181B), Triple(Regex("bleu|blue"), 0x6F8FB8, 0x3C587D),
    Triple(Regex("rouge|bordeaux|red"), 0xC4524E, 0x7D2927), Triple(Regex("vert|green"), 0x5F9179, 0x345445), Triple(Regex("beige|marron|brun|or\\b"), 0xB9A68A, 0x7C6A50),
    Triple(Regex("gris|argent|silver|grey|gray"), 0xA4A8B0, 0x6D7078),
)
private fun svg(data: String): Path = PathParser().parsePathString(data).toPath()

/** Le dessin prend la couleur de la fiche ; gris foncé tant qu'elle est inconnue. */
@Composable
fun CarDrawing(color: String, modifier: Modifier) {
    val found = CAR_COLORS.firstOrNull { it.first.containsMatchIn(color.lowercase()) }
    val body = Brush.verticalGradient(listOf(rgb((found?.second ?: 0x4A4B51).toLong()), rgb((found?.third ?: 0x2B2C30).toLong())), startY = 22f, endY = 94f)
    val shapes = remember {
        listOf(
            svg("M14 84C12 70 18 62 34 58L84 50C104 32 128 22 164 22C204 22 226 34 246 50L288 57C304 61 309 70 308 84C307 92 302 94 294 94L30 94C20 94 15 92 14 84Z"),
            svg("M98 50C114 36 134 30 158 30L158 51L96 54Z"), svg("M165 30C194 30 212 37 230 50L165 51Z"),
            svg("M161 54L161 92M97 56C93 68 94 82 99 92M232 54C229 64 226 70 222 74"),
            svg("M16 68L34 63L36 68L16 74Z"), svg("M306 68L290 62L288 67L307 73Z"),
        )
    }
    Canvas(modifier.aspectRatio(320f / 120f)) {
        scale(size.width / 320f, size.width / 320f, pivot = Offset.Zero) {
            drawOval(Color.Black.copy(alpha = 0.5f), Offset(14f, 107f), Size(292f, 10f))
            drawPath(shapes[0], body)
            drawPath(shapes[1], rgb(0x0C0D0F)); drawPath(shapes[2], rgb(0x0C0D0F))
            drawPath(shapes[3], Color.Black.copy(alpha = 0.19f), style = Stroke(1.4f))
            for (x in listOf(172f, 108f)) drawRoundRect(Color.Black.copy(alpha = 0.27f), Offset(x, 60f), Size(14f, 2.6f), CornerRadius(1.3f))
            drawPath(shapes[4], Color.White); drawPath(shapes[5], rgb(0xD8433F))
            wheel(72f); wheel(250f)
        }
    }
}

private fun DrawScope.wheel(x: Float) {
    val center = Offset(x, 92f)
    drawCircle(rgb(0x0B0B0C), 20f, center); drawCircle(rgb(0x8D9097), 13.5f, center); drawCircle(rgb(0x2A2B2F), 10f, center)
    for (angle in listOf(0f, 36f, 72f, 108f, 144f)) rotate(angle, center) { drawRoundRect(rgb(0xA9ACB3), Offset(x - 1.3f, 80f), Size(2.6f, 24f), CornerRadius(1.3f)) }
}

private val BADGE_TIERS = listOf(50, 100, 500, 1000, 5000, 10000, 50000)
private val BADGE_SIZES = listOf(25.0, 17.0, 15.0, 13.0, 12.0, 11.0, 11.0)
private fun around(angle: Double, r: Double): Offset { val a = Math.toRadians(angle - 90); return Offset((60 + r * cos(a)).toFloat(), (60 + r * sin(a)).toFloat()) }
private fun badgePlaces(level: Int): List<Offset> = when (level) {
    0 -> listOf(Offset(60f, 60f))
    1 -> listOf(Offset(40f, 60f), Offset(80f, 60f))
    2 -> listOf(Offset(60f, 42f), Offset(41f, 75f), Offset(79f, 75f))
    3 -> listOf(Offset(60f, 34f), Offset(86f, 60f), Offset(60f, 86f), Offset(34f, 60f))
    4 -> (0..4).map { around(72.0 * it, 29.0) }
    5 -> (0..5).map { around(60.0 * it, 30.0) }
    else -> listOf(Offset(60f, 60f)) + (0..5).map { around(60.0 * it, 33.0) }
}

/** Étoiles blanches, une de plus à chaque niveau ; gris foncé tant que le badge n'est pas obtenu. */
@Composable
fun StarBadge(threshold: Int, earned: Boolean = true, size: Dp = 92.dp) {
    val stars = remember(threshold) {
        val level = BADGE_TIERS.indexOf(threshold).coerceAtLeast(0)
        Path().apply {
            for (center in badgePlaces(level)) {
                for (i in 0..9) {
                    val p = around(36.0 * i, if (i % 2 == 0) BADGE_SIZES[level] else BADGE_SIZES[level] * 0.42)
                    val x = p.x - 60 + center.x; val y = p.y - 59 + center.y
                    if (i == 0) moveTo(x, y) else lineTo(x, y)
                }
                close()
            }
        }
    }
    Canvas(Modifier.size(size).alpha(if (earned) 1f else 0.22f)) {
        scale(this.size.width / 120f, this.size.width / 120f, pivot = Offset.Zero) {
            // Lueur douce autour des étoiles obtenues.
            if (earned) drawIntoCanvas { canvas ->
                val glow = Paint().apply { color = Color.White.copy(alpha = 0.42f) }
                glow.asFrameworkPaint().maskFilter = android.graphics.BlurMaskFilter(9f, android.graphics.BlurMaskFilter.Blur.NORMAL)
                canvas.drawPath(stars, glow)
            }
            drawPath(stars, Color.White)
            drawPath(stars, Color.White, style = Stroke(1.6f, join = StrokeJoin.Round))
        }
    }
}

/** Invitation de flotte ou document refusé : nombre affiché sur l'onglet Menu et sur la ligne Flotte. */
object MenuBadge {
    var role by mutableStateOf("")
    var count by mutableIntStateOf(0)
    var name by mutableStateOf("")
    suspend fun refresh() {
        try {
            val res = NativeAPI.call("GET", "/drivers/me/fleet")
            role = res.s("role"); count = res.i("count"); name = res.s("name")
        } catch (e: CancellationException) { throw e } catch (_: Exception) { /* Hors réseau : le dernier état connu reste affiché. */ }
    }
}
