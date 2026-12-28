package fr.strasdrive.app.nativeui

import android.annotation.SuppressLint
import android.content.Context
import android.view.Choreographer
import androidx.compose.animation.animateContentSize
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Circle
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Navigation
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PanTool
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.OutlinedFlag
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.mapbox.api.directions.v5.models.RouteOptions
import com.mapbox.geojson.Point
import com.mapbox.maps.CameraOptions
import com.mapbox.maps.EdgeInsets
import com.mapbox.maps.ImageHolder
import com.mapbox.maps.MapView
import com.mapbox.maps.plugin.LocationPuck2D
import com.mapbox.maps.plugin.PuckBearing
import com.mapbox.maps.plugin.gestures.OnMoveListener
import com.mapbox.maps.plugin.gestures.gestures
import com.mapbox.maps.plugin.locationcomponent.location
import com.mapbox.navigation.base.extensions.applyDefaultNavigationOptions
import com.mapbox.navigation.base.extensions.applyLanguageAndVoiceUnitOptions
import com.mapbox.navigation.base.formatter.DistanceFormatterOptions
import com.mapbox.navigation.base.route.NavigationRoute
import com.mapbox.navigation.base.route.NavigationRouterCallback
import com.mapbox.navigation.base.route.RouterFailure
import com.mapbox.navigation.base.trip.model.RouteProgress
import com.mapbox.navigation.core.MapboxNavigation
import com.mapbox.navigation.core.directions.session.RoutesObserver
import com.mapbox.navigation.core.formatter.MapboxDistanceFormatter
import com.mapbox.navigation.core.lifecycle.MapboxNavigationApp
import com.mapbox.navigation.core.trip.session.LocationMatcherResult
import com.mapbox.navigation.core.trip.session.LocationObserver
import com.mapbox.navigation.core.trip.session.RouteProgressObserver
import com.mapbox.navigation.core.trip.session.VoiceInstructionsObserver
import com.mapbox.navigation.tripdata.maneuver.api.MapboxManeuverApi
import com.mapbox.navigation.tripdata.maneuver.api.MapboxTurnIconsApi
import com.mapbox.navigation.tripdata.maneuver.model.TurnIconResources
import com.mapbox.navigation.ui.maps.location.NavigationLocationProvider
import com.mapbox.navigation.voice.api.MapboxSpeechApi
import com.mapbox.navigation.voice.api.MapboxVoiceInstructionsPlayer
import com.mapbox.navigation.voice.model.SpeechAnnouncement
import com.mapbox.navigation.voice.model.SpeechVolume
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Date
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

// Guidage GPS natif : carte Mapbox Navigation (caméra, flèche dorée, itinéraire doré),
// bandeau de manœuvre en haut et volet de la course en bas, comme sur l'iPhone.

// MARK: Modèle de la course guidée

/** Une voie de la chaussée : les directions permises, et celle à suivre si c'est une bonne voie. */
data class RoadLane(val ways: List<String>, val on: Boolean, val go: String)

class GuidanceModel(ride: Json) {
    var ride by mutableStateOf(ride)
    var street by mutableStateOf("")
    var distance by mutableStateOf("")
    var turnIcon by mutableStateOf<Int?>(null)
    var turnDegrees by mutableFloatStateOf(0f)
    var turnFlip by mutableStateOf(false)
    var userMoved by mutableStateOf(false)
    var busy by mutableStateOf(false)
    var error by mutableStateOf("")
    var pin by mutableStateOf("")
    /** Temps / distance restants donnés par le SDK de navigation. */
    var remainingSeconds by mutableStateOf(0.0)
    var remainingMeters by mutableStateOf(0.0)
    /** Limitation de vitesse de la route (0 : inconnue ou sans limite) et vitesse actuelle, en km/h. */
    var speedLimit by mutableStateOf(0)
    var tooFast by mutableStateOf(false)
    /** Voies du prochain carrefour, de gauche à droite (vide : inconnues ou encore loin). */
    var lanes by mutableStateOf(emptyList<RoadLane>())
    var muted by mutableStateOf(Prefs.bool("sd-native-guidance-muted"))
    var onStatusChange: ((String) -> Unit)? = null
    var onEnd: (() -> Unit)? = null
    private var loop: Job? = null

    val status get() = ride.s("status")
    val id get() = ride.s("id")

    fun startPolling() {
        loop?.cancel()
        loop = AppScope.launch {
            while (isActive) {
                delay(2500)
                refresh()
            }
        }
    }

    fun stopPolling() { loop?.cancel(); loop = null }

    suspend fun refresh() {
        val res = try { NativeAPI.call("GET", "/rides/active?view=driver") } catch (_: Exception) { return }
        val next = if (res.present("ride")) res.o("ride") else null
        if (next == null || next.s("id") != id || next.s("status") !in listOf("accepted", "arrived", "in_progress")) {
            onEnd?.invoke(); return
        }
        val before = status; val asked = ride.o("stopRequest").s("id")
        ride = next
        // Le client demande un arrêt : un son, la demande s'affiche dans le volet.
        next.o("stopRequest").s("id").let { if (it.isNotEmpty() && it != asked) NativeSound.play("message") }
        CallCenter.inspect(next, "driver")
        if (next.s("status") != before) {
            AppLog.log("guidage : statut $before → ${next.s("status")}")
            onStatusChange?.invoke(next.s("status"))
        }
    }

    suspend fun act(action: String, body: Json = Json()) {
        AppLog.log("guidage : action $action (course $id, statut $status)")
        busy = true; error = ""
        try {
            if (action == "arrive" || action == "start") NativeLocation.pushNow()
            NativeAPI.call("POST", "/rides/$id/$action", body)
            if (action == "complete") { ReviewPrompt.noteCompletedRide(); NativeSound.play("completed") }
            if (action == "start") pin = ""
            busy = false
            refresh()
            if (action == "complete" || action == "cancel" || action == "cancel_no_show") onEnd?.invoke()
        } catch (e: Exception) {
            busy = false
            error = e.userMessage()
            AppLog.log("guidage : action $action refusée : ${e.userMessage()}", "error")
            // Action refusée : la course a sans doute déjà changé d'état côté serveur → on se recale dessus.
            refresh()
        }
    }
}

// MARK: Ouverture / fermeture du guidage

object NativeGuidance {
    var active by mutableStateOf(false)
        private set
    var model by mutableStateOf<GuidanceModel?>(null)
        private set
    /** Secondes avant le prochain point, dites par la navigation ouverte. */
    val secondsLeft: Double? get() = model?.takeIf { active && it.status != "arrived" && it.remainingSeconds > 0 }?.remainingSeconds
    /** Courses dont le chauffeur a fermé le guidage : il ne se rouvre plus tout seul (bouton « Ouvrir le guidage GPS »). */
    private val closedRides = mutableSetOf<String>()
    var onRideEnded: (() -> Unit)? = null
    internal var pendingCompletion: ((String?) -> Unit)? = null

    /** Ouvre automatiquement le guidage intégré dès qu'une course est acceptée. */
    fun autoBegin(ride: Json, attempt: Int = 0, report: (String) -> Unit = {}) {
        val id = ride.s("id")
        if (active || id.isEmpty() || closedRides.contains(id) || ride.s("status") !in listOf("accepted", "arrived", "in_progress")) return
        // Position GPS pas encore prête : on réessaie (jusqu'à ~30 s).
        if (NativeLocation.last == null) {
            NativeLocation.start(background = true)
            if (attempt < 120) AppScope.launch { delay(250); autoBegin(ride, attempt + 1, report) }
            else { StartupCover.finish(); report("Position GPS indisponible. Activez la localisation.") }
            return
        }
        begin(ride) { message -> if (message != null) report(message) }
    }

    /** Lance le guidage de la course. `completion` reçoit un message d'erreur, ou null si tout va bien. */
    fun begin(ride: Json, completion: (String?) -> Unit) {
        AppLog.log("guidage : ouverture (course ${ride.s("id")}, statut ${ride.s("status")}, déjà actif $active)")
        if (active) { completion(null); return }
        if (NativeLocation.last == null) { completion("Position GPS indisponible. Activez la localisation."); return }
        if (!MapboxNavigationApp.isSetup()) { completion("Guidage indisponible sur cet appareil."); return }
        // Petit rond pendant que la carte se prépare, jamais le logo.
        StartupCover.hold()
        StartupCover.advance(0.8f)
        val m = GuidanceModel(ride)
        m.onEnd = {
            // Course terminée ou annulée : on ne la rouvre plus automatiquement.
            closedRides.add(m.id)
            end()
            onRideEnded?.invoke()
        }
        pendingCompletion = completion
        model = m
        active = true
        m.startPolling()
    }

    fun fail(message: String) {
        AppLog.log("guidage : échec — $message", "error")
        val done = pendingCompletion; pendingCompletion = null
        model?.stopPolling()
        model = null
        active = false
        StartupCover.finish()
        done?.invoke(message)
    }

    fun started() {
        AppLog.log("guidage : écran affiché")
        StartupCover.advance(0.9f)
        // La carte termine le chargement dès qu'elle est visible ; au pire deux secondes plus tard.
        AppScope.launch { delay(2000); StartupCover.finish() }
        val done = pendingCompletion; pendingCompletion = null
        done?.invoke(null)
    }

    /** Le chauffeur ferme lui-même le guidage : pas de réouverture automatique pour cette course. */
    fun closeByUser() {
        model?.id?.let { closedRides.add(it) }
        end()
    }

    fun end() {
        if (!active) return
        AppLog.log("guidage : fermeture")
        model?.stopPolling()
        model = null
        active = false
        pendingCompletion = null
    }
}

// MARK: Moteur de navigation (Mapbox Navigation SDK)

@SuppressLint("MissingPermission")
class NavEngine(private val context: Context) {
    private val nav: MapboxNavigation? get() = if (MapboxNavigationApp.isSetup()) MapboxNavigationApp.current() else null
    var map: MapView? = null
    val locationProvider = NavigationLocationProvider()
    private var line: com.mapbox.geojson.LineString? = null
    private var routeMeters = 1.0
    private var traveled = 0.0
    private var shownTraveled = 0.0
    private var lastPaint = 0L
    private val distanceFormatter = MapboxDistanceFormatter(DistanceFormatterOptions.Builder(context).build())
    private val maneuverApi = MapboxManeuverApi(distanceFormatter)
    private val turnIcons = MapboxTurnIconsApi(TurnIconResources.defaultIconSet())
    private val speechApi = MapboxSpeechApi(context, "fr")
    private val voice = MapboxVoiceInstructionsPlayer(context, "fr")
    private var requestId: Long? = null
    private var model: GuidanceModel? = null
    private var mutedForBackground = false
    private var registered = false
    var hasRoute = false
        private set

    // Caméra pilotée : le curseur est une flèche fixe à l'écran, la carte se cale sur la position estimée.
    var ownCamera by mutableStateOf(true)
    var focusY by mutableFloatStateOf(0f)
    var bannerBottom = 0f
    var sheetTop = 0f
    private var camCenter: Point? = null
    private var camBearing = 0.0
    private var camBearingTarget = 0.0
    private var camZoom = 17.0
    private var lastFrame = 0L
    private var lastFix: com.mapbox.common.location.Location? = null
    private var lastFixAt = 0L
    private var startedAt = 0L
    var startPoint: Point? = null
    private var frame: Choreographer.FrameCallback? = null

    private val routesObserver = RoutesObserver { result ->
        val route = result.navigationRoutes.firstOrNull()?.directionsRoute
        line = route?.geometry()?.let { com.mapbox.geojson.LineString.fromPolyline(it, 6) }
        routeMeters = max(1.0, route?.distance() ?: 1.0)
        traveled = 0.0; shownTraveled = 0.0
        drawRoute()
    }

    private fun drawRoute() {
        val style = map?.mapboxMap?.style ?: return
        try { RouteInk.install(style, line); RouteInk.progress(style, shownTraveled) } catch (_: Exception) { }
    }

    private val progressObserver = RouteProgressObserver { progress: RouteProgress ->
        routeMeters = max(1.0, (progress.distanceTraveled + progress.distanceRemaining).toDouble())
        traveled = progress.distanceTraveled / routeMeters
        if (!ownCamera || shownTraveled > traveled + 0.02) { shownTraveled = traveled; map?.mapboxMap?.style?.let { RouteInk.progress(it, shownTraveled) } }
        val m = model ?: return@RouteProgressObserver
        m.remainingSeconds = max(0.0, progress.durationRemaining)
        m.remainingMeters = max(0.0, progress.distanceRemaining.toDouble())
        maneuverApi.getManeuvers(progress).value?.firstOrNull()?.let { maneuver ->
            m.street = frenchInstruction(maneuver.primary.text)
            m.distance = maneuver.stepDistance.distanceRemaining?.let { distanceFormatter.formatDistance(it).toString() } ?: ""
            val icon = turnIcons.generateTurnIcon(maneuver.primary.type, maneuver.primary.degrees?.toFloat(), maneuver.primary.modifier, maneuver.primary.drivingSide).value
            m.turnIcon = icon?.icon
            m.turnFlip = icon?.shouldFlipIcon ?: false
            val lanes = maneuver.laneGuidance?.allLanes.orEmpty().map { RoadLane(it.directions.ifEmpty { listOf("straight") }, it.isActive, it.activeDirection.orEmpty()) }
            // Une seule voie, ou aucune conseillée : rien à choisir.
            m.lanes = if (lanes.size > 1 && lanes.any { it.on }) lanes else emptyList()
        }
    }

    private val locationObserver = object : LocationObserver {
        override fun onNewRawLocation(rawLocation: com.mapbox.common.location.Location) {}
        override fun onNewLocationMatcherResult(locationMatcherResult: LocationMatcherResult) {
            val loc = locationMatcherResult.enhancedLocation
            locationProvider.changePosition(loc, locationMatcherResult.keyPoints)
            lastFix = loc
            lastFixAt = System.nanoTime()
            val info = locationMatcherResult.speedLimitInfo
            val limit = info.speed?.let { if (info.unit == com.mapbox.navigation.base.speed.model.SpeedUnit.MILES_PER_HOUR) (it * 1.609).roundToInt() else it } ?: 0
            model?.let {
                it.speedLimit = max(0, limit)
                // 3 km/h de marge : la vitesse du GPS varie un peu.
                it.tooFast = limit > 0 && (loc.speed ?: 0.0) * 3.6 > limit + 3
            }
        }
    }

    private val voiceCallback = { a: SpeechAnnouncement -> speechApi.clean(a) }
    private val voiceObserver = VoiceInstructionsObserver { instructions ->
        speechApi.generate(instructions) { expected ->
            expected.fold({ err -> voice.play(err.fallback, voiceCallback) }, { value -> voice.play(value.announcement, voiceCallback) })
        }
    }

    /** App en arrière-plan : le guidage continue (GPS actif) mais la voix est coupée ; au retour elle retrouve son état. */
    private val appLifecycle = object : DefaultLifecycleObserver {
        override fun onStop(owner: LifecycleOwner) { mutedForBackground = true; applyVolume() }
        override fun onStart(owner: LifecycleOwner) { mutedForBackground = false; applyVolume() }
    }

    fun attach(m: GuidanceModel) {
        model = m
        if (registered) return
        val n = nav ?: return
        registered = true
        n.registerRoutesObserver(routesObserver)
        n.registerRouteProgressObserver(progressObserver)
        n.registerLocationObserver(locationObserver)
        n.registerVoiceInstructionsObserver(voiceObserver)
        ProcessLifecycleOwner.get().lifecycle.addObserver(appLifecycle)
        applyVolume()
    }

    fun applyVolume() {
        val off = (model?.muted ?: false) || mutedForBackground
        try { voice.volume(SpeechVolume(if (off) 0f else 1f)) } catch (_: Exception) { }
        if (off) voice.clear()
    }

    /** Calcule l'itinéraire (même réglages que le site : trafic, français) puis démarre le suivi. */
    fun route(from: Point, to: Point, onResult: (String?) -> Unit) {
        val n = nav ?: run { onResult("Guidage indisponible."); return }
        requestId?.let { n.cancelRouteRequest(it) }
        val options = RouteOptions.builder()
            .applyDefaultNavigationOptions()
            .applyLanguageAndVoiceUnitOptions(context)
            .language("fr")
            .coordinatesList(listOf(from, to))
            .build()
        requestId = n.requestRoutes(options, object : NavigationRouterCallback {
            override fun onRoutesReady(routes: List<NavigationRoute>, routerOrigin: String) {
                requestId = null
                n.setNavigationRoutes(routes)
                hasRoute = routes.isNotEmpty()
                startSession()
                onResult(null)
            }
            override fun onFailure(reasons: List<RouterFailure>, routeOptions: RouteOptions) {
                requestId = null
                hasRoute = false
                startSession()
                onResult(reasons.firstOrNull()?.message ?: "Itinéraire indisponible")
            }
            override fun onCanceled(routeOptions: RouteOptions, routerOrigin: String) { requestId = null }
        })
    }

    private fun startSession() {
        val n = nav ?: return
        if (!NativeLocation.hasPermission()) return
        // Pas de notification de manœuvre en arrière-plan : le service de position de l'app garde le GPS actif.
        try { n.startTripSession(false) } catch (_: Exception) { }
    }

    fun setupMap(map: MapView) {
        this.map = map
        map.location.setLocationProvider(locationProvider)
        map.location.updateSettings {
            enabled = !ownCamera
            puckBearingEnabled = true
            puckBearing = PuckBearing.COURSE
            locationPuck = LocationPuck2D(topImage = ImageHolder.from(MapImages.arrow), bearingImage = ImageHolder.from(MapImages.arrow))
        }
        map.gestures.updateSettings { pitchEnabled = false }
        map.gestures.addOnMoveListener(object : OnMoveListener {
            override fun onMoveBegin(detector: com.mapbox.android.gestures.MoveGestureDetector) {
                // Premier toucher de la carte : la caméra arrête de suivre, « Recentrer » apparaît.
                if (ownCamera) { ownCamera = false; applyPuck(); model?.userMoved = true }
            }
            override fun onMove(detector: com.mapbox.android.gestures.MoveGestureDetector) = false
            override fun onMoveEnd(detector: com.mapbox.android.gestures.MoveGestureDetector) {}
        })
        map.mapboxMap.subscribeMapLoaded { StartupCover.finish() }
        map.mapboxMap.subscribeStyleLoaded { drawRoute() }
        startCamera()
    }

    private fun applyPuck() {
        map?.location?.updateSettings { enabled = !ownCamera }
    }

    fun recenter() {
        ownCamera = true
        camCenter = null
        applyPuck()
        model?.userMoved = false
    }

    private fun startCamera() {
        stopCamera()
        startedAt = System.nanoTime()
        lastFrame = 0L
        val cb = object : Choreographer.FrameCallback {
            override fun doFrame(frameTimeNanos: Long) {
                drive(frameTimeNanos)
                if (frame === this) Choreographer.getInstance().postFrameCallback(this)
            }
        }
        frame = cb
        Choreographer.getInstance().postFrameCallback(cb)
    }

    private fun stopCamera() {
        frame?.let { Choreographer.getInstance().removeFrameCallback(it) }
        frame = null
    }

    /**
     * Chaque image : la caméra se cale sur la position (avancée selon la vitesse entre deux mises à jour GPS),
     * le cap suit la route, et le curseur reste au même point de l'écran (72 % de la zone visible).
     */
    private fun drive(now: Long) {
        val map = this.map ?: return
        if (!ownCamera || sheetTop <= 0f) return
        val dt = if (lastFrame == 0L) 1.0 / 60 else min(0.1, (now - lastFrame) / 1e9)
        lastFrame = now
        val fix = lastFix
        val speed: Double
        val target: Point
        if (fix == null) {
            // Sans position du SDK après 4 s : position du téléphone.
            val here = NativeLocation.last
            val p = startPoint ?: here?.let { Point.fromLngLat(it.longitude, it.latitude) } ?: return
            if ((now - startedAt) / 1e9 > 4 && here != null) {
                camBearingTarget = if (here.hasBearing()) here.bearing.toDouble() else camBearingTarget
            }
            target = p; speed = 0.0
        } else {
            var lat = fix.latitude; var lon = fix.longitude
            speed = max(0.0, fix.speed ?: 0.0)
            fix.bearing?.let { if (it >= 0) camBearingTarget = it }
            val elapsed = min(1.2, (now - lastFixAt) / 1e9)
            if (speed > 0.8) {
                val d = speed * elapsed
                val rad = camBearingTarget * PI / 180
                lat += d * cos(rad) / 111_320
                lon += d * sin(rad) / (111_320 * max(0.2, cos(lat * PI / 180)))
            }
            target = Point.fromLngLat(lon, lat)
        }
        val current = camCenter
        if (current == null) camBearing = camBearingTarget
        camCenter = if (current != null) {
            val k = 1 - exp(-dt / 0.12)
            Point.fromLngLat(current.longitude() + (target.longitude() - current.longitude()) * k, current.latitude() + (target.latitude() - current.latitude()) * k)
        } else target
        // Cap : on tourne vers le cap de la route par le plus court chemin.
        var diff = camBearingTarget - camBearing
        while (diff > 180) diff -= 360
        while (diff < -180) diff += 360
        camBearing += diff * (1 - exp(-dt / 0.25))
        camBearing = ((camBearing % 360) + 360) % 360
        // Zoom : plus large quand on roule vite, stable sinon.
        val kmh = speed * 3.6
        val zoomTarget = 17.4 - min(1.4, max(0.0, (kmh - 20) / 60) * 1.4)
        camZoom += (zoomTarget - camZoom) * (1 - exp(-dt / 1.2))
        val height = map.height.toFloat()
        if (height <= 0) return
        val targetY = bannerBottom + 0.72f * max(0f, sheetTop - bannerBottom)
        focusY = if (focusY == 0f) targetY else focusY + ((targetY - focusY) * (1 - exp(-dt / 0.2))).toFloat()
        var top = 0.0; var bottom = 0.0
        if (focusY >= height / 2) top = (2 * focusY - height).toDouble() else bottom = (height - 2 * focusY).toDouble()
        val density = map.resources.displayMetrics.density
        map.mapboxMap.setCamera(
            CameraOptions.Builder().center(camCenter).padding(EdgeInsets(top / density, 0.0, bottom / density, 0.0))
                .zoom(camZoom).bearing(camBearing).pitch(45.0).build()
        )
        // La ligne raccourcit en continu derrière le curseur, entre deux positions GPS.
        val estimated = min(0.99, traveled + if (speed > 0.8) speed * min(1.2, (now - lastFixAt) / 1e9) / routeMeters else 0.0)
        shownTraveled = max(shownTraveled, shownTraveled + (estimated - shownTraveled) * (1 - exp(-dt / 0.12)))
        if (now - lastPaint > 100_000_000L) { lastPaint = now; map.mapboxMap.style?.let { RouteInk.progress(it, shownTraveled) } }
    }

    fun stop() {
        val n = nav
        requestId?.let { n?.cancelRouteRequest(it) }
        requestId = null
        if (n != null) {
            n.setNavigationRoutes(emptyList())
            try { n.stopTripSession() } catch (_: Exception) { }
        }
        hasRoute = false
        lastFix = null
        camCenter = null
    }

    fun release() {
        stopCamera()
        stop()
        nav?.let {
            it.unregisterRoutesObserver(routesObserver)
            it.unregisterRouteProgressObserver(progressObserver)
            it.unregisterLocationObserver(locationObserver)
            it.unregisterVoiceInstructionsObserver(voiceObserver)
        }
        registered = false
        ProcessLifecycleOwner.get().lifecycle.removeObserver(appLifecycle)
        speechApi.cancel()
        voice.shutdown()
        maneuverApi.cancel()
        map = null
    }
}

// MARK: Écran du guidage

// Noir et blanc ; le vert (départ, espèces), le bleu (carte) et le rouge (dépôt, annuler) sont les seules couleurs.
private val sheetBg = rgb(0x000000)
private val priceColor = rgb(0xFFFFFF)
private val mainBg = rgb(0xFFFFFF)
private val mainText = rgb(0x000000)
private val surface = rgb(0x1A1A1D)
private val lineColor = rgb(0x2F2F33)
private val plain = rgb(0xFFFFFF)
private val payGreen = rgb(0x3FBF87)
private val cancelRed = rgb(0xFF5C5C)
private val soft = rgb(0xA4A9B4)

@Composable
fun GuidanceScreen(model: GuidanceModel) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val engine = remember { NavEngine(context) }
    var showChat by remember { mutableStateOf(false) }
    var confirmCancel by remember { mutableStateOf(false) }
    var detailsOpen by remember { mutableStateOf(false) }
    var pinOpen by remember { mutableStateOf(false) }
    var profileOpen by remember { mutableStateOf(false) }
    var safetyOpen by remember { mutableStateOf(false) }
    var waybillOpen by remember { mutableStateOf(false) }
    var confirmNoShow by remember { mutableStateOf(false) }
    var confirmFinish by remember { mutableStateOf(false) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { delay(1000); now = System.currentTimeMillis() } }

    var missingApp by remember { mutableStateOf("") }
    fun target(): Json = rideTarget(model.ride)

    // Bouton retour d'Android : ferme le guidage (il se rouvre avec « Ouvrir le guidage GPS »).
    androidx.activity.compose.BackHandler(true) { NativeGuidance.closeByUser() }
    DisposableEffect(Unit) {
        engine.attach(model)
        Host.keepAwake(true)
        onDispose { engine.release() }
    }

    // Itinéraire : vers le passager, puis vers la destination une fois la course démarrée.
    val routeKey = if (model.status != "in_progress") "p" else (stopHere(model.ride) ?: stopNext(model.ride))?.let { "s${it.i("index")}" } ?: "d"
    LaunchedEffect(routeKey) {
        val here = NativeLocation.last ?: run { NativeGuidance.fail("Position GPS indisponible. Activez la localisation."); return@LaunchedEffect }
        val t = target()
        if (!t.present("lat") || !t.present("lng")) { NativeGuidance.fail("Adresse de la course introuvable."); return@LaunchedEffect }
        val from = Point.fromLngLat(here.longitude, here.latitude)
        val to = Point.fromLngLat(t.d("lng"), t.d("lat"))
        engine.startPoint = from
        val near = (NativeLocation.distance(t.d("lat"), t.d("lng")) ?: 1000.0) < 60
        var attempt = 0
        while (true) {
            var result: String? = "…"
            engine.stop()
            engine.route(from, to) { result = it }
            while (result == "…") delay(100)
            val error = result
            if (error == null || near) { NativeGuidance.started(); break }
            AppLog.log("guidage : itinéraire refusé — $error", "error")
            if (routeKey == "p" && attempt == 0) { NativeGuidance.fail("Guidage impossible : $error"); break }
            // Après le PIN : on retente au lieu de laisser un écran vide.
            attempt++
            if (attempt > 5) { NativeGuidance.started(); break }
            delay(800)
        }
    }
    LaunchedEffect(model.muted) { engine.applyVolume() }

    Box(Modifier.fillMaxSize().background(rgb(0x08090C)).blockTouches()) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                val here = NativeLocation.last
                newMapView(ctx, here?.latitude ?: STRASBOURG_LAT, here?.longitude ?: STRASBOURG_LNG, 17.0).also { engine.setupMap(it) }
            },
        )
        // Flèche blanche dans son rond noir, fixe à l'écran pendant que la caméra suit.
        if (engine.ownCamera && engine.focusY > 0f) {
            val px = with(density) { 48.dp.roundToPx() }
            Image(
                MapImages.arrow.asImageBitmap(), null,
                modifier = Modifier.size(48.dp).align(Alignment.TopCenter).offset { IntOffset(0, (engine.focusY - px / 2f).roundToInt()) },
            )
        }
        // Étape suivante ou demande du client : le volet revient tout seul.
        LaunchedEffect(model.status, model.ride.o("stopRequest").s("id")) { if (model.userMoved) engine.recenter() }
        // Carte déplacée au doigt : tout s'écarte sauf la consigne, et « Recentrer » apparaît en bas.
        val away by androidx.compose.animation.core.animateFloatAsState(if (model.userMoved) 1f else 0f, androidx.compose.animation.core.tween(280), label = "carte libre")
        Column(Modifier.fillMaxSize()) {
            GuidanceBanner(model, Modifier.onGloballyPositioned { engine.bannerBottom = it.positionInRoot().y + it.size.height }, onChat = { showChat = true }, onProfile = { profileOpen = true })
            // Son : en haut à droite, sous le bandeau. Il ne bouge plus avec le volet.
            Column(Modifier.align(Alignment.End).offset(x = 120.dp * away).padding(end = 12.dp, top = 14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                RoundNavButton(if (model.muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp, "Son du guidage") {
                    model.muted = !model.muted
                    Prefs.setBool("sd-native-guidance-muted", model.muted)
                }
            }
            Spacer(Modifier.weight(1f))
            // Juste au-dessus du volet : la limitation à gauche, l'application GPS à droite.
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            if (model.speedLimit > 0) Box(Modifier.offset(x = (-140).dp * away)) { SpeedLimitTab(model.speedLimit, model.tooFast) }
            Spacer(Modifier.weight(1f))
            // L'application GPS choisie dans Préférences, de l'acceptation à la fin de la course.
            NavApp.chosen?.let { app ->
                Box(Modifier.offset(x = 120.dp * away).padding(end = 14.dp, bottom = 8.dp).clip(RoundedCornerShape(11.dp)).clickable {
                    if (!app.open(target())) missingApp = app.title
                }) { NavAppIcon(app) }
            }
            }
            GuidanceSheet(
                model, now, detailsOpen,
                Modifier.offset(y = 800.dp * away).onGloballyPositioned { if (away == 0f) engine.sheetTop = it.positionInRoot().y },
                toggleDetails = { detailsOpen = !detailsOpen },
                onSafety = { safetyOpen = true },
                onWaybill = { waybillOpen = true },
                onNoShow = { confirmNoShow = true },
                onMain = {
                    when (model.status) {
                        "accepted" -> scope.launch { model.act("arrive") }
                        "arrived" -> { model.pin = ""; pinOpen = true }
                        else -> {
                            val here = stopHere(model.ride); val next = stopNext(model.ride)
                            if (here != null) scope.launch { model.act("stop", json("action" to "leave", "index" to here.i("index"))) }
                            else if (next != null) scope.launch { model.act("stop", json("action" to "arrive", "index" to next.i("index"))) }
                            else confirmFinish = true
                        }
                    }
                },
                onFinish = { confirmFinish = true },
                onCancel = { confirmCancel = true },
            )
        }
        if (model.userMoved) Row(
            Modifier.align(Alignment.BottomCenter).padding(bottom = 66.dp).height(54.dp).clip(CircleShape).background(Color.White)
                .clickable { engine.recenter() }.padding(horizontal = 20.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
        ) {
            Icon(Icons.Filled.Navigation, null, tint = Color.Black, modifier = Modifier.size(22.dp))
            Text("Recentrer", style = txt(17f, FontWeight.Medium, Color.Black))
        }
    }

    if (missingApp.isNotEmpty()) ConfirmDialog("$missingApp ne s’ouvre pas", "Vérifiez que l’application est installée sur ce téléphone, ou choisissez-en une autre dans Préférences de course.", "Compris", cancel = "Fermer", destructive = false, onConfirm = { missingApp = "" }, onDismiss = { missingApp = "" })
    if (showChat) ChatSheet(model.id, "driver") { showChat = false }
    if (pinOpen) PinSheet(model) { pinOpen = false }
    if (profileOpen) RiderProfileSheet(model) { profileOpen = false }
    if (safetyOpen) SafetySheet(model) { safetyOpen = false }
    if (waybillOpen) WaybillSheet { waybillOpen = false }
    if (confirmFinish) FinishSheet(model) { confirmFinish = false }
    if (confirmCancel) ConfirmDialog(
        "Annuler cette course ?", "Le passager sera prévenu et la course relancée.", "Annuler la course", cancel = "Retour",
        onConfirm = { scope.launch { model.act("cancel", json("reason" to "Annulation par le chauffeur")) } },
        onDismiss = { confirmCancel = false },
    )
    if (confirmNoShow) ConfirmDialog(
        "Le passager ne s'est pas présenté ?", "La course sera annulée et la compensation prévue vous sera attribuée.",
        "Annuler et recevoir la compensation", cancel = "Retour",
        onConfirm = { scope.launch { model.act("cancel_no_show", json("reason" to "rider_no_show")) } },
        onDismiss = { confirmNoShow = false },
    )
}

/** Le module GPS répond parfois en anglais, et ses phrases d'arrivée sont trop longues pour le bandeau. */
fun frenchInstruction(text: String): String {
    val t = text.trim().lowercase()
    val arrival = t.contains("destination") && listOf("your destination", "you ", "votre destination", "vous ").any { t.startsWith(it) }
    if (!arrival && !t.startsWith("you have arrived") && !t.startsWith("you will arrive")) return text
    return when {
        t.contains("left") || t.contains("gauche") -> "Destination à gauche"
        t.contains("right") || t.contains("droite") -> "Destination à droite"
        t.contains("will") || t.contains("arriverez") -> "Arrivée à destination"
        else -> "Vous êtes arrivé"
    }
}

/** Limitation de vitesse : languette noire collée au bord gauche ; l'écriture passe au rouge des panneaux quand on roule trop vite. */
@Composable
private fun SpeedLimitTab(limit: Int, tooFast: Boolean) {
    val shape = RoundedCornerShape(topEnd = 26.dp, bottomEnd = 26.dp)
    val number by androidx.compose.animation.animateColorAsState(if (tooFast) rgb(0xE8112D) else Color.White, label = "limitation")
    val unit by androidx.compose.animation.animateColorAsState(if (tooFast) rgb(0xE8112D) else rgb(0xA4A9B4), label = "unité")
    Column(
        Modifier.padding(bottom = 8.dp).offset(x = (-2).dp).clip(shape).background(Color.Black).border(1.5.dp, rgb(0x2F2F33), shape)
            .widthIn(min = 62.dp).height(52.dp).padding(start = 9.dp, end = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Text("$limit", style = txt(24f, FontWeight.Black, number).copy(lineHeight = 25.sp))
        Text("km/h", style = txt(12f, FontWeight.Bold, unit).copy(lineHeight = 13.sp))
    }
}

@Composable
private fun RoundNavButton(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, highlight: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.size(49.dp).clip(CircleShape).background(rgb(0x000000)).border(1.5.dp, if (highlight) priceColor else rgb(0x2F2F33), CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, label, tint = Color.White, modifier = Modifier.size(22.dp)) }
}

private fun stageOf(status: String) = when (status) {
    "arrived" -> "Arrivé chez le passager"
    "in_progress" -> "Course en cours"
    else -> "En route vers le passager"
}

@Composable
private fun RiderAvatar(model: GuidanceModel, size: androidx.compose.ui.unit.Dp) {
    val rider = model.ride.o("rider")
    val initial = rider.s("name", "Passager").trim().take(1).uppercase()
    Box(Modifier.size(size).clip(CircleShape).background(rgb(0x1A1A1D)).border(1.5.dp, rgb(0x2F2F33), CircleShape), contentAlignment = Alignment.Center) {
        Text(initial.ifEmpty { "?" }, style = txt(size.value * 0.42f, FontWeight.Bold, Color.White))
        if (rider.s("avatar").isNotEmpty()) RemoteImage(rider.s("avatar"), Modifier.fillMaxSize(), crop = true)
    }
}

/** Bandeau de manœuvre (en haut) : pictogramme, rue, distance, chat, passager. */
@Composable
private fun GuidanceBanner(model: GuidanceModel, modifier: Modifier, onChat: () -> Unit, onProfile: () -> Unit) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(bottomStart = 26.dp, bottomEnd = 26.dp)).background(sheetBg)
            .windowInsetsPadding(WindowInsets.statusBars).animateContentSize().padding(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 14.dp),
    ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        val icon = model.turnIcon
        if (icon != null) {
            Image(painterResource(icon), null, colorFilter = ColorFilter.tint(Color.White), modifier = Modifier.size(40.dp).scale(if (model.turnFlip) -1f else 1f, 1f))
        } else {
            Icon(Icons.Filled.Navigation, null, tint = Color.White, modifier = Modifier.size(34.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(model.street.ifEmpty { stageOf(model.status) }, style = txt(20f, FontWeight.Black, Color.White).copy(lineHeight = 23.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (model.distance.isNotEmpty()) Text(model.distance, style = txt(17f, FontWeight.Black, priceColor))
        }
        Box(Modifier.size(46.dp).clip(CircleShape).background(rgb(0x1A1A1D)).border(1.5.dp, rgb(0x2F2F33), CircleShape).clickable(onClick = onChat), contentAlignment = Alignment.Center) {
            Icon(Icons.AutoMirrored.Outlined.Chat, "Chat avec le passager", tint = Color.White, modifier = Modifier.size(21.dp))
        }
        Box(Modifier.clip(CircleShape).clickable(onClick = onProfile)) { RiderAvatar(model, 46.dp) }
    }
    if (model.lanes.isNotEmpty()) {
        Box(Modifier.padding(vertical = 12.dp).fillMaxWidth().height(1.dp).background(rgb(0x26262A)))
        LaneRow(model.lanes)
    }
    }
}

/** Voies à prendre : en blanc, la bonne direction ; en gris, les autres. */
@Composable
private fun LaneRow(lanes: List<RoadLane>) = Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(if (lanes.size > 5) 12.dp else 26.dp, Alignment.CenterHorizontally)) {
    lanes.forEach { lane ->
        val go = if (!lane.on) "" else lane.go.ifEmpty { lane.ways.first() }
        val shift = if (lane.ways.size > 1) 0 else if ("right" in lane.ways[0]) -5 else if ("left" in lane.ways[0]) 5 else 0
        androidx.compose.foundation.Canvas(Modifier.offset(x = shift.dp).size(29.dp, 36.dp)) {
            fun arrow(way: String, on: Boolean) = withTransform({ scale(size.width / 24f * (if ("left" in way) -1f else 1f), size.height / 30f, androidx.compose.ui.geometry.Offset.Zero) }) {
                translate(left = if ("left" in way) -24f else 0f) {
                    drawPath(lanePath(way, lane.ways.size > 1), if (on) Color.White else rgb(0x5C5F66), style = androidx.compose.ui.graphics.drawscope.Stroke(if (on) 3.5f else 3f))
                }
            }
            lane.ways.filter { it != go }.forEach { arrow(it, false) }
            if (go.isNotEmpty()) arrow(go, true)
        }
    }
}

/** Flèche d'une voie dans une case de 24 × 30 (les « left » sont le miroir des « right »). Voie à plusieurs directions : le virage part plus bas et plus loin. */
private fun lanePath(way: String, shared: Boolean) = androidx.compose.ui.graphics.vector.PathParser().parsePathString(
    when (way) {
        "right", "left" -> if (shared) "M12 28V24Q12 19 17 19H24M20 14L25 19L20 24" else "M12 28V17Q12 12 17 12H21M16.5 6.5L22 12L16.5 17.5"
        "slight right", "slight left" -> if (shared) "M12 28V24Q12 22 14 20L22 12.5M16 12H23V19" else "M12 28V18Q12 15 14 13L20 7M13 6H21V14"
        "sharp right", "sharp left" -> "M12 28V11Q12 7 15 10L20.5 16M21 9V16.5H13.5"
        "uturn" -> "M17 28V11C17 4.5 7 4.5 7 11V18M2 13.5L7 18.5L12 13.5"
        else -> "M12 28V4.5M6 10L12 4L18 10"
    }
).toPath()

/** Carré à droite des adresses, dans le volet ouvert. */
@Composable
private fun SideTile(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, onClick: () -> Unit) = Column(
    Modifier.fillMaxWidth().heightIn(min = 60.dp).clip(RoundedCornerShape(16.dp)).background(surface).border(1.dp, lineColor, RoundedCornerShape(16.dp)).clickable(onClick = onClick).padding(vertical = 7.dp),
    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
) {
    Icon(icon, null, tint = plain, modifier = Modifier.size(21.dp))
    Text(title, style = txt(11f, FontWeight.Bold, plain).copy(lineHeight = 13.sp), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
}

/** Demande d'arrêt : l'adresse, ce que ça rapporte, et deux réponses. */
@Composable
private fun StopRequestCard(model: GuidanceModel, request: Json) {
    val scope = rememberCoroutineScope()
    fun answer(action: String) { scope.launch { model.act("stop", json("action" to action, "id" to request.s("id"))) } }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(surface).border(1.dp, lineColor, RoundedCornerShape(18.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f)) {
                Text("Le client demande un arrêt", style = txt(13f, color = soft))
                Text(request.s("address"), style = txt(16f, FontWeight.Bold, Color.White), maxLines = 2)
            }
            Column(horizontalAlignment = Alignment.End) {
                Text("+${euro(request.d("gain"))}", style = txt(18f, FontWeight.Black, Color.White), maxLines = 1)
                Text("+${max(1, request.i("minutes"))} min", style = txt(13f, color = soft))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            for ((label, action, yes) in listOf(Triple("Refuser", "decline", false), Triple("Accepter", "accept", true))) Box(
                Modifier.weight(1f).height(48.dp).clip(RoundedCornerShape(14.dp)).background(if (yes) mainBg else sheetBg)
                    .border(1.dp, if (yes) mainBg else lineColor, RoundedCornerShape(14.dp)).clickable(enabled = !model.busy) { answer(action) },
                contentAlignment = Alignment.Center,
            ) { Text(label, style = txt(16f, FontWeight.Bold, if (yes) mainText else cancelRed)) }
        }
    }
}

/** Volet du bas (comme sur le site). */
@Composable
private fun GuidanceSheet(
    model: GuidanceModel, now: Long, detailsOpen: Boolean, modifier: Modifier,
    toggleDetails: () -> Unit, onSafety: () -> Unit, onWaybill: () -> Unit, onNoShow: () -> Unit, onMain: () -> Unit, onFinish: () -> Unit, onCancel: () -> Unit,
) {
    val here = stopHere(model.ride).takeIf { model.status == "in_progress" }
    val ahead = stopNext(model.ride).takeIf { model.status == "in_progress" }
    val cash = model.ride.o("payment").s("method") == "cash"
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp)).background(sheetBg)
            .border(1.dp, Color.White.copy(alpha = 0.06f), RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp))
            .windowInsetsPadding(WindowInsets.navigationBars).padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f)) {
                if (model.status != "arrived" && here == null && model.remainingSeconds > 0) {
                    Text(durationText(model.remainingSeconds), style = txt(30f, FontWeight.Black, Color.White), maxLines = 1)
                    Text("${kmLabel(model.remainingMeters)} · ${formatDate(Date(now + (model.remainingSeconds * 1000).toLong()), "HH:mm")}", style = txt(15f, color = soft))
                } else {
                    Text(if (here != null) "À l’arrêt" else if (ahead != null) "Vers l’arrêt" else stageOf(model.status), style = txt(17f, FontWeight.Bold, Color.White), maxLines = 1)
                }
            }
            Text(euro(model.ride.o("fare").d("driverEarnings")), style = txt(24f, FontWeight.Black, priceColor), maxLines = 1)
            Icon(if (cash) Icons.Filled.Payments else Icons.Filled.CreditCard, if (cash) "Paiement en espèces" else "Paiement par carte", tint = Theme.payment(cash), modifier = Modifier.size(22.dp))
            Box(Modifier.size(42.dp).clip(CircleShape).background(surface).border(1.dp, lineColor, CircleShape).clickable(onClick = toggleDetails), contentAlignment = Alignment.Center) {
                Icon(if (detailsOpen) Icons.Filled.KeyboardArrowDown else Icons.Filled.KeyboardArrowUp, "Détails", tint = plain)
            }
        }
        // Adresses cachées : elles n'apparaissent qu'en ouvrant le volet (flèche), avec la feuille de route et Sécurité.
        if (detailsOpen) {
            Row(Modifier.height(IntrinsicSize.Min).padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    AddressDetail(Icons.Filled.Circle, payGreen, "Prise en charge", model.ride.o("pickup").s("address", "Non renseignée"), 10)
                    for (stop in model.ride.a("stops")) AddressDetail(if (stop.present("leftAt")) Icons.Filled.Check else Icons.Filled.Place, Color.White, "Arrêt", stop.s("address"), 14)
                    AddressDetail(Icons.Filled.Flag, cancelRed, "Dépôt", model.ride.o("dropoff").s("address", "Non renseignée"), 14)
                }
                Column(Modifier.width(76.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SideTile(Lucide.FileText, "Feuille\nde route", onWaybill)
                    SideTile(Icons.Outlined.VerifiedUser, "Sécurité", onSafety)
                }
            }
        }
        if (model.status == "arrived") {
            val arrivedAt = parseIso(model.ride.s("arrived_at").ifEmpty { model.ride.s("arrivedAt") })
            val elapsed = max(0, ((now - (arrivedAt?.time ?: now)) / 1000).toInt())
            WaitingBars(elapsed, Theme.payment(cash))
            if (elapsed >= 420) {
                Box(
                    Modifier.fillMaxWidth().height(50.dp).clip(RoundedCornerShape(16.dp)).background(rgb(0x1A1A1D)).border(1.5.dp, rgb(0x2F2F33), RoundedCornerShape(16.dp))
                        .clickable(enabled = !model.busy, onClick = onNoShow),
                    contentAlignment = Alignment.Center,
                ) { Text("Annuler et recevoir la compensation", style = txt(16f, FontWeight.Bold, Color.White), maxLines = 1) }
            }
        }
        // À l'arrêt du client : trois minutes offertes, puis l'attente est payée comme au départ.
        if (here != null) WaitingBars(max(0, ((now - (parseIso(here.s("arrivedAt"))?.time ?: now)) / 1000).toInt()), Theme.payment(cash), 180, "Arrêt en cours")
        if (model.ride.present("stopRequest")) StopRequestCard(model, model.ride.o("stopRequest"))
        ErrorText(model.error)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            val (title, icon) = if (here != null) "Repartir" to Icons.AutoMirrored.Filled.ArrowForward else if (ahead != null) "Arrivé à l’arrêt" to Icons.Filled.Place else when (model.status) {
                "accepted" -> "Je suis arrivé" to Icons.Outlined.OutlinedFlag
                "arrived" -> "Saisir le PIN pour démarrer" to Icons.Filled.Key
                else -> "Terminer la course" to Icons.Outlined.CheckCircle
            }
            Row(
                Modifier.weight(1f).height(54.dp).clip(RoundedCornerShape(16.dp)).background(mainBg)
                    .clickable(enabled = !model.busy, onClick = onMain).padding(horizontal = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
            ) {
                if (model.busy) Spinner(mainText, 18.dp) else Icon(icon, null, tint = mainText, modifier = Modifier.size(18.dp))
                Text(title, style = txt(17f, FontWeight.Bold, mainText), maxLines = 1)
            }
            // Un arrêt reste à faire : terminer plus tôt reste possible, en petit.
            if (here != null || ahead != null) Box(
                Modifier.size(54.dp).clip(CircleShape).background(surface).border(1.dp, lineColor, CircleShape).clickable(enabled = !model.busy, onClick = onFinish),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.Filled.Flag, "Terminer la course", tint = plain) }
            // Pause et annulation : seulement avant que le client soit à bord.
            if (model.status != "in_progress") {
                RidePauseControl(model.id)
                Box(
                    Modifier.size(54.dp).clip(CircleShape).background(surface).border(1.dp, lineColor, CircleShape).clickable(enabled = !model.busy, onClick = onCancel),
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Filled.Close, "Annuler la course", tint = cancelRed) }
            }
        }
    }
}

private fun durationText(s: Double): String {
    val sec = s.roundToInt()
    if (sec < 60) return "${max(sec, 1)} sec"
    val m = (s / 60).roundToInt()
    if (m < 60) return "$m min"
    return "${m / 60} h ${String.format(java.util.Locale.FRANCE, "%02d", m % 60)}"
}

@Composable
private fun AddressDetail(icon: androidx.compose.ui.graphics.vector.ImageVector, tint: Color, title: String, value: String, iconSize: Int) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.width(16.dp).padding(top = 4.dp), contentAlignment = Alignment.TopCenter) { Icon(icon, null, tint = tint, modifier = Modifier.size(iconSize.dp)) }
        Column {
            Text(title, style = txt(12f, color = soft))
            Text(value, style = txt(15f, color = Color.White))
        }
    }
}

/** Attente chez le passager : 2 min gratuites (blanc) · 5 min payantes puis délai terminé (couleur du paiement). */
@Composable
private fun WaitingBars(elapsed: Int, pay: Color, free: Int = 120, waiting: String = "Attente du passager") {
    val paid = 300
    val p1 = min(1f, elapsed / free.toFloat())
    val p2 = min(1f, max(0f, (elapsed - free) / paid.toFloat()))
    val p3 = if (elapsed >= free + paid) 1f else 0f
    val label = if (elapsed >= free + paid) "Attente terminée" else if (elapsed >= free) "Attente payante" else waiting
    Column(Modifier.padding(vertical = 2.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row {
            Text(label, style = txt(16f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f))
            Text(String.format(java.util.Locale.FRANCE, "%02d:%02d", elapsed / 60, elapsed % 60), style = txt(20f, FontWeight.Medium, Color.White).copy(fontFamily = FontFamily.Monospace))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for ((p, c) in listOf(p1 to rgb(0xFFFFFF), p2 to pay, p3 to pay)) {
                Box(Modifier.weight(1f).height(5.dp).clip(CircleShape).background(rgb(0x393B42))) {
                    Box(Modifier.fillMaxHeight().fillMaxWidth(p).clip(CircleShape).background(c))
                }
            }
        }
    }
}

/** Pause de 2 minutes, une seule fois par course : prévient le passager par message. */
@Composable
fun RidePauseControl(rideId: String) {
    val key = "strasdrive:ride-pause:$rideId"
    val saved = remember(rideId) { Prefs.json(key) ?: Json() }
    var startedAt by remember(rideId) { mutableStateOf(saved.d("startedAt")) }
    var stopped by remember(rideId) { mutableStateOf(saved.b("stopped")) }
    var now by remember { mutableStateOf(System.currentTimeMillis() / 1000.0) }
    LaunchedEffect(Unit) { while (true) { delay(500); now = System.currentTimeMillis() / 1000.0 } }
    val seconds = if (startedAt > 0 && !stopped) max(0, kotlin.math.ceil(startedAt + 120 - now).toInt()) else 0
    val used = startedAt > 0 && seconds == 0
    Box(
        Modifier.size(54.dp).clip(CircleShape).background(surface).border(1.dp, lineColor, CircleShape)
            .then(if (used) Modifier.scale(1f) else Modifier).clickable(enabled = !used) {
                now = System.currentTimeMillis() / 1000.0
                if (startedAt == 0.0) {
                    startedAt = now; stopped = false
                    AppScope.launch {
                        try { NativeAPI.call("POST", "/rides/$rideId/messages", json("text" to "Votre chauffeur a mis la course en pause pendant 2 minutes maximum. Il reprend ensuite la route.")) } catch (_: Exception) { }
                    }
                } else stopped = true
                Prefs.setJson(key, json("startedAt" to startedAt, "stopped" to stopped))
            },
        contentAlignment = Alignment.Center,
    ) {
        val tint = plain.copy(alpha = if (used) 0.4f else 1f)
        if (seconds > 0) Text("${seconds / 60}:${String.format(java.util.Locale.FRANCE, "%02d", seconds % 60)}", style = txt(13f, FontWeight.Bold, tint))
        else Icon(Icons.Filled.PanTool, if (used) "Pause utilisée" else "Pause de 2 minutes", tint = tint, modifier = Modifier.size(20.dp))
    }
}

@Composable
private fun PinSheet(model: GuidanceModel, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    FullSheet(onDismiss) {
        Column(Modifier.fillMaxSize().padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) { Text("PIN du passager", style = txt(20f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f)); CloseCircle(onDismiss) }
            Text("Demandez au passager son PIN à 4 chiffres.", style = txt(14f, color = soft))
            BasicTextField(
                value = model.pin, onValueChange = { v -> model.pin = v.filter { it.isDigit() }.take(4) }, singleLine = true,
                textStyle = txt(30f, FontWeight.Bold, Color.White).copy(fontFamily = FontFamily.Monospace, textAlign = TextAlign.Center),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                cursorBrush = androidx.compose.ui.graphics.SolidColor(priceColor),
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.08f)).padding(14.dp),
                decorationBox = { inner -> Box(contentAlignment = Alignment.Center) { if (model.pin.isEmpty()) Text("••••", style = txt(30f, FontWeight.Bold, soft)); inner() } },
            )
            ErrorText(model.error)
            GoldButton("Démarrer la course", enabled = !model.busy && model.pin.length == 4, loading = model.busy) {
                scope.launch {
                    model.act("start", json("pin" to model.pin))
                    if (model.error.isEmpty()) onDismiss()
                }
            }
        }
    }
}

/** Confirmation avant de terminer : on peut terminer même avant la destination prévue. */
@Composable
private fun FinishSheet(model: GuidanceModel, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { model.error = "" }
    FullSheet(onDismiss) {
        Column(Modifier.fillMaxSize().padding(22.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) { Text("Terminer cette course ?", style = txt(22f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f)); CloseCircle(onDismiss) }
            Text("Le passager est-il descendu du véhicule ? Vous pouvez terminer la course maintenant, même avant la destination prévue.", style = txt(15f, color = soft))
            ErrorText(model.error)
            Box(
                Modifier.fillMaxWidth().height(54.dp).clip(RoundedCornerShape(16.dp)).background(rgb(0x1A1A1D)).border(1.5.dp, rgb(0x2F2F33), RoundedCornerShape(16.dp))
                    .clickable(enabled = !model.busy, onClick = onDismiss),
                contentAlignment = Alignment.Center,
            ) { Text("Non, continuer la course", style = txt(17f, FontWeight.Bold, Color.White)) }
            Row(
                Modifier.fillMaxWidth().height(54.dp).clip(RoundedCornerShape(16.dp)).background(mainBg)
                    .clickable(enabled = !model.busy) { scope.launch { model.act("complete") } },
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
            ) {
                if (model.busy) Spinner(mainText, 18.dp)
                Text(if (model.busy) "Validation…" else "Oui, terminer la course", style = txt(17f, FontWeight.Bold, mainText))
            }
        }
    }
}

@Composable
private fun RiderProfileSheet(model: GuidanceModel, onDismiss: () -> Unit) {
    val rider = model.ride.o("rider")
    FullSheet(onDismiss) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Informations du passager", style = txt(18f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f))
                CloseCircle(onDismiss)
            }
            RiderAvatar(model, 92.dp)
            Text(rider.s("name", "Passager"), style = txt(22f, FontWeight.Bold, Color.White))
            Text("★ ${String.format(java.util.Locale.FRANCE, "%.2f", rider.d("rating", 5.0))}${if (rider.i("ratingCount") == 0) " · Nouveau" else ""}", style = txt(16f, FontWeight.SemiBold, priceColor))
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(sheetBg).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                val phone = rider.s("phone").trim()
                if (phone.isNotEmpty()) {
                    InfoBlock("Téléphone", phone)
                    GoldButton("Appeler", filled = false, icon = Icons.Filled.Phone) { Browser.dial(phone) }
                }
                InfoBlock("Prise en charge", model.ride.o("pickup").s("address", "Non renseignée"))
                for (stop in model.ride.a("stops")) InfoBlock("Arrêt", stop.s("address"))
                InfoBlock("Destination", model.ride.o("dropoff").s("address", "Non renseignée"))
            }
        }
    }
}

@Composable
private fun InfoBlock(title: String, value: String) {
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(title, style = txt(13f, color = soft))
        Text(value, style = txt(16f, color = Color.White))
    }
}

/** Sécurité et assistance (comme sur le site), affichée en entier et défilable. */
@Composable
private fun SafetySheet(model: GuidanceModel, onDismiss: () -> Unit) {
    var reporting by remember { mutableStateOf(false) }
    if (reporting) ConversationSheet(null, null, onClose = { reporting = false }) { }
    val r = model.ride
    val summary = listOf(
        "Mon trajet StrasDrive", "Référence : ${r.s("id")}",
        "Départ : ${r.o("pickup").s("address", "Non renseigné")}",
        "Destination : ${r.o("dropoff").s("address", "Non renseignée")}",
        "Résumé partagé à cet instant, sans suivi en direct.",
    ).joinToString("\n")
    FullSheet(onDismiss) {
        Row(Modifier.fillMaxWidth().padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Sécurité et assistance", style = txt(20f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f))
            CloseCircle(onDismiss)
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.1f)))
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Mode discret. ") }
                append("StrasDrive n’avertit pas le passager lorsque vous utilisez ces raccourcis d’urgence.")
            }, style = txt(15f, color = soft))
            Text("En cas de danger immédiat, appelez les secours. StrasDrive ne contacte pas les secours à votre place.", style = txt(15f, color = soft))
            DangerButton("Appeler la police ou la gendarmerie au 17") { Browser.dial("17") }
            DangerButton("Appeler le 112") { Browser.dial("112") }
            PlainButton("Contacter le 114 par SMS", null) { Browser.sms("114") }
            Text("Le 114 est accessible par SMS si vous ne pouvez pas parler.", style = txt(13f, color = soft))
            PlainButton("Partager le résumé du trajet", Icons.Filled.Share) { Browser.shareText(summary) }
            Text("Vous choisissez le destinataire. Le résumé contient les adresses et le véhicule, sans code PIN ni lien de suivi public.", style = txt(13f, color = soft))
            Text("Signaler un problème de sécurité", style = txt(16f, FontWeight.SemiBold, soft), textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().clickable { reporting = true }.padding(top = 6.dp))
            Text("Contacter l’assistance pour cette course", style = txt(16f, FontWeight.SemiBold, soft), textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().clickable { reporting = true }.padding(bottom = 20.dp))
        }
    }
}

@Composable
private fun DangerButton(title: String, onClick: () -> Unit) {
    Box(Modifier.fillMaxWidth().height(54.dp).clip(CircleShape).background(rgb(0xC93A3A)).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Text(title, style = txt(16f, FontWeight.Bold, Color.White), maxLines = 1)
    }
}

@Composable
private fun PlainButton(title: String, icon: androidx.compose.ui.graphics.vector.ImageVector?, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().height(54.dp).clip(RoundedCornerShape(18.dp)).background(rgb(0x1A1A1D)).border(1.5.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp)).clickable(onClick = onClick),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) Icon(icon, null, tint = Color.White, modifier = Modifier.size(18.dp))
        Text(title, style = txt(16f, FontWeight.Bold, Color.White), maxLines = 1)
    }
}
