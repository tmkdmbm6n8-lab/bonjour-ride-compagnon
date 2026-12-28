package fr.strasdrive.app.nativeui

import com.mapbox.maps.plugin.gestures.OnMoveListener
import com.mapbox.maps.plugin.gestures.gestures
import com.mapbox.maps.plugin.viewport.data.FollowPuckViewportStateBearing
import com.mapbox.maps.plugin.viewport.data.FollowPuckViewportStateOptions
import com.mapbox.maps.plugin.viewport.viewport

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.MotionEvent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.GpsFixed
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.mapbox.geojson.Point
import com.mapbox.maps.CameraOptions
import com.mapbox.maps.EdgeInsets
import com.mapbox.maps.ImageHolder
import com.mapbox.maps.MapInitOptions
import com.mapbox.maps.MapView
import com.mapbox.maps.Style
import com.mapbox.maps.extension.style.layers.properties.generated.LineCap
import com.mapbox.maps.plugin.LocationPuck2D
import com.mapbox.maps.plugin.PuckBearing
import com.mapbox.maps.plugin.animation.MapAnimationOptions
import com.mapbox.maps.plugin.animation.camera
import com.mapbox.maps.plugin.annotation.annotations
import com.mapbox.maps.plugin.annotation.generated.PointAnnotationManager
import com.mapbox.maps.plugin.annotation.generated.PointAnnotationOptions
import com.mapbox.maps.plugin.annotation.generated.PolylineAnnotationManager
import com.mapbox.maps.plugin.annotation.generated.createPointAnnotationManager
import com.mapbox.maps.plugin.annotation.generated.createPolylineAnnotationManager
import com.mapbox.maps.plugin.attribution.attribution
import com.mapbox.maps.plugin.compass.compass
import com.mapbox.maps.plugin.gestures.gestures
import com.mapbox.maps.plugin.locationcomponent.location
import com.mapbox.maps.plugin.logo.logo
import com.mapbox.maps.plugin.scalebar.scalebar
import kotlin.math.atan
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.tan

enum class PinKind { PIN, PICKUP, STOP, DROPOFF, CAR }

data class MapPin(val title: String, val lat: Double, val lng: Double, val tint: Int = 0, val kind: PinKind = PinKind.PIN)

const val STRASBOURG_LAT = 48.5734
const val STRASBOURG_LNG = 7.7521
const val GOLD_ARGB = 0xFFF5B800.toInt()

// MARK: Dessins (flèche dorée, pastille, épingles) — mêmes formes que sur l'iPhone

object MapImages {
    private fun bitmap(size: Int, draw: (Canvas, Float) -> Unit): Bitmap {
        val density = Host.app.resources.displayMetrics.density
        val px = (size * density).toInt()
        val b = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        c.scale(density, density)
        draw(c, density)
        return b
    }

    private fun paint(color: Int, stroke: Float = 0f) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color
        if (stroke > 0) { style = Paint.Style.STROKE; strokeWidth = stroke; strokeJoin = Paint.Join.ROUND }
    }

    /** Flèche blanche dans un rond noir (chauffeur en ligne, guidage). */
    val arrow: Bitmap by lazy {
        bitmap(48) { c, _ ->
            c.drawCircle(24f, 24f, 21.5f, paint(0xFF000000.toInt()))
            c.drawCircle(24f, 24f, 21.5f, paint(PIN_WHITE, 2.6f))
            c.drawPath(Path().apply { moveTo(24f, 12f); lineTo(33.4f, 32.9f); lineTo(24f, 27.1f); lineTo(14.6f, 32.9f); close() }, paint(PIN_WHITE))
        }
    }

    /** Bonhomme : silhouette seule, sans rond ; le contour noir la garde lisible sur toutes les rues. */
    private fun figure(color: Int): Bitmap = bitmap(40) { c, _ ->
        val head = RectF(13.4f, 5.4f, 26.6f, 18.6f)
        // Épaules rondes et larges.
        val body = Path().apply {
            moveTo(7f, 34.5f); lineTo(7f, 31f); cubicTo(7f, 25.5f, 11f, 22f, 16f, 22f); lineTo(24f, 22f)
            cubicTo(29f, 22f, 33f, 25.5f, 33f, 31f); lineTo(33f, 34.5f); close()
        }
        val edge = paint(0xFF000000.toInt(), 2.8f).apply { strokeJoin = Paint.Join.ROUND }; val fill = paint(color)
        c.drawOval(head, edge); c.drawPath(body, edge)
        c.drawPath(body, fill); c.drawOval(head, fill)
    }

    /** Position (hors ligne, passager) : bonhomme blanc. */
    val person: Bitmap by lazy { figure(PIN_WHITE) }

    /** Bonhomme décalé sur le côté, relié à sa vraie place (le centre de l'image) par un petit trait. */
    private fun aside(left: Boolean): Bitmap = bitmap(150) { c, density ->
        val line = RectF(if (left) 38f else 75f, 74f, if (left) 75f else 112f, 76f)
        c.drawRect(line, paint(0xFF000000.toInt(), 2f)); c.drawRect(line, paint(PIN_WHITE))
        val man = person
        c.drawBitmap(man, null, RectF(if (left) 1f else 109f, 55f, if (left) 41f else 149f, 95f), Paint(Paint.FILTER_BITMAP_FLAG))
    }
    val personLeft: Bitmap by lazy { aside(true) }
    val personRight: Bitmap by lazy { aside(false) }

    /** Départ : point blanc cerclé de noir. */
    val ridePickup: Bitmap by lazy {
        bitmap(20) { c, _ ->
            c.drawOval(RectF(3f, 3f, 17f, 17f), paint(0xFFFFFFFF.toInt()))
            c.drawOval(RectF(3f, 3f, 17f, 17f), paint(0xFF000000.toInt(), 2.5f))
        }
    }

    /** Arrivée : carré rouge arrondi, cerclé de noir. */
    val rideStop: Bitmap by lazy {
        bitmap(22) { c, _ ->
            c.drawCircle(11f, 11f, 7f, paint(0xFF000000.toInt()))
            c.drawCircle(11f, 11f, 7f, paint(0xFFFFFFFF.toInt(), 3f))
        }
    }

    val rideDropoff: Bitmap by lazy {
        bitmap(22) { c, _ ->
            c.drawRoundRect(RectF(3f, 3f, 19f, 19f), 5f, 5f, paint(MARK_RED))
            c.drawRoundRect(RectF(3f, 3f, 19f, 19f), 5f, 5f, paint(0xFF000000.toInt(), 2.5f))
        }
    }

    /** Chauffeur (.marker-driver) : rond noir 34 px, bord blanc, voiture blanche. */
    val car: Bitmap by lazy {
        bitmap(38) { c, _ ->
            c.drawOval(RectF(2f, 2f, 36f, 36f), paint(0xFF000000.toInt()))
            c.drawOval(RectF(3f, 3f, 35f, 35f), paint(0xFFFFFFFF.toInt(), 2f))
            val k = 17f / 24f; val ox = 19f - 12f * k; val oy = 19f - 12f * k
            val st = paint(0xFFFFFFFF.toInt(), 2f * k).apply { strokeCap = Paint.Cap.ROUND }
            val body = Path().apply { moveTo(ox + 3f * k, oy + 16f * k); lineTo(ox + 3f * k, oy + 12f * k); lineTo(ox + 6f * k, oy + 6f * k); lineTo(ox + 18f * k, oy + 6f * k); lineTo(ox + 21f * k, oy + 12f * k); lineTo(ox + 21f * k, oy + 16f * k); close() }
            c.drawPath(body, st)
            c.drawOval(RectF(ox + 5f * k, oy + 15f * k, ox + 9f * k, oy + 19f * k), st)
            c.drawOval(RectF(ox + 15f * k, oy + 15f * k, ox + 19f * k, oy + 19f * k), st)
        }
    }

    fun pin(tint: Int): Bitmap = bitmap(34) { c, _ ->
        c.drawOval(RectF(4f, 4f, 30f, 30f), paint(tint))
        c.drawOval(RectF(4f, 4f, 30f, 30f), paint(0xFFFFFFFF.toInt(), 3f))
    }

    /** Bonhomme (prise en charge) : silhouette verte, sans rond. */
    val pickup: Bitmap by lazy { figure(MARK_GREEN) }

    /** Point (arrivée) : rond noir cerclé de blanc, centre rouge. */
    val destination: Bitmap by lazy {
        bitmap(32) { c, _ ->
            c.drawOval(RectF(3f, 3f, 29f, 29f), paint(0xFF000000.toInt()))
            c.drawOval(RectF(3f, 3f, 29f, 29f), paint(0xFFFFFFFF.toInt(), 3f))
            c.drawOval(RectF(10.5f, 10.5f, 21.5f, 21.5f), paint(MARK_RED))
        }
    }
}

/** Vert du départ et rouge de l’arrivée, comme dans le volet de course. */
const val MARK_GREEN = 0xFF3FBF87.toInt()
const val MARK_RED = 0xFFFF5C5C.toInt()
const val PIN_GREEN = 0xFF34C759.toInt()
const val PIN_YELLOW = 0xFFFFCC00.toInt()
const val PIN_WHITE = 0xFFFFFFFF.toInt()

fun newMapView(context: android.content.Context, lat: Double, lng: Double, zoom: Double): MapView {
    val options = MapInitOptions(
        context,
        cameraOptions = CameraOptions.Builder().center(Point.fromLngLat(lng, lat)).zoom(zoom).build(),
        styleUri = Style.DARK,
        // TextureView : la carte suit les coins arrondis, la transparence et l'ordre des écrans Compose.
        textureView = true,
    )
    return MapView(context, options).apply {
        scalebar.enabled = false
        compass.enabled = false
        logo.enabled = false
        attribution.enabled = false
    }
}

/** Cadre un ensemble de points (Mercator exact), avec une marge autour. */
fun fitCamera(map: MapView, points: List<Point>, padPx: Double = 48.0, animated: Boolean = false, maxZoom: Double = 16.0, bottomPx: Double = 0.0, topPx: Double = 0.0) {
    if (points.isEmpty()) return
    val w = map.width.toDouble(); val h = map.height.toDouble()
    if (w < 50 || h < 50) return
    val density = map.resources.displayMetrics.density.toDouble()
    val lats = points.map { it.latitude() }; val lngs = points.map { it.longitude() }
    fun mercY(lat: Double) = ln(tan(Math.PI / 4 + lat * Math.PI / 360))
    fun latFromY(y: Double) = (2 * atan(exp(y)) - Math.PI / 2) * 180 / Math.PI
    val yMin = mercY(lats.min()); val yMax = mercY(lats.max())
    val center = Point.fromLngLat((lngs.min() + lngs.max()) / 2, latFromY((yMin + yMax) / 2))
    val ww = maxOf(40.0, w / density - padPx * 2); val hh = maxOf(40.0, h / density - padPx * 2 - bottomPx - topPx)
    // Au zoom z, le monde fait 512·2^z points de large (tuiles Mapbox).
    val spanX = maxOf((lngs.max() - lngs.min()) / 360, 0.000002)
    val spanY = maxOf((yMax - yMin) / (2 * Math.PI), 0.000002)
    val zoom = maxOf(3.0, minOf(maxZoom, minOf(log2(ww / (512 * spanX)), log2(hh / (512 * spanY)))))
    val target = CameraOptions.Builder().center(center).zoom(zoom).bearing(0.0).pitch(0.0).padding(EdgeInsets(topPx * density, 0.0, bottomPx * density, 0.0)).build()
    if (animated) map.camera.easeTo(target, MapAnimationOptions.mapAnimationOptions { duration(450) })
    else map.mapboxMap.setCamera(target)
}

private fun applyPuck(map: MapView, online: Boolean) {
    map.location.updateSettings {
        enabled = NativeLocation.hasPermission()
        // Hors ligne : la silhouette reste toujours droite (aucune rotation selon le cap).
        puckBearingEnabled = online
        puckBearing = PuckBearing.COURSE
        locationPuck = LocationPuck2D(
            topImage = ImageHolder.from(if (online) MapImages.arrow else MapImages.person),
            bearingImage = if (online) ImageHolder.from(MapImages.arrow) else null,
        )
    }
}

/** Trajet et repères : la voiture glisse d'une position à l'autre, la ligne raccourcit derrière elle, le bonhomme s'écarte. */
private class TripDrawing {
    private var map: MapView? = null
    private var points: PointAnnotationManager? = null
    private var lines: PolylineAnnotationManager? = null
    private var pins: List<MapPin> = emptyList()
    private var route: List<Point> = emptyList()
    private var car: Point? = null
    private var carMark: com.mapbox.maps.plugin.annotation.generated.PointAnnotation? = null
    private var before: List<Point> = emptyList()
    private var goal: Point? = null
    private var goalAt = 0L
    private var path: List<Point> = emptyList()
    private var started = 0L
    private var lasts = 1.8
    private var lineAt = 0L
    private var opacity = 1.0
    private var drawn = ""
    private var step: Runnable? = null
    var person: Point? = null

    fun attach(m: MapView, p: PointAnnotationManager?, l: PolylineAnnotationManager?) { map = m; points = p; lines = l }
    fun stop() { step?.let { map?.removeCallbacks(it) }; step = null }
    fun clear() { stop(); pins = emptyList(); route = emptyList(); before = emptyList(); car = null; carMark = null; goal = null; path = emptyList(); drawn = ""; points?.deleteAll(); lines?.deleteAll() }

    fun show(all: List<MapPin>, next: List<Point>) {
        pins = all.filter { it.kind != PinKind.CAR }
        drawn = ""
        val smooth = RouteInk.rounded(next)
        // Nouveau chemin : la ligne apparaît en douceur au lieu de sauter.
        if (route.isNotEmpty() && RouteInk.changed(route, smooth)) opacity = 0.0
        before = route
        route = smooth
        val target = all.firstOrNull { it.kind == PinKind.CAR }?.let { Point.fromLngLat(it.lng, it.lat) }
        val now = System.nanoTime()
        lineAt = 0L
        if (target == null) { car = null; goal = null; path = emptyList(); started = now; lasts = 0.0 }
        else if (goal?.latitude() != target.latitude() || goal?.longitude() != target.longitude()) {
            val from = car ?: target
            val gap = kotlin.math.abs(from.latitude() - target.latitude()) + kotlin.math.abs(from.longitude() - target.longitude())
            val every = if (goal == null) 1.8 else (now - goalAt) / 1e9
            goal = target; goalAt = now
            path = if (gap > 0.02) listOf(target) else RouteInk.between(route, from, target) ?: RouteInk.between(before, from, target) ?: listOf(from, target)
            started = now
            // Un peu plus long que l'intervalle : la position suivante arrive avant l'arrêt.
            lasts = if (every > 8) 5.5 else maxOf(1.0, every * 1.1)
        }
        stop()
        val run = object : Runnable {
            override fun run() {
                if (step !== this) return
                val at = System.nanoTime()
                val over = at - started >= lasts * 1e9 && opacity >= 1
                if (over) lineAt = 0L
                draw(at)
                opacity = minOf(1.0, opacity + 0.1)
                if (over) step = null else map?.postDelayed(this, 33)
            }
        }
        step = run
        run.run()
    }

    /** La voiture roule sans s'arrêter d'une position à l'autre, le long du trajet, et la ligne raccourcit derrière elle. */
    private fun draw(now: Long) {
        val left = if (path.isEmpty()) emptyList() else RouteInk.walk(path, if (lasts > 0) (now - started) / 1e9 / lasts else 1.0)
        car = left.firstOrNull()
        // La ligne est plus lourde à dessiner que la voiture : cinq fois par seconde suffisent, son bout est sous la voiture.
        if (now - lineAt >= 200_000_000L || opacity < 1) {
            lineAt = now
            val line = goal?.let { g -> RouteInk.tail(route, g)?.let { left.dropLast(1) + it } } ?: route
            lines?.deleteAll()
            RouteInk.lines(line, 4.5, opacity).let { if (it.isNotEmpty()) lines?.create(it) }
        }
        val mark = carMark; val here = car
        if (mark != null && here != null) { mark.point = here; points?.update(mark) }
        keepApart()
    }

    /** Voiture trop près du bonhomme : il se décale sur le côté, relié à sa vraie place par un petit trait. */
    fun keepApart() {
        val m = map ?: return
        if (pins.isEmpty() && car == null) return
        val me = person; val c = car
        var side = ""
        if (me != null && c != null) {
            val near = 42 * m.resources.displayMetrics.density
            val a = m.mapboxMap.pixelForCoordinate(me); val b = m.mapboxMap.pixelForCoordinate(c)
            if (kotlin.math.abs(a.x - b.x) < near && kotlin.math.abs(a.y - b.y) < near) side = if (b.x > a.x) "left" else "right"
        }
        val now = "$side|${me?.latitude()},${me?.longitude()}|${c != null}"
        if (now == drawn) return
        drawn = now
        val marks = pins.map {
            val icon = when (it.kind) { PinKind.PICKUP -> MapImages.ridePickup; PinKind.DROPOFF -> MapImages.rideDropoff; PinKind.STOP -> MapImages.rideStop; else -> MapImages.pin(it.tint) }
            PointAnnotationOptions().withPoint(Point.fromLngLat(it.lng, it.lat)).withIconImage(icon)
        }.toMutableList()
        if (me != null) marks.add(PointAnnotationOptions().withPoint(me).withIconImage(when (side) { "left" -> MapImages.personLeft; "right" -> MapImages.personRight; else -> MapImages.person }))
        points?.deleteAll()
        points?.create(marks)
        carMark = if (c != null) points?.create(PointAnnotationOptions().withPoint(c).withIconImage(MapImages.car)) else null
    }
}

/** Carte Mapbox (même style sombre que le site : mapbox/dark-v11). */
@Composable
fun MapPane(pins: List<MapPin>, modifier: Modifier = Modifier, follow: Boolean = true, online: Boolean = false, route: List<Point> = emptyList(), bottomPad: Double = 36.0, topPad: Double = 0.0, showsPerson: Boolean = true, aim: MapPin? = null) {
    val context = LocalContext.current
    val here = NativeLocation.last
    val state = remember { object { var manager: PointAnnotationManager? = null; var lines: PolylineAnnotationManager? = null; var centered = false; var pinKey = ""; var online: Boolean? = null; var person = true; var following = false; var resume: Runnable? = null; val trip = TripDrawing() } }
    // Accueil du chauffeur : la carte suit la voiture en ligne, et rien ne s'affiche hors ligne.
    val drives = !showsPerson && pins.isEmpty() && follow
    fun track(map: MapView) {
        state.following = true
        state.resume?.let { map.removeCallbacks(it) }
        // La flèche se place sous le milieu de l'écran, pour voir plus loin devant.
        val ahead = com.mapbox.maps.EdgeInsets(map.resources.displayMetrics.heightPixels * 0.2, 0.0, 0.0, 0.0)
        val options = FollowPuckViewportStateOptions.Builder().padding(ahead).zoom(16.4).pitch(0.0).bearing(FollowPuckViewportStateBearing.SyncWithLocationPuck).build()
        map.viewport.transitionTo(map.viewport.makeFollowPuckViewportState(options))
    }
    AndroidView(
        modifier = modifier,
        onRelease = { state.trip.stop() },
        factory = {
            val start = NativeLocation.last
            newMapView(context, start?.latitude ?: STRASBOURG_LAT, start?.longitude ?: STRASBOURG_LNG, 15.2).also { map ->
                state.lines = map.annotations.createPolylineAnnotationManager()
                state.manager = map.annotations.createPointAnnotationManager()
                state.lines?.lineCap = LineCap.ROUND
                state.trip.attach(map, state.manager, state.lines)
                map.mapboxMap.subscribeCameraChanged { state.trip.keepApart() }
                // Un doigt sur la carte met le suivi en pause ; il reprend tout seul 6 s après.
                map.gestures.addOnMoveListener(object : OnMoveListener {
                    override fun onMoveBegin(detector: com.mapbox.android.gestures.MoveGestureDetector) { state.resume?.let { map.removeCallbacks(it) } }
                    override fun onMove(detector: com.mapbox.android.gestures.MoveGestureDetector) = false
                    override fun onMoveEnd(detector: com.mapbox.android.gestures.MoveGestureDetector) {
                        if (!state.following) return
                        state.resume?.let { map.removeCallbacks(it) }
                        state.resume = Runnable { if (state.following) track(map) }.also { map.postDelayed(it, 6000) }
                    }
                })
            }
        },
        update = { map ->
            if (state.online != online) {
                val first = state.online == null
                state.online = online
                applyPuck(map, online)
                if (drives && online) { state.centered = true; track(map) }
                else if (state.following) { state.following = false; state.resume?.let { map.removeCallbacks(it) }; map.viewport.idle() }
                if (!(drives && online) && !first && here != null && pins.isEmpty()) {
                    map.camera.easeTo(
                        CameraOptions.Builder().center(Point.fromLngLat(here.longitude, here.latitude))
                            .zoom(if (online) 16.0 else 13.0).bearing(0.0).pitch(0.0).padding(com.mapbox.maps.EdgeInsets(0.0, 0.0, 0.0, 0.0)).build(),
                        MapAnimationOptions.mapAnimationOptions { duration(if (online) 1400 else 650) },
                    )
                }
            }
            // Choix du véhicule : seulement le départ et l'arrivée.
            val shown = showsPerson || (drives && online)
            // Course ou réservation : le bonhomme est dessiné avec les autres repères, pour ne jamais toucher la voiture.
            val puck = shown && (online || pins.isEmpty() || pins.any { it.kind == PinKind.PIN })
            if (state.person != puck) { state.person = puck; map.location.updateSettings { enabled = puck && NativeLocation.hasPermission() } }
            state.trip.person = if (shown && !puck && here != null) Point.fromLngLat(here.longitude, here.latitude) else null
            if (state.manager == null) return@AndroidView
            if (pins.isEmpty()) {
                // Mode Destination : la ligne vers le lieu choisi, raccourcie derrière la voiture, sans changer le suivi.
                if (aim != null) {
                    val left = if (here != null && route.size > 1) RouteInk.ahead(route, Point.fromLngLat(here.longitude, here.latitude)) else route
                    val aimKey = "aim${aim.lat},${aim.lng}|${left.size}|${left.firstOrNull()}"
                    if (aimKey != state.pinKey) { state.pinKey = aimKey; state.trip.show(listOf(aim), left) }
                } else if (state.pinKey.isNotEmpty()) { state.pinKey = ""; state.trip.clear() }
                if (follow && !state.centered && here != null) {
                    state.centered = true
                    map.mapboxMap.setCamera(CameraOptions.Builder().center(Point.fromLngLat(here.longitude, here.latitude)).zoom(15.2).build())
                }
                return@AndroidView
            }
            val key = pins.joinToString("|") { "${it.kind}${it.lat},${it.lng}" } + "|r${route.size}" + (if (here == null) "" else "h")
            if (key == state.pinKey) { state.trip.keepApart(); return@AndroidView }
            val refit = state.pinKey.substringBefore("|r") != key.substringBefore("|r") || route.isNotEmpty()
            state.pinKey = key
            state.trip.show(pins, route)
            if (!follow || !refit) return@AndroidView
            val coords = (pins.filter { it.kind != PinKind.CAR }.map { Point.fromLngLat(it.lng, it.lat) } + route).toMutableList()
            if (coords.isEmpty()) return@AndroidView
            if (here != null && route.isEmpty() && pins.none { it.kind == PinKind.DROPOFF }) coords.add(Point.fromLngLat(here.longitude, here.latitude))
            map.post { fitCamera(map, coords, 36.0, bottomPx = bottomPad, topPx = topPad) }
        },
    )
}

/**
 * Carte de l'offre : même style sombre Mapbox, même ligne GPS que l'app.
 * Elle se recadre sur le trajet tant que le chauffeur ne l'a pas touchée ; bouton « recentrer » en haut à droite.
 */
@SuppressLint("ClickableViewAccessibility")
@Composable
fun OfferMiniMap(offer: Json, modifier: Modifier = Modifier, still: Boolean = false) {
    val context = LocalContext.current
    fun coord(p: Json): Point? {
        if (!p.present("lat") || !p.present("lng")) return null
        val lat = p.d("lat"); val lng = p.d("lng")
        return if (lat == 0.0 && lng == 0.0) null else Point.fromLngLat(lng, lat)
    }
    val pickup = coord(offer.o("pickup"))
    val dropoff = coord(offer.o("dropoff"))
    val stops = offer.a("stops").mapNotNull { coord(it) }
    val line: List<Point> = remember(offer.s("rideId")) {
        val arr = offer.optJSONArray("routeGeometry")
        val pts = mutableListOf<Point>()
        if (arr != null) for (i in 0 until arr.length()) {
            val pair = arr.optJSONArray(i) ?: continue
            if (pair.length() >= 2) pts.add(Point.fromLngLat(pair.optDouble(0), pair.optDouble(1)))
        }
        if (pts.size >= 2) pts else if (pickup != null && dropoff != null) listOf(pickup) + stops + dropoff else emptyList()
    }
    val state = remember {
        object {
            var map: MapView? = null; var lines: PolylineAnnotationManager? = null; var points: PointAnnotationManager? = null
            var key = ""; var touched = false; var coords: List<Point> = emptyList()
        }
    }
    Box(modifier) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = {
                val c = pickup ?: NativeLocation.last?.let { Point.fromLngLat(it.longitude, it.latitude) } ?: Point.fromLngLat(STRASBOURG_LNG, STRASBOURG_LAT)
                newMapView(context, c.latitude(), c.longitude(), 13.0).also { map ->
                    map.gestures.updateSettings {
                        rotateEnabled = false; pitchEnabled = false; doubleTouchToZoomOutEnabled = false; quickZoomEnabled = false
                    }
                    map.location.updateSettings { enabled = false }
                    state.map = map
                    state.lines = map.annotations.createPolylineAnnotationManager()
                    state.points = map.annotations.createPointAnnotationManager()
                    // Tant qu'un doigt touche la carte, la page autour ne défile plus et la carte ne se recadre plus seule.
                    map.setOnTouchListener { v, e ->
                        if (e.actionMasked == MotionEvent.ACTION_DOWN) { state.touched = true; v.parent?.requestDisallowInterceptTouchEvent(true) }
                        false
                    }
                    map.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> if (!state.touched) fitCamera(map, state.coords) }
                    map.mapboxMap.subscribeMapLoaded { if (!state.touched) fitCamera(map, state.coords) }
                }
            },
            update = { map ->
                val key = offer.s("rideId")
                if (key == state.key) return@AndroidView
                state.key = key
                state.touched = false
                state.lines?.deleteAll()
                if (line.size >= 2) {
                    state.lines?.lineCap = LineCap.ROUND
                    state.lines?.create(RouteInk.lines(RouteInk.rounded(line), 5.0))
                }
                state.points?.deleteAll()
                (dropoff ?: line.lastOrNull())?.let { state.points?.create(PointAnnotationOptions().withPoint(it).withIconImage(MapImages.destination)) }
                (pickup ?: line.firstOrNull())?.let { state.points?.create(PointAnnotationOptions().withPoint(it).withIconImage(MapImages.pickup)) }
                for (stop in stops) state.points?.create(PointAnnotationOptions().withPoint(stop).withIconImage(MapImages.rideStop))
                state.coords = line + stops + listOfNotNull(pickup, dropoff)
                map.post { fitCamera(map, state.coords) }
            },
        )
        // Simple image du trajet : ni gestes, ni bouton « recentrer ».
        if (still) Box(Modifier.fillMaxSize().blockTouches()) else Box(
            Modifier.align(Alignment.TopEnd).padding(10.dp).size(38.dp).clip(CircleShape)
                .background(Color(0xD90B0D13)).border(1.dp, Color.White.copy(alpha = 0.15f), CircleShape)
                .clickable { state.map?.let { fitCamera(it, state.coords, animated = true) } },
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Filled.GpsFixed, "Recentrer sur le trajet", tint = Color.White, modifier = Modifier.size(18.dp)) }
    }
}
