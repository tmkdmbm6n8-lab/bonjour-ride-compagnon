package fr.strasdrive.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentResolver
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import com.mapbox.navigation.base.options.NavigationOptions
import com.mapbox.navigation.core.lifecycle.MapboxNavigationApp
import fr.strasdrive.app.nativeui.CallCenter
import fr.strasdrive.app.nativeui.EndCheck
import fr.strasdrive.app.nativeui.Host
import fr.strasdrive.app.nativeui.SocialAuth
import fr.strasdrive.app.nativeui.NativeHost
import fr.strasdrive.app.nativeui.NativeLocation
import fr.strasdrive.app.nativeui.NativePush
import fr.strasdrive.app.nativeui.OfferLink
import fr.strasdrive.app.nativeui.VolumeCombo

/** Tout l'écran est natif (Jetpack Compose) : l'app ne charge aucune page du site. */
class MainActivity : AppCompatActivity() {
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
        setTheme(R.style.AppTheme_NoActionBar)
        super.onCreate(savedInstanceState)
        createDestinationChannel()

        // Guidage GPS natif (Mapbox Navigation) : une seule instance pour toute la vie de l'app.
        if (!MapboxNavigationApp.isSetup()) MapboxNavigationApp.setup(NavigationOptions.Builder(applicationContext).build())
        MapboxNavigationApp.attach(this)

        // Barres système claires sur fond sombre (couleurs du site).
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        NativeHost.install(this)
        CallCenter.attach()
        CallCenter.fromIntent(this, intent)
        EndCheck.fromIntent(intent)
        OfferLink.fromIntent(intent)
        SocialAuth.fromIntent(intent)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // Retour depuis l'accueil : l'app passe en arrière-plan (le chauffeur reste en ligne).
                moveTaskToBack(true)
            }
        })
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        Host.activity = this
        CallCenter.fromIntent(this, intent)
        EndCheck.fromIntent(intent)
        OfferLink.fromIntent(intent)
        SocialAuth.fromIntent(intent)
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
        NativePush.permissionResult(requestCode, grantResults)
    }
}
