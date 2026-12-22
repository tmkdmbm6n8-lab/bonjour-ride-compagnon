package fr.strasdrive.app.nativeui

import android.annotation.SuppressLint
import android.graphics.Color as AndroidColor
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updateLayoutParams
import com.getcapacitor.BridgeActivity
import kotlinx.coroutines.launch

// MARK: Racine de l'interface native

@Composable
fun NativeRootView() {
    AppPageHost()
    EndCheckHost()
    StopCheckHost()
    LaunchedEffect(Unit) {
        Session.start()
        StartupCover.advance(0.35f)
        Session.bootstrap()
        // Les espaces client et chauffeur terminent le chargement eux-mêmes, une fois la course connue.
        if (Session.phase != Session.Phase.SIGNED_IN || (Session.user.b("fleetManager") && !(Session.driverMode && Session.canDrive))) StartupCover.finish()
        else StartupCover.advance(0.55f)
    }
    // Espace chauffeur (palette chaude) ou espace client (palette bleu nuit), comme sur le site.
    Theme.driver = Session.phase == Session.Phase.SIGNED_IN && Session.driverMode && Session.canDrive
    Box(Modifier.fillMaxSize().background(Theme.bg)) {
        when (Session.phase) {
            Session.Phase.LOADING -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner() }
            Session.Phase.SIGNED_OUT -> Box(Modifier.fillMaxSize().statusBarsPadding().imePadding()) { AuthRootView() }
            Session.Phase.SIGNED_IN -> SignedInView()
        }
        if (VolumeCombo.openLogs) AppLogSheet { VolumeCombo.openLogs = false }
        StartupOverlay()
    }
}

@Composable
private fun SignedInView() {
    LaunchedEffect(Unit) { NativePush.start() }
    val driver = Session.driverMode && Session.canDrive
    Column(Modifier.fillMaxSize().statusBarsPadding().imePadding()) {
        OfflineBanner()
        Box(Modifier.weight(1f).fillMaxWidth()) {
            // Un compte gérant de flotte ouvre son propre espace (couleurs du site), jamais l’administration.
            if (Session.user.b("fleetManager") && !driver) FleetSpace() else if (driver) DriverSpace() else RiderRootView()
        }
    }
}

/** Espace chauffeur : l'accueil reste en place sous le guidage (la position et les offres continuent d'arriver). */
@Composable
private fun DriverSpace() {
    val model = remember { DriverModel() }
    DisposableEffect(Unit) {
        model.start()
        onDispose { model.stop(); NativeGuidance.end(); Host.keepAwake(false); NativeLocation.stop() }
    }
    Box(Modifier.fillMaxSize()) {
        DriverRootView(model)
        if (model.needsBackground) ConfirmDialog(
            "Économie de batterie à désactiver",
            "Pour recevoir les courses comme les autres chauffeurs, même appli en arrière-plan, choisissez StrasDrive puis « Ne pas optimiser » (ou « Sans restriction »), et repassez en ligne.",
            "Ouvrir les réglages",
            cancel = "Plus tard",
            destructive = false,
            onConfirm = {
                model.needsBackground = false
                val intent = android.content.Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                try { Host.app.startActivity(intent) } catch (_: Exception) {
                    Host.app.startActivity(android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + Host.app.packageName)).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            },
            onDismiss = { model.needsBackground = false },
        )
        val g = NativeGuidance.model
        if (NativeGuidance.active && g != null) androidx.compose.runtime.key(g.id) { GuidanceScreen(g) }
    }
}

// MARK: Hébergement dans l'app Capacitor

/**
 * L'interface native est posée au-dessus du conteneur web (strasdrive.fr chargé par Capacitor).
 * Le web reste disponible pour les écrans qui dépendent de Stripe, de l'administration et des documents.
 */
object NativeHost {
    private var overlay: ComposeView? = null
    private var backButton: View? = null
    var showingWeb = false
        private set

    fun install(activity: BridgeActivity) {
        Host.activity = activity
        if (overlay != null && overlay?.context === activity) return
        val view = ComposeView(activity).apply {
            setBackgroundColor(AndroidColor.rgb(11, 13, 18))
            setContent { NativeRootView() }
        }
        activity.addContentView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        overlay = view
        WebFallback.opener = { path -> openWeb(activity, path) }
    }

    /** Affiche une page du site à la place de l'interface native, avec un bouton pour revenir. */
    @SuppressLint("SetTextI18n")
    fun openWeb(activity: BridgeActivity, path: String) {
        NativeAPI.paused = true
        showingWeb = true
        overlay?.visibility = View.GONE
        activity.bridge?.webView?.loadUrl("https://strasdrive.fr$path")
        backButton?.let { (it.parent as? ViewGroup)?.removeView(it) }
        val density = activity.resources.displayMetrics.density
        val button = TextView(activity).apply {
            text = "‹  Retour à l’app"
            setTextColor(AndroidColor.BLACK)
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = 18 * density
                setColor(AndroidColor.rgb(245, 184, 0))
            }
            setPadding((16 * density).toInt(), (9 * density).toInt(), (16 * density).toInt(), (9 * density).toInt())
            setOnClickListener { backToNative() }
        }
        val params = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.START)
        activity.addContentView(button, params)
        ViewCompat.setOnApplyWindowInsetsListener(button) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.updateLayoutParams<FrameLayout.LayoutParams> {
                leftMargin = (12 * density).toInt(); bottomMargin = bars.bottom + (12 * density).toInt()
            }
            insets
        }
        backButton = button
    }

    fun backToNative() {
        backButton?.let { (it.parent as? ViewGroup)?.removeView(it) }
        backButton = null
        showingWeb = false
        NativeAPI.adoptSharedSession()
        NativeAPI.paused = false
        if (NativeAPI.hasSession) AppScope.launch { Session.refreshUser() }
        overlay?.visibility = View.VISIBLE
        overlay?.requestFocus()
    }
}
