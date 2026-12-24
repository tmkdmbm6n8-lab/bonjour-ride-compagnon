package fr.strasdrive.app.nativeui

import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Canal temps réel (Supabase Realtime, protocole Phoenix) : le serveur réveille l'appli dès qu'une
 * offre, un changement de course ou un message la concerne, comme Uber, au lieu que le téléphone
 * interroge le serveur toutes les 2,5 s. Les messages ne contiennent que des identifiants ; les
 * détails sont relus par l'API authentifiée. Sans canal (réseau, erreur), l'appli garde son rythme
 * historique de 2,5 s : rien ne se dégrade.
 */
object NativeLive {
    /** Vrai quand le canal est rejoint : l'appli peut ralentir ses vérifications. */
    @Volatile var ready = false
        private set
    private val wake = Channel<String>(Channel.CONFLATED)
    /** Appelé (fil principal) quand la voiture de la course en cours bouge. */
    var onCarMoved: ((Double, Double, Double?) -> Unit)? = null
    /** Appelé (fil principal) quand un pourboire arrive. */
    var onTip: ((Json) -> Unit)? = null
    private var socket: WebSocket? = null
    private var job: Job? = null
    private var heartbeat: Job? = null
    private var ref = 0
    private val client by lazy { Http.client.newBuilder().pingInterval(20, TimeUnit.SECONDS).build() }

    fun start() {
        if (job?.isActive == true) return
        job = AppScope.launch {
            var backoff = 2_000L
            while (isActive) {
                val opened = try { connect() } catch (e: Exception) { AppLog.log("canal temps réel : ${e.message}", "error"); false }
                if (opened) backoff = 2_000L
                // Attend la coupure avant de se reconnecter (avec délai croissant, plafonné à 60 s).
                while (isActive && socket != null) delay(1_000)
                ready = false
                delay(backoff); backoff = minOf(backoff * 2, 60_000L)
            }
        }
    }

    fun stop() {
        job?.cancel(); job = null; heartbeat?.cancel(); heartbeat = null
        socket?.close(1000, null); socket = null; ready = false
    }

    /** Attend un message du serveur ou la fin du délai ; rend le nom de l'événement reçu, ou null. */
    suspend fun waitFor(millis: Long): String? = withTimeoutOrNull(maxOf(200L, millis)) { wake.receive() }

    /** Réveil local (après une action de l'utilisateur, par exemple). */
    fun poke(event: String = "local") { wake.trySend(event) }

    private suspend fun connect(): Boolean {
        val conf = NativeAPI.call("GET", "/users/me/live").o("realtime")
        val url = conf.s("url"); val key = conf.s("key"); val topic = conf.s("topic")
        if (url.isEmpty() || key.isEmpty() || topic.isEmpty()) return false
        val ws = url.replaceFirst("https://", "wss://").trimEnd('/') + "/realtime/v1/websocket?apikey=$key&vsn=1.0.0"
        val joinRef = (++ref).toString()
        socket = client.newWebSocket(Request.Builder().url(ws).build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val config = JSONObject().put("broadcast", JSONObject().put("self", false).put("ack", false))
                    .put("presence", JSONObject().put("key", "")).put("private", false)
                webSocket.send(message("realtime:$topic", "phx_join", JSONObject().put("config", config), joinRef))
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                val m = try { JSONObject(text) } catch (_: Exception) { return }
                when (m.optString("event")) {
                    "phx_reply" -> if (m.optString("ref") == joinRef) {
                        ready = m.optJSONObject("payload")?.optString("status") == "ok"
                        AppLog.log("canal temps réel ${if (ready) "ouvert" else "refusé"}")
                        if (ready) wake.trySend("joined") else webSocket.close(1000, null)
                    }
                    "broadcast" -> {
                        val inner = m.optJSONObject("payload")
                        val event = inner?.optString("event") ?: "broadcast"
                        val p = inner?.optJSONObject("payload")
                        // Position de la voiture : la carte du client bouge sans redemander la course au serveur.
                        if (event == "loc" && p != null && p.has("lat") && p.has("lng")) {
                            val lat = p.optDouble("lat"); val lng = p.optDouble("lng")
                            val heading = if (p.has("heading") && !p.isNull("heading")) p.optDouble("heading") else null
                            Main.post { onCarMoved?.invoke(lat, lng, heading) }
                        } else {
                            if (event == "tip" && p != null) Main.post { onTip?.invoke(p) }
                            wake.trySend(event)
                        }
                    }
                    "phx_error", "phx_close" -> webSocket.close(1000, null)
                }
            }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { closed(webSocket) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { closed(webSocket) }
        })
        heartbeat?.cancel()
        heartbeat = AppScope.launch {
            while (isActive && socket != null) {
                delay(25_000)
                socket?.send(message("phoenix", "heartbeat", JSONObject(), (++ref).toString()))
            }
        }
        return true
    }

    private fun closed(webSocket: WebSocket) {
        if (socket === webSocket) { socket = null; ready = false; heartbeat?.cancel() }
    }

    private fun message(topic: String, event: String, payload: JSONObject, ref: String) =
        JSONObject().put("topic", topic).put("event", event).put("payload", payload).put("ref", ref).toString()

    /** Délai avant la prochaine vérification (mêmes règles que le site, src/lib/live-poll.js). */
    fun nextDelay(view: String, status: String?, nextAtMillis: Long?): Long {
        if (!ready) return 2_500L
        var delay = 60_000L
        // En course, la position de la voiture et chaque changement arrivent par le canal : secours seulement.
        if (status in listOf("accepted", "arrived", "in_progress")) delay = if (view == "driver") 30_000L else 20_000L
        if (nextAtMillis != null && nextAtMillis > 0) delay = minOf(delay, maxOf(500L, nextAtMillis - System.currentTimeMillis() + 300))
        return delay
    }
}

/** Date ISO renvoyée par l'API en millisecondes, ou null. */
fun isoMillis(value: String): Long? = parseIso(value)?.time
