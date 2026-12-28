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

/** Une note basse due à une cause extérieure ne compte pas dans la moyenne du chauffeur. */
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
fun MenuCard(icon: ImageVector, title: String, subtitle: String, highlighted: Boolean = false, danger: Boolean = false, count: Int = 0, onClick: () -> Unit) {
    val shape = RoundedCornerShape(18.dp)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 54.dp).clip(shape).background(Theme.card).border(1.dp, if (highlighted) Color.White.copy(alpha = 0.6f) else Theme.cardLine, shape)
            .clickable { onClick() }.padding(horizontal = 14.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(38.dp).clip(RoundedCornerShape(12.dp)).background(if (highlighted) Color.White else Color.White.copy(alpha = 0.11f)), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = if (highlighted) Color.Black else Color.White, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title, style = txt(16f, FontWeight.SemiBold))
            Text(subtitle, style = if (danger) txt(13f, FontWeight.SemiBold, Theme.danger) else txt(13f, color = Theme.muted))
        }
        if (count > 0) Box(Modifier.size(23.dp).clip(androidx.compose.foundation.shape.CircleShape).background(rgb(0xFF3B30)), contentAlignment = Alignment.Center) { Text("$count", style = txt(13f, FontWeight.Bold, Color.White)) }
        Icon(Lucide.ChevronRight, null, tint = if (highlighted) Color.White else Theme.muted, modifier = Modifier.size(18.dp))
    }
}

// MARK: Assistance et sécurité

/** Questions fréquentes du chauffeur, fenêtre « ? » de l'accueil (mêmes textes que src/lib/driver-help.js). */
val driverFaq: List<Pair<String, String>> get() = listOf(driverTopics[1].items[0], driverTopics[2].items[0], driverTopics[1].items[1], driverTopics[0].items[0])

private class HelpTopic(val title: String, val icon: ImageVector, val items: List<Pair<String, String>>)

private val driverTopics = listOf(
    HelpTopic("Mes gains", Lucide.Wallet, listOf(
        "Quand sont versés mes gains ?" to "Chaque lundi, automatiquement et gratuitement, sur votre compte bancaire.",
        "Puis-je être payé avant lundi ?" to "Oui, à partir de 10 € : Menu, Portefeuille & Virements, « Sans attendre lundi ». Les frais s’affichent avant d’envoyer, et l’équipe valide la demande.",
        "Où voir le détail d’une course ?" to "Dans Revenus, touchez « Dernière course » : prix, commission et gain de chaque course.",
    )),
    HelpTopic("Les courses", Lucide.Route, listOf(
        "Comment sont attribuées les courses ?" to "Chaque course est proposée aux chauffeurs disponibles selon plusieurs critères, comme la distance jusqu'au client, la gamme du véhicule, leurs préférences et le partage des courses. Elle reste ouverte 15 secondes et le premier qui accepte la prend. Refuser ne vous pénalise jamais. Pour que chacun ait sa part, un chauffeur qui gagne nettement plus par heure en ligne que les autres peut laisser passer son tour. Si une attribution vous semble injuste, écrivez-nous : une personne la réexamine.",
        "Où est ma feuille de route ?" to "Dès qu’une course est acceptée et jusqu’à sa fin, touchez le bouton blanc avec un document, à gauche de la carte.",
        "À quoi sert le Mode Destination ?" to "Deux fois par jour, vous recevez les courses qui vont vers votre maison ou l’endroit choisi. Touchez l’épingle en haut à droite de l’accueil.",
    )),
    HelpTopic("Les espèces", Lucide.Banknote, listOf(
        "Puis-je refuser les espèces ?" to "Oui, à tout moment : touchez le billet en haut à droite de l’accueil, ou Menu, Préférences de course.",
        "Comment est prise la commission ?" to "Le client vous paie toute la course. La commission est retirée de votre solde, puis reprise sur vos courses payées par carte.",
    )),
    HelpTopic("Mes documents", Lucide.FileText, listOf(
        "Combien de temps prend la vérification ?" to "L’équipe vérifie chaque document à la main. Le point passe du gris au vert dès qu’il est validé.",
        "Un document expire, que faire ?" to "Il remonte dans « À faire » en haut de la page Documents, un mois avant la date. Touchez « Renouveler » et envoyez le nouveau.",
        "Je change de voiture, que faire ?" to "Menu, Véhicules, « Ajouter un véhicule ». Vous gardez l’actuelle pendant la vérification.",
    )),
)

private val MoonIcon = lucide("Moon", "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401")
private val PackageIcon = lucide("Package", "M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z", "M12 22V12", "M3.29 7L12 12L20.71 7", "m7.5 4.27 9 5.15")
private val ScaleIcon = lucide("Scale", "M12 3v18", "m19 8 3 8a5 5 0 0 1-6 0zV7", "M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1", "m5 8 3 8a5 5 0 0 1-6 0zV7", "M7 21h10")

/** Blocs repliables : titre toujours visible, texte au toucher. */
@Composable
fun DpFolds(items: List<Pair<String, String>>) = RpBox {
    items.forEachIndexed { index, item ->
        androidx.compose.runtime.key(item.first) {
            var open by remember { mutableStateOf(false) }
            if (index > 0) RpLine()
            Column(Modifier.fillMaxWidth().clickable { open = !open }.padding(vertical = 15.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(item.first, style = txt(15.5f, FontWeight.Bold), modifier = Modifier.weight(1f))
                    Icon(Lucide.ChevronDown, null, tint = Theme.muted, modifier = Modifier.size(18.dp).rotate(if (open) 180f else 0f))
                }
                AnimatedVisibility(open) { Text(item.second, style = txt(14.5f, color = rgb(0xC9CCD4)).copy(lineHeight = 21.sp), modifier = Modifier.padding(top = 10.dp)) }
            }
        }
    }
}

/** « Assistance » : chercher ou toucher un sujet, sinon écrire à l'équipe. */
@Composable
fun DriverSupportView(onClose: (() -> Unit)? = null) {
    var query by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf<HelpTopic?>(null) }
    var write by remember { mutableStateOf<TeamNote?>(null) }
    var idea by remember { mutableStateOf(false) }
    fun plain(text: String) = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase(Locale.FRANCE)
    val words = plain(query).split(Regex("\\s+")).filter { it.length > 1 }
    val found = if (words.isEmpty()) null else driverTopics.flatMap { it.items }.filter { item -> val text = plain(item.first + " " + item.second); words.all { text.contains(it) } }
    val team: @Composable () -> Unit = {
        RpTitle("Pas trouvé ?")
        RpBox {
            DpLink(Lucide.MessageSquare, "Écrire à l’équipe") { write = TeamNote("Autre demande", "Écrire à l’équipe") }
            RpLine()
            DpLink(Lucide.Lightbulb, "Proposer une idée") { idea = true }
            RpLine()
            DpLink(Lucide.Flag, "Signaler un problème") { write = TeamNote("Problème de GPS ou d’application", "Signaler un problème") }
        }
    }
    Box(Modifier.fillMaxSize()) {
        val opened = topic
        if (opened != null) {
            androidx.activity.compose.BackHandler(enabled = LocalTabActive.current) { topic = null }
            Screen(opened.title, onClose = { topic = null }) { DpFolds(opened.items); team() }
        } else Screen("Assistance", onClose = onClose) {
            Text("Comment vous aider ?", style = txt(21f, FontWeight.Bold))
            Row(
                Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(androidx.compose.foundation.shape.CircleShape).background(Theme.card).border(1.dp, frameLine, androidx.compose.foundation.shape.CircleShape).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Icon(Lucide.Search, null, tint = Theme.muted, modifier = Modifier.size(19.dp))
                androidx.compose.foundation.text.BasicTextField(
                    query, { query = it }, singleLine = true, textStyle = txt(16f), cursorBrush = androidx.compose.ui.graphics.SolidColor(Color.White), modifier = Modifier.weight(1f),
                    decorationBox = { inner -> Box { if (query.isEmpty()) Text("Chercher une réponse", style = txt(16f, color = Theme.muted)); inner() } },
                )
            }
            if (found != null) {
                if (found.isEmpty()) RpEmpty("Rien trouvé. Écrivez-nous, on vous répond dans Inbox.") else DpFolds(found)
            } else for (pair in driverTopics.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (item in pair) DpTile(item.icon, item.title, Modifier.weight(1f)) { topic = item }
            }
            team()
        }
        if (idea) FeedbackModal("idea") { idea = false }
    }
    write?.let { WriteTeam(it, { write = null }) }
}

private class SafetyPage(val title: String, val steps: List<Pair<String, String>> = emptyList(), val folds: List<Pair<String, String>> = emptyList(), val text: String = "", val report: String = "Signaler un problème", val subject: String = "Course et prise en charge")

private object SafetyPages {
    val accident = SafetyPage("Accident", steps = listOf("Arrêtez-vous" to "Feux de détresse, tout le monde à l’abri.", "Un blessé ? Appelez le 112" to "Ne le déplacez pas.", "Remplissez un constat" to "Prenez aussi des photos.", "Prévenez votre assureur" to "Puis signalez-nous l’accident."))
    val angry = SafetyPage("Client agressif", text = "Ne répondez pas à la provocation. Arrêtez-vous dans un endroit éclairé et fréquenté, puis demandez-lui de descendre. En cas de menace, sortez du véhicule si vous le pouvez et appelez le 17. Signalez-nous ensuite la course.")
    val lost = SafetyPage("Objet oublié", text = "Gardez-le en lieu sûr et signalez-le-nous avec l’heure de la course : nous ferons le lien avec le client. N’utilisez jamais le téléphone ou les papiers trouvés.", report = "Signaler l’objet", subject = "Objet oublié")
    val tired = SafetyPage("Fatigue", text = "Passez hors ligne et faites une pause. Sur un long trajet, arrêtez-vous au moins toutes les 2 heures. Une course refusée ne vous pénalise pas.")
    val habits = SafetyPage("Les bons réflexes", folds = listOf(
        "Avant la course" to "Vérifiez le prénom du client avant qu’il monte. Contrôlez les ceintures, les pneus et la propreté du véhicule. Réglez le GPS à l’arrêt.",
        "Pendant la course" to "Ceinture pour tous, téléphone sur son support, limitations respectées. Les enfants de moins de 10 ans voyagent à l’arrière, si possible dans un siège adapté à leur taille.",
        "Après la course" to "Déposez le client dans un endroit sûr, côté trottoir. Regardez la banquette arrière avant de repartir et terminez la course dans l’app.",
    ))
    val charter = SafetyPage("Charte du chauffeur", folds = listOf(
        "Respect et accueil" to "Aucune discrimination : origine, religion, handicap, genre ou destination. Un chien guide ou d’assistance est toujours accepté. Le numéro et l’adresse d’un client ne servent qu’à la course.",
        "Tolérance zéro" to "Alcool, stupéfiants, violence, harcèlement ou prêt de votre compte à une autre personne : votre compte peut être suspendu.",
        "Règles VTC" to "Réservation obligatoire avant chaque prise en charge : pas de maraude, même si on vous fait signe. Carte professionnelle, macaron, assurance et justificatif de réservation à présenter en cas de contrôle. Pendant la course, votre feuille de route s'ouvre avec le bouton blanc sur la carte.",
    ))
}

@Composable
private fun EmergencyCall() = Row(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(rgb(0xC93A3A)).clickable { Browser.dial("112") }.padding(18.dp),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
) {
    Icon(Lucide.Phone, null, tint = Color.White, modifier = Modifier.size(23.dp))
    Column {
        Text("Appeler les secours", style = txt(18f, FontWeight.Bold))
        Text("112 · gratuit, 24 h/24", style = txt(13.5f, color = Color.White.copy(alpha = 0.85f)))
    }
}

/** « Sécurité » : on touche ce qui arrive ; les secours restent à un geste. */
@Composable
fun SafetyView() {
    var page by remember { mutableStateOf<SafetyPage?>(null) }
    var write by remember { mutableStateOf<TeamNote?>(null) }
    fun report(p: SafetyPage) { write = TeamNote(p.subject, p.report) }
    val p = page
    if (p != null) {
        androidx.activity.compose.BackHandler(enabled = LocalTabActive.current) { page = null }
        Screen(p.title, onClose = { page = null }) {
            if (p.steps.isNotEmpty()) RpBox { p.steps.forEachIndexed { i, step -> if (i > 0) RpLine(); RpStep("${i + 1}", step.first, step.second) } }
            else if (p.folds.isNotEmpty()) DpFolds(p.folds)
            else RpPanel { Text(p.text, style = txt(15.5f).copy(lineHeight = 23.sp)) }
            if (p.folds.isEmpty()) { EmergencyCall(); RpButton(p.report, icon = Lucide.Flag, white = false) { report(p) } }
        }
    } else Screen("Sécurité") {
        RpTitle("Que se passe-t-il ?")
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DpTile(Lucide.CarFront, "J’ai un accident", Modifier.weight(1f)) { page = SafetyPages.accident }
            DpTile(Lucide.ShieldAlert, "Un client est agressif", Modifier.weight(1f)) { page = SafetyPages.angry }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DpTile(PackageIcon, "Un objet a été oublié", Modifier.weight(1f)) { page = SafetyPages.lost }
            DpTile(MoonIcon, "Je me sens fatigué", Modifier.weight(1f)) { page = SafetyPages.tired }
        }
        EmergencyCall()
        Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            for ((number, name) in listOf("15" to "SAMU", "17" to "Police", "18" to "Pompiers", "114" to "Par SMS")) Column(
                Modifier.weight(1f).heightIn(min = 62.dp).clip(RoundedCornerShape(16.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(16.dp))
                    .clickable { if (number == "114") Browser.sms(number) else Browser.dial(number) }.padding(vertical = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) { Text(number, style = txt(18f, FontWeight.Bold)); Text(name, style = txt(12.5f, color = Theme.muted), maxLines = 1) }
        }
        RpBox {
            DpLink(Lucide.Flag, "Signaler un problème") { report(SafetyPages.accident) }
            RpLine()
            DpLink(Lucide.CircleCheck, "Les bons réflexes") { page = SafetyPages.habits }
            RpLine()
            DpLink(ScaleIcon, "Charte du chauffeur") { page = SafetyPages.charter }
        }
    }
    write?.let { WriteTeam(it, { write = null }) }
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
                    InfoRow("Départ", r.o("pickup").s("address")); for (stop in r.a("stops")) InfoRow("Arrêt", stop.s("address")); InfoRow("Arrivée prévue", r.o("dropoff").s("address")); InfoRow("Total", euro(r.o("fare").d("total")))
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
                Text(if (dispute) "Votre litige est ouvert. L’assistant automatique vous répond dans Menu → Assistance, et un responsable reprend si une décision est nécessaire." else "Votre signalement a été envoyé à l’assistance StrasDrive.", style = txt(16f))
                GoldButton("Fermer") { onDismiss() }
            } else {
                Text(if (dispute) "Que s’est-il passé ?" else "Choisissez ce qui correspond à la situation. En cas de danger, appelez le 112 : ce message ne prévient pas les secours.", style = txt(14.5f, color = Theme.muted))
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.card).border(1.dp, rgb(0x2F2F33), RoundedCornerShape(18.dp))) {
                    (if (dispute) DISPUTE_REASONS else REPORT_REASONS).forEachIndexed { i, (key, label) ->
                        if (i > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(rgb(0x2F2F33)))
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
    if (StopCheck.reporting) { if (me == "driver") ConversationSheet(null, null, onClose = { StopCheck.reporting = false }) { } else RiderReportSheet(ride) { StopCheck.reporting = false } }
}
