package fr.strasdrive.app.nativeui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.MotionEvent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import com.mapbox.maps.extension.style.layers.properties.generated.LineJoin
import com.mapbox.maps.plugin.LocationPuck2D
import com.mapbox.maps.plugin.PuckBearing
import com.mapbox.maps.plugin.animation.MapAnimationOptions
import com.mapbox.maps.plugin.animation.camera
import com.mapbox.maps.plugin.annotation.annotations
import com.mapbox.maps.plugin.annotation.generated.PointAnnotationManager
import com.mapbox.maps.plugin.annotation.generated.PointAnnotationOptions
import com.mapbox.maps.plugin.annotation.generated.PolylineAnnotationManager
import com.mapbox.maps.plugin.annotation.generated.PolylineAnnotationOptions
import com.mapbox.maps.plugin.annotation.generated.createPointAnnotationManager
import com.mapbox.maps.plugin.annotation.generated.createPolylineAnnotationManager
import com.mapbox.maps.plugin.compass.compass
import com.mapbox.maps.plugin.gestures.gestures
import com.mapbox.maps.plugin.locationcomponent.location
import com.mapbox.maps.plugin.scalebar.scalebar
import kotlin.math.atan
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.tan

enum class PinKind { PIN, PICKUP, DROPOFF, CAR }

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

    /** Flèche dorée (chauffeur en ligne, guidage). */
    val arrow: Bitmap by lazy {
        bitmap(36) { c, _ ->
            val p = Path().apply { moveTo(18f, 3f); lineTo(31f, 32f); lineTo(18f, 24f); lineTo(5f, 32f); close() }
            c.drawPath(p, paint(GOLD_ARGB))
            c.drawPath(p, paint(0xFF08090C.toInt(), 2.5f))
        }
    }

    /** Repère de position du site (.marker-dot-simple) : rond #17212D 28 px, bord #E9BE70 2,5 px, halo 6 px, silhouette dorée. */
    val person: Bitmap by lazy {
        bitmap(44) { c, _ ->
            c.drawOval(RectF(2f, 2f, 42f, 42f), paint(0x2EE9BE70))
            c.drawOval(RectF(8f, 8f, 36f, 36f), paint(0xFF17212D.toInt()))
            c.drawOval(RectF(9.25f, 9.25f, 34.75f, 34.75f), paint(0xFFE9BE70.toInt(), 2.5f))
            // Silhouette 15 px (cercle r4 en 12,7 + buste), centrée.
            val k = 15f / 24f; val ox = 22f - 12f * k; val oy = 22f - 12f * k
            c.drawOval(RectF(ox + 8f * k, oy + 3f * k, ox + 16f * k, oy + 11f * k), paint(0xFFE9BE70.toInt()))
            val body = Path().apply { moveTo(ox + 4f * k, oy + 21f * k); lineTo(ox + 4f * k, oy + 18f * k); cubicTo(ox + 4f * k, oy + 7.5f * k, ox + 20f * k, oy + 7.5f * k, ox + 20f * k, oy + 18f * k); lineTo(ox + 20f * k, oy + 21f * k); close() }
            c.drawPath(body, paint(0xFFE9BE70.toInt()))
        }
    }

    /** Départ (.marker-pin.pickup) : rond #17212D 16 px, bord #D4AF37 2 px, point doré. */
    val ridePickup: Bitmap by lazy {
        bitmap(20) { c, _ ->
            c.drawOval(RectF(2f, 2f, 18f, 18f), paint(0xFF17212D.toInt()))
            c.drawOval(RectF(3f, 3f, 17f, 17f), paint(0xFFD4AF37.toInt(), 2f))
            c.drawOval(RectF(7.5f, 7.5f, 12.5f, 12.5f), paint(0xFFD4AF37.toInt()))
        }
    }

    /** Arrivée (.marker-pin.dropoff) : carré doré 18 px arrondi 5, bord #17212D. */
    val rideDropoff: Bitmap by lazy {
        bitmap(22) { c, _ ->
            c.drawRoundRect(RectF(2f, 2f, 20f, 20f), 5f, 5f, paint(0xFFD4AF37.toInt()))
            c.drawRoundRect(RectF(3f, 3f, 19f, 19f), 4f, 4f, paint(0xFF17212D.toInt(), 2f))
            c.drawRoundRect(RectF(8f, 8f, 14f, 14f), 1f, 1f, paint(0xFF17212D.toInt()))
        }
    }

    /** Chauffeur (.marker-driver) : rond #17212D 34 px, bord #E9BE70 2 px, voiture #F4CF85. */
    val car: Bitmap by lazy {
        bitmap(38) { c, _ ->
            c.drawOval(RectF(2f, 2f, 36f, 36f), paint(0xFF17212D.toInt()))
            c.drawOval(RectF(3f, 3f, 35f, 35f), paint(0xFFE9BE70.toInt(), 2f))
            val k = 17f / 24f; val ox = 19f - 12f * k; val oy = 19f - 12f * k
            val st = paint(0xFFF4CF85.toInt(), 2f * k).apply { strokeCap = Paint.Cap.ROUND }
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

    /** Bonhomme (prise en charge) : rond vert, silhouette sombre. */
    val pickup: Bitmap by lazy {
        bitmap(40) { c, _ ->
            c.drawOval(RectF(2f, 2f, 38f, 38f), paint(0xFF2EE07B.toInt()))
            c.drawOval(RectF(2f, 2f, 38f, 38f), paint(0xFF0B0D13.toInt(), 3f))
            c.drawOval(RectF(15.5f, 9f, 24.5f, 18f), paint(0xFF0B0D13.toInt()))
            val body = Path().apply { moveTo(12f, 30f); cubicTo(12f, 18f, 28f, 18f, 28f, 30f); close() }
            c.drawPath(body, paint(0xFF0B0D13.toInt()))
        }
    }

    /** Point (arrivée) : rond sombre cerclé de blanc, centre blanc. */
    val destination: Bitmap by lazy {
        bitmap(32) { c, _ ->
            c.drawOval(RectF(3f, 3f, 29f, 29f), paint(0xFF0B0D13.toInt()))
            c.drawOval(RectF(3f, 3f, 29f, 29f), paint(0xFFFFFFFF.toInt(), 3f))
            c.drawOval(RectF(10.5f, 10.5f, 21.5f, 21.5f), paint(0xFFFFFFFF.toInt()))
        }
    }
}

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
    }
}

/** Cadre un ensemble de points (Mercator exact), avec une marge autour. */
fun fitCamera(map: MapView, points: List<Point>, padPx: Double = 48.0, animated: Boolean = false, maxZoom: Double = 16.0, bottomPx: Double = 0.0) {
    if (points.isEmpty()) return
    val w = map.width.toDouble(); val h = map.height.toDouble()
    if (w < 50 || h < 50) return
    val density = map.resources.displayMetrics.density.toDouble()
    val lats = points.map { it.latitude() }; val lngs = points.map { it.longitude() }
    fun mercY(lat: Double) = ln(tan(Math.PI / 4 + lat * Math.PI / 360))
    fun latFromY(y: Double) = (2 * atan(exp(y)) - Math.PI / 2) * 180 / Math.PI
    val yMin = mercY(lats.min()); val yMax = mercY(lats.max())
    val center = Point.fromLngLat((lngs.min() + lngs.max()) / 2, latFromY((yMin + yMax) / 2))
    val ww = maxOf(40.0, w / density - padPx * 2); val hh = maxOf(40.0, h / density - padPx * 2 - bottomPx)
    // Au zoom z, le monde fait 512·2^z points de large (tuiles Mapbox).
    val spanX = maxOf((lngs.max() - lngs.min()) / 360, 0.000002)
    val spanY = maxOf((yMax - yMin) / (2 * Math.PI), 0.000002)
    val zoom = maxOf(3.0, minOf(maxZoom, minOf(log2(ww / (512 * spanX)), log2(hh / (512 * spanY)))))
    val target = CameraOptions.Builder().center(center).zoom(zoom).bearing(0.0).pitch(0.0).padding(EdgeInsets(0.0, 0.0, bottomPx, 0.0)).build()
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

/** Carte Mapbox (même style sombre que le site : mapbox/dark-v11). */
@Composable
fun MapPane(pins: List<MapPin>, modifier: Modifier = Modifier, follow: Boolean = true, online: Boolean = false, route: List<Point> = emptyList(), bottomPad: Double = 36.0) {
    val context = LocalContext.current
    val here = NativeLocation.last
    val state = remember { object { var manager: PointAnnotationManager? = null; var lines: PolylineAnnotationManager? = null; var centered = false; var pinKey = ""; var online: Boolean? = null } }
    AndroidView(
        modifier = modifier,
        factory = {
            val start = NativeLocation.last
            newMapView(context, start?.latitude ?: STRASBOURG_LAT, start?.longitude ?: STRASBOURG_LNG, 15.2).also { map ->
                state.lines = map.annotations.createPolylineAnnotationManager()
                state.manager = map.annotations.createPointAnnotationManager()
            }
        },
        update = { map ->
            if (state.online != online) {
                val first = state.online == null
                state.online = online
                applyPuck(map, online)
                if (!first && here != null && pins.isEmpty()) {
                    map.camera.easeTo(
                        CameraOptions.Builder().center(Point.fromLngLat(here.longitude, here.latitude))
                            .zoom(if (online) 16.0 else 13.0).bearing(0.0).pitch(0.0).build(),
                        MapAnimationOptions.mapAnimationOptions { duration(if (online) 1400 else 650) },
                    )
                }
            }
            val manager = state.manager ?: return@AndroidView
            if (pins.isEmpty()) {
                manager.deleteAll()
                if (follow && !state.centered && here != null) {
                    state.centered = true
                    map.mapboxMap.setCamera(CameraOptions.Builder().center(Point.fromLngLat(here.longitude, here.latitude)).zoom(15.2).build())
                }
                return@AndroidView
            }
            val key = pins.joinToString("|") { "${it.kind}${it.lat},${it.lng}" } + "|r${route.size}" + (if (here == null) "" else "h")
            if (key == state.pinKey) return@AndroidView
            val refit = state.pinKey.substringBefore("|r") != key.substringBefore("|r") || route.isNotEmpty()
            state.pinKey = key
            // Itinéraire doré du site (#d4af37).
            state.lines?.deleteAll()
            if (route.size >= 2) state.lines?.create(PolylineAnnotationOptions().withPoints(route).withLineColor("#d4af37").withLineWidth(4.0).withLineJoin(LineJoin.ROUND))
            manager.deleteAll()
            manager.create(pins.map {
                val icon = when (it.kind) {
                    PinKind.PICKUP -> MapImages.ridePickup
                    PinKind.DROPOFF -> MapImages.rideDropoff
                    PinKind.CAR -> MapImages.car
                    PinKind.PIN -> MapImages.pin(it.tint)
                }
                PointAnnotationOptions().withPoint(Point.fromLngLat(it.lng, it.lat)).withIconImage(icon)
            })
            if (!follow || !refit) return@AndroidView
            val coords = (pins.filter { it.kind != PinKind.CAR }.map { Point.fromLngLat(it.lng, it.lat) } + route).toMutableList()
            if (coords.isEmpty()) return@AndroidView
            if (here != null && route.isEmpty() && pins.none { it.kind == PinKind.DROPOFF }) coords.add(Point.fromLngLat(here.longitude, here.latitude))
            map.post { fitCamera(map, coords, 36.0, bottomPx = bottomPad) }
        },
    )
}

/**
 * Carte de l'offre : même style sombre Mapbox, même ligne GPS dorée (#d4af37) que l'app.
 * Elle se recadre sur le trajet tant que le chauffeur ne l'a pas touchée ; bouton « recentrer » en haut à droite.
 */
@SuppressLint("ClickableViewAccessibility")
@Composable
fun OfferMiniMap(offer: Json, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    fun coord(p: Json): Point? {
        if (!p.present("lat") || !p.present("lng")) return null
        val lat = p.d("lat"); val lng = p.d("lng")
        return if (lat == 0.0 && lng == 0.0) null else Point.fromLngLat(lng, lat)
    }
    val pickup = coord(offer.o("pickup"))
    val dropoff = coord(offer.o("dropoff"))
    val line: List<Point> = remember(offer.s("rideId")) {
        val arr = offer.optJSONArray("routeGeometry")
        val pts = mutableListOf<Point>()
        if (arr != null) for (i in 0 until arr.length()) {
            val pair = arr.optJSONArray(i) ?: continue
            if (pair.length() >= 2) pts.add(Point.fromLngLat(pair.optDouble(0), pair.optDouble(1)))
        }
        if (pts.size >= 2) pts else if (pickup != null && dropoff != null) listOf(pickup, dropoff) else emptyList()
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
                    state.lines?.create(PolylineAnnotationOptions().withPoints(line).withLineColor("#000000").withLineOpacity(0.45).withLineWidth(8.0).withLineJoin(LineJoin.ROUND))
                    state.lines?.create(PolylineAnnotationOptions().withPoints(line).withLineColor("#d4af37").withLineWidth(5.0).withLineJoin(LineJoin.ROUND))
                }
                state.points?.deleteAll()
                (dropoff ?: line.lastOrNull())?.let { state.points?.create(PointAnnotationOptions().withPoint(it).withIconImage(MapImages.destination)) }
                (pickup ?: line.firstOrNull())?.let { state.points?.create(PointAnnotationOptions().withPoint(it).withIconImage(MapImages.pickup)) }
                state.coords = line + listOfNotNull(pickup, dropoff)
                map.post { fitCamera(map, state.coords) }
            },
        )
        Box(
            Modifier.align(Alignment.TopEnd).padding(10.dp).size(38.dp).clip(CircleShape)
                .background(Color(0xD90B0D13)).border(1.dp, Color.White.copy(alpha = 0.15f), CircleShape)
                .clickable { state.map?.let { fitCamera(it, state.coords, animated = true) } },
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Filled.GpsFixed, "Recentrer sur le trajet", tint = Color.White, modifier = Modifier.size(18.dp)) }
    }
}
