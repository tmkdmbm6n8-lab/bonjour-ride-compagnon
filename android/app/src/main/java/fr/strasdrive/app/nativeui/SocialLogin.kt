package fr.strasdrive.app.nativeui

import android.content.Intent
import android.util.Base64
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.security.MessageDigest
import java.security.SecureRandom

/** « Continuer avec Google » ou « Apple » : la page s'ouvre dans l'onglet sécurisé du téléphone, puis rend la main à l'app. */
object SocialAuth {
    private const val KEY = "strasdrive.app-login"
    /** Code reçu, à échanger contre une session dès que l'écran de connexion est affiché. */
    var code by mutableStateOf<String?>(null)
    var failed by mutableStateOf(false)

    private fun base64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    fun start(provider: String, onReturn: () -> Unit) {
        val verifier = base64(ByteArray(32).also { SecureRandom().nextBytes(it) })
        // Gardé sur le téléphone : l'app peut être fermée par Android pendant la connexion.
        Prefs.setString(KEY, verifier)
        failed = false
        val challenge = base64(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))
        Browser.open("https://strasdrive.fr/app-login?provider=$provider&challenge=$challenge", onReturn)
    }

    fun fromIntent(intent: Intent?) {
        val link = intent?.data ?: return
        if (link.scheme != "fr.strasdrive.app" || link.host != "login") return
        intent.data = null
        code = link.getQueryParameter("code")
        if (code == null) failed = true
    }

    suspend fun finish(value: String) {
        val verifier = Prefs.string(KEY) ?: throw NativeError("La connexion a expiré, réessayez.")
        Prefs.setString(KEY, null)
        Session.loginWithCode(value, verifier)
    }
}

private val googleParts = listOf(
    0xFF4285F4 to "M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z",
    0xFF34A853 to "M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z",
    0xFFFBBC05 to "M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z",
    0xFFEA4335 to "M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z",
)
private val appleParts = listOf(
    0xFF000000 to "M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 4.54c.66-.82 1.11-1.96.99-3.1-.96.04-2.12.64-2.8 1.44-.6.69-1.12 1.83-.98 2.94 1.07.08 2.14-.54 2.79-1.28",
)

@Composable
private fun Mark(parts: List<Pair<Long, String>>) {
    val paths = remember(parts) { parts.map { Color(it.first) to PathParser().parsePathString(it.second).toPath() } }
    Canvas(Modifier.size(19.dp)) { scale(size.width / 24f, pivot = Offset.Zero) { paths.forEach { drawPath(it.second, it.first) } } }
}

@Composable
fun SocialLogin() {
    var busy by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    val code = SocialAuth.code
    LaunchedEffect(code) {
        val value = code ?: return@LaunchedEffect
        busy = "code"; error = ""
        try { SocialAuth.finish(value) } catch (e: Exception) { error = e.userMessage() }
        SocialAuth.code = null; busy = ""
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        listOf(Triple("google", "Continuer avec Google", googleParts), Triple("apple", "Continuer avec Apple", appleParts)).forEach { (id, title, mark) ->
            val white = id == "apple"
            Row(
                Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(CircleShape).background(if (white) Color.White else Theme.raised)
                    .border(1.dp, if (white) Color.Transparent else rgb(0x2F2F33), CircleShape).clickable(enabled = busy.isEmpty()) {
                        busy = id; error = ""
                        SocialAuth.start(id) { if (SocialAuth.code == null) busy = "" }
                    },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp, Alignment.CenterHorizontally),
            ) {
                if (busy == id || (busy == "code" && !white)) Spinner(if (white) Color.Black else Color.White, 20.dp)
                else { Mark(mark); Text(title, style = txt(16f, FontWeight.SemiBold, if (white) Color.Black else Color.White)) }
            }
        }
        ErrorText(if (SocialAuth.failed) "Connexion impossible, réessayez." else error)
    }
}
