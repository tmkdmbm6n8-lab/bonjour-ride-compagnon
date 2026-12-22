package fr.strasdrive.app.nativeui

import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import org.json.JSONObject
import java.util.Locale

// MARK: Formulaire de carte dans l'app

/** Type (« setup » = enregistrer une carte, « checkout » = payer), clé publique et secret du paiement. */
class PayForm(val title: String, val button: String, val type: String, res: Json) {
    private val key = res.s("publicKey")
    private val secret = res.s("clientSecret")
    private val email = res.s("email")
    val session = res.s("sessionId")
    init { if (key.isEmpty() || secret.isEmpty()) throw NativeError(res.s("error", "Paiement indisponible pour le moment.")) }
    val url = "https://strasdrive.fr/pay.html#" + listOf("type" to type, "k" to key, "s" to secret, "label" to button, "email" to email)
        .joinToString("&") { "${it.first}=${Uri.encode(it.second)}" }
}

private class PayBridge(private val web: WebView, private val onReady: () -> Unit, private val onDone: (String) -> Unit) {
    private var finished = false
    @JavascriptInterface fun post(text: String) = web.post {
        // Seule notre page a le droit de parler à l'app (jamais celle de la banque).
        if (web.url?.startsWith("https://strasdrive.fr/") != true) return@post
        val m = try { JSONObject(text) } catch (_: Exception) { return@post }
        if (m.s("type") == "ready") onReady()
        if (m.s("type") == "done" && !finished) { finished = true; onDone(m.s("paymentMethod")) }
    }.let { }
}

/** Fenêtre de l'app : titre, X, et seulement les champs de carte sécurisés de Stripe à l'intérieur. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun PaySheet(form: PayForm, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    var ready by remember { mutableStateOf(false) }
    FullSheet(onDismiss) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(form.title, style = txt(22f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            CloseCircle(onDismiss)
        }
        Box(Modifier.fillMaxSize()) {
            AndroidView(modifier = Modifier.fillMaxSize(), onRelease = { it.destroy() }, factory = { ctx ->
                WebView(ctx).apply {
                    setBackgroundColor(android.graphics.Color.BLACK)
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    addJavascriptInterface(PayBridge(this, { ready = true }) { card -> onDismiss(); onDone(card) }, "StrasDrivePay")
                    webViewClient = object : WebViewClient() {
                        /** L'app de la banque s'ouvre dehors ; ses pages de vérification restent ici. */
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                            val scheme = request.url.scheme.orEmpty()
                            if (scheme == "https" || scheme == "http" || scheme == "about" || scheme == "data" || scheme == "blob") return false
                            if (request.isForMainFrame && scheme != "intent") try { ctx.startActivity(Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
                            return true
                        }
                        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                            if (!request.isForMainFrame) return
                            ready = true
                            view.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#000;color:#a4a9b4;font:16px sans-serif;text-align:center;padding:40px 24px'>Connexion impossible. Vérifiez votre réseau, fermez cette fenêtre puis réessayez.", "text/html", "utf-8", null)
                        }
                    }
                    loadUrl(form.url)
                }
            })
            if (!ready) Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.TopCenter) { Box(Modifier.padding(top = 80.dp)) { Spinner() } }
        }
    }
}

/** Ajout d'une carte du passager : même parcours depuis « Mes cartes » et depuis la commande. */
object RiderCards {
    suspend fun form() = PayForm("Ajouter une carte", "Enregistrer la carte", "setup", NativeAPI.call("POST", "/rider/cards/setup", Json()))
    suspend fun save(card: String) { NativeAPI.call("POST", "/rider/cards/save", json("paymentMethodId" to card, "isDefault" to true)) }
    /** Carte utilisée pour payer, ou null si aucune n'est enregistrée. */
    suspend fun current(): String? = NativeAPI.call("GET", "/rider/cards").a("cards").let { all -> all.firstOrNull { it.b("is_default") } ?: all.firstOrNull() }?.let(::label)
    fun label(c: Json) = "${c.s("brand").replaceFirstChar { it.uppercase() }} •••• ${c.s("last4")}"
}

/** Note sur deux décimales, comme sur iPhone : « 5,00 ». */
fun starsText(rating: Json) = String.format(Locale.FRANCE, "%.2f", rating.d("average", 5.0))

/** Comme chez Uber : une note basse due à une cause extérieure ne compte pas dans la moyenne du chauffeur. */
@Composable
fun OutsideToggle(on: Boolean, onChange: (Boolean) -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        SdSwitchRow("Pas la faute du chauffeur", on, onChange)
        Text("Bouchons, météo, prix… : sa note ne baissera pas.", style = txt(12.5f, color = Theme.muted))
    }
}

// MARK: Menu chauffeur

/** Une option par ligne : icône, titre, explication. */
@Composable
fun MenuCard(icon: ImageVector, title: String, subtitle: String, highlighted: Boolean = false, danger: Boolean = false, onClick: () -> Unit) {
    val shape = RoundedCornerShape(18.dp)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 66.dp).clip(shape).background(Theme.card).border(1.dp, if (highlighted) Color.White.copy(alpha = 0.6f) else Theme.cardLine, shape)
            .clickable { onClick() }.padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(if (highlighted) Color.White else Color.Black).border(1.dp, if (highlighted) Color.White else Theme.line, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = if (highlighted) Color.Black else Color.White, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, style = txt(16f, FontWeight.SemiBold))
            Text(subtitle, style = if (danger) txt(13f, FontWeight.SemiBold, Theme.danger) else txt(13f, color = Theme.muted))
        }
        Icon(Lucide.ChevronRight, null, tint = if (highlighted) Color.White else Theme.muted, modifier = Modifier.size(18.dp))
    }
}

// MARK: Assistance et sécurité

/** Questions fréquentes du chauffeur : bouton « ? » de l'accueil et page Assistance. */
val driverFaq = listOf(
    "Comment fonctionne l'attribution des courses ?" to "Chaque course est d'abord proposée au chauffeur le plus proche, seul pendant 5 secondes, puis à deux autres chauffeurs proches ; elle reste ouverte 15 secondes et le premier qui accepte la prend. Vous pouvez accepter depuis la notification, ou refuser sans aucune pénalité. Pour que chacun ait sa part, un chauffeur qui gagne nettement plus par heure en ligne que les autres peut laisser passer son tour. Votre position doit être à jour pour recevoir des courses. Si une attribution vous semble injuste, demandez à l'assistance : une personne la réexamine.",
    "Puis-je refuser les paiements en espèces ?" to "Oui, utilisez le bouton Billet en haut à droite pour désactiver ou réactiver les courses en espèces à tout moment.",
    "Où trouver ma feuille de route ?" to "Dès qu'une course est acceptée, le bouton « Feuille de route » s'affiche directement sur votre écran de navigation. Vous la retrouvez aussi dans le menu.",
    "Quand sont versés mes gains ?" to "Les virements automatiques sont émis chaque lundi à minuit directement sur votre compte bancaire.",
)

private class Fold(val title: String, val text: String, val icon: ImageVector? = null)

@Composable
private fun Block(title: String, content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(18.dp)
    Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(title, style = txt(18f, FontWeight.Bold))
        Column(Modifier.fillMaxWidth().clip(shape).background(Theme.card).border(1.dp, Theme.line, shape)) { content() }
    }
}

@Composable
private fun Line() = Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.line))

/** Blocs repliables : titre toujours visible, texte au toucher. */
@Composable
private fun FoldGroup(title: String, items: List<Fold>) = Block(title) {
    items.forEachIndexed { index, item ->
        var open by remember { mutableStateOf(false) }
        if (index > 0) Line()
        Column(Modifier.fillMaxWidth().clickable { open = !open }.padding(horizontal = 16.dp, vertical = 14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                item.icon?.let { Icon(it, null, tint = Color.White, modifier = Modifier.size(20.dp)) }
                Text(item.title, style = txt(15.5f, FontWeight.SemiBold), modifier = Modifier.weight(1f))
                Icon(Lucide.ChevronDown, null, tint = Theme.muted, modifier = Modifier.size(18.dp).rotate(if (open) 180f else 0f))
            }
            AnimatedVisibility(open) { Text(item.text, style = txt(14.5f, color = Theme.muted).copy(lineHeight = 21.sp), modifier = Modifier.padding(top = 10.dp)) }
        }
    }
}

/** « Assistance StrasDrive » : réponses immédiates, puis discussion avec l'équipe, sans passer par l'Inbox. */
@Composable
fun DriverSupportView(onClose: (() -> Unit)? = null) {
    var threads by remember { mutableStateOf(listOf<Json>()) }
    var error by remember { mutableStateOf("") }
    var tick by remember { mutableIntStateOf(0) }
    var compose by remember { mutableStateOf(false) }
    var opened by remember { mutableStateOf<Json?>(null) }
    LaunchedEffect(tick) {
        try { threads = NativeAPI.call("GET", "/drivers/me/inbox?page=1").a("threads"); error = "" } catch (e: Exception) { error = e.userMessage() }
    }
    Screen("Assistance", onClose = onClose) {
        GoldButton("Écrire à l’équipe", icon = Lucide.MessagesSquare) { compose = true }
        ErrorText(error)
        if (threads.isNotEmpty()) Block("Vos discussions") {
            threads.take(5).forEachIndexed { index, t ->
                if (index > 0) Line()
                Row(Modifier.fillMaxWidth().clickable { opened = t }.padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(t.s("subject", "Demande"), style = txt(15.5f, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(t.a("messages").lastOrNull()?.s("text").orEmpty(), style = txt(13.5f, color = Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Text(parseIso(t.s("updatedAt"))?.let { formatDate(it, "d MMM") }.orEmpty(), style = txt(12.5f, color = Theme.muted), modifier = Modifier.padding(start = 8.dp))
                }
            }
        }
        FoldGroup("Questions fréquentes", driverFaq.map { Fold(it.first, it.second) })
    }
    if (compose || opened != null) ConversationSheet(opened, compose, onClose = { compose = false; opened = null }) { compose = false; opened = null; tick++ }
}

/** « Sécurité & Charte » : agir vite, savoir quoi faire, connaître les règles. */
@Composable
fun SafetyView() {
    var sos by remember { mutableStateOf(false) }
    var report by remember { mutableStateOf(false) }
    Screen("Sécurité & Charte") {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(rgb(0xC93A3A)).clickable { Browser.dial("112") }.padding(18.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Icon(Lucide.Phone, null, tint = Color.White, modifier = Modifier.size(22.dp))
            Column {
                Text("Appeler les secours", style = txt(17f, FontWeight.Bold))
                Text("112 · gratuit, 24 h/24", style = txt(13.5f, color = Color.White.copy(alpha = 0.85f)))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            GoldButton("Autres numéros", Modifier.weight(1f), filled = false) { sos = true }
            GoldButton("Signaler", Modifier.weight(1f), filled = false) { report = true }
        }
        FoldGroup("Que faire si…", listOf(
            Fold("J’ai un accident", "1. Arrêtez-vous, allumez les feux de détresse et mettez tout le monde à l’abri.\n2. S’il y a un blessé, appelez le 112 et ne le déplacez pas.\n3. Remplissez un constat et prenez des photos.\n4. Prévenez votre assureur, puis écrivez-nous avec « Signaler ».", Lucide.Car),
            Fold("Un client est agressif", "Ne répondez pas à la provocation. Arrêtez-vous dans un endroit éclairé et fréquenté, puis demandez-lui de descendre. En cas de menace, sortez du véhicule si vous le pouvez et appelez le 17. Signalez-nous ensuite la course.", Lucide.TriangleAlert),
            Fold("Un objet a été oublié", "Gardez-le en lieu sûr et signalez-le-nous avec l’heure de la course : nous ferons le lien avec le client. N’utilisez jamais le téléphone ou les papiers trouvés.", Lucide.Tag),
            Fold("Je me sens fatigué", "Passez hors ligne et faites une pause. Sur un long trajet, arrêtez-vous au moins toutes les 2 heures. Une course refusée ne vous pénalise pas.", Lucide.Clock),
        ))
        FoldGroup("Les bons réflexes", listOf(
            Fold("Avant la course", "Vérifiez le prénom du client avant qu’il monte. Contrôlez les ceintures, les pneus et la propreté du véhicule. Réglez le GPS à l’arrêt.", Lucide.ShieldCheck),
            Fold("Pendant la course", "Ceinture pour tous, téléphone sur son support, limitations respectées. Les enfants de moins de 10 ans voyagent à l’arrière, si possible dans un siège adapté à leur taille.", Lucide.Navigation),
            Fold("Après la course", "Déposez le client dans un endroit sûr, côté trottoir. Regardez la banquette arrière avant de repartir et terminez la course dans l’app.", Lucide.CircleCheck),
        ))
        FoldGroup("Charte du chauffeur", listOf(
            Fold("Respect et accueil", "Aucune discrimination : origine, religion, handicap, genre ou destination. Un chien guide ou d’assistance est toujours accepté. Le numéro et l’adresse d’un client ne servent qu’à la course.", Lucide.Users),
            Fold("Tolérance zéro", "Alcool, stupéfiants, violence, harcèlement ou prêt de votre compte à une autre personne : votre compte peut être suspendu.", Lucide.Ban),
            Fold("Règles VTC", "Réservation obligatoire avant chaque prise en charge : pas de maraude, même si on vous fait signe. Carte professionnelle, macaron, assurance et justificatif de réservation à présenter en cas de contrôle. Votre feuille de route est dans le menu.", Lucide.FileText),
        ))
        Text("Lire les conditions d’utilisation", style = txt(14.5f, FontWeight.SemiBold, Theme.muted), modifier = Modifier.align(Alignment.CenterHorizontally).clickable { Browser.open("https://strasdrive.fr/terms") }.padding(8.dp))
    }
    if (sos) FullSheet({ sos = false }) { SOSView { sos = false } }
    if (report) ConversationSheet(null, true, onClose = { report = false }) { report = false }
}

/** Conditions, confidentialité, mentions : dans une fenêtre de l'app (titre et X), jamais dans le navigateur. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun AppPageHost() {
    val url = Browser.page ?: return
    val close = { Browser.page = null }
    var ready by remember(url) { mutableStateOf(false) }
    fun inApp(link: Uri) = if (link.host == "strasdrive.fr" && link.getQueryParameter("app") == null) link.buildUpon().appendQueryParameter("app", "1").build() else link
    val title = when (Uri.parse(url).path) { "/terms" -> "Conditions d’utilisation"; "/privacy" -> "Confidentialité"; "/mentions-legales" -> "Mentions légales"; "/contact" -> "Nous contacter"; else -> "StrasDrive" }
    FullSheet(close, title) {
        Box(Modifier.fillMaxSize()) {
            AndroidView(modifier = Modifier.fillMaxSize(), onRelease = { it.destroy() }, factory = { ctx ->
                WebView(ctx).apply {
                    setBackgroundColor(android.graphics.Color.BLACK)
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                            val link = request.url
                            if (link.scheme != "https" && link.scheme != "http") {
                                try { ctx.startActivity(Intent(Intent.ACTION_VIEW, link).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
                                return true
                            }
                            val next = inApp(link)
                            if (next == link) return false
                            view.loadUrl(next.toString()); return true
                        }
                        override fun onPageFinished(view: WebView, url: String) { ready = true }
                        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                            if (!request.isForMainFrame) return
                            ready = true
                            view.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#000;color:#a4a9b4;font:16px sans-serif;text-align:center;padding:40px 24px'>Connexion impossible. Vérifiez votre réseau, fermez cette fenêtre puis réessayez.", "text/html", "utf-8", null)
                        }
                    }
                    loadUrl(inApp(Uri.parse(url)).toString())
                }
            })
            if (!ready) Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.TopCenter) { Box(Modifier.padding(top = 80.dp)) { Spinner() } }
        }
    }
}

/** Sécurité (passager) : secours, partage du trajet, signalement. */
@Composable
fun RiderSafetySheet(ride: Json, onDismiss: () -> Unit) {
    var report by remember { mutableStateOf(false) }
    FullSheet(onDismiss, "Sécurité") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("En cas de danger immédiat, appelez les secours. StrasDrive ne contacte pas les secours à votre place et ne prévient pas le chauffeur.", style = txt(15f, color = Theme.muted))
            EmergencyButtons()
            GoldButton("Écrire au 114 par SMS", filled = false) { Browser.sms("114") }
            Text("Le 114 répond par SMS si vous ne pouvez pas parler.", style = txt(13f, color = Theme.muted))
            GoldButton("Partager mon trajet", filled = false) { shareTrip(ride) }
            Text("Vous choisissez à qui l’envoyer : adresses, chauffeur et plaque, sans votre code.", style = txt(13f, color = Theme.muted))
            GoldButton("Signaler un problème", filled = false, danger = true) { report = true }
        }
    }
    if (report) RiderReportSheet(ride) { report = false }
}

private val REPORT_REASONS = listOf(
    "dangerous_driving" to "Conduite dangereuse, vitesse ou téléphone au volant", "intoxication" to "Suspicion d’alcool ou de stupéfiants",
    "aggression" to "Agressivité, insultes, menaces ou violence", "harassment" to "Harcèlement, propos ou gestes sexuels inappropriés",
    "discrimination" to "Discrimination ou propos haineux", "wrong_driver" to "Chauffeur ou véhicule différent de celui annoncé",
    "unsafe_vehicle" to "Véhicule dangereux, sale ou équipement de sécurité défectueux", "route_issue" to "Détour injustifié ou refus de la destination",
    "payment_pressure" to "Demande d’argent supplémentaire ou paiement imposé", "refusal" to "Refus de prise en charge ou abandon du passager",
    "smoking" to "Tabac, vapotage ou comportement gênant dans le véhicule", "privacy" to "Atteinte à la vie privée, photo ou enregistrement non souhaité",
    "unwanted_contact" to "Contact ou messages déplacés après la course", "other" to "Autre",
)

private val DISPUTE_REASONS = listOf(
    "wrong_end" to "Course terminée au mauvais endroit ou trop tôt", "driver_behavior" to "Comportement du chauffeur",
    "wrong_driver" to "Chauffeur ou véhicule différent de celui annoncé", "vehicle" to "État du véhicule",
    "route" to "Détour ou trajet anormal", "price" to "Prix ou paiement incorrect",
    "not_done" to "La course n’a pas eu lieu", "other" to "Autre",
)

/** « Course terminée au bon endroit ? » : seulement si la course a été terminée loin de l'arrivée prévue. */
@Composable
fun EndCheckCard(ride: Json, onNormal: () -> Unit = {}) {
    val meters = ride.o("fare").o("endCheck").d("meters")
    var normal by remember { mutableStateOf(false) }
    var dispute by remember { mutableStateOf(false) }
    if (meters <= 0 || normal) return
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.warning.copy(alpha = 0.1f)).border(1.dp, Theme.warning, RoundedCornerShape(18.dp)).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("Course terminée au bon endroit ?", style = txt(17f, FontWeight.Bold))
        Text("Elle a été terminée à ${kmLabel(meters)} de l’arrivée prévue.", style = txt(14.5f, color = Theme.muted))
        GoldButton("Oui, c’est normal", filled = false) { normal = true; onNormal() }
        GoldButton("Non, ouvrir un litige") { dispute = true }
    }
    if (dispute) RiderReportSheet(ride, dispute = true, first = "wrong_end") { dispute = false }
}

/** Historique : ouvrir un litige, ou voir où il en est. */
@Composable
fun RideDisputeSection(ride: Json) {
    var state by remember { mutableStateOf<Json?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var open by remember { mutableStateOf(false) }
    LaunchedEffect(open) {
        if (open) return@LaunchedEffect
        try { NativeAPI.call("GET", "/rides/${ride.s("id")}/dispute").let { state = if (it.present("dispute")) it.o("dispute") else null } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
        loaded = true
    }
    val dispute = state
    if (dispute != null) Text(if (dispute.s("status") == "resolved") "Litige clos. Les réponses sont dans Menu → Assistance." else "Litige en cours. Les réponses sont dans Menu → Assistance.", style = txt(14.5f, color = Theme.muted))
    else if (loaded) { EndCheckCard(ride); GoldButton("Ouvrir un litige", filled = false) { open = true } }
    if (open) RiderReportSheet(ride, dispute = true) { open = false }
}

/** Notification « Course terminée au bon endroit ? » touchée : la question s'ouvre par-dessus l'app. */
object EndCheck {
    var rideId by mutableStateOf<String?>(null)
    fun fromIntent(intent: Intent?) {
        if (intent?.getStringExtra("type") == "ride_stop_check") { StopCheck.reopen(); intent.removeExtra("type"); return }
        if (intent?.getStringExtra("type") != "ride_end_check") return
        rideId = intent.getStringExtra("rideId"); intent.removeExtra("type")
    }
}

@Composable
fun EndCheckHost() {
    val id = EndCheck.rideId ?: return
    if (Session.phase != Session.Phase.SIGNED_IN) return
    val close = { EndCheck.rideId = null }
    var ride by remember(id) { mutableStateOf<Json?>(null) }
    var error by remember(id) { mutableStateOf("") }
    LaunchedEffect(id) { try { val res = NativeAPI.call("GET", "/rides/$id"); ride = if (res.present("ride")) res.o("ride") else res } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() } }
    FullSheet(close, "Votre course") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            val r = ride
            if (r == null && error.isEmpty()) LoadingBox()
            ErrorText(error)
            if (r != null) {
                SdCard { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    InfoRow("Départ", r.o("pickup").s("address")); InfoRow("Arrivée prévue", r.o("dropoff").s("address")); InfoRow("Total", euro(r.o("fare").d("total")))
                } }
                EndCheckCard(r, close)
            }
        }
    }
}

/** Signalement pendant la course, ou litige après : envoyé à l'assistance sans quitter l'app (mêmes motifs que le site). */
@Composable
fun RiderReportSheet(ride: Json, dispute: Boolean = false, first: String = "", onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var reason by remember { mutableStateOf(first) }
    var details by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    FullSheet(onDismiss, if (dispute) "Ouvrir un litige" else "Signaler un problème") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (sent) {
                Text(if (dispute) "Votre litige est ouvert. Nous examinons la course et nous vous répondons dans Menu → Assistance." else "Votre signalement a été envoyé à l’assistance StrasDrive.", style = txt(16f))
                GoldButton("Fermer") { onDismiss() }
            } else {
                Text(if (dispute) "Que s’est-il passé ?" else "Choisissez ce qui correspond à la situation. En cas de danger, appelez le 112 : ce message ne prévient pas les secours.", style = txt(14.5f, color = Theme.muted))
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, rgb(0x3A3A3F), RoundedCornerShape(18.dp))) {
                    (if (dispute) DISPUTE_REASONS else REPORT_REASONS).forEachIndexed { i, (key, label) ->
                        if (i > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(rgb(0x3A3A3F)))
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { reason = key; error = "" }.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Icon(if (reason == key) Lucide.CircleCheck else Lucide.Circle, null, tint = if (reason == key) Color.White else Theme.muted, modifier = Modifier.size(20.dp))
                            Text(label, style = txt(15f, if (reason == key) FontWeight.SemiBold else FontWeight.Normal), modifier = Modifier.weight(1f))
                        }
                    }
                }
                Field(if (reason == "other") "Précisez (10 caractères minimum)" else "Précisions (facultatif)", details, { details = it.take(2000) })
                ErrorText(error)
                GoldButton(if (dispute) "Envoyer le litige" else "Envoyer le signalement", enabled = !sending && reason.isNotEmpty() && (reason != "other" || details.trim().length >= 10), loading = sending) {
                    sending = true; error = ""
                    scope.launch {
                        try { NativeAPI.call("POST", "/rides/${ride.s("id")}/${if (dispute) "dispute" else "report"}", Json().put("reason", reason).put("details", details.trim())); sent = true } catch (e: Exception) { error = e.userMessage() }
                        sending = false
                    }
                }
            }
        }
    }
}

@Composable
private fun EmergencyButtons() {
    for ((title, sub, number) in listOf(Triple("Appeler les secours", "112 · gratuit, 24 h/24", "112"), Triple("Police ou gendarmerie", "17", "17"))) Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(rgb(0xC93A3A)).clickable { Browser.dial(number) }.padding(18.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Icon(Lucide.Phone, null, tint = Color.White, modifier = Modifier.size(22.dp))
        Column { Text(title, style = txt(17f, FontWeight.Bold)); Text(sub, style = txt(13.5f, color = Color.White.copy(alpha = 0.85f))) }
    }
}

/** Résumé à envoyer à un proche : adresses, chauffeur et plaque, jamais le code. */
private fun shareTrip(ride: Json) {
    val d = ride.o("driver"); val plate = d.o("vehicle").s("plate")
    Browser.shareText(listOf("Mon trajet StrasDrive", "Référence : ${ride.s("id")}", "Départ : ${ride.o("pickup").s("address", "Non renseigné")}", "Destination : ${ride.o("dropoff").s("address", "Non renseignée")}",
        if (d.s("name").isEmpty()) "" else "Chauffeur : ${d.s("name")}", if (plate.isEmpty()) "" else "Immatriculation : $plate", "Résumé partagé à cet instant, sans suivi en direct.").filter { it.isNotEmpty() }.joinToString("\n"))
}

/** Voiture arrêtée pendant la course : « Tout va bien ? » (client et chauffeur). */
object StopCheck {
    var ride by mutableStateOf<Json?>(null)
    var me = "rider"
    /** Signalement en cours de saisie : la fenêtre ne se ferme pas toute seule. */
    var reporting by mutableStateOf(false)
    private val seen = mutableSetOf<String>()

    /** À chaque mise à jour de la course : pose la question une fois, la retire si la voiture est repartie. */
    fun inspect(next: Json, role: String) {
        val check = next.o("fare").o("stopCheck"); val id = check.s("id")
        if (id.isEmpty() || check.b("answered")) { if (!reporting && ride?.s("id") == next.s("id")) ride = null; return }
        if (ride != null || !seen.add(id)) return
        me = role; ride = next; NativeSound.play("message")
    }

    /** Notification touchée : la question revient, même si elle avait été fermée. */
    fun reopen() { seen.clear() }
}

@Composable
fun StopCheckHost() {
    val ride = StopCheck.ride ?: return
    val me = StopCheck.me
    val close = { StopCheck.reporting = false; StopCheck.ride = null }
    fun answer(value: String) { AppScope.launch { try { NativeAPI.call("POST", "/rides/${ride.s("id")}/stop-check", Json().put("id", ride.o("fare").o("stopCheck").s("id")).put("answer", value)) } catch (_: Exception) { } } }
    FullSheet(close, "Tout va bien ?") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("La voiture est arrêtée depuis quelques minutes. ${if (me == "driver") "Le client" else "Le chauffeur"} ne verra pas votre réponse.", style = txt(15f, color = Theme.muted))
            GoldButton("Tout va bien") { answer("ok"); close() }
            EmergencyButtons()
            GoldButton("Écrire au 114 par SMS", filled = false) { Browser.sms("114") }
            GoldButton("Partager mon trajet", filled = false) { shareTrip(ride) }
            GoldButton("Signaler un problème", filled = false, danger = true) { StopCheck.reporting = true; answer("help") }
        }
    }
    if (StopCheck.reporting) { if (me == "driver") ConversationSheet(null, true, onClose = { StopCheck.reporting = false }) { StopCheck.reporting = false } else RiderReportSheet(ride) { StopCheck.reporting = false } }
}
