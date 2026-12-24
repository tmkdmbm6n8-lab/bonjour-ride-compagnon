package fr.strasdrive.app.nativeui

import com.mapbox.bindgen.Value
import com.mapbox.geojson.LineString
import com.mapbox.geojson.Point
import com.mapbox.maps.LayerPosition
import com.mapbox.maps.Style
import com.mapbox.maps.extension.style.layers.properties.generated.LineJoin
import com.mapbox.maps.plugin.annotation.generated.PolylineAnnotationOptions
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** Ligne GPS : nette près de la voiture, douce au loin, virages arrondis. */
object RouteInk {
    private fun meters(a: Point, b: Point) = hypot((b.longitude() - a.longitude()) * 111_320 * cos(a.latitude() * PI / 180), (b.latitude() - a.latitude()) * 110_540)
    private fun mix(a: Point, b: Point, t: Double): Point = Point.fromLngLat(a.longitude() + (b.longitude() - a.longitude()) * t, a.latitude() + (b.latitude() - a.latitude()) * t)

    private fun color(t: Double): String {
        val near = t <= 0.45
        val a = if (near) intArrayOf(255, 255, 255) else intArrayOf(213, 215, 220)
        val b = if (near) intArrayOf(213, 215, 220) else intArrayOf(108, 111, 120)
        val f = if (near) t / 0.45 else (t - 0.45) / 0.55
        return "#" + (0..2).joinToString("") { "%02x".format((a[it] + (b[it] - a[it]) * f.coerceIn(0.0, 1.0)).toInt()) }
    }

    /** Arrondit les virages : la courbe quitte la route d'au plus quelques mètres. */
    fun rounded(p: List<Point>, radius: Double = 9.0): List<Point> {
        if (p.size < 3) return p
        val out = mutableListOf(p.first())
        for (i in 1 until p.size - 1) {
            val before = p[i - 1]; val corner = p[i]; val after = p[i + 1]
            val l1 = meters(corner, before); val l2 = meters(corner, after)
            if (l1 == 0.0 || l2 == 0.0) continue
            val from = mix(corner, before, min(radius, l1 / 2) / l1); val to = mix(corner, after, min(radius, l2 / 2) / l2)
            // Presque tout droit : rien à arrondir.
            if (meters(mix(from, to, 0.5), corner) < 0.4) { out.add(corner); continue }
            for (s in 0..6) { val t = s / 6.0; out.add(mix(mix(from, corner, t), mix(corner, to, t), t)) }
        }
        out.add(p.last())
        return out
    }

    /** Ce qui reste du trajet devant la voiture (le trajet entier si elle roule ailleurs). */
    fun ahead(p: List<Point>, car: Point): List<Point> {
        if (p.size < 2) return p
        val kx = 111_320 * cos(car.latitude() * PI / 180); val ky = 110_540.0
        var best = Double.MAX_VALUE; var index = 0; var point = p.first()
        for (i in 0 until p.size - 1) {
            val ax = (p[i].longitude() - car.longitude()) * kx; val ay = (p[i].latitude() - car.latitude()) * ky
            val dx = (p[i + 1].longitude() - p[i].longitude()) * kx; val dy = (p[i + 1].latitude() - p[i].latitude()) * ky
            val len = dx * dx + dy * dy
            val t = if (len > 0) (-(ax * dx + ay * dy) / len).coerceIn(0.0, 1.0) else 0.0
            val d = hypot(ax + t * dx, ay + t * dy)
            if (d < best) { best = d; index = i; point = mix(p[i], p[i + 1], t) }
        }
        return if (best < 40) listOf(point) + p.drop(index + 1) else p
    }

    private class Place(val index: Int, val t: Double, val away: Double)
    private fun place(p: List<Point>, c: Point): Place? {
        if (p.size < 2) return null
        val kx = 111_320 * cos(c.latitude() * PI / 180); val ky = 110_540.0
        var best = Place(0, 0.0, Double.MAX_VALUE)
        for (i in 0 until p.size - 1) {
            val ax = (p[i].longitude() - c.longitude()) * kx; val ay = (p[i].latitude() - c.latitude()) * ky
            val dx = (p[i + 1].longitude() - p[i].longitude()) * kx; val dy = (p[i + 1].latitude() - p[i].latitude()) * ky
            val len = dx * dx + dy * dy
            val t = if (len > 0) (-(ax * dx + ay * dy) / len).coerceIn(0.0, 1.0) else 0.0
            val away = hypot(ax + t * dx, ay + t * dy)
            if (away < best.away) best = Place(i, t, away)
        }
        return best
    }

    private fun length(p: List<Point>) = (1 until p.size).sumOf { meters(p[it - 1], p[it]) }

    /** Chemin de la voiture entre deux positions : le long du trajet, pour suivre les virages. null si elle roule ailleurs. */
    fun between(p: List<Point>, from: Point, to: Point): List<Point>? {
        val a = place(p, from) ?: return null; val b = place(p, to) ?: return null
        if (a.away >= 30 || b.away >= 30 || b.index < a.index || (b.index == a.index && b.t < a.t)) return null
        val path = listOf(from) + p.subList(a.index + 1, b.index + 1) + to
        return if (length(path) <= meters(from, to) * 1.8 + 40) path else null
    }

    /** Ce qui reste du chemin quand la voiture en a fait la part `t` : le premier point est la voiture. */
    fun walk(p: List<Point>, t: Double): List<Point> {
        if (p.size < 2 || t >= 1) return p.takeLast(1)
        var left = length(p) * max(0.0, t)
        for (i in 1 until p.size) {
            val step = meters(p[i - 1], p[i])
            if (left < step) return listOf(mix(p[i - 1], p[i], left / step)) + p.drop(i)
            left -= step
        }
        return p.takeLast(1)
    }

    /** Le trajet à partir de `car`, ou null si elle roule ailleurs. */
    fun tail(p: List<Point>, car: Point): List<Point>? = place(p, car)?.takeIf { it.away < 40 }?.let { ahead(p, car) }

    /** Le tracé découpé en petits morceaux de plus en plus doux, sur un fin contour noir. */
    fun lines(p: List<Point>, width: Double, opacity: Double = 1.0): List<PolylineAnnotationOptions> {
        if (p.size < 2) return emptyList()
        val total = (1 until p.size).sumOf { meters(p[it - 1], p[it]) }
        if (total <= 0) return emptyList()
        fun piece(c: List<Point>, color: String, w: Double, alpha: Double) =
            PolylineAnnotationOptions().withPoints(c).withLineColor(color).withLineWidth(w).withLineJoin(LineJoin.ROUND).withLineOpacity(alpha * opacity)
        val parts = 28
        val out = mutableListOf(piece(p, "#000000", width + 3, 0.5))
        var current = mutableListOf(p.first()); var done = 0.0; var part = 1
        for (i in 1 until p.size) {
            var a = p[i - 1]; val b = p[i]
            var left = meters(a, b)
            while (part < parts && left > 0 && done + left >= total * part / parts) {
                val step = max(0.0, total * part / parts - done)
                val cut = mix(a, b, min(1.0, step / left))
                current.add(cut)
                out.add(piece(current, color((part - 0.5) / parts), width, 1.0))
                current = mutableListOf(cut); a = cut; done += step; left -= step; part++
            }
            current.add(b); done += left
        }
        out.add(piece(current, color((part - 0.5) / parts), width, 1.0))
        return out
    }

    /** Vrai quand le nouveau tracé prend un autre chemin, et pas seulement un tracé raccourci. */
    fun changed(old: List<Point>, new: List<Point>): Boolean {
        if (old.size < 2 || new.size < 2) return new.size > 1
        return (1..5).any { i -> val p = new[(new.size - 1) * i / 5]; ahead(old, p).size == old.size && meters(old.first(), p) > 40 }
    }

    // MARK: Carte du guidage : une seule couche, blanche et raccourcie derrière la voiture

    private const val SOURCE = "sd-route"
    private fun json(text: String): Value = Value.fromJson(text).value ?: Value.nullValue()

    // Traits au milieu du tracé, comme la route du logo : 7 m de trait, 8 m de vide, posés sur la route (c'est la voiture qui avance).
    // Pour les enlever : passer ROAD_DASHES à false.
    private const val ROAD_DASHES = true
    private const val DASHES = "sd-road-dashes"
    private const val DASH = 7.0
    private const val PERIOD = 15.0
    private var dashes = emptyList<List<Point>>()
    private var dashMeters = 0.0
    private var firstDash = -1

    private fun cut(line: List<Point>): List<List<Point>> {
        val found = mutableListOf<List<Point>>()
        var current = mutableListOf<Point>()
        var done = 0.0
        for (i in 1 until line.size) {
            val a = line[i - 1]; val b = line[i]
            val length = meters(a, b)
            var here = 0.0
            while (here < length) {
                val inside = (done + here) % PERIOD
                val drawing = inside < DASH - 0.001
                val step = max(0.01, min(length - here, (if (drawing) DASH else PERIOD) - inside))
                if (drawing) {
                    if (current.isEmpty()) current.add(mix(a, b, here / length))
                    current.add(mix(a, b, (here + step) / length))
                } else if (current.isNotEmpty()) { found.add(current); current = mutableListOf() }
                here += step
            }
            done += length
        }
        if (current.size > 1) found.add(current)
        dashMeters = done
        return found
    }

    /** Les 1 300 prochains mètres de traits. Redessinés seulement quand la voiture en dépasse un. */
    private fun paintDashes(style: Style, done: Double) {
        if (!ROAD_DASHES || !style.styleLayerExists("sd-route-line")) return
        val next = max(0, kotlin.math.ceil((done * dashMeters - 2) / PERIOD).toInt())
        val known = style.styleSourceExists(DASHES)
        if (!known || next != firstDash) {
            val lines = dashes.drop(next).take(87).joinToString(",") { d -> d.joinToString(",", "[", "]") { "[${it.longitude()},${it.latitude()}]" } }
            val data = "{\"type\":\"Feature\",\"properties\":{},\"geometry\":{\"type\":\"MultiLineString\",\"coordinates\":[$lines]}}"
            if (known) style.setStyleSourceProperty(DASHES, "data", json(data))
            else style.addStyleSource(DASHES, json("{\"type\":\"geojson\",\"tolerance\":0.1,\"data\":$data}"))
            firstDash = next
        }
        if (!style.styleLayerExists(DASHES)) style.addStyleLayer(
            json("{\"id\":\"$DASHES\",\"type\":\"line\",\"source\":\"$DASHES\",\"paint\":{\"line-color\":\"#44403c\",\"line-width\":[\"interpolate\",[\"linear\"],[\"zoom\"],13,1.2,16,1.8,17,2.2,19,3],\"line-opacity\":[\"interpolate\",[\"linear\"],[\"zoom\"],14.4,0,15.2,1]}}"),
            LayerPosition("sd-route-line", null, null))
    }

    fun install(style: Style, geometry: LineString?) {
        dashes = geometry?.coordinates()?.let { cut(it) } ?: emptyList()
        firstDash = -1
        val feature = if (geometry == null) "{\"type\":\"FeatureCollection\",\"features\":[]}" else "{\"type\":\"Feature\",\"properties\":{},\"geometry\":${geometry.toJson()}}"
        if (style.styleSourceExists(SOURCE)) style.setStyleSourceProperty(SOURCE, "data", json(feature))
        else style.addStyleSource(SOURCE, json("{\"type\":\"geojson\",\"lineMetrics\":true,\"tolerance\":0.1,\"data\":$feature}"))
        val puck = "mapbox-location-indicator-layer"
        val position = if (style.styleLayerExists(puck)) LayerPosition(null, puck, null) else null
        fun layer(id: String, extra: Double, paint: String) {
            if (style.styleLayerExists(id)) return
            val width = listOf(10 to 4.0, 13 to 6.0, 16 to 10.0, 19 to 14.0, 22 to 18.0).joinToString(",") { "${it.first},${it.second + extra}" }
            style.addStyleLayer(json("{\"id\":\"$id\",\"type\":\"line\",\"source\":\"$SOURCE\",\"layout\":{\"line-join\":\"round\",\"line-cap\":\"round\"},\"paint\":{\"line-width\":[\"interpolate\",[\"exponential\",1.5],[\"zoom\"],$width],$paint}}"), position)
        }
        layer("sd-route-edge", 5.0, "\"line-opacity\":1,\"line-gradient\":[\"interpolate\",[\"linear\"],[\"line-progress\"],0,\"#2f7ac6\",1,\"#2f7ac6\"]")
        layer("sd-route-line", 0.0, "\"line-opacity\":1,\"line-gradient\":[\"interpolate\",[\"linear\"],[\"line-progress\"],0,\"#ffffff\",1,\"#ffffff\"]")
    }

    /** `done` : part du trajet déjà parcourue ; elle devient transparente. */
    fun progress(style: Style, done: Double) {
        if (!style.styleLayerExists("sd-route-line")) return
        val at = done.coerceIn(0.0, 0.99)
        fun gradient(color: String): Value {
            val gone = if (at > 0.0005) "0,\"rgba(0,0,0,0)\",${at - 0.0001},\"rgba(0,0,0,0)\"," else ""
            return json("[\"interpolate\",[\"linear\"],[\"line-progress\"],$gone$at,\"$color\",1,\"$color\"]")
        }
        style.setStyleLayerProperty("sd-route-line", "line-gradient", gradient("#ffffff"))
        style.setStyleLayerProperty("sd-route-edge", "line-gradient", gradient("#2f7ac6"))
        paintDashes(style, at)
    }
}
