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


/** Vérification SMS commune à l'inscription et au profil. */
@Composable
fun PhoneCodeView(phone: String, email: String = "", signup: Boolean = false, onProof: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var id by remember(phone, email) { mutableStateOf("") }
    var code by remember(phone, email) { mutableStateOf("") }
    var message by remember(phone, email) { mutableStateOf("") }
    var verified by remember(phone, email) { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    androidx.compose.runtime.LaunchedEffect(phone, email) { onProof("") }
    fun action(check: Boolean) {
        busy = true; message = ""
        scope.launch {
            try {
                val body = if (check) json("id" to id, "code" to code) else json("phone" to phone)
                if (signup) body.put("email", email)
                val res = if (signup) NativeAPI.signupPhone(if (check) "verify" else "send", body)
                    else NativeAPI.call("POST", "/users/me/phone/${if (check) "verify" else "send"}", body)
                if (check) { verified = true; onProof(res.s("id")) }
                else { id = res.s("id"); code = ""; message = "Code envoyé. Valable 10 minutes, renvoi après une minute." }
            } catch (e: Exception) { message = e.userMessage() }
            busy = false
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (verified) OkText("Numéro vérifié par SMS.")
        else {
            GoldButton(if (id.isEmpty()) "Envoyer le code SMS" else "Renvoyer le code SMS", filled = false, loading = busy, enabled = phone.isNotEmpty() && (!signup || email.isNotEmpty())) { action(false) }
            if (id.isNotEmpty()) {
                Field("Code de sécurité SMS", code, { code = it.filter { c -> c.isDigit() }.take(6) }, keyboard = KeyboardType.Number)
                GoldButton("Valider le numéro", loading = busy, enabled = code.length == 6) { action(true) }
            }
        }
        ErrorText(message)
    }
}
