package fr.strasdrive.app.nativeui

import android.graphics.Color as AndroidColor
import androidx.activity.ComponentActivity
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
        if (Session.phase != Session.Phase.SIGNED_IN || Session.user.b("phone_verification_required") || (Session.user.b("fleetManager") && !(Session.driverMode && Session.canDrive))) StartupCover.finish()
        else StartupCover.advance(0.55f)
    }
    // Espace chauffeur (palette chaude) ou espace client (palette bleu nuit), comme sur le site.
    Theme.driver = Session.phase == Session.Phase.SIGNED_IN && Session.driverMode && Session.canDrive
    Box(Modifier.fillMaxSize().background(Theme.bg)) {
        when (Session.phase) {
            Session.Phase.LOADING -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner() }
            Session.Phase.SIGNED_OUT -> Box(Modifier.fillMaxSize().statusBarsPadding().imePadding()) { AuthRootView() }
            Session.Phase.SIGNED_IN -> if (Session.user.b("phone_verification_required")) {
                NavHost(remember { NavStack() }) { PhoneSetupView() }
            } else SignedInView()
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
        if (model.needsNotifications) ConfirmDialog(
            "Notifications coupées",
            "Hors de l’appli, vous entendrez les courses sans les voir. Autorisez les notifications de StrasDrive, y compris « Nouvelles courses ».",
            "Ouvrir les réglages",
            cancel = "Plus tard",
            destructive = false,
            onConfirm = {
                model.needsNotifications = false
                try { Host.app.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, Host.app.packageName).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
            },
            onDismiss = { model.needsNotifications = false },
        )
        val g = NativeGuidance.model
        if (NativeGuidance.active && g != null) androidx.compose.runtime.key(g.id) { GuidanceScreen(g) }
    }
}

// MARK: Écran de l'app

/** L'interface native est le seul contenu de l'écran. */
object NativeHost {
    fun install(activity: ComponentActivity) {
        Host.activity = activity
        activity.setContentView(ComposeView(activity).apply {
            setBackgroundColor(AndroidColor.BLACK)
            setContent { NativeRootView() }
        })
    }
}
