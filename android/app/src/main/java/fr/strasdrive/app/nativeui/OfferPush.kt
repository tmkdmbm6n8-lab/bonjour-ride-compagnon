package fr.strasdrive.app.nativeui

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.lifecycle.Lifecycle
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import fr.strasdrive.app.MainActivity
import fr.strasdrive.app.R
import kotlinx.coroutines.launch

// MARK: Offres de course : notification avec bouton « Accepter »
//
// Le serveur envoie l'offre sans notification système (message « data ») aux téléphones qui ont déclaré
// savoir l'afficher (offerActions à l'enregistrement du jeton). L'appli construit alors elle-même la
// notification, avec un bouton qui accepte la course sans ouvrir l'appli. Les anciennes versions gardent
// la notification système habituelle.

object OfferNotifications {
    const val DESTINATION_CHANNEL = "destination_offers_gold"
    const val BEST_CHANNEL = "best_offers"
    private const val GOLD = 0xFFC9A227.toInt()
    private const val GREEN = 0xFF22C55E.toInt()
    const val ACTION_ACCEPT = "fr.strasdrive.app.ACCEPT_OFFER"

    fun notificationId(rideId: String) = ("offer-$rideId").hashCode()

    fun ensureChannels(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(NativePush.OFFER_CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(NativePush.OFFER_CHANNEL, "Nouvelles courses", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Alerte quand une course vous est proposée"
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            })
        }
        if (nm.getNotificationChannel(BEST_CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(BEST_CHANNEL, "Courses très rentables", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Son et couleur à part pour les courses les plus rentables"
                enableVibration(true)
                enableLights(true)
                lightColor = GREEN
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setSound(
                    Uri.parse("android.resource://${ctx.packageName}/${R.raw.best_offer}"),
                    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build(),
                )
            })
        }
        if (nm.getNotificationChannel(DESTINATION_CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(DESTINATION_CHANNEL, "Courses Destination", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Course vers votre destination"
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setSound(
                    Uri.parse("android.resource://${ctx.packageName}/${R.raw.destination_gold}"),
                    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build(),
                )
            })
        }
    }

    fun show(ctx: Context, data: Map<String, String>) {
        val rideId = data["rideId"].orEmpty()
        if (rideId.isEmpty()) return
        ensureChannels(ctx)
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        val ttlMs = (data["ttl"]?.toLongOrNull() ?: 20L) * 1000
        val open = PendingIntent.getActivity(
            ctx, notificationId(rideId),
            Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("path", data["path"].orEmpty()),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val accept = PendingIntent.getBroadcast(
            ctx, notificationId(rideId),
            Intent(ctx, OfferActionReceiver::class.java).setAction(ACTION_ACCEPT).putExtra("rideId", rideId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val best = data["best"] == "1"
        val channel = if (data["destination"] == "1") DESTINATION_CHANNEL else if (best) BEST_CHANNEL else NativePush.OFFER_CHANNEL
        val n = NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_strasdrive)
            .setColor(if (best) GREEN else GOLD)
            .setColorized(best)
            .setContentTitle(data["title"] ?: "Nouvelle course")
            .setContentText(data["body"]?.lineSequence()?.firstOrNull() ?: "")
            .setStyle(NotificationCompat.BigTextStyle().bigText(data["body"] ?: ""))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setTimeoutAfter(ttlMs)
            .setContentIntent(open)
            .addAction(0, "Accepter", accept)
            .build()
        try { nm.notify(notificationId(rideId), n) } catch (_: SecurityException) { }
    }

    fun replace(ctx: Context, rideId: String, title: String, text: String, openApp: Boolean) {
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        val open = PendingIntent.getActivity(
            ctx, notificationId(rideId), Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(ctx, NativePush.OFFER_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_strasdrive)
            .setColor(0xFFC9A227.toInt())
            .setContentTitle(title)
            .setContentText(text)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setAutoCancel(true)
            .apply { if (openApp) setContentIntent(open) }
            .build()
        try { nm.notify(notificationId(rideId), n) } catch (_: SecurityException) { }
    }
}

/** Reçoit les messages push. Seules les offres « data » sont affichées ici ; le reste garde son traitement habituel. */
class OfferMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        if (data["type"] == "ride_call" || data["type"] == "ride_call_end") { Host.ensure(applicationContext); CallNotifications.received(applicationContext, data); return }
        if (data["type"] == "reservation_canceled") {
            // Appli ouverte : Android n'affiche pas la notification lui-même, et l'onglet « Réserv » se relit tout de suite.
            Host.ensure(applicationContext)
            message.notification?.let { note ->
                sendBroadcast(Intent(applicationContext, ReminderReceiver::class.java).putExtra("id", "annulation-${System.currentTimeMillis()}").putExtra("title", note.title).putExtra("body", note.body))
            }
            Saved.publish("PUSH", "/drivers/me/accepted-reservations", null, Json())
            return
        }
        if (data["type"] != "ride_offer" || data["display"] != "app") return
        Host.ensure(applicationContext)
        // Appli ouverte au premier plan : l'offre s'affiche déjà en plein écran.
        val foreground = Host.activity?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) == true
        if (foreground) return
        OfferNotifications.show(applicationContext, data)
    }

    override fun onNewToken(token: String) {
        Host.ensure(applicationContext)
        NativePush.tokenChanged(token)
    }
}

/** Bouton « Accepter » de la notification : accepte la course sans ouvrir l'appli. */
class OfferActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != OfferNotifications.ACTION_ACCEPT) return
        val rideId = intent.getStringExtra("rideId") ?: return
        val ctx = context.applicationContext
        Host.ensure(ctx)
        OfferNotifications.replace(ctx, rideId, "Acceptation en cours…", "Un instant", openApp = false)
        val pending = goAsync()
        AppScope.launch {
            try {
                NativeAPI.call("POST", "/rides/$rideId/accept", Json())
                OfferNotifications.replace(ctx, rideId, "Course acceptée", "Ouvrez StrasDrive pour partir vers le client.", openApp = true)
                try { NativeSound.play("offer-accepted") } catch (_: Exception) { }
            } catch (e: Exception) {
                OfferNotifications.replace(ctx, rideId, "Course non acceptée", e.userMessage(), openApp = true)
            } finally {
                pending.finish()
            }
        }
    }
}
