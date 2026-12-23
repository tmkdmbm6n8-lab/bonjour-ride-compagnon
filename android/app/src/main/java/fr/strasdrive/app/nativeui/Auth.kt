package fr.strasdrive.app.nativeui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@Composable
fun AuthRootView() {
    val nav = remember { NavStack() }
    NavHost(nav) { LoginView() }
}

private fun legal(path: String) = Browser.open("https://strasdrive.fr$path")

@Composable
fun LoginView() {
    val nav = LocalNav.current
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }

    Column(
        Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars)
            .verticalScroll(rememberScrollState()).padding(horizontal = 22.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(40.dp))
        Text("StrasDrive", style = txt(38f, FontWeight.Bold, Theme.accent))
        Text("Votre chauffeur à Strasbourg", style = txt(16f, color = Theme.muted), modifier = Modifier.padding(bottom = 12.dp))
        SocialLogin()
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.weight(1f).height(1.dp).background(Theme.line))
            Text("ou avec e-mail", style = txt(13f, color = Theme.muted))
            Box(Modifier.weight(1f).height(1.dp).background(Theme.line))
        }
        Field("Adresse e-mail", email, { email = it }, keyboard = KeyboardType.Email)
        Field("Mot de passe", password, { password = it }, secure = true)
        ErrorText(error)
        GoldButton("Se connecter", loading = loading, enabled = email.isNotEmpty() && password.isNotEmpty()) {
            error = ""; loading = true
            scope.launch {
                try { Session.login(email, password) } catch (e: Exception) { error = e.userMessage() }
                loading = false
            }
        }
        Text("Mot de passe oublié ?", style = txt(15f, color = Theme.accent), modifier = Modifier.clickable { nav.push { RecoverView() } }.padding(6.dp))
        Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.line))
        GoldButton("Créer un compte", filled = false) { nav.push { SignupView() } }
        Row(horizontalArrangement = Arrangement.spacedBy(18.dp), modifier = Modifier.padding(top = 8.dp)) {
            Text("Conditions", style = txt(13f, color = Theme.muted), modifier = Modifier.clickable { legal("/terms") })
            Text("Confidentialité", style = txt(13f, color = Theme.muted), modifier = Modifier.clickable { legal("/privacy") })
            Text("Contact", style = txt(13f, color = Theme.muted), modifier = Modifier.clickable { legal("/contact") })
        }
        Spacer(Modifier.height(30.dp))
    }
}

@Composable
fun SignupView() {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var phoneProof by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var driver by remember { mutableStateOf(false) }
    var accepted by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf(false) }

    Screen("Créer un compte") {
        if (sent) {
            SdCard {
                Text("Vérifiez votre boîte mail", style = txt(20f, FontWeight.Bold))
                Spacer(Modifier.height(10.dp))
                Text("Nous avons envoyé un lien de confirmation à $email. Une fois votre adresse confirmée, revenez vous connecter.", style = txt(15f, color = Theme.muted))
            }
        } else {
            SocialLogin()
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                RoleButton("Voyager", !driver, Modifier.weight(1f)) { driver = false }
                RoleButton("Conduire", driver, Modifier.weight(1f)) { driver = true }
            }
            Field("Nom complet", name, { name = it })
            Field("Adresse e-mail", email, { email = it }, keyboard = KeyboardType.Email)
            Field("Téléphone mobile", phone, { phone = it }, keyboard = KeyboardType.Phone)
            PhoneCodeView(phone, email, signup = true) { phoneProof = it }
            Field("Mot de passe (8 caractères minimum)", password, { password = it }, secure = true)
            Field("Confirmer le mot de passe", confirm, { confirm = it }, secure = true)
            SdSwitchRow("J’accepte les conditions d’utilisation et la politique de confidentialité", accepted, { accepted = it }, 14f, Theme.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                Text("Lire les conditions", style = txt(13f, color = Theme.accent), modifier = Modifier.clickable { legal("/terms") })
                Text("Confidentialité", style = txt(13f, color = Theme.accent), modifier = Modifier.clickable { legal("/privacy") })
            }
            ErrorText(error)
            GoldButton("Créer mon compte", loading = loading) {
                error = ""
                when {
                    name.trim().length < 2 -> error = "Indiquez votre nom."
                    !email.contains("@") -> error = "Indiquez une adresse e-mail valide."
                    password.length < 8 -> error = "Le mot de passe doit contenir au moins 8 caractères."
                    password != confirm -> error = "Les mots de passe ne correspondent pas."
                    phoneProof.isEmpty() -> error = "Validez votre numéro par SMS."
                    !accepted -> error = "Vous devez accepter les conditions d’utilisation."
                    else -> {
                        loading = true
                        scope.launch {
                            try {
                                NativeAPI.signup(json("phone" to phone, "phoneVerificationId" to phoneProof, "name" to name.trim(), "email" to email.trim(), "password" to password, "role" to if (driver) "driver" else "rider"))
                                sent = true
                            } catch (e: Exception) { error = e.userMessage() }
                            loading = false
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RoleButton(title: String, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier.clip(RoundedCornerShape(12.dp)).background(if (selected) Theme.accent else Theme.card).clickable(onClick = onClick).padding(vertical = 14.dp),
        contentAlignment = Alignment.Center,
    ) { Text(title, style = txt(16f, FontWeight.SemiBold, if (selected) Color.Black else Color.White)) }
}

@Composable
fun RecoverView() {
    val scope = rememberCoroutineScope()
    var email by remember { mutableStateOf("") }
    var done by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    Screen("Mot de passe oublié") {
        if (done) {
            SdCard { Text("Si un compte existe pour cette adresse, un e-mail vient de vous être envoyé avec un lien pour choisir un nouveau mot de passe.", style = txt(15f, color = Theme.muted)) }
        } else {
            Text("Indiquez votre adresse e-mail : nous vous envoyons un lien de réinitialisation.", style = txt(15f, color = Theme.muted))
            Field("Adresse e-mail", email, { email = it }, keyboard = KeyboardType.Email)
            ErrorText(error)
            GoldButton("Envoyer le lien", loading = loading, enabled = email.isNotEmpty()) {
                loading = true; error = ""
                scope.launch {
                    try { NativeAPI.requestPasswordReset(email.trim()); done = true } catch (e: Exception) { error = e.userMessage() }
                    loading = false
                }
            }
        }
    }
}


/** Code à 6 chiffres : commun au téléphone (SMS) et à l'adresse e-mail. */
@Composable
fun CodeView(sendTitle: String, ready: Boolean, send: suspend () -> String, verify: suspend (String, String) -> Unit) {
    val scope = rememberCoroutineScope()
    var id by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var failed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    fun act(check: Boolean) {
        busy = true; message = ""; failed = false
        scope.launch {
            try {
                if (check) verify(id, code) else { id = send(); code = ""; message = "Code envoyé. Il est valable 10 minutes." }
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { message = e.userMessage(); failed = true }
            busy = false
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (id.isNotEmpty()) {
            Field("Code à 6 chiffres", code, { code = it.filter { c -> c.isDigit() }.take(6) }, keyboard = KeyboardType.Number)
            GoldButton("Valider le code", loading = busy, enabled = code.length == 6) { act(true) }
        }
        GoldButton(if (id.isEmpty()) sendTitle else "Renvoyer le code", filled = false, loading = busy && id.isEmpty(), enabled = ready && !busy) { act(false) }
        if (failed) ErrorText(message) else if (message.isNotEmpty()) Text(message, style = txt(14f, color = Theme.muted))
    }
}

/** Vérification du numéro par SMS, à l'inscription et au changement de numéro. La preuve est liée au numéro et à l'e-mail. */
@Composable
fun PhoneCodeView(phone: String, email: String = "", signup: Boolean = false, onProof: (String) -> Unit) {
    val key = "$phone|$email"
    var verified by remember { mutableStateOf("") }
    var last by remember { mutableStateOf(key) }
    androidx.compose.runtime.LaunchedEffect(key) { if (last != key) { last = key; verified = ""; onProof("") } }
    suspend fun call(action: String, body: Json): Json {
        if (!signup) return NativeAPI.call("POST", "/users/me/phone/$action", body)
        body.put("email", email.trim()); return NativeAPI.signupPhone(action, body)
    }
    if (verified == key) OkText("Numéro vérifié")
    else androidx.compose.runtime.key(key) {
        CodeView("Recevoir le code par SMS", phone.count { it.isDigit() } >= 9 && (!signup || email.contains("@")),
            send = { call("send", json("phone" to phone)).s("id") },
            verify = { id, code -> val proof = call("verify", json("id" to id, "code" to code)).s("id"); verified = key; onProof(proof) })
    }
}

/** Compte créé sans numéro vérifié (Google, Apple) : une seule étape avant d'entrer dans l'app. */
@Composable
fun PhoneSetupView() {
    var phone by remember { mutableStateOf(Session.user.s("phone")) }
    var error by remember { mutableStateOf("") }
    Screen("Votre téléphone", false) {
        Text("Confirmez votre numéro par SMS pour terminer votre inscription.", style = txt(16f, color = Theme.muted))
        Field("Téléphone mobile", phone, { phone = it }, keyboard = KeyboardType.Phone)
        PhoneCodeView(phone) { proof ->
            if (proof.isNotEmpty()) AppScope.launch(kotlinx.coroutines.Dispatchers.Main) {
                try { NativeAPI.call("PATCH", "/users/me", json("phone" to phone, "phoneVerificationId" to proof)); Session.refreshUser() } catch (e: Exception) { error = e.userMessage() }
            }
        }
        ErrorText(error)
        GoldButton("Se déconnecter", filled = false) { Session.signOut() }
    }
}
