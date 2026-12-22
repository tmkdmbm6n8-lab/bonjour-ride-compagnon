package fr.strasdrive.app.nativeui

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.media.AudioManager
import android.net.Uri
import android.view.Gravity
import android.view.Window
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Appel vocal pendant la course : panneau au-dessus de l'écran, qui reste utilisable dessous.
 * La page /call.html du site gère le son ; l'app fait les requêtes à sa place : elle ne reçoit jamais le jeton.
 */
@SuppressLint("StaticFieldLeak")
object CallCenter {
    var active by mutableStateOf(false)
        private set
    private var dialog: Dialog? = null
    private var web: WebView? = null
    private var rideId = ""
    private val seen = mutableSetOf<String>()

    /** À chaque mise à jour de la course : un appel entrant arrive comme dernier message. */
    fun inspect(ride: Json, me: String) {
        val last = ride.a("messages").lastOrNull() ?: return
        if (last.s("type") != "call" || last.s("from") == me) return
        val call = last.s("id"); val id = ride.s("id")
        if (call.isEmpty() || !seen.add(call)) return
        AppScope.launch(Dispatchers.Main) {
            val state = try { NativeAPI.call("POST", "/rides/$id/call", json("action" to "state", "callId" to call)) } catch (_: Exception) { return@launch }
            if (state.s("status") == "ringing") open(id, me, call)
        }
    }

    fun start(ride: String, me: String) = open(ride, me, null)

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(ride: String, me: String, call: String?) {
        val act = Host.activity ?: return
        if (active || act.isFinishing || act.isDestroyed) return
        rideId = ride; active = true
        val url = Uri.parse("https://strasdrive.fr/call.html").buildUpon()
            .appendQueryParameter("role", if (call == null) "caller" else "callee")
            .appendQueryParameter("name", if (me == "rider") "Votre chauffeur" else "Passager")
            .apply { if (call != null) appendQueryParameter("call", call) }.build().toString()
        val view = WebView(act).apply {
            setBackgroundColor(Color.TRANSPARENT)
            settings.javaScriptEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            addJavascriptInterface(Bridge(), "StrasDriveCall")
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) = allowMic(request)
            }
            // Page absente ou hors réseau : le panneau se ferme au lieu de rester vide.
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) { if (request.isForMainFrame) close() }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) { if (request.isForMainFrame) close() }
            }
        }
        val density = act.resources.displayMetrics.density
        val panel = Dialog(act).apply {
            requestWindowFeature(Window.FEATURE_NO_TITLE)
            setContentView(view)
            setCancelable(false)
            window?.apply {
                setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
                clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
                addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                setGravity(Gravity.TOP)
                setLayout(minOf(act.resources.displayMetrics.widthPixels - (20 * density).toInt(), (420 * density).toInt()), (84 * density).toInt())
                attributes = attributes.apply { y = (8 * density).toInt() }
            }
        }
        dialog = panel; web = view
        try { panel.show() } catch (_: Exception) { close(); return }
        audio(true)
        view.loadUrl(url)
    }

    private fun audio(on: Boolean) {
        try { (Host.app.getSystemService(Context.AUDIO_SERVICE) as AudioManager).mode = if (on) AudioManager.MODE_IN_COMMUNICATION else AudioManager.MODE_NORMAL } catch (_: Exception) { }
    }

    private fun close() {
        if (!active) return
        try { dialog?.dismiss() } catch (_: Exception) { }
        // Détruite après l'événement en cours : la fermeture peut venir de la page elle-même.
        web?.let { it.post { it.destroy() } }
        dialog = null; web = null; active = false
        audio(false)
    }

    private fun allowMic(request: PermissionRequest) {
        val act = Host.activity
        val wanted = arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
        if (act == null || request.origin.host != "strasdrive.fr" || !request.resources.contains(wanted[0])) { request.deny(); return }
        if (ContextCompat.checkSelfPermission(act, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { request.grant(wanted); return }
        var launcher: ActivityResultLauncher<String>? = null
        launcher = act.activityResultRegistry.register("strasdrive-call-mic", ActivityResultContracts.RequestPermission()) { granted ->
            launcher?.unregister()
            if (granted) request.grant(wanted) else request.deny()
        }
        launcher.launch(Manifest.permission.RECORD_AUDIO)
    }

    private class Bridge {
        @JavascriptInterface
        fun post(text: String) {
            val m = try { JSONObject(text) } catch (_: Exception) { return }
            AppScope.launch(Dispatchers.Main) {
                if (m.s("type") == "close") { close(); return@launch }
                if (m.s("type") != "api") return@launch
                val args = JSONArray().put(m.i("id"))
                try { args.put(NativeAPI.call("POST", "/rides/$rideId/call", m.o("body"))).put(JSONObject.NULL) }
                catch (e: Exception) { args.put(JSONObject.NULL).put(e.userMessage()) }
                web?.evaluateJavascript("window.callReply(...$args);0", null)
            }
        }
    }
}
