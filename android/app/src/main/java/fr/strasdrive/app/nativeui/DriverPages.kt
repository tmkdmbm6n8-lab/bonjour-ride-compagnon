package fr.strasdrive.app.nativeui

import android.app.DatePickerDialog
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.text.Normalizer
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

// Pages du Menu chauffeur : Virements, Préférences, Véhicules, Documents (mêmes pages que le site et l'iPhone).

private fun dayText(day: LocalDate, pattern: String) = day.format(DateTimeFormatter.ofPattern(pattern, Locale.FRANCE))
private fun dayOf(text: String): LocalDate? = try { LocalDate.parse(text) } catch (_: Exception) { null }

// MARK: Virements

/** Mêmes règles que src/lib/withdrawals.js ; le serveur recalcule toujours. */
private class Quote(val debit: Double, val fee: Double, val amount: Double)
private fun withdrawalQuote(value: String, balance: Double): Quote {
    val text = value.trim().replace(',', '.')
    if (!Regex("\\d+(\\.\\d{1,2})?").matches(text)) throw NativeError("Indiquez un montant avec deux décimales au maximum.")
    val cents = Math.round(text.toDouble() * 100)
    if (cents < 1000) throw NativeError("Le minimum de retrait est de 10 €.")
    if (cents > Math.round(balance * 100)) throw NativeError("Le montant dépasse votre solde disponible.")
    val feeCents = maxOf(100L, maxOf(50L, Math.round(cents * 0.01)) + 50L)
    return Quote(cents / 100.0, feeCents / 100.0, (cents - feeCents) / 100.0)
}

private fun payoutState(p: Json): Pair<String, Color> {
    val bank = p.o("bank").s("bank_status")
    return when {
        bank in listOf("failed", "canceled", "reversed") || p.s("status") == "failed" -> "Refusé, recrédité" to Theme.danger
        bank == "manual_review" -> "Vérification en cours" to Theme.warning
        (if (bank.isNotEmpty()) bank == "paid" else p.s("status") == "paid") -> "Reçu" to Theme.muted
        else -> "En route" to Theme.warning
    }
}
private fun moveName(type: String) = when (type) {
    "topup" -> "Recharge"; "ride_payment" -> "Paiement de course"; "ride_earning" -> "Gain de course"; "tip" -> "Pourboire"; "refund" -> "Remboursement"; "cancellation_fee" -> "Frais d’annulation"
    "payout" -> "Virement vers votre banque"; "payout_fee" -> "Frais de retrait"; "payout_reversal" -> "Virement refusé, recrédité"; "cash_commission" -> "Commission, course en espèces"; else -> type
}

@Composable
fun PayoutsView() {
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    var amount by remember { mutableStateOf("") }
    var all by remember { mutableStateOf(false) }
    var moves by remember { mutableStateOf(false) }
    suspend fun load() {
        try { status = NativeAPI.call("GET", "/drivers/me/payouts"); error = "" }
        catch (e: CancellationException) { throw e } catch (_: Exception) { error = "Impossible de charger vos virements." }
    }
    LaunchedEffect(Unit) { load() }
    fun act(action: String) {
        if (busy) return
        busy = true; error = ""; note = ""
        scope.launch {
            try {
                val res = NativeAPI.call("POST", "/drivers/me/payouts", json("action" to action, "amount" to amount))
                if (action == "onboard") Browser.open(res.s("url")) { scope.launch { load() } }
                else { asking = false; amount = ""; note = "Demande envoyée. L’équipe la valide avant l’envoi."; load() }
            } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    Screen("Virements") {
        val s = status
        if (s == null) {
            if (error.isEmpty()) LoadingBox() else { ErrorText(error); RpButton("Réessayer", white = false) { scope.launch { load() } } }
            return@Screen
        }
        val today = parisToday()
        val monday = dayOf(isoFormat(s.s("nextPayoutAt"), "yyyy-MM-dd")) ?: today
        val left = ChronoUnit.DAYS.between(today, monday)
        val balance = s.d("balance")
        val withdrawals = s.o("withdrawals")
        val pending = withdrawals.a("requests").firstOrNull { it.s("status") in listOf("pending", "processing") }
        val ready = s.b("configured") && s.b("connected") && s.b("detailsSubmitted") && s.b("payoutsEnabled")
        val canAsk = ready && s.b("canCashOut") && withdrawals.b("available") && pending == null && balance >= 10
        val full = try { withdrawalQuote(String.format(Locale.US, "%.2f", balance), balance) } catch (_: Exception) { null }
        RpBox {
            Column(Modifier.padding(vertical = 16.dp)) {
                Text(if (balance < 0) "À reprendre sur vos prochaines courses" else "Prochain virement", style = txt(13.5f, color = Theme.muted))
                Row(Modifier.fillMaxWidth().padding(top = 2.dp), verticalAlignment = Alignment.Bottom) {
                    Text(euro(balance), style = txt(38f, FontWeight.Bold, if (balance < 0) Theme.danger else Color.White), maxLines = 1, modifier = Modifier.weight(1f))
                    Text(if (left == 1L) "demain" else "dans $left jours", style = txt(15f), modifier = Modifier.padding(bottom = 6.dp))
                }
                Row(Modifier.fillMaxWidth().padding(vertical = 14.dp)) {
                    for (i in 6L downTo 0L) {
                        val day = monday.minusDays(i); val pay = day == monday; val now = day == today
                        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(7.dp)) {
                            Text(day.dayOfWeek.getDisplayName(TextStyle.NARROW, Locale.FRANCE).uppercase(Locale.FRANCE), style = txt(12f, color = Theme.muted))
                            Box(Modifier.size(36.dp).clip(CircleShape).background(if (pay) Theme.ok else if (now) Color.White else rgb(0x242428)), contentAlignment = Alignment.Center) {
                                Text("${day.dayOfMonth}", style = txt(14f, FontWeight.Bold, if (pay || now) Color.Black else Theme.muted))
                            }
                        }
                    }
                }
                RpLine()
                Row(Modifier.padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Lucide.CircleCheck, null, tint = Theme.ok, modifier = Modifier.size(18.dp))
                    Text("Virement gratuit", style = txt(15f, FontWeight.Bold, Theme.ok)); Text("chaque lundi", style = txt(13.5f, color = Theme.muted))
                }
            }
        }
        if (!asking) ErrorText(error)
        if (note.isNotEmpty()) OkText(note)
        RpBox {
            Row(Modifier.fillMaxWidth().heightIn(min = 66.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Lucide.Zap, null, tint = Color.White, modifier = Modifier.size(20.dp))
                RpText("Sans attendre lundi", when {
                    pending != null -> "${euro(pending.d("debit"))} · frais ${euro(pending.d("fee"))}"
                    canAsk && full != null -> "Frais ${euro(full.fee)}"
                    !ready -> "Ajoutez d’abord votre compte bancaire"
                    balance < 10 -> "À partir de 10 € de solde"
                    else -> "Bientôt disponible"
                }, Modifier.weight(1f))
                if (pending != null) Text(if (pending.s("status") == "pending") "En attente" else "En route", style = txt(13f, FontWeight.Bold, Theme.warning), modifier = Modifier.clip(CircleShape).background(Theme.warning.copy(alpha = 0.17f)).padding(horizontal = 12.dp, vertical = 7.dp))
                else RpSmall("Demander", white = true, enabled = canAsk && !busy) { amount = String.format(Locale.FRANCE, "%.2f", balance); error = ""; asking = true }
            }
        }
        RpBox {
            if (s.b("configured")) {
                val value = when { !s.b("connected") || !s.b("detailsSubmitted") -> "Ajouter"; !s.b("payoutsEnabled") -> "En vérification"; s.s("bankLast4").isNotEmpty() -> "•••• ${s.s("bankLast4")}"; else -> "Ajouté" }
                DpLink(DriverIcons.Landmark, "Compte bancaire", value, if (ready) Theme.muted else Theme.warning) { act("onboard") }
                RpLine()
            }
            DpLink(DriverIcons.ListOrdered, "Mouvements du solde") { moves = true }
        }
        val payouts = s.a("payouts")
        if (payouts.isNotEmpty()) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { RpTitle("Virements reçus") }
                if (payouts.size > 3 && !all) Text("Tout voir", style = txt(14f, color = Theme.muted), modifier = Modifier.clickable { all = true }.padding(8.dp))
            }
            RpBox {
                payouts.take(if (all) 100 else 3).forEachIndexed { i, p ->
                    if (i > 0) RpLine()
                    val (name, tint) = payoutState(p)
                    val fee = if (p.o("bank").present("charged_fee_cents")) p.o("bank").d("charged_fee_cents") / 100 else p.d("fee")
                    Row(Modifier.fillMaxWidth().heightIn(min = 66.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RpIcon(DriverIcons.Landmark)
                        RpText(upperFirst(isoFormat(p.s("created_at"), "EEEE d MMMM")), name + if (p.d("fee") > 0) " · frais ${euro(fee)}" else "", Modifier.weight(1f), tint = tint)
                        Text(euro(p.d("amount")), style = txt(15.5f, FontWeight.Bold))
                    }
                }
            }
        }
    }
    if (asking) RpSheet("Sans attendre lundi", { asking = false }) {
        val balance = status?.d("balance") ?: 0.0
        var problem = ""
        val quote = try { withdrawalQuote(amount, balance) } catch (e: Exception) { if (amount.isNotEmpty()) problem = e.userMessage(); null }
        Row(Modifier.fillMaxWidth().heightIn(min = 58.dp).clip(RoundedCornerShape(16.dp)).background(Theme.raised).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Montant", style = txt(15f, color = Theme.muted))
            BasicTextField(amount, { amount = it.take(10) }, textStyle = txt(20f, FontWeight.Bold).copy(textAlign = TextAlign.End), singleLine = true, cursorBrush = SolidColor(Color.White), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
            Text("€", style = txt(20f, FontWeight.Bold))
        }
        if (quote != null) RpBox { DpRow("Frais, au maximum", euro(quote.fee)); RpLine(); DpRow("Vous recevez", euro(quote.amount), Theme.ok) }
        else if (problem.isNotEmpty()) Text(problem, style = txt(14f, color = Theme.warning))
        ErrorText(error)
        RpButton("Envoyer la demande", busy = busy, enabled = quote != null) { act("request") }
        DpNote("L’équipe valide la demande. Le virement du lundi reste gratuit.")
    }
    if (moves) MovesSheet { moves = false }
}

@Composable
private fun MovesSheet(onDismiss: () -> Unit) {
    var list by remember { mutableStateOf<List<Json>?>(null) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { try { list = NativeAPI.call("GET", "/wallet").a("transactions") } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.userMessage() } }
    RpSheet("Mouvements du solde", onDismiss) {
        ErrorText(error)
        val found = list
        if (found == null) { if (error.isEmpty()) LoadingBox() }
        else if (found.isEmpty()) RpEmpty("Aucun mouvement pour le moment.")
        else RpBox {
            found.forEachIndexed { i, m ->
                if (i > 0) RpLine()
                val value = m.d("amount"); val ride = m.o("ride")
                val at = ride.s("date").ifEmpty { m.s("createdAt").ifEmpty { m.s("created_at") } }
                Row(Modifier.fillMaxWidth().heightIn(min = 62.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    RpText(moveName(m.s("type")), isoFormat(at, "d MMM, HH:mm") + if (m.s("type") == "cash_commission" && ride.d("total") > 0) " · course ${euro(ride.d("total"))}" else "", Modifier.weight(1f))
                    Text((if (value > 0) "+" else "−") + euro(Math.abs(value)), style = txt(15f, FontWeight.Bold, if (value > 0) Theme.ok else Color.White))
                }
            }
        }
    }
}

// MARK: Préférences

@Composable
private fun GreenSwitch(on: Boolean, label: String, enabled: Boolean, onClick: () -> Unit) = Box(
    Modifier.size(48.dp, 29.dp).clip(CircleShape).background(if (on) Theme.ok else rgb(0x3A3A40)).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 3.dp),
    contentAlignment = if (on) Alignment.CenterEnd else Alignment.CenterStart,
) { Box(Modifier.size(23.dp).clip(CircleShape).background(Color.White)) { Icon(Lucide.Check, label, tint = Color.Transparent, modifier = Modifier.size(1.dp)) } }

@Composable
private fun Family(text: String) = Text(text, style = txt(14f, color = Theme.muted), modifier = Modifier.padding(start = 2.dp, top = 4.dp))

private val PREF_CLASSES: Map<String, Pair<String, ImageVector>> = mapOf("economy" to ("Go" to Lucide.UserRound), "comfort" to ("Comfort" to Lucide.Armchair), "pet" to ("Pet" to Lucide.PawPrint), "xl" to ("XL" to Lucide.Users))
private class Limit(val key: String, val title: String, val free: String, val options: List<Double>, val digits: Int, val suffix: String, val note: String) {
    fun show(value: Double) = String.format(Locale.FRANCE, "%.${digits}f", value) + suffix
}
private val LIMITS = listOf(
    Limit("minRiderRating", "Note minimale du client", "Toutes", listOf(4.0, 4.3, 4.5, 4.7, 4.8), 1, "", "Un nouveau client, avec moins de 3 notes, reste toujours proposé."),
    Limit("minPayPerKm", "Gain minimum", "Libre", listOf(1.25, 1.5, 1.75, 2.0, 2.5), 2, " € / km", "Commission déduite, trajet jusqu’au client compris. Plus c’est haut, moins vous recevez de courses."),
)

@Composable
fun DriverPrefsView() {
    val scope = rememberCoroutineScope()
    var driver by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var open by remember { mutableStateOf<Limit?>(null) }
    var gps by remember { mutableStateOf(false) }
    // Pet et Espèces se changent aussi depuis l'accueil.
    OnSaved("/drivers/me/classes", "/drivers/me/preferences") { if (it.result.present("driver")) driver = it.result.o("driver") }
    LaunchedEffect(Unit) { try { driver = NativeAPI.call("GET", "/drivers/me").o("driver") } catch (e: CancellationException) { throw e } catch (_: Exception) { error = "Impossible de charger vos préférences." } }
    fun save(path: String, body: Json) {
        if (busy) return
        busy = true; error = ""
        scope.launch {
            try { driver = NativeAPI.call("PATCH", path, body).o("driver") } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    val d = driver
    val prefs = d?.o("tripPrefs") ?: Json()
    Screen("Préférences") {
        if (d == null) { if (error.isEmpty()) LoadingBox() else ErrorText(error); return@Screen }
        @Composable
        fun line(icon: ImageVector, title: String, detail: String = "", end: @Composable () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 62.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(icon, null, tint = Color.White, modifier = Modifier.size(20.dp)); RpText(title, detail, Modifier.weight(1f)); end()
        }
        val own = PREF_CLASSES[d.s("vehicleClass")] ?: PREF_CLASSES.getValue("economy")
        val accepted = d.strings("acceptsClasses")
        Family("Courses que je reçois")
        RpBox {
            line(own.second, own.first, "Votre gamme") { Text("Toujours", style = txt(14f, FontWeight.Bold, Theme.ok)) }
            for (cls in d.strings("lowerClasses")) key(cls) {
                val (name, icon) = PREF_CLASSES[cls] ?: (cls to Lucide.UserRound); val on = cls in accepted
                RpLine()
                line(icon, name) { GreenSwitch(on, "Courses $name", !busy) { save("/drivers/me/classes", Json().put("acceptsClasses", JSONArray(if (on) accepted - cls else accepted + cls))) } }
            }
        }
        val cash = if (prefs.present("acceptCash")) prefs.b("acceptCash") else true
        Family("Paiement")
        RpBox { line(Lucide.Banknote, "Espèces") { GreenSwitch(cash, "Accepter les espèces", !busy) { save("/drivers/me/preferences", json("tripPrefs" to json("acceptCash" to !cash))) } } }
        Family("Navigation")
        RpBox { DpLink(Lucide.Navigation, "Application GPS", NavApp.chosen?.title ?: "StrasDrive") { gps = true } }
        Family("Mes limites")
        RpBox {
            LIMITS.forEachIndexed { i, limit ->
                if (i > 0) RpLine()
                DpLink(if (i == 0) Lucide.Star else DriverIcons.Coins, limit.title, if (prefs.d(limit.key) > 0) limit.show(prefs.d(limit.key)) else limit.free) { open = limit }
            }
        }
        ErrorText(error)
        DpNote("Enregistré automatiquement")
    }
    if (gps) RpSheet("Application GPS", { gps = false }) {
        for (app in listOf<NavApp?>(null) + NavApp.entries) {
            val on = NavApp.chosen == app
            Row(
                Modifier.fillMaxWidth().heightIn(min = 68.dp).clip(RoundedCornerShape(16.dp)).background(if (on) rgb(0x1F1F23) else Color.Transparent)
                    .border(2.dp, if (on) Color.White else Color.Transparent, RoundedCornerShape(16.dp)).clickable { NavApp.chosen = app; gps = false }.padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                if (app != null) NavAppIcon(app, 42.dp)
                else Box(Modifier.size(42.dp).clip(RoundedCornerShape(11.dp)).background(Color.Black).border(1.dp, rgb(0x3A3A40), RoundedCornerShape(11.dp)), contentAlignment = Alignment.Center) { Icon(Lucide.Navigation, null, tint = Color.White, modifier = Modifier.size(22.dp)) }
                RpText(app?.title ?: "StrasDrive seulement", if (app == null) "La carte intégrée" else if (app.installed) "Un bouton en plus en course" else "Pas installée sur ce téléphone", Modifier.weight(1f))
                if (on) Icon(Lucide.Check, null, tint = Color.White, modifier = Modifier.size(22.dp))
            }
        }
        DpNote("L’application choisie apparaît sur la carte pendant vos courses. La carte StrasDrive reste votre navigation.")
    }
    open?.let { limit ->
        RpSheet(limit.title, { open = null }) {
            for (row in (listOf<Double?>(null) + limit.options).chunked(3)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (value in row) {
                    val on = if (value == null) prefs.d(limit.key) <= 0 else prefs.d(limit.key) == value
                    Box(Modifier.weight(1f).heightIn(min = 50.dp).clip(RoundedCornerShape(14.dp)).background(if (on) Color.White else rgb(0x242428)).clickable {
                        save("/drivers/me/preferences", json("tripPrefs" to json(limit.key to value))); open = null
                    }, contentAlignment = Alignment.Center) { Text(value?.let { limit.show(it).replace(" € / km", " €") } ?: limit.free, style = txt(15f, FontWeight.Bold, if (on) Color.Black else Color.White)) }
                }
            }
            DpNote(limit.note)
        }
    }
}

// MARK: Véhicules

private fun plateOf(value: String) = Normalizer.normalize(value, Normalizer.Form.NFKC).uppercase(Locale.FRANCE).filter { it.isLetterOrDigit() }
fun plateText(value: String): String { val p = plateOf(value); return if (Regex("[A-Z]{2}\\d{3}[A-Z]{2}").matches(p)) "${p.take(2)}-${p.substring(2, 5)}-${p.substring(5)}" else p }
private fun carName(car: Json) = "${car.s("make")} ${car.s("model")}".trim().ifEmpty { car.s("plate") }

/** La vraie photo ajoutée par StrasDrive, sinon le dessin à la couleur de la voiture. */
@Composable
fun CarPicture(photo: String, color: String, small: Boolean = false) {
    if (photo.isNotEmpty()) RemoteImage(photo, (if (small) Modifier.size(74.dp, 46.dp) else Modifier.fillMaxWidth().height(190.dp)).clip(RoundedCornerShape(if (small) 10.dp else 16.dp)), crop = true)
    else CarDrawing(color, if (small) Modifier.width(74.dp) else Modifier.fillMaxWidth())
}

/** Grande carte de la voiture conduite : pastille verte, image, puis le contenu donné. */
@Composable
fun DrivenCar(photo: String, color: String, onClick: (() -> Unit)? = null, content: @Composable () -> Unit) = Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Theme.card).border(1.dp, frameLine, RoundedCornerShape(20.dp)).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
) {
    Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Theme.card, rgb(0x26262A), Theme.card)))) {
        Box(Modifier.padding(start = 34.dp, end = 34.dp, top = 48.dp, bottom = 10.dp)) { CarPicture(photo, color) }
        Text("Vous roulez avec", style = txt(13f, FontWeight.Bold, Theme.ok), modifier = Modifier.padding(start = 16.dp, top = 14.dp).clip(CircleShape).background(rgb(0x14402D)).padding(horizontal = 12.dp, vertical = 6.dp))
    }
    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 6.dp)) { content() }
}

@Composable
private fun UntilRow(icon: ImageVector, label: String, date: String) {
    val today = parisToday(); val day = dayOf(date)
    val (text, tint) = when {
        day == null -> "À ajouter" to Theme.muted
        day < today -> "Expiré" to Theme.danger
        else -> "jusqu’au ${dayText(day, "d MMMM")}" to if (day <= today.plusDays(30)) Theme.warning else Theme.ok
    }
    RpLine()
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.size(19.dp))
        Text(label, style = txt(15.5f, FontWeight.Bold), modifier = Modifier.weight(1f)); Text(text, style = txt(13.5f, color = tint))
    }
}

@Composable
fun VehiclesView() {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var open by remember { mutableStateOf<Pair<Json, String>?>(null) } // véhicule, puis « current », « other » ou « request »
    LaunchedEffect(Unit) {
        while (true) {
            try { val latest = NativeAPI.call("GET", "/drivers/me/vehicle"); if (!busy) state = latest }
            catch (e: CancellationException) { throw e } catch (e: Exception) { if (state == null) error = e.userMessage() }
            delay(30_000)
        }
    }
    fun act(body: Json) {
        if (busy) return
        busy = true; error = ""
        scope.launch {
            try { state = NativeAPI.call("POST", "/drivers/me/vehicle", body); open = null } catch (e: Exception) { error = e.userMessage() }
            busy = false
        }
    }
    fun add() { open = null; nav.push { AddVehicleView { state = it } } }
    Screen("Véhicules") {
        if (open == null) ErrorText(error)
        val s = state
        if (s == null) { if (error.isEmpty()) LoadingBox(); return@Screen }
        val car = s.o("current"); val request = s.o("request"); val others = s.a("others")
        val waiting = request.s("status") == "pending"; val refused = request.s("status") == "refused"
        if (car.s("plate").isNotEmpty()) DrivenCar(car.s("photo"), car.s("color"), { open = car to "current" }) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(carName(car), style = txt(20f, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text(plateText(car.s("plate")), style = txt(13f, FontWeight.Bold), modifier = Modifier.border(1.dp, rgb(0x4A4A50), RoundedCornerShape(7.dp)).padding(horizontal = 10.dp, vertical = 4.dp))
            }
            Text(listOf(car.s("color"), car.s("year")).filter { it.isNotEmpty() }.joinToString(" · "), style = txt(13f, color = Theme.muted), modifier = Modifier.padding(bottom = 8.dp))
            UntilRow(Lucide.Wrench, "Contrôle technique", s.o("dates").s("inspection"))
            UntilRow(DriverIcons.Umbrella, "Assurance", s.o("dates").s("insurance"))
        } else if (!waiting) Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            CarPicture("", "")
            Text("Ajoutez votre voiture", style = txt(21f, FontWeight.Bold), modifier = Modifier.padding(top = 18.dp, bottom = 4.dp))
            DpNote("Donnez la plaque, l’équipe remplit la fiche.")
        }
        if (others.isNotEmpty() || waiting || refused) {
            RpTitle("Vos autres véhicules")
            RpBox {
                others.forEachIndexed { i, item ->
                    if (i > 0) RpLine()
                    Row(Modifier.fillMaxWidth().heightIn(min = 68.dp).clickable { open = item to "other" }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                        CarPicture(item.s("photo"), item.s("color"), small = true)
                        RpText(carName(item), plateText(item.s("plate")), Modifier.weight(1f))
                        RpSmall("Choisir", enabled = !busy) { act(json("action" to "choose", "plate" to item.s("plate"))) }
                    }
                }
                if (waiting || refused) {
                    if (others.isNotEmpty()) RpLine()
                    Row(Modifier.fillMaxWidth().heightIn(min = 68.dp).clickable { open = request to "request" }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp)) {
                        CarPicture("", "", small = true)
                        RpText(plateText(request.s("plate")), if (refused) "Refusé : ${request.s("reason")}" else "En vérification", Modifier.weight(1f), tint = if (refused) Theme.danger else Theme.muted)
                        Icon(Lucide.ChevronRight, null, tint = Theme.muted, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
        RpButton("Ajouter un véhicule", icon = Lucide.Plus) { add() }
    }
    open?.let { (car, kind) ->
        RpSheet(if (kind == "request") plateText(car.s("plate")) else carName(car), { open = null }) {
            if (kind == "request") {
                Text(if (car.s("status") == "refused") "Refusé : ${car.s("reason")}" else "L’équipe vérifie la voiture. Vous êtes prévenu dès que c’est fait.", style = txt(15f))
                RpButton("Corriger la plaque") { add() }
                RpButton("Supprimer la demande", white = false, tint = Theme.danger, busy = busy) { act(json("action" to "cancel")) }
            } else {
                Box(Modifier.padding(horizontal = 30.dp, vertical = 10.dp)) { CarPicture(car.s("photo"), car.s("color")) }
                DpNote(listOf(plateText(car.s("plate")), car.s("color"), car.s("year")).filter { it.isNotEmpty() }.joinToString(" · "))
                if (kind == "other") RpButton("Rouler avec", busy = busy) { act(json("action" to "choose", "plate" to car.s("plate"))) }
                RpButton("La plaque a changé", white = false) { add() }
                if (kind == "current") DpNote("Pour supprimer cette voiture, choisissez-en d’abord une autre.")
                else RpButton("Supprimer", white = false, tint = Theme.danger, enabled = !busy) { act(json("action" to "remove", "plate" to car.s("plate"))) }
            }
            ErrorText(error)
        }
    }
}

private class Extra(val kind: String, val label: String, val icon: ImageVector)
private val EXTRAS = listOf(Extra("photo", "Ajouter des photos", Lucide.Camera), Extra("cartegrise", "Ajouter la carte grise", Lucide.FileText), Extra("assurance", "Ajouter l’assurance", DriverIcons.Umbrella))

@Composable
private fun AddVehicleView(onSent: (Json) -> Unit) {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var plate by remember { mutableStateOf("") }
    var files by remember { mutableStateOf(mapOf<String, List<Uri>>()) }
    var target by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val many = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { if (it.isNotEmpty()) files = files + ("photo" to it.take(6)) }
    val one = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { if (it != null && target.isNotEmpty()) files = files + (target to listOf(it)) }
    Screen("Ajouter") {
        Box(Modifier.padding(horizontal = 30.dp)) { CarPicture("", "") }
        RpTitle("Plaque d’immatriculation")
        Row(Modifier.fillMaxWidth().height(62.dp).clip(RoundedCornerShape(12.dp)).background(Color.White), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(27.dp).fillMaxHeight().background(rgb(0x1D4ED8)).padding(bottom = 8.dp), contentAlignment = Alignment.BottomCenter) { Text("F", style = txt(13f, FontWeight.Bold)) }
            BasicTextField(plate, { plate = it.uppercase(Locale.FRANCE).take(14) }, singleLine = true, cursorBrush = SolidColor(Color.Black), modifier = Modifier.weight(1f),
                textStyle = txt(29f, FontWeight.Bold, Color.Black).copy(textAlign = TextAlign.Center), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false),
                decorationBox = { inner -> Box(contentAlignment = Alignment.Center) { if (plate.isEmpty()) Text("AB-123-CD", style = txt(29f, FontWeight.Bold, rgb(0xC9CCD4)), textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()); inner() } })
            Box(Modifier.width(27.dp).fillMaxHeight().background(rgb(0x1D4ED8)))
        }
        RpNote("Notre équipe vérifie la voiture, puis remplit sa fiche. Vous continuez à rouler avec l’actuelle.")
        RpBox {
            EXTRAS.forEachIndexed { i, extra ->
                if (i > 0) RpLine()
                val count = files[extra.kind]?.size ?: 0
                DpLink(extra.icon, extra.label, if (count == 0) "" else if (extra.kind == "photo") "$count ✓" else "✓", Theme.ok) {
                    if (extra.kind == "photo") many.launch(arrayOf("image/jpeg", "image/png", "image/webp"))
                    else { target = extra.kind; one.launch(arrayOf("application/pdf", "image/jpeg", "image/png", "image/webp")) }
                }
            }
        }
        ErrorText(error)
        RpButton("Envoyer", busy = busy, enabled = plateOf(plate).length >= 2) {
            busy = true; error = ""
            scope.launch {
                val uploaded = mutableListOf<String>()
                try {
                    val user = Session.user.s("id").ifEmpty { throw NativeError("Session indisponible, reconnectez-vous.") }
                    var n = 0
                    for ((kind, list) in files) for (uri in list) {
                        val file = readPicked(uri)
                        val path = "$user/vehicule-${plateOf(plate)}-$kind-${System.currentTimeMillis()}${n++}.${file.ext}"
                        StorageUpload.put("driver-documents", path, file.data, file.mime)
                        uploaded += path
                    }
                    onSent(NativeAPI.call("POST", "/drivers/me/vehicle", Json().put("plate", plate).put("files", JSONArray(uploaded))))
                    nav.pop()
                } catch (e: Exception) {
                    error = e.userMessage()
                    for (path in uploaded) StorageUpload.remove("driver-documents", path)
                }
                busy = false
            }
        }
    }
}

private class PickedFile(val data: ByteArray, val mime: String, val ext: String)
private suspend fun readPicked(uri: Uri): PickedFile {
    val resolver = Host.app.contentResolver
    val data = withContext(Dispatchers.IO) { resolver.openInputStream(uri)?.use { it.readBytes() } }
    if (data == null || data.size > 10 * 1024 * 1024) throw NativeError("Fichier illisible ou trop lourd (10 Mo maximum).")
    val mime = resolver.getType(uri) ?: "image/jpeg"
    val ext = mapOf("application/pdf" to "pdf", "image/png" to "png", "image/webp" to "webp", "image/jpeg" to "jpg")[mime] ?: throw NativeError("Choisissez un PDF ou une photo.")
    return PickedFile(data, mime, ext)
}

// MARK: Documents

fun documentIcon(type: String): ImageVector = when (type) {
    "identity" -> DriverIcons.IdCard; "driving_license" -> DriverIcons.Contact; "vtc_card" -> Lucide.BadgeCheck; "urssaf" -> DriverIcons.Landmark; "company" -> Lucide.Building2
    "vtc_register" -> DriverIcons.BookOpen; "rc_pro" -> DriverIcons.Umbrella; "vehicle_insurance" -> Lucide.ShieldCheck; "technical_inspection" -> Lucide.Wrench; "vtc_sticker" -> DriverIcons.Sticker
    else -> Lucide.FileText
}
private fun toneColor(tone: String) = when (tone) { "bad" -> Theme.danger; "warn" -> Theme.warning; else -> Theme.muted }

@Composable
fun DriverDocumentsView() {
    val scope = rememberCoroutineScope()
    var page by remember { mutableStateOf<Json?>(null) }
    var error by remember { mutableStateOf("") }
    var open by remember { mutableStateOf<Json?>(null) }
    suspend fun load() {
        error = ""
        try { page = NativeAPI.call("GET", "/drivers/me/documents").o("page") }
        catch (e: CancellationException) { throw e } catch (_: Exception) { error = "Impossible de charger vos documents." }
    }
    LaunchedEffect(Unit) { load() }
    Screen("Documents") {
        if (error.isNotEmpty()) { ErrorText(error); RpButton("Réessayer", white = false) { scope.launch { load() } } }
        val p = page
        if (p == null) { if (error.isEmpty()) LoadingBox(); return@Screen }
        val todo = p.a("todo")
        if (todo.isNotEmpty()) {
            RpTitle("À faire")
            RpBox {
                todo.forEachIndexed { i, item ->
                    if (i > 0) RpLine()
                    val tint = toneColor(item.s("tone"))
                    Row(Modifier.fillMaxWidth().heightIn(min = 66.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(documentIcon(item.s("type")), null, tint = tint, modifier = Modifier.size(20.dp))
                        RpText(item.s("name"), item.s("todo"), Modifier.weight(1f), tint = tint)
                        RpSmall(if (item.s("state") == "missing") "Ajouter" else "Renouveler", white = true) { open = item }
                    }
                }
            }
        }
        for (group in p.a("groups")) key(group.s("title")) {
            Family(group.s("title"))
            RpBox { group.a("items").forEachIndexed { i, item -> if (i > 0) RpLine(); DpLink(documentIcon(item.s("type")), item.s("name"), item.s("text"), toneColor(item.s("tone")), item.s("tone")) { open = item } } }
        }
    }
    open?.let { item -> SendDocumentSheet(item, { open = null }) { page = it.o("page"); open = null } }
}

/** Envoi d'un document : le fichier, puis sa date et son numéro quand il en faut. */
@Composable
private fun SendDocumentSheet(item: Json, onDismiss: () -> Unit, onSaved: (Json) -> Unit) {
    val scope = rememberCoroutineScope()
    var file by remember { mutableStateOf<Uri?>(null) }
    var name by remember { mutableStateOf("") }
    var date by remember { mutableStateOf<LocalDate?>(null) }
    var number by remember { mutableStateOf(item.s("number")) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            file = uri
            name = Host.app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "document"
        }
    }
    RpSheet(item.s("name"), onDismiss) {
        if (item.s("reason").isNotEmpty()) Text("Refusé : ${item.s("reason")}", style = txt(14.5f, color = Theme.danger))
        Text(item.s("hint"), style = txt(14f, color = Theme.muted))
        if (item.present("dateLabel")) {
            Text(item.s("dateLabel"), style = txt(14f, color = Theme.muted))
            RpButton(date?.let { dayText(it, "d MMMM yyyy") } ?: "Choisir la date", icon = Lucide.CalendarDays, white = false) {
                val start = date ?: parisToday(); val activity = Host.activity ?: return@RpButton
                DatePickerDialog(activity, android.R.style.Theme_DeviceDefault_Dialog, { _, y, m, d -> date = LocalDate.of(y, m + 1, d) }, start.year, start.monthValue - 1, start.dayOfMonth).show()
            }
        }
        if (item.present("numberLabel")) Field(item.s("numberLabel"), number, { number = it })
        RpButton(if (file == null) "Choisir une photo ou un PDF" else name, white = false) { picker.launch(arrayOf("application/pdf", "image/jpeg", "image/png", "image/webp")) }
        ErrorText(error)
        val complete = file != null && (!item.present("dateLabel") || date != null) && (!item.present("numberLabel") || number.isNotBlank())
        RpButton("Envoyer", busy = busy, enabled = complete) {
            val uri = file ?: return@RpButton
            busy = true; error = ""
            scope.launch {
                var uploaded = ""
                try {
                    val user = Session.user.s("id").ifEmpty { throw NativeError("Session indisponible, reconnectez-vous.") }
                    val picked = readPicked(uri)
                    val path = "$user/${item.s("type")}-${System.currentTimeMillis()}.${picked.ext}"
                    StorageUpload.put("driver-documents", path, picked.data, picked.mime); uploaded = path
                    onSaved(NativeAPI.call("POST", "/drivers/me/documents", json("type" to item.s("type"), "path" to path, "fileName" to name, "date" to (date?.toString() ?: ""), "number" to number)))
                } catch (e: Exception) {
                    error = e.userMessage()
                    if (uploaded.isNotEmpty()) StorageUpload.remove("driver-documents", uploaded)
                }
                busy = false
            }
        }
    }
}
