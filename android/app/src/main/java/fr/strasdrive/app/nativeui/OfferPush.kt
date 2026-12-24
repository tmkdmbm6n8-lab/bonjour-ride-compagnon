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
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import fr.strasdrive.app.MainActivity
import fr.strasdrive.app.R
import kotlinx.coroutines.launch

// MARK: Offres de course : notification avec chrono, Refuser et Accepter
//
// Le serveur envoie l'offre sans notification système (message « data ») aux téléphones qui ont déclaré
// savoir l'afficher (offerActions à l'enregistrement du jeton). L'appli construit alors elle-même la
// notification, avec ses deux boutons. Les anciennes versions gardent
// la notification système habituelle.

object OfferNotifications {
    const val DESTINATION_CHANNEL = "destination_offers_gold"
    private const val GOLD = 0xFFC9A227.toInt()
    const val ACTION_REFUSE = "fr.strasdrive.app.REFUSE_OFFER"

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
        nm.deleteNotificationChannel("best_offers")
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
        // Accepter ouvre l'appli, qui vérifie la course et lance la navigation ; Refuser répond sans l'ouvrir.
        val accept = PendingIntent.getActivity(
            ctx, notificationId(rideId) + 1,
            Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(OfferLink.EXTRA, rideId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val refuse = PendingIntent.getBroadcast(
            ctx, notificationId(rideId),
            Intent(ctx, OfferActionReceiver::class.java).setAction(ACTION_REFUSE).putExtra("rideId", rideId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(ctx, if (data["destination"] == "1") DESTINATION_CHANNEL else NativePush.OFFER_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_strasdrive)
            .setColor(GOLD)
            .setContentTitle(data["title"] ?: "Nouvelle course")
            .setContentText(data["body"]?.lineSequence()?.firstOrNull() ?: "")
            .setStyle(NotificationCompat.BigTextStyle().bigText(data["body"] ?: ""))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            // Reste affichée jusqu'à la fin du chrono ou jusqu'à la réponse.
            .setOngoing(true)
            .setAutoCancel(true)
            // Déjà affichée par l'autre chemin (message push ou appli en arrière-plan) : mise à jour sans deuxième alerte.
            .setOnlyAlertOnce(true)
            .setTimeoutAfter(ttlMs)
            .setWhen(System.currentTimeMillis() + ttlMs).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true)
            .setContentIntent(open)
            .setFullScreenIntent(open, true)
            .addAction(0, "Refuser", refuse)
            .addAction(0, "Accepter", accept)
            .build()
        try { nm.notify(notificationId(rideId), n) } catch (_: SecurityException) { }
    }

    fun cancel(rideId: String) {
        if (rideId.isNotEmpty()) Host.app.getSystemService(NotificationManager::class.java)?.cancel(notificationId(rideId))
    }
}

/** Pourboire reçu : « Remercier » répond sans ouvrir l'appli. */
object TipNotifications {
    const val ACTION_THANK = "fr.strasdrive.app.THANK_TIP"
    /** L'onglet Accueil est à l'écran. */
    @Volatile var homeOnScreen = true
    fun id(rideId: String) = "tip-$rideId".hashCode()

    fun show(ctx: Context, data: Map<String, String>) {
        val rideId = data["rideId"].orEmpty()
        if (rideId.isEmpty()) return
        OfferNotifications.ensureChannels(ctx)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = PendingIntent.getActivity(ctx, id(rideId), Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), flags)
        val thank = PendingIntent.getBroadcast(ctx, id(rideId), Intent(ctx, OfferActionReceiver::class.java).setAction(ACTION_THANK).putExtra("rideId", rideId), flags)
        val n = NotificationCompat.Builder(ctx, NativePush.OFFER_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_strasdrive).setColor(0xFF3FBF87.toInt())
            .setContentTitle(data["title"] ?: "Pourboire").setContentText(data["body"].orEmpty())
            .setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setContentIntent(open)
            .addAction(0, "Remercier", thank).build()
        try { ctx.getSystemService(NotificationManager::class.java)?.notify(id(rideId), n) } catch (_: SecurityException) { }
    }
}

/** « Accepter » touché sur la notification : l'appli s'ouvre et l'accueil chauffeur envoie la réponse. */
object OfferLink {
    const val EXTRA = "acceptRide"
    private var pending: Pair<String, Long>? = null
    var onAccept: ((String) -> Unit)? = null
        set(value) { field = value; deliver() }

    fun fromIntent(intent: Intent?) {
        val id = intent?.getStringExtra(EXTRA) ?: return
        intent.removeExtra(EXTRA)
        OfferNotifications.cancel(id)
        pending = id to System.currentTimeMillis()
        deliver()
    }

    private fun deliver() {
        val action = onAccept ?: return
        val (id, at) = pending ?: return
        pending = null
        // Une offre dure quinze secondes : une demande plus ancienne ne compte plus.
        if (System.currentTimeMillis() - at < 30_000) action(id)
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
        if (data["type"] == "ride_tip") {
            Host.ensure(applicationContext)
            // Accueil chauffeur à l'écran : il montre déjà le pourboire et son bouton.
            if (!Host.visible || !TipNotifications.homeOnScreen || NativeGuidance.active) TipNotifications.show(applicationContext, data)
            return
        }
        if (data["type"] != "ride_offer" || data["display"] != "app") return
        Host.ensure(applicationContext)
        // Appli ouverte au premier plan : l'offre s'affiche déjà en plein écran.
        if (Host.visible) return
        OfferNotifications.show(applicationContext, data)
    }

    override fun onNewToken(token: String) {
        Host.ensure(applicationContext)
        NativePush.tokenChanged(token)
    }
}

/** Bouton « Refuser » de la notification : répond sans ouvrir l'appli. */
class OfferActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == TipNotifications.ACTION_THANK) {
            val id = intent.getStringExtra("rideId") ?: return
            Host.ensure(context.applicationContext)
            context.getSystemService(NotificationManager::class.java)?.cancel(TipNotifications.id(id))
            val waiting = goAsync()
            AppScope.launch { try { NativeAPI.call("POST", "/rides/$id/thank", Json()) } catch (_: Exception) { } finally { waiting.finish() } }
            return
        }
        if (intent.action != OfferNotifications.ACTION_REFUSE) return
        val rideId = intent.getStringExtra("rideId") ?: return
        Host.ensure(context.applicationContext)
        OfferNotifications.cancel(rideId)
        val pending = goAsync()
        AppScope.launch {
            // Refus non transmis : l'offre expire toute seule côté serveur.
            try { NativeAPI.call("POST", "/rides/$rideId/decline", Json()) } catch (_: Exception) { } finally { pending.finish() }
        }
    }
}
