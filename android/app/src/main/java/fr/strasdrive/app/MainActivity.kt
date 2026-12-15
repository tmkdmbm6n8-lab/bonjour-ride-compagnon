package fr.strasdrive.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentResolver
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import com.getcapacitor.BridgeActivity
import com.getcapacitor.WebViewListener
import com.mapbox.navigation.base.options.NavigationOptions
import com.mapbox.navigation.core.lifecycle.MapboxNavigationApp
import fr.strasdrive.app.nativeui.Host
import fr.strasdrive.app.nativeui.NativeHost
import fr.strasdrive.app.nativeui.NativeLocation
import fr.strasdrive.app.nativeui.StrasDriveDevicePlugin
import fr.strasdrive.app.nativeui.StrasDriveSecureStorePlugin
import fr.strasdrive.app.nativeui.StrasDriveTrackingPlugin
import fr.strasdrive.app.nativeui.VolumeCombo

class MainActivity : BridgeActivity() {
    companion object {
        /** false = copie conforme du site (aucune interface redessinée par-dessus). */
        const val USE_NATIVE_UI = false
    }

    private val removeTapFlash = "(() => {" +
        "if (!document.head) return;" +
        "let style = document.getElementById('strasdrive-native-tap-style');" +
        "if (!style) {" +
        "style = document.createElement('style');" +
        "style.id = 'strasdrive-native-tap-style';" +
        "document.head.appendChild(style);" +
        "}" +
        "style.textContent = 'html, body, body * { -webkit-tap-highlight-color: transparent !important; }';" +
        "})()"

    private fun createDestinationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel("destination_offers_gold", "Courses Destination", NotificationManager.IMPORTANCE_HIGH)
        val sound = Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + packageName + "/raw/destination_gold")
        channel.setSound(sound, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        channel.enableVibration(true)
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        Host.init(this)
        registerPlugin(QrBrightnessPlugin::class.java)
        registerPlugin(StrasDriveSecurityPlugin::class.java)
        registerPlugin(StrasDriveSecureStorePlugin::class.java)
        registerPlugin(StrasDriveDevicePlugin::class.java)
        registerPlugin(StrasDriveTrackingPlugin::class.java)
        super.onCreate(savedInstanceState)
        createDestinationChannel()
        bridge.addWebViewListener(object : WebViewListener() {
            override fun onPageLoaded(webView: WebView) { webView.evaluateJavascript(removeTapFlash, null) }
        })
        bridge.webView.evaluateJavascript(removeTapFlash, null)

        // Guidage GPS natif (Mapbox Navigation) : une seule instance pour toute la vie de l'app.
        if (!MapboxNavigationApp.isSetup()) MapboxNavigationApp.setup(NavigationOptions.Builder(applicationContext).build())
        MapboxNavigationApp.attach(this)

        // Barres système claires sur fond sombre (couleurs du site).
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        // Rendu identique au site : l'app affiche directement le site publié (WebView Capacitor).
        // Mettre USE_NATIVE_UI à true pour réactiver l'ancienne interface Compose redessinée.
        if (USE_NATIVE_UI) NativeHost.install(this)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!USE_NATIVE_UI) {
                    val web = bridge.webView
                    if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
                } else if (NativeHost.showingWeb) {
                    val web = bridge.webView
                    if (web.canGoBack()) web.goBack() else NativeHost.backToNative()
                } else {
                    // Retour depuis l'accueil : l'app passe en arrière-plan (le chauffeur reste en ligne).
                    moveTaskToBack(true)
                }
            }
        })
    }

    override fun onResume() {
        super.onResume()
        Host.activity = this
        Host.resumed()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        VolumeCombo.onKey(event)
        return super.dispatchKeyEvent(event)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == NativeLocation.PERMISSION_CODE) NativeLocation.permissionResult()
    }
}
