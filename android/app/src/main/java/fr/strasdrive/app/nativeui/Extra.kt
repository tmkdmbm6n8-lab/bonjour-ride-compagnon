package fr.strasdrive.app.nativeui

import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Alignment
import kotlinx.coroutines.delay
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import org.json.JSONArray
import java.util.Calendar
import java.util.Date
import java.util.Locale

// MARK: Devenir chauffeur

@Composable
fun BecomeDriverView() {
    val scope = rememberCoroutineScope()
    var confirmed by remember { mutableStateOf(setOf<String>()) }
    var status by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { status = NativeAPI.call("GET", "/users/me/driver-application").o("application").s("status") } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    Screen("Devenir chauffeur") {
        if (loading) LoadingBox()
        ErrorText(error)
        if (status.isNotEmpty()) {
            SdCard { Text(if (status == "pending") "Votre candidature est en cours d’examen." else "Statut de votre candidature : $status.", style = txt(15f, color = Theme.accent)) }
        } else if (!loading) {
            Text("Confirmez que vous possédez tous les documents obligatoires :", style = txt(15f, color = Theme.muted))
            for (spec in driverDocSpecs.filter { it.type != "technical_inspection" }) {
                SdSwitchRow(spec.label, confirmed.contains(spec.type), { on -> confirmed = if (on) confirmed + spec.type else confirmed - spec.type })
            }
            GoldButton("Envoyer ma candidature", loading = sending) {
                sending = true; error = ""
                scope.launch {
                    try {
                        val res = NativeAPI.call("POST", "/users/me/driver-application", json("confirmedDocuments" to JSONArray(confirmed.toList())))
                        status = res.o("application").s("status", "pending")
                        Session.refreshUser()
                    } catch (e: Exception) { error = e.userMessage() }
                    sending = false
                }
            }
        }
    }
}

// MARK: Chauffeur : Gold, profil, notes

private val goldTint = rgb(0xE5B869)

/** Carte de membre Gold, avantages, puis carte bancaire, factures et résiliation. */
@Composable
fun GoldView() {
    val scope = rememberCoroutineScope()
    var account by remember { mutableStateOf<Json?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var info by remember { mutableStateOf("") }
    var form by remember { mutableStateOf<PayForm?>(null) }
    var confirmCancel by remember { mutableStateOf(false) }
    var bills by remember { mutableStateOf(false) }
    val price = euro((account?.d("monthlyCents", 1999.0) ?: 1999.0) / 100)
    fun day(iso: String) = parseIso(iso)?.let { formatDate(it, "d MMMM yyyy") }.orEmpty()

    suspend fun load(body: Json, quiet: Boolean = false) {
        if (busy) return
        busy = true; error = ""; info = ""
        try {
            val res = try { NativeAPI.call("POST", "/drivers/me/gold/account", body) }
                catch (e: Exception) { if (quiet) NativeAPI.call("GET", "/drivers/me/gold/account") else throw e }
            if (res.present("form")) {
                val f = res.o("form"); val setup = f.s("type") == "setup"
                form = PayForm(if (setup) "Carte de l’abonnement" else "Activer Gold", if (setup) "Enregistrer la carte" else "Payer $price par mois", f.s("type"), f)
            }
            if (res.present("account")) account = res.o("account")
            info = res.s("message")
        } catch (e: Exception) { error = e.userMessage() }
        busy = false
    }
    fun act(action: String) { scope.launch { load(json("action" to action)) } }
    LaunchedEffect(Unit) { load(json("action" to "refresh"), quiet = true) }

    Screen("Gold") {
        val a = account
        if (a == null && error.isEmpty()) LoadingBox()
        ErrorText(error)
        if (a == null) { if (error.isNotEmpty()) RpButton("Réessayer", white = false, busy = busy) { act("refresh") } }
        else {
            val status = a.s("status"); val ending = a.b("canceling") && a.b("gold")
            val subscribed = status in listOf("trialing", "active", "past_due")
            // Accès sans abonnement payant : rien à payer ni à résilier.
            val free = a.b("included") && !subscribed
            val member = subscribed || free
            val label = when { free -> "Actif"; ending -> "Résilié"; status == "trialing" -> "Essai gratuit"; status == "past_due" -> "Paiement refusé"; else -> "Actif" }
            val tint = when { status == "past_due" -> Theme.danger; ending -> Theme.warning; else -> Theme.ok }
            val sentence = when {
                free -> ""
                ending -> "Actif jusqu’au ${day(a.s("endsAt"))}, puis plus aucun prélèvement."
                a.b("apple") -> "Actif jusqu’au ${day(a.s("endsAt"))}, puis renouvelé par Apple."
                status == "trialing" -> if (a.present("renewsAt")) "Gratuit jusqu’au ${day(a.s("renewsAt"))}, puis $price par mois." else "Gratuit jusqu’au ${day(a.s("endsAt"))}."
                status == "active" -> "Prochain paiement le ${day(a.s("renewsAt"))}"
                status == "past_due" -> "Votre banque a refusé le dernier paiement. Changez de carte pour garder Gold."
                else -> "Sans engagement"
            }
            val shape = RoundedCornerShape(22.dp)
            Box(
                Modifier.fillMaxWidth().heightIn(min = 200.dp).clip(shape).background(Brush.linearGradient(listOf(rgb(0x3A2C12), rgb(0x14100A), Color.Black))).border(1.dp, rgb(0x6B5426), shape),
            ) {
                Icon(Lucide.Crown, null, tint = goldTint.copy(alpha = 0.13f), modifier = Modifier.align(Alignment.TopEnd).offset(x = 34.dp, y = (-26).dp).size(220.dp))
                Column(Modifier.matchParentSize().padding(20.dp), verticalArrangement = Arrangement.SpaceBetween) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("StrasDrive ", style = txt(17f, FontWeight.Bold)); Text("Gold", style = txt(17f, FontWeight.Bold, goldTint)); Grow()
                        if (member) Pill(label, tint, 13.sp) else Icon(Lucide.Crown, null, tint = goldTint, modifier = Modifier.size(22.dp))
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(if (member) Session.name.ifEmpty { "Membre Gold" } else "$price par mois", style = txt(22f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (sentence.isNotEmpty()) Text(sentence, style = txt(14f, color = rgb(0xE6DCC6)))
                    }
                }
            }
            OkText(info)
            if (member) RpTitle("Vos avantages")
            RpBox {
                GoldBenefit(Lucide.QrCode, "0 % sur vos clients favoris", "")
                if (!free) { RpLine(); GoldBenefit(Lucide.Percent, "5 % sur les autres courses", if (member) "" else "Au lieu de 10 %") }
                RpLine(); GoldBenefit(Lucide.Clock, "45 secondes pour vous seul", if (member) "" else "Quand un client favori commande")
                RpLine(); GoldBenefit(Lucide.TrainFront, "Gare et aéroport en direct", if (member) "" else "Arrivées et départs des trains et avions")
            }
            if (!member) {
                val trial = a.b("trialAvailable")
                RpButton(if (trial) "Essayer ${a.i("trialDays", 7)} jours gratuits" else "Activer Gold · $price par mois", busy = busy) { act("start") }
                DpNote(if (trial) "Sans carte. Ensuite $price par mois.\nCommission réduite dès le premier paiement." else "Sans engagement, résiliable ici à tout moment.")
            }
            val invoices = a.a("invoices")
            // Abonnement pris sur iPhone : payé, changé et résilié chez Apple.
            if (subscribed && a.b("apple")) DpNote("Abonnement géré par Apple. Pour le résilier : réglages de votre compte Apple, puis Abonnements.")
            else if (subscribed || invoices.isNotEmpty()) RpBox {
                if (subscribed) { val card = a.o("card"); DpLink(Lucide.CreditCard, "Carte", value = if (card.isEmptyJson()) "Ajouter" else RiderCards.label(card)) { if (!busy) act("card") } }
                if (subscribed && invoices.isNotEmpty()) RpLine()
                if (invoices.isNotEmpty()) DpLink(Lucide.FileText, "Factures", value = "${invoices.size}") { bills = !bills }
                if (bills) for (f in invoices) {
                    RpLine()
                    val paid = f.s("status") == "paid"
                    Row(Modifier.fillMaxWidth().heightIn(min = 58.dp).clickable(enabled = f.s("pdf").isNotEmpty()) { Browser.open(f.s("pdf")) }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RpText(day(f.s("createdAt")), if (paid) "Payée" else "À payer", Modifier.weight(1f), tint = if (paid) Theme.muted else Theme.danger)
                        Text(euro(f.d("cents") / 100), style = txt(15f, FontWeight.Bold))
                        Icon(Lucide.Download, null, tint = Theme.muted, modifier = Modifier.size(18.dp))
                    }
                }
            }
            if (subscribed && !a.b("apple")) {
                if (a.b("canceling")) RpButton("Reprendre mon abonnement", busy = busy) { act("resume") }
                else Box(Modifier.fillMaxWidth().heightIn(min = 46.dp).clickable(enabled = !busy) { confirmCancel = true }, contentAlignment = Alignment.Center) { Text("Résilier", style = txt(15.5f, FontWeight.Bold, Theme.danger)) }
            }
        }
    }
    form?.let { f ->
        PaySheet(f, { form = null }) { card -> scope.launch { load(if (f.type == "setup") json("action" to "card-save", "paymentMethodId" to card) else json("action" to "refresh")) } }
    }
    if (confirmCancel) ConfirmDialog("Résilier StrasDrive Gold ?", "Vous gardez Gold jusqu’à la fin de la période en cours. Rien ne sera prélevé ensuite.", "Résilier", cancel = "Garder Gold", onConfirm = { act("cancel") }, onDismiss = { confirmCancel = false })
}

@Composable
private fun GoldBenefit(icon: ImageVector, title: String, text: String) = Row(Modifier.fillMaxWidth().heightIn(min = 54.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
    Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp))
    RpText(title, text, Modifier.weight(1f))
}

private fun thousands(value: Int) = java.text.NumberFormat.getIntegerInstance(Locale.FRANCE).format(value)
private fun note2(value: Double) = String.format(Locale.FRANCE, "%.2f", value)

/** Mon profil : badge obtenu en haut à droite, trois chiffres, les sept distinctions. */
@Composable
fun DriverProfileView() {
    val nav = LocalNav.current
    var data by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { data = NativeAPI.call("GET", "/drivers/me/achievements") } catch (e: Exception) { error = e.userMessage() }
    }
    Screen("Mon profil") {
        val d = data
        ErrorText(error)
        if (d == null) { if (error.isEmpty()) LoadingBox() }
        else {
            val badges = d.o("achievements").a("badges"); val stars = d.o("achievements").i("count")
            val current = badges.lastOrNull { it.b("earned") }; val next = badges.firstOrNull { !it.b("earned") }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                Avatar(d.s("name"), d.s("avatar"), 56)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(d.s("name"), style = txt(18f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${d.o("vehicle").s("make")} ${d.o("vehicle").s("model")}".trim(), style = txt(13f, color = Theme.muted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (d.present("memberSince")) Text("Depuis ${isoFormat(d.s("memberSince"), "MMMM yyyy")}", style = txt(13f, color = Theme.muted))
                }
                if (current != null) StarBadge(current.i("threshold"))
                else Box(Modifier.size(88.dp).drawBehind { drawCircle(rgb(0x3A3A40), radius = size.minDimension / 2 - 1.dp.toPx(), style = Stroke(2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 5.dp.toPx())))) }, contentAlignment = Alignment.Center) {
                    Icon(Lucide.Award, "Pas encore de badge", tint = rgb(0x55585F), modifier = Modifier.size(28.dp))
                }
            }
            RpBox {
                Row(Modifier.fillMaxWidth().padding(vertical = 14.dp)) {
                    val average = d.o("rating")
                    Figure(if (average.present("average")) note2(average.d("average")) else "—", "note", Modifier.weight(1f).clickable { nav.push { RatingsView() } })
                    Figure(thousands(d.i("completedTrips")), "courses", Modifier.weight(1f))
                    Figure(thousands(stars), "étoiles", Modifier.weight(1f))
                }
            }
            RpTitle("Vos distinctions")
            RpBox {
                badges.forEachIndexed { index, badge ->
                    val earned = badge.b("earned"); val step = badge.i("threshold")
                    if (index > 0) RpLine()
                    Row(Modifier.fillMaxWidth().heightIn(min = 66.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                        StarBadge(step, earned = earned, size = 46.dp)
                        RpText(badge.s("name"), "${thousands(step)} étoiles", Modifier.weight(1f), titleTint = if (earned) Color.White else Theme.muted)
                        when {
                            step == current?.i("threshold") -> Text("Actuel", style = txt(13f, FontWeight.Bold), modifier = Modifier.clip(CircleShape).background(Color.White.copy(alpha = 0.12f)).padding(horizontal = 12.dp, vertical = 6.dp))
                            earned -> Icon(Lucide.CircleCheck, "Obtenu", tint = Theme.ok, modifier = Modifier.size(19.dp))
                            step == next?.i("threshold") -> Text("${thousands(stars)} / ${thousands(step)}", style = txt(14f))
                            else -> Icon(Lucide.Lock, null, tint = rgb(0x55585F), modifier = Modifier.size(17.dp))
                        }
                    }
                }
            }
            DpNote("Toutes les notes comptent : 5 étoiles + 4 étoiles = 9. Elles s’ajoutent 12 heures après la course.")
            RpBox { DpLink(Lucide.UserRound, "Mes informations") { nav.push { RiderAccountView("driver") } } }
        }
    }
}

@Composable
private fun Figure(value: String, name: String, modifier: Modifier) = Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
    Text(value, style = txt(20f, FontWeight.Bold)); Text(name, style = txt(13f, color = Theme.muted), maxLines = 1)
}

/** Mes notes : la note en très grand, puis les avis ; un anneau tant qu'il manque des notes. */
@Composable
fun RatingsView() {
    var data by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        try { data = NativeAPI.call("GET", "/drivers/me/ratings") } catch (e: Exception) { error = e.userMessage() }
    }
    Screen("Mes notes") {
        val d = data
        ErrorText(error)
        if (d == null) { if (error.isEmpty()) LoadingBox() }
        else {
            val threshold = maxOf(1, d.i("threshold", 50)); val count = d.i("count")
            if (d.b("locked")) {
                val missing = maxOf(1, threshold - count)
                Column(Modifier.fillMaxWidth().padding(top = 56.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.size(180.dp).drawBehind {
                        val line = 10.dp.toPx(); val inset = androidx.compose.ui.geometry.Offset(line / 2, line / 2)
                        val box = androidx.compose.ui.geometry.Size(size.width - line, size.height - line)
                        drawArc(rgb(0x2A2A2E), 0f, 360f, false, inset, box, style = Stroke(line))
                        if (count > 0) drawArc(Color.White, -90f, 360f * minOf(1f, count.toFloat() / threshold), false, inset, box, style = Stroke(line, cap = StrokeCap.Round))
                    }, contentAlignment = Alignment.Center) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("$count", style = txt(42f, FontWeight.Bold)); Text("sur $threshold", style = txt(14f, color = Theme.muted))
                        }
                    }
                    Text("Encore $missing note${if (missing > 1) "s" else ""}", style = txt(21f, FontWeight.Bold), modifier = Modifier.padding(top = 26.dp, bottom = 6.dp))
                    Text("Le détail de vos notes et les avis s’ouvrent à partir de $threshold notes.", style = txt(15f, color = Theme.muted), textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 20.dp))
                }
            } else {
                val five = d.a("distribution").firstOrNull { it.i("stars") == 5 }?.i("count") ?: 0
                Column(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(if (d.present("average")) note2(d.d("average")) else "—", style = txt(74f, FontWeight.Bold).copy(lineHeight = 78.sp, letterSpacing = (-3).sp))
                    Text("★★★★★", style = txt(21f).copy(letterSpacing = 7.sp))
                    Text("$count note${if (count > 1) "s" else ""}, dont $five à 5 étoiles", style = txt(15f, color = Theme.muted))
                }
                val comments = d.a("comments")
                for (c in comments) RpBox {
                    Column(Modifier.padding(vertical = 13.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text("★".repeat(c.i("stars", 5).coerceIn(1, 5)), style = txt(13f).copy(letterSpacing = 3.sp))
                        Text(c.s("text", c.s("comment")), style = txt(15f))
                    }
                }
                if (comments.isEmpty()) DpNote("Aucun avis écrit pour le moment.")
                DpNote("Avis anonymes, affichés après 12 heures")
            }
        }
    }
}
