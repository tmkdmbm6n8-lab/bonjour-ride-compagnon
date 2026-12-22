package fr.strasdrive.app.nativeui

import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File

private fun strings(list: JSONArray?) = (0 until (list?.length() ?: 0)).map { list!!.optString(it) }

/** Feuille de route : disponible de l'acceptation à la fin de la course, depuis le bouton blanc sur la carte. */
@Composable
fun WaybillSheet(onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var doc by remember { mutableStateOf(Json()) }
    var company by remember { mutableStateOf(mapOf<String, String>()) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var full by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var turn by remember { mutableIntStateOf(0) }
    LaunchedEffect(turn) {
        try {
            val res = NativeAPI.call("GET", "/drivers/me/waybill")
            doc = res.o("document"); error = ""
            company = listOf("legalName", "address", "phone").associateWith { res.o("operator").s(it) }
        } catch (e: Exception) { error = e.userMessage() }
        loading = false
    }
    val missing = strings(doc.optJSONArray("missing"))
    val ready = !doc.isEmptyJson() && missing.isEmpty() && !doc.b("isTest")
    RpSheet("Feuille de route", onDismiss) {
        if (loading) LoadingBox()
        ErrorText(error)
        if (doc.isEmptyJson()) {
            if (!loading && error.isEmpty()) Text("Elle s’affiche dès que vous acceptez une course.", style = txt(15f, color = Theme.muted))
            return@RpSheet
        }
        if (doc.b("isTest")) Text("Course fictive : ce document ne vaut pas réservation.", style = txt(14f, color = Theme.warning))
        WaybillPaper(doc, false)
        if (missing.isNotEmpty()) Text("À compléter avant un contrôle :\n" + missing.joinToString("\n") { "• $it" }, style = txt(14f, color = Theme.warning))
        if (listOf("legalName", "address", "phone").any { doc.o("operator").s(it).isEmpty() }) {
            RpTitle("Votre entreprise")
            for ((key, label) in listOf("legalName" to "Nom ou raison sociale", "address" to "Adresse", "phone" to "Téléphone")) {
                val value = company[key].orEmpty()
                Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Theme.raised).padding(horizontal = 14.dp, vertical = 15.dp)) {
                    if (value.isEmpty()) Text(label, style = txt(16f, color = Theme.muted))
                    BasicTextField(value, { company = company + (key to it) }, singleLine = true, textStyle = txt(16f), cursorBrush = SolidColor(Color.White), modifier = Modifier.fillMaxWidth())
                }
            }
            RpButton("Enregistrer", white = false, busy = saving) {
                saving = true; error = ""
                scope.launch {
                    try { NativeAPI.call("PATCH", "/drivers/me/operator", json("operator" to Json(company))); turn++ } catch (e: Exception) { error = e.userMessage() }
                    saving = false
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            RpButton("Montrer", Modifier.weight(1f), icon = Lucide.FileText, enabled = ready) { full = true }
            RpButton("Partager", Modifier.weight(1f), icon = Lucide.Share2, white = false, enabled = ready) {
                scope.launch { try { Browser.shareFile(withContext(Dispatchers.IO) { waybillPdf(doc) }, "application/pdf") } catch (_: Exception) { error = "Le PDF n’a pas pu être préparé. Réessayez." } }
            }
        }
    }
    if (full) Dialog({ full = false }, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().background(Color.White).systemBarsPadding()) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) { WaybillPaper(doc, true) }
            Box(Modifier.align(Alignment.TopEnd).padding(16.dp).size(44.dp).clip(CircleShape).background(Color(0xFFEEEFF2)).clickable { full = false }, contentAlignment = Alignment.Center) {
                Icon(Lucide.X, "Fermer", tint = Color.Black, modifier = Modifier.size(20.dp))
            }
        }
    }
}

/** Document noir sur blanc, lisible en plein soleil lors d'un contrôle. */
@Composable
private fun WaybillPaper(doc: Json, large: Boolean) {
    val op = doc.o("operator"); val client = doc.o("client")
    fun date(key: String) = isoFormat(doc.s(key), "d MMMM yyyy 'à' HH:mm")
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(if (large) 0.dp else 24.dp)).background(Color.White).padding(20.dp), verticalArrangement = Arrangement.spacedBy(if (large) 15.dp else 12.dp)) {
        Text("Réservation VTC", style = txt(if (large) 25f else 18f, FontWeight.Bold, Color.Black))
        PaperBlock("Client", client.s("name"), client.s("phone"), large)
        PaperBlock("Réservée le", date("bookedAt"), "", large)
        PaperBlock(if (doc.s("pickupMode") == "scheduled") "Prise en charge" else "Départ immédiat", date("pickupAt"), "", large)
        PaperBlock("Départ", doc.s("pickup"), "", large)
        PaperBlock("Arrivée", doc.s("dropoff"), "", large)
        PaperBlock("Exploitant", op.s("legalName"), listOf(op.s("address"), op.s("phone"), op.s("siren").let { if (it.isEmpty()) "" else "SIREN $it" }, op.s("revtc").let { if (it.isEmpty()) "" else "Registre VTC $it" }).filter { it.isNotEmpty() }.joinToString("\n"), large)
        Text("Référence ${doc.s("reference")}", style = txt(11f, color = Color(0xFF66686F)))
    }
}

@Composable
private fun PaperBlock(label: String, value: String, more: String, large: Boolean) = Column {
    Box(Modifier.fillMaxWidth().height(1.dp).background(Color(0xFFE2E3E7)))
    Spacer(Modifier.height(if (large) 11.dp else 8.dp))
    Text(label, style = txt(if (large) 14f else 12.5f, color = Color(0xFF66686F)))
    Text(value.ifEmpty { "Non renseigné" }, style = txt(if (large) 21f else 16.5f, FontWeight.Bold, Color.Black))
    if (more.isNotEmpty()) Text(more, style = txt(if (large) 16.5f else 14f, color = Color.Black))
}

private fun waybillPdf(doc: Json): File {
    val pdf = PdfDocument()
    val page = pdf.startPage(PdfDocument.PageInfo.Builder(595, 842, 1).create())
    var y = 56f
    fun write(text: String, size: Float, bold: Boolean = false, color: Int = android.graphics.Color.BLACK, gap: Float = 8f) {
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = size; this.color = color; typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT }
        val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint, 483).setAlignment(Layout.Alignment.ALIGN_NORMAL).build()
        page.canvas.save(); page.canvas.translate(56f, y); layout.draw(page.canvas); page.canvas.restore()
        y += layout.height + gap
    }
    val grey = android.graphics.Color.DKGRAY
    write("Justificatif de réservation préalable", 21f, true)
    write("StrasDrive · VTC · Heures de Paris", 11f, color = grey, gap = 18f)
    val rows = doc.optJSONArray("rows")
    for (i in 0 until (rows?.length() ?: 0)) {
        val row = strings(rows!!.optJSONArray(i))
        if (row.size < 2) continue
        write(row[0], 10f, color = grey, gap = 1f)
        write(row[1].ifEmpty { "Non renseigné" }, 13f, true, gap = 10f)
    }
    write("Arrêté du 6 août 2025 relatif au justificatif de la réservation préalable applicable aux VTC.", 9f, color = grey)
    pdf.finishPage(page)
    val file = File(Host.app.cacheDir, "reservation-${doc.s("reference").take(8)}.pdf")
    file.outputStream().use { pdf.writeTo(it) }
    pdf.close()
    return file
}
