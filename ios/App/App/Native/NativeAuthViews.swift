import SwiftUI

struct AuthRootView: View {
    @State private var showSignup = false
    @State private var showRecover = false
    @State private var legal: WebPage?

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                LoginView(showSignup: $showSignup, showRecover: $showRecover, legal: $legal)
                NavigationLink(destination: SignupView(), isActive: $showSignup) { EmptyView() }.hidden()
                NavigationLink(destination: RecoverView(), isActive: $showRecover) { EmptyView() }.hidden()
            }
            .navigationBarHidden(true)
        }
        .navigationViewStyle(StackNavigationViewStyle())
        .accentColor(Theme.gold)
        .sheet(item: $legal) { page in SafariView(url: page.url) }
    }
}

struct LoginView: View {
    @EnvironmentObject var session: Session
    @Binding var showSignup: Bool
    @Binding var showRecover: Bool
    @Binding var legal: WebPage?
    @State private var email = ""
    @State private var password = ""
    @State private var error = ""
    @State private var loading = false

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                Spacer().frame(height: 40)
                Text("StrasDrive")
                    .font(.system(size: 38, weight: .bold)).foregroundColor(Theme.gold)
                Text("Votre chauffeur à Strasbourg")
                    .foregroundColor(Theme.muted).padding(.bottom, 12)
                Field(title: "Adresse e-mail", text: $email, keyboard: .emailAddress)
                Field(title: "Mot de passe", text: $password, secure: true)
                ErrorText(message: error)
                Button { submit() } label: {
                    if loading { ProgressView() } else { Text("Se connecter") }
                }
                .buttonStyle(GoldButtonStyle())
                .disabled(loading || email.isEmpty || password.isEmpty)
                Button("Mot de passe oublié ?") { showRecover = true }
                    .foregroundColor(Theme.gold).font(.system(size: 15))
                Divider().background(Theme.line).padding(.vertical, 6)
                Button("Créer un compte") { showSignup = true }
                    .buttonStyle(GoldButtonStyle(filled: false))
                HStack(spacing: 18) {
                    Button("Conditions") { legal = WebPage(url: URL(string: "https://strasdrive.fr/terms")!) }
                    Button("Confidentialité") { legal = WebPage(url: URL(string: "https://strasdrive.fr/privacy")!) }
                    Button("Contact") { legal = WebPage(url: URL(string: "https://strasdrive.fr/contact")!) }
                }
                .font(.system(size: 13)).foregroundColor(Theme.muted).padding(.top, 8)
                Button("Ouvrir la version web") { WebFallback.open("/login") }
                    .font(.system(size: 13)).foregroundColor(Theme.muted).padding(.top, 4)
            }
            .padding(.horizontal, 22)
        }
    }

    private func submit() {
        error = ""
        loading = true
        Task {
            do { try await session.login(email: email, password: password) }
            catch { self.error = error.localizedDescription }
            loading = false
        }
    }
}

struct SignupView: View {
    @State private var name = ""
    @State private var email = ""
    @State private var phone = ""
    @State private var phoneProof = ""
    @State private var password = ""
    @State private var confirm = ""
    @State private var driver = false
    @State private var accepted = false
    @State private var error = ""
    @State private var loading = false
    @State private var sent = false
    @State private var legal: WebPage?

    var body: some View {
        Screen("Créer un compte") {
            if sent {
                Card {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Vérifiez votre boîte mail").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                        Text("Nous avons envoyé un lien de confirmation à \(email). Une fois votre adresse confirmée, revenez vous connecter.")
                            .foregroundColor(Theme.muted)
                    }
                }
            } else {
                HStack(spacing: 10) {
                    roleButton("Voyager", selected: !driver) { driver = false }
                    roleButton("Conduire", selected: driver) { driver = true }
                }
                Field(title: "Nom complet", text: $name)
                Field(title: "Adresse e-mail", text: $email, keyboard: .emailAddress)
                Field(title: "Téléphone mobile", text: $phone, keyboard: .phonePad)
                PhoneCodeView(phone: phone, email: email, signup: true) { phoneProof = $0 }
                Field(title: "Mot de passe (8 caractères minimum)", text: $password, secure: true)
                Field(title: "Confirmer le mot de passe", text: $confirm, secure: true)
                Toggle(isOn: $accepted) {
                    Text("J’accepte les conditions d’utilisation et la politique de confidentialité")
                        .font(.system(size: 14)).foregroundColor(Theme.muted)
                }.toggleStyle(SwitchToggleStyle(tint: Theme.gold))
                HStack(spacing: 18) {
                    Button("Lire les conditions") { legal = WebPage(url: URL(string: "https://strasdrive.fr/terms")!) }
                    Button("Confidentialité") { legal = WebPage(url: URL(string: "https://strasdrive.fr/privacy")!) }
                }.font(.system(size: 13)).foregroundColor(Theme.gold)
                ErrorText(message: error)
                Button { submit() } label: { if loading { ProgressView() } else { Text("Créer mon compte") } }
                    .buttonStyle(GoldButtonStyle()).disabled(loading)
            }
        }
        .sheet(item: $legal) { page in SafariView(url: page.url) }
    }

    private func roleButton(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.system(size: 16, weight: .semibold))
                .foregroundColor(selected ? .black : .white)
                .frame(maxWidth: .infinity).padding(.vertical, 14)
                .background(selected ? Theme.gold : Theme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
        }
    }

    private func submit() {
        error = ""
        if name.trimmingCharacters(in: .whitespaces).count < 2 { error = "Indiquez votre nom."; return }
        if !email.contains("@") { error = "Indiquez une adresse e-mail valide."; return }
        if password.count < 8 { error = "Le mot de passe doit contenir au moins 8 caractères."; return }
        if password != confirm { error = "Les mots de passe ne correspondent pas."; return }
        if !accepted { error = "Vous devez accepter les conditions d’utilisation."; return }
        if phoneProof.isEmpty { error = "Validez votre numéro par SMS."; return }
        loading = true
        Task {
            do {
                let res = try await NativeAPI.shared.signup([
                    "phone": phone,
                    "phoneVerificationId": phoneProof,
                    "name": name.trimmingCharacters(in: .whitespaces),
                    "email": email.trimmingCharacters(in: .whitespaces),
                    "password": password,
                    "role": driver ? "driver" : "rider",
                ])
                if res.b("needsConfirmation") { sent = true }
                else { sent = true }
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }
}

struct RecoverView: View {
    @State private var email = ""
    @State private var done = false
    @State private var error = ""
    @State private var loading = false

    var body: some View {
        Screen("Mot de passe oublié") {
            if done {
                Card { Text("Si un compte existe pour cette adresse, un e-mail vient de vous être envoyé avec un lien pour choisir un nouveau mot de passe.").foregroundColor(Theme.muted) }
            } else {
                Text("Indiquez votre adresse e-mail : nous vous envoyons un lien de réinitialisation.").foregroundColor(Theme.muted)
                Field(title: "Adresse e-mail", text: $email, keyboard: .emailAddress)
                ErrorText(message: error)
                Button {
                    loading = true; error = ""
                    Task {
                        do { try await NativeAPI.shared.requestPasswordReset(email: email.trimmingCharacters(in: .whitespaces)); done = true }
                        catch { self.error = error.localizedDescription }
                        loading = false
                    }
                } label: { if loading { ProgressView() } else { Text("Envoyer le lien") } }
                .buttonStyle(GoldButtonStyle()).disabled(loading || email.isEmpty)
            }
        }
    }
}

// Code temporaire partagé entre inscription et changement de téléphone.
struct PhoneCodeView: View {
    let phone: String
    var email: String = ""
    var signup = false
    let onProof: (String) -> Void
    @State private var challenge = ""
    @State private var code = ""
    @State private var message = ""
    @State private var busy = false
    @State private var verified = false
    var body: some View {
        VStack(spacing: 12) {
            if verified { Text("Numéro vérifié par SMS.").foregroundColor(Theme.ok) }
            else {
                Button(challenge.isEmpty ? "Envoyer le code SMS" : "Renvoyer le code SMS") { action(false) }
                    .buttonStyle(GoldButtonStyle(filled: false)).disabled(busy || phone.isEmpty || (signup && email.isEmpty))
                if !challenge.isEmpty {
                    Field(title: "Code de sécurité SMS", text: $code, keyboard: .numberPad)
                    Button("Valider le numéro") { action(true) }.buttonStyle(GoldButtonStyle()).disabled(busy || code.count != 6)
                }
            }
            Text(message).font(.system(size: 14)).foregroundColor(Theme.muted)
        }
        .onChange(of: phone) { _ in reset() }
        .onChange(of: email) { _ in reset() }
    }
    private func reset() { challenge = ""; code = ""; verified = false; message = ""; onProof("") }
    private func action(_ check: Bool) {
        busy = true; message = ""
        let submittedPhone = phone, submittedEmail = email
        Task {
            do {
                var body: JSON = check ? ["id": challenge, "code": code] : ["phone": submittedPhone]
                if signup { body["email"] = submittedEmail }
                let res = signup ? try await NativeAPI.shared.signupPhone(check ? "verify" : "send", body: body)
                    : try await NativeAPI.shared.call("POST", "/users/me/phone/" + (check ? "verify" : "send"), body: body)
                if check { verified = true; onProof(res.s("id")) }
                else { challenge = res.s("id"); code = ""; message = "Code envoyé. Valable 10 minutes, renvoi après une minute." }
            } catch { message = error.localizedDescription }
            busy = false
        }
    }
}
