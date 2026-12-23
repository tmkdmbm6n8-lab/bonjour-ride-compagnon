import SwiftUI
import AuthenticationServices
import CryptoKit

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
        .accentColor(Theme.accent)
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
                    .font(.system(size: 38, weight: .bold)).foregroundColor(Theme.accent)
                Text("Votre chauffeur à Strasbourg")
                    .foregroundColor(Theme.muted).padding(.bottom, 12)
                SocialLogin()
                HStack(spacing: 12) {
                    Rectangle().fill(Theme.line).frame(height: 1)
                    Text("ou avec e-mail").font(.system(size: 13)).foregroundColor(Theme.muted).fixedSize()
                    Rectangle().fill(Theme.line).frame(height: 1)
                }
                Group {
                    Field(title: "Adresse e-mail", text: $email, keyboard: .emailAddress)
                    Field(title: "Mot de passe", text: $password, secure: true)
                    ErrorText(message: error)
                    Button { submit() } label: {
                        if loading { ProgressView() } else { Text("Se connecter") }
                    }
                    .buttonStyle(GoldButtonStyle())
                    .disabled(loading || email.isEmpty || password.isEmpty)
                    Button("Mot de passe oublié ?") { showRecover = true }
                        .foregroundColor(Theme.accent).font(.system(size: 15))
                }
                Divider().background(Theme.line).padding(.vertical, 6)
                Button("Créer un compte") { showSignup = true }
                    .buttonStyle(GoldButtonStyle(filled: false))
                HStack(spacing: 18) {
                    Button("Conditions") { legal = WebPage(url: URL(string: "https://strasdrive.fr/terms")!) }
                    Button("Confidentialité") { legal = WebPage(url: URL(string: "https://strasdrive.fr/privacy")!) }
                    Button("Contact") { legal = WebPage(url: URL(string: "https://strasdrive.fr/contact")!) }
                }
                .font(.system(size: 13)).foregroundColor(Theme.muted).padding(.top, 8)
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
                        Text("Vérifiez votre boîte mail").font(.system(size: 20, weight: .bold)).foregroundColor(Theme.text)
                        Text("Nous avons envoyé un lien de confirmation à \(email). Une fois votre adresse confirmée, revenez vous connecter.")
                            .foregroundColor(Theme.muted)
                    }
                }
            } else {
                SocialLogin()
                HStack(spacing: 10) {
                    roleButton("Voyager", selected: !driver) { driver = false }
                    roleButton("Conduire", selected: driver) { driver = true }
                }
                Field(title: "Nom complet", text: $name)
                Field(title: "Adresse e-mail", text: $email, keyboard: .emailAddress)
                Field(title: "Mot de passe (8 caractères minimum)", text: $password, secure: true)
                Field(title: "Confirmer le mot de passe", text: $confirm, secure: true)
                Toggle(isOn: $accepted) {
                    Text("J’accepte les conditions d’utilisation et la politique de confidentialité")
                        .font(.system(size: 14)).foregroundColor(Theme.muted)
                }.toggleStyle(SwitchToggleStyle(tint: Theme.ok))
                HStack(spacing: 18) {
                    Button("Lire les conditions") { legal = WebPage(url: URL(string: "https://strasdrive.fr/terms")!) }
                    Button("Confidentialité") { legal = WebPage(url: URL(string: "https://strasdrive.fr/privacy")!) }
                }.font(.system(size: 13)).foregroundColor(Theme.accent)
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
                .background(selected ? Theme.accent : Theme.card)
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
        loading = true
        Task {
            do {
                let res = try await NativeAPI.shared.signup([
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

// MARK: - Google et Apple

/// Fenêtre de connexion d'Apple par-dessus l'app : Google refuse de se connecter dans une page intégrée ordinaire.
@MainActor final class SocialAuth: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = SocialAuth()
    private static let scheme = "fr.strasdrive.app"
    private var running: ASWebAuthenticationSession?

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap { $0.windows }.first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }

    private static func base64(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    /// Code du site et secret de l'app ; nil si la personne a fermé la fenêtre.
    func start(_ provider: String) async throws -> (code: String, verifier: String)? {
        let verifier = Self.base64(SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) })
        let challenge = Self.base64(Data(SHA256.hash(data: Data(verifier.utf8))))
        guard let url = URL(string: "https://strasdrive.fr/app-login?provider=\(provider)&challenge=\(challenge)") else { return nil }
        let back: URL? = try await withCheckedThrowingContinuation { next in
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: Self.scheme) { link, error in
                if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin { next.resume(returning: nil) }
                else if let error = error { next.resume(throwing: error) }
                else { next.resume(returning: link) }
            }
            session.presentationContextProvider = self
            running = session
            if !session.start() { session.cancel() }
        }
        running = nil
        guard let link = back else { return nil }
        guard let code = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value else {
            throw NativeError(message: "Connexion impossible, réessayez.")
        }
        return (code, verifier)
    }
}

/// « Continuer avec Google » et « Continuer avec Apple ». Un nouveau compte est créé tout seul.
struct SocialLogin: View {
    @EnvironmentObject var session: Session
    @State private var busy = ""
    @State private var error = ""
    var body: some View {
        VStack(spacing: 12) {
            button("google", "Continuer avec Google", white: false) { GoogleMark().frame(width: 19, height: 19) }
            button("apple", "Continuer avec Apple", white: true) { Image(systemName: "applelogo").font(.system(size: 18)).foregroundColor(.black) }
            ErrorText(message: error)
        }.disabled(!busy.isEmpty)
    }
    private func button<Mark: View>(_ provider: String, _ title: String, white: Bool, @ViewBuilder mark: () -> Mark) -> some View {
        let icon = mark()
        return Button { go(provider) } label: {
            HStack(spacing: 11) {
                if busy == provider { ProgressView().tint(white ? .black : .white) } else { icon; Text(title).font(.system(size: 16, weight: .semibold)).foregroundColor(white ? .black : .white) }
            }
            .frame(maxWidth: .infinity, minHeight: 50).background(Capsule().fill(white ? Color.white : Theme.raised)).overlay(Capsule().stroke(white ? Color.clear : Color(sd: 0x2F2F33), lineWidth: 1))
        }.buttonStyle(TapStyle())
    }
    private func go(_ provider: String) {
        busy = provider; error = ""
        Task {
            do { if let result = try await SocialAuth.shared.start(provider) { try await session.login(code: result.code, verifier: result.verifier) } }
            catch { self.error = error.localizedDescription }
            busy = ""
        }
    }
}

/// Le G de Google, en quatre couleurs.
private struct GoogleMark: View {
    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height), line = side * 0.2
            ZStack {
                arc(-45, -160, Color(sd: 0xEA4335), side, line)
                arc(-160, -210, Color(sd: 0xFBBC05), side, line)
                arc(-210, -315, Color(sd: 0x34A853), side, line)
                arc(-315, -360, Color(sd: 0x4285F4), side, line)
                Rectangle().fill(Color(sd: 0x4285F4)).frame(width: side * 0.5, height: line).position(x: side * 0.75, y: side * 0.5)
            }
        }
    }
    private func arc(_ from: Double, _ to: Double, _ color: Color, _ side: CGFloat, _ line: CGFloat) -> some View {
        Path { $0.addArc(center: CGPoint(x: side / 2, y: side / 2), radius: (side - line) / 2, startAngle: .degrees(from), endAngle: .degrees(to), clockwise: true) }.stroke(color, lineWidth: line)
    }
}
