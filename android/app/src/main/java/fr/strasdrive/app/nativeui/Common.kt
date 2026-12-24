package fr.strasdrive.app.nativeui

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.draw.alpha
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.border
import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Request
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

// MARK: Adresse

data class Place(val name: String, val address: String, val lat: Double, val lng: Double) {
    constructor(j: Json) : this(j.s("name"), j.s("address"), j.d("lat"), j.d("lng"))
    val payload: Json get() = json("address" to address.ifEmpty { name }, "lat" to lat, "lng" to lng)
}

/** Recherche d'adresse pendant la frappe (même service que le site : /geo/search). */
class AddressFinder(private val scope: kotlinx.coroutines.CoroutineScope) {
    var query by mutableStateOf(""); private set
    var results by mutableStateOf(listOf<Place>()); private set
    var busy by mutableStateOf(false); private set
    var message by mutableStateOf("")
    /** Ligne en cours d'écriture. */
    var active by mutableStateOf<String?>(null)
    private var job: Job? = null

    fun clear() { job?.cancel(); query = ""; results = emptyList(); busy = false; message = "" }

    fun type(text: String) {
        query = text; message = ""; job?.cancel()
        val q = text.trim()
        if (q.length < 2) { results = emptyList(); busy = false; return }
        job = scope.launch {
            delay(300)
            busy = true
            try {
                results = NativeAPI.call("GET", "/geo/search?q=${enc(q)}").a("results").map { Place(it) }.take(5)
                message = if (results.isEmpty()) "Aucune adresse trouvée." else ""
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { results = emptyList(); message = e.userMessage() }
            busy = false
        }
    }
}

@Composable
fun rememberAddressFinder(): AddressFinder { val scope = rememberCoroutineScope(); return remember { AddressFinder(scope) } }

/** Une adresse qui s'écrit sur place : toucher la ligne ouvre seulement le clavier. [onClear] : le texte change, l'ancienne adresse ne vaut plus. */
@Composable
fun AddressInput(id: String, hint: String, place: Place?, finder: AddressFinder, modifier: Modifier = Modifier, start: Boolean = false, onClear: () -> Unit, onPick: (Place) -> Unit) {
    val on = finder.active == id
    val requester = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(Unit) { if (start) { delay(200); try { requester.requestFocus(); keyboard?.show() } catch (_: IllegalStateException) { } } }
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        BasicTextField(
            value = if (on) finder.query else place?.address.orEmpty(),
            onValueChange = { if (on && it != finder.query) { finder.type(it); if (place != null && it.isNotEmpty()) onClear() } },
            singleLine = true, textStyle = txt(15.5f, color = Color.White), cursorBrush = SolidColor(Color.White),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onDone = { finder.results.firstOrNull()?.let(onPick) ?: keyboard?.hide() }),
            modifier = Modifier.weight(1f).focusRequester(requester).onFocusChanged {
                if (it.isFocused) { if (finder.active != id) { finder.clear(); finder.active = id } }
                else if (finder.active == id && finder.query.isEmpty()) finder.active = null
            },
            decorationBox = { inner ->
                Box(Modifier.fillMaxWidth().heightIn(min = 52.dp), contentAlignment = Alignment.CenterStart) {
                    if (on) { if (finder.query.isEmpty()) Text(place?.address ?: hint, style = txt(15.5f, color = Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    else Text(place?.address ?: hint, style = txt(15.5f, if (place == null) FontWeight.Normal else FontWeight.SemiBold, if (place == null) Theme.muted else Color.White), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Box(Modifier.alpha(if (on) 1f else 0f)) { inner() }
                }
            },
        )
        if (on && finder.query.isNotEmpty()) Box(Modifier.size(40.dp, 44.dp).clip(CircleShape).clickable { finder.clear() }, contentAlignment = Alignment.Center) { Icon(Lucide.X, "Effacer", tint = Theme.muted, modifier = Modifier.size(17.dp)) }
    }
}

/** Les adresses proposées, juste sous le champ. [here] propose aussi la position du téléphone tant que rien n'est écrit. */
@Composable
fun AddressHits(finder: AddressFinder, here: Boolean = false, onPick: (Place) -> Unit) {
    val offer = here && finder.query.isEmpty()
    if (finder.active == null || (finder.results.isEmpty() && !finder.busy && finder.message.isEmpty() && !offer)) return
    val scope = rememberCoroutineScope()
    var locating by remember { mutableStateOf(false) }
    @Composable
    fun row(title: String, detail: String, onClick: () -> Unit) = Box(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = !locating, onClick = onClick), contentAlignment = Alignment.CenterStart) { RpText(title, detail) }
    RpBox {
        if (offer) row(if (locating) "Recherche de votre position…" else "Ma position actuelle", "") {
            locating = true
            scope.launch { val place = riderHere(); locating = false; if (place != null) onPick(place) else finder.message = "Impossible d’obtenir votre position. Autorisez la localisation." }
        }
        if (finder.results.isEmpty() && (finder.busy || finder.message.isNotEmpty())) Row(Modifier.heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (finder.busy) Spinner(Color.White, 18.dp)
            Text(if (finder.busy) "Recherche…" else finder.message, style = txt(14f, color = Theme.muted))
        }
        finder.results.forEachIndexed { i, place ->
            if (i > 0) RpLine()
            row(place.name.ifEmpty { place.address }, if (place.name.isEmpty()) "" else place.address) { onPick(place) }
        }
    }
}

/** Un seul champ d'adresse, avec les propositions dessous. */
@Composable
fun AddressField(hint: String, place: Place? = null, start: Boolean = false, onPick: (Place?) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    val finder = rememberAddressFinder()
    val focus = LocalFocusManager.current
    val pick = { found: Place -> finder.active = null; finder.clear(); focus.clearFocus(); onPick(found) }
    Row(Modifier.fillMaxWidth().clip(CircleShape).background(Theme.card).border(1.dp, rgb(0x2F2F33), CircleShape).padding(start = 16.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
        Icon(Lucide.Search, null, tint = Theme.muted, modifier = Modifier.size(18.dp))
        AddressInput("one", hint, place, finder, Modifier.weight(1f), start, onClear = { onPick(null) }, onPick = pick)
    }
    AddressHits(finder, here = true, onPick = pick)
}

// MARK: Image distante (photo de profil, photo du chat)

@Composable
fun rememberRemoteImage(url: String?): ImageBitmap? {
    val state by produceState<ImageBitmap?>(null, url) {
        if (url.isNullOrBlank()) { value = null; return@produceState }
        value = withContext(Dispatchers.IO) {
            try {
                Http.client.newCall(Request.Builder().url(url).build()).execute().use { r ->
                    val bytes = r.body?.bytes() ?: return@use null
                    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
                    var sample = 1
                    while (opts.outWidth / sample > 1600 || opts.outHeight / sample > 1600) sample *= 2
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
                }
            } catch (_: Exception) { null }
        }
    }
    return state
}

@Composable
fun RemoteImage(url: String?, modifier: Modifier = Modifier, crop: Boolean = false) {
    val img = rememberRemoteImage(url)
    if (img != null) Image(img, null, modifier, contentScale = if (crop) ContentScale.Crop else ContentScale.Fit)
}

// MARK: Bandeau hors connexion

@Composable
fun OfflineBanner() {
    LaunchedEffect(Unit) { NetworkWatcher.start() }
    if (NetworkWatcher.offline) {
        Text(
            "Hors connexion — certaines actions sont indisponibles",
            style = txt(13f, FontWeight.SemiBold, Color.Black),
            modifier = Modifier.fillMaxWidth().background(Theme.accent).padding(vertical = 6.dp),
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
    }
}

// MARK: Statuts des courses

fun statusLabel(s: String) = when (s) {
    "completed" -> "Terminée"
    "cancelled" -> "Annulée"
    "searching" -> "Recherche"
    "accepted" -> "Acceptée"
    "arrived" -> "Arrivé"
    "in_progress" -> "En cours"
    "queued" -> "En attente"
    else -> s
}

fun statusColor(s: String) = when (s) {
    "completed" -> Theme.ok
    "cancelled" -> Theme.danger
    else -> Theme.accent
}

// MARK: Journal de l'app (5 appuis sur « Menu » ou combinaison des boutons de volume)

@Composable
fun AppLogSheet(onDismiss: () -> Unit) {
    var lines by remember { mutableStateOf(AppLog.history()) }
    var filter by remember { mutableStateOf("tout") }
    LaunchedEffect(Unit) { while (true) { delay(1000); lines = AppLog.history() } }
    val shown = (if (filter == "tout") lines else lines.filter { it.s("level") == filter || (filter == "error" && it.s("level") == "crash") }).reversed()
    FullSheet(onDismiss) {
        Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Journal de l'app", style = txt(20f, FontWeight.Bold), modifier = Modifier.weight(1f))
                Icon(Icons.Filled.Share, "Partager le journal", tint = Theme.accent, modifier = Modifier.clickable { Browser.shareText(AppLog.asText) }.padding(8.dp))
                CloseCircle(onDismiss)
            }
            Segmented(listOf("tout" to "Tout", "error" to "Erreurs", "crash" to "Crashs"), filter) { filter = it }
            Text("${lines.size} lignes gardées sur ce téléphone · envoi au serveur toutes les 5 s", style = txt(12f, color = Theme.muted))
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(shown) { l ->
                    val level = l.s("level", "info")
                    val bad = level == "crash" || level == "error"
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Color.White.copy(alpha = if (level == "crash") 0.08f else 0.04f)).padding(8.dp)) {
                        Text("${l.s("at").take(19).replace("T", " ")} · ${level.uppercase()}", style = txt(11f, FontWeight.SemiBold, if (bad) Theme.danger else Theme.muted).copy(fontFamily = FontFamily.Monospace))
                        Text(l.s("message"), style = txt(13f, color = if (level == "crash") Theme.danger else Theme.text).copy(fontFamily = FontFamily.Monospace))
                    }
                }
            }
        }
    }
}

// MARK: Logo StrasDrive (copie de src/components/brand/KovaLogo.jsx)

/** Le S dessiné comme une route, ligne centrale en pointillés et flèche dorée. */
@Composable
fun StrasDriveLogo(modifier: Modifier = Modifier.size(34.dp)) {
    Canvas(modifier) {
        val k = min(size.width, size.height) / 48f
        scale(k, k, pivot = Offset.Zero) {
            fun arc(path: Path, cx: Float, cy: Float, from: Double, to: Double, first: Boolean) {
                for (i in 0..48) {
                    val d = Math.toRadians(from + (to - from) * i / 48.0)
                    val x = cx + 6 * cos(d).toFloat(); val y = cy + 6 * sin(d).toFloat()
                    if (first && i == 0) path.moveTo(x, y) else path.lineTo(x, y)
                }
            }
            val road = Path().also { arc(it, 24f, 18f, -30.0, -270.0, true); arc(it, 24f, 30f, -90.0, 150.0, false) }
            val centre = Path().also { arc(it, 24f, 18f, -30.0, -270.0, true); arc(it, 24f, 30f, -90.0, 75.0, false) }
            drawRoundRect(
                Color.Black,
                size = Size(48f, 48f), cornerRadius = CornerRadius(14f),
            )
            drawRoundRect(rgb(0xFAFAF9, 0.08f), topLeft = Offset(0.5f, 0.5f), size = Size(47f, 47f), cornerRadius = CornerRadius(13.5f), style = Stroke(1f))
            drawPath(road, Brush.linearGradient(listOf(rgb(0xFAFAF9), rgb(0xE7E5E4)), Offset(14f, 8f), Offset(34f, 40f)),
                style = Stroke(8f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            drawPath(centre, rgb(0x44403C), style = Stroke(1.2f, cap = StrokeCap.Round, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2.2f, 2.4f))))
            val c = Offset(22.96f, 35.91f)
            translate(c.x, c.y) {
                rotate(100f, pivot = Offset.Zero) {
                    val arrow = Path().apply { moveTo(0f, -3.5f); lineTo(2.9f, 3f); lineTo(0f, 1.5f); lineTo(-2.9f, 3f); close() }
                    drawPath(arrow, Brush.linearGradient(listOf(rgb(0xEAB308), rgb(0xA16207)), Offset(0f, -3.5f), Offset(0f, 3f)))
                    drawPath(arrow, rgb(0x0C0A09), style = Stroke(0.7f, join = StrokeJoin.Round))
                    val shine = Path().apply { moveTo(0f, -2.3f); lineTo(1.2f, 0.6f); lineTo(0f, 0.1f); close() }
                    drawPath(shine, rgb(0xFEF9C3, 0.55f))
                }
            }
        }
    }
}

@Composable
fun LoadingBox() {
    Box(Modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) { Spinner() }
}

@Composable
fun Gap(h: Int) = Spacer(Modifier.height(h.dp))
