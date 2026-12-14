package fr.strasdrive.app.nativeui

import android.annotation.SuppressLint
import android.location.LocationListener
import android.location.LocationManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

/** Coffre du téléphone (Android Keystore) : copie de la session partagée avec l'interface native. */
@CapacitorPlugin(name = "StrasDriveSecureStore")
class StrasDriveSecureStorePlugin : Plugin() {
    @PluginMethod
    fun get(call: PluginCall) {
        val key = call.getString("key")
        if (key.isNullOrEmpty()) { call.reject("Clé manquante"); return }
        val value = SecureBox.get(key)
        call.resolve(if (value != null) JSObject().put("value", value) else JSObject())
    }

    @PluginMethod
    fun set(call: PluginCall) {
        val key = call.getString("key"); val value = call.getString("value")
        if (key.isNullOrEmpty() || value == null) { call.reject("Valeur manquante"); return }
        if (SecureBox.set(key, value)) call.resolve() else call.reject("Coffre indisponible")
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val key = call.getString("key")
        if (key.isNullOrEmpty()) { call.reject("Clé manquante"); return }
        SecureBox.remove(key)
        call.resolve()
    }
}

/** Vibration réelle du téléphone, écran qui reste allumé, rappels de réservation, avis Google Play. */
@CapacitorPlugin(name = "StrasDriveDevice")
class StrasDriveDevicePlugin : Plugin() {
    @PluginMethod
    fun vibrate(call: PluginCall) {
        val raw = call.getArray("pattern")
        val list = mutableListOf(0L)
        if (raw != null) for (i in 0 until minOf(raw.length(), 12)) list.add(maxOf(0L, raw.optLong(i)))
        if (list.size > 1) Haptics.pattern(list.toLongArray())
        call.resolve()
    }

    @PluginMethod
    fun keepAwake(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        activity.runOnUiThread { Host.keepAwake(on); call.resolve() }
    }

    /** Pas de pastille chiffrée sur Android : la notification porte déjà l'information. */
    @PluginMethod
    fun setBadge(call: PluginCall) = call.resolve()

    @PluginMethod
    fun scheduleReminders(call: PluginCall) {
        val items = call.getArray("items")
        val list = mutableListOf<NativePush.Reminder>()
        if (items != null) for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            list.add(NativePush.Reminder(item.optString("id"), item.optDouble("at", 0.0).toLong(), item.optString("title", "StrasDrive"), item.optString("body")))
        }
        NativePush.schedule(list)
        call.resolve()
    }

    @PluginMethod
    fun requestReview(call: PluginCall) {
        activity.runOnUiThread { ReviewPrompt.request(); call.resolve() }
    }
}

/** Position du chauffeur en ligne pour la page web, même quand l'app est en arrière-plan. */
@CapacitorPlugin(name = "StrasDriveTracking")
class StrasDriveTrackingPlugin : Plugin() {
    private var listener: LocationListener? = null

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun start(call: PluginCall) {
        activity.runOnUiThread {
            if (!NativeLocation.hasPermission()) { NativeLocation.start(background = true); call.resolve(JSObject().put("background", false)); return@runOnUiThread }
            LocationService.start()
            if (listener == null) {
                val l = LocationListener { loc ->
                    if (!loc.hasAccuracy() || loc.accuracy >= 200) return@LocationListener
                    val data = JSObject()
                        .put("lat", loc.latitude).put("lng", loc.longitude)
                        .put("heading", if (loc.hasBearing()) loc.bearing.toDouble() else JSONObject.NULL)
                        .put("speed", if (loc.hasSpeed()) loc.speed.toDouble() else JSONObject.NULL)
                        .put("accuracy", loc.accuracy.toDouble())
                        .put("timestamp", loc.time)
                    notifyListeners("location", data)
                }
                listener = l
                val lm = context.getSystemService(LocationManager::class.java)
                try {
                    lm?.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 5f, l, android.os.Looper.getMainLooper())
                } catch (_: Exception) { }
            }
            call.resolve(JSObject().put("background", true))
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        activity.runOnUiThread {
            listener?.let { context.getSystemService(LocationManager::class.java)?.removeUpdates(it) }
            listener = null
            LocationService.stop()
            call.resolve()
        }
    }
}
