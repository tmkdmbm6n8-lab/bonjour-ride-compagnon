package fr.strasdrive.app.nativeui

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import java.nio.ByteBuffer
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Son de l'appel (WebRTC), comme CallPeer sur l'iPhone. Toutes les adresses réseau partent en une fois avec la
 * description : un seul aller-retour par le serveur.
 */
class CallPeer(servers: List<Json>, private val onState: (PeerConnection.PeerConnectionState) -> Unit, private val onBye: () -> Unit) {
    companion object {
        private var factory: PeerConnectionFactory? = null
        private fun factory(ctx: Context): PeerConnectionFactory = factory ?: run {
            PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(ctx.applicationContext).createInitializationOptions())
            PeerConnectionFactory.builder().createPeerConnectionFactory().also { factory = it }
        }
    }

    private val source = factory(Host.app).createAudioSource(MediaConstraints())
    private val track: AudioTrack = factory(Host.app).createAudioTrack("micro", source)
    private var channel: DataChannel? = null
    private var closed = false
    private val relay: Boolean
    private val connection: PeerConnection

    init {
        val list = servers.map { s ->
            val urls = when (val value = s.opt("urls")) { is JSONArray -> (0 until value.length()).map { value.getString(it) }; else -> listOf(s.s("urls")) }
            PeerConnection.IceServer.builder(urls).apply { if (s.present("username")) { setUsername(s.s("username")); setPassword(s.s("credential")) } }.createIceServer()
        }
        relay = list.any { server -> server.urls.any { it.startsWith("turn") } }
        val config = PeerConnection.RTCConfiguration(list).apply { sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN }
        connection = factory(Host.app).createPeerConnection(config, Observer()) ?: throw NativeError("Appel impossible")
        connection.addTrack(track, listOf("appel"))
    }

    suspend fun offer(): String {
        channel = connection.createDataChannel("fin", DataChannel.Init()).also { listen(it) }
        return local(describe { connection.createOffer(it, MediaConstraints()) }, 50)
    }

    suspend fun answer(offer: String): String {
        apply { connection.setRemoteDescription(it, SessionDescription(SessionDescription.Type.OFFER, offer)) }
        return local(describe { connection.createAnswer(it, MediaConstraints()) }, 30)
    }

    suspend fun accept(answer: String) = apply { connection.setRemoteDescription(it, SessionDescription(SessionDescription.Type.ANSWER, answer)) }

    private suspend fun local(sdp: SessionDescription, tenths: Int): String {
        apply { connection.setLocalDescription(it, sdp) }
        // On part dès que l'adresse utile est là : relais s'il existe, sinon adresse publique.
        for (i in 0 until tenths) {
            if (closed) throw NativeError("Appel terminé")
            if (connection.iceGatheringState() == PeerConnection.IceGatheringState.COMPLETE) break
            if (i >= 3 && connection.localDescription?.description?.contains(if (relay) " typ relay" else " typ srflx") == true) { delay(150); break }
            delay(100)
        }
        if (closed) throw NativeError("Appel terminé")
        return connection.localDescription?.description ?: sdp.description
    }

    fun mute(on: Boolean) { if (!closed) track.setEnabled(!on) }

    fun bye() {
        val c = channel ?: return
        try { if (c.state() == DataChannel.State.OPEN) c.send(DataChannel.Buffer(ByteBuffer.wrap("bye".toByteArray()), false)) } catch (_: Exception) { }
    }

    fun close() {
        if (closed) return
        closed = true
        // Hors de l'écran : la fermeture attend la fin des échanges en cours.
        AppScope.launch(Dispatchers.Default) {
            try { channel?.unregisterObserver(); channel?.dispose() } catch (_: Exception) { }
            try { connection.dispose() } catch (_: Exception) { }
            try { source.dispose() } catch (_: Exception) { }
        }
    }

    private suspend fun describe(run: (SdpObserver) -> Unit): SessionDescription = suspendCancellableCoroutine { done ->
        run(object : Sdp() {
            override fun onCreateSuccess(sdp: SessionDescription) { if (done.isActive) done.resume(sdp) }
            override fun onCreateFailure(error: String?) { if (done.isActive) done.resumeWithException(NativeError("Appel impossible")) }
        })
    }

    private suspend fun apply(run: (SdpObserver) -> Unit): Unit = suspendCancellableCoroutine { done ->
        run(object : Sdp() {
            override fun onSetSuccess() { if (done.isActive) done.resume(Unit) }
            override fun onSetFailure(error: String?) { if (done.isActive) done.resumeWithException(NativeError("Appel impossible")) }
        })
    }

    private fun listen(c: DataChannel) {
        c.registerObserver(object : DataChannel.Observer {
            override fun onBufferedAmountChange(previous: Long) {}
            override fun onStateChange() {}
            override fun onMessage(buffer: DataChannel.Buffer) {
                val bytes = ByteArray(buffer.data.remaining()); buffer.data.get(bytes)
                if (String(bytes) == "bye") AppScope.launch(Dispatchers.Main) { if (!closed) onBye() }
            }
        })
    }

    private open class Sdp : SdpObserver {
        override fun onCreateSuccess(sdp: SessionDescription) {}
        override fun onCreateFailure(error: String?) {}
        override fun onSetSuccess() {}
        override fun onSetFailure(error: String?) {}
    }

    private inner class Observer : PeerConnection.Observer {
        override fun onConnectionChange(state: PeerConnection.PeerConnectionState) { AppScope.launch(Dispatchers.Main) { if (!closed) onState(state) } }
        override fun onDataChannel(c: DataChannel) { channel = c; listen(c) }
        override fun onSignalingChange(state: PeerConnection.SignalingState?) {}
        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {}
        override fun onIceConnectionReceivingChange(receiving: Boolean) {}
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {}
        override fun onIceCandidate(candidate: IceCandidate?) {}
        override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
        override fun onAddStream(stream: MediaStream?) {}
        override fun onRemoveStream(stream: MediaStream?) {}
        override fun onRenegotiationNeeded() {}
    }
}
