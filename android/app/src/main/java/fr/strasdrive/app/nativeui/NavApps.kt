package fr.strasdrive.app.nativeui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.graphics.drawable.toBitmap

/** Applications GPS proposées en plus de la carte StrasDrive. Le choix reste sur ce téléphone, là où l'application est installée. */
enum class NavApp(val key: String, val title: String, val pack: String) {
    GOOGLE("google", "Google Maps", "com.google.android.apps.maps"),
    WAZE("waze", "Waze", "com.waze");

    val installed: Boolean get() = try { Host.app.packageManager.getPackageInfo(pack, 0); true } catch (_: Exception) { false }

    /** Lance le trajet dans l'application, jamais dans une page web. Faux si elle n'est pas installée. */
    fun open(target: Json): Boolean {
        val known = target.present("lat") && target.present("lng")
        val point = "${target.d("lat")},${target.d("lng")}"; val address = Uri.encode(target.s("address"))
        val link = when (this) {
            GOOGLE -> "google.navigation:q=${if (known) point else address}&mode=d"
            WAZE -> if (known) "https://waze.com/ul?ll=$point&navigate=yes" else "https://waze.com/ul?q=$address&navigate=yes"
        }
        return try { Host.app.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(pack).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true } catch (_: Exception) { false }
    }

    companion object {
        private const val KEY = "sd-nav-app"
        private var picked by mutableStateOf<NavApp?>(null)
        private var read = false
        var chosen: NavApp?
            get() {
                if (!read) { read = true; picked = entries.firstOrNull { it.key == Prefs.string(KEY) } }
                return picked
            }
            set(value) { read = true; picked = value; Prefs.setString(KEY, value?.key) }
    }
}

/** L'icône de l'application installée sur le téléphone ; un dessin neutre si elle n'y est pas. */
@Composable
fun NavAppIcon(app: NavApp, size: Dp = 44.dp) {
    val real = remember(app) { try { Host.app.packageManager.getApplicationIcon(app.pack).toBitmap(192, 192).asImageBitmap() } catch (_: Exception) { null } }
    if (real != null) Image(real, null, Modifier.size(size))
    else Box(Modifier.size(size).clip(RoundedCornerShape(size / 4)).background(Color(0xFFE9EAEE)), contentAlignment = Alignment.Center) {
        Icon(if (app == NavApp.GOOGLE) Lucide.MapPin else Lucide.Route, null, tint = Color.Black, modifier = Modifier.size(size * 0.56f))
    }
}
